package com.moshi.app.voice

import android.content.Context
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import com.moshi.app.ai.GeminiAccess
import com.moshi.app.ai.GeminiLiveListener
import com.moshi.app.ai.GeminiLiveTransport
import com.moshi.app.ai.LiveSessionConfig
import com.moshi.app.audio.NativeAudioEngine
import com.moshi.app.legacy.NativeAudioListener
import com.moshi.app.legacy.VoiceLifecycleCoordinator
import com.moshi.app.security.KeystoreCredentialStore
import java.util.concurrent.atomic.AtomicLong

interface VoiceSessionEvents {
    fun onStatusMessage(message: String) {}
    fun onSetupComplete() {}
    fun onAmplitude(rmsNormalized: Float)
    fun onTranscript(speaker: String, text: String)
    fun onTurnComplete()
    fun onSessionError(code: String, message: String)
    fun onSessionStopped()
}

/**
 * Coordinates NativeAudioEngine (16kHz in / 24kHz out), GeminiLiveTransport,
 * network connectivity, and VoiceLifecycleCoordinator in Phase D.
 */
class MoshiVoiceSessionOrchestrator(
    private val context: Context,
    private val credentialStore: KeystoreCredentialStore,
    private val geminiAccess: GeminiAccess,
    private val lifecycleCoordinator: VoiceLifecycleCoordinator,
    private val events: VoiceSessionEvents
) {
    private val audioEngine = NativeAudioEngine()
    private val mainHandler = android.os.Handler(android.os.Looper.getMainLooper())
    @Volatile
    private var turnCompletePendingDrain = false
    private val echoSafetyRunnable = Runnable {
        if (isSessionActive) {
            turnCompletePendingDrain = false
            audioEngine.setEchoSuppressed(false)
            lifecycleCoordinator.update(thinking = false, speaking = false)
            LiveVoiceService.updateStatus("Listening", null)
        }
    }
    private val setupTimeoutRunnable = Runnable {
        if (isSessionActive && transport?.isSetupComplete != true) {
            val stage = transport?.connectionStage?.takeIf { it.isNotBlank() && it != "idle" }
                ?: "opening voice socket"
            LiveVoiceService.updateStatus("Error", "Gemini Live connection timed out.")
            events.onSessionError(
                "LIVE_SETUP_TIMEOUT",
                "Gemini Live timed out while $stage. Check Wi-Fi/mobile data (or VPN) and tap mic to retry."
            )
            stop()
        }
    }
    private val lastAmplitudeEmitMs = AtomicLong(0L)
    @Volatile
    private var transport: GeminiLiveTransport? = null

    private fun armEchoSafetyWatchdog() {
        mainHandler.removeCallbacks(echoSafetyRunnable)
        mainHandler.postDelayed(echoSafetyRunnable, 8_000L)
    }

    private fun clearEchoSafetyWatchdog() {
        mainHandler.removeCallbacks(echoSafetyRunnable)
    }

    private fun armSetupTimeout() {
        mainHandler.removeCallbacks(setupTimeoutRunnable)
        mainHandler.postDelayed(setupTimeoutRunnable, 26_000L)
    }

    private fun clearSetupTimeout() {
        mainHandler.removeCallbacks(setupTimeoutRunnable)
    }

    @Volatile
    var isSessionActive: Boolean = false
        private set

    val isSetupComplete: Boolean
        get() = transport?.isSetupComplete == true

    fun start(config: LiveSessionConfig): Boolean {
        if (isSessionActive) return true
        val online = isNetworkAvailable()
        lifecycleCoordinator.update(online = online)
        if (!online) {
            events.onSessionError("OFFLINE", "No active internet connection.")
            return false
        }

        val cred = credentialStore.readApiKey()
        if (cred !is KeystoreCredentialStore.ReadResult.Present) {
            val msg = if (cred is KeystoreCredentialStore.ReadResult.Corrupted) {
                cred.reason
            } else {
                "Gemini API key not configured. Add it in native Settings."
            }
            events.onSessionError("KEY_MISSING", msg)
            return false
        }

        lateinit var liveTransport: GeminiLiveTransport
        liveTransport = GeminiLiveTransport(
            credentialStore = credentialStore,
            geminiAccess = geminiAccess,
            listener = object : GeminiLiveListener {
                override fun onConnectionStage(stage: String) {
                    if (transport !== liveTransport) return
                    if (stage != "ready" && stage != "idle") {
                        LiveVoiceService.updateStatus("Connecting", stage)
                        events.onStatusMessage(stage)
                    }
                }

                override fun onSetupComplete() {
                    if (transport !== liveTransport) return
                    clearSetupTimeout()
                    clearEchoSafetyWatchdog()
                    turnCompletePendingDrain = false
                    lifecycleCoordinator.update(
                        online = true,
                        micActive = true,
                        muted = false,
                        thinking = false,
                        speaking = false,
                        sleeping = false
                    )
                    LiveVoiceService.updateStatus("Listening", "Ready — speak a command.")
                    events.onSetupComplete()
                }

                override fun onAudioPcm24k(pcmBytes: ByteArray) {
                    if (transport !== liveTransport) return
                    turnCompletePendingDrain = false
                    audioEngine.setEchoSuppressed(true)
                    armEchoSafetyWatchdog()
                    lifecycleCoordinator.update(thinking = false, speaking = true)
                    LiveVoiceService.updateStatus("Speaking", null)
                    audioEngine.queuePlaybackPcm24k(pcmBytes)
                }

                override fun onOutputTranscript(text: String) {
                    if (transport !== liveTransport) return
                    LiveVoiceService.updateStatus("Speaking", text)
                    events.onTranscript("assistant", text)
                }

                override fun onInputTranscript(text: String) {
                    if (transport !== liveTransport) return
                    lifecycleCoordinator.update(thinking = true, speaking = false)
                    LiveVoiceService.updateStatus("Thinking", text)
                    events.onTranscript("user", text)
                }

                override fun onInterrupted() {
                    if (transport !== liveTransport) return
                    turnCompletePendingDrain = false
                    clearEchoSafetyWatchdog()
                    audioEngine.clearPlaybackQueue()
                    audioEngine.setEchoSuppressed(false)
                    lifecycleCoordinator.update(thinking = false, speaking = false)
                    LiveVoiceService.updateStatus("Listening", "Interrupted — listening.")
                }

                override fun onTurnComplete() {
                    if (transport !== liveTransport) return
                    if (audioEngine.hasPendingPlayback()) {
                        turnCompletePendingDrain = true
                        armEchoSafetyWatchdog()
                    } else {
                        turnCompletePendingDrain = false
                        clearEchoSafetyWatchdog()
                        audioEngine.setEchoSuppressed(false)
                        lifecycleCoordinator.update(thinking = false, speaking = false)
                        LiveVoiceService.updateStatus("Listening", null)
                    }
                    events.onTurnComplete()
                }

                override fun onError(code: String, message: String) {
                    if (transport !== liveTransport) return
                    clearSetupTimeout()
                    turnCompletePendingDrain = false
                    clearEchoSafetyWatchdog()
                    audioEngine.setEchoSuppressed(false)
                    LiveVoiceService.updateStatus("Error", message)
                    events.onSessionError(code, message)
                    if (
                        code == "KEY_MISSING" ||
                        code == "LIVE_CONNECTION_FAILED" ||
                        code == "LIVE_SETUP_FAILED"
                    ) {
                        stop()
                    }
                }

                override fun onClosed(reason: String) {
                    if (transport !== liveTransport) return
                    clearSetupTimeout()
                    turnCompletePendingDrain = false
                    clearEchoSafetyWatchdog()
                    stop()
                }
            }
        )

        audioEngine.onPlaybackDrained = {
            if (isSessionActive && turnCompletePendingDrain) {
                turnCompletePendingDrain = false
                clearEchoSafetyWatchdog()
                audioEngine.setEchoSuppressed(false)
                lifecycleCoordinator.update(thinking = false, speaking = false)
                LiveVoiceService.updateStatus("Listening", null)
            }
        }

        val audioStarted = audioEngine.start(context, object : NativeAudioListener {
            override fun onMicPcmChunk(pcm16k: ByteArray) {
                if (transport === liveTransport) {
                    liveTransport.sendMicPcm16k(pcm16k)
                }
            }

            override fun onAmplitudeChanged(rmsNormalized: Float) {
                val now = System.currentTimeMillis()
                val prev = lastAmplitudeEmitMs.get()
                if (now - prev >= 33L && lastAmplitudeEmitMs.compareAndSet(prev, now)) {
                    events.onAmplitude(rmsNormalized)
                }
            }

            override fun onAudioSessionError(code: String, message: String) {
                clearSetupTimeout()
                turnCompletePendingDrain = false
                clearEchoSafetyWatchdog()
                audioEngine.setEchoSuppressed(false)
                LiveVoiceService.updateStatus("Error", message)
                events.onSessionError(code, message)
            }
        })

        if (!audioStarted) {
            audioEngine.onPlaybackDrained = null
            liveTransport.disconnect()
            lifecycleCoordinator.update(micActive = false, thinking = false, speaking = false)
            return false
        }

        transport = liveTransport
        isSessionActive = true
        turnCompletePendingDrain = false
        armSetupTimeout()
        liveTransport.connect(config)
        return true
    }

    fun sendText(text: String): Boolean {
        val activeTransport = transport ?: return false
        if (!activeTransport.isSetupComplete) return false
        val sent = activeTransport.sendText(text)
        if (sent) {
            lifecycleCoordinator.update(thinking = true)
        }
        return sent
    }

    fun interrupt() {
        turnCompletePendingDrain = false
        clearEchoSafetyWatchdog()
        audioEngine.clearPlaybackQueue()
        audioEngine.setEchoSuppressed(false)
        transport?.interrupt()
        lifecycleCoordinator.update(thinking = false, speaking = false)
    }

    fun setMuted(muted: Boolean) {
        audioEngine.setMuted(muted)
        lifecycleCoordinator.update(muted = muted)
    }

    fun stop() {
        if (!isSessionActive && transport == null) return
        clearSetupTimeout()
        turnCompletePendingDrain = false
        clearEchoSafetyWatchdog()
        isSessionActive = false
        val prevTransport = transport
        transport = null
        prevTransport?.disconnect()
        audioEngine.onPlaybackDrained = null
        audioEngine.stop()
        lifecycleCoordinator.update(
            online = isNetworkAvailable(),
            micActive = false,
            thinking = false,
            speaking = false
        )
        events.onSessionStopped()
    }

    fun isNetworkAvailable(): Boolean {
        val cm = context.getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager
            ?: return true
        val network: Network = cm.activeNetwork ?: return false
        val caps = cm.getNetworkCapabilities(network) ?: return false
        return caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
    }
}
