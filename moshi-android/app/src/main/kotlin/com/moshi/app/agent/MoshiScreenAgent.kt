package com.moshi.app.agent

import android.app.Activity
import android.content.Intent
import androidx.core.content.ContextCompat
import com.moshi.app.accessibility.MoshiAccessibilityService
import com.moshi.app.actions.MobileActions
import com.moshi.app.ai.GeminiAccess
import com.moshi.app.security.KeystoreCredentialStore
import com.moshi.app.voice.LiveVoiceService
import org.json.JSONArray
import org.json.JSONObject
import java.util.Locale
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean

/**
 * Multi-step autonomous screen agent inspired by JARVIS/ULTRON workflows, styled for MOSHI.
 * Runs ONLY after the user explicitly starts a task with a goal and has enabled
 * "MOSHI Device Control" in Android Accessibility Settings.
 *
 * Guardrails:
 * - Bounded loop (MAX_STEPS = 12) with instant Stop from the floating Notch Island or WebView.
 * - Password fields are always masked as "[password hidden]" and never typed into.
 * - Sensitive clicks (Send, Pay, Buy, Delete, Transfer, etc.) pause and ask for a single
 *   Approve / Cancel tap right inside the floating Notch Island overlay.
 */
class MoshiScreenAgent(
    private val activity: Activity,
    private val credentialStore: KeystoreCredentialStore,
    private val geminiAccess: GeminiAccess,
    private val mobileActions: MobileActions,
    private val activeModelProvider: () -> String,
    private val onStateEvent: (JSONObject) -> Unit
) {
    private val executor: ExecutorService = Executors.newSingleThreadExecutor()
    private val running = AtomicBoolean(false)
    private val cancelled = AtomicBoolean(false)

    @Volatile
    private var currentGoal: String = ""

    @Volatile
    private var currentStatus: String = "idle"

    @Volatile
    private var currentCaption: String = "READY"

    @Volatile
    private var currentStep: Int = 0

    @Volatile
    private var pendingLabel: String = ""

    @Volatile
    private var pendingXPercent: Float = -1f

    @Volatile
    private var pendingYPercent: Float = -1f

    @Volatile
    private var historyList: MutableList<JSONObject> = mutableListOf()

    @Volatile
    private var awaitingConfirmation = false

    @Volatile
    private var resumeLock = Object()

    @Volatile
    private var confirmationDecision: Boolean? = null

    private val overlayCallback = object : LiveVoiceService.AgentOverlayCallback {
        override fun onAgentApprove() {
            confirmStep(true)
        }

        override fun onAgentCancel() {
            confirmStep(false)
        }

        override fun onAgentStop() {
            stop()
        }
    }

    init {
        LiveVoiceService.setAgentOverlayCallback(overlayCallback)
    }

    fun isRunning(): Boolean = running.get()

    fun getStateJson(): JSONObject {
        val stepsArray = JSONArray()
        synchronized(historyList) {
            for (item in historyList) {
                stepsArray.put(item)
            }
        }
        return JSONObject()
            .put("running", running.get())
            .put("status", currentStatus)
            .put("goal", currentGoal)
            .put("step", currentStep)
            .put("maxSteps", MAX_STEPS)
            .put("caption", currentCaption)
            .put("awaitingConfirmation", awaitingConfirmation)
            .put("pendingLabel", pendingLabel)
            .put("steps", stepsArray)
    }

    fun start(goalRaw: String): JSONObject {
        val goal = goalRaw.trim().take(MAX_GOAL_CHARS)
        if (goal.isEmpty()) {
            return JSONObject().put("ok", false).put("code", "EMPTY_GOAL").put("message", "Enter a task for MOSHI to run.")
        }
        if (!MoshiAccessibilityService.isEnabled(activity)) {
            return JSONObject()
                .put("ok", false)
                .put("code", "PERMISSION_REQUIRED")
                .put("message", "Enable 'MOSHI Device Control' in Settings -> Accessibility first.")
        }
        val keyRead = credentialStore.readApiKey()
        if (keyRead !is KeystoreCredentialStore.ReadResult.Present) {
            return JSONObject()
                .put("ok", false)
                .put("code", "KEY_MISSING")
                .put("message", "Add and verify your Gemini API key in Settings first.")
        }
        if (!running.compareAndSet(false, true)) {
            return JSONObject()
                .put("ok", false)
                .put("code", "ALREADY_RUNNING")
                .put("message", "MOSHI is already running an autonomous task. Tap Stop first.")
        }

        cancelled.set(false)
        awaitingConfirmation = false
        confirmationDecision = null
        pendingLabel = ""
        currentGoal = goal
        currentStep = 0
        currentStatus = "acting"
        currentCaption = "STARTING AGENT"
        synchronized(historyList) {
            historyList.clear()
        }

        ensureOverlayVisible()
        LiveVoiceService.updateAgentStatus("CHECKING SCREEN", "Goal: $goal", true)
        emitUpdate()

        val apiKey = keyRead.apiKey
        val model = activeModelProvider().ifBlank { "gemini-4-hydrogen" }

        executor.execute {
            runLoop(apiKey, model, goal)
        }

        return JSONObject()
            .put("ok", true)
            .put("started", true)
            .put("goal", goal)
    }

    fun confirmStep(approved: Boolean): JSONObject {
        if (!awaitingConfirmation) {
            return JSONObject().put("ok", false).put("message", "No pending step awaiting confirmation.")
        }
        synchronized(resumeLock) {
            confirmationDecision = approved
            awaitingConfirmation = false
            LiveVoiceService.hideAgentConfirmation()
            resumeLock.notifyAll()
        }
        return JSONObject().put("ok", true).put("approved", approved)
    }

    fun stop(): JSONObject {
        cancelled.set(true)
        synchronized(resumeLock) {
            if (awaitingConfirmation) {
                confirmationDecision = false
                awaitingConfirmation = false
                resumeLock.notifyAll()
            }
        }
        LiveVoiceService.hideAgentConfirmation()
        if (!running.get()) {
            currentStatus = "stopped"
            currentCaption = "STOPPED"
            emitUpdate()
        } else {
            LiveVoiceService.updateAgentStatus("STOPPING", "Ending autonomous task.", false)
        }
        return JSONObject().put("ok", true)
    }

    fun shutdown() {
        stop()
        LiveVoiceService.setAgentOverlayCallback(null)
        executor.shutdownNow()
    }

    private fun runLoop(apiKey: String, model: String, goal: String) {
        try {
            var step = 0
            while (step < MAX_STEPS && !cancelled.get()) {
                step++
                currentStep = step
                currentStatus = "checking"
                currentCaption = "CHECKING THE SCREEN"
                LiveVoiceService.updateAgentStatus("CHECKING SCREEN", "Step $step/$MAX_STEPS · Reading active screen", true)
                emitUpdate()

                val snapshot = MoshiAccessibilityService.readScreenContext()
                val historyJson = buildHistoryJson()

                val plan = geminiAccess.planNextScreenAction(
                    apiKey,
                    model,
                    goal,
                    snapshot,
                    historyJson,
                    null
                )
                if (cancelled.get()) break

                val status = plan.optString("status", "acting").lowercase(Locale.ROOT)
                val caption = plan.optString("caption", "ACTING").trim().ifEmpty { "ACTING" }.take(36)
                val reason = plan.optString("reason", "").trim().take(180)
                val actionObj = plan.optJSONObject("action") ?: JSONObject()
                val actionType = actionObj.optString("type", "done").lowercase(Locale.ROOT)

                currentCaption = caption.uppercase(Locale.ROOT)

                if (status == "done" || actionType == "done") {
                    recordStep(step, currentCaption, actionType, reason.ifEmpty { "Task completed." }, true)
                    currentStatus = "done"
                    LiveVoiceService.updateAgentStatus("DONE", reason.ifEmpty { "Task complete." }, false)
                    emitUpdate()
                    return
                }
                if (status == "need_user") {
                    recordStep(step, currentCaption, actionType, reason.ifEmpty { "Needs your input." }, false)
                    currentStatus = "need_user"
                    LiveVoiceService.updateAgentStatus("NEEDS YOU", reason.ifEmpty { "Check screen to continue." }, false)
                    emitUpdate()
                    return
                }

                currentStatus = "acting"
                LiveVoiceService.updateAgentStatus(currentCaption, reason.ifEmpty { "Running $actionType" }, true)
                emitUpdate()

                val outcome = executeAgentAction(actionType, actionObj)
                recordStep(step, currentCaption, actionType, outcome.message, outcome.ok)
                emitUpdate()

                if (!outcome.ok && outcome.abort) {
                    currentStatus = "stopped"
                    LiveVoiceService.updateAgentStatus("STOPPED", outcome.message, false)
                    emitUpdate()
                    return
                }

                // Wait briefly for the target app UI to settle before reading the next frame
                val pauseMs = when (actionType) {
                    "open_app" -> 1800L
                    "wait" -> 1400L
                    else -> 950L
                }
                sleepInterruptible(pauseMs)
            }

            if (cancelled.get()) {
                currentStatus = "stopped"
                currentCaption = "STOPPED"
                LiveVoiceService.updateAgentStatus("STOPPED", "Autonomous task cancelled.", false)
            } else {
                currentStatus = "done"
                currentCaption = "STEP LIMIT REACHED"
                LiveVoiceService.updateAgentStatus("PAUSED", "Reached $MAX_STEPS steps safety limit.", false)
            }
            emitUpdate()
        } catch (e: GeminiAccess.Failure) {
            currentStatus = "error"
            currentCaption = "PLANNER ERROR"
            recordStep(currentStep, "ERROR", "error", e.message ?: "Gemini error.", false)
            LiveVoiceService.updateAgentStatus("ERROR", e.message ?: "Gemini error.", false)
            emitUpdate()
        } catch (e: Exception) {
            if (!cancelled.get()) {
                currentStatus = "error"
                currentCaption = "AGENT ERROR"
                val msg = e.message ?: "Could not continue task."
                recordStep(currentStep, "ERROR", "error", msg, false)
                LiveVoiceService.updateAgentStatus("ERROR", msg, false)
                emitUpdate()
            }
        } finally {
            awaitingConfirmation = false
            pendingLabel = ""
            LiveVoiceService.hideAgentConfirmation()
            running.set(false)
            emitUpdate()
        }
    }

    private data class StepExecutionOutcome(
        val ok: Boolean,
        val message: String,
        val abort: Boolean = false
    )

    private fun executeAgentAction(type: String, action: JSONObject): StepExecutionOutcome {
        return when (type) {
            "tap_text" -> {
                val target = action.optString("target").trim()
                if (target.isEmpty()) return StepExecutionOutcome(false, "Missing tap target.")
                var res = MoshiAccessibilityService.tapByText(target, confirmed = false)
                if (res.centerXPercent in 0f..1f && res.centerYPercent in 0f..1f) {
                    LiveVoiceService.showTapIndicator(res.centerXPercent, res.centerYPercent, target)
                }
                if (res.requiresConfirmation) {
                    val label = res.matchedLabel.ifBlank { target }
                    pendingLabel = label
                    pendingXPercent = res.centerXPercent
                    pendingYPercent = res.centerYPercent
                    currentStatus = "awaiting_confirmation"
                    currentCaption = "CONFIRM: ${label.uppercase(Locale.ROOT)}"
                    awaitingConfirmation = true
                    confirmationDecision = null
                    LiveVoiceService.showAgentConfirmation(label, "MOSHI wants to tap \"$label\". Allow?")
                    emitUpdate()

                    val approved = waitForConfirmation()
                    pendingLabel = ""
                    if (cancelled.get() || !approved) {
                        return StepExecutionOutcome(false, "Cancelled tap on '$label'.", abort = true)
                    }
                    if (pendingXPercent in 0f..1f && pendingYPercent in 0f..1f) {
                        LiveVoiceService.showTapIndicator(pendingXPercent, pendingYPercent, label)
                    }
                    res = MoshiAccessibilityService.tapByText(label, confirmed = true)
                    currentStatus = "acting"
                }
                StepExecutionOutcome(res.ok, res.message)
            }
            "type_text" -> {
                val text = action.optString("text")
                val target = action.optString("target").trim().ifEmpty { null }
                val res = MoshiAccessibilityService.typeText(text, target)
                StepExecutionOutcome(res.ok, res.message)
            }
            "scroll" -> {
                val dir = action.optString("direction", "DOWN").uppercase(Locale.ROOT)
                val res = MoshiAccessibilityService.scroll(dir)
                StepExecutionOutcome(res.ok, res.message)
            }
            "open_app" -> {
                val app = action.optString("app").trim()
                if (app.isEmpty()) return StepExecutionOutcome(false, "Missing app name.")
                val payload = JSONObject().put("action", "open_app").put("app", app)
                activity.runOnUiThread {
                    mobileActions.execute("agent-open-$currentStep", "mobile_action", payload.toString())
                }
                StepExecutionOutcome(true, "Opening $app.")
            }
            "back" -> {
                val ok = MoshiAccessibilityService.performAction("GO_BACK")
                StepExecutionOutcome(ok, if (ok) "Pressed Back." else "Could not go Back.")
            }
            "home" -> {
                val ok = MoshiAccessibilityService.performAction("GO_HOME")
                StepExecutionOutcome(ok, if (ok) "Returned to Home." else "Could not go Home.")
            }
            "wait" -> StepExecutionOutcome(true, "Waiting for screen update.")
            else -> StepExecutionOutcome(false, "Unsupported agent action '$type'.")
        }
    }

    private fun waitForConfirmation(): Boolean {
        synchronized(resumeLock) {
            while (confirmationDecision == null && !cancelled.get()) {
                try {
                    resumeLock.wait(500L)
                } catch (_: InterruptedException) {
                    return false
                }
            }
            return confirmationDecision == true
        }
    }

    private fun ensureOverlayVisible() {
        try {
            val intent = Intent(activity, LiveVoiceService::class.java)
                .setAction(LiveVoiceService.START_AGENT)
            ContextCompat.startForegroundService(activity, intent)
        } catch (_: Exception) {
            // Agent can still execute steps and report in-app if overlay permission is off.
        }
    }

    private fun recordStep(step: Int, caption: String, actionType: String, message: String, ok: Boolean) {
        synchronized(historyList) {
            historyList.add(
                JSONObject()
                    .put("step", step)
                    .put("caption", caption)
                    .put("action", actionType)
                    .put("message", message)
                    .put("ok", ok)
                    .put("timestamp", System.currentTimeMillis())
            )
            if (historyList.size > MAX_HISTORY) {
                historyList.removeAt(0)
            }
        }
    }

    private fun buildHistoryJson(): JSONArray {
        val arr = JSONArray()
        synchronized(historyList) {
            for (entry in historyList.takeLast(8)) {
                arr.put(entry)
            }
        }
        return arr
    }

    private fun emitUpdate() {
        onStateEvent(getStateJson())
    }

    private fun sleepInterruptible(ms: Long) {
        val end = System.currentTimeMillis() + ms
        while (!cancelled.get() && System.currentTimeMillis() < end) {
            try {
                Thread.sleep(100L)
            } catch (_: InterruptedException) {
                return
            }
        }
    }

    companion object {
        private const val MAX_STEPS = 12
        private const val MAX_HISTORY = 24
        private const val MAX_GOAL_CHARS = 500
    }
}
