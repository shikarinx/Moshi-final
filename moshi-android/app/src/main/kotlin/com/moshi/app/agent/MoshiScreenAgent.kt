package com.moshi.app.agent

import android.app.Activity
import android.app.AlertDialog
import android.content.Context
import android.content.Intent
import android.hardware.camera2.CameraCharacteristics
import android.hardware.camera2.CameraManager
import android.media.AudioManager
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import androidx.core.content.ContextCompat
import com.moshi.app.accessibility.MoshiAccessibilityService
import com.moshi.app.actions.MobileActions
import com.moshi.app.ai.GeminiAccess
import com.moshi.app.security.KeystoreCredentialStore
import com.moshi.app.security.ScreenSafetyPolicy
import com.moshi.app.voice.LiveVoiceService
import org.json.JSONArray
import org.json.JSONObject
import java.util.Locale
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean

/**
 * Multi-step screen agent guarded entirely in native Kotlin:
 * - Item 1: Every start() requires a native AlertDialog confirmation showing the exact task goal.
 * - Item 3: First-use screen-sharing consent must be accepted before any screen data is sent to Gemini.
 *           Banking, UPI, wallet, and password-manager apps are blocked; sensitive text is redacted.
 * - Item 4: Planner actions are validated against the approved goal + injection flags in native code.
 * - Item 5: Every sensitive/non-safe-list tap binds to exact app, label, view ID, and screen position,
 *           with a 30-second approval timeout defaulting to deny.
 * - Item 9: Approvals come strictly from native overlay / native AlertDialog (never from WebView JS).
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
    private val mainHandler = Handler(Looper.getMainLooper())
    private val running = AtomicBoolean(false)
    private val cancelled = AtomicBoolean(false)
    private val startPromptOpen = AtomicBoolean(false)
    private val consentPrefs by lazy {
        activity.getSharedPreferences(CONSENT_PREFS, Context.MODE_PRIVATE)
    }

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

    private val resumeLock = Object()

    @Volatile
    private var confirmationDecision: Boolean? = null

    @Volatile
    private var activeConfirmDialog: AlertDialog? = null

    private val overlayCallback = object : LiveVoiceService.AgentOverlayCallback {
        override fun onAgentApprove() {
            resolveNativeConfirmation(true)
        }

        override fun onAgentCancel() {
            resolveNativeConfirmation(false)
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

    /**
     * Item 1 & Item 3: Always shows native first-use consent (if needed) and native task
     * confirmation displaying the exact task goal before starting the agent loop.
     */
    fun start(goalRaw: String): JSONObject {
        val goal = goalRaw.trim().take(MAX_GOAL_CHARS)
        if (goal.isEmpty()) {
            return JSONObject().put("ok", false).put("code", "EMPTY_GOAL").put("message", "Enter a task for MOSHI to run.")
        }
        if (!MoshiAccessibilityService.isRunning()) {
            val message = if (MoshiAccessibilityService.isEnabled(activity)) {
                "MOSHI Device Control is turned ON in Settings, but Android paused it. Toggle it OFF and back ON in Settings -> Accessibility."
            } else {
                "Enable 'MOSHI Device Control' in Settings -> Accessibility first."
            }
            return JSONObject()
                .put("ok", false)
                .put("code", "PERMISSION_REQUIRED")
                .put("message", message)
        }
        val keyRead = credentialStore.readApiKey()
        if (keyRead !is KeystoreCredentialStore.ReadResult.Present) {
            return JSONObject()
                .put("ok", false)
                .put("code", "KEY_MISSING")
                .put("message", "Add and verify your Gemini API key in Settings first.")
        }
        if (running.get()) {
            return JSONObject()
                .put("ok", false)
                .put("code", "ALREADY_RUNNING")
                .put("message", "MOSHI is already running an autonomous task. Tap Stop first.")
        }
        if (!startPromptOpen.compareAndSet(false, true)) {
            return JSONObject()
                .put("ok", false)
                .put("code", "CONFIRMATION_PENDING")
                .put("message", "Confirm or cancel the pending task prompt first.")
        }

        val apiKey = keyRead.apiKey
        val model = activeModelProvider().ifBlank { "gemini-4-hydrogen" }

        activity.runOnUiThread {
            if (activity.isFinishing || activity.isDestroyed) {
                startPromptOpen.set(false)
                return@runOnUiThread
            }
            val needsConsent = !consentPrefs.getBoolean(KEY_SCREEN_CONSENT_GRANTED, false)
            if (needsConsent) {
                showFirstUseConsentDialog(
                    onAccepted = {
                        consentPrefs.edit().putBoolean(KEY_SCREEN_CONSENT_GRANTED, true).apply()
                        showTaskStartConfirmationDialog(goal, apiKey, model)
                    },
                    onDeclined = {
                        startPromptOpen.set(false)
                        currentStatus = "cancelled"
                        currentCaption = "CONSENT DECLINED"
                        emitUpdate()
                    }
                )
            } else {
                showTaskStartConfirmationDialog(goal, apiKey, model)
            }
        }

        return JSONObject()
            .put("ok", true)
            .put("started", false)
            .put("pendingConfirmation", true)
            .put("goal", goal)
            .put("message", "Confirm the exact task in MOSHI's native prompt to start.")
    }

    private fun showFirstUseConsentDialog(onAccepted: () -> Unit, onDeclined: () -> Unit) {
        var decided = false
        val dialog = AlertDialog.Builder(activity)
            .setTitle("Screen-sharing consent")
            .setMessage(
                "While a task runs, MOSHI reads visible screen labels and sends them to Google's Gemini API to plan the next step.\n\n" +
                    "Protections:\n" +
                    "• Passwords, OTPs, card numbers, IDs, UPI IDs, emails, and phone numbers are redacted before sending.\n" +
                    "• Banking, payment, and password-manager apps are blocked.\n" +
                    "• Non-navigation taps pause for your native approval (auto-denied after 30 seconds).\n\n" +
                    "Do you consent to sending redacted screen text to Gemini?"
            )
            .setPositiveButton("I Consent") { _, _ ->
                if (!decided) {
                    decided = true
                    onAccepted()
                }
            }
            .setNegativeButton("Decline") { _, _ ->
                if (!decided) {
                    decided = true
                    onDeclined()
                }
            }
            .setOnCancelListener {
                if (!decided) {
                    decided = true
                    onDeclined()
                }
            }
            .create()
        dialog.show()
    }

    private fun showTaskStartConfirmationDialog(goal: String, apiKey: String, model: String) {
        var decided = false
        val dialog = AlertDialog.Builder(activity)
            .setTitle("Start screen agent task?")
            .setMessage(
                "MOSHI will run the following task step-by-step on your phone:\n\n" +
                    "\"$goal\"\n\n" +
                    "This prompt expires in 30 seconds (denied by default)."
            )
            .setPositiveButton("Start Task") { _, _ ->
                if (!decided) {
                    decided = true
                    startPromptOpen.set(false)
                    launchApprovedRun(goal, apiKey, model)
                }
            }
            .setNegativeButton("Cancel") { _, _ ->
                if (!decided) {
                    decided = true
                    startPromptOpen.set(false)
                    currentStatus = "cancelled"
                    currentCaption = "START CANCELLED"
                    emitUpdate()
                }
            }
            .setOnCancelListener {
                if (!decided) {
                    decided = true
                    startPromptOpen.set(false)
                    currentStatus = "cancelled"
                    currentCaption = "START CANCELLED"
                    emitUpdate()
                }
            }
            .create()
        val timeoutRunnable = Runnable {
            if (!decided && dialog.isShowing) {
                decided = true
                startPromptOpen.set(false)
                dialog.dismiss()
                currentStatus = "cancelled"
                currentCaption = "TIMED OUT"
                emitUpdate()
            }
        }
        dialog.setOnDismissListener {
            mainHandler.removeCallbacks(timeoutRunnable)
            if (!decided) {
                decided = true
                startPromptOpen.set(false)
                currentStatus = "cancelled"
                currentCaption = "START CANCELLED"
                emitUpdate()
            }
        }
        dialog.show()
        mainHandler.postDelayed(timeoutRunnable, ScreenSafetyPolicy.APPROVAL_TIMEOUT_MS)
    }

    private fun launchApprovedRun(goal: String, apiKey: String, model: String) {
        if (!running.compareAndSet(false, true)) return
        cancelled.set(false)
        awaitingConfirmation = false
        confirmationDecision = null
        pendingLabel = ""
        pendingXPercent = -1f
        pendingYPercent = -1f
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

        executor.execute {
            runLoop(apiKey, model, goal)
        }
    }

    /**
     * Item 9: Strictly private native callback handler. Never exposed over JavaScript bridge.
     */
    private fun resolveNativeConfirmation(approved: Boolean) {
        synchronized(resumeLock) {
            if (!awaitingConfirmation) return
            confirmationDecision = approved
            awaitingConfirmation = false
            LiveVoiceService.hideAgentConfirmation()
            dismissConfirmDialogOnMain()
            resumeLock.notifyAll()
        }
    }

    private fun dismissConfirmDialogOnMain() {
        mainHandler.post {
            val dlg = activeConfirmDialog
            activeConfirmDialog = null
            if (dlg != null && dlg.isShowing) {
                try {
                    dlg.dismiss()
                } catch (_: Exception) {
                }
            }
        }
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
        dismissConfirmDialogOnMain()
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
                if (snapshot.optBoolean("blocked", false)) {
                    val reason = snapshot.optString("summary", "Blocked app active.")
                    recordStep(step, "BLOCKED", "blocked", reason, false)
                    currentStatus = "need_user"
                    currentCaption = "APP PROTECTED"
                    LiveVoiceService.updateAgentStatus("PROTECTED", reason, false)
                    emitUpdate()
                    return
                }
                val injectionDetected = snapshot.optBoolean("injectionDetected", false)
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

                // Item 4: Validate every planner action against the user's approved goal + injection flags.
                val params = mapOf(
                    "target" to actionObj.optString("target"),
                    "text" to actionObj.optString("text"),
                    "direction" to actionObj.optString("direction"),
                    "app" to actionObj.optString("app"),
                    "query" to actionObj.optString("query")
                )
                val validation = ScreenSafetyPolicy.validateActionAgainstGoal(
                    approvedGoal = goal,
                    actionType = actionType,
                    actionParams = params,
                    screenHadInjectionSignal = injectionDetected
                )
                if (validation.decision == ScreenSafetyPolicy.ValidationDecision.BLOCK) {
                    recordStep(step, "BLOCKED", actionType, validation.reason, false)
                    currentStatus = "stopped"
                    LiveVoiceService.updateAgentStatus("BLOCKED", validation.reason, false)
                    emitUpdate()
                    return
                }

                val forceApproval = validation.decision == ScreenSafetyPolicy.ValidationDecision.NEEDS_APPROVAL
                if (forceApproval && actionType != "tap_text") {
                    val approved = requestNativeApproval(
                        label = "$actionType",
                        promptText = "${validation.reason}\nAction: $actionType"
                    )
                    if (cancelled.get() || !approved) {
                        recordStep(step, "CANCELLED", actionType, "Action denied or timed out.", false)
                        currentStatus = "stopped"
                        LiveVoiceService.updateAgentStatus("STOPPED", "Action denied or timed out.", false)
                        emitUpdate()
                        return
                    }
                }

                currentStatus = "acting"
                LiveVoiceService.updateAgentStatus(currentCaption, reason.ifEmpty { "Running $actionType" }, true)
                emitUpdate()

                val outcome = executeAgentAction(actionType, actionObj, forceApproval)
                recordStep(step, currentCaption, actionType, outcome.message, outcome.ok)
                emitUpdate()

                if (!outcome.ok && outcome.abort) {
                    currentStatus = "stopped"
                    LiveVoiceService.updateAgentStatus("STOPPED", outcome.message, false)
                    emitUpdate()
                    return
                }

                val pauseMs = when (actionType) {
                    "open_app", "search_youtube", "search_web" -> 500L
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
            dismissConfirmDialogOnMain()
            running.set(false)
            emitUpdate()
        }
    }

    private data class StepExecutionOutcome(
        val ok: Boolean,
        val message: String,
        val abort: Boolean = false
    )

    private fun executeAgentAction(
        type: String,
        action: JSONObject,
        forceApproval: Boolean
    ): StepExecutionOutcome {
        return when (type) {
            "tap_text" -> {
                val target = action.optString("target").trim()
                if (target.isEmpty()) return StepExecutionOutcome(false, "Missing tap target.")
                pendingXPercent = -1f
                pendingYPercent = -1f

                var res = MoshiAccessibilityService.tapByText(
                    query = target,
                    confirmed = false,
                    forceConfirmation = forceApproval
                )
                if (res.blocked) {
                    return StepExecutionOutcome(false, res.message, abort = true)
                }
                if (res.centerXPercent in 0f..1f && res.centerYPercent in 0f..1f) {
                    LiveVoiceService.showTapIndicator(res.centerXPercent, res.centerYPercent, target)
                }
                if (res.requiresConfirmation) {
                    val label = res.matchedLabel.ifBlank { target }
                    val binding = res.binding
                        ?: return StepExecutionOutcome(false, "Could not bind tap target for approval.", abort = true)
                    pendingXPercent = res.centerXPercent
                    pendingYPercent = res.centerYPercent

                    val approved = requestNativeApproval(
                        label = label,
                        promptText = "${res.message}\nApp: ${binding.packageName} (auto-denied in 30s)"
                    )
                    if (cancelled.get() || !approved) {
                        return StepExecutionOutcome(false, "Denied or timed out tap on '$label'.", abort = true)
                    }
                    if (pendingXPercent in 0f..1f && pendingYPercent in 0f..1f) {
                        LiveVoiceService.showTapIndicator(pendingXPercent, pendingYPercent, label)
                    }
                    // Item 5: Verify exact same app, label, view ID, and screen bounds before tapping.
                    res = MoshiAccessibilityService.tapBound(binding)
                    currentStatus = "acting"
                    if (!res.ok) {
                        return StepExecutionOutcome(false, res.message, abort = true)
                    }
                }
                StepExecutionOutcome(res.ok, res.message)
            }
            "type_text" -> {
                val text = action.optString("text")
                val target = action.optString("target").trim().ifEmpty { null }
                val res = MoshiAccessibilityService.typeText(text, target)
                StepExecutionOutcome(res.ok, res.message, abort = res.blocked)
            }
            "scroll" -> {
                val dir = action.optString("direction", "DOWN").uppercase(Locale.ROOT)
                val res = MoshiAccessibilityService.scroll(dir)
                StepExecutionOutcome(res.ok, res.message, abort = res.blocked)
            }
            "open_app" -> {
                val app = action.optString("app").trim()
                if (app.isEmpty()) return StepExecutionOutcome(false, "Missing app name.")
                if (ScreenSafetyPolicy.isBlockedAppQuery(app)) {
                    return StepExecutionOutcome(false, "Blocked opening banking or password-manager app.", abort = true)
                }
                val prevPkg = MoshiAccessibilityService.getActivePackageName()
                val payload = JSONObject().put("action", "open_app").put("app", app)
                activity.runOnUiThread {
                    mobileActions.execute("agent-open-$currentStep", "mobile_action", payload.toString())
                }
                val launchedPkg = waitForAppLaunchChange(prevPkg)
                if (launchedPkg != null) {
                    StepExecutionOutcome(true, "Opened $app ($launchedPkg).")
                } else {
                    StepExecutionOutcome(false, "Timed out waiting for '$app' to open before capturing the screen.")
                }
            }
            "search_youtube" -> {
                val query = action.optString("query").trim()
                if (query.isEmpty()) return StepExecutionOutcome(false, "Missing YouTube search query.")
                val prevPkg = MoshiAccessibilityService.getActivePackageName()
                val payload = JSONObject().put("action", "search_youtube").put("query", query)
                activity.runOnUiThread {
                    mobileActions.execute("agent-yt-$currentStep", "mobile_action", payload.toString())
                }
                val launchedPkg = waitForAppLaunchChange(prevPkg)
                if (launchedPkg != null) {
                    StepExecutionOutcome(true, "Opened YouTube search for '$query' ($launchedPkg).")
                } else {
                    StepExecutionOutcome(false, "Timed out waiting for YouTube search to open.")
                }
            }
            "search_web" -> {
                val query = action.optString("query").trim()
                if (query.isEmpty()) return StepExecutionOutcome(false, "Missing web search query.")
                val prevPkg = MoshiAccessibilityService.getActivePackageName()
                val payload = JSONObject().put("action", "search_web").put("query", query)
                activity.runOnUiThread {
                    mobileActions.execute("agent-web-$currentStep", "mobile_action", payload.toString())
                }
                val launchedPkg = waitForAppLaunchChange(prevPkg)
                if (launchedPkg != null) {
                    StepExecutionOutcome(true, "Opened web search for '$query' ($launchedPkg).")
                } else {
                    StepExecutionOutcome(false, "Timed out waiting for browser search to open.")
                }
            }
            "recents" -> {
                val ok = MoshiAccessibilityService.performAction("RECENTS")
                StepExecutionOutcome(ok, if (ok) "Opened recent apps." else "Could not open recents.")
            }
            "notifications" -> {
                val ok = MoshiAccessibilityService.performAction("NOTIFICATIONS")
                StepExecutionOutcome(ok, if (ok) "Opened notifications." else "Could not open notifications.")
            }
            "quick_settings" -> {
                val ok = MoshiAccessibilityService.performAction("QUICK_SETTINGS")
                StepExecutionOutcome(ok, if (ok) "Opened Quick Settings." else "Could not open Quick Settings.")
            }
            "screenshot" -> {
                val ok = MoshiAccessibilityService.performAction("TAKE_SCREENSHOT")
                StepExecutionOutcome(ok, if (ok) "Captured screenshot." else "Could not take screenshot.")
            }
            "lock_screen" -> {
                val ok = MoshiAccessibilityService.performAction("LOCK_SCREEN")
                StepExecutionOutcome(ok, if (ok) "Locked screen." else "Could not lock screen.")
            }
            "volume_up" -> adjustAgentVolume(AudioManager.ADJUST_RAISE, "Raised volume.")
            "volume_down" -> adjustAgentVolume(AudioManager.ADJUST_LOWER, "Lowered volume.")
            "mute" -> adjustAgentVolume(AudioManager.ADJUST_TOGGLE_MUTE, "Toggled volume mute.")
            "flashlight_on" -> setAgentFlashlight(true)
            "flashlight_off" -> setAgentFlashlight(false)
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

    private fun requestNativeApproval(label: String, promptText: String): Boolean {
        pendingLabel = label
        currentStatus = "awaiting_confirmation"
        currentCaption = "CONFIRM: ${label.uppercase(Locale.ROOT)}"
        synchronized(resumeLock) {
            awaitingConfirmation = true
            confirmationDecision = null
        }

        if (Settings.canDrawOverlays(activity) && LiveVoiceService.overlayVisible) {
            LiveVoiceService.showAgentConfirmation(label, promptText)
        } else {
            mainHandler.post {
                if (activity.isFinishing || activity.isDestroyed) {
                    resolveNativeConfirmation(false)
                    return@post
                }
                val dlg = AlertDialog.Builder(activity)
                    .setTitle("Approve agent action?")
                    .setMessage(promptText)
                    .setPositiveButton("Approve") { _, _ -> resolveNativeConfirmation(true) }
                    .setNegativeButton("Deny") { _, _ -> resolveNativeConfirmation(false) }
                    .setOnCancelListener { resolveNativeConfirmation(false) }
                    .create()
                activeConfirmDialog = dlg
                dlg.show()
            }
        }
        emitUpdate()

        val approved = waitForConfirmationWithTimeout()
        pendingLabel = ""
        LiveVoiceService.hideAgentConfirmation()
        dismissConfirmDialogOnMain()
        return approved
    }

    /**
     * Item 5: Bounded wait defaulting strictly to false (deny) after APPROVAL_TIMEOUT_MS.
     */
    private fun waitForConfirmationWithTimeout(): Boolean {
        val deadline = System.currentTimeMillis() + ScreenSafetyPolicy.APPROVAL_TIMEOUT_MS
        synchronized(resumeLock) {
            while (confirmationDecision == null && !cancelled.get()) {
                val remaining = deadline - System.currentTimeMillis()
                if (remaining <= 0L) {
                    awaitingConfirmation = false
                    confirmationDecision = false
                    return false
                }
                try {
                    resumeLock.wait(minOf(500L, remaining))
                } catch (_: InterruptedException) {
                    awaitingConfirmation = false
                    confirmationDecision = false
                    return false
                }
            }
            return confirmationDecision == true
        }
    }

    private fun adjustAgentVolume(direction: Int, successMsg: String): StepExecutionOutcome {
        return try {
            val audio = activity.getSystemService(Context.AUDIO_SERVICE) as? AudioManager
                ?: return StepExecutionOutcome(false, "AudioManager unavailable.")
            audio.adjustStreamVolume(AudioManager.STREAM_MUSIC, direction, AudioManager.FLAG_SHOW_UI)
            StepExecutionOutcome(true, successMsg)
        } catch (e: SecurityException) {
            StepExecutionOutcome(false, "Do Not Disturb blocks volume change.")
        }
    }

    private fun setAgentFlashlight(enabled: Boolean): StepExecutionOutcome {
        return try {
            val cam = activity.getSystemService(Context.CAMERA_SERVICE) as? CameraManager
                ?: return StepExecutionOutcome(false, "Camera service unavailable.")
            val id = cam.cameraIdList.firstOrNull {
                cam.getCameraCharacteristics(it).get(CameraCharacteristics.FLASH_INFO_AVAILABLE) == true
            } ?: return StepExecutionOutcome(false, "No flash unit found.")
            cam.setTorchMode(id, enabled)
            StepExecutionOutcome(true, if (enabled) "Flashlight turned on." else "Flashlight turned off.")
        } catch (e: Exception) {
            StepExecutionOutcome(false, e.message ?: "Could not toggle flashlight.")
        }
    }

    private fun ensureOverlayVisible() {
        try {
            val intent = Intent(activity, LiveVoiceService::class.java)
                .setAction(LiveVoiceService.START_AGENT)
            ContextCompat.startForegroundService(activity, intent)
        } catch (_: Exception) {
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

    private fun waitForAppLaunchChange(previousPackage: String): String? {
        val ownPkg = activity.packageName
        val deadline = System.currentTimeMillis() + LAUNCH_WAIT_TIMEOUT_MS
        while (!cancelled.get() && System.currentTimeMillis() < deadline) {
            val active = MoshiAccessibilityService.getActivePackageName()
            if (active.isNotEmpty() &&
                !active.equals(ownPkg, ignoreCase = true) &&
                !active.equals(previousPackage, ignoreCase = true)
            ) {
                return active
            }
            try {
                Thread.sleep(150L)
            } catch (_: InterruptedException) {
                return null
            }
        }
        val activeAfter = MoshiAccessibilityService.getActivePackageName()
        return if (activeAfter.isNotEmpty() && !activeAfter.equals(ownPkg, ignoreCase = true)) {
            activeAfter
        } else {
            null
        }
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
        private const val LAUNCH_WAIT_TIMEOUT_MS = 4_500L
        private const val CONSENT_PREFS = "moshi.consent.v1"
        private const val KEY_SCREEN_CONSENT_GRANTED = "screen_sharing_consent_v1"
    }
}
