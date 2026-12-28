package com.moshi.app.audio

import android.Manifest
import android.annotation.SuppressLint
import android.content.Context
import android.content.pm.PackageManager
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioFormat
import android.media.AudioManager
import android.media.AudioRecord
import android.media.AudioTrack
import android.media.MediaRecorder
import android.media.audiofx.AcousticEchoCanceler
import android.media.audiofx.NoiseSuppressor
import android.os.Handler
import android.os.Looper
import android.util.Log
import androidx.core.content.ContextCompat
import com.moshi.app.legacy.NativeAudioConfig
import com.moshi.app.legacy.NativeAudioEngineContract
import com.moshi.app.legacy.NativeAudioListener
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import java.util.concurrent.ConcurrentLinkedQueue
import kotlin.math.sqrt

/**
 * Native 16 kHz mono PCM capture + 24 kHz mono PCM AI assistant playback.
 * Uses non-call assistant audio configuration (VOICE_RECOGNITION/MIC capture and
 * USAGE_ASSISTANT + CONTENT_TYPE_SPEECH playback with transient duckable audio focus)
 * so Android never classifies MOSHI's voice session as an active phone or VoIP call.
 * Never modifies AudioManager.mode, Bluetooth SCO, or Telecom/ConnectionService state.
 */
class NativeAudioEngine(
    private val config: NativeAudioConfig = NativeAudioConfig()
) : NativeAudioEngineContract {

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private val mainHandler = Handler(Looper.getMainLooper())
    private val playbackQueue = ConcurrentLinkedQueue<ByteArray>()
    private val assistantAudioAttributes: AudioAttributes by lazy {
        AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_ASSISTANT)
            .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
            .build()
    }

    private var audioManager: AudioManager? = null
    private var focusRequest: AudioFocusRequest? = null

    @Volatile
    private var audioRecord: AudioRecord? = null
    @Volatile
    private var audioTrack: AudioTrack? = null
    private var echoCanceler: AcousticEchoCanceler? = null
    private var noiseSuppressor: NoiseSuppressor? = null

    private var recordingJob: Job? = null
    private var playbackJob: Job? = null
    private var listener: NativeAudioListener? = null

    @Volatile
    private var recordingActive = false

    @Volatile
    private var playbackActive = false

    @Volatile
    private var muted = false

    @Volatile
    private var echoSuppressed = false

    @Volatile
    private var hasAudioFocus = false

    @Volatile
    private var focusDuckActive = false

    @Volatile
    private var lastPlaybackWriteMs = 0L

    @Volatile
    private var playbackDrainPending = false

    private val focusChangeListener = AudioManager.OnAudioFocusChangeListener { focusChange ->
        val nextVolume = resolvePlaybackVolumeForFocusChange(focusChange)
        when (focusChange) {
            AudioManager.AUDIOFOCUS_GAIN -> {
                hasAudioFocus = true
                focusDuckActive = false
                if (nextVolume != null) applyTrackVolume(nextVolume)
            }
            AudioManager.AUDIOFOCUS_LOSS_TRANSIENT_CAN_DUCK -> {
                focusDuckActive = true
                if (nextVolume != null) applyTrackVolume(nextVolume)
            }
            AudioManager.AUDIOFOCUS_LOSS_TRANSIENT -> {
                hasAudioFocus = false
                focusDuckActive = false
                clearPlaybackQueueInternal(abandonFocus = false)
            }
            AudioManager.AUDIOFOCUS_LOSS -> {
                hasAudioFocus = false
                focusDuckActive = false
                clearPlaybackQueueInternal(abandonFocus = true)
            }
        }
    }

    var onPlaybackDrained: (() -> Unit)? = null

    override val isReady: Boolean
        get() = recordingActive && playbackActive

    override val isRecording: Boolean
        get() = recordingActive

    override val isPlaying: Boolean
        get() = playbackActive

    fun hasPendingPlayback(): Boolean {
        if (!playbackQueue.isEmpty()) return true
        val lastWrite = lastPlaybackWriteMs
        return lastWrite > 0L && (System.currentTimeMillis() - lastWrite) < PLAYBACK_TAIL_MS
    }

    override fun start(context: Context, listener: NativeAudioListener): Boolean {
        this.listener = listener
        val hasRecordPermission = ContextCompat.checkSelfPermission(
            context,
            Manifest.permission.RECORD_AUDIO
        ) == PackageManager.PERMISSION_GRANTED

        if (!hasRecordPermission) {
            listener.onAudioSessionError(
                "RECORD_AUDIO_DENIED",
                "Microphone permission is required before starting voice capture."
            )
            return false
        }

        audioManager = context.applicationContext.getSystemService(Context.AUDIO_SERVICE) as? AudioManager
        focusDuckActive = false

        val recOk = startRecording()
        val playOk = startPlayback()
        if (!recOk || !playOk) {
            stop()
            listener.onAudioSessionError(
                "AUDIO_INIT_FAILED",
                "Could not initialize Android audio hardware for 16kHz/24kHz PCM."
            )
            return false
        }
        return true
    }

    override fun stop() {
        stopRecording()
        stopPlayback()
        abandonPlaybackFocus()
        audioManager = null
        hasAudioFocus = false
        focusDuckActive = false
        muted = false
        echoSuppressed = false
        lastPlaybackWriteMs = 0L
        playbackDrainPending = false
        listener = null
    }

    override fun queuePlaybackPcm24k(pcmData: ByteArray) {
        if (pcmData.isEmpty()) return
        if (isRealCallActive(audioManager)) {
            return
        }
        while (playbackQueue.size >= MAX_PLAYBACK_CHUNKS) {
            playbackQueue.poll()
        }
        playbackDrainPending = true
        playbackQueue.offer(pcmData)
    }

    override fun clearPlaybackQueue() {
        clearPlaybackQueueInternal(abandonFocus = true)
    }

    private fun clearPlaybackQueueInternal(abandonFocus: Boolean) {
        playbackQueue.clear()
        lastPlaybackWriteMs = 0L
        playbackDrainPending = false
        try {
            val track = audioTrack
            if (track != null && track.state == AudioTrack.STATE_INITIALIZED) {
                track.pause()
                track.flush()
                if (playbackActive) {
                    track.play()
                }
            }
        } catch (e: Exception) {
            Log.w(TAG, "clearPlaybackQueue warning: ${e.message}")
        }
        if (abandonFocus) {
            abandonPlaybackFocus()
        }
    }

    private fun applyTrackVolume(volume: Float) {
        try {
            val track = audioTrack
            if (track != null && track.state == AudioTrack.STATE_INITIALIZED) {
                track.setVolume(volume.coerceIn(0f, 1f))
            }
        } catch (e: Exception) {
            Log.w(TAG, "applyTrackVolume warning: ${e.message}")
        }
    }

    private fun isRealCallActive(am: AudioManager?): Boolean {
        val mode = try {
            am?.mode ?: AudioManager.MODE_NORMAL
        } catch (_: Exception) {
            AudioManager.MODE_NORMAL
        }
        return mode == AudioManager.MODE_IN_CALL || mode == AudioManager.MODE_IN_COMMUNICATION
    }

    private fun requestPlaybackFocus(): Boolean {
        if (isRealCallActive(audioManager)) return false
        if (hasAudioFocus) return true
        val am = audioManager ?: return true
        return try {
            val req = focusRequest ?: AudioFocusRequest.Builder(
                AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK
            )
                .setAudioAttributes(assistantAudioAttributes)
                .setWillPauseWhenDucked(false)
                .setAcceptsDelayedFocusGain(false)
                .setOnAudioFocusChangeListener(focusChangeListener, mainHandler)
                .build()
                .also { focusRequest = it }
            val result = am.requestAudioFocus(req)
            val granted = result == AudioManager.AUDIOFOCUS_REQUEST_GRANTED
            hasAudioFocus = granted
            if (granted && !focusDuckActive) {
                applyTrackVolume(FULL_VOLUME)
            }
            granted
        } catch (e: Exception) {
            Log.w(TAG, "requestPlaybackFocus warning: ${e.message}")
            true
        }
    }

    private fun abandonPlaybackFocus() {
        val am = audioManager
        val req = focusRequest
        hasAudioFocus = false
        focusDuckActive = false
        if (am != null && req != null) {
            try {
                am.abandonAudioFocusRequest(req)
            } catch (e: Exception) {
                Log.w(TAG, "abandonPlaybackFocus warning: ${e.message}")
            }
        }
    }

    override fun setMuted(muted: Boolean) {
        this.muted = muted
    }

    override fun setEchoSuppressed(suppressed: Boolean) {
        this.echoSuppressed = suppressed
    }

    @SuppressLint("MissingPermission")
    private fun startRecording(): Boolean {
        if (recordingActive) return true
        val minBuf = AudioRecord.getMinBufferSize(
            config.micSampleRateHz,
            AudioFormat.CHANNEL_IN_MONO,
            AudioFormat.ENCODING_PCM_16BIT
        )
        if (minBuf <= 0) {
            Log.e(TAG, "Invalid AudioRecord minBufferSize: $minBuf")
            return false
        }
        val bufSize = minBuf.coerceAtLeast(config.micBufferBytes * 4)

        var candidate: AudioRecord? = null
        for (source in NON_CALL_AUDIO_SOURCES) {
            candidate = createAudioRecord(source, bufSize)
            if (candidate != null) break
        }
        val selectedRecord = candidate ?: return false

        audioRecord = selectedRecord
        attachHardwareEffects(selectedRecord.audioSessionId)

        return try {
            selectedRecord.startRecording()
            recordingActive = true
            recordingJob = scope.launch {
                val buffer = ByteArray(config.micBufferBytes)
                while (isActive && recordingActive) {
                    try {
                        val read = audioRecord?.read(buffer, 0, buffer.size) ?: -1
                        if (read > 0) {
                            // Always drain AudioRecord so stale speaker echo never leaks when un-suppressed.
                            if (!muted && !echoSuppressed) {
                                val chunk = buffer.copyOf(read)
                                listener?.onMicPcmChunk(chunk)
                                listener?.onAmplitudeChanged(calculateRmsNormalized(chunk))
                            }
                        } else if (read < 0) {
                            delay(25)
                        }
                    } catch (e: Exception) {
                        Log.w(TAG, "Audio capture read warning: ${e.message}")
                        delay(80)
                    }
                }
            }
            true
        } catch (e: Exception) {
            Log.e(TAG, "startRecording failed: ${e.message}")
            stopRecording()
            false
        }
    }

    @SuppressLint("MissingPermission")
    private fun createAudioRecord(source: Int, bufSize: Int): AudioRecord? {
        return try {
            val ar = AudioRecord(
                source,
                config.micSampleRateHz,
                AudioFormat.CHANNEL_IN_MONO,
                AudioFormat.ENCODING_PCM_16BIT,
                bufSize
            )
            if (ar.state == AudioRecord.STATE_INITIALIZED) {
                ar
            } else {
                ar.release()
                null
            }
        } catch (_: Exception) {
            null
        }
    }

    private fun attachHardwareEffects(sessionId: Int) {
        try {
            if (AcousticEchoCanceler.isAvailable()) {
                echoCanceler = AcousticEchoCanceler.create(sessionId)?.apply {
                    enabled = true
                }
            }
        } catch (e: Exception) {
            Log.w(TAG, "AEC unavailable: ${e.message}")
        }
        try {
            if (NoiseSuppressor.isAvailable()) {
                noiseSuppressor = NoiseSuppressor.create(sessionId)?.apply {
                    enabled = true
                }
            }
        } catch (e: Exception) {
            Log.w(TAG, "NS unavailable: ${e.message}")
        }
    }

    private fun startPlayback(): Boolean {
        if (playbackActive) return true
        val minBuf = AudioTrack.getMinBufferSize(
            config.playbackSampleRateHz,
            AudioFormat.CHANNEL_OUT_MONO,
            AudioFormat.ENCODING_PCM_16BIT
        )
        if (minBuf <= 0) {
            Log.e(TAG, "Invalid AudioTrack minBufferSize: $minBuf")
            return false
        }

        return try {
            val track = AudioTrack.Builder()
                .setAudioAttributes(assistantAudioAttributes)
                .setAudioFormat(
                    AudioFormat.Builder()
                        .setSampleRate(config.playbackSampleRateHz)
                        .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
                        .setChannelMask(AudioFormat.CHANNEL_OUT_MONO)
                        .build()
                )
                .setBufferSizeInBytes(minBuf.coerceAtLeast(config.playbackBufferBytes * 4))
                .setTransferMode(AudioTrack.MODE_STREAM)
                .build()

            if (track.state != AudioTrack.STATE_INITIALIZED) {
                track.release()
                return false
            }

            track.setVolume(if (focusDuckActive) DUCK_VOLUME else FULL_VOLUME)
            audioTrack = track
            track.play()
            playbackActive = true
            playbackJob = scope.launch {
                while (isActive && playbackActive) {
                    try {
                        val chunk = playbackQueue.poll()
                        if (chunk != null && chunk.isNotEmpty()) {
                            if (!requestPlaybackFocus() && isRealCallActive(audioManager)) {
                                continue
                            }
                            audioTrack?.write(chunk, 0, chunk.size)
                            lastPlaybackWriteMs = System.currentTimeMillis()
                            playbackDrainPending = true
                            listener?.onAmplitudeChanged(calculateRmsNormalized(chunk))
                        } else {
                            if (playbackDrainPending && !hasPendingPlayback()) {
                                playbackDrainPending = false
                                abandonPlaybackFocus()
                                onPlaybackDrained?.invoke()
                            }
                            delay(10)
                        }
                    } catch (e: Exception) {
                        Log.w(TAG, "Audio playback warning: ${e.message}")
                        delay(80)
                    }
                }
            }
            true
        } catch (e: Exception) {
            Log.e(TAG, "startPlayback failed: ${e.message}")
            stopPlayback()
            false
        }
    }

    private fun stopRecording() {
        recordingActive = false
        recordingJob?.cancel()
        recordingJob = null
        val ec = echoCanceler
        echoCanceler = null
        try {
            ec?.release()
        } catch (_: Exception) {
        }
        val ns = noiseSuppressor
        noiseSuppressor = null
        try {
            ns?.release()
        } catch (_: Exception) {
        }
        val rec = audioRecord
        audioRecord = null
        try {
            rec?.stop()
        } catch (_: Exception) {
        }
        try {
            rec?.release()
        } catch (_: Exception) {
        }
    }

    private fun stopPlayback() {
        playbackActive = false
        playbackJob?.cancel()
        playbackJob = null
        playbackQueue.clear()
        val track = audioTrack
        audioTrack = null
        try {
            track?.stop()
        } catch (_: Exception) {
        }
        try {
            track?.release()
        } catch (_: Exception) {
        }
    }

    companion object {
        private const val TAG = "MoshiAudioEngine"
        private const val MAX_PLAYBACK_CHUNKS = 250
        private const val PLAYBACK_TAIL_MS = 350L
        private const val FULL_VOLUME = 1.0f
        private const val DUCK_VOLUME = 0.25f

        /**
         * Non-call microphone capture priority order.
         * Explicitly excludes VOICE_COMMUNICATION so Android never enters VoIP/call routing.
         */
        @JvmStatic
        val NON_CALL_AUDIO_SOURCES: IntArray = intArrayOf(
            MediaRecorder.AudioSource.VOICE_RECOGNITION,
            MediaRecorder.AudioSource.MIC
        )

        /**
         * Pure JVM-testable focus-change to AudioTrack volume mapping.
         */
        @JvmStatic
        fun resolvePlaybackVolumeForFocusChange(focusChange: Int): Float? = when (focusChange) {
            AudioManager.AUDIOFOCUS_GAIN -> FULL_VOLUME
            AudioManager.AUDIOFOCUS_LOSS_TRANSIENT_CAN_DUCK -> DUCK_VOLUME
            else -> null
        }

        /**
         * Pure JVM-testable RMS amplitude calculator for little-endian 16-bit signed PCM audio.
         */
        @JvmStatic
        fun calculateRmsNormalized(pcmData: ByteArray): Float {
            if (pcmData.size < 2) return 0f
            var sum = 0.0
            var samples = 0
            var i = 0
            while (i < pcmData.size - 1) {
                val lo = pcmData[i].toInt() and 0xFF
                val hi = pcmData[i + 1].toInt()
                val signedSample = (hi shl 8) or lo
                sum += signedSample.toDouble() * signedSample.toDouble()
                samples++
                i += 2
            }
            if (samples == 0) return 0f
            val rms = sqrt(sum / samples).toFloat()
            return (rms / 32768f).coerceIn(0f, 1f)
        }
    }
}
