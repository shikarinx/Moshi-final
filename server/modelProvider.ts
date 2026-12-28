import { AI_MODEL_CONFIG, getGeminiApiKey } from './aiConfig';

export type ModelProviderId = 'google_gemini' | 'openai_compatible' | 'local_offline';

export interface ModelProviderInfo {
  id: ModelProviderId;
  label: string;
  configured: boolean;
  requiresInternet: boolean;
  capabilities: {
    textChat: boolean;
    liveVoice: boolean;
    toolCalling: boolean;
    offlineCommands: boolean;
  };
  defaultTextModel: string;
  notes: string;
}

export interface OpenAiCompatibleChatParams {
  systemPrompt: string;
  userMessage: string;
  history?: Array<{ role: 'user' | 'assistant'; text: string }>;
  timeoutMs?: number;
}

function getOpenAiCompatibleConfig() {
  const baseUrl = (process.env.OPENAI_COMPATIBLE_BASE_URL ?? '').trim().replace(/\/+$/, '');
  const apiKey = (process.env.OPENAI_COMPATIBLE_API_KEY ?? '').trim();
  const model = (process.env.OPENAI_COMPATIBLE_MODEL ?? 'gpt-4o-mini').trim();
  return { baseUrl, apiKey, model };
}

/**
 * Returns honest, secret-free status for every supported AI provider backend.
 */
export function getModelProviderCatalog(): ModelProviderInfo[] {
  const hasGemini = Boolean(getGeminiApiKey());
  const openAiCfg = getOpenAiCompatibleConfig();
  const hasOpenAiCompatible = Boolean(openAiCfg.baseUrl && openAiCfg.apiKey);

  return [
    {
      id: 'google_gemini',
      label: 'Google Gemini',
      configured: hasGemini,
      requiresInternet: true,
      capabilities: {
        textChat: true,
        liveVoice: true,
        toolCalling: true,
        offlineCommands: false,
      },
      defaultTextModel: AI_MODEL_CONFIG.textModel,
      notes: hasGemini
        ? 'Configured on server via environment key (never sent to frontend).'
        : 'Set GEMINI_API_KEY on server (or enter key in Android native Settings).',
    },
    {
      id: 'openai_compatible',
      label: 'OpenAI-Compatible API',
      configured: hasOpenAiCompatible,
      requiresInternet: true,
      capabilities: {
        textChat: true,
        liveVoice: false,
        toolCalling: false,
        offlineCommands: false,
      },
      defaultTextModel: openAiCfg.model,
      notes: hasOpenAiCompatible
        ? `Configured on server (${openAiCfg.model}).`
        : 'Optional: set OPENAI_COMPATIBLE_BASE_URL and OPENAI_COMPATIBLE_API_KEY on server.',
    },
    {
      id: 'local_offline',
      label: 'On-Device Rule & Tool Engine',
      configured: true,
      requiresInternet: false,
      capabilities: {
        textChat: false,
        liveVoice: false,
        toolCalling: true,
        offlineCommands: true,
      },
      defaultTextModel: 'local-hinglish-v1',
      notes: 'Runs locally without internet: calculator, note organizer, task planner, and Hinglish app commands.',
    },
  ];
}

/**
 * Calls a server-configured OpenAI-compatible chat completions endpoint.
 * Never logs or exposes API keys or message contents.
 */
export async function invokeOpenAiCompatibleChat(
  params: OpenAiCompatibleChatParams
): Promise<{ text: string; model: string }> {
  const { baseUrl, apiKey, model } = getOpenAiCompatibleConfig();
  if (!baseUrl || !apiKey) {
    throw new Error('OpenAI-compatible provider is not configured on the server.');
  }
  let parsedUrl: URL;
  try {
    parsedUrl = new URL(`${baseUrl}/chat/completions`);
  } catch {
    throw new Error('OPENAI_COMPATIBLE_BASE_URL is not a valid URL.');
  }
  if (parsedUrl.protocol !== 'https:' && parsedUrl.hostname !== 'localhost' && parsedUrl.hostname !== '127.0.0.1') {
    throw new Error('OPENAI_COMPATIBLE_BASE_URL must use https:// (except localhost).');
  }

  const messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }> = [
    { role: 'system', content: params.systemPrompt.slice(0, 8000) },
    ...(params.history ?? []).slice(-12).map((turn) => ({
      role: turn.role,
      content: turn.text.slice(0, 2000),
    })),
    { role: 'user', content: params.userMessage.slice(0, 4000) },
  ];

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), params.timeoutMs ?? 25_000);
  try {
    const resp = await fetch(parsedUrl.toString(), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({ model, messages, temperature: 0.4 }),
      signal: controller.signal,
    });
    if (!resp.ok) {
      throw new Error(`Provider returned HTTP ${resp.status}.`);
    }
    const data = (await resp.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const text = (data.choices?.[0]?.message?.content ?? '').trim();
    if (!text) {
      throw new Error('Provider returned an empty response.');
    }
    return { text, model };
  } finally {
    clearTimeout(timeout);
  }
}
