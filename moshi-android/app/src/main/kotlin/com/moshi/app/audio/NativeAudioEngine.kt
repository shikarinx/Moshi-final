package com.moshi.app.audio

import android.Manifest
import android.annotation.SuppressLint
import android.content.Context
import android.content.pm.PackageManager
import android.media.AudioAttributes
import android.media.AudioFormat
import android.media.AudioRecord
import android.media.AudioTrack
import android.media.MediaRecorder
import android.media.audiofx.AcousticEchoCanceler
import android.media.audiofx.NoiseSuppressor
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
 * Phase D implementation of OLD MYRA AudioEngine.kt adapted to NativeAudioEngineContract.
 * Provides 16 kHz mono PCM capture with hardware AEC/NS and 24 kHz mono PCM assistant playback.
 */
class NativeAudioEngine(
    private val config: NativeAudioConfig = NativeAudioConfig()
) : NativeAudioEngineContract {

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private val playbackQueue = ConcurrentLinkedQueue<ByteArray>()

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
    private var lastPlaybackWriteMs = 0L

    @Volatile
    private var playbackDrainPending = false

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
        muted = false
        echoSuppressed = false
        lastPlaybackWriteMs = 0L
        playbackDrainPending = false
        listener = null
    }

    override fun queuePlaybackPcm24k(pcmData: ByteArray) {
        if (pcmData.isEmpty()) return
        while (playbackQueue.size >= MAX_PLAYBACK_CHUNKS) {
            playbackQueue.poll()
        }
        playbackDrainPending = true
        playbackQueue.offer(pcmData)
    }

    override fun clearPlaybackQueue() {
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

        val candidate = createAudioRecord(MediaRecorder.AudioSource.VOICE_COMMUNICATION, bufSize)
            ?: createAudioRecord(MediaRecorder.AudioSource.MIC, bufSize)
            ?: createAudioRecord(MediaRecorder.AudioSource.VOICE_RECOGNITION, bufSize)
            ?: return false

        audioRecord = candidate
        attachHardwareEffects(candidate.audioSessionId)

        return try {
            candidate.startRecording()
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
                .setAudioAttributes(
                    AudioAttributes.Builder()
                        .setUsage(AudioAttributes.USAGE_ASSISTANT)
                        .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                        .build()
                )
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

            audioTrack = track
            track.play()
            playbackActive = true
            playbackJob = scope.launch {
                while (isActive && playbackActive) {
                    try {
                        val chunk = playbackQueue.poll()
                        if (chunk != null && chunk.isNotEmpty()) {
                            audioTrack?.write(chunk, 0, chunk.size)
                            lastPlaybackWriteMs = System.currentTimeMillis()
                            playbackDrainPending = true
                            listener?.onAmplitudeChanged(calculateRmsNormalized(chunk))
                        } else {
                            if (playbackDrainPending && !hasPendingPlayback()) {
                                playbackDrainPending = false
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
