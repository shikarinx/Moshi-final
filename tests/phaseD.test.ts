import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';
import {
  clearNativeMemories,
  deleteNativeMemory,
  executeParsedNativeCommand,
  getNativeBridgeState,
  listNativeMemories,
  parseOfflineNativeCommand,
  saveMoshiPrefsToNative,
  sendNativeVoiceText,
  startNativeVoicePipeline,
  stopNativeVoicePipeline,
  subscribeNativeEvent,
  syncMemoriesToNative,
} from '../src/bridge/moshiNativeBridge';
import { createThreeRuntimeRendererRegistry } from '../src/character/rendererRegistry';

const ROOT = process.cwd();

test('Phase D native bridge wrappers degrade safely on web and dispatch validated Android calls', () => {
  const prevWindow = (globalThis as { window?: unknown }).window;

  try {
    // 1. Plain web browser mode
    delete (globalThis as { window?: unknown }).window;
    const webVoice = startNativeVoicePipeline({ voiceName: 'Aoede' });
    assert.equal(webVoice.ok, false);
    assert.equal(webVoice.code, 'WEB_HOST');

    const webCmd = executeParsedNativeCommand('cmd-1', 'youtube kholo');
    assert.equal(webCmd.ok, false);
    assert.equal(webCmd.code, 'WEB_HOST');

    const webMem = listNativeMemories();
    assert.equal(webMem.ok, false);
    assert.equal(webMem.code, 'WEB_HOST');

    // 2. Simulated Android Phase D WebView host
    const calls: string[] = [];
    const mockHost: {
      MoshiNative: Record<string, (...args: unknown[]) => string>;
      MoshiEvents: Record<string, (p: unknown) => void>;
    } = {
      MoshiNative: {
        getState: () =>
          JSON.stringify({
            platform: 'android',
            phase: 'D',
            origin: 'https://appassets.androidplatform.net',
            characterState: 'LISTENING',
            liveServiceRunning: true,
            nativeVoiceActive: true,
            overlayVisible: false,
            credential: {
              isConfigured: true,
              isVerified: true,
              verifiedModel: 'gemini-2.5-flash',
              providerErrorCode: '',
            },
            permissions: {
              recordAudio: true,
              readContacts: true,
              postNotifications: true,
              overlay: false,
            },
            importedCharacterCount: 0,
            legacySlots: {
              audioEngine: 'active_native_pcm',
              commandParser: 'active_hinglish',
              liveTransport: 'active_bidi_ws',
              memoryStore: 'sqlite_synced',
              accessibility: 'opt_in_disabled',
              callMonitor: 'opt_in_disabled',
            },
          }),
        startNativeVoicePipeline: (cfg) => {
          calls.push(`start:${String(cfg)}`);
          return JSON.stringify({ ok: true, requested: true });
        },
        stopNativeVoicePipeline: () => {
          calls.push('stop');
          return JSON.stringify({ ok: true });
        },
        sendNativeVoiceText: (txt) => {
          calls.push(`text:${String(txt)}`);
          return JSON.stringify({ ok: true });
        },
        parseOfflineCommand: (txt) =>
          JSON.stringify({
            ok: true,
            matched: true,
            type: 'CALL',
            params: { name: String(txt) },
            requiresConfirmation: true,
          }),
        executeParsedCommand: (id, txt) => {
          calls.push(`exec:${String(id)}:${String(txt)}`);
          return JSON.stringify({
            ok: true,
            result: { status: 'delegated_to_mobile_actions', requiresConfirmation: true },
          });
        },
        syncMemoriesFromWeb: (json) => {
          const parsed = JSON.parse(String(json)) as unknown[];
          calls.push(`syncMem:${parsed.length}`);
          return JSON.stringify({ ok: true, syncedCount: parsed.length });
        },
        saveMoshiPrefsNative: (json) => {
          calls.push(`prefs:${String(json).length}`);
          return JSON.stringify({ ok: true });
        },
        deleteNativeMemory: (id) => {
          calls.push(`delMem:${String(id)}`);
          return JSON.stringify({ ok: true, deleted: true });
        },
        clearNativeMemories: () => {
          calls.push('clearMem');
          return JSON.stringify({ ok: true, cleared: true });
        },
      },
      MoshiEvents: {},
    };
    (globalThis as { window: unknown }).window = mockHost;

    const state = getNativeBridgeState();
    assert.equal(state.phase, 'D');
    assert.equal(state.legacySlots.audioEngine, 'active_native_pcm');
    assert.equal(state.legacySlots.commandParser, 'active_hinglish');
    assert.equal(state.legacySlots.accessibility, 'opt_in_disabled');

    assert.equal(startNativeVoicePipeline({ userName: 'Aarav', personality: 'gf' }).ok, true);
    assert.equal(sendNativeVoiceText('').code, 'INVALID_TEXT');
    assert.equal(sendNativeVoiceText('Namaste MOSHI').ok, true);
    assert.equal(stopNativeVoicePipeline().ok, true);

    const parsed = parseOfflineNativeCommand('Mom ko call karo');
    assert.equal(parsed.matched, true);
    assert.equal(parsed.requiresConfirmation, true);

    assert.equal(executeParsedNativeCommand('bad id', 'youtube kholo').code, 'INVALID_ACTION_ID');
    assert.equal(executeParsedNativeCommand('cmd-42', 'Mom ko call karo').ok, true);

    const synced = syncMemoriesToNative([
      {
        id: 'm1',
        key: 'tea',
        value: 'Masala chai',
        category: 'preference',
        source: 'user',
        createdAt: 1000,
        updatedAt: 1000,
      },
    ]);
    assert.equal(synced.syncedCount, 1);
    assert.equal(saveMoshiPrefsToNative('{"userName":"Aarav"}').ok, true);
    assert.equal(deleteNativeMemory('m1').ok, true);
    assert.equal(clearNativeMemories().ok, true);

    let lastAmp = -1;
    const unsub = subscribeNativeEvent<{ amplitude: number }>('onAudioAmplitude', (p) => {
      lastAmp = p.amplitude;
    });
    mockHost.MoshiEvents.onAudioAmplitude?.({ amplitude: 0.72 });
    assert.equal(lastAmp, 0.72);
    unsub();

    assert.ok(calls.length >= 6);
  } finally {
    if (prevWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      (globalThis as { window?: unknown }).window = prevWindow;
    }
  }
});

test('Phase D Android files, OkHttp dependency, tests, and opt-in guardrails exist', () => {
  const requiredFiles = [
    'moshi-android/app/src/main/kotlin/com/moshi/app/audio/NativeAudioEngine.kt',
    'moshi-android/app/src/main/kotlin/com/moshi/app/commands/HinglishCommandParser.kt',
    'moshi-android/app/src/main/kotlin/com/moshi/app/actions/DeviceControlExecutor.kt',
    'moshi-android/app/src/main/kotlin/com/moshi/app/ai/GeminiLiveTransport.kt',
    'moshi-android/app/src/main/kotlin/com/moshi/app/memory/MoshiMemoryDatabase.kt',
    'moshi-android/app/src/main/kotlin/com/moshi/app/voice/MoshiVoiceSessionOrchestrator.kt',
    'moshi-android/app/src/main/kotlin/com/moshi/app/security/ScreenSafetyPolicy.kt',
    'moshi-android/app/src/test/kotlin/com/moshi/app/NativeAudioEngineRmsTest.kt',
    'moshi-android/app/src/test/kotlin/com/moshi/app/HinglishCommandParserTest.kt',
    'moshi-android/app/src/test/kotlin/com/moshi/app/GeminiLiveTransportParserTest.kt',
    'moshi-android/app/src/test/kotlin/com/moshi/app/MoshiMemoryLogicTest.kt',
    'moshi-android/app/src/test/kotlin/com/moshi/app/ScreenSafetyPolicyTest.kt',
  ];

  for (const rel of requiredFiles) {
    assert.ok(existsSync(resolve(ROOT, rel)), `Missing Phase D file: ${rel}`);
  }

  const gradle = readFileSync(resolve(ROOT, 'moshi-android/app/build.gradle.kts'), 'utf8');
  assert.ok(gradle.includes('com.squareup.okhttp3:okhttp:4.12.0'));
  assert.ok(gradle.includes('isDebuggable = false'), 'Release build must not be debuggable');
  assert.ok(gradle.includes('isMinifyEnabled = true'), 'Release build must enable R8');
  assert.ok(gradle.includes('0.4.0-phase-d'), 'versionName must align with Phase D');

  const bridgeKt = readFileSync(
    resolve(ROOT, 'moshi-android/app/src/main/kotlin/com/moshi/app/bridge/MoshiNativeBridge.kt'),
    'utf8'
  );
  assert.ok(bridgeKt.includes('.put("phase", "D")'));
  assert.ok(!bridgeKt.includes('confirmAutonomousStep'), 'JS must not approve autonomous agent steps');
  const verifyIdx = bridgeKt.indexOf('geminiAccess.verify(');
  const saveIdx = bridgeKt.indexOf('credentialStore.saveApiKey(');
  assert.ok(verifyIdx > -1 && saveIdx > verifyIdx, 'configureKey must verify before saving');

  const bridgeTs = readFileSync(resolve(ROOT, 'src/bridge/moshiNativeBridge.ts'), 'utf8');
  assert.ok(!bridgeTs.includes('confirmAutonomousStep'));
  assert.ok(bridgeTs.includes('deleteNativeMemory'));
  assert.ok(bridgeTs.includes('clearNativeMemories'));

  const appTsx = readFileSync(resolve(ROOT, 'src/App.tsx'), 'utf8');
  assert.ok(!appTsx.includes('[[MOSHI_RUN_TASK:'), 'Chat LLM must not auto-start screen agent');
  assert.ok(!appTsx.includes('confirmNativeAutonomousStep'));

  const webViewHost = readFileSync(
    resolve(ROOT, 'moshi-android/app/src/main/kotlin/com/moshi/app/bridge/MoshiWebViewHost.kt'),
    'utf8'
  );
  assert.ok(webViewHost.includes('setWebContentsDebuggingEnabled'));
  assert.ok(!existsSync(resolve(ROOT, 'moshi-android/app/src/main/assets/web-fallback/index.html')));

  const manifest = readFileSync(
    resolve(ROOT, 'moshi-android/app/src/main/AndroidManifest.xml'),
    'utf8'
  );
  assert.ok(manifest.includes('ACCESS_NETWORK_STATE'));
  // Opt-in services remain un-registered unless explicitly enabled
  assert.ok(!manifest.includes('AccessibilityHelperService'));
  assert.ok(!manifest.includes('CallMonitorService'));
  assert.ok(!manifest.includes('BootReceiver'));
  assert.ok(!manifest.includes('CALL_PHONE'));

  const liveTransport = readFileSync(
    resolve(ROOT, 'moshi-android/app/src/main/kotlin/com/moshi/app/ai/GeminiLiveTransport.kt'),
    'utf8'
  );
  assert.ok(!liveTransport.includes('BidiGenerateContent?key='), 'Must never pass API key in URL query');
  assert.ok(liveTransport.includes('import okio.ByteString'), 'Must import okio.ByteString for binary WS frames');
  assert.ok(
    liveTransport.includes('override fun onMessage(webSocket: WebSocket, bytes: ByteString)'),
    'Must handle binary WebSocket frames (including setupComplete)'
  );
  assert.ok(liveTransport.includes('bytes.utf8()'), 'Must decode binary WS frames as UTF-8');

  const geminiAccess = readFileSync(
    resolve(ROOT, 'moshi-android/app/src/main/java/com/moshi/app/ai/GeminiAccess.java'),
    'utf8'
  );
  assert.ok(geminiAccess.includes('CHAT_READ_TIMEOUT_MS = 30_000'), 'sendChat read timeout must be 30000ms');
  assert.ok(geminiAccess.includes('elapsedMs='), 'sendChat must log elapsed time');
  assert.ok(geminiAccess.includes('status='), 'sendChat must log HTTP status');
  assert.ok(!geminiAccess.includes('LOGGER.info("sendChat model=" + candidateModel + " key='), 'Must never log API key');
  const sendChatLogLines = geminiAccess.split('\n').filter((line) => line.includes('LOGGER.info('));
  assert.ok(sendChatLogLines.length >= 2);
  for (const logLine of sendChatLogLines) {
    assert.ok(!logLine.includes('key') && !logLine.includes('Message') && !logLine.includes('text'), `Unsafe log line: ${logLine}`);
  }

  assert.ok(bridgeKt.includes('cancelNativeChat'), 'Native bridge must expose cancelNativeChat');
  assert.ok(bridgeTs.includes('cancelNativeChat'), 'TS bridge must expose cancelNativeChat');
  assert.ok(appTsx.includes('45000'), 'Web chat timer must be raised to 45s');
  assert.ok(appTsx.includes('handleCancelChat'), 'App must allow cancelling chat while thinking');
  assert.ok(appTsx.includes('memoriesLoadedRef'), 'Memory sync must wait until mount load finishes');
  assert.ok(appTsx.includes('memories.length > 0'), 'Empty memory list must never trigger syncMemoriesToNative');

  const memoryDbKt = readFileSync(
    resolve(ROOT, 'moshi-android/app/src/main/kotlin/com/moshi/app/memory/MoshiMemoryDatabase.kt'),
    'utf8'
  );
  assert.ok(memoryDbKt.includes('shouldAllowSyncArray'), 'Memory DB must guard empty/invalid sync payloads');
  assert.ok(
    !memoryDbKt.includes('if (incomingKeys.isEmpty()) {\n                db.delete("memories", null, null)'),
    'replaceFromJsonArray must never wipe native DB on empty array'
  );

  const policyKt = readFileSync(
    resolve(ROOT, 'moshi-android/app/src/main/kotlin/com/moshi/app/security/ScreenSafetyPolicy.kt'),
    'utf8'
  );
  assert.ok(!policyKt.includes('com.Version1'), 'Stray com.Version1 package must be removed');

  const mobileActionsJava = readFileSync(
    resolve(ROOT, 'moshi-android/app/src/main/java/com/moshi/app/actions/MobileActions.java'),
    'utf8'
  );
  assert.ok(
    mobileActionsJava.includes('matchesAppLabelWordBoundary'),
    'open_app must use exact or word-boundary matching'
  );
  assert.ok(!mobileActionsJava.includes('candidate.contains(wanted)'), 'Must remove partial contains() app matching');

  const screenAgentKt = readFileSync(
    resolve(ROOT, 'moshi-android/app/src/main/kotlin/com/moshi/app/agent/MoshiScreenAgent.kt'),
    'utf8'
  );
  assert.ok(
    screenAgentKt.includes('waitForAppLaunchChange'),
    'Agent must wait for app launch window confirmation before next screen capture'
  );

  const accSvcKt = readFileSync(
    resolve(ROOT, 'moshi-android/app/src/main/kotlin/com/moshi/app/accessibility/MoshiAccessibilityService.kt'),
    'utf8'
  );
  assert.ok(accSvcKt.includes('recycleNodeSafely'), 'Must recycle AccessibilityNodeInfo nodes on API 26-32');
  assert.ok(accSvcKt.includes('Build.VERSION_CODES.TIRAMISU'), 'Recycle must be guarded for API < 33');

  const ciYml = readFileSync(resolve(ROOT, '.github/workflows/android-ci.yml'), 'utf8');
  assert.ok(ciYml.includes('testDebugUnitTest'));
  assert.ok(ciYml.includes('assembleDebug'));
  assert.ok(ciYml.includes('assembleRelease'));
});

test('Three.js runtime renderer registry enables live .glb, .vrm, and .pmx model rendering', () => {
  const registry = createThreeRuntimeRendererRegistry();
  assert.equal(registry.supportsFormat('glb'), true);
  assert.equal(registry.supportsFormat('vrm'), true);
  assert.equal(registry.supportsFormat('pmx'), true);

  const resolved = registry.resolveForRecord({
    id: 'm-pmx',
    displayName: 'companion.pmx',
    format: 'pmx',
    fileSizeBytes: 120_000,
    importedAtMs: 2000,
    renderSupported: true,
    fallbackActive: false,
  });
  assert.equal(resolved.mode, 'custom_adapter');
  assert.equal(resolved.fallbackActive, false);
  assert.equal(resolved.adapterId, 'three_pmx_mmd_loader');
});

test('MOSHI voice session uses non-call audio and notification configuration', () => {
  const liveServiceJava = readFileSync(
    resolve(ROOT, 'moshi-android/app/src/main/java/com/moshi/app/voice/LiveVoiceService.java'),
    'utf8'
  );
  assert.ok(
    liveServiceJava.includes('Notification.CATEGORY_SERVICE'),
    'LiveVoiceService must use CATEGORY_SERVICE instead of CATEGORY_CALL'
  );
  assert.ok(
    !liveServiceJava.includes('CATEGORY_CALL'),
    'LiveVoiceService must never classify the voice assistant notification as a call'
  );

  const audioEngineKt = readFileSync(
    resolve(ROOT, 'moshi-android/app/src/main/kotlin/com/moshi/app/audio/NativeAudioEngine.kt'),
    'utf8'
  );
  assert.ok(
    audioEngineKt.includes('MediaRecorder.AudioSource.VOICE_RECOGNITION'),
    'NativeAudioEngine must capture with non-call VOICE_RECOGNITION'
  );
  assert.ok(
    !audioEngineKt.includes('MediaRecorder.AudioSource.VOICE_COMMUNICATION'),
    'NativeAudioEngine must not capture with VoIP VOICE_COMMUNICATION'
  );
  assert.ok(audioEngineKt.includes('AudioAttributes.USAGE_ASSISTANT'));
  assert.ok(audioEngineKt.includes('AudioAttributes.CONTENT_TYPE_SPEECH'));
  assert.ok(audioEngineKt.includes('AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK'));
  assert.ok(audioEngineKt.includes('abandonAudioFocusRequest'));
  assert.ok(!audioEngineKt.includes('.mode ='));
  assert.ok(!audioEngineKt.includes('startBluetoothSco'));
  assert.ok(!audioEngineKt.includes('setCommunicationDevice'));
  assert.ok(!audioEngineKt.includes('isSpeakerphoneOn'));

  const manifest = readFileSync(
    resolve(ROOT, 'moshi-android/app/src/main/AndroidManifest.xml'),
    'utf8'
  );
  assert.ok(manifest.includes('android:foregroundServiceType="microphone|mediaPlayback"'));
  assert.ok(!manifest.includes('phoneCall'));
  assert.ok(!manifest.includes('FOREGROUND_SERVICE_PHONE_CALL'));
  assert.ok(!manifest.includes('MANAGE_OWN_CALLS'));
  assert.ok(!manifest.includes('ConnectionService'));
  assert.ok(!manifest.includes('TelecomManager'));
});

test('Device Control uses native package launching, honest outcomes, and blocks web-link substitution', () => {
  const mobileActionsJava = readFileSync(
    resolve(ROOT, 'moshi-android/app/src/main/java/com/moshi/app/actions/MobileActions.java'),
    'utf8'
  );
  assert.ok(mobileActionsJava.includes('cleanAppName'));
  assert.ok(mobileActionsJava.includes('resolveCanonicalOutcome'));
  assert.ok(mobileActionsJava.includes('getLaunchIntentForPackage'));
  assert.ok(mobileActionsJava.includes('com.whatsapp.w4b'));
  assert.ok(mobileActionsJava.includes('com.google.android.calendar'));
  const openAppSection = mobileActionsJava.slice(
    mobileActionsJava.indexOf('private void openApp('),
    mobileActionsJava.indexOf('private String whatsappPackage(')
  );
  assert.ok(!openAppSection.includes('https://wa.me/'), 'openApp must not fall back to WhatsApp web URL');
  assert.ok(!openAppSection.includes('https://www.youtube.com'), 'openApp must not substitute YouTube web URL');
  assert.ok(!openAppSection.includes('https://www.google.com'), 'openApp must not substitute Google web URL');

  const executorKt = readFileSync(
    resolve(ROOT, 'moshi-android/app/src/main/kotlin/com/moshi/app/actions/DeviceControlExecutor.kt'),
    'utf8'
  );
  assert.ok(executorKt.includes('"pending_native_action"'));
  assert.ok(executorKt.includes('"PENDING"'));
  assert.ok(!executorKt.includes('Routed command through Android MobileActions.'));

  const accSvcKt = readFileSync(
    resolve(ROOT, 'moshi-android/app/src/main/kotlin/com/moshi/app/accessibility/MoshiAccessibilityService.kt'),
    'utf8'
  );
  assert.ok(accSvcKt.includes('"canSeeScreen"'));
  assert.ok(accSvcKt.includes('"protectedContent"'));
  assert.ok(accSvcKt.includes('"appName"'));
  assert.ok(accSvcKt.includes('"buttons"'));
  assert.ok(accSvcKt.includes('fun getServiceState('));

  const manifest = readFileSync(
    resolve(ROOT, 'moshi-android/app/src/main/AndroidManifest.xml'),
    'utf8'
  );
  assert.ok(manifest.includes('android.settings.SETTINGS'));
  assert.ok(!manifest.includes('android.provider.Settings.ACTION_SETTINGS'));
  assert.ok(manifest.includes('com.google.android.calendar'));

  const liveTransport = readFileSync(
    resolve(ROOT, 'moshi-android/app/src/main/kotlin/com/moshi/app/ai/GeminiLiveTransport.kt'),
    'utf8'
  );
  assert.ok(liveTransport.includes('[ANDROID_RESULT outcome=SUCCESS]'));
  assert.ok(liveTransport.includes('accessibilityStatus'));

  const appTsx = readFileSync(resolve(ROOT, 'src/App.tsx'), 'utf8');
  assert.ok(appTsx.includes('[ANDROID_RESULT outcome='));
  assert.ok(appTsx.includes("outcome === 'PENDING'"));
  assert.ok(appTsx.includes("parsed.type === 'OPEN_APP'"));
});
