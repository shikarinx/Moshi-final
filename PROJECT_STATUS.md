# MOSHI 4.0 — Project Status & Architecture Audit

Last updated: 2026-12-27  
Package: `com.moshi.app` (`versionCode = 2`, `versionName = "0.4.0-phase-d"`)  
Distribution decision (locked): **Option C** — keep the opt-in `AccessibilityService` screen agent and distribute signed APKs **only outside Google Play**.

---

## 1. Environment & Honesty Note

- **No Android SDK / Gradle** in this build workspace: Kotlin/Java compilation, `:app:testDebugUnitTest`, `assembleDebug`, and `assembleRelease` must be verified in GitHub Actions (`shikarinx/Moshi-final` -> `MOSHI Android CI`).
- **No `.git` directory** in this workspace (commits cannot be created here). Earlier workspace backup exists at `/tmp/moshi-backup-20261227-200944.tar.gz`.
- **CI Run #13 status**: `compileDebugKotlin`, `compileDebugJavaWithJavac`, `compileDebugUnitTestKotlin`, and `compileDebugUnitTestJavaWithJavac` all **passed**. `:app:testDebugUnitTest` failed (lines 65–271 were outside screenshot range). Three concrete `ScreenSafetyPolicyTest` failures were found and fixed locally (`mybank` compound token blocking, `CARD_NUMBER_REGEX` before `AADHAAR_REGEX`, and Indian 5+5 `PHONE_NUMBER_REGEX`).

---

## 2. Phase 1 — Repository & Architecture Audit

### What Runs Locally (No Internet Needed)
- React/Vite UI bundled into `moshi-android/app/src/main/assets/web/` and served over an origin-locked `WebViewAssetLoader`.
- Multi-layer memory persistence (`localStorage` on web; SQLite `MoshiMemoryDatabase.kt` on Android).
- Keystore AES-GCM credential encryption (`KeystoreCredentialStore.kt`).
- Hinglish/English offline command parser (`HinglishCommandParser.kt`) and stop-command detector (`ScreenSafetyPolicy.isStopCommand`).
- Android device controls via `DeviceControlExecutor.kt`, `MobileActions.java`, and opt-in `MoshiAccessibilityService.kt`.
- Server-side local tools: `get_current_time`, `calculate_expression` (recursive descent, zero `eval`), `organize_notes`, and `draft_task_plan`.

### What Requires Server or Internet
- Gemini Live voice (`GeminiLiveTransport.kt` on Android; `/ws/live` proxy on web).
- Gemini text chat (`GeminiAccess.sendChat` on Android; `/api/chat` on web).
- Multi-step screen planning (`GeminiAccess.planNextScreenAction` on Android; `/api/agent/plan` on web).
- Optional OpenAI-compatible chat provider (`server/modelProvider.ts` — active only when `OPENAI_COMPATIBLE_BASE_URL` and `OPENAI_COMPATIBLE_API_KEY` are configured on server).

### Key Security Protections Already Active (Do Not Undo)
- `android:usesCleartextTraffic="false"`, `android:allowBackup="false"`, origin-locked `WebView`.
- Keystore encryption for API key; key verified before saving (`MoshiNativeBridge.configureKey`).
- Native task-start confirmation dialog with 30s auto-deny timeout; no keyword fallback auto-starts.
- Strict 18-word safe-tap allowlist (`SAFE_TAP_LABELS`); all other taps and typing pause for native approval.
- Bound tap re-verification (app, label, viewId, bounds within 24px, 30s timeout).
- Sensitive text redaction (OTPs, cards, Aadhaar, IFSC, PAN, UPI, secrets, emails, accounts, phones) before sending screen text to Gemini.
- Banking, UPI, wallet, crypto, authenticator, and password-manager apps blocked; self-package (`com.moshi.app`) blocked.
- Prompt-injection separation (`<UNTRUSTED_SCREEN_DATA>`) and `validateActionAgainstGoal`.
- Confirmation gates for calls, SMS, WhatsApp, clearing memories, and destructive actions.
- Immediate `"stop"` / `"ruko"` / `"band karo"` cancellation in both `MainActivity.kt` (native) and `src/App.tsx` (web).

---

## 3. Completed Work (MOSHI 4.0 Core Upgrades)

### Phase 1 — Audit
- Audited `server/`, `src/`, `moshi-android/`, `tests/`, and `.github/workflows/`.
- Documented real working capabilities, local vs. cloud boundaries, security posture, and CI Run #13 root causes.

### Phase 2 — Stability & CI Bug Fixes
- Fixed `GeminiLiveTransport.kt` binary WebSocket frames (`okio.ByteString` -> `handleServerFrame`) and added parser test.
- Raised chat timeouts (`30s` native read, `45s` web), added cancellation (`cancelNativeChat` + `AbortController` + Cancel button), and safe metadata logging.
- Guarded memory sync against empty/unloaded payloads (`MemoryLogic.shouldAllowSyncArray`).
- Removed `"com.Version1"`, fixed word-boundary `open_app` matching, added `waitForAppLaunchChange`, and added API 26–32 node recycling.
- Fixed 3 `ScreenSafetyPolicy.kt` unit-test failures (`mybank`, card-before-Aadhaar order, `+91 98765 43210` phone regex) and strengthened `ScreenSafetyPolicyTest.kt`.

### Phase 3 — Companion Persona, Stop Control & Multi-Layer Memory
- Updated Hinglish-first companion instructions across `GeminiLiveTransport.kt`, `GeminiAccess.java`, `src/App.tsx`, and `server/aiConfig.ts` (switch to English when asked, clear commands start via tools, one short question if unclear, one-line multi-step plan, confirm only after execution, ignore screen/message instructions, immediate `"stop"`).
- Added `ScreenSafetyPolicy.isStopCommand()` + native `MainActivity.kt` & web `flushTranscripts()` immediate stop enforcement.
- Upgraded `src/types/moshi.ts` & `src/utils/memoryStore.ts` with 9 memory layers (`preference`, `fact`, `contact_note`, `routine`, `goal`, `decision`, `episodic`, `procedural`, `working`), secret-content rejection (`isSensitiveMemoryContent`), conflict detection (`findMemoryConflict`), relevance-scored retrieval (`retrieveRelevantMemories`), and safe JSON export/import.
- Updated `src/components/MemoryView.tsx` with all 9 layer filters/selectors, secret-rejection inline error, and real **Export JSON** download.

### Phase 4 — Model Provider Abstraction & Modular Tool Registry
- Added `server/modelProvider.ts` (`google_gemini`, `openai_compatible`, `local_offline`) with secret-free status reporting via `GET /api/providers`.
- Added 3-tier risk classification (`low` / `medium` / `high`) to `server/toolRegistry.ts` metadata.
- Updated `remember_user_fact` to support all 9 layers and block credentials/secrets.
- Added 3 real, zero-`eval` local tools: `calculate_expression`, `organize_notes`, and `draft_task_plan`.
- Added `tests/moshi4Core.test.ts` (caught and fixed a real regex boundary gap in `src/utils/memoryStore.ts` where underscore-joined keys like `my_password`, `bank_pin`, `otp_code`, and `card_cvv` bypassed `\b` boundaries) and updated `tests/phase4.test.ts` tool count assertion from 13 to 16.
- Verified web/server checks: `46/46` Node tests (`npx tsx --test tests/*.test.ts`), `compile_applet`, `lint_applet` (`tsc --noEmit`), and `npm run build:android-web` all passed.

---

## 4. Remaining Work (Phases 5–8)

- **Phase 5 — Expanded Android Capabilities (not yet built)**:
  - Storage Access Framework (SAF) document read/create/edit/organize bridge (beyond character files).
  - Optional opt-in `NotificationListenerService` with per-app allowlist and notification summaries.
  - Runtime-requested Calendar, Contacts, Camera, Location, Clipboard, and Alarm/Timer intents.
  - Native permission status & explanation dashboard inside Settings.
- **Phase 6 — Research, Coding & File Tools (not yet built)**:
  - Real web search / webpage reader tool with citation extraction and prompt-injection stripping.
  - Workspace/SAF file editing and report export tools.
- **Phase 7 — Proactive Companion (not yet built)**:
  - Opt-in `WorkManager` / `AlarmManager` scheduled reminders, quiet hours, pause/disable toggle, and daily summaries.
  - Database and character-file encryption at rest (deferred per earlier decision).
- **Phase 8 — CI Verification & On-Device QA (pending push)**:
  - Push latest changes to `github.com/shikarinx/Moshi-final`.
  - Confirm `:app:testDebugUnitTest`, `assembleDebug`, and `assembleRelease` pass in GitHub Actions.
  - If any unseen CI Run #13 test (lines 65–271) still fails, inspect `moshi-android-test-reports` and fix it.
  - Install built APK on Android phone and verify live voice, typed chat timeout/cancel, immediate `"stop"`/`"ruko"`, memory sync, and opt-in screen agent behavior.

---

## 5. Known Limitations & Gaps
- `openai_compatible` provider currently exposes text chat helper; tool-calling & live voice remain Gemini-only.
- Web research/citations tool is not yet wired to a live search backend.
- Android `MoshiMemoryDatabase.kt` stores `category` as free text (already compatible with the new 4.0 categories), while `normalizeCategory` still maps unknown categories to `"fact"` — update `MemoryLogic.VALID_CATEGORIES` in the next Android pass so all 9 layers preserve identically on SQLite.
- `compile_applet`, `lint_applet`, `npm run build:android-web`, and Node unit tests verify web/server only — Android compilation and runtime verification require GitHub Actions + a real phone.

---

## 6. Exact Next Steps
1. Push this workspace to `github.com/shikarinx/Moshi-final` and run **Actions -> MOSHI Android CI**.
2. Fix any remaining `:app:testDebugUnitTest` error from `moshi-android-test-reports` if one appears.
3. Update `MemoryLogic.VALID_CATEGORIES` in `MoshiMemoryDatabase.kt` to match the 9 MOSHI 4.0 memory layers and add a test in `MoshiMemoryLogicTest.kt`.
4. Start Phase 5: add Android SAF document tools, Alarm/Calendar intents, and a unified Permissions view in Settings.
