package com.moshi.app;

import com.moshi.app.actions.MobileActions;
import org.junit.Test;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

public class MobileActionsValidationTest {
    @Test
    public void enforcesAllowlistAndSensitiveConfirmationRules() {
        assertTrue(MobileActions.isActionSupported("open_app"));
        assertTrue(MobileActions.isActionSupported("search_youtube"));
        assertTrue(MobileActions.isActionSupported("call_phone_dial"));
        assertFalse(MobileActions.isActionSupported("exec_shell"));
        assertFalse(MobileActions.isActionSupported("arbitrary_js"));

        assertTrue(MobileActions.requiresConfirmation("whatsapp_message"));
        assertTrue(MobileActions.requiresConfirmation("call_phone_dial"));
        assertTrue(MobileActions.requiresConfirmation("sms_draft"));
        assertTrue(MobileActions.requiresConfirmation("delete_memory"));
        assertTrue(MobileActions.requiresConfirmation("purchase_intent"));
        assertFalse(MobileActions.requiresConfirmation("search_web"));
    }

    @Test
    public void normalizesInternationalDigitsWithCountryPrefix() {
        assertEquals("919876543210", MobileActions.normalizeInternationalDigits("+91 98765-43210", "IN"));
        assertEquals("15551234567", MobileActions.normalizeInternationalDigits("001 (555) 123-4567", "US"));
        assertEquals("open whatsapp", MobileActions.normalize("  Open   WhatsApp "));
    }

    @Test
    public void matchesAppLabelOnWordBoundariesOnly() {
        assertTrue(MobileActions.matchesAppLabelWordBoundary("WhatsApp", "whatsapp"));
        assertTrue(MobileActions.matchesAppLabelWordBoundary("Google Maps", "maps"));
        assertTrue(MobileActions.matchesAppLabelWordBoundary("Google Chrome", "chrome"));
        assertFalse(MobileActions.matchesAppLabelWordBoundary("Gmail", "mail"));
        assertFalse(MobileActions.matchesAppLabelWordBoundary("Alipay", "pay"));
        assertFalse(MobileActions.matchesAppLabelWordBoundary("Facebook", "book"));
        assertFalse(MobileActions.matchesAppLabelWordBoundary("WhatsApp", "ap"));
    }

    @Test
    public void cleansFillerWordsFromAppNames() {
        assertEquals("whatsapp", MobileActions.cleanAppName("WhatsApp now?"));
        assertEquals("google calendar", MobileActions.cleanAppName("Google Calendar please"));
        assertEquals("whatsapp business", MobileActions.cleanAppName("WhatsApp Business app"));
        assertEquals("chrome", MobileActions.cleanAppName("Chrome right now"));
        assertEquals("settings", MobileActions.cleanAppName("Settings abhi"));
    }

    @Test
    public void mapsCanonicalOutcomesHonestly() {
        assertEquals("SUCCESS", MobileActions.resolveCanonicalOutcome("opened"));
        assertEquals("SUCCESS", MobileActions.resolveCanonicalOutcome("draft_opened"));
        assertEquals("SUCCESS", MobileActions.resolveCanonicalOutcome("dialer_opened"));
        assertEquals("NOT_INSTALLED", MobileActions.resolveCanonicalOutcome("not_installed"));
        assertEquals("NEEDS_PERMISSION", MobileActions.resolveCanonicalOutcome("permission_required"));
        assertEquals("UNAVAILABLE", MobileActions.resolveCanonicalOutcome("unavailable"));
        assertEquals("FAILED", MobileActions.resolveCanonicalOutcome("cancelled"));
        assertEquals("FAILED", MobileActions.resolveCanonicalOutcome("invalid"));
    }
}
