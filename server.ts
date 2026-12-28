import http from 'node:http';
import path from 'node:path';
import express, { type NextFunction, type Request, type Response } from 'express';
import { WebSocketServer, WebSocket } from 'ws';
import {
  Modality,
  ThinkingLevel,
  type LiveServerMessage,
  type Session,
} from '@google/genai';
import {
  AI_MODEL_CONFIG,
  ALLOWED_MODEL_OPTIONS,
  ALLOWED_PERSONALITIES,
  ALLOWED_VOICE_STYLES,
  ALLOWED_VOICES,
  buildMoshiSystemPrompt,
  extractReadableErrorMessage,
  formatFriendlyLiveError,
  getGeminiApiKey,
  getLiveAi,
  getUpstreamStatusCode,
  isTransientUpstreamError,
  sanitizeRecentHistory,
} from './server/aiConfig';
import {
  runMoshiChatWithTools,
  sanitizeDeviceState,
  sanitizeMemories,
  sanitizePrimeContacts,
} from './server/chatService';
import { planAutonomousTaskSteps } from './server/agentPlanner';
import { getModelProviderCatalog } from './server/modelProvider';
import { createRateLimiter } from './server/rateLimiter';
import { createDefaultToolRegistry } from './server/toolRegistry';
import { isValidOrbIntensity } from './src/memory/hiddenCapabilitiesMemory';
import type { ModelOption, PersonalityMode, VoiceStyle } from './src/types/moshi';

try {
  process.loadEnvFile?.();
} catch {
  // .env file is optional; environment variables may be injected externally
}

const PORT = 3000;
const HOST = '0.0.0.0';
const MAX_WS_PAYLOAD_BYTES = 256 * 1024;

async function startServer() {
  const app = express();
  const toolRegistry = createDefaultToolRegistry();
  const chatRateLimiter = createRateLimiter({
    windowMs: 60_000,
    maxRequests: 30,
  });

  app.use(express.json({ limit: '256kb' }));

  // Clean JSON parse error handler
  app.use((err: unknown, _req: Request, res: Response, next: NextFunction) => {
    if (err instanceof SyntaxError && 'body' in err) {
      res.status(400).json({
        error: 'Invalid JSON request body.',
        code: 'INVALID_JSON',
      });
      return;
    }
    if (
      typeof err === 'object' &&
      err !== null &&
      'type' in err &&
      (err as { type?: unknown }).type === 'entity.too.large'
    ) {
      res.status(413).json({
        error: 'Request payload is too large.',
        code: 'PAYLOAD_TOO_LARGE',
      });
      return;
    }
    next(err);
  });

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      hasApiKey: Boolean(getGeminiApiKey()),
      model: AI_MODEL_CONFIG.textModel,
      liveModel: AI_MODEL_CONFIG.liveModel,
      toolsCount: toolRegistry.getDeclarations().length,
    });
  });

  app.get('/api/tools', (_req, res) => {
    res.json({
      tools: toolRegistry.getPublicMetadata(),
    });
  });

  app.get('/api/providers', (_req, res) => {
    res.json({
      providers: getModelProviderCatalog(),
    });
  });

  app.post('/api/chat', chatRateLimiter.middleware, async (req, res) => {
    if (!getGeminiApiKey()) {
      res.status(503).json({
        error: 'Gemini API key is not configured in environment secrets.',
        code: 'MISSING_API_KEY',
      });
      return;
    }

    if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
      res.status(400).json({
        error: 'Request body must be a JSON object.',
        code: 'INVALID_BODY',
      });
      return;
    }

    const {
      message,
      userName = 'Sir',
      modelOption,
      voice = 'Leda',
      voiceStyle = 'default',
      personality = 'gf',
      preferredLanguage = 'hinglish',
      responseLength = 'concise',
      speechRate,
      orbIntensity,
      zenMode,
      soundEffects,
      reducedMotion,
      overlayEnabled,
      wakeWordEnabled,
      history = [],
      primeContacts = [],
      deviceState = {},
      memories = [],
    } = req.body as Record<string, unknown>;

    if (typeof message !== 'string' || !message.trim()) {
      res.status(400).json({
        error: 'Message text is required.',
        code: 'EMPTY_MESSAGE',
      });
      return;
    }

    if (message.trim().length > AI_MODEL_CONFIG.maxMessageChars) {
      res.status(400).json({
        error: `Message exceeds maximum length of ${AI_MODEL_CONFIG.maxMessageChars} characters.`,
        code: 'MESSAGE_TOO_LONG',
      });
      return;
    }

    const safePersonality: PersonalityMode = ALLOWED_PERSONALITIES.has(
      personality as PersonalityMode
    )
      ? (personality as PersonalityMode)
      : 'gf';

    try {
      const result = await runMoshiChatWithTools(
        {
          message: message.trim(),
          userName: typeof userName === 'string' ? userName.slice(0, 48) : 'Sir',
          modelOption: ALLOWED_MODEL_OPTIONS.has(modelOption as ModelOption)
            ? (modelOption as ModelOption)
            : undefined,
          voice:
            typeof voice === 'string' && ALLOWED_VOICES.has(voice)
              ? voice
              : 'Leda',
          voiceStyle: ALLOWED_VOICE_STYLES.has(voiceStyle as VoiceStyle)
            ? (voiceStyle as VoiceStyle)
            : 'default',
          personality: safePersonality,
          preferredLanguage:
            preferredLanguage === 'en' || preferredLanguage === 'hi' || preferredLanguage === 'hinglish'
              ? preferredLanguage
              : 'hinglish',
          responseLength:
            responseLength === 'concise' || responseLength === 'balanced' || responseLength === 'detailed'
              ? responseLength
              : 'concise',
          speechRate:
            typeof speechRate === 'number' && Number.isFinite(speechRate)
              ? Math.min(1.4, Math.max(0.7, speechRate))
              : undefined,
          orbIntensity: isValidOrbIntensity(orbIntensity) ? orbIntensity : undefined,
          zenMode: typeof zenMode === 'boolean' ? zenMode : undefined,
          soundEffects: typeof soundEffects === 'boolean' ? soundEffects : undefined,
          reducedMotion: typeof reducedMotion === 'boolean' ? reducedMotion : undefined,
          overlayEnabled: typeof overlayEnabled === 'boolean' ? overlayEnabled : undefined,
          wakeWordEnabled: typeof wakeWordEnabled === 'boolean' ? wakeWordEnabled : undefined,
          history,
          primeContacts: sanitizePrimeContacts(primeContacts),
          deviceState: sanitizeDeviceState(deviceState),
          memories: sanitizeMemories(memories),
        },
        toolRegistry
      );
      res.json(result);
    } catch (err: unknown) {
      const statusCode = getUpstreamStatusCode(err) ?? 500;
      const readableMsg = extractReadableErrorMessage(
        err,
        'Unable to process chat request right now.'
      );
      const isTimeout = readableMsg.toLowerCase().includes('timed out');
      const finalStatus = isTimeout
        ? 504
        : statusCode === 429 || statusCode === 503 || statusCode === 504
          ? statusCode
          : 500;
      console.error(`[MOSHI /api/chat] Request failed (${finalStatus}): ${readableMsg}`);

      let userError = 'Unable to process chat request right now.';
      let code = 'CHAT_FAILED';
      if (isTimeout) {
        userError = 'MOSHI took too long to respond. Please try again.';
        code = 'TIMEOUT';
      } else if (finalStatus === 429) {
        userError =
          'Gemini API rate or daily quota limit reached. Please try again later.';
        code = 'UPSTREAM_RATE_LIMIT';
      } else if (finalStatus === 503) {
        userError = readableMsg.toLowerCase().includes('not configured')
          ? readableMsg
          : 'Gemini is experiencing temporary high demand. Please try again in a moment.';
        code = 'SERVICE_UNAVAILABLE';
      }

      res.status(finalStatus).json({
        error: userError,
        code,
      });
    }
  });

  app.post('/api/tools/confirm', chatRateLimiter.middleware, async (req, res) => {
    if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
      res.status(400).json({
        error: 'Request body must be a JSON object.',
        code: 'INVALID_BODY',
      });
      return;
    }

    const {
      confirmationId,
      approved,
      primeContacts = [],
      deviceState = {},
      memories = [],
    } = req.body as Record<string, unknown>;

    if (typeof confirmationId !== 'string' || !confirmationId.trim()) {
      res.status(400).json({
        error: 'confirmationId is required.',
        code: 'INVALID_CONFIRMATION_ID',
      });
      return;
    }

    if (typeof approved !== 'boolean') {
      res.status(400).json({
        error: 'approved must be a boolean.',
        code: 'INVALID_APPROVAL',
      });
      return;
    }

    const outcome = await toolRegistry.resolveConfirmation(
      confirmationId.trim(),
      approved,
      {
        primeContacts: sanitizePrimeContacts(primeContacts),
        deviceState: sanitizeDeviceState(deviceState),
        memories: sanitizeMemories(memories),
      }
    );

    if (outcome.toolName === 'unknown' && outcome.status === 'failed') {
      res.status(404).json({
        ...outcome,
        error: outcome.message,
        code: 'CONFIRMATION_NOT_FOUND',
      });
      return;
    }

    res.json(outcome);
  });

  app.post('/api/agent/plan', chatRateLimiter.middleware, async (req, res) => {
    if (!getGeminiApiKey()) {
      res.status(503).json({
        error: 'Gemini API key is not configured in environment secrets.',
        code: 'MISSING_API_KEY',
      });
      return;
    }
    const goal =
      req.body && typeof req.body === 'object' && !Array.isArray(req.body)
        ? (req.body as { goal?: unknown }).goal
        : undefined;
    if (typeof goal !== 'string' || !goal.trim()) {
      res.status(400).json({
        error: 'A task goal is required.',
        code: 'EMPTY_GOAL',
      });
      return;
    }
    try {
      const plan = await planAutonomousTaskSteps(goal);
      res.json(plan);
    } catch (err: unknown) {
      const status = getUpstreamStatusCode(err) ?? 500;
      const message = extractReadableErrorMessage(
        err,
        'Unable to plan autonomous steps.'
      );
      res.status(status).json({ error: message, code: 'AGENT_PLAN_FAILED' });
    }
  });

  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws/live' });

  wss.on('connection', (clientWs: WebSocket) => {
    let liveSession: Session | null = null;
    let isClosing = false;
    let isSpeaking = false;
    let connectGeneration = 0;
    let speakingWatchdog: NodeJS.Timeout | null = null;
    const bufferedAudio: string[] = [];

    const heartbeatTimer = setInterval(() => {
      if (clientWs.readyState === WebSocket.OPEN) {
        try {
          clientWs.ping();
        } catch {
          // ignore ping failure on closing socket
        }
      }
    }, 20_000);

    const clearSpeakingWatchdog = () => {
      if (speakingWatchdog) {
        clearTimeout(speakingWatchdog);
        speakingWatchdog = null;
      }
    };

    const sendJson = (payload: Record<string, unknown>) => {
      if (clientWs.readyState === WebSocket.OPEN) {
        try {
          clientWs.send(JSON.stringify(payload));
        } catch {
          // ignore send errors on half-closed sockets
        }
      }
    };

    const closeSession = () => {
      connectGeneration += 1;
      clearSpeakingWatchdog();
      if (liveSession) {
        try {
          liveSession.close();
        } catch {
          // ignore close errors
        }
        liveSession = null;
      }
      bufferedAudio.length = 0;
      isSpeaking = false;
    };

    clientWs.on('message', async (rawData) => {
      try {
        const rawText = rawData.toString();
        if (Buffer.byteLength(rawText, 'utf8') > MAX_WS_PAYLOAD_BYTES) {
          sendJson({ type: 'error', message: 'WebSocket message exceeds size limit.' });
          return;
        }

        const msg = JSON.parse(rawText) as {
          type?: string;
          data?: string;
          text?: string;
          config?: {
            modelOption?: ModelOption;
            voice?: string;
            voiceStyle?: VoiceStyle;
            userName?: string;
            personality?: PersonalityMode;
            preferredLanguage?: 'en' | 'hi' | 'hinglish';
            responseLength?: 'concise' | 'balanced' | 'detailed';
            speechRate?: number;
            orbIntensity?: unknown;
            zenMode?: boolean;
            soundEffects?: boolean;
            reducedMotion?: boolean;
            overlayEnabled?: boolean;
            wakeWordEnabled?: boolean;
            memories?: unknown;
            recentHistory?: unknown;
          };
        };

        if (!msg || typeof msg !== 'object') {
          sendJson({ type: 'error', message: 'Invalid WebSocket payload.' });
          return;
        }

        if (msg.type === 'ping') {
          sendJson({ type: 'pong' });
          return;
        }

        if (msg.type === 'connect') {
          if (!getGeminiApiKey()) {
            sendJson({
              type: 'error',
              message: 'Gemini API key is not configured in environment secrets.',
            });
            return;
          }

          closeSession();
          const myGeneration = connectGeneration;

          const modelOption: ModelOption = ALLOWED_MODEL_OPTIONS.has(
            msg.config?.modelOption as ModelOption
          )
            ? (msg.config?.modelOption as ModelOption)
            : 'native_audio';
          const requestedVoice = msg.config?.voice ?? 'Leda';
          const voiceName = ALLOWED_VOICES.has(requestedVoice)
            ? requestedVoice
            : 'Leda';
          const voiceStyle: VoiceStyle = ALLOWED_VOICE_STYLES.has(
            msg.config?.voiceStyle as VoiceStyle
          )
            ? (msg.config?.voiceStyle as VoiceStyle)
            : 'default';
          const userName =
            typeof msg.config?.userName === 'string'
              ? msg.config.userName.slice(0, 48)
              : 'Sir';
          const personality: PersonalityMode = ALLOWED_PERSONALITIES.has(
            msg.config?.personality as PersonalityMode
          )
            ? (msg.config?.personality as PersonalityMode)
            : 'gf';

          const systemInstruction = buildMoshiSystemPrompt({
            userName,
            modelOption,
            voice: voiceName,
            voiceStyle,
            personality,
            preferredLanguage:
              msg.config?.preferredLanguage === 'en' ||
              msg.config?.preferredLanguage === 'hi' ||
              msg.config?.preferredLanguage === 'hinglish'
                ? msg.config.preferredLanguage
                : 'hinglish',
            responseLength:
              msg.config?.responseLength === 'concise' ||
              msg.config?.responseLength === 'balanced' ||
              msg.config?.responseLength === 'detailed'
                ? msg.config.responseLength
                : 'concise',
            speechRate:
              typeof msg.config?.speechRate === 'number' &&
              Number.isFinite(msg.config.speechRate)
                ? Math.min(1.4, Math.max(0.7, msg.config.speechRate))
                : undefined,
            orbIntensity: isValidOrbIntensity(msg.config?.orbIntensity)
              ? msg.config.orbIntensity
              : undefined,
            zenMode:
              typeof msg.config?.zenMode === 'boolean' ? msg.config.zenMode : undefined,
            soundEffects:
              typeof msg.config?.soundEffects === 'boolean'
                ? msg.config.soundEffects
                : undefined,
            reducedMotion:
              typeof msg.config?.reducedMotion === 'boolean'
                ? msg.config.reducedMotion
                : undefined,
            overlayEnabled:
              typeof msg.config?.overlayEnabled === 'boolean'
                ? msg.config.overlayEnabled
                : undefined,
            wakeWordEnabled:
              typeof msg.config?.wakeWordEnabled === 'boolean'
                ? msg.config.wakeWordEnabled
                : undefined,
            memories: sanitizeMemories(msg.config?.memories),
            recentHistory: sanitizeRecentHistory(msg.config?.recentHistory),
            mode: 'live_voice',
          });

          const thinkingLevel =
            modelOption === 'flash_live'
              ? ThinkingLevel.MINIMAL
              : modelOption === 'pro_audio'
                ? ThinkingLevel.LOW
                : undefined;

          const markSpeaking = () => {
            isSpeaking = true;
            clearSpeakingWatchdog();
            speakingWatchdog = setTimeout(() => {
              if (!isClosing && isSpeaking) {
                isSpeaking = false;
                sendJson({ type: 'turnComplete' });
              }
            }, 10_000);
          };
          const clearSpeaking = () => {
            isSpeaking = false;
            clearSpeakingWatchdog();
          };

          const connectLive = () =>
            getLiveAi().live.connect({
              model: AI_MODEL_CONFIG.liveModel,
              config: {
                responseModalities: [Modality.AUDIO],
                speechConfig: {
                  voiceConfig: {
                    prebuiltVoiceConfig: { voiceName },
                  },
                  ...(voiceStyle === 'japanese_girl' || voiceStyle === 'vtuber'
                    ? { languageCode: 'en-US' }
                    : {}),
                },
                systemInstruction,
                outputAudioTranscription: {},
                inputAudioTranscription: {},
                ...(thinkingLevel ? { thinkingConfig: { thinkingLevel } } : {}),
              },
              callbacks: {
                onmessage: (message: LiveServerMessage) => {
                  if (isClosing || myGeneration !== connectGeneration) return;

                  const content = message.serverContent;
                  if (content?.modelTurn?.parts) {
                    for (const part of content.modelTurn.parts) {
                      if (part.inlineData?.data) {
                        markSpeaking();
                        sendJson({ type: 'audio', data: part.inlineData.data });
                      }
                    }
                  }

                  if (content?.outputTranscription?.text) {
                    sendJson({
                      type: 'outputTranscript',
                      text: content.outputTranscription.text,
                    });
                  }

                  if (content?.inputTranscription?.text) {
                    sendJson({
                      type: 'inputTranscript',
                      text: content.inputTranscription.text,
                    });
                  }

                  if (content?.interrupted) {
                    clearSpeaking();
                    sendJson({ type: 'interrupted' });
                  }

                  if (content?.turnComplete) {
                    clearSpeaking();
                    sendJson({ type: 'turnComplete' });
                  }
                },
                onerror: (err: ErrorEvent) => {
                  if (isClosing || myGeneration !== connectGeneration) return;
                  clearSpeaking();
                  const readable = extractReadableErrorMessage(
                    err?.message,
                    'Gemini Live connection error'
                  );
                  console.error('[MOSHI Live] Upstream error:', readable);
                  sendJson({ type: 'error', message: formatFriendlyLiveError(readable) });
                },
                onclose: (event: CloseEvent) => {
                  if (myGeneration !== connectGeneration) return;
                  liveSession = null;
                  clearSpeaking();
                  if (!isClosing) {
                    const code = event?.code ?? 1000;
                    const rawReason = (event?.reason || '').trim();
                    const friendlyReason =
                      code === 1000 && !rawReason
                        ? 'Session closed'
                        : formatFriendlyLiveError(rawReason, code);
                    sendJson({
                      type: 'closed',
                      code,
                      reason: friendlyReason,
                    });
                  }
                },
              },
            });

          try {
            let session;
            try {
              session = await connectLive();
            } catch (firstErr: unknown) {
              if (
                !isClosing &&
                myGeneration === connectGeneration &&
                isTransientUpstreamError(firstErr)
              ) {
                await new Promise((r) => setTimeout(r, 450));
                session = await connectLive();
              } else {
                throw firstErr;
              }
            }

            if (isClosing || myGeneration !== connectGeneration) {
              clearSpeakingWatchdog();
              try {
                session.close();
              } catch {
                // ignore stale close error
              }
              return;
            }

            liveSession = session;
            sendJson({ type: 'setupComplete' });

            for (const chunk of bufferedAudio) {
              if (isClosing || myGeneration !== connectGeneration || isSpeaking) break;
              try {
                session.sendRealtimeInput({
                  audio: { data: chunk, mimeType: 'audio/pcm;rate=16000' },
                });
              } catch {
                break;
              }
            }
            bufferedAudio.length = 0;
          } catch (err: unknown) {
            if (isClosing || myGeneration !== connectGeneration) return;
            clearSpeaking();
            const readable = extractReadableErrorMessage(
              err,
              'Failed to connect to Gemini Live'
            );
            const friendly = formatFriendlyLiveError(readable, getUpstreamStatusCode(err));
            console.error('[MOSHI Live] Connect failed:', readable);
            sendJson({ type: 'error', message: friendly });
          }
          return;
        }

        if (msg.type === 'audio' && typeof msg.data === 'string') {
          if (!liveSession) {
            bufferedAudio.push(msg.data);
            if (bufferedAudio.length > 50) bufferedAudio.shift();
            return;
          }
          if (isSpeaking) return;
          try {
            liveSession.sendRealtimeInput({
              audio: { data: msg.data, mimeType: 'audio/pcm;rate=16000' },
            });
          } catch {
            sendJson({ type: 'error', message: 'Failed to forward audio stream.' });
          }
          return;
        }

        if (msg.type === 'text' && typeof msg.text === 'string' && msg.text.trim()) {
          if (!liveSession) return;
          const cleanText = msg.text.trim().slice(0, AI_MODEL_CONFIG.maxMessageChars);
          try {
            liveSession.sendClientContent({
              turns: [{ role: 'user', parts: [{ text: cleanText }] }],
              turnComplete: true,
            });
          } catch {
            sendJson({ type: 'error', message: 'Failed to send text turn.' });
          }
          return;
        }

        if (msg.type === 'interrupt') {
          const wasSpeaking = isSpeaking;
          isSpeaking = false;
          clearSpeakingWatchdog();
          if (wasSpeaking && liveSession) {
            try {
              liveSession.sendClientContent({
                turnComplete: true,
              });
            } catch {
              // ignore interrupt error if session already closing
            }
          }
          sendJson({ type: 'interrupted' });
          return;
        }

        if (msg.type === 'disconnect') {
          closeSession();
          sendJson({ type: 'closed', code: 1000, reason: 'Disconnected by user' });
        }
      } catch {
        sendJson({ type: 'error', message: 'Malformed WebSocket message.' });
      }
    });

    clientWs.on('close', () => {
      isClosing = true;
      clearInterval(heartbeatTimer);
      closeSession();
    });
  });

  if (process.env.NODE_ENV === 'production') {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false, allowedHosts: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  server.listen(PORT, HOST, () => {
    console.log(`MOSHI server listening on http://${HOST}:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start MOSHI server:', err);
  process.exit(1);
});
