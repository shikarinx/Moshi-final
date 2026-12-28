import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createMemoryStore,
  exportMemoriesJson,
  findMemoryConflict,
  isSensitiveMemoryContent,
  retrieveRelevantMemories,
  VALID_MEMORY_CATEGORIES,
  type StorageLike,
} from '../src/utils/memoryStore';
import {
  createDefaultToolRegistry,
  evaluateSafeMath,
  type ToolExecutionContext,
} from '../server/toolRegistry';
import { getModelProviderCatalog } from '../server/modelProvider';
import type { MemoryCategory } from '../src/types/moshi';

function createMockStorage(): StorageLike {
  const data = new Map<string, string>();
  return {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => {
      data.set(key, value);
    },
    removeItem: (key) => {
      data.delete(key);
    },
  };
}

function createEmptyContext(): ToolExecutionContext {
  return {
    primeContacts: [],
    deviceState: {
      activeApp: null,
      volume: 50,
      flashlightOn: false,
      wifiOn: true,
      bluetoothOn: false,
    },
    memories: [],
  };
}

test('memoryStore supports all 9 MOSHI 4.0 memory layers', () => {
  const store = createMemoryStore(createMockStorage());
  const layers: MemoryCategory[] = [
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

  assert.equal(VALID_MEMORY_CATEGORIES.size, 9);
  for (const category of layers) {
    const entry = store.upsert({
      key: `sample_${category}`,
      value: `value for ${category}`,
      category,
      source: 'user',
    });
    assert.equal(entry.category, category);
  }

  const all = store.getAll();
  assert.equal(all.length, 9);
  for (const category of layers) {
    assert.ok(all.some((m) => m.category === category));
  }
});

test('isSensitiveMemoryContent and memoryStore block secrets and card numbers', () => {
  const store = createMemoryStore(createMockStorage());
  const blockedSamples: Array<[string, string]> = [
    ['gemini_key', 'AIzaSyD1234567890abcdefghijk'],
    ['openai_key', 'sk-1234567890abcdefghijklmnop'],
    ['github_token', 'ghp_1234567890abcdefghijklmnop'],
    ['my_password', 'supersecret123'],
    ['otp_code', '482910'],
    ['card_cvv', '782'],
    ['private_key', '-----BEGIN RSA PRIVATE KEY-----'],
    ['visa_card', '4111 2222 3333 4444'],
    ['auth_header', 'Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9'],
  ];

  for (const [key, value] of blockedSamples) {
    assert.equal(
      isSensitiveMemoryContent(key, value),
      true,
      `Expected sensitive block for ${key}`
    );
    assert.throws(() =>
      store.upsert({ key, value, category: 'fact', source: 'user' })
    );
  }

  const safe = store.upsert({
    key: 'favorite_tea',
    value: 'Masala chai with ginger',
    category: 'preference',
    source: 'user',
  });
  assert.equal(store.update(safe.id, { value: 'password: mysecretvalue' }), null);
  assert.equal(store.getAll().length, 1);
  assert.equal(store.getAll()[0].value, 'Masala chai with ginger');
});

test('findMemoryConflict catches exact-key and high-overlap contradictions', () => {
  const store = createMemoryStore(createMockStorage());
  store.upsert({
    key: 'wake_up_time',
    value: '6:30 AM',
    category: 'routine',
    source: 'user',
  });
  const all = store.getAll();

  const exactConflict = findMemoryConflict(all, {
    key: 'wake_up_time',
    value: '8:00 AM',
  });
  assert.ok(exactConflict);
  assert.equal(exactConflict.value, '6:30 AM');

  const noConflict = findMemoryConflict(all, {
    key: 'wake_up_time',
    value: '6:30 AM',
  });
  assert.equal(noConflict, null);

  const overlapConflict = findMemoryConflict(all, {
    key: 'wake_up_time',
    value: '7:15 AM',
    category: 'routine',
  });
  assert.ok(overlapConflict);
});

test('retrieveRelevantMemories ranks key matches ahead of value matches', () => {
  const store = createMemoryStore(createMockStorage());
  store.upsert({
    key: 'evening_habit',
    value: 'I drink coffee after work',
    category: 'routine',
    source: 'user',
  });
  store.upsert({
    key: 'coffee_order',
    value: 'Iced americano without sugar',
    category: 'preference',
    source: 'user',
  });
  const all = store.getAll();

  const ranked = retrieveRelevantMemories(all, 'coffee', 5);
  assert.equal(ranked.length, 2);
  assert.equal(ranked[0].key, 'coffee_order');
  assert.equal(ranked[1].key, 'evening_habit');

  const fallback = retrieveRelevantMemories(all, '', 1);
  assert.equal(fallback.length, 1);
});

test('exportJson and importJson round-trip safely while filtering secrets and invalid items', () => {
  const sourceStore = createMemoryStore(createMockStorage());
  sourceStore.upsert({
    key: 'exam_goal',
    value: 'Finish DSA revision by Friday',
    category: 'goal',
    source: 'user',
  });
  const exported = sourceStore.exportJson?.() ?? exportMemoriesJson(sourceStore.getAll());
  const parsed = JSON.parse(exported) as { version: number; memories: unknown[] };
  assert.equal(parsed.version, 1);
  assert.equal(parsed.memories.length, 1);

  const targetStore = createMemoryStore(createMockStorage());
  const mixedPayload = JSON.stringify({
    version: 1,
    memories: [
      { key: 'exam_goal', value: 'Finish DSA revision by Friday', category: 'goal', source: 'user' },
      { key: 'api_key', value: 'AIzaSyD1234567890abcdefghijk', category: 'fact', source: 'user' },
      { key: 'empty_value', value: '', category: 'fact', source: 'user' },
      'not-an-object',
    ],
  });
  const result = targetStore.importJson?.(mixedPayload);
  assert.deepEqual(result, { imported: 1, skippedSecrets: 1, skippedInvalid: 2 });
  assert.equal(targetStore.getAll().length, 1);
  assert.equal(targetStore.getAll()[0].category, 'goal');
});

test('evaluateSafeMath and calculate_expression safely evaluate arithmetic and reject injections', async () => {
  assert.deepEqual(evaluateSafeMath('(120 * 1.5) - 30 / 2'), { ok: true, value: 165 });
  assert.deepEqual(evaluateSafeMath('2^3^2'), { ok: true, value: 512 });
  assert.deepEqual(evaluateSafeMath('17 % 5'), { ok: true, value: 2 });
  assert.deepEqual(evaluateSafeMath('(-2)^2'), { ok: true, value: 4 });
  assert.equal(evaluateSafeMath('10 / 0').ok, false);
  assert.equal(evaluateSafeMath('((1+2)').ok, false);

  const registry = createDefaultToolRegistry();
  const ctx = createEmptyContext();

  const good = await registry.invoke('calculate_expression', { expression: '(10 + 5) * 4' }, ctx);
  assert.equal(good.status, 'executed');
  assert.equal(good.data?.formatted, '60');

  const rejected = await registry.invoke(
    'calculate_expression',
    { expression: 'process.exit(1)' },
    ctx
  );
  assert.equal(rejected.status, 'failed');
});

test('organize_notes deduplicates and groups tasks, links, questions, and notes into Markdown', async () => {
  const registry = createDefaultToolRegistry();
  const res = await registry.invoke(
    'organize_notes',
    {
      title: 'Weekend Sprint',
      items: [
        'todo: Fix login edge case',
        'TODO: Fix login edge case',
        'https://example.com/docs',
        'Should we add offline mode?',
        'Keep the UI minimal',
      ],
    },
    createEmptyContext()
  );

  assert.equal(res.status, 'executed');
  assert.equal(res.data?.uniqueCount, 4);
  const markdown = String(res.data?.markdown ?? '');
  assert.ok(markdown.includes('# Weekend Sprint'));
  assert.ok(markdown.includes('## Tasks'));
  assert.ok(markdown.includes('- [ ] Fix login edge case'));
  assert.ok(markdown.includes('## Links'));
  assert.ok(markdown.includes('## Questions'));
  assert.ok(markdown.includes('## Notes'));
});

test('draft_task_plan assigns risk tiers and confirmation flags accurately', async () => {
  const registry = createDefaultToolRegistry();
  const ctx = createEmptyContext();

  const risky = await registry.invoke(
    'draft_task_plan',
    { goal: 'Send a WhatsApp message to Rahul and buy snacks' },
    ctx
  );
  assert.equal(risky.status, 'executed');
  assert.equal(risky.data?.overallRisk, 'high');
  const riskySteps = risky.data?.steps as Array<{ requiresConfirmation: boolean }>;
  assert.ok(riskySteps.some((s) => s.requiresConfirmation));

  const safe = await registry.invoke(
    'draft_task_plan',
    { goal: 'Research and compare the best TypeScript courses' },
    ctx
  );
  assert.equal(safe.status, 'executed');
  assert.equal(safe.data?.overallRisk, 'low');
  const safeSteps = safe.data?.steps as Array<{ requiresConfirmation: boolean }>;
  assert.ok(safeSteps.every((s) => !s.requiresConfirmation));
});

test('ToolRegistry exposes riskLevel metadata and remember_user_fact enforces new layers and secret blocking', async () => {
  const registry = createDefaultToolRegistry();
  const metadata = registry.getPublicMetadata();
  assert.ok(metadata.length >= 16);
  for (const tool of metadata) {
    assert.ok(['low', 'medium', 'high'].includes(tool.riskLevel));
  }
  const calcMeta = metadata.find((t) => t.name === 'calculate_expression');
  const rememberMeta = metadata.find((t) => t.name === 'remember_user_fact');
  const callMeta = metadata.find((t) => t.name === 'initiate_phone_call');
  assert.equal(calcMeta?.riskLevel, 'low');
  assert.equal(rememberMeta?.riskLevel, 'medium');
  assert.equal(callMeta?.riskLevel, 'high');

  const ctx = createEmptyContext();
  const okRes = await registry.invoke(
    'remember_user_fact',
    { key: 'sprint_goal', value: 'Ship MOSHI 4.0 safely', category: 'goal' },
    ctx
  );
  assert.equal(okRes.status, 'executed');
  assert.equal(okRes.memoryPatches?.[0]?.action, 'upsert');

  const secretRes = await registry.invoke(
    'remember_user_fact',
    { key: 'bank_pin', value: '1234', category: 'fact' },
    ctx
  );
  assert.equal(secretRes.status, 'failed');
});

test('getModelProviderCatalog returns honest secret-free provider entries', () => {
  const prevOpenAi = process.env.OPENAI_COMPATIBLE_API_KEY;
  process.env.OPENAI_COMPATIBLE_API_KEY = 'sk-test-secret-should-never-leak';
  try {
    const catalog = getModelProviderCatalog();
    const ids = catalog.map((p) => p.id);
    assert.deepEqual(ids, ['google_gemini', 'openai_compatible', 'local_offline']);
    const serialized = JSON.stringify(catalog);
    assert.equal(serialized.includes('sk-test-secret-should-never-leak'), false);
    const offline = catalog.find((p) => p.id === 'local_offline');
    assert.equal(offline?.configured, true);
    assert.equal(offline?.requiresInternet, false);
  } finally {
    if (prevOpenAi === undefined) {
      delete process.env.OPENAI_COMPATIBLE_API_KEY;
    } else {
      process.env.OPENAI_COMPATIBLE_API_KEY = prevOpenAi;
    }
  }
});
