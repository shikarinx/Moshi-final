package com.moshi.app.accessibility

import android.accessibilityservice.AccessibilityService
import android.accessibilityservice.GestureDescription
import android.content.Context
import android.graphics.Path
import android.graphics.Rect
import android.os.Build
import android.os.Bundle
import android.provider.Settings
import android.view.accessibility.AccessibilityEvent
import android.view.accessibility.AccessibilityNodeInfo
import com.moshi.app.legacy.AccessibilityHelperSlot
import com.moshi.app.security.ScreenSafetyPolicy
import com.moshi.app.voice.LiveVoiceService
import org.json.JSONArray
import org.json.JSONObject
import java.util.Locale

data class ScreenActionResult(
    val ok: Boolean,
    val message: String,
    val matchedLabel: String = "",
    val requiresConfirmation: Boolean = false,
    val centerXPercent: Float = -1f,
    val centerYPercent: Float = -1f,
    val binding: ScreenSafetyPolicy.PendingTapBinding? = null,
    val ambiguous: Boolean = false,
    val blocked: Boolean = false
)

/**
 * Strictly opt-in Android AccessibilityService for MOSHI device control.
 * Enforces all safety checks in native code:
 * - Blocks banking, UPI, wallet, crypto, and password-manager apps.
 * - Blocks reading/tapping MOSHI's own UI and overlay approval buttons.
 * - Masks password fields AND redacts OTPs, card numbers, IDs, UPI IDs, secrets, emails, phones.
 * - Requires native approval for every tap except ScreenSafetyPolicy's narrow safe list.
 * - Exact / whole-word matching only (never inside a word like "OK" in "Book") + ambiguity checks.
 * - Bound post-approval execution verifies same app, label, view ID, and screen bounds.
 */
class MoshiAccessibilityService : AccessibilityService(), AccessibilityHelperSlot {

    override fun onServiceConnected() {
        super.onServiceConnected()
        instance = this
    }

    override fun onAccessibilityEvent(event: AccessibilityEvent?) {
        if (event?.eventType == AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED) {
            val pkg = event.packageName?.toString()?.trim().orEmpty()
            if (pkg.isNotEmpty()) {
                activePackage = pkg
            }
        }
    }

    override fun onInterrupt() {
        // No ongoing speech or event queue to interrupt.
    }

    override fun onDestroy() {
        if (instance === this) {
            instance = null
        }
        super.onDestroy()
    }

    override fun isServiceEnabled(context: Context): Boolean = isEnabled(context)

    override fun performApprovedNavigationAction(action: String): Boolean {
        val globalAction = resolveGlobalAction(action) ?: return false
        return try {
            performGlobalAction(globalAction)
        } catch (_: Exception) {
            false
        }
    }

    private fun currentWindowPackage(root: AccessibilityNodeInfo?): String {
        val rootPkg = root?.packageName?.toString()?.trim().orEmpty()
        return rootPkg.ifEmpty { activePackage }
    }

    private fun recycleNodeSafely(node: AccessibilityNodeInfo?) {
        // Explicit recycling is required on API 26-32 to avoid AccessibilityNodeInfo pool churn;
        // on API 33+ (TIRAMISU) recycle() is deprecated and a no-op.
        if (node != null && Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) {
            try {
                @Suppress("DEPRECATION")
                node.recycle()
            } catch (_: Exception) {
            }
        }
    }

    private fun resolveAppLabel(pkg: String): String {
        if (pkg.isBlank()) return ""
        return try {
            val info = packageManager.getApplicationInfo(pkg, 0)
            packageManager.getApplicationLabel(info)?.toString()?.trim().orEmpty().ifEmpty { pkg }
        } catch (_: Exception) {
            pkg
        }
    }

    private fun findBestInspectableRoot(): AccessibilityNodeInfo? {
        val active = rootInActiveWindow
        if (active != null) {
            val activePkg = active.packageName?.toString()?.trim().orEmpty()
            if (!ScreenSafetyPolicy.isSelfPackage(activePkg, packageName)) {
                return active
            }
            recycleNodeSafely(active)
        }
        return try {
            val allWindows = windows ?: return null
            var fallback: AccessibilityNodeInfo? = null
            for (win in allWindows) {
                val root = win.root ?: continue
                val winPkg = root.packageName?.toString()?.trim().orEmpty()
                if (ScreenSafetyPolicy.isSelfPackage(winPkg, packageName)) {
                    recycleNodeSafely(root)
                    continue
                }
                if (win.type == android.view.accessibility.AccessibilityWindowInfo.TYPE_APPLICATION) {
                    recycleNodeSafely(fallback)
                    return root
                }
                if (fallback == null) {
                    fallback = root
                } else {
                    recycleNodeSafely(root)
                }
            }
            fallback
        } catch (_: Exception) {
            null
        }
    }

    /**
     * Collects a bounded, privacy-redacted snapshot of visible UI elements on demand.
     * Password fields are masked as "[password hidden]" and sensitive data (OTPs, cards,
     * account/ID numbers, UPI IDs, emails, phones, secrets) is redacted before leaving native code.
     */
    fun captureScreenContext(maxItems: Int = MAX_SCREEN_ITEMS): JSONObject {
        val root = findBestInspectableRoot()
        if (root == null) {
            val fallbackPkg = activePackage
            val fallbackName = resolveAppLabel(fallbackPkg)
            val isSelf = ScreenSafetyPolicy.isSelfPackage(fallbackPkg, packageName)
            return JSONObject()
                .put("ok", false)
                .put("canSeeScreen", false)
                .put("protectedContent", false)
                .put("blocked", isSelf)
                .put("packageName", fallbackPkg)
                .put("appName", fallbackName)
                .put("buttons", JSONArray())
                .put("visibleText", JSONArray())
                .put(
                    "summary",
                    if (isSelf) {
                        "MOSHI is currently in front and does not inspect its own UI or approval buttons."
                    } else {
                        "No active app window available to inspect right now."
                    }
                )
                .put("elements", JSONArray())
        }

        val appPkg = currentWindowPackage(root)
        val appName = resolveAppLabel(appPkg)
        if (ScreenSafetyPolicy.isSelfPackage(appPkg, packageName)) {
            recycleNodeSafely(root)
            return JSONObject()
                .put("ok", false)
                .put("canSeeScreen", false)
                .put("protectedContent", true)
                .put("blocked", true)
                .put("packageName", appPkg)
                .put("appName", appName)
                .put("buttons", JSONArray())
                .put("visibleText", JSONArray())
                .put("summary", "MOSHI does not inspect its own app or approval buttons.")
                .put("elements", JSONArray())
        }
        if (ScreenSafetyPolicy.isBlockedPackage(appPkg)) {
            recycleNodeSafely(root)
            return JSONObject()
                .put("ok", false)
                .put("canSeeScreen", false)
                .put("protectedContent", true)
                .put("blocked", true)
                .put("packageName", appPkg)
                .put("appName", appName)
                .put("buttons", JSONArray())
                .put("visibleText", JSONArray())
                .put("summary", "Screen reading is blocked for banking, payment, and password-manager apps.")
                .put("elements", JSONArray())
        }

        val elements = JSONArray()
        val buttons = JSONArray()
        val visibleText = JSONArray()
        val seenButtons = LinkedHashSet<String>()
        val seenText = LinkedHashSet<String>()
        val summaryParts = mutableListOf<String>()
        var editableCount = 0
        var clickableCount = 0
        var injectionDetected = false

        val queue = ArrayDeque<AccessibilityNodeInfo>()
        queue.add(root)
        try {
            var visited = 0

            while (queue.isNotEmpty() && elements.length() < maxItems && visited < MAX_NODES_VISITED) {
                val node = queue.removeFirst()
                visited++
                try {
                    if (!node.isVisibleToUser) continue
                    if (ScreenSafetyPolicy.isSelfPackage(node.packageName?.toString(), packageName)) continue

                    val isPass = node.isPassword
                    val rawText = if (isPass) "[password hidden]" else node.text?.toString()?.trim().orEmpty()
                    val rawDesc = if (isPass) "" else node.contentDescription?.toString()?.trim().orEmpty()
                    val rawLabel = rawText.ifEmpty { rawDesc }

                    if (!isPass && ScreenSafetyPolicy.containsPromptInjection(rawLabel)) {
                        injectionDetected = true
                    }

                    val safeLabel = if (isPass) {
                        "[password hidden]"
                    } else {
                        ScreenSafetyPolicy.redactSensitiveText(rawLabel).take(80)
                    }

                    val isEditable = node.isEditable && !isPass
                    val isClickable = node.isClickable

                    if (safeLabel.isNotEmpty() || isEditable) {
                        if (isEditable) editableCount++
                        if (isClickable) clickableCount++

                        if (!isPass && safeLabel.isNotEmpty()) {
                            if (isClickable && seenButtons.size < 20 && seenButtons.add(safeLabel)) {
                                buttons.put(safeLabel)
                            }
                            if (seenText.size < 25 && seenText.add(safeLabel)) {
                                visibleText.put(safeLabel)
                            }
                        }

                        val obj = JSONObject()
                            .put("label", safeLabel.ifEmpty { "[icon]" })
                            .put("clickable", isClickable)
                            .put("editable", isEditable)
                            .put("password", isPass)
                        elements.put(obj)

                        if (!isPass && safeLabel.isNotEmpty() && summaryParts.size < 14) {
                            summaryParts.add(safeLabel)
                        }
                    }

                    for (i in 0 until node.childCount) {
                        node.getChild(i)?.let { queue.add(it) }
                    }
                } finally {
                    recycleNodeSafely(node)
                }
            }
        } catch (_: Exception) {
            // Gracefully return partial snapshot if window closes mid-traversal.
        } finally {
            while (queue.isNotEmpty()) {
                recycleNodeSafely(queue.removeFirst())
            }
        }

        val displayName = appName.ifEmpty { appPkg.ifEmpty { "Unknown app" } }
        val hasReadableContent = summaryParts.isNotEmpty() || clickableCount > 0 || editableCount > 0
        val protectedContent = !hasReadableContent

        val summary = when {
            summaryParts.isNotEmpty() -> {
                val pkgNote = if (appPkg.isNotEmpty() && !displayName.equals(appPkg, ignoreCase = true)) {
                    "$displayName ($appPkg)"
                } else {
                    displayName
                }
                "Currently open: $pkgNote. Visible: ${summaryParts.joinToString(" · ")}"
            }
            hasReadableContent -> {
                "$displayName is open ($clickableCount clickable, $editableCount text fields), with no readable text labels."
            }
            else -> {
                "$displayName is open, but its screen content is protected or unreadable via Accessibility."
            }
        }

        return JSONObject()
            .put("ok", hasReadableContent)
            .put("canSeeScreen", hasReadableContent)
            .put("protectedContent", protectedContent)
            .put("blocked", false)
            .put("packageName", appPkg)
            .put("appName", displayName)
            .put("buttons", buttons)
            .put("visibleText", visibleText)
            .put("clickableCount", clickableCount)
            .put("editableCount", editableCount)
            .put("injectionDetected", injectionDetected)
            .put("summary", ScreenSafetyPolicy.redactSensitiveText(summary).take(900))
            .put("elements", elements)
    }

    private data class MatchedNode(
        val node: AccessibilityNodeInfo,
        val label: String,
        val isIconOnly: Boolean,
        val rect: Rect,
        val viewId: String,
        val pkg: String
    )

    private fun collectMatchingNodes(
        root: AccessibilityNodeInfo,
        query: String
    ): Pair<List<MatchedNode>, List<MatchedNode>> {
        val exactMatches = mutableListOf<MatchedNode>()
        val boundaryMatches = mutableListOf<MatchedNode>()

        val queue = ArrayDeque<AccessibilityNodeInfo>()
        queue.add(root)
        var visited = 0

        try {
            while (queue.isNotEmpty() && visited < MAX_NODES_VISITED) {
                val node = queue.removeFirst()
                visited++
                var retained = false
                try {
                    if (!node.isVisibleToUser || node.isPassword) continue

                    val nodePkg = node.packageName?.toString().orEmpty()
                    if (ScreenSafetyPolicy.isSelfPackage(nodePkg, packageName)) continue

                    val text = node.text?.toString()?.trim().orEmpty()
                    val desc = node.contentDescription?.toString()?.trim().orEmpty()
                    val candidateLabel = text.ifEmpty { desc }
                    val isIconOnly = text.isEmpty()

                    if (candidateLabel.isNotEmpty()) {
                        val matchKind = ScreenSafetyPolicy.classifyLabelMatch(candidateLabel, query)
                        if (matchKind != ScreenSafetyPolicy.MatchKind.NONE) {
                            val rect = Rect()
                            node.getBoundsInScreen(rect)
                            val item = MatchedNode(
                                node = node,
                                label = candidateLabel,
                                isIconOnly = isIconOnly,
                                rect = rect,
                                viewId = node.viewIdResourceName.orEmpty(),
                                pkg = nodePkg
                            )
                            retained = true
                            if (matchKind == ScreenSafetyPolicy.MatchKind.EXACT) {
                                exactMatches.add(item)
                            } else {
                                boundaryMatches.add(item)
                            }
                        }
                    }

                    for (i in 0 until node.childCount) {
                        node.getChild(i)?.let { queue.add(it) }
                    }
                } finally {
                    if (!retained) {
                        recycleNodeSafely(node)
                    }
                }
            }
        } finally {
            while (queue.isNotEmpty()) {
                recycleNodeSafely(queue.removeFirst())
            }
        }
        return exactMatches to boundaryMatches
    }

    private fun recycleMatchedNodes(nodes: List<MatchedNode>, keep: AccessibilityNodeInfo? = null) {
        for (item in nodes) {
            if (item.node !== keep) {
                recycleNodeSafely(item.node)
            }
        }
    }

    /**
     * Finds a visible node matching [query] using exact match first, then Unicode word-boundary
     * match (never partial substring inside a word). Ambiguous matches and every non-safe-list
     * label return requiresConfirmation=true with a PendingTapBinding so the post-approval tap
     * verifies the exact same app, element, view ID, and position.
     */
    fun clickNodeByText(
        query: String,
        confirmed: Boolean = false,
        forceConfirmation: Boolean = false
    ): ScreenActionResult {
        val clean = query.trim()
        if (clean.isEmpty()) {
            return ScreenActionResult(false, "Specify which button or item to tap.")
        }
        val root = rootInActiveWindow
            ?: return ScreenActionResult(false, "No active window available right now.")
        val appPkg = currentWindowPackage(root)
        if (ScreenSafetyPolicy.isSelfPackage(appPkg, packageName)) {
            recycleNodeSafely(root)
            return ScreenActionResult(false, "MOSHI cannot tap its own app or approval buttons.", blocked = true)
        }
        if (ScreenSafetyPolicy.isBlockedPackage(appPkg)) {
            recycleNodeSafely(root)
            return ScreenActionResult(false, "Tapping inside banking or password-manager apps is blocked.", blocked = true)
        }

        val (exactMatches, boundaryMatches) = try {
            collectMatchingNodes(root, clean)
        } catch (_: Exception) {
            return ScreenActionResult(false, "Screen changed while searching for '$clean'.")
        }

        try {
            val isExact: Boolean
            val chosenList: List<MatchedNode>
            when {
                exactMatches.isNotEmpty() -> {
                    isExact = true
                    chosenList = exactMatches
                }
                boundaryMatches.isNotEmpty() -> {
                    isExact = false
                    chosenList = boundaryMatches
                }
                else -> return ScreenActionResult(false, "Could not find '$clean' on screen.")
            }

            val ambiguous = chosenList.size > 1
            val chosen = chosenList.first()
            val label = ScreenSafetyPolicy.redactSensitiveText(chosen.label).ifEmpty { clean }
            val matchRect = chosen.rect
            val (cxPct, cyPct) = rectCenterPercent(matchRect)

            if (!matchRect.isEmpty && LiveVoiceService.isPointInsideOverlay(matchRect.exactCenterX(), matchRect.exactCenterY())) {
                return ScreenActionResult(false, "Blocked tap overlapping MOSHI's control overlay.", blocked = true)
            }

            val binding = ScreenSafetyPolicy.PendingTapBinding(
                packageName = chosen.pkg.ifEmpty { appPkg },
                label = chosen.label,
                viewId = chosen.viewId,
                left = matchRect.left,
                top = matchRect.top,
                right = matchRect.right,
                bottom = matchRect.bottom,
                createdAtMs = System.currentTimeMillis()
            )

            val needsApproval = forceConfirmation ||
                ambiguous ||
                !isExact ||
                ScreenSafetyPolicy.requiresTapApproval(chosen.label, chosen.isIconOnly)

            if (!confirmed && needsApproval) {
                val promptMsg = when {
                    ambiguous -> "Multiple elements (${chosenList.size}) matched '$label'. Confirm tapping this one at (${(cxPct * 100).toInt()}%, ${(cyPct * 100).toInt()}%)?"
                    !isExact -> "Closest word match for '$clean' is '$label'. Confirm tapping it?"
                    else -> "Confirm before tapping '$label'."
                }
                return ScreenActionResult(
                    ok = false,
                    message = promptMsg,
                    matchedLabel = label,
                    requiresConfirmation = true,
                    centerXPercent = cxPct,
                    centerYPercent = cyPct,
                    binding = binding,
                    ambiguous = ambiguous
                )
            }

            return performTapOnNode(chosen.node, matchRect, label, cxPct, cyPct)
        } finally {
            recycleMatchedNodes(exactMatches)
            recycleMatchedNodes(boundaryMatches)
        }
    }

    /**
     * Item 5: Executes a previously approved tap ONLY if the active app, element label,
     * view ID, and screen bounds still match the exact PendingTapBinding the user approved.
     */
    fun executeBoundTap(binding: ScreenSafetyPolicy.PendingTapBinding): ScreenActionResult {
        val root = rootInActiveWindow
            ?: return ScreenActionResult(false, "Screen closed before tap could run. Tap cancelled.")
        val appPkg = currentWindowPackage(root)
        if (ScreenSafetyPolicy.isSelfPackage(appPkg, packageName)) {
            recycleNodeSafely(root)
            return ScreenActionResult(false, "Blocked tap on MOSHI's own window.", blocked = true)
        }
        if (ScreenSafetyPolicy.isBlockedPackage(appPkg)) {
            recycleNodeSafely(root)
            return ScreenActionResult(false, "Blocked tap inside banking or password-manager app.", blocked = true)
        }
        if (!binding.packageName.equals(appPkg, ignoreCase = true)) {
            recycleNodeSafely(root)
            return ScreenActionResult(false, "Active app changed after approval. Tap cancelled for safety.")
        }

        val (exactMatches, boundaryMatches) = try {
            collectMatchingNodes(root, binding.label)
        } catch (_: Exception) {
            return ScreenActionResult(false, "Screen changed while verifying approval. Tap cancelled.")
        }

        try {
            val verified = exactMatches.firstOrNull { candidate ->
                ScreenSafetyPolicy.verifyBindingMatches(
                    expected = binding,
                    actualPackage = candidate.pkg.ifEmpty { appPkg },
                    actualLabel = candidate.label,
                    actualViewId = candidate.viewId,
                    actualLeft = candidate.rect.left,
                    actualTop = candidate.rect.top,
                    actualRight = candidate.rect.right,
                    actualBottom = candidate.rect.bottom
                )
            } ?: return ScreenActionResult(
                false,
                "Button changed, moved, or expired after approval. Tap cancelled for safety."
            )

            val (cxPct, cyPct) = rectCenterPercent(verified.rect)
            if (!verified.rect.isEmpty && LiveVoiceService.isPointInsideOverlay(verified.rect.exactCenterX(), verified.rect.exactCenterY())) {
                return ScreenActionResult(false, "Blocked tap overlapping MOSHI's control overlay.", blocked = true)
            }
            return performTapOnNode(
                verified.node,
                verified.rect,
                ScreenSafetyPolicy.redactSensitiveText(verified.label),
                cxPct,
                cyPct
            )
        } finally {
            recycleMatchedNodes(exactMatches)
            recycleMatchedNodes(boundaryMatches)
        }
    }

    private fun performTapOnNode(
        node: AccessibilityNodeInfo,
        matchRect: Rect,
        label: String,
        cxPct: Float,
        cyPct: Float
    ): ScreenActionResult {
        var target: AccessibilityNodeInfo? = node
        var depth = 0
        val parentsToRecycle = mutableListOf<AccessibilityNodeInfo>()
        val clicked: Boolean
        try {
            while (target != null && !target.isClickable && depth < 5) {
                val parent = target.parent
                if (parent != null) {
                    parentsToRecycle.add(parent)
                }
                target = parent
                depth++
            }
            if (target != null && ScreenSafetyPolicy.isSelfPackage(target.packageName?.toString(), packageName)) {
                return ScreenActionResult(false, "Blocked tap on MOSHI's own UI.", blocked = true)
            }
            clicked = if (target != null && target.isClickable && target.isEnabled) {
                target.performAction(AccessibilityNodeInfo.ACTION_CLICK)
            } else {
                false
            }
        } finally {
            for (parent in parentsToRecycle) {
                recycleNodeSafely(parent)
            }
        }
        if (clicked) {
            return ScreenActionResult(
                ok = true,
                message = "Tapped '$label'.",
                matchedLabel = label,
                centerXPercent = cxPct,
                centerYPercent = cyPct
            )
        }

        if (!matchRect.isEmpty) {
            val gestured = dispatchTapPx(matchRect.exactCenterX(), matchRect.exactCenterY())
            if (gestured) {
                return ScreenActionResult(
                    ok = true,
                    message = "Tapped '$label'.",
                    matchedLabel = label,
                    centerXPercent = cxPct,
                    centerYPercent = cyPct
                )
            }
        }

        return ScreenActionResult(
            ok = false,
            message = "Found '$label', but Android could not tap it.",
            matchedLabel = label,
            centerXPercent = cxPct,
            centerYPercent = cyPct
        )
    }

    private fun rectCenterPercent(rect: Rect): Pair<Float, Float> {
        val dm = resources.displayMetrics
        val cxPct = if (!rect.isEmpty && dm.widthPixels > 0) {
            (rect.exactCenterX() / dm.widthPixels.toFloat()).coerceIn(0.02f, 0.98f)
        } else {
            -1f
        }
        val cyPct = if (!rect.isEmpty && dm.heightPixels > 0) {
            (rect.exactCenterY() / dm.heightPixels.toFloat()).coerceIn(0.02f, 0.98f)
        } else {
            -1f
        }
        return cxPct to cyPct
    }

    /**
     * Types [text] into the currently focused non-password input field, or the field matching
     * [targetQuery]. Blocked inside MOSHI, banking, and password-manager apps.
     */
    fun typeIntoField(text: String, targetQuery: String? = null): ScreenActionResult {
        val cleanText = text.take(MAX_TYPE_CHARS)
        if (cleanText.isEmpty()) {
            return ScreenActionResult(false, "Nothing to type.")
        }
        val root = rootInActiveWindow
            ?: return ScreenActionResult(false, "No active window available right now.")
        val appPkg = currentWindowPackage(root)
        if (ScreenSafetyPolicy.isSelfPackage(appPkg, packageName)) {
            recycleNodeSafely(root)
            return ScreenActionResult(false, "MOSHI does not auto-type inside its own window.", blocked = true)
        }
        if (ScreenSafetyPolicy.isBlockedPackage(appPkg)) {
            recycleNodeSafely(root)
            return ScreenActionResult(false, "Typing inside banking or password-manager apps is blocked.", blocked = true)
        }

        val queryLower = targetQuery?.trim()?.lowercase(Locale.ROOT).orEmpty()
        var target: AccessibilityNodeInfo? = null
        var firstEditable: AccessibilityNodeInfo? = null

        try {
            if (queryLower.isEmpty()) {
                val focused = root.findFocus(AccessibilityNodeInfo.FOCUS_INPUT)
                if (focused != null && focused.isVisibleToUser && focused.isEditable && !focused.isPassword &&
                    !ScreenSafetyPolicy.isSelfPackage(focused.packageName?.toString(), packageName)
                ) {
                    target = focused
                } else {
                    recycleNodeSafely(focused)
                }
            }

            if (target == null) {
                val queue = ArrayDeque<AccessibilityNodeInfo>()
                queue.add(root)
                var visited = 0

                try {
                    while (queue.isNotEmpty() && visited < MAX_NODES_VISITED) {
                        val node = queue.removeFirst()
                        visited++
                        var retained = false
                        try {
                            if (!node.isVisibleToUser || node.isPassword) continue
                            if (ScreenSafetyPolicy.isSelfPackage(node.packageName?.toString(), packageName)) continue

                            if (node.isEditable) {
                                if (firstEditable == null) {
                                    firstEditable = node
                                    retained = true
                                }
                                if (queryLower.isNotEmpty()) {
                                    val hint = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                                        node.hintText?.toString().orEmpty()
                                    } else {
                                        ""
                                    }
                                    val desc = node.contentDescription?.toString().orEmpty()
                                    val existing = node.text?.toString().orEmpty()
                                    val combined = "$hint $desc $existing".lowercase(Locale.ROOT)
                                    if (combined.contains(queryLower)) {
                                        target = node
                                        retained = true
                                        break
                                    }
                                }
                            }
                            for (i in 0 until node.childCount) {
                                node.getChild(i)?.let { queue.add(it) }
                            }
                        } finally {
                            if (!retained) {
                                recycleNodeSafely(node)
                            }
                        }
                    }
                } finally {
                    while (queue.isNotEmpty()) {
                        recycleNodeSafely(queue.removeFirst())
                    }
                }
                if (target == null && queryLower.isEmpty()) {
                    target = firstEditable
                }
            } else {
                recycleNodeSafely(root)
            }

            val resolvedTarget = target
            if (resolvedTarget == null) {
                val hintMsg = if (queryLower.isNotEmpty()) "matching '$targetQuery'" else "on screen"
                return ScreenActionResult(false, "No editable non-password field found $hintMsg.")
            }
            if (resolvedTarget.isPassword) {
                return ScreenActionResult(false, "MOSHI never auto-types into password fields.")
            }

            resolvedTarget.performAction(AccessibilityNodeInfo.ACTION_FOCUS)
            val args = Bundle().apply {
                putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE, cleanText)
            }
            val ok = resolvedTarget.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT, args)
            return if (ok) {
                val targetLabel = if (queryLower.isNotEmpty()) " into '$targetQuery'" else ""
                ScreenActionResult(true, "Typed text$targetLabel.")
            } else {
                ScreenActionResult(false, "Android blocked typing into that field.")
            }
        } finally {
            if (firstEditable !== target) {
                recycleNodeSafely(firstEditable)
            }
            recycleNodeSafely(target)
        }
    }

    /**
     * Scrolls the active screen container or dispatches a swipe gesture fallback.
     * Blocked inside banking and password-manager apps.
     */
    fun scrollScreen(direction: String): ScreenActionResult {
        val dir = direction.uppercase(Locale.ROOT)
        val action = when (dir) {
            "DOWN", "RIGHT" -> AccessibilityNodeInfo.ACTION_SCROLL_FORWARD
            "UP", "LEFT" -> AccessibilityNodeInfo.ACTION_SCROLL_BACKWARD
            else -> return ScreenActionResult(false, "Unknown scroll direction '$direction'.")
        }

        val root = rootInActiveWindow
        val appPkg = currentWindowPackage(root)
        if (ScreenSafetyPolicy.isSelfPackage(appPkg, packageName)) {
            recycleNodeSafely(root)
            return ScreenActionResult(false, "Blocked scrolling inside MOSHI's own window.", blocked = true)
        }
        if (ScreenSafetyPolicy.isBlockedPackage(appPkg)) {
            recycleNodeSafely(root)
            return ScreenActionResult(false, "Scrolling inside banking or password-manager apps is blocked.", blocked = true)
        }

        if (root != null) {
            val queue = ArrayDeque<AccessibilityNodeInfo>()
            queue.add(root)
            var visited = 0
            try {
                while (queue.isNotEmpty() && visited < MAX_NODES_VISITED) {
                    val node = queue.removeFirst()
                    visited++
                    try {
                        if (node.isVisibleToUser && node.isScrollable &&
                            !ScreenSafetyPolicy.isSelfPackage(node.packageName?.toString(), packageName)
                        ) {
                            if (node.performAction(action)) {
                                return ScreenActionResult(true, "Scrolled ${dir.lowercase(Locale.ROOT)}.")
                            }
                        }
                        for (i in 0 until node.childCount) {
                            node.getChild(i)?.let { queue.add(it) }
                        }
                    } finally {
                        recycleNodeSafely(node)
                    }
                }
            } finally {
                while (queue.isNotEmpty()) {
                    recycleNodeSafely(queue.removeFirst())
                }
            }
        }

        val dm = resources.displayMetrics
        val cx = dm.widthPixels * 0.5f
        val cy = dm.heightPixels * 0.5f
        val (sx, sy, ex, ey) = when (dir) {
            "DOWN" -> listOf(cx, dm.heightPixels * 0.72f, cx, dm.heightPixels * 0.28f)
            "UP" -> listOf(cx, dm.heightPixels * 0.28f, cx, dm.heightPixels * 0.72f)
            "LEFT" -> listOf(dm.widthPixels * 0.20f, cy, dm.widthPixels * 0.80f, cy)
            else -> listOf(dm.widthPixels * 0.80f, cy, dm.widthPixels * 0.20f, cy)
        }
        val swiped = dispatchSwipePx(sx, sy, ex, ey, 320L)
        return if (swiped) {
            ScreenActionResult(true, "Scrolled ${dir.lowercase(Locale.ROOT)}.")
        } else {
            ScreenActionResult(false, "Could not scroll ${dir.lowercase(Locale.ROOT)} on this screen.")
        }
    }

    private fun dispatchTapPx(x: Float, y: Float): Boolean {
        if (LiveVoiceService.isPointInsideOverlay(x, y)) return false
        return try {
            val path = Path().apply { moveTo(x, y) }
            val stroke = GestureDescription.StrokeDescription(path, 0L, 60L)
            val gesture = GestureDescription.Builder().addStroke(stroke).build()
            dispatchGesture(gesture, null, null)
        } catch (_: Exception) {
            false
        }
    }

    private fun dispatchSwipePx(
        startX: Float,
        startY: Float,
        endX: Float,
        endY: Float,
        durationMs: Long
    ): Boolean {
        return try {
            val path = Path().apply {
                moveTo(startX, startY)
                lineTo(endX, endY)
            }
            val stroke = GestureDescription.StrokeDescription(path, 0L, durationMs)
            val gesture = GestureDescription.Builder().addStroke(stroke).build()
            dispatchGesture(gesture, null, null)
        } catch (_: Exception) {
            false
        }
    }

    companion object {
        private const val MAX_NODES_VISITED = 220
        private const val MAX_SCREEN_ITEMS = 40
        private const val MAX_TYPE_CHARS = 1000

        @Volatile
        private var instance: MoshiAccessibilityService? = null

        @Volatile
        private var activePackage: String = ""

        @JvmStatic
        fun isRunning(): Boolean = instance != null

        @JvmStatic
        fun getActivePackageName(): String = activePackage

        @JvmStatic
        fun isSensitiveLabel(label: String): Boolean =
            ScreenSafetyPolicy.requiresTapApproval(label)

        @JvmStatic
        fun isEnabled(context: Context): Boolean {
            if (instance != null) return true
            return try {
                val enabled = Settings.Secure.getString(
                    context.contentResolver,
                    Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES
                ) ?: return false
                val target = "${context.packageName}/${MoshiAccessibilityService::class.java.name}"
                val shortTarget = "${context.packageName}/.accessibility.MoshiAccessibilityService"
                enabled.split(':').any {
                    it.equals(target, ignoreCase = true) || it.equals(shortTarget, ignoreCase = true)
                }
            } catch (_: Exception) {
                false
            }
        }

        @JvmStatic
        fun performAction(action: String): Boolean {
            val svc = instance ?: return false
            return svc.performApprovedNavigationAction(action)
        }

        @JvmStatic
        fun getServiceState(context: Context): String = when {
            instance != null -> "connected"
            isEnabled(context) -> "enabled_disconnected"
            else -> "disabled"
        }

        @JvmStatic
        fun readScreenContext(): JSONObject {
            val svc = instance ?: return JSONObject()
                .put("ok", false)
                .put("canSeeScreen", false)
                .put("protectedContent", false)
                .put("blocked", false)
                .put("packageName", activePackage)
                .put("appName", "")
                .put("buttons", JSONArray())
                .put("visibleText", JSONArray())
                .put("summary", "MOSHI Device Control is not connected in Accessibility Settings.")
                .put("elements", JSONArray())
            return svc.captureScreenContext()
        }

        @JvmStatic
        fun tapByText(
            query: String,
            confirmed: Boolean = false,
            forceConfirmation: Boolean = false
        ): ScreenActionResult {
            val svc = instance
                ?: return ScreenActionResult(false, "Enable MOSHI Device Control in Accessibility Settings.")
            return svc.clickNodeByText(query, confirmed, forceConfirmation)
        }

        @JvmStatic
        fun tapBound(binding: ScreenSafetyPolicy.PendingTapBinding): ScreenActionResult {
            val svc = instance
                ?: return ScreenActionResult(false, "Enable MOSHI Device Control in Accessibility Settings.")
            return svc.executeBoundTap(binding)
        }

        @JvmStatic
        fun typeText(text: String, targetQuery: String? = null): ScreenActionResult {
            val svc = instance
                ?: return ScreenActionResult(false, "Enable MOSHI Device Control in Accessibility Settings.")
            return svc.typeIntoField(text, targetQuery)
        }

        @JvmStatic
        fun scroll(direction: String): ScreenActionResult {
            val svc = instance
                ?: return ScreenActionResult(false, "Enable MOSHI Device Control in Accessibility Settings.")
            return svc.scrollScreen(direction)
        }

        private fun resolveGlobalAction(action: String): Int? = when (action) {
            "GO_HOME" -> GLOBAL_ACTION_HOME
            "GO_BACK" -> GLOBAL_ACTION_BACK
            "RECENTS" -> GLOBAL_ACTION_RECENTS
            "NOTIFICATIONS" -> GLOBAL_ACTION_NOTIFICATIONS
            "QUICK_SETTINGS" -> GLOBAL_ACTION_QUICK_SETTINGS
            "POWER_DIALOG" -> GLOBAL_ACTION_POWER_DIALOG
            "SPLIT_SCREEN" -> GLOBAL_ACTION_TOGGLE_SPLIT_SCREEN
            "LOCK_SCREEN" -> if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                GLOBAL_ACTION_LOCK_SCREEN
            } else {
                null
            }
            "TAKE_SCREENSHOT" -> if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                GLOBAL_ACTION_TAKE_SCREENSHOT
            } else {
                null
            }
            else -> null
        }
    }
}
