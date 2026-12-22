import React, { useMemo, useState } from 'react';
import {
  ArrowUpRight,
  CheckCircle2,
  Cpu,
  Eye,
  Loader2,
  MessageSquare,
  OctagonX,
  Play,
  ShieldCheck,
  Smartphone,
  Volume2,
  XCircle,
} from 'lucide-react';
import {
  isAndroidNativeHost,
  openNativeAccessibilitySettings,
  type AutonomousAgentState,
} from '../bridge/moshiNativeBridge';
import { MOSHI_GLASS_PANEL } from '../theme/moshiTheme';

interface PlannedStep {
  step: number;
  caption: string;
  action: string;
  target?: string;
  text?: string;
  direction?: string;
  app?: string;
  reason: string;
  requiresConfirmation: boolean;
}

interface AutomationViewProps {
  agentState: AutonomousAgentState | null;
  onStartAgent: (goal: string) => void;
  onStopAgent: () => void;
  onConfirmAgentStep: (approved: boolean) => void;
  onRunCommand: (commandText: string) => void;
}

const SUPPORTED_WEB_COMMANDS = [
  {
    label: 'Open YouTube',
    command: 'open YouTube',
    note: 'Launch in web preview or native app on Android',
    Icon: Play,
  },
  {
    label: 'Call Prime Contact #1',
    command: 'call close friend',
    note: 'Resolves Prime Contact #1 with confirmation',
    Icon: Smartphone,
  },
  {
    label: 'SMS Prime Contact #1',
    command: 'sms close friend',
    note: 'Prepares a quick SMS draft link',
    Icon: MessageSquare,
  },
  {
    label: 'Increase Voice Volume',
    command: 'volume up',
    note: 'Raises playback or Android media volume',
    Icon: Volume2,
  },
];

const AGENT_PRESETS = [
  {
    title: 'Browse Instagram',
    goal: 'Open Instagram and scroll down to browse',
    subtitle: 'Open app & scroll feed',
    Icon: Smartphone,
  },
  {
    title: 'Read Screen',
    goal: 'Read what is on my current screen',
    subtitle: 'Summarize visible UI text',
    Icon: Eye,
  },
  {
    title: 'Lo-Fi on YouTube',
    goal: 'Open YouTube and search lo-fi music',
    subtitle: 'Launch & search videos',
    Icon: Play,
  },
  {
    title: 'Check Notifications',
    goal: 'Open Settings and check notifications',
    subtitle: 'Jump to alert controls',
    Icon: Cpu,
  },
];

export const AutomationView: React.FC<AutomationViewProps> = ({
  agentState,
  onStartAgent,
  onStopAgent,
  onConfirmAgentStep,
  onRunCommand,
}) => {
  const isAndroid = useMemo(() => isAndroidNativeHost(), []);
  const [goalInput, setGoalInput] = useState('');
  const [planning, setPlanning] = useState(false);
  const [planError, setPlanError] = useState('');
  const [webPlanSummary, setWebPlanSummary] = useState('');
  const [webPlanSteps, setWebPlanSteps] = useState<PlannedStep[]>([]);

  const handlePlanOrRun = async (goalRaw: string) => {
    const clean = goalRaw.trim();
    if (!clean) return;
    setPlanError('');

    if (isAndroid) {
      onStartAgent(clean);
      return;
    }

    setPlanning(true);
    setWebPlanSummary('');
    setWebPlanSteps([]);
    try {
      const resp = await fetch('/api/agent/plan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ goal: clean }),
      });
      const data = (await resp.json()) as {
        summary?: string;
        steps?: PlannedStep[];
        error?: string;
      };
      if (!resp.ok) {
        throw new Error(data.error || 'Could not generate task plan.');
      }
      setWebPlanSummary(data.summary || 'Step plan ready.');
      setWebPlanSteps(Array.isArray(data.steps) ? data.steps : []);
    } catch (err: unknown) {
      setPlanError(err instanceof Error ? err.message : 'Unable to plan task.');
    } finally {
      setPlanning(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void handlePlanOrRun(goalInput);
  };

  const activeCaption =
    agentState?.caption || (planning ? 'Planning steps' : 'Ready');
  const isRunning = Boolean(agentState?.running);
  const progressPct =
    agentState && agentState.maxSteps > 0
      ? Math.min(100, Math.round((agentState.step / agentState.maxSteps) * 100))
      : 0;

  return (
    <div className="w-full max-w-5xl mx-auto px-4 sm:px-6 pt-2 pb-28 md:pt-4 md:pb-8 space-y-6">
      <header className="moshi-glass rounded-3xl px-6 py-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-[26px] tracking-wide text-[var(--moshi-text)] leading-tight">
            Autonomous Control
          </h1>
          <p className="text-[13px] text-[var(--moshi-muted)] mt-1">
            Multi-step phone actions with live progress and approval gates
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
          {isRunning && (
            <button
              type="button"
              onClick={onStopAgent}
              className="min-h-[40px] px-4 rounded-full bg-[#DC2626]/20 border border-[#DC2626] text-[12px] font-semibold text-[var(--moshi-text)] hover:bg-[#DC2626] hover:text-white inline-flex items-center gap-2 cursor-pointer transition-colors"
            >
              <OctagonX className="w-4 h-4" />
              <span>Emergency Halt</span>
            </button>
          )}
          {isAndroid && (
            <button
              type="button"
              onClick={() => openNativeAccessibilitySettings()}
              className="min-h-[40px] px-4 rounded-full moshi-glass-accent text-[12px] font-medium text-[var(--moshi-text)] inline-flex items-center gap-1.5 cursor-pointer transition-opacity hover:opacity-90"
            >
              <Smartphone className="w-4 h-4 text-[var(--moshi-accent)]" />
              <span>Accessibility</span>
            </button>
          )}
        </div>
      </header>

      {/* Main Agent Composer & Unboxed Status Row */}
      <section className={`${MOSHI_GLASS_PANEL} rounded-3xl p-5 sm:p-6 space-y-5`}>
        <div className="flex flex-wrap items-center justify-between gap-3 text-[13px]">
          <div className="flex flex-wrap items-center gap-2.5 text-[var(--moshi-text-soft)]">
            <span
              className={`w-2 h-2 rounded-full ${
                isRunning || planning
                  ? 'bg-[var(--moshi-accent)] animate-pulse'
                  : 'bg-[var(--moshi-subtle)]'
              }`}
            />
            <span className="font-semibold text-[var(--moshi-text)]">
              {activeCaption}
            </span>
            <span className="text-[var(--moshi-subtle)]">·</span>
            <span className="text-[var(--moshi-muted)]">
              {isAndroid ? 'Android Accessibility' : 'Web Preview Planner'}
            </span>
          </div>

          <div className="flex items-center gap-3 min-w-[140px]">
            <div className="flex-1 h-1.5 rounded-full bg-[var(--moshi-divider)] overflow-hidden">
              <div
                className="h-full rounded-full bg-[var(--moshi-accent)] transition-all duration-300"
                style={{ width: `${isRunning ? Math.max(8, progressPct) : 0}%` }}
              />
            </div>
            <span className="text-[12px] tabular-nums text-[var(--moshi-muted)]">
              {agentState ? `${agentState.step}/${agentState.maxSteps}` : '0/0'}
            </span>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-col sm:flex-row gap-2.5">
          <input
            type="text"
            value={goalInput}
            onChange={(e) => setGoalInput(e.target.value)}
            placeholder="Describe a task (e.g. Open YouTube and search lo-fi music)"
            aria-label="Autonomous agent task goal"
            className="flex-1 min-w-0 min-h-[48px] px-5 rounded-full moshi-glass-input text-[14px] text-[var(--moshi-text)] placeholder:text-[var(--moshi-subtle)]"
          />
          <button
            type="submit"
            disabled={!goalInput.trim() || planning || isRunning}
            className="moshi-primary-cta min-h-[48px] px-7 rounded-full text-[13px] font-semibold disabled:opacity-40 inline-flex items-center justify-center gap-2 cursor-pointer transition-opacity hover:brightness-105 whitespace-nowrap"
          >
            {planning ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Play className="w-3.5 h-3.5 fill-current" />
            )}
            <span>{isAndroid ? 'Execute' : 'Plan steps'}</span>
          </button>
        </form>

        {/* Inline Sensitive Action Gate */}
        {agentState?.awaitingConfirmation && (
          <div className="rounded-2xl bg-[rgba(var(--moshi-accent-rgb),0.12)] border border-[rgba(var(--moshi-accent-rgb),0.45)] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="space-y-0.5">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-[var(--moshi-accent)]">
                Approval required
              </p>
              <p className="text-[14px] text-[var(--moshi-text)]">
                Tap{' '}
                <strong className="text-[var(--moshi-accent)]">
                  &ldquo;{agentState.pendingLabel}&rdquo;
                </strong>
                ?
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => onConfirmAgentStep(true)}
                className="moshi-primary-cta min-h-[40px] px-5 rounded-full text-[12px] font-semibold cursor-pointer"
              >
                Approve
              </button>
              <button
                type="button"
                onClick={() => onConfirmAgentStep(false)}
                className="min-h-[40px] px-5 rounded-full moshi-glass-subtle text-[12px] font-medium text-[var(--moshi-muted)] hover:text-[var(--moshi-text)] cursor-pointer"
              >
                Cancel
              </button>
            </div>
          </div>
        )}

        {/* Native Execution Timeline */}
        {agentState && agentState.steps.length > 0 && (
          <div className="moshi-glass-subtle rounded-2xl p-4 space-y-2.5">
            <div className="flex items-center justify-between text-[12px] font-medium text-[var(--moshi-muted)] pb-2 border-b border-[var(--moshi-divider)]">
              <span>Execution timeline</span>
              <span className="tabular-nums text-[var(--moshi-accent)]">
                Step {agentState.step}/{agentState.maxSteps}
              </span>
            </div>
            <ul className="divide-y divide-[var(--moshi-divider)] max-h-64 overflow-y-auto moshi-scroll pr-1">
              {agentState.steps.map((entry) => (
                <li
                  key={`${entry.step}-${entry.timestamp}`}
                  className="flex items-start gap-3 text-[13px] py-2.5"
                >
                  {entry.ok ? (
                    <CheckCircle2 className="w-4 h-4 text-[var(--moshi-accent)] shrink-0 mt-0.5" />
                  ) : (
                    <XCircle className="w-4 h-4 text-[#DC2626] shrink-0 mt-0.5" />
                  )}
                  <div className="min-w-0">
                    <span className="text-[12px] font-semibold text-[var(--moshi-accent)]">
                      {String(entry.step).padStart(2, '0')} · {entry.caption}
                    </span>
                    <p className="text-[var(--moshi-text-soft)] mt-0.5 leading-relaxed">
                      {entry.message}
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        )}

        {/* Web Preview Error */}
        {planError && (
          <p className="text-[13px] text-[var(--moshi-accent)] rounded-2xl bg-[rgba(var(--moshi-accent-rgb),0.1)] border border-[rgba(var(--moshi-accent-rgb),0.45)] px-4 py-3">
            {planError}
          </p>
        )}

        {/* Web Planner Output */}
        {!isAndroid && webPlanSteps.length > 0 && (
          <div className="moshi-glass-subtle rounded-2xl p-4 sm:p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-[var(--moshi-divider)]">
              <p className="text-[14px] text-[var(--moshi-text)] font-medium">
                {webPlanSummary}
              </p>
              <span className="text-[12px] tabular-nums text-[var(--moshi-accent)] font-medium">
                {webPlanSteps.length} steps
              </span>
            </div>
            <ol className="divide-y divide-[var(--moshi-divider)]">
              {webPlanSteps.map((s) => (
                <li key={s.step} className="flex items-start gap-3 py-3 text-[13px]">
                  <span className="font-mono tabular-nums text-[var(--moshi-accent)] font-semibold shrink-0">
                    {String(s.step).padStart(2, '0')}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-[var(--moshi-text)]">
                        {s.caption}
                      </span>
                      {s.requiresConfirmation && (
                        <span className="text-[11px] font-medium text-[var(--moshi-accent)]">
                          · Needs approval
                        </span>
                      )}
                    </div>
                    <p className="text-[var(--moshi-muted)] mt-0.5 leading-relaxed">
                      {s.reason}
                    </p>
                  </div>
                </li>
              ))}
            </ol>
          </div>
        )}

        {/* Safety Policy Footer */}
        <div className="flex items-start gap-2.5 text-[12px] text-[var(--moshi-muted)] pt-3 border-t border-[var(--moshi-divider)]">
          <ShieldCheck className="w-4 h-4 text-[var(--moshi-accent)] shrink-0 mt-0.5" />
          <p className="leading-relaxed">
            {isAndroid
              ? 'Runs live across apps with bounded steps and floating Notch Island Halt/Approve controls. Password fields stay masked ([password hidden]) and sensitive actions (Send, Pay, Buy, Delete) always ask for approval.'
              : 'Web preview generates the real multi-step plan. Live tapping, typing, and scrolling across apps run inside the installed Android APK with Accessibility enabled.'}
          </p>
        </div>
      </section>

      {/* Pinterest-Style Task Presets Grid */}
      <section className="space-y-3">
        <h2 className="text-sm font-semibold text-[var(--moshi-text)] px-1">
          Task Presets
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {AGENT_PRESETS.map(({ title, goal, subtitle, Icon }) => (
            <button
              key={goal}
              type="button"
              disabled={isRunning || planning}
              onClick={() => {
                setGoalInput(goal);
                void handlePlanOrRun(goal);
              }}
              className="moshi-glass-subtle moshi-pin-card rounded-3xl p-5 text-left flex flex-col justify-between gap-4 min-h-[136px] cursor-pointer disabled:opacity-40"
            >
              <div className="w-10 h-10 rounded-2xl bg-[rgba(var(--moshi-accent-rgb),0.14)] flex items-center justify-center text-[var(--moshi-accent)]">
                <Icon className="w-5 h-5" />
              </div>
              <div>
                <p className="text-[14px] font-semibold text-[var(--moshi-text)] leading-snug">
                  {title}
                </p>
                <p className="text-[12px] text-[var(--moshi-muted)] mt-0.5">
                  {subtitle}
                </p>
              </div>
            </button>
          ))}
        </div>
      </section>

      {/* Direct Commands Pinterest Grid */}
      <section className="space-y-3">
        <h2 className="text-sm font-semibold text-[var(--moshi-text)] px-1">
          Direct Commands
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {SUPPORTED_WEB_COMMANDS.map(({ label, command, note, Icon }) => (
            <button
              key={command}
              type="button"
              onClick={() => onRunCommand(command)}
              className="moshi-glass-subtle moshi-pin-card rounded-3xl p-5 flex items-center justify-between gap-4 text-left cursor-pointer"
            >
              <div className="flex items-center gap-3.5 min-w-0">
                <div className="w-10 h-10 rounded-2xl bg-[rgba(var(--moshi-accent-rgb),0.14)] flex items-center justify-center text-[var(--moshi-accent)] shrink-0">
                  <Icon className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <p className="text-[14px] font-semibold text-[var(--moshi-text)] truncate">
                    {label}
                  </p>
                  <p className="text-[12px] text-[var(--moshi-muted)] truncate mt-0.5">
                    {note}
                  </p>
                </div>
              </div>
              <ArrowUpRight className="w-4 h-4 text-[var(--moshi-accent)] shrink-0" />
            </button>
          ))}
        </div>
      </section>
    </div>
  );
};
