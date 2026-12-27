import type {
  MemoryEntry,
  ModelOption,
  OrbIntensity,
  PersonalityMode,
  PreferredLanguage,
  ResponseLength,
  VoiceName,
  VoiceStyle,
} from '../types/moshi';

export interface LiveHistoryTurn {
  role: 'user' | 'assistant';
  text: string;
}

export interface GeminiLiveCallbacks {
  onSetupComplete?: () => void;
  onInputTranscript?: (text: string) => void;
  onOutputTranscript?: (text: string) => void;
  onAudioData?: (base64Pcm24k: string) => void;
  onTurnComplete?: () => void;
  onInterrupted?: () => void;
  onError?: (message: string) => void;
  onDisconnected?: (reason?: string) => void;
}

export interface LiveSessionConfig {
  modelOption: ModelOption;
  voice: VoiceName;
  voiceStyle?: VoiceStyle;
  userName: string;
  personality: PersonalityMode;
  preferredLanguage?: PreferredLanguage;
  responseLength?: ResponseLength;
  speechRate?: number;
  orbIntensity?: OrbIntensity;
  zenMode?: boolean;
  soundEffects?: boolean;
  reducedMotion?: boolean;
  overlayEnabled?: boolean;
  wakeWordEnabled?: boolean;
  memories?: MemoryEntry[];
  recentHistory?: LiveHistoryTurn[];
}

export class GeminiLiveBridgeClient {
  private ws: WebSocket | null = null;
  private callbacks: GeminiLiveCallbacks = {};
  public isConnected = false;
  public isSetupComplete = false;
  private isSpeaking = false;
  private manualDisconnect = false;
  private disconnectNotified = false;
  private connectGeneration = 0;
  private setupTimeoutTimer: number | null = null;
  private keepaliveTimer: number | null = null;
  private speakingWatchdogTimer: number | null = null;
  private audioBuffer: string[] = [];

  private markSpeaking(): void {
    this.isSpeaking = true;
    this.clearSpeakingWatchdog();
    this.speakingWatchdogTimer = window.setTimeout(() => {
      if (this.isSpeaking) {
        this.isSpeaking = false;
        this.callbacks.onTurnComplete?.();
      }
    }, 8500);
  }

  private clearSpeaking(): void {
    this.isSpeaking = false;
    this.clearSpeakingWatchdog();
  }

  private clearSpeakingWatchdog(): void {
    if (this.speakingWatchdogTimer !== null) {
      window.clearTimeout(this.speakingWatchdogTimer);
      this.speakingWatchdogTimer = null;
    }
  }

  private clearSetupTimeout(): void {
    if (this.setupTimeoutTimer !== null) {
      window.clearTimeout(this.setupTimeoutTimer);
      this.setupTimeoutTimer = null;
    }
  }

  private notifyDisconnectedOnce(reason?: string): void {
    if (this.disconnectNotified || this.manualDisconnect) return;
    this.disconnectNotified = true;
    this.callbacks.onDisconnected?.(reason);
  }

  private safeSend(payload: Record<string, unknown>): boolean {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return false;
    try {
      this.ws.send(JSON.stringify(payload));
      return true;
    } catch {
      return false;
    }
  }

  public setCallbacks(callbacks: GeminiLiveCallbacks): void {
    this.callbacks = callbacks;
  }

  public connect(config: LiveSessionConfig): void {
    if (
      this.ws &&
      (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)
    ) {
      return;
    }

    const gen = ++this.connectGeneration;
    this.manualDisconnect = false;
    this.disconnectNotified = false;
    this.isConnected = false;
    this.isSetupComplete = false;
    this.clearSpeaking();
    this.clearSetupTimeout();
    this.audioBuffer = [];

    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const url = `${protocol}//${window.location.host}/ws/live`;

    let ws: WebSocket;
    try {
      ws = new WebSocket(url);
    } catch {
      this.callbacks.onError?.('Could not open voice connection.');
      return;
    }
    this.ws = ws;

    this.setupTimeoutTimer = window.setTimeout(() => {
      if (gen !== this.connectGeneration || this.isSetupComplete) return;
      this.callbacks.onError?.('Voice connection timed out — tap mic to retry.');
      this.disconnect();
    }, 15_000);

    ws.onopen = () => {
      if (gen !== this.connectGeneration || this.ws !== ws) return;
      this.isConnected = true;
      this.safeSend({
        type: 'connect',
        config,
      });
      this.startKeepalive();
    };

    ws.onmessage = (event) => {
      if (gen !== this.connectGeneration || this.ws !== ws) return;
      try {
        const msg = JSON.parse(event.data as string) as {
          type?: string;
          data?: string;
          text?: string;
          message?: string;
          reason?: string;
        };

        switch (msg.type) {
          case 'pong':
            break;
          case 'setupComplete': {
            this.clearSetupTimeout();
            this.isSetupComplete = true;
            for (const chunk of this.audioBuffer) {
              this.sendRawAudioChunk(chunk);
            }
            this.audioBuffer = [];
            this.callbacks.onSetupComplete?.();
            break;
          }
          case 'audio': {
            if (msg.data) {
              this.markSpeaking();
              this.callbacks.onAudioData?.(msg.data);
            }
            break;
          }
          case 'inputTranscript': {
            if (msg.text) {
              this.callbacks.onInputTranscript?.(msg.text);
            }
            break;
          }
          case 'outputTranscript': {
            if (msg.text) {
              this.callbacks.onOutputTranscript?.(msg.text);
            }
            break;
          }
          case 'turnComplete': {
            this.clearSpeaking();
            this.callbacks.onTurnComplete?.();
            break;
          }
          case 'interrupted': {
            this.clearSpeaking();
            this.callbacks.onInterrupted?.();
            break;
          }
          case 'error': {
            this.clearSetupTimeout();
            this.clearSpeaking();
            this.callbacks.onError?.(msg.message || 'Unknown Gemini Live error');
            break;
          }
          case 'closed': {
            this.clearSetupTimeout();
            this.stopKeepalive();
            this.isConnected = false;
            this.isSetupComplete = false;
            this.clearSpeaking();
            this.notifyDisconnectedOnce(msg.reason);
            break;
          }
        }
      } catch (err) {
        console.error('[GeminiLiveBridgeClient] Parse error:', err);
      }
    };

    ws.onerror = () => {
      if (gen !== this.connectGeneration || this.ws !== ws) return;
      this.clearSetupTimeout();
      this.isConnected = false;
      this.isSetupComplete = false;
      this.clearSpeaking();
      this.callbacks.onError?.('Voice connection failed — check your network and try again.');
    };

    ws.onclose = () => {
      if (gen !== this.connectGeneration || this.ws !== ws) return;
      this.clearSetupTimeout();
      this.stopKeepalive();
      this.clearSpeaking();
      this.isConnected = false;
      this.isSetupComplete = false;
      this.ws = null;
      this.notifyDisconnectedOnce('Connection closed');
    };
  }

  public sendAudioChunk(base64Pcm16k: string): void {
    if (!this.isConnected || !this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    if (!this.isSetupComplete) {
      this.audioBuffer.push(base64Pcm16k);
      if (this.audioBuffer.length > 50) this.audioBuffer.shift();
      return;
    }
    if (this.isSpeaking) return;
    this.sendRawAudioChunk(base64Pcm16k);
  }

  private sendRawAudioChunk(base64Pcm16k: string): void {
    this.safeSend({ type: 'audio', data: base64Pcm16k });
  }

  public sendText(text: string): void {
    if (!this.isConnected || !this.isSetupComplete) return;
    this.safeSend({ type: 'text', text });
  }

  public interrupt(): void {
    this.clearSpeaking();
    if (!this.isConnected) return;
    this.safeSend({ type: 'interrupt' });
  }

  public disconnect(): void {
    this.connectGeneration += 1;
    this.manualDisconnect = true;
    this.disconnectNotified = true;
    this.clearSetupTimeout();
    this.stopKeepalive();
    this.clearSpeaking();
    this.isConnected = false;
    this.isSetupComplete = false;
    this.audioBuffer = [];
    const oldWs = this.ws;
    this.ws = null;
    if (oldWs) {
      if (oldWs.readyState === WebSocket.OPEN) {
        try {
          oldWs.send(JSON.stringify({ type: 'disconnect' }));
        } catch {
          // ignore close send failure
        }
      }
      try {
        oldWs.close(1000, 'Disconnecting');
      } catch {
        // ignore close failure
      }
    }
  }

  private startKeepalive(): void {
    this.stopKeepalive();
    // Lightweight JSON ping keeps reverse proxies warm without triggering model VAD.
    this.keepaliveTimer = window.setInterval(() => {
      if (this.isConnected && this.ws?.readyState === WebSocket.OPEN) {
        this.safeSend({ type: 'ping' });
      }
    }, 15_000);
  }

  private stopKeepalive(): void {
    if (this.keepaliveTimer !== null) {
      window.clearInterval(this.keepaliveTimer);
      this.keepaliveTimer = null;
    }
  }
}
