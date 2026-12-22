import React, { useEffect, useRef } from 'react';
import { Check, ExternalLink, ShieldAlert, X } from 'lucide-react';
import type { ChatMessage, ToolExecutionMode } from '../types/moshi';

interface ChatFeedProps {
  messages: ChatMessage[];
  fillHeight?: boolean;
  onConfirmTool?: (confirmationId: string, approved: boolean) => void;
  resolvingConfirmationId?: string | null;
}

const MODE_LABEL: Record<ToolExecutionMode, string> = {
  direct: 'DIRECT',
  web_link: 'LINK',
  simulated: 'SIM',
  unavailable: 'UNAVAILABLE',
};

export const ChatFeed: React.FC<ChatFeedProps> = ({
  messages,
  fillHeight = false,
  onConfirmTool,
  resolvingConfirmationId = null,
}) => {
  const bottomRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  if (messages.length === 0) {
    return (
      <div
        className={`${
          fillHeight ? 'flex-1 min-h-[200px]' : 'h-[190px]'
        } w-full flex flex-col items-center justify-center gap-2 text-center px-6`}
      >
        <p className="text-sm font-semibold text-[var(--moshi-text)]">
          Start a conversation
        </p>
        <p className="text-xs text-[var(--moshi-muted)] max-w-xs leading-relaxed">
          Tap the mic to speak with MOSHI, or type a message below.
        </p>
      </div>
    );
  }

  return (
    <div
      className={`moshi-scroll ${
        fillHeight ? 'flex-1 min-h-0' : 'h-[190px]'
      } w-full overflow-y-auto px-1 py-2 space-y-3.5`}
      role="log"
      aria-live="polite"
    >
      {messages.map((msg) =>
        msg.isUser ? (
          <div key={msg.id} className="flex justify-end px-1">
            <div className="max-w-[85%] sm:max-w-[460px] moshi-glass-accent rounded-3xl rounded-br-lg text-[var(--moshi-text)] text-[14px] leading-relaxed px-4 py-3">
              <div className="flex items-center justify-between gap-4 mb-1">
                <span className="text-[11px] font-semibold text-[var(--moshi-accent)]">
                  You
                </span>
                <span className="text-[11px] tabular-nums text-[var(--moshi-subtle)]">
                  {new Date(msg.timestamp).toLocaleTimeString([], {
                    hour: '2-digit',
                    minute: '2-digit',
                    hour12: false,
                  })}
                </span>
              </div>
              <p className="m-0 whitespace-pre-wrap break-words">{msg.text}</p>
            </div>
          </div>
        ) : (
          <div key={msg.id} className="flex items-start justify-start px-1">
            <div className="max-w-[90%] sm:max-w-[500px] moshi-glass-subtle rounded-3xl rounded-bl-lg text-[var(--moshi-text)] text-[14px] leading-relaxed px-4 py-3 space-y-2.5">
              <div className="flex items-center justify-between gap-3">
                <span className="text-[11px] font-semibold text-[var(--moshi-accent)] truncate">
                  {msg.toolSummary ? msg.toolSummary.toolName : 'MOSHI'}
                </span>
                <span className="text-[11px] tabular-nums text-[var(--moshi-subtle)] shrink-0">
                  {msg.toolSummary
                    ? MODE_LABEL[msg.toolSummary.executionMode]
                    : new Date(msg.timestamp).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                        hour12: false,
                      })}
                </span>
              </div>

              <p className="m-0 whitespace-pre-wrap break-words text-[var(--moshi-text-soft)]">
                {msg.text}
              </p>

              {msg.pendingConfirmation && (
                <div className="rounded-2xl bg-[rgba(var(--moshi-accent-rgb),0.1)] border border-[rgba(var(--moshi-accent-rgb),0.36)] p-3.5 space-y-2.5">
                  <div className="flex items-start gap-2.5">
                    <ShieldAlert className="w-4 h-4 text-[var(--moshi-accent)] shrink-0 mt-0.5" />
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-semibold text-[var(--moshi-accent)]">
                        {msg.pendingConfirmation.title}
                      </p>
                      <p className="text-xs text-[var(--moshi-text-soft)] mt-1 leading-relaxed">
                        {msg.pendingConfirmation.summary}
                      </p>
                    </div>
                  </div>

                  {(!msg.pendingConfirmation.status ||
                    msg.pendingConfirmation.status === 'pending') &&
                  onConfirmTool ? (
                    <div className="flex items-center gap-2 pt-0.5">
                      <button
                        type="button"
                        disabled={
                          resolvingConfirmationId ===
                          msg.pendingConfirmation.confirmationId
                        }
                        onClick={() =>
                          onConfirmTool(
                            msg.pendingConfirmation!.confirmationId,
                            true
                          )
                        }
                        className="moshi-primary-cta min-h-[38px] px-4 rounded-full text-xs font-semibold disabled:opacity-45 inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                      >
                        <Check className="w-3.5 h-3.5" />
                        <span>Confirm</span>
                      </button>
                      <button
                        type="button"
                        disabled={
                          resolvingConfirmationId ===
                          msg.pendingConfirmation.confirmationId
                        }
                        onClick={() =>
                          onConfirmTool(
                            msg.pendingConfirmation!.confirmationId,
                            false
                          )
                        }
                        className="min-h-[38px] px-4 rounded-full bg-[var(--moshi-surface-tint)] border border-[var(--moshi-divider)] text-xs font-medium text-[var(--moshi-muted)] hover:text-[var(--moshi-text)] disabled:opacity-45 inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                        <span>Cancel</span>
                      </button>
                    </div>
                  ) : (
                    <p className="text-[11px] font-medium text-[var(--moshi-muted)]">
                      {msg.pendingConfirmation.status === 'confirmed'
                        ? 'Action confirmed'
                        : 'Action cancelled'}
                    </p>
                  )}
                </div>
              )}

              {msg.actionUrl && (
                <a
                  href={msg.actionUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--moshi-accent)] hover:text-[var(--moshi-text)] underline underline-offset-4 transition-colors"
                >
                  <span>{msg.actionLabel || 'Open link'}</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              )}
            </div>
          </div>
        )
      )}
      <div ref={bottomRef} />
    </div>
  );
};
