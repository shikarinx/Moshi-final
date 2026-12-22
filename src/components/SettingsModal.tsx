import React, { useEffect, useState } from 'react';
import {
  Check,
  KeyRound,
  PhoneIncoming,
  Plus,
  ShieldCheck,
  Smartphone,
  Trash2,
  X,
} from 'lucide-react';
import {
  checkNativeConnection,
  clearNativeApiKey,
  configureNativeApiKey,
  getNativeBridgeState,
  isAndroidNativeHost,
  openNativeAccessibilitySettings,
  openNativeAppSettings,
  openNativeBatterySettings,
  openNativeOverlaySettings,
  subscribeNativeEvent,
  type MoshiNativeState,
} from '../bridge/moshiNativeBridge';
import {
  applyThemeCssVars,
  MOSHI_GLASS_PANEL,
  MOSHI_GLASS_SUBTLE,
} from '../theme/moshiTheme';
import {
  LANGUAGE_OPTIONS,
  MODEL_OPTIONS,
  ORB_INTENSITY_OPTIONS,
  RESPONSE_LENGTH_OPTIONS,
  THEME_OPTIONS,
  VOICE_OPTIONS,
  VOICE_STYLE_OPTIONS,
  type AccentTone,
  type ModelOption,
  type MoshiSettings,
  type OrbIntensity,
  type PersonalityMode,
  type PreferredLanguage,
  type PrimeContact,
  type ResponseLength,
  type VoiceName,
  type VoiceStyle,
} from '../types/moshi';
import { clampSpeechRate } from '../utils/storage';

interface SettingsModalProps {
  settings: MoshiSettings;
  micPermission: 'granted' | 'denied' | 'prompt' | 'unknown';
  speechSupported: boolean;
  isOnline: boolean;
  hasApiKey: boolean | null;
  onRequestMic: () => void;
  onSimulateIncomingCall: (callerName: string) => void;
  onSelectTheme?: (tone: AccentTone) => void;
  onSave: (next: MoshiSettings) => void;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  settings,
  micPermission,
  speechSupported,
  isOnline,
  hasApiKey,
  onRequestMic,
  onSimulateIncomingCall,
  onSelectTheme,
  onSave,
}) => {
  const [userName, setUserName] = useState(settings.userName);
  const [modelOption, setModelOption] = useState<ModelOption>(settings.modelOption);
  const [voice, setVoice] = useState<VoiceName>(settings.voice);
  const [voiceStyle, setVoiceStyle] = useState<VoiceStyle>(settings.voiceStyle);
  const [speechRate, setSpeechRate] = useState<number>(settings.speechRate);
  const [personality, setPersonality] = useState<PersonalityMode>(settings.personality);
  const [preferredLanguage, setPreferredLanguage] = useState<PreferredLanguage>(
    settings.preferredLanguage
  );
  const [responseLength, setResponseLength] = useState<ResponseLength>(
    settings.responseLength
  );
  const [accentTone, setAccentTone] = useState<AccentTone>(settings.accentTone);
  const [orbIntensity, setOrbIntensity] = useState<OrbIntensity>(settings.orbIntensity);
  const [reducedMotion, setReducedMotion] = useState(settings.reducedMotion);
  const [soundEffects, setSoundEffects] = useState(settings.soundEffects);
  const [zenMode, setZenMode] = useState(settings.zenMode);
  const [primeContacts, setPrimeContacts] = useState<PrimeContact[]>(settings.primeContacts);
  const [wakeWordEnabled, setWakeWordEnabled] = useState(settings.wakeWordEnabled);
  const [overlayEnabled, setOverlayEnabled] = useState(settings.overlayEnabled);
  const [savedNotice, setSavedNotice] = useState(false);

  const [showAddDialog, setShowAddDialog] = useState(false);
  const [newName, setNewName] = useState('');
  const [newNumber, setNewNumber] = useState('');

  const androidHost = isAndroidNativeHost();
  const [nativeState, setNativeState] = useState<MoshiNativeState | null>(() =>
    androidHost ? getNativeBridgeState() : null
  );
  const [nativeKeyInput, setNativeKeyInput] = useState('');
  const [nativeKeyNotice, setNativeKeyNotice] = useState('');

  useEffect(() => {
    if (!androidHost) return;
    const refresh = () => setNativeState(getNativeBridgeState());
    const unsubCred = subscribeNativeEvent<{
      ok?: boolean;
      isVerified?: boolean;
      message?: string;
    }>('onCredentialState', (payload) => {
      refresh();
      if (payload.ok && payload.isVerified) {
        setNativeKeyNotice('Key verified and ready.');
      } else if (payload.ok === false) {
        setNativeKeyNotice(payload.message || 'Key verification failed.');
      }
    });
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      unsubCred();
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [androidHost]);

  useEffect(() => {
    setUserName(settings.userName);
    setModelOption(settings.modelOption);
    setVoice(settings.voice);
    setVoiceStyle(settings.voiceStyle);
    setSpeechRate(settings.speechRate);
    setPersonality(settings.personality);
    setPreferredLanguage(settings.preferredLanguage);
    setResponseLength(settings.responseLength);
    setAccentTone(settings.accentTone);
    setOrbIntensity(settings.orbIntensity);
    setReducedMotion(settings.reducedMotion);
    setSoundEffects(settings.soundEffects);
    setZenMode(settings.zenMode);
    setPrimeContacts(settings.primeContacts);
    setWakeWordEnabled(settings.wakeWordEnabled);
    setOverlayEnabled(settings.overlayEnabled);
  }, [settings]);

  const handleAddContact = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = newName.trim();
    const trimmedNumber = newNumber.trim();
    if (!trimmedName || !trimmedNumber) return;
    setPrimeContacts((prev) => [
      ...prev,
      {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        name: trimmedName,
        number: trimmedNumber,
      },
    ]);
    setNewName('');
    setNewNumber('');
    setShowAddDialog(false);
  };

  const handleDeleteContact = (id: string) => {
    setPrimeContacts((prev) => prev.filter((c) => c.id !== id));
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    onSave({
      userName: userName.trim() || 'Sir',
      modelOption,
      voice,
      voiceStyle,
      speechRate: clampSpeechRate(speechRate),
      personality,
      preferredLanguage,
      responseLength,
      accentTone,
      orbIntensity,
      reducedMotion,
      soundEffects,
      zenMode,
      primeContacts,
      wakeWordEnabled,
      overlayEnabled,
      outfit: settings.outfit,
      characterView: settings.characterView,
    });
    setSavedNotice(true);
    window.setTimeout(() => setSavedNotice(false), 2500);
  };

  const toggleRow = (
    label: string,
    active: boolean,
    onToggle: () => void,
    options?: { disabled?: boolean; offLabel?: string; onLabel?: string }
  ) => (
    <button
      type="button"
      disabled={options?.disabled}
      onClick={onToggle}
      className={`w-full min-h-[44px] px-3.5 rounded-xl flex items-center justify-between text-xs transition-all cursor-pointer disabled:opacity-45 ${
        active
          ? 'moshi-glass-accent text-[var(--moshi-text)] font-medium'
          : `${MOSHI_GLASS_SUBTLE} text-[var(--moshi-text-soft)] hover:border-[rgba(var(--moshi-accent-rgb),0.42)]`
      }`}
    >
      <span>{label}</span>
      <span
        className={`font-mono tracking-[0.16em] text-[10px] uppercase ${
          active ? 'text-[var(--moshi-accent)]' : 'text-[var(--moshi-muted)]'
        }`}
      >
        {active ? (options?.onLabel ?? 'ACTIVE') : (options?.offLabel ?? 'OFF')}
      </span>
    </button>
  );

  return (
    <div className="w-full max-w-5xl mx-auto px-4 sm:px-6 pt-4 pb-24 md:py-7">
      <header className={`${MOSHI_GLASS_PANEL} mb-6 p-5 flex items-end justify-between gap-4`}>
        <div>
          <p className="text-[11px] italic tracking-[0.22em] text-[var(--moshi-accent)] uppercase">
            SYSTEM CONFIGURATION
          </p>
          <h1 className="text-xl font-bold text-[var(--moshi-text)] mt-1">Config Console</h1>
          <p className="text-xs text-[var(--moshi-muted)] mt-0.5">
            Synced with voice commands — try saying &ldquo;change voice to male,
            be professional, and set red theme&rdquo;
          </p>
        </div>
        {savedNotice && (
          <span className="moshi-glass-accent inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[11px] font-mono tracking-[0.14em] uppercase text-[var(--moshi-text)] shrink-0">
            <Check className="w-3.5 h-3.5 text-[var(--moshi-accent)]" />
            <span>SAVED</span>
          </span>
        )}
      </header>

      <form onSubmit={handleSave} className="space-y-6">
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Column 1: Voice, Personality, Theme & Reactor */}
          <div className="space-y-6">
            {/* Voice Engine & Identity */}
            <section className={`${MOSHI_GLASS_PANEL} p-5 space-y-4`}>
              <h2 className="text-xs font-mono tracking-[0.2em] uppercase text-[var(--moshi-accent)] border-b border-[var(--moshi-divider)] pb-2.5">
                01 · Companion &amp; Voice Engine
              </h2>

              <div>
                <label
                  htmlFor="moshi-user-name"
                  className="block text-[10px] font-mono uppercase tracking-[0.16em] text-[var(--moshi-muted)] mb-1.5"
                >
                  Operator Name
                </label>
                <input
                  id="moshi-user-name"
                  type="text"
                  value={userName}
                  onChange={(e) => setUserName(e.target.value)}
                  placeholder="How MOSHI addresses you"
                  className="moshi-glass-input w-full min-h-[44px] px-3.5 rounded-xl text-sm text-[var(--moshi-text)] placeholder:text-[var(--moshi-subtle)]"
                />
              </div>

              <div>
                <span className="block text-[10px] font-mono uppercase tracking-[0.16em] text-[var(--moshi-muted)] mb-2">
                  AI Model Profile
                </span>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  {MODEL_OPTIONS.map((opt) => {
                    const active = modelOption === opt.value;
                    const match = opt.label.match(/^(.*?)\s*\((.*?)\)$/);
                    const title = match ? match[1] : opt.label;
                    const subtitle = match ? match[2] : 'Audio Engine';
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        aria-pressed={active}
                        onClick={() => setModelOption(opt.value)}
                        className={`min-h-[54px] px-3 py-2 rounded-2xl text-left cursor-pointer flex flex-col justify-center ${
                          active
                            ? 'moshi-glass-control-active text-white'
                            : 'moshi-glass-control text-[var(--moshi-text)]'
                        }`}
                      >
                        <span className="text-xs font-semibold leading-tight flex items-center justify-between gap-1.5">
                          <span className="truncate">{title}</span>
                          <span
                            className={`w-2 h-2 rounded-full shrink-0 transition-all ${
                              active
                                ? 'bg-white shadow-[0_0_10px_rgba(255,255,255,0.9),0_0_14px_rgba(var(--moshi-accent-rgb),0.9)]'
                                : 'border border-[var(--moshi-divider)] bg-[var(--moshi-surface-tint)]'
                            }`}
                          />
                        </span>
                        <span
                          className={`text-[10px] font-mono tracking-[0.06em] mt-0.5 truncate ${
                            active ? 'text-white/85' : 'text-[var(--moshi-muted)]'
                          }`}
                        >
                          {subtitle}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="moshi-glass-chamber p-3.5 space-y-3.5">
                {/* Official Female MOSHI Voice Profile cards */}
                <div>
                  <div className="flex items-center justify-between gap-2 mb-2">
                    <span className="text-[10px] font-mono uppercase tracking-[0.16em] text-[var(--moshi-text-soft)]">
                      Official Female Voice
                    </span>
                    <span className="text-[10px] font-mono tracking-[0.12em] uppercase px-2 py-0.5 rounded-full moshi-glass-control text-[var(--moshi-accent)]">
                      {VOICE_OPTIONS.find((v) => v.value === voice)?.label ?? 'Moshi Leda'}
                    </span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    {VOICE_OPTIONS.map((opt) => {
                      const active = voice === opt.value;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          aria-pressed={active}
                          onClick={() => setVoice(opt.value)}
                          className={`min-h-[60px] px-3 py-2 rounded-2xl text-left flex flex-col justify-between cursor-pointer ${
                            active
                              ? 'moshi-glass-control-active text-white'
                              : 'moshi-glass-control text-[var(--moshi-text)]'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-1 w-full">
                            <span className="text-xs font-semibold truncate">
                              {opt.label}
                            </span>
                            <span
                              className={`w-2 h-2 rounded-full shrink-0 transition-all ${
                                active
                                  ? 'bg-white shadow-[0_0_10px_rgba(255,255,255,0.95),0_0_14px_rgba(var(--moshi-accent-rgb),0.9)]'
                                  : 'border border-[var(--moshi-divider)] bg-[var(--moshi-surface-tint)]'
                              }`}
                            />
                          </div>
                          <span
                            className={`text-[10px] font-mono uppercase tracking-[0.1em] ${
                              active ? 'text-white/85' : 'text-[var(--moshi-muted)]'
                            }`}
                          >
                            {opt.tone}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Speaking Style / Accent glass cards */}
                <div>
                  <span className="block text-[10px] font-mono uppercase tracking-[0.16em] text-[var(--moshi-text-soft)] mb-2">
                    Speaking Style
                  </span>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {VOICE_STYLE_OPTIONS.map((opt) => {
                      const active = voiceStyle === opt.value;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          aria-pressed={active}
                          onClick={() => setVoiceStyle(opt.value)}
                          className={`min-h-[44px] px-2.5 py-2 rounded-2xl text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap ${
                            active
                              ? 'moshi-glass-control-active text-white'
                              : 'moshi-glass-control text-[var(--moshi-text-soft)] hover:text-[var(--moshi-text)]'
                          }`}
                        >
                          <span
                            className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                              active
                                ? 'bg-white shadow-[0_0_8px_rgba(255,255,255,0.95)]'
                                : 'bg-[var(--moshi-subtle)]/40'
                            }`}
                          />
                          <span className="truncate">{opt.label}</span>
                        </button>
                      );
                    })}
                  </div>
                  {voiceStyle === 'vtuber' && (
                    <p className="text-[11px] text-[var(--moshi-text-soft)] mt-2 leading-relaxed">
                      Official default — bright, cheeky, bouncy English VTuber energy with snappy pacing &amp; comedic timing. Powered live by Moshi Leda.
                    </p>
                  )}
                  {voiceStyle === 'cute_warm' && (
                    <p className="text-[11px] text-[var(--moshi-text-soft)] mt-2 leading-relaxed">
                      Soft, smiling, natural human cadence — no robotic openers or flat pacing. Works in English, Hindi &amp; Hinglish.
                    </p>
                  )}
                  {voiceStyle === 'japanese_girl' && (
                    <p className="text-[11px] text-[var(--moshi-text-soft)] mt-2 leading-relaxed">
                      Warm, sweet, smiling Japanese-accented English with gentle pauses.
                    </p>
                  )}
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-[10px] font-mono uppercase tracking-[0.16em]">
                  <label htmlFor="moshi-speech-rate" className="text-[var(--moshi-muted)]">
                    Speech Rate
                  </label>
                  <span className="tabular-nums text-[var(--moshi-accent)]">
                    {speechRate.toFixed(2)}X
                  </span>
                </div>
                <input
                  id="moshi-speech-rate"
                  type="range"
                  min={0.7}
                  max={1.4}
                  step={0.05}
                  value={speechRate}
                  onChange={(e) => setSpeechRate(Number(e.target.value))}
                  className="moshi-slider w-full cursor-pointer"
                />
              </div>
            </section>

            {/* Personality, Language & Response */}
            <section className={`${MOSHI_GLASS_PANEL} p-5 space-y-4`}>
              <h2 className="text-xs font-mono tracking-[0.2em] uppercase text-[var(--moshi-accent)] border-b border-[var(--moshi-divider)] pb-2.5">
                02 · Behavior &amp; Language
              </h2>

              <div>
                <span className="block text-[10px] font-mono uppercase tracking-[0.16em] text-[var(--moshi-muted)] mb-2">
                  Personality Mode
                </span>
                <div className="grid grid-cols-3 gap-2">
                  {(
                    [
                      { id: 'gf', label: 'Companion' },
                      { id: 'professional', label: 'Pro' },
                      { id: 'assistant', label: 'Assistant' },
                    ] as { id: PersonalityMode; label: string }[]
                  ).map((mode) => (
                    <button
                      key={mode.id}
                      type="button"
                      onClick={() => setPersonality(mode.id)}
                      className={`min-h-[42px] px-2 rounded-xl text-xs font-medium transition-all cursor-pointer whitespace-nowrap ${
                        personality === mode.id
                          ? 'moshi-glass-accent text-[var(--moshi-text)] font-semibold'
                          : `${MOSHI_GLASS_SUBTLE} text-[var(--moshi-muted)] hover:text-[var(--moshi-text)]`
                      }`}
                    >
                      {mode.label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <span className="block text-[10px] font-mono uppercase tracking-[0.16em] text-[var(--moshi-muted)] mb-2">
                  Preferred Language
                </span>
                <div className="grid grid-cols-3 gap-2">
                  {LANGUAGE_OPTIONS.map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => setPreferredLanguage(opt.value)}
                      className={`min-h-[40px] px-2 rounded-xl text-xs font-medium transition-all cursor-pointer ${
                        preferredLanguage === opt.value
                          ? 'moshi-glass-accent text-[var(--moshi-text)] font-semibold'
                          : `${MOSHI_GLASS_SUBTLE} text-[var(--moshi-muted)] hover:text-[var(--moshi-text)]`
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <span className="block text-[10px] font-mono uppercase tracking-[0.16em] text-[var(--moshi-muted)] mb-2">
                  Response Length
                </span>
                <div className="grid grid-cols-3 gap-2">
                  {RESPONSE_LENGTH_OPTIONS.map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => setResponseLength(opt.value)}
                      className={`min-h-[40px] px-2 rounded-xl text-xs font-medium transition-all cursor-pointer ${
                        responseLength === opt.value
                          ? 'moshi-glass-accent text-[var(--moshi-text)] font-semibold'
                          : `${MOSHI_GLASS_SUBTLE} text-[var(--moshi-muted)] hover:text-[var(--moshi-text)]`
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            </section>
          </div>

          {/* Column 2: Visual Reactor, Audio, Contacts & Permissions */}
          <div className="space-y-6">
            {/* Appearance, Reactor & SFX */}
            <section className={`${MOSHI_GLASS_PANEL} p-5 space-y-4`}>
              <h2 className="text-xs font-mono tracking-[0.2em] uppercase text-[var(--moshi-accent)] border-b border-[var(--moshi-divider)] pb-2.5">
                03 · Theme, Reactor &amp; Audio
              </h2>

              <div>
                <span className="block text-[10px] font-mono uppercase tracking-[0.16em] text-[var(--moshi-muted)] mb-2">
                  Interface Theme (Glass + Ambient Motion)
                </span>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {THEME_OPTIONS.map((opt) => {
                    const active = accentTone === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        aria-pressed={active}
                        onClick={() => {
                          setAccentTone(opt.value);
                          applyThemeCssVars(opt.value);
                          onSelectTheme?.(opt.value);
                        }}
                        className={`min-h-[62px] px-3 py-2.5 rounded-2xl text-left flex items-center gap-3 cursor-pointer ${
                          active
                            ? 'moshi-glass-control-active text-white'
                            : 'moshi-glass-control text-[var(--moshi-text)]'
                        }`}
                      >
                        <span
                          className="w-8 h-8 rounded-xl shrink-0 border border-white/40"
                          style={{
                            background: `radial-gradient(circle at 30% 25%, ${opt.energyHex} 0%, ${opt.primaryHex} 55%, ${opt.secondaryHex} 100%)`,
                            boxShadow: active
                              ? `0 0 18px ${opt.primaryHex}88, inset 0 1px 0 rgba(255,255,255,0.55)`
                              : `inset 0 1px 0 rgba(255,255,255,0.40)`,
                          }}
                        />
                        <span className="min-w-0 flex-1">
                          <span className="flex items-center justify-between gap-1.5">
                            <span className="text-xs font-semibold truncate">
                              {opt.label}
                            </span>
                            <span
                              className={`w-2 h-2 rounded-full shrink-0 ${
                                active
                                  ? 'bg-white shadow-[0_0_8px_rgba(255,255,255,0.95)]'
                                  : 'bg-[var(--moshi-subtle)]/35'
                              }`}
                            />
                          </span>
                          <span
                            className={`block text-[10px] font-mono tracking-[0.04em] mt-0.5 truncate ${
                              active ? 'text-white/85' : 'text-[var(--moshi-muted)]'
                            }`}
                          >
                            {opt.tagline}
                          </span>
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <span className="block text-[10px] font-mono uppercase tracking-[0.16em] text-[var(--moshi-muted)] mb-2">
                  Reactor Animation Intensity
                </span>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {ORB_INTENSITY_OPTIONS.map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => setOrbIntensity(opt.value)}
                      className={`min-h-[38px] px-2 rounded-xl text-[11px] font-mono uppercase tracking-[0.08em] transition-all cursor-pointer ${
                        orbIntensity === opt.value
                          ? 'moshi-glass-accent text-[var(--moshi-text)] font-semibold'
                          : `${MOSHI_GLASS_SUBTLE} text-[var(--moshi-muted)] hover:text-[var(--moshi-text)]`
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-2 pt-1">
                {toggleRow('Zen Mode (minimal HUD)', zenMode, () => setZenMode((v) => !v))}
                {toggleRow('Sound Effects (cue tones)', soundEffects, () =>
                  setSoundEffects((v) => !v)
                )}
                {toggleRow('Reduced Motion', reducedMotion, () =>
                  setReducedMotion((v) => !v)
                )}
              </div>
            </section>

            {/* Prime Contacts */}
            <section className={`${MOSHI_GLASS_PANEL} p-5 space-y-3.5`}>
              <div className="flex items-center justify-between gap-2 border-b border-[var(--moshi-divider)] pb-2.5">
                <h2 className="text-xs font-mono tracking-[0.2em] uppercase text-[var(--moshi-accent)]">
                  04 · Prime Contacts
                </h2>
                <button
                  type="button"
                  onClick={() => setShowAddDialog(true)}
                  className="moshi-glass-accent inline-flex items-center gap-1.5 min-h-[34px] px-3.5 rounded-full text-[10px] font-mono tracking-[0.14em] uppercase text-[var(--moshi-text)] hover:brightness-105 transition-all cursor-pointer whitespace-nowrap"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add</span>
                </button>
              </div>

              {primeContacts.length === 0 ? (
                <p className="text-xs text-[var(--moshi-muted)]">
                  No prime contacts saved. Add entries for voice call, SMS, and
                  WhatsApp quick actions.
                </p>
              ) : (
                <div className={`${MOSHI_GLASS_SUBTLE} divide-y divide-[var(--moshi-divider)] overflow-hidden`}>
                  {primeContacts.map((contact, idx) => (
                    <div
                      key={contact.id}
                      className="flex items-center justify-between px-3.5 py-2.5"
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-[var(--moshi-text)] truncate">
                          {contact.name}
                          <span className="ml-2 text-[10px] font-mono text-[var(--moshi-accent)]">
                            #{idx + 1}
                          </span>
                        </p>
                        <p className="text-[11px] font-mono text-[var(--moshi-muted)] tabular-nums mt-0.5">
                          {contact.number}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleDeleteContact(contact.id)}
                        aria-label={`Delete ${contact.name}`}
                        className="w-9 h-9 rounded-lg flex items-center justify-center text-[var(--moshi-muted)] hover:text-[#DC2626] hover:bg-[var(--moshi-surface-tint)] transition-colors cursor-pointer shrink-0"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        </div>

        {/* Connectivity, Permissions & Privacy */}
        <section className={`${MOSHI_GLASS_PANEL} p-5 space-y-3`}>
          <h2 className="text-xs font-mono tracking-[0.2em] uppercase text-[var(--moshi-accent)] border-b border-[var(--moshi-divider)] pb-2.5">
            05 · Connectivity, Permissions &amp; Privacy
          </h2>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
            <div className={`${MOSHI_GLASS_SUBTLE} w-full min-h-[44px] px-3.5 flex items-center justify-between text-xs`}>
              <span className="text-[var(--moshi-text-soft)]">Server &amp; Uplink</span>
              <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-[var(--moshi-accent)]">
                {!isOnline
                  ? 'OFFLINE'
                  : hasApiKey
                    ? 'CONNECTED'
                    : hasApiKey === false
                      ? 'KEY MISSING'
                      : 'CHECKING'}
              </span>
            </div>

            <button
              type="button"
              onClick={onRequestMic}
              className={`${MOSHI_GLASS_SUBTLE} w-full min-h-[44px] px-3.5 hover:border-[rgba(var(--moshi-accent-rgb),0.45)] flex items-center justify-between text-xs transition-all cursor-pointer`}
            >
              <span className="text-[var(--moshi-text-soft)]">Microphone Access</span>
              <span
                className={`font-mono text-[10px] uppercase tracking-[0.14em] ${
                  micPermission === 'granted'
                    ? 'text-[var(--moshi-accent)]'
                    : 'text-[#EA580C]'
                }`}
              >
                {micPermission === 'granted'
                  ? 'GRANTED'
                  : micPermission === 'denied'
                    ? 'BLOCKED'
                    : 'REQUEST'}
              </span>
            </button>

            {toggleRow('Floating Mini-Reactor Overlay', overlayEnabled, () =>
              setOverlayEnabled((v) => !v)
            )}
            {toggleRow(
              'Wake Word (“Hey MOSHI”)',
              wakeWordEnabled,
              () => speechSupported && setWakeWordEnabled((v) => !v),
              {
                disabled: !speechSupported,
                offLabel: speechSupported ? 'OFF' : 'UNSUPPORTED',
              }
            )}
          </div>

          <button
            type="button"
            onClick={() => {
              const caller = primeContacts[0]?.name || 'Aarav';
              onSimulateIncomingCall(caller);
            }}
            className={`${MOSHI_GLASS_SUBTLE} w-full min-h-[44px] px-3.5 hover:border-[rgba(var(--moshi-accent-rgb),0.45)] flex items-center justify-between text-xs transition-all cursor-pointer`}
          >
            <span className="text-[var(--moshi-text-soft)] inline-flex items-center gap-2">
              <PhoneIncoming className="w-4 h-4 text-[var(--moshi-accent)]" />
              <span>Test Incoming Call Announcement</span>
            </span>
            <span className="text-[10px] font-mono uppercase tracking-[0.14em] text-[var(--moshi-accent)]">
              {primeContacts[0]?.name || 'AARAV'}
            </span>
          </button>

          <div className="pt-2 flex items-start gap-2.5 text-[11px] text-[var(--moshi-muted)] leading-relaxed">
            <ShieldCheck className="w-4 h-4 text-[var(--moshi-accent)] shrink-0 mt-0.5" />
            <span>
              Audio streams only when you activate the microphone or wake word.
              API credentials remain protected on the server or Android Keystore.
            </span>
          </div>
        </section>

        {/* Android Integration */}
        {androidHost && nativeState ? (
          <section className={`${MOSHI_GLASS_PANEL} p-5 space-y-4`}>
            <div className="flex items-center justify-between gap-3 border-b border-[var(--moshi-divider)] pb-2.5">
              <div className="flex items-center gap-2">
                <Smartphone className="w-4 h-4 text-[var(--moshi-accent)]" />
                <h2 className="text-xs font-mono tracking-[0.2em] uppercase text-[var(--moshi-accent)]">
                  06 · Android Native Bridge
                </h2>
              </div>
              <span className="text-[10px] font-mono tracking-[0.14em] uppercase text-[var(--moshi-text-soft)]">
                {nativeState.credential.isVerified
                  ? 'KEY VERIFIED'
                  : nativeState.credential.isConfigured
                    ? 'KEY SAVED'
                    : 'NO KEY'}
              </span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-[10px] font-mono uppercase tracking-[0.12em]">
              {[
                { label: 'Mic', on: nativeState.permissions.recordAudio },
                { label: 'Contacts', on: nativeState.permissions.readContacts },
                { label: 'Alerts', on: nativeState.permissions.postNotifications },
                { label: 'Overlay', on: nativeState.permissions.overlay },
                {
                  label: 'Control',
                  on: Boolean(
                    nativeState.permissions.accessibilityConnected ??
                      nativeState.permissions.accessibility
                  ),
                },
              ].map((item) => (
                <div
                  key={item.label}
                  className={`px-3 py-2 rounded-xl text-center ${
                    item.on
                      ? 'moshi-glass-accent text-[var(--moshi-text)] font-semibold'
                      : `${MOSHI_GLASS_SUBTLE} text-[var(--moshi-muted)]`
                  }`}
                >
                  {item.label}: {item.on ? 'ON' : 'OFF'}
                </div>
              ))}
            </div>
            {nativeState.permissions.accessibility &&
              nativeState.permissions.accessibilityConnected === false && (
                <p className="text-[11px] text-[#DC2626]">
                  Device Control is toggled ON, but Android paused it. Open Device Control and
                  toggle it OFF then back ON.
                </p>
              )}

            <div className="space-y-2 pt-2 border-t border-[var(--moshi-divider)]">
              <div className="flex items-center gap-2 text-xs text-[var(--moshi-text-soft)]">
                <KeyRound className="w-3.5 h-3.5 text-[var(--moshi-accent)]" />
                <span>Gemini API Key (Android Keystore encrypted)</span>
              </div>
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="password"
                  autoComplete="off"
                  value={nativeKeyInput}
                  onChange={(e) => setNativeKeyInput(e.target.value)}
                  placeholder="Paste Gemini API key"
                  className="moshi-glass-input flex-1 min-h-[42px] px-3.5 rounded-xl text-sm text-[var(--moshi-text)] placeholder:text-[var(--moshi-subtle)]"
                />
                <button
                  type="button"
                  onClick={() => {
                    const key = nativeKeyInput.trim();
                    if (!key) return;
                    const ack = configureNativeApiKey(key);
                    setNativeKeyInput('');
                    setNativeKeyNotice(
                      ack.ok ? 'Saved to Keystore — verifying...' : ack.message || 'Failed.'
                    );
                    setNativeState(getNativeBridgeState());
                  }}
                  className="moshi-primary-cta min-h-[42px] px-4 rounded-xl text-[11px] font-mono font-bold uppercase tracking-[0.14em] hover:brightness-110 cursor-pointer whitespace-nowrap"
                >
                  Save Key
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const ack = checkNativeConnection();
                    setNativeKeyNotice(
                      ack.ok ? 'Checking connection...' : ack.message || 'No saved key.'
                    );
                  }}
                  className={`${MOSHI_GLASS_SUBTLE} min-h-[42px] px-3.5 text-[11px] font-mono uppercase text-[var(--moshi-text-soft)] hover:border-[rgba(var(--moshi-accent-rgb),0.5)] cursor-pointer whitespace-nowrap`}
                >
                  Verify
                </button>
                <button
                  type="button"
                  onClick={() => {
                    clearNativeApiKey();
                    setNativeKeyNotice('Key cleared from Android Keystore.');
                    setNativeState(getNativeBridgeState());
                  }}
                  className={`${MOSHI_GLASS_SUBTLE} min-h-[42px] px-3.5 text-[11px] font-mono uppercase text-[#DC2626] hover:border-[#DC2626] cursor-pointer whitespace-nowrap`}
                >
                  Clear
                </button>
              </div>
              {nativeKeyNotice && (
                <p className="text-[11px] text-[var(--moshi-accent)]">{nativeKeyNotice}</p>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2 pt-2 border-t border-[var(--moshi-divider)]">
              <button
                type="button"
                onClick={() => openNativeAccessibilitySettings()}
                className="moshi-glass-accent min-h-[40px] px-3 rounded-xl text-[11px] font-mono uppercase tracking-[0.1em] text-[var(--moshi-text)] hover:brightness-105 cursor-pointer"
              >
                Device Control
              </button>
              <button
                type="button"
                onClick={() => openNativeOverlaySettings()}
                className={`${MOSHI_GLASS_SUBTLE} min-h-[40px] px-3 text-[11px] font-mono uppercase tracking-[0.1em] text-[var(--moshi-text-soft)] hover:border-[rgba(var(--moshi-accent-rgb),0.5)] cursor-pointer`}
              >
                Overlay
              </button>
              <button
                type="button"
                onClick={() => openNativeBatterySettings()}
                className={`${MOSHI_GLASS_SUBTLE} min-h-[40px] px-3 text-[11px] font-mono uppercase tracking-[0.1em] text-[var(--moshi-text-soft)] hover:border-[rgba(var(--moshi-accent-rgb),0.5)] cursor-pointer`}
              >
                Battery
              </button>
              <button
                type="button"
                onClick={() => openNativeAppSettings()}
                className={`${MOSHI_GLASS_SUBTLE} min-h-[40px] px-3 text-[11px] font-mono uppercase tracking-[0.1em] text-[var(--moshi-text-soft)] hover:border-[rgba(var(--moshi-accent-rgb),0.5)] cursor-pointer`}
              >
                Permissions
              </button>
            </div>
          </section>
        ) : (
          <section className={`${MOSHI_GLASS_PANEL} p-5 space-y-2`}>
            <div className="flex items-center gap-2">
              <Smartphone className="w-4 h-4 text-[var(--moshi-accent)]" />
              <h2 className="text-xs font-mono tracking-[0.2em] uppercase text-[var(--moshi-accent)]">
                06 · Android APK Integration
              </h2>
            </div>
            <p className="text-xs text-[var(--moshi-muted)] leading-relaxed">
              Activates inside the installed APK (
              <span className="font-mono text-[var(--moshi-text)] font-medium">com.moshi.app</span>) on
              your vivo T3x 5G (OriginOS 6 / Android 16) for Keystore secrets,
              Floating Overlay, unrestricted Battery, and Accessibility control.
            </p>
          </section>
        )}

        <button
          type="submit"
          className="moshi-primary-cta w-full sm:w-auto min-w-[240px] min-h-[48px] px-8 rounded-full text-xs font-mono font-bold uppercase tracking-[0.2em] hover:brightness-110 transition-all cursor-pointer active:scale-[0.99]"
        >
          Commit Configuration
        </button>
      </form>

      {/* Add Prime Contact Dialog */}
      {showAddDialog && (
        <div
          className="fixed inset-0 z-50 bg-black/55 backdrop-blur-md flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Add Prime Contact"
        >
          <form
            onSubmit={handleAddContact}
            className="moshi-glass w-full max-w-sm rounded-3xl p-5 space-y-3.5 border-[rgba(var(--moshi-accent-rgb),0.45)]"
          >
            <div className="flex items-center justify-between mb-1">
              <h2 className="text-xs font-mono tracking-[0.2em] uppercase text-[var(--moshi-text)]">
                Add Prime Contact
              </h2>
              <button
                type="button"
                onClick={() => setShowAddDialog(false)}
                aria-label="Close dialog"
                className="w-9 h-9 rounded-full flex items-center justify-center text-[var(--moshi-muted)] hover:text-[var(--moshi-text)] hover:bg-[var(--moshi-surface-tint)] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <input
              type="text"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="Name"
              required
              className="moshi-glass-input w-full min-h-[44px] px-3.5 rounded-xl text-sm text-[var(--moshi-text)] placeholder:text-[var(--moshi-subtle)]"
            />
            <input
              type="tel"
              value={newNumber}
              onChange={(e) => setNewNumber(e.target.value)}
              placeholder="Phone Number"
              required
              className="moshi-glass-input w-full min-h-[44px] px-3.5 rounded-xl text-sm text-[var(--moshi-text)] placeholder:text-[var(--moshi-subtle)]"
            />

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowAddDialog(false)}
                className="min-h-[40px] px-4 rounded-full text-[11px] font-mono uppercase text-[var(--moshi-muted)] hover:text-[var(--moshi-text)] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="moshi-primary-cta min-h-[40px] px-5 rounded-full text-[11px] font-mono font-bold uppercase tracking-[0.14em] hover:brightness-110 cursor-pointer"
              >
                Add
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
