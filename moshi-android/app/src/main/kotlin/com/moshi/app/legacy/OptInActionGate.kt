package com.moshi.app.legacy

import android.content.Context

/**
 * Opt-in contract for Accessibility navigation helpers.
 * Any accessibility integration MUST remain strictly opt-in, permission-gated,
 * and protected by native user confirmation.
 */
interface AccessibilityHelperSlot {
    fun isServiceEnabled(context: Context): Boolean
    fun performApprovedNavigationAction(action: String): Boolean
}
