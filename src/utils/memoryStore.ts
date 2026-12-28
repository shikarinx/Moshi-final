import type {
  MemoryCategory,
  MemoryEntry,
  MemoryStoreInterface,
} from '../types/moshi';

const MEMORY_STORAGE_KEY = 'moshi_memories_v1';
const MAX_MEMORIES = 100;

export const VALID_MEMORY_CATEGORIES = new Set<MemoryCategory>([
  'preference',
  'fact',
  'contact_note',
  'routine',
  'goal',
  'decision',
  'episodic',
  'procedural',
  'working',
]);

const SECRET_VALUE_PATTERNS: RegExp[] = [
  /\bAIza[0-9A-Za-z_-]{20,}\b/,
  /\bsk-[0-9A-Za-z_-]{16,}\b/,
  /\bghp_[0-9A-Za-z]{20,}\b/,
  /\bglpat-[0-9A-Za-z_-]{20,}\b/,
  /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/i,
  /\bbearer\s+[A-Za-z0-9._-]{20,}\b/i,
  /\b(?:\d[ -]?){13,19}\b/,
  /(?:^|[^a-z0-9])(password|passcode|api[ _-]?key|secret[ _-]?key|access[ _-]?token|auth[ _-]?token|cvv|cvc|mpin|tpin|pin|otp)(?=$|[^a-z0-9])\s*[:=]\s*\S+/i,
];

const SECRET_KEY_PATTERN =
  /(?:^|[^a-z0-9])(password|passcode|api[ _-]?key|secret|private[ _-]?key|access[ _-]?token|auth[ _-]?token|cvv|cvc|mpin|tpin|pin|otp)(?:$|[^a-z0-9])/i;

function normalizeText(value: unknown, maxLen: number): string {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLen);
}

/**
 * Blocks credentials, API keys, passwords, OTPs, CVVs, private keys,
 * and raw card numbers from ever being stored in ordinary memory.
 */
export function isSensitiveMemoryContent(key: string, value: string): boolean {
  const combined = `${key}: ${value}`;
  if (SECRET_KEY_PATTERN.test(key)) return true;
  return SECRET_VALUE_PATTERNS.some((pattern) => {
    const match = combined.match(pattern);
    if (!match) return false;
    if (pattern.source === '\\b(?:\\d[ -]?){13,19}\\b') {
      const digits = match[0].replace(/\D/g, '');
      return digits.length >= 13 && digits.length <= 19;
    }
    return true;
  });
}

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^a-z0-9\u0900-\u097f]+/i)
    .filter((t) => t.length >= 2);
}

/**
 * Detects an existing entry whose value contradicts/updates the candidate memory.
 */
export function findMemoryConflict(
  existing: MemoryEntry[],
  candidate: { key: string; value: string; category?: MemoryCategory }
): MemoryEntry | null {
  const normKey = candidate.key.trim().toLowerCase();
  const normVal = candidate.value.trim().toLowerCase();
  if (!normKey || !normVal) return null;

  const exact = existing.find((e) => e.key.trim().toLowerCase() === normKey);
  if (exact && exact.value.trim().toLowerCase() !== normVal) {
    return exact;
  }

  const candidateKeyTokens = new Set(tokenize(normKey));
  if (candidateKeyTokens.size === 0) return null;
  for (const entry of existing) {
    const entryKeyTokens = tokenize(entry.key);
    if (entryKeyTokens.length === 0) continue;
    const overlap = entryKeyTokens.filter((t) => candidateKeyTokens.has(t)).length;
    const ratio = overlap / Math.max(candidateKeyTokens.size, entryKeyTokens.length);
    if (ratio >= 0.75 && entry.value.trim().toLowerCase() !== normVal) {
      return entry;
    }
  }
  return null;
}

/**
 * Scores saved memories against a query by key, value, category, and recency.
 */
export function retrieveRelevantMemories(
  entries: MemoryEntry[],
  query: string,
  limit = 12
): MemoryEntry[] {
  const safeLimit = Math.max(1, Math.min(50, limit));
  const sorted = [...entries].sort((a, b) => b.updatedAt - a.updatedAt);
  const tokens = tokenize(query);
  if (tokens.length === 0) return sorted.slice(0, safeLimit);

  const scored = sorted
    .map((entry, idx) => {
      const keyLower = entry.key.toLowerCase();
      const valLower = entry.value.toLowerCase();
      const catLower = entry.category.toLowerCase();
      let score = 0;
      for (const tok of tokens) {
        if (keyLower.includes(tok)) score += 4;
        if (valLower.includes(tok)) score += 2;
        if (catLower.includes(tok)) score += 1;
      }
      if (score > 0 && entry.category !== 'working') score += 0.5;
      // Slight recency tie-breaker
      score += Math.max(0, 0.25 - idx * 0.002);
      return { entry, score, matched: score >= 1 };
    })
    .filter((item) => item.matched)
    .sort((a, b) => b.score - a.score);

  return scored.slice(0, safeLimit).map((item) => item.entry);
}

export function exportMemoriesJson(entries: MemoryEntry[]): string {
  return JSON.stringify(
    {
      version: 1,
      exportedAt: new Date().toISOString(),
      memories: entries.map((e) => ({
        id: e.id,
        key: e.key,
        value: e.value,
        category: e.category,
        source: e.source,
        createdAt: e.createdAt,
        updatedAt: e.updatedAt,
      })),
    },
    null,
    2
  );
}

function normalizeEntry(raw: unknown): MemoryEntry | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Partial<MemoryEntry>;
  const id = normalizeText(r.id, 80);
  const key = normalizeText(r.key, 80);
  const value = normalizeText(r.value, 400);
  if (!id || !key || !value) return null;

  const category = VALID_MEMORY_CATEGORIES.has(r.category as MemoryCategory)
    ? (r.category as MemoryCategory)
    : 'fact';
  const source = r.source === 'assistant' ? 'assistant' : 'user';
  const createdAt =
    typeof r.createdAt === 'number' && Number.isFinite(r.createdAt)
      ? r.createdAt
      : Date.now();
  const updatedAt =
    typeof r.updatedAt === 'number' && Number.isFinite(r.updatedAt)
      ? r.updatedAt
      : createdAt;

  return { id, key, value, category, source, createdAt, updatedAt };
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export function createMemoryStore(storage?: StorageLike | null): MemoryStoreInterface {
  const resolveStorage = (): StorageLike | null => {
    if (storage !== undefined) return storage;
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
    return null;
  };

  const readList = (): MemoryEntry[] => {
    const store = resolveStorage();
    if (!store) return [];
    try {
      const raw = store.getItem(MEMORY_STORAGE_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw) as unknown;
      if (!Array.isArray(parsed)) return [];
      const clean: MemoryEntry[] = [];
      const seenKeys = new Set<string>();
      for (const item of parsed) {
        const entry = normalizeEntry(item);
        if (!entry) continue;
        const normKey = entry.key.toLowerCase();
        if (seenKeys.has(normKey)) continue;
        seenKeys.add(normKey);
        clean.push(entry);
        if (clean.length >= MAX_MEMORIES) break;
      }
      return clean;
    } catch {
      return [];
    }
  };

  const writeList = (entries: MemoryEntry[]): void => {
    const store = resolveStorage();
    if (!store) return;
    try {
      store.setItem(
        MEMORY_STORAGE_KEY,
        JSON.stringify(entries.slice(0, MAX_MEMORIES))
      );
    } catch (err) {
      console.error('[MOSHI memoryStore] Failed to save memories:', err);
    }
  };

  return {
    getAll() {
      return readList().sort((a, b) => b.updatedAt - a.updatedAt);
    },

    search(query: string) {
      const q = query.trim().toLowerCase();
      const all = readList().sort((a, b) => b.updatedAt - a.updatedAt);
      if (!q) return all;
      const tokens = q.split(/\s+/).filter(Boolean);
      return all.filter((entry) => {
        const haystack = `${entry.key} ${entry.value} ${entry.category}`.toLowerCase();
        return tokens.some((tok) => haystack.includes(tok));
      });
    },

    retrieveRelevant(query: string, limit = 12) {
      return retrieveRelevantMemories(readList(), query, limit);
    },

    findConflict(candidate) {
      return findMemoryConflict(readList(), candidate);
    },

    upsert(input) {
      const key = normalizeText(input.key, 80);
      const value = normalizeText(input.value, 400);
      if (!key || !value) {
        throw new Error('Memory key and value are required.');
      }
      if (isSensitiveMemoryContent(key, value)) {
        throw new Error(
          'Passwords, API keys, OTPs, and card numbers cannot be stored in ordinary memory.'
        );
      }

      const category = VALID_MEMORY_CATEGORIES.has(input.category as MemoryCategory)
        ? (input.category as MemoryCategory)
        : 'fact';
      const source = input.source === 'assistant' ? 'assistant' : 'user';
      const now = Date.now();
      const list = readList();
      const idx = list.findIndex((e) => e.key.toLowerCase() === key.toLowerCase());

      if (idx >= 0) {
        const updated: MemoryEntry = {
          ...list[idx],
          key,
          value,
          category,
          source,
          updatedAt: now,
        };
        list[idx] = updated;
        writeList(list);
        return updated;
      }

      const created: MemoryEntry = {
        id: `mem-${now}-${Math.random().toString(36).slice(2, 7)}`,
        key,
        value,
        category,
        source,
        createdAt: now,
        updatedAt: now,
      };
      const next = [created, ...list].slice(0, MAX_MEMORIES);
      writeList(next);
      return created;
    },

    update(id, patch) {
      const list = readList();
      const idx = list.findIndex((e) => e.id === id);
      if (idx < 0) return null;

      const current = list[idx];
      const nextKey =
        patch.key !== undefined ? normalizeText(patch.key, 80) : current.key;
      const nextValue =
        patch.value !== undefined ? normalizeText(patch.value, 400) : current.value;
      if (!nextKey || !nextValue) return null;
      if (isSensitiveMemoryContent(nextKey, nextValue)) return null;

      const nextCategory =
        patch.category && VALID_MEMORY_CATEGORIES.has(patch.category)
          ? patch.category
          : current.category;

      const updated: MemoryEntry = {
        ...current,
        key: nextKey,
        value: nextValue,
        category: nextCategory,
        updatedAt: Date.now(),
      };
      list[idx] = updated;
      writeList(list);
      return updated;
    },

    remove(id) {
      const list = readList();
      const next = list.filter((e) => e.id !== id);
      if (next.length === list.length) return false;
      writeList(next);
      return true;
    },

    clearAll() {
      const store = resolveStorage();
      if (!store) return;
      try {
        store.removeItem(MEMORY_STORAGE_KEY);
      } catch {
        writeList([]);
      }
    },

    exportJson() {
      return exportMemoriesJson(readList().sort((a, b) => b.updatedAt - a.updatedAt));
    },

    importJson(rawJson: string) {
      let parsed: unknown;
      try {
        parsed = JSON.parse(rawJson);
      } catch {
        return { imported: 0, skippedSecrets: 0, skippedInvalid: 1 };
      }
      const list = Array.isArray(parsed)
        ? parsed
        : parsed && typeof parsed === 'object' && Array.isArray((parsed as { memories?: unknown }).memories)
          ? (parsed as { memories: unknown[] }).memories
          : null;
      if (!list) {
        return { imported: 0, skippedSecrets: 0, skippedInvalid: 1 };
      }

      const current = readList();
      const byKey = new Map(current.map((e) => [e.key.toLowerCase(), e]));
      let imported = 0;
      let skippedSecrets = 0;
      let skippedInvalid = 0;

      for (const item of list.slice(0, MAX_MEMORIES)) {
        if (!item || typeof item !== 'object') {
          skippedInvalid++;
          continue;
        }
        const r = item as Partial<MemoryEntry>;
        const key = normalizeText(r.key, 80);
        const value = normalizeText(r.value, 400);
        if (!key || !value) {
          skippedInvalid++;
          continue;
        }
        if (isSensitiveMemoryContent(key, value)) {
          skippedSecrets++;
          continue;
        }
        const now = Date.now();
        const category = VALID_MEMORY_CATEGORIES.has(r.category as MemoryCategory)
          ? (r.category as MemoryCategory)
          : 'fact';
        const source = r.source === 'assistant' ? 'assistant' : 'user';
        const existing = byKey.get(key.toLowerCase());
        byKey.set(key.toLowerCase(), {
          id: existing?.id || normalizeText(r.id, 80) || `mem-${now}-${Math.random().toString(36).slice(2, 7)}`,
          key,
          value,
          category,
          source,
          createdAt: existing?.createdAt || (typeof r.createdAt === 'number' ? r.createdAt : now),
          updatedAt: now,
        });
        imported++;
      }

      const next = Array.from(byKey.values())
        .sort((a, b) => b.updatedAt - a.updatedAt)
        .slice(0, MAX_MEMORIES);
      writeList(next);
      return { imported, skippedSecrets, skippedInvalid };
    },
  };
}

export const memoryStore = createMemoryStore();
