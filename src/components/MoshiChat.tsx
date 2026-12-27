import React from 'react';
import { Mic, MicOff, Send, Square, Wifi, WifiOff } from 'lucide-react';
import {
  ACCENT_TONE_STYLES,
  CHARACTER_STATE_META,
  hexToRgbTuple,
  MOSHI_GLASS_PANEL,
} from '../theme/moshiTheme';
import type {
  AccentTone,
  CharacterState,
  ChatMessage,
  DeviceState,
} from '../types/moshi';
import { ChatFeed } from './ChatFeed';
import { WaveformCanvas } from './WaveformCanvas';

interface MoshiChatProps {
  characterState: CharacterState;
  amplitude: number;
  statusText: string;
  isActive: boolean;
  isMuted: boolean;
  isOnline: boolean;
  messages: ChatMessage[];
  textInput: string;
  isSendingText: boolean;
  deviceState: DeviceState;
  accentTone?: AccentTone;
  resolvingConfirmationId?: string | null;
  onConfirmTool?: (confirmationId: string, approved: boolean) => void;
  onTextChange: (val: string) => void;
  onSendText: (e: React.FormEvent) => void;
  onCancelChat?: () => void;
  onToggleMute: () => void;
  onInterrupt: () => void;
  onMicPointerDown: () => void;
  onMicPointerUp: () => void;
  onMicPointerCancel: () => void;
}

export const MoshiChat: React.FC<MoshiChatProps> = ({
  characterState,
  amplitude,
  statusText,
  isActive,
  isMuted,
  isOnline,
  messages,
  textInput,
  isSendingText,
  deviceState,
  accentTone = 'crimson',
  resolvingConfirmationId,
  onConfirmTool,
  onTextChange,
  onSendText,
  onCancelChat,
  onToggleMute,
  onInterrupt,
  onMicPointerDown,
  onMicPointerUp,
  onMicPointerCancel,
}) => {
  const meta = CHARACTER_STATE_META[characterState];
  const theme = ACCENT_TONE_STYLES[accentTone] ?? ACCENT_TONE_STYLES.crimson;
  const waveRgb = hexToRgbTuple(
    characterState === 'LISTENING' || characterState === 'SPEAKING'
      ? theme.energyHex
      : theme.primaryHex
  );

  return (
    <div
      className="w-full max-w-4xl mx-auto px-4 sm:px-6 pt-2 md:pt-4 h-[calc(100dvh-3rem)] md:h-[calc(100dvh-3.5rem)] flex flex-col gap-3.5"
      style={{ paddingBottom: 'max(6.2rem, calc(env(safe-area-inset-bottom) + 5.2rem))' }}
    >
      {/* Editorial Frosted-Glass Header */}
      <header className="moshi-glass rounded-3xl px-5 py-3.5 flex items-center justify-between gap-4 shrink-0">
        <div className="min-w-0">
          <h1 className="font-display text-sm sm:text-base font-bold tracking-[0.14em] text-[var(--moshi-text)]">
            Voice &amp; Chat
          </h1>
          <p className="text-xs text-[var(--moshi-muted)] truncate mt-0.5">
            <span className={`font-semibold ${meta.textClass}`}>
              {meta.label.charAt(0) + meta.label.slice(1).toLowerCase()}
            </span>
            <span className="mx-1.5 text-[var(--moshi-subtle)]" aria-hidden="true">
              ·
            </span>
            <span>{statusText}</span>
          </p>
        </div>

        <span
          className={`inline-flex items-center gap-1.5 text-xs font-medium shrink-0 ${
            isOnline ? 'text-[var(--moshi-accent)]' : 'text-amber-500'
          }`}
        >
          {isOnline ? (
            <Wifi className="w-3.5 h-3.5" />
          ) : (
            <WifiOff className="w-3.5 h-3.5" />
          )}
          <span>{isOnline ? 'Live' : 'Offline'}</span>
        </span>
      </header>

      {/* Active simulated states strip */}
      {(deviceState.flashlightOn ||
        !deviceState.wifiOn ||
        deviceState.bluetoothOn ||
        deviceState.activeApp) && (
        <div className="flex flex-wrap items-center gap-3 text-xs text-[var(--moshi-muted)] shrink-0 px-2">
          {deviceState.activeApp && (
            <span className="text-[var(--moshi-text)] font-medium">App: {deviceState.activeApp}</span>
          )}
          {deviceState.flashlightOn && <span>Torch on (preview)</span>}
          {!deviceState.wifiOn && <span>Wi-Fi off (preview)</span>}
          {deviceState.bluetoothOn && <span>Bluetooth on (preview)</span>}
        </div>
      )}

      {/* Airy Translucent Transcript Panel */}
      <div className={`${MOSHI_GLASS_PANEL} rounded-3xl flex-1 min-h-0 p-3.5 sm:p-5 flex flex-col`}>
        <ChatFeed
          messages={messages}
          fillHeight
          onConfirmTool={onConfirmTool}
          resolvingConfirmationId={resolvingConfirmationId}
        />
      </div>

      {/* Floating Voice Control + Rounded Pill Composer */}
      <div className="shrink-0 space-y-2.5">
        <div className="moshi-glass rounded-full px-4 py-2 flex items-center justify-center gap-3.5 max-w-md mx-auto w-full">
          {isActive && (
            <button
              type="button"
              onClick={onToggleMute}
              aria-label={isMuted ? 'Unmute microphone' : 'Mute microphone'}
              className={`w-11 h-11 rounded-full border flex items-center justify-center transition-colors cursor-pointer ${
                isMuted
                  ? 'bg-amber-500/20 border-amber-500/70 text-amber-600 dark:text-amber-300'
                  : 'bg-[var(--moshi-surface-tint)] border-[var(--moshi-divider)] text-[var(--moshi-text)] hover:border-[var(--moshi-accent)]'
              }`}
            >
              {isMuted ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
            </button>
          )}

          <div className="hidden sm:flex items-center">
            <WaveformCanvas
              amplitude={isActive || characterState === 'SPEAKING' ? Math.max(0.12, amplitude) : 0}
              active={isActive || characterState === 'SPEAKING'}
              width={92}
              height={24}
              accentRgb={waveRgb}
            />
          </div>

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
            className="moshi-primary-cta w-14 h-14 rounded-full flex items-center justify-center transition-transform active:scale-95 hover:brightness-110 cursor-pointer shrink-0"
            style={
              isActive
                ? {
                    boxShadow: `inset 0 1.5px 0 rgba(255,255,255,0.6), 0 0 30px ${theme.primaryHex}88`,
                  }
                : undefined
            }
          >
            <Mic className="w-5 h-5" />
          </button>

          <div className="hidden sm:flex items-center">
            <WaveformCanvas
              amplitude={isActive || characterState === 'SPEAKING' ? Math.max(0.12, amplitude) : 0}
              active={isActive || characterState === 'SPEAKING'}
              width={92}
              height={24}
              accentRgb={waveRgb}
            />
          </div>

          {isActive && (
            <button
              type="button"
              onClick={onInterrupt}
              aria-label="Interrupt MOSHI"
              className="w-11 h-11 rounded-full bg-[var(--moshi-surface-tint)] border border-[var(--moshi-divider)] text-[var(--moshi-text)] hover:border-[var(--moshi-accent)] hover:text-[var(--moshi-accent)] flex items-center justify-center transition-colors cursor-pointer"
            >
              <Square className="w-3.5 h-3.5 fill-current" />
            </button>
          )}
        </div>

        {/* Clean Rounded Text Composer */}
        <form onSubmit={onSendText} className="moshi-glass rounded-full p-1.5 pl-4 flex items-center gap-2">
          <input
            type="text"
            value={textInput}
            onChange={(e) => onTextChange(e.target.value)}
            placeholder="Message or command MOSHI..."
            className="flex-1 min-w-0 min-h-[42px] bg-transparent text-sm text-[var(--moshi-text)] placeholder:text-[var(--moshi-subtle)] focus:outline-none"
          />
          {isSendingText && onCancelChat ? (
            <button
              type="button"
              onClick={onCancelChat}
              aria-label="Cancel request"
              className="h-[42px] px-3.5 rounded-full bg-[#DC2626]/20 border border-[#DC2626]/80 text-xs font-semibold text-[var(--moshi-text)] hover:bg-[#DC2626]/30 flex items-center gap-1.5 cursor-pointer shrink-0"
            >
              <Square className="w-3 h-3 fill-current" />
              <span>Cancel</span>
            </button>
          ) : (
            <button
              type="submit"
              disabled={!textInput.trim() || isSendingText}
              aria-label="Send message"
              className="moshi-primary-cta w-[42px] h-[42px] rounded-full disabled:opacity-35 flex items-center justify-center transition-opacity cursor-pointer shrink-0"
            >
              <Send className="w-4 h-4" />
            </button>
          )}
        </form>
      </div>
    </div>
  );
};
