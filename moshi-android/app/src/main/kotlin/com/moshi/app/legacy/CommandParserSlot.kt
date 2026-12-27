package com.moshi.app.legacy

/**
 * Shared contract implemented by HinglishCommandParser.kt for offline
 * Hindi/Hinglish/English command parsing routed through native confirmation gates.
 */
data class ParsedAppCommand(
    val type: String,
    val params: Map<String, String> = emptyMap(),
    val requiresConfirmation: Boolean = false
)

interface CommandParserContract {
    fun parse(text: String): ParsedAppCommand?
}
