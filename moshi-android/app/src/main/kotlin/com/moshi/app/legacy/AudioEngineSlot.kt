package com.moshi.app.legacy

import android.content.Context

/**
 * Shared contract implemented by NativeAudioEngine.kt for native 16kHz PCM capture
 * and 24kHz PCM playback alongside LiveVoiceService.
 */
data class NativeAudioConfig(
    val micSampleRateHz: Int = 16_000,
    val playbackSampleRateHz: Int = 24_000,
    val micBufferBytes: Int = 1024,
    val playbackBufferBytes: Int = 1024
)

interface NativeAudioListener {
    fun onMicPcmChunk(pcm16k: ByteArray)
    fun onAmplitudeChanged(rmsNormalized: Float)
    fun onAudioSessionError(code: String, message: String)
}

interface NativeAudioEngineContract {
    val isReady: Boolean
    val isRecording: Boolean
    val isPlaying: Boolean

    fun start(context: Context, listener: NativeAudioListener): Boolean
    fun stop()
    fun queuePlaybackPcm24k(pcmData: ByteArray)
    fun clearPlaybackQueue()
    fun setMuted(muted: Boolean)
    fun setEchoSuppressed(suppressed: Boolean)
}
