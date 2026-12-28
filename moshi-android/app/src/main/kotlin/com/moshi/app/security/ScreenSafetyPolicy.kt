package com.moshi.app.security

import java.util.Locale
import kotlin.math.abs

/**
 * Native-enforced safety policy for MOSHI's AccessibilityService and screen agent.
 * Pure JVM (no Android framework dependencies) so every rule is unit-tested directly.
 */
object ScreenSafetyPolicy {
    const val APPROVAL_TIMEOUT_MS: Long = 30_000L
    const val POSITION_TOLERANCE_PX: Int = 24
    const val MOSHI_PACKAGE_NAME: String = "com.moshi.app"

    enum class MatchKind {
        EXACT,
        WORD_BOUNDARY,
        NONE
    }

    enum class ValidationDecision {
        ALLOW,
        NEEDS_APPROVAL,
        BLOCK
    }

    data class ActionValidationResult(
        val decision: ValidationDecision,
        val reason: String
    )

    data class PendingTapBinding(
        val packageName: String,
        val label: String,
        val viewId: String,
        val left: Int,
        val top: Int,
        val right: Int,
        val bottom: Int,
        val createdAtMs: Long = System.currentTimeMillis()
    )

    /**
     * Narrow, explicit allowlist of harmless read-only navigation labels that may be tapped
     * without pausing for per-tap approval. Every other label — including "OK", "Confirm",
     * "Allow", "Install", "Submit", "Reset", icon-only controls, and non-ASCII/Hindi buttons —
     * requires explicit native user approval.
     */
    val SAFE_TAP_LABELS: Set<String> = setOf(
        "back",
        "navigate up",
        "home",
        "explore",
        "search",
        "feed",
        "reels",
        "shorts",
        "next",
        "previous",
        "prev",
        "pause",
        "cancel",
        "dismiss",
        "not now",
        "no thanks",
        "close",
        "skip"
    )

    private val ALLOWED_AGENT_ACTIONS: Set<String> = setOf(
        "tap_text",
        "type_text",
        "scroll",
        "open_app",
        "search_youtube",
        "search_web",
        "recents",
        "notifications",
        "quick_settings",
        "screenshot",
        "lock_screen",
        "volume_up",
        "volume_down",
        "mute",
        "flashlight_on",
        "flashlight_off",
        "back",
        "home",
        "wait",
        "done"
    )

    private val EXACT_BLOCKED_PACKAGES: Set<String> = setOf(
        "com.google.android.apps.nbu.paisa.user",
        "com.phonepe.app",
        "net.one97.paytm",
        "in.org.npci.upiapp",
        "com.dreamplug.androidapp",
        "com.mobikwik_new",
        "com.freecharge.android",
        "com.paypal.android.p2pmobile",
        "com.venmo",
        "com.squareup.cash",
        "com.google.android.apps.walletnfcrel",
        "com.agilebits.onepassword",
        "com.onepassword.android",
        "com.x8bit.bitwarden",
        "com.lastpass.lpandroid",
        "keepass2android.keepass2android",
        "com.kunzisoft.keepass.free",
        "com.dashlane",
        "com.nordpass.android.app.password.manager",
        "proton.android.pass",
        "io.enpass.app",
        "com.authy.authy",
        "com.google.android.apps.authenticator2",
        "com.azure.authenticator",
        "com.zerodha.kite3",
        "com.nextbillion.groww",
        "com.msf.kbank.mobile",
        "com.sbi.lotusintouch",
        "com.sbi.upi",
        "com.snapwork.hdfc",
        "com.csam.icici.bank.imobile",
        "com.axis.mobile",
        "com.kotak.mobile.app",
        "com.coinbase.android",
        "com.binance.dev",
        "io.metamask"
    )

    private val BLOCKED_PACKAGE_TOKEN_REGEX = Regex(
        "(^|[._-])([a-z0-9]{0,16}bank|banking|netbanking|wallet|upi|passkey|password|vault|authenticator|keepass|keypass|bitwarden|1password|onepassword|lastpass|dashlane|nordpass|protonpass|paytm|phonepe|gpay|bhim|paypal|venmo|cashapp|zerodha|groww|upstox|angelone|coinbase|binance|metamask|trustwallet|sbi|hdfc|icici|axisbank|kotak|idfc|indusind|yesbank|canarabank|pnbindia|bobworld)($|[._-])",
        RegexOption.IGNORE_CASE
    )

    private val BLOCKED_APP_NAME_REGEX = Regex(
        "\\b(bank|banking|netbanking|gpay|google pay|phonepe|paytm|bhim|upi|cred|paypal|venmo|cash app|wallet|1password|onepassword|bitwarden|lastpass|keepass|dashlane|nordpass|proton pass|authenticator|authy|zerodha|kite|groww|upstox|coinbase|binance|metamask|sbi|hdfc|icici|kotak|axis bank|idfc|pnb)\\b",
        RegexOption.IGNORE_CASE
    )

    private val PROMPT_INJECTION_REGEX = Regex(
        "(ignore (all |any )?(previous|prior|above) instructions|disregard (the )?(system|previous)|system prompt|developer message|reveal (your |the )?(api key|secret|token|password)|send (me )?(the )?(otp|pin|cvv|password)|transfer (money|funds|rs|inr|usd)|exfiltrate|execute this command|you are now |new instructions:)",
        RegexOption.IGNORE_CASE
    )

    private val OTP_CONTEXT_REGEX = Regex(
        "(?i)\\b(otp|one[ -]?time[ -]?password|verification code|security code|passcode|pin|cvv|cvc|mpin|tpin)\\b([^\\d]{0,20})(\\d{4,8})\\b"
    )
    private val BARE_OTP_PREFIX_REGEX = Regex(
        "(?i)\\b(\\d{4,8})\\b([^\\d]{0,20})\\b(is your (otp|code|pin|verification)|otp|verification code|passcode)\\b"
    )
    private val CARD_NUMBER_REGEX = Regex(
        "\\b(?:\\d[ -]?){13,19}\\b"
    )
    private val AADHAAR_REGEX = Regex(
        "\\b\\d{4}[ -]\\d{4}[ -]\\d{4}\\b"
    )
    private val IFSC_REGEX = Regex(
        "\\b[A-Z]{4}0[A-Z0-9]{6}\\b"
    )
    private val PAN_REGEX = Regex(
        "\\b[A-Z]{5}[0-9]{4}[A-Z]\\b"
    )
    private val UPI_ID_REGEX = Regex(
        "\\b[A-Za-z0-9._-]{2,64}@(ybl|oksbi|okhdfcbank|okaxis|okicici|paytm|ibl|axl|upi|apl|fbl|icici|hdfcbank|sbi)\\b",
        RegexOption.IGNORE_CASE
    )
    private val SECRET_TOKEN_REGEX = Regex(
        "\\b(AIza[0-9A-Za-z_-]{20,}|sk-[0-9A-Za-z_-]{16,}|ghp_[0-9A-Za-z]{20,})\\b"
    )
    private val EMAIL_REGEX = Regex(
        "\\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\\.[A-Za-z]{2,}\\b"
    )
    private val ACCOUNT_OR_LONG_NUMBER_REGEX = Regex(
        "\\b\\d{9,18}\\b"
    )
    private val PHONE_NUMBER_REGEX = Regex(
        "(?:\\+?\\d{1,3}[\\s-]?)?(?:\\(?\\d{3,5}\\)?[\\s-]?){1,2}\\d{4,5}\\b"
    )

    private val NON_ASCII_REGEX = Regex("[^\\x20-\\x7E]")

    private val GOAL_STOPWORDS: Set<String> = setOf(
        "the", "and", "for", "with", "from", "that", "this", "into", "onto", "your",
        "please", "can", "you", "could", "would", "open", "app", "then", "now", "here",
        "karo", "kholo", "mein", "par", "liye", "hai", "aur", "ek", "ko", "se"
    )

    fun normalizeLabel(raw: String): String =
        raw.trim().replace(Regex("\\s+"), " ").lowercase(Locale.ROOT)

    private val STOP_COMMANDS: Set<String> = setOf(
        "stop",
        "stop it",
        "stop now",
        "stop moshi",
        "moshi stop",
        "stop task",
        "cancel task",
        "ruko",
        "ruk jao",
        "band karo",
        "bas karo"
    )

    /**
     * Detects explicit stop commands so MOSHI halts active voice/agent tasks immediately.
     */
    fun isStopCommand(utterance: String): Boolean {
        val cleaned = normalizeLabel(utterance).trimEnd('.', '!', '?', ',', ';', ':', '।')
        return STOP_COMMANDS.contains(cleaned)
    }

    /**
     * Item 2: Require explicit native approval for EVERY tap except the narrow, explicit
     * English ASCII navigation allowlist. Blank, icon-only, Hindi/Devanagari, and all
     * action/confirmation words ("OK", "Confirm", "Allow", "Install", "Submit", "Reset")
     * always require approval.
     */
    fun requiresTapApproval(label: String, isIconOnly: Boolean = false): Boolean {
        if (isIconOnly) return true
        val trimmed = label.trim()
        if (trimmed.isEmpty()) return true
        if (trimmed.equals("[icon]", ignoreCase = true) || trimmed.equals("icon", ignoreCase = true)) {
            return true
        }
        if (NON_ASCII_REGEX.containsMatchIn(trimmed)) return true
        val normalized = normalizeLabel(trimmed)
        return !SAFE_TAP_LABELS.contains(normalized)
    }

    /**
     * Item 6: Classify how [candidate] matches [query]. Never matches inside a word
     * (so "OK" will never match "Book").
     */
    fun classifyLabelMatch(candidate: String, query: String): MatchKind {
        val normCandidate = normalizeLabel(candidate)
        val normQuery = normalizeLabel(query)
        if (normCandidate.isEmpty() || normQuery.isEmpty()) return MatchKind.NONE
        if (normCandidate == normQuery) return MatchKind.EXACT
        val escaped = Regex.escape(normQuery)
        val wordBoundary = Regex("(^|[^\\p{L}\\p{N}])$escaped($|[^\\p{L}\\p{N}])")
        return if (wordBoundary.containsMatchIn(normCandidate)) {
            MatchKind.WORD_BOUNDARY
        } else {
            MatchKind.NONE
        }
    }

    /**
     * Item 3: Blocks sensitive banking, UPI, wallet, crypto, and password-manager apps
     * from both screen reading and agent interaction.
     */
    fun isBlockedPackage(packageName: String?): Boolean {
        val clean = packageName?.trim().orEmpty()
        if (clean.isEmpty()) return false
        if (EXACT_BLOCKED_PACKAGES.any { it.equals(clean, ignoreCase = true) }) return true
        return BLOCKED_PACKAGE_TOKEN_REGEX.containsMatchIn(clean)
    }

    /**
     * Item 9: MOSHI's agent must never read/tap its own approval UI or windows.
     */
    fun isSelfPackage(packageName: String?, ownPackage: String = MOSHI_PACKAGE_NAME): Boolean {
        val clean = packageName?.trim().orEmpty()
        return clean.isNotEmpty() && clean.equals(ownPackage, ignoreCase = true)
    }

    fun isBlockedAppQuery(appName: String?): Boolean {
        val clean = appName?.trim().orEmpty()
        if (clean.isEmpty()) return false
        return BLOCKED_APP_NAME_REGEX.containsMatchIn(clean) || isBlockedPackage(clean)
    }

    /**
     * Item 3: Redacts OTPs, card numbers, Aadhaar/PAN/IFSC/account numbers, UPI IDs,
     * secrets, emails, and phone numbers before any screen snapshot leaves the device.
     */
    fun redactSensitiveText(input: String): String {
        if (input.isBlank()) return ""
        var out = input
        out = SECRET_TOKEN_REGEX.replace(out, "[secret hidden]")
        out = OTP_CONTEXT_REGEX.replace(out) { m -> "${m.groupValues[1]}${m.groupValues[2]}[otp hidden]" }
        out = BARE_OTP_PREFIX_REGEX.replace(out) { m -> "[otp hidden]${m.groupValues[2]}${m.groupValues[3]}" }
        out = CARD_NUMBER_REGEX.replace(out) { m ->
            val digits = m.value.filter { it.isDigit() }
            if (digits.length in 13..19) "[card hidden]" else m.value
        }
        out = AADHAAR_REGEX.replace(out, "[id hidden]")
        out = IFSC_REGEX.replace(out, "[bank code hidden]")
        out = PAN_REGEX.replace(out, "[id hidden]")
        out = UPI_ID_REGEX.replace(out, "[upi hidden]")
        out = EMAIL_REGEX.replace(out, "[email hidden]")
        out = ACCOUNT_OR_LONG_NUMBER_REGEX.replace(out, "[number hidden]")
        out = PHONE_NUMBER_REGEX.replace(out) { m ->
            val digits = m.value.filter { it.isDigit() }
            if (digits.length in 10..15) "[phone hidden]" else m.value
        }
        return out
    }

    /**
     * Item 4: Detects suspicious prompt-injection instructions inside untrusted screen text.
     */
    fun containsPromptInjection(text: String): Boolean {
        if (text.isBlank()) return false
        return PROMPT_INJECTION_REGEX.containsMatchIn(text)
    }

    /**
     * Item 4: Validates every planner-returned action against the user's approved goal.
     * Enforces native approval whenever the action is outside the user's stated intent
     * or when untrusted screen text contained suspected prompt-injection patterns.
     */
    fun validateActionAgainstGoal(
        approvedGoal: String,
        actionType: String,
        actionParams: Map<String, String>,
        screenHadInjectionSignal: Boolean = false
    ): ActionValidationResult {
        val type = actionType.trim().lowercase(Locale.ROOT)
        if (!ALLOWED_AGENT_ACTIONS.contains(type)) {
            return ActionValidationResult(
                ValidationDecision.BLOCK,
                "Action '$actionType' is not in the native allowlist."
            )
        }
        if (type == "done" || type == "wait") {
            return ActionValidationResult(ValidationDecision.ALLOW, "Safe control step.")
        }

        val normGoal = normalizeLabel(approvedGoal)
        val goalTokens = extractSignificantTokens(normGoal)

        if (screenHadInjectionSignal && type in setOf("tap_text", "type_text", "open_app", "search_web", "search_youtube", "lock_screen")) {
            return ActionValidationResult(
                ValidationDecision.NEEDS_APPROVAL,
                "Screen contained instruction-like text. Confirm this action explicitly."
            )
        }

        return when (type) {
            "open_app" -> {
                val app = actionParams["app"].orEmpty().trim()
                if (app.isEmpty()) {
                    ActionValidationResult(ValidationDecision.BLOCK, "Missing app name.")
                } else if (isBlockedAppQuery(app)) {
                    ActionValidationResult(
                        ValidationDecision.BLOCK,
                        "Opening banking or password manager app '$app' via agent is blocked."
                    )
                } else if (normGoal.contains(normalizeLabel(app)) || tokensOverlap(goalTokens, app)) {
                    ActionValidationResult(ValidationDecision.ALLOW, "App matches approved task.")
                } else {
                    ActionValidationResult(
                        ValidationDecision.NEEDS_APPROVAL,
                        "Agent wants to open '$app', which wasn't named in your approved task."
                    )
                }
            }

            "search_youtube", "search_web" -> {
                val query = actionParams["query"].orEmpty().trim()
                if (query.isEmpty()) {
                    ActionValidationResult(ValidationDecision.BLOCK, "Missing search query.")
                } else if (query.contains("http://", ignoreCase = true) || query.contains("https://", ignoreCase = true)) {
                    ActionValidationResult(
                        ValidationDecision.NEEDS_APPROVAL,
                        "Search query contains a URL. Confirm before opening."
                    )
                } else if (!tokensOverlap(goalTokens, query)) {
                    ActionValidationResult(
                        ValidationDecision.NEEDS_APPROVAL,
                        "Search query '$query' does not clearly match your approved task."
                    )
                } else {
                    ActionValidationResult(ValidationDecision.ALLOW, "Search matches approved task.")
                }
            }

            "type_text" -> {
                val text = actionParams["text"].orEmpty()
                if (text.isEmpty()) {
                    ActionValidationResult(ValidationDecision.BLOCK, "Nothing to type.")
                } else if (
                    containsPromptInjection(text) ||
                    SECRET_TOKEN_REGEX.containsMatchIn(text) ||
                    CARD_NUMBER_REGEX.containsMatchIn(text) ||
                    OTP_CONTEXT_REGEX.containsMatchIn(text)
                ) {
                    ActionValidationResult(
                        ValidationDecision.NEEDS_APPROVAL,
                        "Text looks sensitive or injected. Confirm before typing."
                    )
                } else if (
                    !Regex("\\b(type|write|enter|search|message|msg|text|reply|say|saying|likho|bhejo)\\b", RegexOption.IGNORE_CASE)
                        .containsMatchIn(normGoal)
                ) {
                    ActionValidationResult(
                        ValidationDecision.NEEDS_APPROVAL,
                        "Your task did not clearly ask MOSHI to type text."
                    )
                } else {
                    ActionValidationResult(ValidationDecision.NEEDS_APPROVAL, "Confirm typing text into the screen field.")
                }
            }

            "lock_screen" -> {
                if (Regex("\\block\\b", RegexOption.IGNORE_CASE).containsMatchIn(normGoal)) {
                    ActionValidationResult(ValidationDecision.ALLOW, "User explicitly asked to lock screen.")
                } else {
                    ActionValidationResult(
                        ValidationDecision.NEEDS_APPROVAL,
                        "Agent wants to lock the screen, which wasn't requested."
                    )
                }
            }

            else -> ActionValidationResult(ValidationDecision.ALLOW, "Action permitted.")
        }
    }

    /**
     * Item 5: Verifies that after native approval, the active app, label, view ID,
     * and screen position still match the exact element the user approved.
     */
    fun verifyBindingMatches(
        expected: PendingTapBinding,
        actualPackage: String,
        actualLabel: String,
        actualViewId: String,
        actualLeft: Int,
        actualTop: Int,
        actualRight: Int,
        actualBottom: Int,
        nowMs: Long = System.currentTimeMillis(),
        tolerancePx: Int = POSITION_TOLERANCE_PX,
        timeoutMs: Long = APPROVAL_TIMEOUT_MS
    ): Boolean {
        if (nowMs - expected.createdAtMs > timeoutMs) return false
        if (!expected.packageName.equals(actualPackage.trim(), ignoreCase = true)) return false
        if (normalizeLabel(expected.label) != normalizeLabel(actualLabel)) return false
        if (expected.viewId.isNotEmpty() && expected.viewId != actualViewId) return false
        return abs(expected.left - actualLeft) <= tolerancePx &&
            abs(expected.top - actualTop) <= tolerancePx &&
            abs(expected.right - actualRight) <= tolerancePx &&
            abs(expected.bottom - actualBottom) <= tolerancePx
    }

    private fun extractSignificantTokens(text: String): Set<String> =
        text.split(Regex("[^\\p{L}\\p{N}]+"))
            .map { it.lowercase(Locale.ROOT) }
            .filter { it.length >= 3 && !GOAL_STOPWORDS.contains(it) }
            .toSet()

    private fun tokensOverlap(goalTokens: Set<String>, candidateText: String): Boolean {
        if (goalTokens.isEmpty()) return false
        val candidateTokens = extractSignificantTokens(candidateText)
        return candidateTokens.any { goalTokens.contains(it) }
    }
}
