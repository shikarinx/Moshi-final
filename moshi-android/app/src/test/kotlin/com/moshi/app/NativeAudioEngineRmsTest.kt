package com.moshi.app

import android.media.AudioManager
import android.media.MediaRecorder
import com.moshi.app.audio.NativeAudioEngine
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class NativeAudioEngineRmsTest {
    @Test
    fun calculatesSilenceAndNormalizedFullScalePcmRms() {
        assertEquals(0f, NativeAudioEngine.calculateRmsNormalized(ByteArray(0)), 0.0001f)
        assertEquals(0f, NativeAudioEngine.calculateRmsNormalized(ByteArray(128)), 0.0001f)

        // Two little-endian samples at +16384 (~0.5 normalized amplitude)
        val halfScale = byteArrayOf(0x00, 0x40, 0x00, 0x40)
        val rms = NativeAudioEngine.calculateRmsNormalized(halfScale)
        assertEquals(0.5f, rms, 0.01f)

        // Full negative -32768 clamps safely into [0, 1]
        val fullNegative = byteArrayOf(0x00, 0x80.toByte(), 0x00, 0x80.toByte())
        val maxRms = NativeAudioEngine.calculateRmsNormalized(fullNegative)
        assertTrue(maxRms in 0.99f..1.0f)
    }

    @Test
    fun usesOnlyNonCallAudioSourcesExcludingVoiceCommunication() {
        val sources = NativeAudioEngine.NON_CALL_AUDIO_SOURCES
        assertEquals(MediaRecorder.AudioSource.VOICE_RECOGNITION, sources[0])
        assertEquals(MediaRecorder.AudioSource.MIC, sources[1])
        assertFalse(sources.contains(MediaRecorder.AudioSource.VOICE_COMMUNICATION))
    }

    @Test
    fun resolvesAudioFocusDuckingAndRestoreVolumes() {
        assertEquals(
            1.0f,
            NativeAudioEngine.resolvePlaybackVolumeForFocusChange(AudioManager.AUDIOFOCUS_GAIN)
        )
        assertEquals(
            0.25f,
            NativeAudioEngine.resolvePlaybackVolumeForFocusChange(
                AudioManager.AUDIOFOCUS_LOSS_TRANSIENT_CAN_DUCK
            )
        )
        assertNull(
            NativeAudioEngine.resolvePlaybackVolumeForFocusChange(AudioManager.AUDIOFOCUS_LOSS)
        )
    }
}
