package com.moshi.app.bridge

import android.Manifest
import android.app.Activity
import android.app.AlertDialog
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.provider.Settings
import android.webkit.JavascriptInterface
import android.webkit.WebView
import androidx.core.content.ContextCompat
import com.moshi.app.accessibility.MoshiAccessibilityService
import com.moshi.app.actions.DeviceControlExecutor
import com.moshi.app.actions.MobileActions
import com.moshi.app.agent.MoshiScreenAgent
import com.moshi.app.ai.GeminiAccess
import com.moshi.app.ai.LiveSessionConfig
import com.moshi.app.character.CharacterModelManager
import com.moshi.app.commands.HinglishCommandParser
import com.moshi.app.legacy.VoiceLifecycleCoordinator
import com.moshi.app.memory.MemoryLogic
import com.moshi.app.memory.MoshiMemoryDatabase
import com.moshi.app.security.KeystoreCredentialStore
import com.moshi.app.voice.LiveVoiceService
import com.moshi.app.voice.MoshiVoiceSessionOrchestrator
import org.json.JSONArray
import org.json.JSONObject
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean
import javax.net.ssl.HttpsURLConnection

/**
 * Validated JavaScript-to-Native bridge exposed ONLY inside the origin-locked MOSHI WebView.
 * Phase D wires NativeAudioEngine, GeminiLiveTransport, HinglishCommandParser, and SQLite memory
 * while preserving Phase C credential boundaries and confirmation gates.
 */
class MoshiNativeBridge(
    private val activity: Activity,
    private val webViewProvider: () -> WebView?,
    private val credentialStore: KeystoreCredentialStore,
    private val geminiAccess: GeminiAccess,
    private val mobileActions: MobileActions,
    private val deviceControlExecutor: DeviceControlExecutor,
    private val commandParser: HinglishCommandParser,
    private val memoryDatabase: MoshiMemoryDatabase,
    private val voiceOrchestrator: MoshiVoiceSessionOrchestrator,
    private val screenAgent: MoshiScreenAgent,
    private val characterModelManager: CharacterModelManager,
    private val lifecycleCoordinator: VoiceLifecycleCoordinator,
    private val activeModelProvider: () -> String,
    private val onRequestCharacterPicker: () -> Unit,
    private val onStartLiveSession: (LiveSessionConfig?) -> Boolean,
    private val onStopLiveSession: () -> Unit
) {
    private val ioExecutor: ExecutorService = Executors.newFixedThreadPool(3)
    private val activeChatConnections = ConcurrentHashMap<String, HttpsURLConnection>()
    private val cancelledChatRequests = ConcurrentHashMap<String, AtomicBoolean>()

    @JavascriptInterface
    fun getState(): String {
        val activeModel = activeModelProvider()
        val credMeta = credentialStore.metadata(activeModel)
        val models = characterModelManager.listModels()
        return JSONObject()
            .put("platform", "android")
            .put("phase", "D")
            .put("origin", MoshiWebViewHost.ALLOWED_ORIGIN)
            .put("characterState", lifecycleCoordinator.getState().name)
            .put("liveServiceRunning", LiveVoiceService.running)
            .put("nativeVoiceActive", voiceOrchestrator.isSessionActive)
            .put("nativeVoiceSetupComplete", voiceOrchestrator.isSetupComplete)
            .put("overlayVisible", LiveVoiceService.overlayVisible)
            .put(
                "credential",
                JSONObject()
                    .put("isConfigured", credMeta.isConfigured)
                    .put("isVerified", credMeta.isVerified)
                    .put("verifiedModel", credMeta.verifiedModel)
                    .put("providerErrorCode", credMeta.providerErrorCode)
            )
            .put(
                "permissions",
                JSONObject()
                    .put("recordAudio", hasPermission(Manifest.permission.RECORD_AUDIO))
                    .put("readContacts", hasPermission(Manifest.permission.READ_CONTACTS))
                    .put(
                        "postNotifications",
                        Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU ||
                            hasPermission(Manifest.permission.POST_NOTIFICATIONS)
                    )
                    .put("overlay", Settings.canDrawOverlays(activity))
                    .put("accessibility", MoshiAccessibilityService.isEnabled(activity))
                    .put("accessibilityConnected", MoshiAccessibilityService.isRunning())
            )
            .put("importedCharacterCount", models.size)
            .put(
                "legacySlots",
                JSONObject()
                    .put("audioEngine", "active_native_pcm")
                    .put("commandParser", "active_hinglish")
                    .put("liveTransport", "active_bidi_ws")
                    .put("memoryStore", "sqlite_synced")
                    .put(
                        "accessibility",
                        when {
                            MoshiAccessibilityService.isRunning() -> "enabled_interactive"
                            MoshiAccessibilityService.isEnabled(activity) -> "enabled_unbound"
                            else -> "opt_in_disabled"
                        }
                    )
                    .put("callMonitor", "opt_in_disabled")
            )
            .toString()
    }

    @JavascriptInterface
    fun configureKey(rawKey: String?, rawModel: String?): String {
        val trimmedKey = rawKey?.trim().orEmpty()
        val model = rawModel?.trim().orEmpty().ifEmpty { activeModelProvider() }
        if (!trimmedKey.matches(KeystoreCredentialStore.KEY_PATTERN)) {
            return errorJson("KEY_FORMAT_INVALID", "Enter a complete Gemini API key without spaces.")
        }
        if (!model.matches(MODEL_PATTERN)) {
            return errorJson("MODEL_FORMAT_INVALID", "Invalid Gemini model identifier.")
        }

        val requestId = UUID.randomUUID().toString().take(12)
        ioExecutor.execute {
            try {
                // Item 8: Verify candidate key BEFORE overwriting the stored Keystore key.
                geminiAccess.verify(trimmedKey, model, null)
                val saved = credentialStore.saveApiKey(trimmedKey)
                if (!saved) {
                    emitEvent(
                        "onCredentialState",
                        JSONObject()
                            .put("requestId", requestId)
                            .put("ok", false)
                            .put("code", "KEYSTORE_WRITE_FAILED")
                            .put("message", "Key verified, but failed to save encrypted key.")
                    )
                    return@execute
                }
                credentialStore.markVerified(model)
                emitEvent(
                    "onCredentialState",
                    JSONObject()
                        .put("requestId", requestId)
                        .put("ok", true)
                        .put("isConfigured", true)
                        .put("isVerified", true)
                        .put("verifiedModel", model)
                )
            } catch (e: GeminiAccess.Failure) {
                // Keep any previously saved working key intact when verification fails.
                val existingMeta = credentialStore.metadata(model)
                emitEvent(
                    "onCredentialState",
                    JSONObject()
                        .put("requestId", requestId)
                        .put("ok", false)
                        .put("isConfigured", existingMeta.isConfigured)
                        .put("isVerified", existingMeta.isVerified)
                        .put("code", e.code)
                        .put("message", e.message ?: "Key verification failed. Previous key was kept.")
                )
            } catch (e: Exception) {
                val nf = GeminiAccess.networkFailure(e)
                val existingMeta = credentialStore.metadata(model)
                emitEvent(
                    "onCredentialState",
                    JSONObject()
                        .put("requestId", requestId)
                        .put("ok", false)
                        .put("isConfigured", existingMeta.isConfigured)
                        .put("isVerified", existingMeta.isVerified)
                        .put("code", nf.code)
                        .put("message", nf.message ?: "Network error during verification. Previous key was kept.")
                )
            }
        }
        return JSONObject()
            .put("ok", true)
            .put("pending", true)
            .put("requestId", requestId)
            .toString()
    }

    @JavascriptInterface
    fun checkConnection(rawModel: String?): String {
        val model = rawModel?.trim().orEmpty().ifEmpty { activeModelProvider() }
        if (!model.matches(MODEL_PATTERN)) {
            return errorJson("MODEL_FORMAT_INVALID", "Invalid Gemini model identifier.")
        }
        val read = credentialStore.readApiKey()
        if (read !is KeystoreCredentialStore.ReadResult.Present) {
            val code = if (read is KeystoreCredentialStore.ReadResult.Corrupted) "KEY_CORRUPTED" else "KEY_MISSING"
            val msg = if (read is KeystoreCredentialStore.ReadResult.Corrupted) read.reason else "No Gemini API key configured."
            return errorJson(code, msg)
        }
        val requestId = UUID.randomUUID().toString().take(12)
        ioExecutor.execute {
            try {
                geminiAccess.verify(read.apiKey, model, null)
                credentialStore.markVerified(model)
                emitEvent(
                    "onCredentialState",
                    JSONObject()
                        .put("requestId", requestId)
                        .put("ok", true)
                        .put("isConfigured", true)
                        .put("isVerified", true)
                        .put("verifiedModel", model)
                )
            } catch (e: GeminiAccess.Failure) {
                credentialStore.recordProviderError(e.code, clearVerification = true)
                emitEvent(
                    "onCredentialState",
                    JSONObject()
                        .put("requestId", requestId)
                        .put("ok", false)
                        .put("code", e.code)
                        .put("message", e.message ?: "Verification failed.")
                )
            } catch (e: Exception) {
                val nf = GeminiAccess.networkFailure(e)
                emitEvent(
                    "onCredentialState",
                    JSONObject()
                        .put("requestId", requestId)
                        .put("ok", false)
                        .put("code", nf.code)
                        .put("message", nf.message ?: "Network error.")
                )
            }
        }
        return JSONObject().put("ok", true).put("pending", true).put("requestId", requestId).toString()
    }

    @JavascriptInterface
    fun clearKey(): String {
        val cleared = credentialStore.clear()
        return JSONObject().put("ok", cleared).toString()
    }

    @JavascriptInterface
    fun mintLiveToken(): String {
        val read = credentialStore.readApiKey()
        if (read !is KeystoreCredentialStore.ReadResult.Present) {
            val code = if (read is KeystoreCredentialStore.ReadResult.Corrupted) "KEY_CORRUPTED" else "KEY_MISSING"
            val msg = if (read is KeystoreCredentialStore.ReadResult.Corrupted) read.reason else "Configure a Gemini API key first."
            return errorJson(code, msg)
        }
        val requestId = UUID.randomUUID().toString().take(12)
        ioExecutor.execute {
            try {
                val token = geminiAccess.createLiveToken(read.apiKey, null)
                emitEvent(
                    "onLiveToken",
                    JSONObject()
                        .put("requestId", requestId)
                        .put("ok", true)
                        .put("token", token)
                )
            } catch (e: GeminiAccess.Failure) {
                credentialStore.recordProviderError(e.code, clearVerification = e.status == 401 || e.status == 403)
                emitEvent(
                    "onLiveToken",
                    JSONObject()
                        .put("requestId", requestId)
                        .put("ok", false)
                        .put("code", e.code)
                        .put("message", e.message ?: "Failed to mint Live API token.")
                )
            } catch (e: Exception) {
                val nf = GeminiAccess.networkFailure(e)
                emitEvent(
                    "onLiveToken",
                    JSONObject()
                        .put("requestId", requestId)
                        .put("ok", false)
                        .put("code", nf.code)
                        .put("message", nf.message ?: "Could not mint Live API token.")
                )
            }
        }
        return JSONObject().put("ok", true).put("pending", true).put("requestId", requestId).toString()
    }

    @JavascriptInterface
    fun sendNativeChat(requestId: String?, payloadJson: String?): String {
        val reqId = requestId?.trim().orEmpty()
        if (!reqId.matches(ACTION_ID_PATTERN)) {
            return errorJson("INVALID_REQUEST_ID", "Invalid chat request ID.")
        }
        val raw = payloadJson.orEmpty()
        if (raw.isBlank() || raw.length > MAX_SYNC_BYTES) {
            return errorJson("INVALID_PAYLOAD", "Chat payload missing or too large.")
        }
        val parsed = try {
            JSONObject(raw)
        } catch (_: Exception) {
            return errorJson("INVALID_PAYLOAD", "Malformed chat request JSON.")
        }
        val message = parsed.optString("message").trim()
        if (message.isEmpty() || message.length > 4000) {
            return errorJson("INVALID_MESSAGE", "Message must be between 1 and 4000 characters.")
        }
        val read = credentialStore.readApiKey()
        if (read !is KeystoreCredentialStore.ReadResult.Present) {
            val code = if (read is KeystoreCredentialStore.ReadResult.Corrupted) "KEY_CORRUPTED" else "KEY_MISSING"
            val msg = if (read is KeystoreCredentialStore.ReadResult.Corrupted) {
                read.reason
            } else {
                "Add your Gemini API key in Config → Android Native Bridge first."
            }
            return errorJson(code, msg)
        }
        val model = parsed.optString("model").trim().ifEmpty { activeModelProvider() }
        val systemPrompt = parsed.optString("systemPrompt")
        val history = parsed.optJSONArray("history")

        val cancelFlag = AtomicBoolean(false)
        cancelledChatRequests[reqId] = cancelFlag

        ioExecutor.execute {
            try {
                val reply = geminiAccess.sendChat(
                    read.apiKey,
                    model,
                    systemPrompt,
                    history,
                    message
                ) { connection ->
                    if (connection != null) {
                        activeChatConnections[reqId] = connection
                        if (cancelFlag.get()) {
                            connection.disconnect()
                        }
                    } else {
                        activeChatConnections.remove(reqId)
                    }
                }
                if (cancelFlag.get()) return@execute
                emitEvent(
                    "onNativeChatResult",
                    JSONObject()
                        .put("requestId", reqId)
                        .put("ok", true)
                        .put("text", reply)
                )
            } catch (e: GeminiAccess.Failure) {
                if (cancelFlag.get()) return@execute
                credentialStore.recordProviderError(
                    e.code,
                    clearVerification = e.status == 401 || e.status == 403
                )
                emitEvent(
                    "onNativeChatResult",
                    JSONObject()
                        .put("requestId", reqId)
                        .put("ok", false)
                        .put("code", e.code)
                        .put("message", e.message ?: "Gemini request failed.")
                )
            } catch (e: Exception) {
                if (cancelFlag.get()) return@execute
                val nf = GeminiAccess.networkFailure(e)
                emitEvent(
                    "onNativeChatResult",
                    JSONObject()
                        .put("requestId", reqId)
                        .put("ok", false)
                        .put("code", nf.code)
                        .put("message", nf.message ?: "Could not reach Gemini.")
                )
            } finally {
                activeChatConnections.remove(reqId)
                cancelledChatRequests.remove(reqId)
            }
        }
        return JSONObject().put("ok", true).put("pending", true).put("requestId", reqId).toString()
    }

    @JavascriptInterface
    fun cancelNativeChat(requestId: String?): String {
        val reqId = requestId?.trim().orEmpty()
        if (!reqId.matches(ACTION_ID_PATTERN)) {
            return errorJson("INVALID_REQUEST_ID", "Invalid chat request ID.")
        }
        cancelledChatRequests[reqId]?.set(true)
        activeChatConnections.remove(reqId)?.let { conn ->
            Thread({
                try {
                    conn.disconnect()
                } catch (_: Exception) {
                }
            }, "moshi-chat-cancel").apply { isDaemon = true }.start()
        }
        return JSONObject().put("ok", true).put("cancelled", true).put("requestId", reqId).toString()
    }

    @JavascriptInterface
    fun mobileAction(id: String?, name: String?, argsJson: String?): String {
        if (id == null || !id.matches(ACTION_ID_PATTERN)) {
            return errorJson("INVALID_ACTION_ID", "Action ID must match [A-Za-z0-9-]{1,80}.")
        }
        if (name != "mobile_action") {
            return errorJson("UNSUPPORTED_TOOL", "Only registered mobile_action tools are allowed.")
        }
        val payload = argsJson ?: "{}"
        if (payload.length > MAX_ARGS_BYTES) {
            return errorJson("PAYLOAD_TOO_LARGE", "Action payload exceeds maximum size.")
        }
        activity.runOnUiThread {
            mobileActions.execute(id, name, payload)
        }
        return JSONObject().put("ok", true).put("accepted", true).put("id", id).toString()
    }

    @JavascriptInterface
    fun cancelMobileAction(id: String?): String {
        if (id == null || !id.matches(ACTION_ID_PATTERN)) {
            return errorJson("INVALID_ACTION_ID", "Invalid action ID.")
        }
        activity.runOnUiThread {
            mobileActions.cancel(id)
        }
        return JSONObject().put("ok", true).toString()
    }

    @JavascriptInterface
    fun startLiveSession(): String {
        activity.runOnUiThread {
            onStartLiveSession(null)
        }
        return JSONObject().put("ok", true).put("requested", true).toString()
    }

    @JavascriptInterface
    fun stopLiveSession(): String {
        activity.runOnUiThread {
            onStopLiveSession()
        }
        return JSONObject().put("ok", true).toString()
    }

    @JavascriptInterface
    fun startNativeVoicePipeline(configJson: String?): String {
        val parsed = try {
            if (configJson.isNullOrBlank()) JSONObject() else JSONObject(configJson)
        } catch (_: Exception) {
            return errorJson("INVALID_CONFIG", "Malformed voice pipeline configuration JSON.")
        }
        val historyArr = parsed.optJSONArray("recentHistory")
        val historyBuilder = StringBuilder()
        if (historyArr != null) {
            val start = (historyArr.length() - 8).coerceAtLeast(0)
            for (i in start until historyArr.length()) {
                val item = historyArr.optJSONObject(i) ?: continue
                val role = if (item.optString("role") == "assistant") "MOSHI" else "User"
                val text = item.optString("text").replace(Regex("\\s+"), " ").trim().take(220)
                if (text.isNotEmpty()) {
                    if (historyBuilder.isNotEmpty()) historyBuilder.append('\n')
                    historyBuilder.append(role).append(": ").append(text)
                }
            }
        }
        val speechRate = parsed.optDouble("speechRate", 1.0)
            .let { if (it.isNaN() || it.isInfinite()) 1.0 else it.coerceIn(0.75, 1.35) }
        val config = LiveSessionConfig(
            modelId = parsed.optString("modelId").ifBlank { "models/gemini-4-live" }.take(120),
            voiceName = parsed.optString("voiceName").ifBlank { "Leda" }.take(32),
            voiceStyle = parsed.optString("voiceStyle").ifBlank { "vtuber" }.take(24),
            userName = parsed.optString("userName").ifBlank { "Friend" }.take(40),
            personality = parsed.optString("personality").ifBlank { "gf" }.take(24),
            preferredLanguage = parsed.optString("preferredLanguage").ifBlank { "hinglish" }.take(24),
            responseLength = parsed.optString("responseLength").ifBlank { "concise" }.take(24),
            speechRate = speechRate,
            recentHistory = historyBuilder.toString().take(1800),
            accessibilityStatus = MoshiAccessibilityService.getServiceState(activity)
        )
        activity.runOnUiThread {
            onStartLiveSession(config)
        }
        return JSONObject().put("ok", true).put("requested", true).toString()
    }

    @JavascriptInterface
    fun stopNativeVoicePipeline(): String {
        activity.runOnUiThread {
            onStopLiveSession()
        }
        return JSONObject().put("ok", true).toString()
    }

    @JavascriptInterface
    fun setNativeVoiceMuted(muted: Boolean): String {
        voiceOrchestrator.setMuted(muted)
        return JSONObject().put("ok", true).put("muted", muted).toString()
    }

    @JavascriptInterface
    fun sendNativeVoiceText(text: String?): String {
        val clean = text?.trim().orEmpty()
        if (clean.isEmpty() || clean.length > 2000) {
            return errorJson("INVALID_TEXT", "Voice text must be between 1 and 2000 characters.")
        }
        val accepted = voiceOrchestrator.sendText(clean)
        if (!accepted) {
            return errorJson("LIVE_NOT_CONNECTED", "Native Live Voice is not connected yet.")
        }
        return JSONObject().put("ok", true).toString()
    }

    @JavascriptInterface
    fun interruptNativeVoice(): String {
        voiceOrchestrator.interrupt()
        return JSONObject().put("ok", true).toString()
    }

    @JavascriptInterface
    fun parseOfflineCommand(text: String?): String {
        val parsed = commandParser.parse(text.orEmpty())
            ?: return JSONObject().put("ok", true).put("matched", false).toString()
        val paramsJson = JSONObject()
        for ((k, v) in parsed.params) {
            paramsJson.put(k, v)
        }
        return JSONObject()
            .put("ok", true)
            .put("matched", true)
            .put("type", parsed.type)
            .put("params", paramsJson)
            .put("requiresConfirmation", parsed.requiresConfirmation)
            .toString()
    }

    @JavascriptInterface
    fun executeParsedCommand(id: String?, text: String?): String {
        if (id == null || !id.matches(ACTION_ID_PATTERN)) {
            return errorJson("INVALID_ACTION_ID", "Action ID must match [A-Za-z0-9-]{1,80}.")
        }
        val parsed = commandParser.parse(text.orEmpty())
            ?: return errorJson("NO_MATCH", "No offline Android command matched.")
        val result = deviceControlExecutor.executeCommand(id, parsed)
        return JSONObject().put("ok", true).put("result", result).toString()
    }

    @JavascriptInterface
    fun listNativeMemories(): String {
        val arr = JSONArray()
        for (entry in memoryDatabase.getAllMemories()) {
            arr.put(entry.toJson())
        }
        return JSONObject().put("ok", true).put("memories", arr).toString()
    }

    @JavascriptInterface
    fun upsertNativeMemory(key: String?, value: String?, category: String?, source: String?): String {
        return try {
            val saved = memoryDatabase.upsertMemory(
                keyRaw = key.orEmpty(),
                valueRaw = value.orEmpty(),
                categoryRaw = category,
                sourceRaw = source
            )
            JSONObject().put("ok", true).put("entry", saved.toJson()).toString()
        } catch (e: IllegalArgumentException) {
            errorJson("INVALID_MEMORY", e.message ?: "Memory key and value are required.")
        }
    }

    @JavascriptInterface
    fun deleteNativeMemory(id: String?): String {
        val clean = id?.trim().orEmpty()
        if (clean.isEmpty() || clean.length > 80) {
            return errorJson("INVALID_MEMORY_ID", "Invalid memory ID.")
        }
        val deleted = memoryDatabase.deleteMemory(clean)
        return JSONObject().put("ok", true).put("deleted", deleted).toString()
    }

    @JavascriptInterface
    fun clearNativeMemories(): String {
        activity.runOnUiThread {
            AlertDialog.Builder(activity)
                .setTitle("Clear all saved MOSHI memories?")
                .setMessage("This will erase all locally stored memories from Android SQLite storage.")
                .setPositiveButton("Delete All") { _, _ ->
                    val count = memoryDatabase.clearAllMemories()
                    emitEvent(
                        "onMemoriesCleared",
                        JSONObject().put("ok", true).put("deletedCount", count)
                    )
                }
                .setNegativeButton("Cancel") { _, _ ->
                    emitEvent(
                        "onMemoriesCleared",
                        JSONObject().put("ok", false).put("cancelled", true)
                    )
                }
                .show()
        }
        return JSONObject().put("ok", true).put("pendingConfirmation", true).toString()
    }

    @JavascriptInterface
    fun syncMemoriesFromWeb(rawJson: String?): String {
        val payload = rawJson.orEmpty()
        if (payload.length > MAX_SYNC_BYTES) {
            return errorJson("PAYLOAD_TOO_LARGE", "Memory sync payload exceeds limit.")
        }
        if (!MemoryLogic.shouldAllowSyncArray(payload)) {
            return JSONObject()
                .put("ok", true)
                .put("syncedCount", 0)
                .put("skippedEmpty", true)
                .toString()
        }
        val imported = memoryDatabase.replaceFromJsonArray(payload)
        return JSONObject().put("ok", true).put("syncedCount", imported).toString()
    }

    @JavascriptInterface
    fun saveMoshiPrefsNative(rawJson: String?): String {
        val payload = rawJson.orEmpty()
        if (payload.isBlank() || payload.length > MAX_SYNC_BYTES) {
            return errorJson("INVALID_PREFS", "Preferences JSON invalid or too large.")
        }
        return try {
            JSONObject(payload) // Validate JSON syntax before persisting
            memoryDatabase.saveMoshiPrefsJson(payload)
            JSONObject().put("ok", true).toString()
        } catch (_: Exception) {
            errorJson("INVALID_PREFS", "Malformed moshi_prefs JSON.")
        }
    }

    @JavascriptInterface
    fun loadMoshiPrefsNative(): String {
        val raw = memoryDatabase.loadMoshiPrefsJson()
        return JSONObject()
            .put("ok", true)
            .put("hasPrefs", raw != null)
            .put("prefsJson", raw ?: JSONObject.NULL)
            .toString()
    }

    @JavascriptInterface
    fun requestCharacterImport(): String {
        activity.runOnUiThread {
            onRequestCharacterPicker()
        }
        return JSONObject().put("ok", true).put("pickerLaunched", true).toString()
    }

    @JavascriptInterface
    fun listImportedCharacters(): String {
        val arr = JSONArray()
        for (item in characterModelManager.listModels()) {
            arr.put(
                item.toJson()
                    .put("statusMessage", characterModelManager.describeStatus(item))
            )
        }
        return JSONObject().put("ok", true).put("models", arr).toString()
    }

    @JavascriptInterface
    fun deleteImportedCharacter(id: String?): String {
        if (id == null || !id.matches(MODEL_ID_PATTERN)) {
            return errorJson("INVALID_MODEL_ID", "Invalid character model ID.")
        }
        val deleted = characterModelManager.deleteModel(id)
        return JSONObject().put("ok", deleted).toString()
    }

    @JavascriptInterface
    fun openAppSettings(): String {
        activity.runOnUiThread {
            val intent = Intent(
                Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                Uri.fromParts("package", activity.packageName, null)
            )
            activity.startActivity(intent)
        }
        return JSONObject().put("ok", true).toString()
    }

    @JavascriptInterface
    fun openOverlaySettings(): String {
        activity.runOnUiThread {
            val intent = Intent(
                Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
                Uri.parse("package:${activity.packageName}")
            )
            activity.startActivity(intent)
        }
        return JSONObject().put("ok", true).toString()
    }

    @JavascriptInterface
    fun openBatterySettings(): String {
        activity.runOnUiThread {
            val intent = Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS)
            try {
                activity.startActivity(intent)
            } catch (_: Exception) {
                activity.startActivity(
                    Intent(
                        Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                        Uri.fromParts("package", activity.packageName, null)
                    )
                )
            }
        }
        return JSONObject().put("ok", true).toString()
    }

    @JavascriptInterface
    fun openAccessibilitySettings(): String {
        activity.runOnUiThread {
            val intent = Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS)
            try {
                activity.startActivity(intent)
            } catch (_: Exception) {
                activity.startActivity(
                    Intent(
                        Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                        Uri.fromParts("package", activity.packageName, null)
                    )
                )
            }
        }
        return JSONObject().put("ok", true).toString()
    }

    @JavascriptInterface
    fun getScreenContext(): String {
        if (!MoshiAccessibilityService.isRunning()) {
            val paused = MoshiAccessibilityService.isEnabled(activity)
            val msg = if (paused) {
                "MOSHI Device Control is ON in Settings, but Android paused it. Toggle it OFF and back ON in Settings -> Accessibility."
            } else {
                "Enable 'MOSHI Device Control' in Settings -> Accessibility first."
            }
            return JSONObject()
                .put("ok", false)
                .put("canSeeScreen", false)
                .put("protectedContent", false)
                .put("outcome", if (paused) "UNAVAILABLE" else "NEEDS_PERMISSION")
                .put("code", if (paused) "SERVICE_DISCONNECTED" else "PERMISSION_REQUIRED")
                .put("message", msg)
                .toString()
        }
        return MoshiAccessibilityService.readScreenContext().toString()
    }

    @JavascriptInterface
    fun startAutonomousTask(goal: String?): String = screenAgent.start(goal.orEmpty()).toString()

    @JavascriptInterface
    fun stopAutonomousTask(): String = screenAgent.stop().toString()

    @JavascriptInterface
    fun getAutonomousTaskState(): String = screenAgent.getStateJson().toString()

    fun emitEvent(eventName: String, payload: JSONObject) {
        if (!eventName.matches(EVENT_NAME_PATTERN)) return
        val safePayload = payload.toString()
            .replace("\u2028", "\\u2028")
            .replace("\u2029", "\\u2029")
        activity.runOnUiThread {
            val view = webViewProvider() ?: return@runOnUiThread
            if (!MoshiWebViewHost.isTrustedAppUrl(view.url)) return@runOnUiThread
            val script = "window.MoshiEvents && window.MoshiEvents['$eventName'] && window.MoshiEvents['$eventName']($safePayload);"
            view.evaluateJavascript(script, null)
        }
    }

    fun shutdown() {
        screenAgent.shutdown()
        ioExecutor.shutdownNow()
    }

    private fun hasPermission(permission: String): Boolean =
        ContextCompat.checkSelfPermission(activity, permission) == PackageManager.PERMISSION_GRANTED

    private fun errorJson(code: String, message: String): String =
        JSONObject()
            .put("ok", false)
            .put("code", code)
            .put("message", message)
            .toString()

    companion object {
        const val BRIDGE_NAME = "MoshiNative"
        private const val MAX_ARGS_BYTES = 8192
        private const val MAX_SYNC_BYTES = 65536
        private val MODEL_PATTERN = Regex("[A-Za-z0-9._-]{1,100}")
        private val ACTION_ID_PATTERN = Regex("[A-Za-z0-9-]{1,80}")
        private val MODEL_ID_PATTERN = Regex("[A-Za-z0-9-]{4,32}")
        private val EVENT_NAME_PATTERN = Regex("[A-Za-z0-9_]{1,48}")
    }
}
