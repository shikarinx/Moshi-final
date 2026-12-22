import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  Compass,
  Cpu,
  Database,
  Keyboard,
  Mic,
  MicOff,
  Moon,
  Plus,
  Send,
  Square,
  Sun,
  Volume2,
  X,
} from 'lucide-react';
import type { AutonomousAgentState } from '../bridge/moshiNativeBridge';
import sakuraArtUrl from '../assets/images/theme_sakura_art_1797944084849.jpg';
import goldenArtUrl from '../assets/images/theme_golden_art_1797944085472.jpg';
import ultronArtUrl from '../assets/images/theme_ultron_art_1797944085119.jpg';
import {
  ACCENT_TONE_STYLES,
  hexToRgbTuple,
  REACTOR_STATE_META,
} from '../theme/moshiTheme';
import type {
  AccentTone,
  CharacterState,
  CharacterViewMode,
  ChatMessage,
  OrbIntensity,
  OutfitId,
  ReactorVisualState,
  VoiceName,
} from '../types/moshi';
import { MoshiOrbCore } from './MoshiOrbCore';
import { WaveformCanvas } from './WaveformCanvas';

interface MoshiHomeProps {
  characterState: CharacterState;
  amplitude: number;
  statusText: string;
  isActive: boolean;
  isMuted: boolean;
  isOnline: boolean;
  hasApiKey: boolean | null;
  micPermission: 'granted' | 'denied' | 'prompt' | 'unknown';
  isSleeping: boolean;
  reducedMotion: boolean;
  outfit: OutfitId;
  characterView: CharacterViewMode;
  accentTone: AccentTone;
  orbIntensity: OrbIntensity;
  voiceName: VoiceName;
  zenMode: boolean;
  volume: number;
  memoriesCount: number;
  messages: ChatMessage[];
  agentState?: AutonomousAgentState | null;
  settingsNotice?: string | null;
  onDismissSettingsNotice?: () => void;
  onToggleZenMode: () => void;
  onSelectAccentTone?: (tone: AccentTone) => void;
  onSelectOutfit: (outfit: OutfitId) => void;
  onSwitchCharacterView: (mode: CharacterViewMode) => void;
  onSetVolume: (volume: number) => void;
  onSendCommand: (text: string) => void;
  onToggleMic: () => void;
  onToggleMute: () => void;
  onInterrupt: () => void;
  onToggleSleep: () => void;
  onOpenChat: () => void;
  onOpenAutomation: () => void;
  onMicPointerDown: () => void;
  onMicPointerUp: () => void;
  onMicPointerCancel: () => void;
}

const WORLD_THEMES: {
  id: AccentTone;
  label: string;
  short: string;
  blobGradient: string;
  previewImage?: string;
  previewBg: string;
  tagline: string;
}[] = [
  {
    id: 'sakura',
    label: 'Sakura Petals',
    short: 'Sakura',
    blobGradient:
      'radial-gradient(circle at 30% 28%, #ffe4ee 0%, #f48cb4 48%, #d43778 100%)',
    previewImage: sakuraArtUrl,
    previewBg: 'linear-gradient(135deg, #f9d5e2 0%, #d43778 100%)',
    tagline: 'Blossom porcelain glass',
  },
  {
    id: 'botanical',
    label: 'Emerald Leaf',
    short: 'Emerald',
    blobGradient:
      'radial-gradient(circle at 28% 24%, #e9fff4 0%, #48c796 48%, #047857 100%)',
    previewBg:
      'radial-gradient(circle at 22% 18%, #eafff2 0%, #34d399 48%, #065f46 100%)',
    tagline: 'Sunlit jade conservatory',
  },
  {
    id: 'diner',
    label: 'Golden Feast',
    short: 'Golden',
    blobGradient:
      'radial-gradient(circle at 30% 28%, #fff7d6 0%, #fbbf24 50%, #c2410c 100%)',
    previewImage: goldenArtUrl,
    previewBg: 'linear-gradient(135deg, #fef0c7 0%, #d9480f 100%)',
    tagline: 'Fluted amber crystal',
  },
  {
    id: 'ultron',
    label: 'Ultron Prime',
    short: 'Ultron',
    blobGradient:
      'radial-gradient(circle at 34% 28%, rgba(255,94,58,0.88) 0%, rgba(200,18,28,0.78) 46%, rgba(16,18,26,0.92) 100%)',
    previewImage: ultronArtUrl,
    previewBg: 'linear-gradient(135deg, #272d3d 0%, #991118 100%)',
    tagline: 'Obsidian crimson core',
  },
];

const STOREHOUSE_ROWS = [
  {
    title: 'Cute & Warm Voice',
    meta: 'Switch tone',
    cmd: 'switch voice style to cute warm',
  },
  {
    title: 'Lo-Fi Radio Stream',
    meta: 'Open YouTube',
    cmd: 'open YouTube and search lo-fi music',
  },
  {
    title: 'What Can You Do?',
    meta: 'Quick guide',
    cmd: 'what can you help me with?',
  },
];

function buildCalendarStrip() {
  const now = new Date();
  const days: { num: string; isToday: boolean; label: string }[] = [];
  for (let offset = -2; offset <= 2; offset += 1) {
    const d = new Date(now);
    d.setDate(now.getDate() + offset);
    days.push({
      num: String(d.getDate()).padStart(2, '0'),
      isToday: offset === 0,
      label: d.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' }),
    });
  }
  return {
    days,
    weekday: now.toLocaleString([], { weekday: 'long' }).toUpperCase(),
    monthScript: now.toLocaleString([], { month: 'short' }),
    time: now.toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }),
  };
}

export const MoshiHome: React.FC<MoshiHomeProps> = ({
  characterState,
  amplitude,
  statusText,
  isActive,
  isMuted,
  isOnline,
  hasApiKey,
  isSleeping,
  reducedMotion,
  accentTone,
  orbIntensity,
  voiceName,
  zenMode,
  memoriesCount,
  messages,
  agentState,
  settingsNotice,
  onDismissSettingsNotice,
  onToggleZenMode,
  onSelectAccentTone,
  onSendCommand,
  onToggleMic,
  onToggleMute,
  onInterrupt,
  onToggleSleep,
  onOpenChat,
  onOpenAutomation,
  onMicPointerDown,
  onMicPointerUp,
  onMicPointerCancel,
}) => {
  const [showTextBar, setShowTextBar] = useState(false);
  const [quickText, setQuickText] = useState('');
  const [cal, setCal] = useState(() => buildCalendarStrip());
  const stageRef = useRef<HTMLDivElement | null>(null);
  const [tilt, setTilt] = useState({ rx: 0, ry: 0 });

  useEffect(() => {
    const id = window.setInterval(() => setCal(buildCalendarStrip()), 20_000);
    return () => window.clearInterval(id);
  }, []);

  const currentThemeIndex = useMemo(() => {
    const idx = WORLD_THEMES.findIndex((t) => t.id === accentTone);
    return idx >= 0 ? idx : 3;
  }, [accentTone]);

  const activeWorld = WORLD_THEMES[currentThemeIndex];
  const nextWorlds = useMemo(() => {
    const a = WORLD_THEMES[(currentThemeIndex + 1) % WORLD_THEMES.length];
    const b = WORLD_THEMES[(currentThemeIndex + 2) % WORLD_THEMES.length];
    return [a, b];
  }, [currentThemeIndex]);

  const selectThemeByIndex = (idx: number) => {
    const normalized = (idx + WORLD_THEMES.length) % WORLD_THEMES.length;
    const target = WORLD_THEMES[normalized];
    if (onSelectAccentTone) {
      onSelectAccentTone(target.id);
    } else {
      onSendCommand(`switch theme to ${target.label}`);
    }
  };

  const hasError = statusText.toLowerCase().startsWith('error:');
  const reactorState: ReactorVisualState = agentState?.running
    ? 'EXECUTING'
    : hasError
      ? 'ERROR'
      : characterState;

  const meta = REACTOR_STATE_META[reactorState];
  const themeStyle = ACCENT_TONE_STYLES[accentTone] ?? ACCENT_TONE_STYLES.ultron;
  const waveRgb = hexToRgbTuple(
    reactorState === 'LISTENING' || reactorState === 'SPEAKING'
      ? themeStyle.energyHex
      : themeStyle.primaryHex
  );
  const latestMsg = messages.length > 0 ? messages[messages.length - 1] : undefined;
  const isLiveWave = !reducedMotion && (isActive || reactorState === 'SPEAKING');
  const progressPct = isActive
    ? Math.max(18, Math.min(100, Math.round(amplitude * 100)))
    : reactorState === 'THINKING'
      ? 62
      : 28;

  const stateWord = agentState?.running
    ? 'ACTIVE'
    : !isOnline
      ? 'OFFLINE'
      : hasApiKey === false
        ? 'NO KEY'
        : meta.label;

  const handleStageMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (reducedMotion || e.pointerType !== 'mouse' || !stageRef.current) return;
    const rect = stageRef.current.getBoundingClientRect();
    const nx = (e.clientX - rect.left) / rect.width - 0.5;
    const ny = (e.clientY - rect.top) / rect.height - 0.5;
    setTilt({ rx: -(ny * 3.2), ry: nx * 3.6 });
  };

  const handleStageLeave = () => {
    setTilt({ rx: 0, ry: 0 });
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = quickText.trim();
    if (!clean) return;
    setQuickText('');
    setShowTextBar(false);
    onSendCommand(clean);
  };

  if (zenMode) {
    return (
      <div className="relative w-full min-h-[calc(100dvh-3.5rem)] flex flex-col items-center justify-center px-4 pb-24 md:pb-8">
        <button
          type="button"
          onClick={onToggleZenMode}
          className="fixed top-14 right-4 md:top-5 md:right-6 z-30 min-h-[40px] px-4 rounded-full moshi-glass-chrome text-[11px] tracking-[0.12em] text-[var(--moshi-text)] cursor-pointer"
        >
          Exit Focus
        </button>
        <MoshiOrbCore
          state={reactorState}
          amplitude={amplitude}
          accentTone={accentTone}
          orbIntensity={orbIntensity}
          reducedMotion={reducedMotion}
          size={380}
          onClick={() => {
            if (isSleeping) onToggleSleep();
            else onToggleMic();
          }}
        />
      </div>
    );
  }

  return (
    <div
      className="relative w-full max-w-[1280px] mx-auto px-3 sm:px-6 lg:px-8 pt-2 md:pt-4 pb-24 md:pb-8"
      style={{ perspective: '1400px' }}
    >
      {/* Settings Confirmation Notice */}
      {settingsNotice && (
        <div
          role="status"
          aria-live="polite"
          className="mb-3 max-w-lg mx-auto moshi-glass-chrome rounded-full px-5 py-2.5 flex items-center justify-between gap-3"
        >
          <p className="text-[11px] tracking-[0.06em] text-[var(--moshi-text)] truncate">
            {settingsNotice}
          </p>
          {onDismissSettingsNotice && (
            <button
              type="button"
              onClick={onDismissSettingsNotice}
              aria-label="Dismiss notification"
              className="text-[var(--moshi-muted)] hover:text-[var(--moshi-text)] cursor-pointer shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      )}

      {/* Main 3D Spatial Poster Canvas — One Unified Frame, ZERO nested card soup */}
      <div
        ref={stageRef}
        onPointerMove={handleStageMove}
        onPointerLeave={handleStageLeave}
        className="moshi-bento-shell moshi-stage-texture moshi-spatial-stage rounded-[32px] sm:rounded-[38px] overflow-hidden relative"
        style={
          reducedMotion
            ? undefined
            : {
                transform: `rotateX(${tilt.rx.toFixed(2)}deg) rotateY(${tilt.ry.toFixed(2)}deg)`,
              }
        }
      >
        {/* Kinetic Morphing Organic Aura Blob (Bleeds straight off the left edge!) */}
        <div
          aria-hidden="true"
          data-shape={currentThemeIndex}
          className="moshi-morph-blob pointer-events-none absolute -top-24 -left-24 sm:-left-20 w-[440px] h-[440px] sm:w-[580px] sm:h-[580px] lg:w-[660px] lg:h-[660px] opacity-80"
          style={{
            background: activeWorld.blobGradient,
            filter: themeStyle.scheme === 'dark' ? 'blur(18px)' : 'blur(4px)',
          }}
        />
        {/* Subtle depth orb accent on top-right corner */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-28 -right-20 w-[300px] h-[300px] rounded-full blur-3xl opacity-30"
          style={{ background: themeStyle.energyHex }}
        />

        {/* Foreground Content Layer */}
        <div className="relative z-10 p-5 sm:p-8 lg:p-10 flex flex-col gap-6 lg:gap-8">
          {/* Split Hero Stage: Left Poster + 3D Reactor | Right Open Storehouse & Launch Tiles */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-center">
            {/* LEFT (7 cols): Layered Poster Typography + Free-Floating 3D Orb + Carousel */}
            <section className="lg:col-span-7 flex flex-col justify-between gap-5 sm:gap-6 min-w-0">
              {/* Top Quiet Brand + Time Row */}
              <div className="flex items-center justify-between gap-4">
                <div className="flex items-center gap-3 min-w-0">
                  <span className="text-lg sm:text-xl italic tracking-[0.18em] text-[var(--moshi-text)] whitespace-nowrap">
                    MOSHI
                  </span>
                  <span className="text-[var(--moshi-subtle)]" aria-hidden="true">
                    ·
                  </span>
                  <span className="text-[11px] tracking-[0.14em] text-[var(--moshi-text-soft)] truncate">
                    {voiceName}
                  </span>
                </div>

                <button
                  type="button"
                  onClick={onToggleZenMode}
                  className="min-h-[38px] px-4 rounded-full moshi-glass-subtle text-[11px] tracking-[0.12em] text-[var(--moshi-text)] hover:border-[var(--moshi-accent)] cursor-pointer transition-colors whitespace-nowrap shrink-0"
                >
                  Focus
                </button>
              </div>

              {/* Layered Poster Date / State Moment (Raven "SUNDAY / Jan" Editorial Tribute) */}
              <div className="relative pt-1 sm:pt-2 select-none">
                <p
                  aria-hidden="true"
                  className="moshi-poster-outline text-[44px] sm:text-[62px] lg:text-[74px] leading-[0.88] text-[var(--moshi-text)] opacity-35 truncate"
                >
                  {cal.weekday}
                </p>
                <div className="absolute inset-0 flex items-center pointer-events-none">
                  <div className="relative inline-flex items-baseline">
                    <span
                      className="text-xs sm:text-sm tracking-[0.34em] font-bold uppercase pl-1"
                      style={{
                        color:
                          themeStyle.scheme === 'dark' ? themeStyle.primaryHex : '#1d0b14',
                      }}
                    >
                      {stateWord}
                    </span>
                    <span
                      className="font-signature text-[52px] sm:text-[68px] lg:text-[78px] leading-none -ml-10 sm:-ml-12 translate-y-2 sm:translate-y-3"
                      style={{
                        color:
                          themeStyle.scheme === 'dark'
                            ? '#f8fafc'
                            : 'var(--moshi-text)',
                        textShadow:
                          themeStyle.scheme === 'dark'
                            ? `0 6px 26px ${themeStyle.primaryHex}66`
                            : '0 6px 18px rgba(255,255,255,0.65)',
                      }}
                    >
                      {cal.monthScript}
                    </span>
                  </div>
                </div>
              </div>

              {/* 5-Day Circular Calendar Strip (Exact Launcher Rhythm) */}
              <div className="flex items-center justify-between gap-2 max-w-[360px] pt-2">
                <div className="flex items-center gap-2.5 sm:gap-3.5">
                  {cal.days.map((d) => (
                    <span
                      key={d.label}
                      title={d.label}
                      className={`tabular-nums flex items-center justify-center transition-all ${
                        d.isToday
                          ? 'w-10 h-10 rounded-full moshi-primary-cta text-[13px] font-bold'
                          : 'w-8 h-8 text-[12px] tracking-[0.06em] text-[var(--moshi-text-soft)] opacity-75'
                      }`}
                    >
                      {d.num}
                    </span>
                  ))}
                </div>
                <span className="text-[12px] tabular-nums tracking-[0.16em] text-[var(--moshi-text-soft)]">
                  {cal.time}
                </span>
              </div>

              {/* Free-Floating 3D Liquid-Glass Reactor (Zero Box Cage!) */}
              <div className="relative flex flex-col items-center justify-center py-2">
                <div className="w-full max-w-[310px] sm:max-w-[350px] flex items-center justify-center">
                  <MoshiOrbCore
                    state={reactorState}
                    amplitude={amplitude}
                    accentTone={accentTone}
                    orbIntensity={orbIntensity}
                    reducedMotion={reducedMotion}
                    size={330}
                    onClick={() => {
                      if (isSleeping) onToggleSleep();
                      else onToggleMic();
                    }}
                  />
                </div>

                {/* Live Audio Waveform Floating Underneath */}
                <div className="h-[22px] mt-1 flex items-center justify-center">
                  {isLiveWave && (
                    <WaveformCanvas
                      amplitude={Math.max(0.16, amplitude)}
                      active={true}
                      width={210}
                      height={22}
                      accentRgb={waveRgb}
                    />
                  )}
                </div>
              </div>

              {/* Bottom-Left Theme Prev/Next Arrows + Slim Pagination Dots (Spirited Away Style!) */}
              <div className="flex items-center justify-between gap-4 pt-1">
                <div className="flex items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => selectThemeByIndex(currentThemeIndex - 1)}
                    aria-label="Previous theme"
                    className="w-11 h-11 rounded-full moshi-glass-chrome text-[var(--moshi-text)] hover:border-[var(--moshi-accent)] flex items-center justify-center cursor-pointer transition-transform active:scale-95"
                  >
                    <ArrowLeft className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => selectThemeByIndex(currentThemeIndex + 1)}
                    aria-label="Next theme"
                    className="w-11 h-11 rounded-full moshi-primary-cta flex items-center justify-center cursor-pointer transition-transform active:scale-95"
                  >
                    <ArrowRight className="w-4 h-4" />
                  </button>
                  <div className="hidden sm:block pl-2">
                    <p className="text-[12px] tracking-[0.08em] text-[var(--moshi-text)] leading-tight">
                      {activeWorld.label}
                    </p>
                    <p className="text-[10px] tracking-[0.08em] text-[var(--moshi-text-soft)] opacity-80">
                      {activeWorld.tagline}
                    </p>
                  </div>
                </div>

                {/* Slim Pagination Dots */}
                <div className="flex items-center gap-1.5" role="tablist" aria-label="Theme switcher">
                  {WORLD_THEMES.map((theme, idx) => {
                    const selected = idx === currentThemeIndex;
                    return (
                      <button
                        key={theme.id}
                        type="button"
                        role="tab"
                        aria-selected={selected}
                        aria-label={`Switch to ${theme.label}`}
                        onClick={() => selectThemeByIndex(idx)}
                        className={`h-2 rounded-full transition-all duration-300 cursor-pointer ${
                          selected
                            ? 'w-7 bg-[var(--moshi-accent)]'
                            : 'w-2 bg-[var(--moshi-text)] opacity-30 hover:opacity-65'
                        }`}
                      />
                    );
                  })}
                </div>
              </div>
            </section>

            {/* RIGHT (5 cols): Open Hairline Storehouse List + Theme Cards + Recessed 2×2 Tiles */}
            <aside className="lg:col-span-5 flex flex-col gap-6 min-w-0">
              {/* Open Borderless Storehouse List (Zero boxes — Video 1 exact feel!) */}
              <div>
                <div className="flex items-baseline justify-between gap-3 pb-3 border-b border-[var(--moshi-divider)]">
                  <h2 className="text-xl sm:text-2xl italic tracking-[0.06em] text-[var(--moshi-text)]">
                    Quick Console
                  </h2>
                  <span className="text-[11px] tabular-nums tracking-[0.14em] text-[var(--moshi-muted)]">
                    {String(memoriesCount).padStart(2, '0')} notes
                  </span>
                </div>

                <div className="flex flex-col">
                  {STOREHOUSE_ROWS.map((row) => (
                    <button
                      key={row.cmd}
                      type="button"
                      onClick={() => onSendCommand(row.cmd)}
                      className="moshi-hairline-row w-full py-3.5 pr-1 flex items-center justify-between gap-3 text-left cursor-pointer group"
                    >
                      <div className="min-w-0">
                        <p className="text-[13px] sm:text-[14px] tracking-[0.05em] text-[var(--moshi-text)] truncate">
                          {row.title}
                        </p>
                        <p className="text-[10px] tracking-[0.12em] text-[var(--moshi-muted)] mt-0.5">
                          {row.meta}
                        </p>
                      </div>
                      <span className="w-8 h-8 rounded-full flex items-center justify-center text-[var(--moshi-muted)] group-hover:text-[var(--moshi-accent)] group-hover:bg-[var(--moshi-surface-tint)] transition-colors shrink-0">
                        <Plus className="w-4 h-4" />
                      </span>
                    </button>
                  ))}
                </div>
              </div>

              {/* 2 Tactile World Preview Switcher Cards (Spirited Away right-edge thumbnails!) */}
              <div className="grid grid-cols-2 gap-3">
                {nextWorlds.map((world) => (
                  <button
                    key={world.id}
                    type="button"
                    onClick={() => {
                      const idx = WORLD_THEMES.findIndex((t) => t.id === world.id);
                      selectThemeByIndex(idx);
                    }}
                    className="group relative h-[86px] rounded-2xl overflow-hidden text-left cursor-pointer border border-white/25 shadow-lg transition-transform duration-200 hover:-translate-y-0.5"
                    style={{ background: world.previewBg }}
                  >
                    {world.previewImage && (
                      <img
                        src={world.previewImage}
                        alt={world.label}
                        referrerPolicy="no-referrer"
                        className="absolute inset-0 w-full h-full object-cover transition-transform duration-500 group-hover:scale-110"
                      />
                    )}
                    <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/25 to-transparent" />
                    <div className="relative z-10 h-full p-3 flex flex-col justify-end">
                      <span className="text-[11px] tracking-[0.08em] text-white leading-tight truncate">
                        {world.short}
                      </span>
                      <span className="text-[9px] tracking-[0.12em] text-white/75 truncate">
                        Switch theme
                      </span>
                    </div>
                  </button>
                ))}
              </div>

              {/* 2×2 Recessed Bevel Launch Tiles (Exact Raven Obsidian Launcher Aesthetic!) */}
              <div className="grid grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={onOpenChat}
                  className="moshi-recessed-tile rounded-2xl p-3.5 min-h-[76px] flex flex-col justify-between text-left cursor-pointer"
                >
                  <div className="flex items-center justify-between w-full">
                    <span className="text-[12px] tracking-[0.06em] text-[var(--moshi-text)]">
                      Voice Chat
                    </span>
                    <Volume2 className="w-4 h-4 text-[var(--moshi-accent)] shrink-0" />
                  </div>
                  <span className="text-[10px] tracking-[0.06em] text-[var(--moshi-muted)] truncate">
                    Live transcript
                  </span>
                </button>

                <button
                  type="button"
                  onClick={onOpenAutomation}
                  className="moshi-recessed-tile rounded-2xl p-3.5 min-h-[76px] flex flex-col justify-between text-left cursor-pointer"
                >
                  <div className="flex items-center justify-between w-full">
                    <span className="text-[12px] tracking-[0.06em] text-[var(--moshi-text)]">
                      Phone Agent
                    </span>
                    <Cpu className="w-4 h-4 text-[var(--moshi-accent)] shrink-0" />
                  </div>
                  <span className="text-[10px] tracking-[0.06em] text-[var(--moshi-muted)] truncate">
                    {agentState?.running ? 'Running now' : 'Ready to act'}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => onSendCommand('what is saved in my memory?')}
                  className="moshi-recessed-tile rounded-2xl p-3.5 min-h-[76px] flex flex-col justify-between text-left cursor-pointer"
                >
                  <div className="flex items-center justify-between w-full">
                    <span className="text-[12px] tracking-[0.06em] text-[var(--moshi-text)]">
                      Memory
                    </span>
                    <Database className="w-4 h-4 text-[var(--moshi-accent)] shrink-0" />
                  </div>
                  <span className="text-[10px] tabular-nums tracking-[0.06em] text-[var(--moshi-muted)] truncate">
                    {memoriesCount} saved items
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => onSendCommand('open Spotify or play relaxing music')}
                  className="moshi-recessed-tile rounded-2xl p-3.5 min-h-[76px] flex flex-col justify-between text-left cursor-pointer"
                >
                  <div className="flex items-center justify-between w-full">
                    <span className="text-[12px] tracking-[0.06em] text-[var(--moshi-text)]">
                      Explore
                    </span>
                    <Compass className="w-4 h-4 text-[var(--moshi-accent)] shrink-0" />
                  </div>
                  <span className="text-[10px] tracking-[0.06em] text-[var(--moshi-muted)] truncate">
                    Play ambient
                  </span>
                </button>
              </div>
            </aside>
          </div>

          {/* Sculptural Media-Capsule Voice Bar (Raven Player Capsule + Floating Pill CTA!) */}
          <div className="moshi-voice-capsule rounded-full p-2 sm:p-2.5 flex items-center gap-3 sm:gap-4">
            {/* Oversized Embossed Mic / Stop Primary Button */}
            <button
              type="button"
              onPointerDown={onMicPointerDown}
              onPointerUp={onMicPointerUp}
              onPointerCancel={onMicPointerCancel}
              onContextMenu={(e) => {
                e.preventDefault();
                onInterrupt();
              }}
              aria-label={isActive ? 'Stop listening' : 'Tap to speak'}
              className="w-[54px] h-[54px] sm:w-[60px] sm:h-[60px] rounded-full flex items-center justify-center shrink-0 transition-transform duration-150 active:scale-95 cursor-pointer text-white"
              style={{
                background: `radial-gradient(circle at 34% 26%, ${themeStyle.energyHex} 0%, ${themeStyle.primaryHex} 62%, ${themeStyle.secondaryHex} 100%)`,
                border: '1.5px solid rgba(255,255,255,0.72)',
                boxShadow: isActive
                  ? `inset 0 2px 3px rgba(255,255,255,0.55), 0 0 32px ${themeStyle.primaryHex}99`
                  : `inset 0 2px 3px rgba(255,255,255,0.45), 0 10px 24px ${themeStyle.primaryHex}55`,
              }}
            >
              {isActive ? <Square className="w-5 h-5 fill-current" /> : <Mic className="w-6 h-6" />}
            </button>

            {/* Center: Inline Command Input OR Live Reply + Progress Line */}
            {showTextBar ? (
              <form onSubmit={handleSubmit} className="flex-1 min-w-0 flex items-center gap-2">
                <input
                  id="moshi-stage-command"
                  type="text"
                  autoFocus
                  value={quickText}
                  onChange={(e) => setQuickText(e.target.value)}
                  placeholder="Speak or type to MOSHI..."
                  className="flex-1 min-w-0 min-h-[42px] px-2 bg-transparent text-[13px] tracking-[0.05em] text-[var(--moshi-text)] placeholder:text-[var(--moshi-subtle)] focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={!quickText.trim()}
                  aria-label="Send command"
                  className="w-10 h-10 rounded-full moshi-primary-cta disabled:opacity-35 flex items-center justify-center shrink-0 cursor-pointer"
                >
                  <Send className="w-4 h-4" />
                </button>
              </form>
            ) : (
              <button
                type="button"
                onClick={onOpenChat}
                className="flex-1 min-w-0 text-left cursor-pointer py-1 pr-2"
              >
                <div className="flex items-center justify-between gap-2">
                  <p
                    className={`text-[12px] sm:text-[13px] tracking-[0.05em] truncate ${
                      hasError ? 'text-[var(--moshi-accent)]' : 'text-[var(--moshi-text)]'
                    }`}
                  >
                    {latestMsg ? latestMsg.text : statusText}
                  </p>
                  <ArrowUpRight className="w-3.5 h-3.5 text-[var(--moshi-muted)] shrink-0 hidden sm:block" />
                </div>
                {/* Tactile Progress / Live Level Line */}
                <div className="mt-2 h-[3px] w-full rounded-full bg-white/15 overflow-hidden">
                  <div
                    className="h-full rounded-full transition-all duration-200"
                    style={{
                      width: `${progressPct}%`,
                      background: `linear-gradient(90deg, ${themeStyle.energyHex}, ${themeStyle.primaryHex})`,
                    }}
                  />
                </div>
                <p className="text-[10px] tracking-[0.12em] text-[var(--moshi-muted)] mt-1 truncate">
                  {statusText}
                </p>
              </button>
            )}

            {/* Right: Tactile Utility Buttons */}
            <div className="flex items-center gap-1.5 sm:gap-2 shrink-0 pr-0.5">
              {isActive && (
                <button
                  type="button"
                  onClick={onToggleMute}
                  aria-label={isMuted ? 'Unmute' : 'Mute'}
                  className={`w-10 h-10 sm:w-11 sm:h-11 rounded-full border flex items-center justify-center transition-colors cursor-pointer ${
                    isMuted
                      ? 'bg-amber-500/20 border-amber-500/70 text-amber-500'
                      : 'bg-[var(--moshi-surface-tint)] border-[var(--moshi-divider)] text-[var(--moshi-text)]'
                  }`}
                >
                  {isMuted ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
                </button>
              )}

              <button
                type="button"
                onClick={onToggleSleep}
                aria-label={isSleeping ? 'Wake' : 'Sleep'}
                className="w-10 h-10 sm:w-11 sm:h-11 rounded-full bg-[var(--moshi-surface-tint)] border border-[var(--moshi-divider)] text-[var(--moshi-muted)] hover:text-[var(--moshi-text)] flex items-center justify-center transition-colors cursor-pointer"
              >
                {isSleeping ? (
                  <Sun className="w-4 h-4 text-[var(--moshi-accent)]" />
                ) : (
                  <Moon className="w-4 h-4" />
                )}
              </button>

              <button
                type="button"
                onClick={() => setShowTextBar((v) => !v)}
                aria-label={showTextBar ? 'Close keyboard' : 'Type message'}
                className={`w-10 h-10 sm:w-11 sm:h-11 rounded-full border flex items-center justify-center transition-colors cursor-pointer ${
                  showTextBar
                    ? 'bg-[rgba(var(--moshi-accent-rgb),0.24)] border-[var(--moshi-accent)] text-[var(--moshi-text)]'
                    : 'bg-[var(--moshi-surface-tint)] border-[var(--moshi-divider)] text-[var(--moshi-muted)] hover:text-[var(--moshi-text)]'
                }`}
              >
                {showTextBar ? <X className="w-4 h-4" /> : <Keyboard className="w-4 h-4" />}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
