import React, { useMemo, useState } from 'react';
import {
  Check,
  Clock,
  Database,
  Download,
  Edit3,
  Plus,
  Search,
  ShieldCheck,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { MOSHI_CREATOR_PROFILE } from '../memory/hiddenCapabilitiesMemory';
import { exportMemoriesJson, isSensitiveMemoryContent } from '../utils/memoryStore';
import { MOSHI_GLASS_PANEL } from '../theme/moshiTheme';
import type {
  ChatMessage,
  MemoryCategory,
  MemoryEntry,
  MoshiSettings,
} from '../types/moshi';

interface MemoryViewProps {
  messages: ChatMessage[];
  settings: MoshiSettings;
  memories: MemoryEntry[];
  migratedFromLegacy: boolean;
  onClearSession: () => void;
  onOpenSettings: () => void;
  onAddMemory: (input: {
    key: string;
    value: string;
    category: MemoryCategory;
  }) => void;
  onUpdateMemory: (
    id: string,
    patch: { key?: string; value?: string; category?: MemoryCategory }
  ) => void;
  onDeleteMemory: (id: string) => void;
  onClearAllMemories: () => void;
}

const CATEGORY_LABELS: Record<MemoryCategory, string> = {
  preference: 'Preference',
  fact: 'Fact',
  contact_note: 'Contact',
  routine: 'Routine',
  goal: 'Goal',
  decision: 'Decision',
  episodic: 'Episodic',
  procedural: 'Procedural',
  working: 'Working',
};

const CATEGORY_ACCENT_DOT: Record<MemoryCategory, string> = {
  preference: 'bg-[var(--moshi-accent)]',
  fact: 'bg-sky-400',
  contact_note: 'bg-amber-400',
  routine: 'bg-emerald-400',
  goal: 'bg-violet-400',
  decision: 'bg-rose-400',
  episodic: 'bg-cyan-400',
  procedural: 'bg-lime-400',
  working: 'bg-zinc-400',
};

const ALL_MEMORY_CATEGORIES: readonly MemoryCategory[] = [
  'preference',
  'fact',
  'contact_note',
  'routine',
  'goal',
  'decision',
  'episodic',
  'procedural',
  'working',
];

export const MemoryView: React.FC<MemoryViewProps> = ({
  messages,
  settings,
  memories,
  migratedFromLegacy,
  onClearSession,
  onOpenSettings,
  onAddMemory,
  onUpdateMemory,
  onDeleteMemory,
  onClearAllMemories,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [activeCategory, setActiveCategory] = useState<MemoryCategory | 'all'>('all');
  const [newKey, setNewKey] = useState('');
  const [newValue, setNewValue] = useState('');
  const [newCategory, setNewCategory] = useState<MemoryCategory>('preference');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editKey, setEditKey] = useState('');
  const [editValue, setEditValue] = useState('');
  const [editCategory, setEditCategory] = useState<MemoryCategory>('fact');
  const [confirmClearAll, setConfirmClearAll] = useState(false);
  const [memoryError, setMemoryError] = useState<string | null>(null);

  const filteredMemories = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return memories.filter((m) => {
      if (activeCategory !== 'all' && m.category !== activeCategory) return false;
      if (!q) return true;
      const tokens = q.split(/\s+/).filter(Boolean);
      const hay = `${m.key} ${m.value} ${m.category}`.toLowerCase();
      return tokens.some((t) => hay.includes(t));
    });
  }, [memories, searchQuery, activeCategory]);

  const handleAddSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const k = newKey.trim();
    const v = newValue.trim();
    if (!k || !v) return;
    if (isSensitiveMemoryContent(k, v)) {
      setMemoryError('Passwords, API keys, OTPs, and card numbers cannot be stored in memory.');
      return;
    }
    setMemoryError(null);
    onAddMemory({ key: k, value: v, category: newCategory });
    setNewKey('');
    setNewValue('');
  };

  const handleExportMemories = () => {
    const json = exportMemoriesJson(memories);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `moshi-memories-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const beginEdit = (entry: MemoryEntry) => {
    setEditingId(entry.id);
    setEditKey(entry.key);
    setEditValue(entry.value);
    setEditCategory(entry.category);
  };

  const saveEdit = (id: string) => {
    const k = editKey.trim();
    const v = editValue.trim();
    if (!k || !v) return;
    onUpdateMemory(id, { key: k, value: v, category: editCategory });
    setEditingId(null);
  };

  return (
    <div className="w-full max-w-5xl mx-auto px-4 sm:px-6 pt-2 pb-28 md:pt-4 md:pb-8 space-y-6">
      <header className="moshi-glass rounded-3xl px-6 py-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-[26px] tracking-wide text-[var(--moshi-text)] leading-tight">
            Memory
          </h1>
          <p className="text-[13px] text-[var(--moshi-muted)] mt-1">
            Live session context and saved personal notes
          </p>
        </div>
        {messages.length > 0 && (
          <button
            type="button"
            onClick={onClearSession}
            className="min-h-[40px] px-4 rounded-full moshi-glass-subtle text-[12px] font-medium text-[var(--moshi-text-soft)] hover:border-[rgba(var(--moshi-accent-rgb),0.55)] hover:text-[var(--moshi-text)] inline-flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>Clear chat</span>
          </button>
        )}
      </header>

      {/* Top Editorial Pair: Session Context & Add Memory */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Session Buffer */}
        <section className={`${MOSHI_GLASS_PANEL} rounded-3xl p-5 sm:p-6 space-y-4`}>
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <Clock className="w-4 h-4 text-[var(--moshi-accent)] shrink-0" />
              <h2 className="text-sm font-semibold text-[var(--moshi-text)]">
                Session Context
              </h2>
            </div>
            <span className="text-[12px] tabular-nums text-[var(--moshi-accent)] font-medium">
              {messages.length} {messages.length === 1 ? 'turn' : 'turns'}
            </span>
          </div>

          <p className="text-[13px] text-[var(--moshi-muted)] leading-relaxed">
            Recent conversation turns kept in active memory (up to 12 turns sent per request). Reloading starts a fresh session.
          </p>

          {messages.length === 0 ? (
            <div className="moshi-glass-subtle rounded-2xl p-6 text-center text-[13px] text-[var(--moshi-muted)]">
              No active turns yet. Talk to MOSHI to build session context.
            </div>
          ) : (
            <div className="moshi-scroll max-h-56 overflow-y-auto divide-y divide-[var(--moshi-divider)] moshi-glass-subtle rounded-2xl">
              {messages.slice(-12).map((msg) => (
                <div key={msg.id} className="px-4 py-3 text-[13px]">
                  <div className="flex items-center justify-between text-[11px] mb-1">
                    <span
                      className={
                        msg.isUser
                          ? 'text-[var(--moshi-accent)] font-semibold'
                          : 'text-[var(--moshi-text-soft)] font-medium'
                      }
                    >
                      {msg.isUser ? settings.userName : 'MOSHI'}
                    </span>
                    <span className="tabular-nums text-[var(--moshi-subtle)]">
                      {new Date(msg.timestamp).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                        hour12: false,
                      })}
                    </span>
                  </div>
                  <p className="text-[var(--moshi-text-soft)] leading-relaxed break-words">
                    {msg.text}
                  </p>
                </div>
              ))}
            </div>
          )}

          {/* Profile summary */}
          <div className="moshi-glass-subtle rounded-2xl p-4 space-y-2.5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-[12px] font-medium text-[var(--moshi-text-soft)]">
                <Users className="w-3.5 h-3.5 text-[var(--moshi-accent)]" />
                <span>Saved profile</span>
              </div>
              <button
                type="button"
                onClick={onOpenSettings}
                className="text-[12px] font-medium text-[var(--moshi-accent)] hover:text-[var(--moshi-text)] underline underline-offset-4 cursor-pointer"
              >
                Edit
              </button>
            </div>
            <div className="grid grid-cols-2 gap-3 text-[13px]">
              <div>
                <p className="text-[11px] text-[var(--moshi-subtle)]">Name</p>
                <p className="text-[var(--moshi-text)] font-medium mt-0.5 truncate">
                  {settings.userName}
                </p>
              </div>
              <div>
                <p className="text-[11px] text-[var(--moshi-subtle)]">Prime contacts</p>
                <p className="text-[var(--moshi-text)] tabular-nums mt-0.5">
                  {settings.primeContacts.length} saved
                </p>
              </div>
            </div>
            {migratedFromLegacy && (
              <p className="text-[12px] text-[var(--moshi-accent)]">
                Previous preferences migrated cleanly to MOSHI storage.
              </p>
            )}
          </div>
        </section>

        {/* Add Memory Card */}
        <section className={`${MOSHI_GLASS_PANEL} rounded-3xl p-5 sm:p-6 flex flex-col justify-between gap-4`}>
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <Plus className="w-4 h-4 text-[var(--moshi-accent)] shrink-0" />
                <h2 className="text-sm font-semibold text-[var(--moshi-text)]">
                  Pin a new memory
                </h2>
              </div>
              <span className="text-[12px] text-[var(--moshi-muted)] tabular-nums">
                {memories.length} pinned
              </span>
            </div>
            <p className="text-[13px] text-[var(--moshi-muted)] leading-relaxed">
              Saved facts, routines, and preferences persist on this device and guide every conversation.
            </p>
          </div>

          <form onSubmit={handleAddSubmit} className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <input
                type="text"
                value={newKey}
                onChange={(e) => setNewKey(e.target.value)}
                placeholder="Title (e.g. Favorite tea)"
                maxLength={80}
                className="min-h-[44px] px-4 rounded-2xl moshi-glass-input text-[13px] text-[var(--moshi-text)] placeholder:text-[var(--moshi-subtle)]"
              />
              <select
                value={newCategory}
                onChange={(e) => setNewCategory(e.target.value as MemoryCategory)}
                aria-label="Memory category"
                className="min-h-[44px] px-4 rounded-2xl moshi-glass-input text-[13px] text-[var(--moshi-text)]"
              >
                {ALL_MEMORY_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {CATEGORY_LABELS[cat]}
                  </option>
                ))}
              </select>
            </div>
            <textarea
              value={newValue}
              onChange={(e) => setNewValue(e.target.value)}
              placeholder="Details (e.g. Masala chai without sugar in the morning)"
              maxLength={400}
              rows={3}
              className="w-full px-4 py-3 rounded-2xl moshi-glass-input text-[13px] text-[var(--moshi-text)] placeholder:text-[var(--moshi-subtle)] resize-none leading-relaxed"
            />
            {memoryError && (
              <p className="text-[12px] text-red-400 px-1" role="alert">
                {memoryError}
              </p>
            )}
            <div className="flex justify-end">
              <button
                type="submit"
                disabled={!newKey.trim() || !newValue.trim()}
                className="moshi-primary-cta min-h-[42px] px-6 rounded-full text-[13px] font-semibold disabled:opacity-40 inline-flex items-center gap-2 cursor-pointer transition-opacity hover:brightness-105"
              >
                <Plus className="w-4 h-4" />
                <span>Save memory</span>
              </button>
            </div>
          </form>
        </section>
      </div>

      {/* Pinterest-Style Masonry Memory Board */}
      <section className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-1">
          <div className="flex items-center gap-2.5">
            <Database className="w-4 h-4 text-[var(--moshi-accent)] shrink-0" />
            <h2 className="text-sm font-semibold text-[var(--moshi-text)]">
              Saved Board
            </h2>
            <span className="text-[12px] text-[var(--moshi-muted)] tabular-nums">
              · {filteredMemories.length}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {(['all', ...ALL_MEMORY_CATEGORIES] as const).map(
              (cat) => {
                const active = activeCategory === cat;
                return (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setActiveCategory(cat)}
                    className={`min-h-[34px] px-3.5 rounded-full text-[12px] font-medium transition-all cursor-pointer ${
                      active
                        ? 'moshi-primary-cta shadow-sm'
                        : 'moshi-glass-subtle text-[var(--moshi-text-soft)] hover:text-[var(--moshi-text)]'
                    }`}
                  >
                    {cat === 'all' ? 'All' : CATEGORY_LABELS[cat]}
                  </button>
                );
              }
            )}
          </div>
        </div>

        {/* Search & Bulk Clear */}
        <div className="flex items-center gap-2.5">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-[var(--moshi-subtle)] absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search saved memories..."
              className="w-full min-h-[44px] pl-11 pr-4 rounded-full moshi-glass-input text-[13px] text-[var(--moshi-text)] placeholder:text-[var(--moshi-subtle)]"
            />
          </div>

          {memories.length > 0 && (
            <button
              type="button"
              onClick={handleExportMemories}
              className="min-h-[44px] px-4 rounded-full moshi-glass-subtle text-[12px] font-medium text-[var(--moshi-text-soft)] hover:border-[rgba(var(--moshi-accent-rgb),0.55)] hover:text-[var(--moshi-text)] cursor-pointer shrink-0 inline-flex items-center gap-1.5 transition-colors"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export JSON</span>
            </button>
          )}

          {memories.length > 0 && !confirmClearAll && (
            <button
              type="button"
              onClick={() => setConfirmClearAll(true)}
              className="min-h-[44px] px-4 rounded-full moshi-glass-subtle text-[12px] font-medium text-[var(--moshi-muted)] hover:border-[rgba(var(--moshi-accent-rgb),0.55)] hover:text-[var(--moshi-text)] cursor-pointer shrink-0 transition-colors"
            >
              Clear all
            </button>
          )}
        </div>

        {confirmClearAll && (
          <div className="rounded-3xl bg-[rgba(var(--moshi-accent-rgb),0.12)] border border-[rgba(var(--moshi-accent-rgb),0.45)] px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 text-[13px]">
            <span className="text-[var(--moshi-text)] font-medium">
              Delete all {memories.length} saved memories?
            </span>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => {
                  onClearAllMemories();
                  setConfirmClearAll(false);
                }}
                className="px-4 py-1.5 rounded-full bg-[#DC2626]/20 border border-[#DC2626] text-[12px] font-medium text-[var(--moshi-text)] cursor-pointer"
              >
                Delete all
              </button>
              <button
                type="button"
                onClick={() => setConfirmClearAll(false)}
                className="px-4 py-1.5 rounded-full moshi-glass-subtle text-[12px] font-medium text-[var(--moshi-muted)] cursor-pointer"
              >
                Cancel
              </button>
            </div>
          </div>
        )}

        {filteredMemories.length === 0 ? (
          <div className="moshi-glass-subtle rounded-3xl p-10 text-center text-[13px] text-[var(--moshi-muted)]">
            {memories.length === 0
              ? 'Your board is empty. Pin a note above or ask MOSHI to remember something.'
              : 'No saved memories match this filter.'}
          </div>
        ) : (
          <div className="columns-1 sm:columns-2 lg:columns-3 gap-4 space-y-4">
            {filteredMemories.map((entry) => (
              <article
                key={entry.id}
                className="break-inside-avoid moshi-glass moshi-pin-card rounded-3xl p-5 space-y-3"
              >
                {editingId === entry.id ? (
                  <div className="space-y-2.5">
                    <input
                      type="text"
                      value={editKey}
                      onChange={(e) => setEditKey(e.target.value)}
                      maxLength={80}
                      className="w-full min-h-[38px] px-3.5 rounded-2xl moshi-glass-input text-[13px] text-[var(--moshi-text)]"
                    />
                    <select
                      value={editCategory}
                      onChange={(e) =>
                        setEditCategory(e.target.value as MemoryCategory)
                      }
                      className="w-full min-h-[38px] px-3.5 rounded-2xl moshi-glass-input text-[13px] text-[var(--moshi-text)]"
                    >
                      {ALL_MEMORY_CATEGORIES.map((cat) => (
                        <option key={cat} value={cat}>
                          {CATEGORY_LABELS[cat]}
                        </option>
                      ))}
                    </select>
                    <textarea
                      value={editValue}
                      onChange={(e) => setEditValue(e.target.value)}
                      maxLength={400}
                      rows={3}
                      className="w-full px-3.5 py-2.5 rounded-2xl moshi-glass-input text-[13px] text-[var(--moshi-text)] resize-none leading-relaxed"
                    />
                    <div className="flex items-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => saveEdit(entry.id)}
                        className="moshi-primary-cta px-4 py-1.5 rounded-full text-[12px] font-medium inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Check className="w-3.5 h-3.5" />
                        <span>Save</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingId(null)}
                        className="px-4 py-1.5 rounded-full moshi-glass-subtle text-[12px] font-medium text-[var(--moshi-muted)] inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                        <span>Cancel</span>
                      </button>
                    </div>
                  </div>
                ) : (
                  <>
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 mb-1">
                          <span
                            className={`w-2 h-2 rounded-full shrink-0 ${CATEGORY_ACCENT_DOT[entry.category]}`}
                          />
                          <span className="text-[11px] font-medium text-[var(--moshi-subtle)]">
                            {CATEGORY_LABELS[entry.category]}
                          </span>
                        </div>
                        <h3 className="text-[15px] font-semibold text-[var(--moshi-text)] leading-snug break-words">
                          {entry.key}
                        </h3>
                      </div>
                      <div className="flex items-center gap-0.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => beginEdit(entry)}
                          aria-label={`Edit ${entry.key}`}
                          className="p-2 rounded-full text-[var(--moshi-muted)] hover:text-[var(--moshi-accent)] hover:bg-[var(--moshi-surface-tint)] cursor-pointer transition-colors"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteMemory(entry.id)}
                          aria-label={`Delete ${entry.key}`}
                          className="p-2 rounded-full text-[var(--moshi-muted)] hover:text-[#DC2626] hover:bg-[var(--moshi-surface-tint)] cursor-pointer transition-colors"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                    <p className="text-[13px] text-[var(--moshi-text-soft)] leading-relaxed break-words">
                      {entry.value}
                    </p>
                  </>
                )}
              </article>
            ))}
          </div>
        )}
      </section>

      {/* Permanent Creator Personal Data & One-Time Dev Signature */}
      <section className={`${MOSHI_GLASS_PANEL} rounded-3xl p-5 sm:p-6 space-y-4`}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <ShieldCheck className="w-4 h-4 text-[var(--moshi-accent)] shrink-0" />
            <h2 className="text-sm font-semibold text-[var(--moshi-text)]">
              Creator Personal Data
            </h2>
          </div>
          <span className="text-[12px] text-[var(--moshi-subtle)]">
            Permanent · Read-only
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-[13px]">
          <div className="moshi-glass-subtle rounded-2xl px-4 py-3">
            <p className="text-[11px] text-[var(--moshi-subtle)]">Real name</p>
            <p className="text-[var(--moshi-text)] font-medium mt-0.5">
              {MOSHI_CREATOR_PROFILE.realName}
            </p>
          </div>
          <div className="moshi-glass-subtle rounded-2xl px-4 py-3">
            <p className="text-[11px] text-[var(--moshi-subtle)]">Creator handle</p>
            <p className="text-[var(--moshi-text)] font-medium mt-0.5">
              {MOSHI_CREATOR_PROFILE.handles.join(' / ')}
            </p>
          </div>
          <div className="moshi-glass-subtle rounded-2xl px-4 py-3">
            <p className="text-[11px] text-[var(--moshi-subtle)]">Email</p>
            <p className="text-[var(--moshi-text)] font-mono text-[12px] mt-0.5 break-all">
              {MOSHI_CREATOR_PROFILE.email}
            </p>
          </div>
          <div className="moshi-glass-subtle rounded-2xl px-4 py-3">
            <p className="text-[11px] text-[var(--moshi-subtle)]">Alternative names</p>
            <p className="text-[var(--moshi-text)] mt-0.5">
              {MOSHI_CREATOR_PROFILE.alternativeNames.join(', ')}
            </p>
          </div>
          <div className="moshi-glass-subtle rounded-2xl px-4 py-3">
            <p className="text-[11px] text-[var(--moshi-subtle)]">DOB / Age</p>
            <p className="text-[var(--moshi-text)] tabular-nums mt-0.5">
              {MOSHI_CREATOR_PROFILE.dateOfBirth} ({MOSHI_CREATOR_PROFILE.age})
            </p>
          </div>
          <div className="moshi-glass-subtle rounded-2xl px-4 py-3 flex flex-col justify-center">
            <p className="text-[11px] text-[var(--moshi-subtle)]">Dev signature</p>
            <p className="font-signature text-[28px] leading-tight text-[var(--moshi-accent)] mt-0.5 select-all">
              {MOSHI_CREATOR_PROFILE.devSignature}
            </p>
          </div>
        </div>
      </section>
    </div>
  );
};
