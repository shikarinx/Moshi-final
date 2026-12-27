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
import { applyThemeCssVars, MOSHI_GLASS_PANEL } from '../theme/moshiTheme';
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
import sakuraArtUrl from '../assets/images/theme_sakura_art_1797944084849.jpg';
import goldenArtUrl from '../assets/images/theme_golden_art_1797944085472.jpg';
import ultronArtUrl from '../assets/images/theme_ultron_art_1797944085119.jpg';

const THEME_PREVIEW_IMG: Partial<Record<AccentTone, string>> = {
  sakura: sakuraArtUrl,
  diner: goldenArtUrl,
  ultron: ultronArtUrl,
};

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
    const unsubReady = subscribeNativeEvent('onNativeReady', refresh);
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
      unsubReady();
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
    description: string,
    active: boolean,
    onToggle: () => void,
    options?: { disabled?: boolean; note?: string }
  ) => (
    <button
      type="button"
      role="switch"
      aria-checked={active}
      disabled={options?.disabled}
      onClick={onToggle}
      className="w-full min-h-[54px] px-4 py-3 rounded-2xl flex items-center justify-between gap-4 text-left hover:bg-[var(--moshi-surface-tint)] transition-colors cursor-pointer disabled:opacity-45"
    >
      <div className="min-w-0">
        <p className="text-[14px] font-medium text-[var(--moshi-text)]">{label}</p>
        <p className="text-[12px] text-[var(--moshi-muted)] mt-0.5">
          {options?.note || description}
        </p>
      </div>
      <span
        aria-hidden="true"
        className={`relative w-11 h-6 rounded-full shrink-0 transition-colors duration-200 ${
          active ? 'bg-[var(--moshi-accent)]' : 'bg-[var(--moshi-divider)]'
        }`}
      >
        <span
          className={`absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white shadow-sm transition-transform duration-200 ${
            active ? 'translate-x-5' : 'translate-x-0'
          }`}
        />
      </span>
    </button>
  );

  return (
    <div className="w-full max-w-5xl mx-auto px-4 sm:px-6 pt-2 md:pt-4 pb-28 md:pb-10">
      <header className="moshi-glass rounded-3xl px-6 py-5 mb-6 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-[28px] tracking-wide text-[var(--moshi-text)] leading-tight">
            Settings
          </h1>
          <p className="text-[13px] text-[var(--moshi-muted)] mt-1">
            Also controlled by voice — try saying &ldquo;switch theme to Sakura&rdquo; or &ldquo;use a cute warm voice&rdquo;
          </p>
        </div>
        {savedNotice && (
          <span className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-[var(--moshi-accent)] shrink-0">
            <Check className="w-4 h-4" />
            <span>Saved</span>
          </span>
        )}
      </header>

      <form onSubmit={handleSave} className="space-y-6">
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
          {/* Column 1: Companion, Voice & Language */}
          <div className="space-y-6">
            <section className={`${MOSHI_GLASS_PANEL} rounded-3xl p-5 sm:p-6 space-y-5`}>
              <div className="border-b border-[var(--moshi-divider)] pb-3">
                <h2 className="text-[15px] font-semibold text-[var(--moshi-text)]">
                  Companion &amp; Voice
                </h2>
                <p className="text-[12px] text-[var(--moshi-muted)] mt-0.5">
                  Personalize how MOSHI addresses you and sounds
                </p>
              </div>

              <div>
                <label
                  htmlFor="moshi-user-name"
                  className="block text-[12px] font-medium text-[var(--moshi-muted)] mb-2"
                >
                  Your name
                </label>
                <input
                  id="moshi-user-name"
                  type="text"
                  value={userName}
                  onChange={(e) => setUserName(e.target.value)}
                  placeholder="How MOSHI addresses you"
                  className="moshi-glass-input w-full min-h-[46px] px-4 rounded-2xl text-[14px] text-[var(--moshi-text)] placeholder:text-[var(--moshi-subtle)]"
                />
              </div>

              <div>
                <span className="block text-[12px] font-medium text-[var(--moshi-muted)] mb-2">
                  Response engine
                </span>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  {MODEL_OPTIONS.map((opt) => {
                    const active = modelOption === opt.value;
                    const match = opt.label.match(/^(.*?)\s*\((.*?)\)$/);
                    const title = match ? match[1] : opt.label;
                    const subtitle = match ? match[2] : 'Live audio';
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        aria-pressed={active}
                        onClick={() => setModelOption(opt.value)}
                        className={`min-h-[58px] px-3.5 py-2.5 rounded-2xl text-left cursor-pointer flex flex-col justify-center transition-all ${
                          active
                            ? 'moshi-glass-control-active text-white'
                            : 'moshi-glass-control text-[var(--moshi-text)]'
                        }`}
                      >
                        <span className="text-[13px] font-semibold leading-tight truncate">
                          {title}
                        </span>
                        <span
                          className={`text-[11px] mt-0.5 truncate ${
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

              <div className="space-y-3 pt-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[12px] font-medium text-[var(--moshi-muted)]">
                    Voice profile
                  </span>
                  <span className="text-[12px] font-medium text-[var(--moshi-accent)]">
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
                        className={`min-h-[60px] px-3.5 py-2.5 rounded-2xl text-left flex flex-col justify-between cursor-pointer transition-all ${
                          active
                            ? 'moshi-glass-control-active text-white'
                            : 'moshi-glass-control text-[var(--moshi-text)]'
                        }`}
                      >
                        <span className="text-[13px] font-semibold truncate">
                          {opt.label}
                        </span>
                        <span
                          className={`text-[11px] ${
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

              <div>
                <span className="block text-[12px] font-medium text-[var(--moshi-muted)] mb-2">
                  Speaking style
                </span>
                <div className="grid grid-cols-2 gap-2">
                  {VOICE_STYLE_OPTIONS.map((opt) => {
                    const active = voiceStyle === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        aria-pressed={active}
                        onClick={() => setVoiceStyle(opt.value)}
                        className={`min-h-[44px] px-3 rounded-2xl text-[13px] font-medium flex items-center justify-center cursor-pointer whitespace-nowrap transition-all ${
                          active
                            ? 'moshi-glass-control-active text-white font-semibold'
                            : 'moshi-glass-control text-[var(--moshi-text-soft)] hover:text-[var(--moshi-text)]'
                        }`}
                      >
                        <span className="truncate">{opt.label}</span>
                      </button>
                    );
                  })}
                </div>
                {voiceStyle === 'vtuber' && (
                  <p className="text-[12px] text-[var(--moshi-muted)] mt-2.5 leading-relaxed">
                    Bright, playful English energy with quick pacing powered live by Moshi Leda.
                  </p>
                )}
                {voiceStyle === 'cute_warm' && (
                  <p className="text-[12px] text-[var(--moshi-muted)] mt-2.5 leading-relaxed">
                    Soft, warm, natural cadence across English, Hindi, and Hinglish.
                  </p>
                )}
                {voiceStyle === 'japanese_girl' && (
                  <p className="text-[12px] text-[var(--moshi-muted)] mt-2.5 leading-relaxed">
                    Gentle, smiling Japanese-accented English with soft pauses.
                  </p>
                )}
              </div>

              <div className="space-y-2 pt-1">
                <div className="flex items-center justify-between text-[12px]">
                  <label htmlFor="moshi-speech-rate" className="font-medium text-[var(--moshi-muted)]">
                    Speaking pace
                  </label>
                  <span className="tabular-nums font-semibold text-[var(--moshi-accent)]">
                    {speechRate.toFixed(2)}×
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

            <section className={`${MOSHI_GLASS_PANEL} rounded-3xl p-5 sm:p-6 space-y-5`}>
              <div className="border-b border-[var(--moshi-divider)] pb-3">
                <h2 className="text-[15px] font-semibold text-[var(--moshi-text)]">
                  Behavior &amp; Language
                </h2>
              </div>

              <div>
                <span className="block text-[12px] font-medium text-[var(--moshi-muted)] mb-2">
                  Personality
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
                      className={`min-h-[44px] px-2 rounded-2xl text-[13px] font-medium transition-all cursor-pointer whitespace-nowrap ${
                        personality === mode.id
                          ? 'moshi-glass-accent text-[var(--moshi-text)] font-semibold'
                          : 'moshi-glass-control text-[var(--moshi-muted)] hover:text-[var(--moshi-text)]'
                      }`}
                    >
                      {mode.label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <span className="block text-[12px] font-medium text-[var(--moshi-muted)] mb-2">
                  Preferred language
                </span>
                <div className="grid grid-cols-3 gap-2">
                  {LANGUAGE_OPTIONS.map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => setPreferredLanguage(opt.value)}
                      className={`min-h-[42px] px-2 rounded-2xl text-[13px] font-medium transition-all cursor-pointer ${
                        preferredLanguage === opt.value
                          ? 'moshi-glass-accent text-[var(--moshi-text)] font-semibold'
                          : 'moshi-glass-control text-[var(--moshi-muted)] hover:text-[var(--moshi-text)]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <span className="block text-[12px] font-medium text-[var(--moshi-muted)] mb-2">
                  Reply length
                </span>
                <div className="grid grid-cols-3 gap-2">
                  {RESPONSE_LENGTH_OPTIONS.map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => setResponseLength(opt.value)}
                      className={`min-h-[42px] px-2 rounded-2xl text-[13px] font-medium transition-all cursor-pointer ${
                        responseLength === opt.value
                          ? 'moshi-glass-accent text-[var(--moshi-text)] font-semibold'
                          : 'moshi-glass-control text-[var(--moshi-muted)] hover:text-[var(--moshi-text)]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            </section>
          </div>

          {/* Column 2: Theme & Atmosphere, Contacts */}
          <div className="space-y-6">
            <section className={`${MOSHI_GLASS_PANEL} rounded-3xl p-5 sm:p-6 space-y-5`}>
              <div className="border-b border-[var(--moshi-divider)] pb-3">
                <h2 className="text-[15px] font-semibold text-[var(--moshi-text)]">
                  Theme &amp; Atmosphere
                </h2>
                <p className="text-[12px] text-[var(--moshi-muted)] mt-0.5">
                  Tap any swatch to preview the glass palette and backdrop live
                </p>
              </div>

              {/* Photo-Backed Visual Theme Swatch Cards */}
              <div className="grid grid-cols-2 gap-3">
                {THEME_OPTIONS.map((opt) => {
                  const active = accentTone === opt.value;
                  const previewUrl = THEME_PREVIEW_IMG[opt.value];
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
                      className={`relative overflow-hidden rounded-2xl min-h-[112px] text-left cursor-pointer group transition-transform duration-200 hover:-translate-y-0.5 ${
                        active
                          ? 'ring-2 ring-[var(--moshi-accent)] ring-offset-2 ring-offset-transparent shadow-lg'
                          : 'border border-[var(--moshi-divider)]'
                      }`}
                    >
                      {previewUrl ? (
                        <img
                          src={previewUrl}
                          alt=""
                          className="absolute inset-0 w-full h-full object-cover object-center scale-105 group-hover:scale-110 transition-transform duration-500"
                        />
                      ) : (
                        <div
                          className="absolute inset-0"
                          style={{
                            background:
                              'radial-gradient(circle at 25% 20%, #f1fdf5 0%, #9adab9 50%, #3a8f6f 100%)',
                          }}
                        />
                      )}
                      <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-black/25 to-transparent" />
                      <div className="relative h-full p-3.5 flex flex-col justify-between">
                        <div className="flex justify-end">
                          {active && (
                            <span className="w-6 h-6 rounded-full bg-white text-black flex items-center justify-center shadow">
                              <Check className="w-3.5 h-3.5 stroke-[2.5]" />
                            </span>
                          )}
                        </div>
                        <div>
                          <p className="text-[13px] font-semibold text-white leading-tight">
                            {opt.label}
                          </p>
                          <p className="text-[11px] text-white/80 truncate mt-0.5">
                            {opt.tagline}
                          </p>
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>

              <div>
                <span className="block text-[12px] font-medium text-[var(--moshi-muted)] mb-2">
                  Orb animation intensity
                </span>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {ORB_INTENSITY_OPTIONS.map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => setOrbIntensity(opt.value)}
                      className={`min-h-[40px] px-2 rounded-2xl text-[12px] font-medium transition-all cursor-pointer ${
                        orbIntensity === opt.value
                          ? 'moshi-glass-accent text-[var(--moshi-text)] font-semibold'
                          : 'moshi-glass-control text-[var(--moshi-muted)] hover:text-[var(--moshi-text)]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="divide-y divide-[var(--moshi-divider)] pt-1">
                {toggleRow(
                  'Focus mode',
                  'Hide extra cards and keep only the glowing orb',
                  zenMode,
                  () => setZenMode((v) => !v)
                )}
                {toggleRow(
                  'Sound cues',
                  'Soft chimes when listening starts or stops',
                  soundEffects,
                  () => setSoundEffects((v) => !v)
                )}
                {toggleRow(
                  'Reduced motion',
                  'Tone down falling particles and sweeping glows',
                  reducedMotion,
                  () => setReducedMotion((v) => !v)
                )}
              </div>
            </section>

            {/* Prime Contacts */}
            <section className={`${MOSHI_GLASS_PANEL} rounded-3xl p-5 sm:p-6 space-y-4`}>
              <div className="flex items-center justify-between gap-2 border-b border-[var(--moshi-divider)] pb-3">
                <div>
                  <h2 className="text-[15px] font-semibold text-[var(--moshi-text)]">
                    Prime Contacts
                  </h2>
                  <p className="text-[12px] text-[var(--moshi-muted)] mt-0.5">
                    Used for quick voice calls and SMS drafts
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowAddDialog(true)}
                  className="moshi-primary-cta inline-flex items-center gap-1.5 min-h-[38px] px-4 rounded-full text-[12px] font-semibold hover:brightness-105 transition-all cursor-pointer whitespace-nowrap"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add</span>
                </button>
              </div>

              {primeContacts.length === 0 ? (
                <p className="text-[13px] text-[var(--moshi-muted)] py-2">
                  No contacts saved yet. Add a contact to enable voice calling and SMS shortcuts.
                </p>
              ) : (
                <div className="divide-y divide-[var(--moshi-divider)]">
                  {primeContacts.map((contact, idx) => (
                    <div
                      key={contact.id}
                      className="flex items-center justify-between py-3 first:pt-1 last:pb-1"
                    >
                      <div className="min-w-0">
                        <p className="text-[14px] font-medium text-[var(--moshi-text)] truncate">
                          {contact.name}
                          <span className="ml-2 text-[12px] text-[var(--moshi-muted)] tabular-nums">
                            #{idx + 1}
                          </span>
                        </p>
                        <p className="text-[12px] font-mono text-[var(--moshi-muted)] tabular-nums mt-0.5">
                          {contact.number}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleDeleteContact(contact.id)}
                        aria-label={`Delete ${contact.name}`}
                        className="w-10 h-10 rounded-full flex items-center justify-center text-[var(--moshi-muted)] hover:text-[#DC2626] hover:bg-[var(--moshi-surface-tint)] transition-colors cursor-pointer shrink-0"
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

        {/* Privacy & Permissions */}
        <section className={`${MOSHI_GLASS_PANEL} rounded-3xl p-5 sm:p-6 space-y-4`}>
          <div className="border-b border-[var(--moshi-divider)] pb-3">
            <h2 className="text-[15px] font-semibold text-[var(--moshi-text)]">
              Privacy &amp; Permissions
            </h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-x-6 divide-y md:divide-y-0 divide-[var(--moshi-divider)]">
            <div className="space-y-1">
              <div className="min-h-[54px] px-4 py-3 rounded-2xl flex items-center justify-between text-[14px]">
                <span className="text-[var(--moshi-text)] font-medium">Connection</span>
                <span className="text-[12px] font-semibold text-[var(--moshi-accent)]">
                  {!isOnline
                    ? 'Offline'
                    : hasApiKey
                      ? 'Connected'
                      : hasApiKey === false
                        ? 'Key missing'
                        : 'Checking'}
                </span>
              </div>

              <button
                type="button"
                onClick={onRequestMic}
                className="w-full min-h-[54px] px-4 py-3 rounded-2xl hover:bg-[var(--moshi-surface-tint)] flex items-center justify-between text-[14px] transition-colors cursor-pointer"
              >
                <span className="text-[var(--moshi-text)] font-medium">Microphone access</span>
                <span
                  className={`text-[12px] font-semibold ${
                    micPermission === 'granted'
                      ? 'text-[var(--moshi-accent)]'
                      : 'text-amber-500'
                  }`}
                >
                  {micPermission === 'granted'
                    ? 'Allowed'
                    : micPermission === 'denied'
                      ? 'Blocked'
                      : 'Allow'}
                </span>
              </button>
            </div>

            <div className="divide-y divide-[var(--moshi-divider)]">
              {toggleRow(
                'Floating mini orb',
                'Show the draggable quick-talk orb on screen',
                overlayEnabled,
                () => setOverlayEnabled((v) => !v)
              )}
              {toggleRow(
                'Wake word (“Hey MOSHI”)',
                'Hands-free voice trigger when supported',
                wakeWordEnabled,
                () => speechSupported && setWakeWordEnabled((v) => !v),
                {
                  disabled: !speechSupported,
                  note: speechSupported
                    ? 'Hands-free voice trigger'
                    : 'Not supported in this browser',
                }
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              const caller = primeContacts[0]?.name || 'Aarav';
              onSimulateIncomingCall(caller);
            }}
            className="w-full min-h-[48px] px-4 rounded-2xl moshi-glass-control flex items-center justify-between text-[13px] cursor-pointer"
          >
            <span className="text-[var(--moshi-text)] inline-flex items-center gap-2.5 font-medium">
              <PhoneIncoming className="w-4 h-4 text-[var(--moshi-accent)]" />
              <span>Test incoming call announcement</span>
            </span>
            <span className="text-[12px] text-[var(--moshi-accent)] font-medium">
              {primeContacts[0]?.name || 'Aarav'}
            </span>
          </button>

          <div className="pt-2 flex items-start gap-2.5 text-[12px] text-[var(--moshi-muted)] leading-relaxed">
            <ShieldCheck className="w-4 h-4 text-[var(--moshi-accent)] shrink-0 mt-0.5" />
            <span>
              Audio streams only while the microphone or wake word is active. API keys stay encrypted on the server or in Android Keystore.
            </span>
          </div>
        </section>

        {/* Android App Integration */}
        {androidHost && nativeState ? (
          <section className={`${MOSHI_GLASS_PANEL} rounded-3xl p-5 sm:p-6 space-y-5`}>
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--moshi-divider)] pb-3">
              <div className="flex items-center gap-2.5">
                <Smartphone className="w-4 h-4 text-[var(--moshi-accent)]" />
                <h2 className="text-[15px] font-semibold text-[var(--moshi-text)]">
                  Android App
                </h2>
              </div>
              <span className="text-[12px] font-medium text-[var(--moshi-accent)]">
                {nativeState.credential.isVerified
                  ? 'Key verified'
                  : nativeState.credential.isConfigured
                    ? 'Key saved'
                    : 'No key saved'}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-[13px]">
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
                <span key={item.label} className="inline-flex items-center gap-1.5">
                  <span className="text-[var(--moshi-muted)]">{item.label}:</span>
                  <span
                    className={
                      item.on
                        ? 'text-[var(--moshi-accent)] font-semibold'
                        : 'text-[var(--moshi-subtle)]'
                    }
                  >
                    {item.on ? 'On' : 'Off'}
                  </span>
                </span>
              ))}
            </div>

            {nativeState.permissions.accessibility &&
              nativeState.permissions.accessibilityConnected === false && (
                <p className="text-[12px] text-[#DC2626]">
                  Device Control is toggled on, but Android paused it. Open Device Control and toggle it off, then back on.
                </p>
              )}

            <div className="space-y-2.5 pt-3 border-t border-[var(--moshi-divider)]">
              <div className="flex items-center gap-2 text-[13px] font-medium text-[var(--moshi-text)]">
                <KeyRound className="w-4 h-4 text-[var(--moshi-accent)]" />
                <span>Gemini API key (Android Keystore)</span>
              </div>
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="password"
                  autoComplete="off"
                  value={nativeKeyInput}
                  onChange={(e) => setNativeKeyInput(e.target.value)}
                  placeholder="Paste Gemini API key"
                  className="moshi-glass-input flex-1 min-h-[44px] px-4 rounded-full text-[13px] text-[var(--moshi-text)] placeholder:text-[var(--moshi-subtle)]"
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
                  className="moshi-primary-cta min-h-[44px] px-5 rounded-full text-[12px] font-semibold hover:brightness-105 cursor-pointer whitespace-nowrap"
                >
                  Save key
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const ack = checkNativeConnection();
                    setNativeKeyNotice(
                      ack.ok ? 'Checking connection...' : ack.message || 'No saved key.'
                    );
                  }}
                  className="moshi-glass-control min-h-[44px] px-4 rounded-full text-[12px] font-medium text-[var(--moshi-text-soft)] cursor-pointer whitespace-nowrap"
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
                  className="moshi-glass-control min-h-[44px] px-4 rounded-full text-[12px] font-medium text-[#DC2626] cursor-pointer whitespace-nowrap"
                >
                  Clear
                </button>
              </div>
              {nativeKeyNotice && (
                <p className="text-[12px] text-[var(--moshi-accent)]">{nativeKeyNotice}</p>
              )}
            </div>

            <div className="grid grid-cols-2 lg:grid-cols-4 gap-2 pt-3 border-t border-[var(--moshi-divider)]">
              <button
                type="button"
                onClick={() => openNativeAccessibilitySettings()}
                className="moshi-glass-accent min-h-[42px] px-3 rounded-full text-[12px] font-semibold text-[var(--moshi-text)] cursor-pointer"
              >
                Device Control
              </button>
              <button
                type="button"
                onClick={() => openNativeOverlaySettings()}
                className="moshi-glass-control min-h-[42px] px-3 rounded-full text-[12px] font-medium text-[var(--moshi-text-soft)] cursor-pointer"
              >
                Overlay
              </button>
              <button
                type="button"
                onClick={() => openNativeBatterySettings()}
                className="moshi-glass-control min-h-[42px] px-3 rounded-full text-[12px] font-medium text-[var(--moshi-text-soft)] cursor-pointer"
              >
                Battery
              </button>
              <button
                type="button"
                onClick={() => openNativeAppSettings()}
                className="moshi-glass-control min-h-[42px] px-3 rounded-full text-[12px] font-medium text-[var(--moshi-text-soft)] cursor-pointer"
              >
                Permissions
              </button>
            </div>
          </section>
        ) : (
          <section className={`${MOSHI_GLASS_PANEL} rounded-3xl p-5 sm:p-6 space-y-2`}>
            <div className="flex items-center gap-2.5">
              <Smartphone className="w-4 h-4 text-[var(--moshi-accent)]" />
              <h2 className="text-[15px] font-semibold text-[var(--moshi-text)]">
                Android App
              </h2>
            </div>
            <p className="text-[13px] text-[var(--moshi-muted)] leading-relaxed">
              Full phone control, Keystore key protection, floating overlay, and unrestricted battery settings unlock automatically inside the installed Android APK (<span className="font-mono text-[var(--moshi-text)]">com.moshi.app</span>).
            </p>
          </section>
        )}

        <div className="flex justify-end">
          <button
            type="submit"
            className="moshi-primary-cta w-full sm:w-auto min-w-[200px] min-h-[48px] px-8 rounded-full text-[14px] font-semibold hover:brightness-105 transition-all cursor-pointer active:scale-[0.99]"
          >
            Save changes
          </button>
        </div>
      </form>

      {/* Add Prime Contact Dialog */}
      {showAddDialog && (
        <div
          className="fixed inset-0 z-50 bg-black/55 backdrop-blur-md flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Add prime contact"
        >
          <form
            onSubmit={handleAddContact}
            className="moshi-glass w-full max-w-sm rounded-3xl p-6 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-[15px] font-semibold text-[var(--moshi-text)]">
                Add prime contact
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
              className="moshi-glass-input w-full min-h-[46px] px-4 rounded-2xl text-[14px] text-[var(--moshi-text)] placeholder:text-[var(--moshi-subtle)]"
            />
            <input
              type="tel"
              value={newNumber}
              onChange={(e) => setNewNumber(e.target.value)}
              placeholder="Phone number"
              required
              className="moshi-glass-input w-full min-h-[46px] px-4 rounded-2xl text-[14px] text-[var(--moshi-text)] placeholder:text-[var(--moshi-subtle)]"
            />

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setShowAddDialog(false)}
                className="min-h-[42px] px-5 rounded-full text-[13px] font-medium text-[var(--moshi-muted)] hover:text-[var(--moshi-text)] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="moshi-primary-cta min-h-[42px] px-6 rounded-full text-[13px] font-semibold hover:brightness-105 cursor-pointer"
              >
                Add contact
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
