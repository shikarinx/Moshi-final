export type CharacterState =
  | 'IDLE'
  | 'LISTENING'
  | 'THINKING'
  | 'SPEAKING'
  | 'SLEEPING'
  | 'OFFLINE';

export type ReactorVisualState =
  | 'IDLE'
  | 'LISTENING'
  | 'THINKING'
  | 'SPEAKING'
  | 'EXECUTING'
  | 'ERROR'
  | 'SLEEPING'
  | 'OFFLINE';

export type NavSection = 'HOME' | 'CHAT' | 'MEMORY' | 'AUTOMATION' | 'SETTINGS';

export type PersonalityMode = 'gf' | 'professional' | 'assistant';

export type ModelOption = 'native_audio' | 'flash_live' | 'pro_audio';

export type AccentTone =
  | 'sakura'
  | 'botanical'
  | 'diner'
  | 'ultron'
  | 'crimson'
  | 'solar'
  | 'blood'
  | 'ghost'
  | 'teal'
  | 'cyan'
  | 'ice';

export type ResponseLength = 'concise' | 'balanced' | 'detailed';

export type PreferredLanguage = 'en' | 'hi' | 'hinglish';

export type OrbIntensity = 'calm' | 'balanced' | 'energetic' | 'overdrive';

export type OutfitId = 'casual' | 'cozy' | 'cyber' | 'evening';

export type CharacterViewMode = 'full3d' | 'portrait';

export type VoiceName =
  | 'Kore'
  | 'Leda'
  | 'Achernar';

export type VoiceStyle = 'default' | 'cute_warm' | 'japanese_girl' | 'vtuber';

export type VoiceGender = 'female' | 'male';

export interface PrimeContact {
  id: string;
  name: string;
  number: string;
}

export type ToolExecutionMode = 'direct' | 'web_link' | 'simulated' | 'unavailable';

export type ToolRiskLevel = 'low' | 'medium' | 'high';

export type ToolPermissionScope =
  | 'none'
  | 'contacts_read'
  | 'phone_intent'
  | 'messaging_intent'
  | 'device_state_simulated'
  | 'memory_read'
  | 'memory_write';

export interface PendingToolConfirmation {
  confirmationId: string;
  toolName: string;
  title: string;
  summary: string;
  args: Record<string, unknown>;
  permissionScope: ToolPermissionScope;
  executionMode: ToolExecutionMode;
  createdAt: number;
  source?: 'server' | 'local';
  status?: 'pending' | 'confirmed' | 'cancelled';
}

export interface ToolExecutionSummary {
  toolName: string;
  status: 'executed' | 'requires_confirmation' | 'denied' | 'failed';
  executionMode: ToolExecutionMode;
  message: string;
  actionUrl?: string;
  actionLabel?: string;
  openSettings?: boolean;
  deviceStatePatch?: Partial<DeviceState>;
}

export type MemoryCategory =
  | 'preference'
  | 'fact'
  | 'contact_note'
  | 'routine'
  | 'goal'
  | 'decision'
  | 'episodic'
  | 'procedural'
  | 'working';

export interface MemoryEntry {
  id: string;
  key: string;
  value: string;
  category: MemoryCategory;
  source: 'user' | 'assistant';
  createdAt: number;
  updatedAt: number;
}

export interface MemoryPatch {
  action: 'upsert' | 'delete' | 'clear';
  entry?: {
    key: string;
    value: string;
    category: MemoryCategory;
  };
  id?: string;
}

export interface MemoryStoreInterface {
  getAll(): MemoryEntry[];
  search(query: string): MemoryEntry[];
  upsert(input: {
    key: string;
    value: string;
    category?: MemoryCategory;
    source?: 'user' | 'assistant';
  }): MemoryEntry;
  update(
    id: string,
    patch: { key?: string; value?: string; category?: MemoryCategory }
  ): MemoryEntry | null;
  remove(id: string): boolean;
  clearAll(): void;
  retrieveRelevant?(query: string, limit?: number): MemoryEntry[];
  findConflict?(candidate: { key: string; value: string; category?: MemoryCategory }): MemoryEntry | null;
  exportJson?(): string;
  importJson?(rawJson: string): {
    imported: number;
    skippedSecrets: number;
    skippedInvalid: number;
  };
}

export interface ChatMessage {
  id: string;
  text: string;
  isUser: boolean;
  timestamp: number;
  actionUrl?: string;
  actionLabel?: string;
  pendingConfirmation?: PendingToolConfirmation;
  toolSummary?: ToolExecutionSummary;
}

export interface AppCommand {
  type: string;
  params: Record<string, string>;
}

export interface MoshiSettings {
  userName: string;
  modelOption: ModelOption;
  voice: VoiceName;
  voiceStyle: VoiceStyle;
  personality: PersonalityMode;
  primeContacts: PrimeContact[];
  wakeWordEnabled: boolean;
  overlayEnabled: boolean;
  accentTone: AccentTone;
  reducedMotion: boolean;
  speechRate: number; // 0.7..1.4
  responseLength: ResponseLength;
  preferredLanguage: PreferredLanguage;
  orbIntensity: OrbIntensity;
  soundEffects: boolean;
  zenMode: boolean;
  outfit: OutfitId;
  characterView: CharacterViewMode;
}

export type SettingsPatch = Partial<
  Pick<
    MoshiSettings,
    | 'userName'
    | 'modelOption'
    | 'voice'
    | 'voiceStyle'
    | 'personality'
    | 'wakeWordEnabled'
    | 'overlayEnabled'
    | 'accentTone'
    | 'reducedMotion'
    | 'speechRate'
    | 'responseLength'
    | 'preferredLanguage'
    | 'orbIntensity'
    | 'soundEffects'
    | 'zenMode'
  >
>;

export interface DeviceState {
  volume: number; // 0 to 100
  flashlightOn: boolean;
  wifiOn: boolean;
  bluetoothOn: boolean;
  activeApp: string | null;
}

export interface CharacterLayerAsset {
  id: string;
  src: string;
  zIndex?: number;
  opacity?: number;
}

export interface CharacterAssetConfig {
  baseImageUrl?: string;
  layers?: CharacterLayerAsset[];
  expression?: 'neutral' | 'warm' | 'attentive' | 'curious' | 'resting';
  lipSyncLevel?: number;
}

export const OUTFIT_OPTIONS: {
  value: OutfitId;
  label: string;
  description: string;
  swatchHex: string;
}[] = [
  {
    value: 'casual',
    label: 'Signature',
    description: 'Legacy preset',
    swatchHex: '#FF3030',
  },
  {
    value: 'cozy',
    label: 'Cozy Knit',
    description: 'Legacy preset',
    swatchHex: '#A30D18',
  },
  {
    value: 'cyber',
    label: 'Cyber Tech',
    description: 'Legacy preset',
    swatchHex: '#FF6A35',
  },
  {
    value: 'evening',
    label: 'Midnight Gown',
    description: 'Legacy preset',
    swatchHex: '#F2F2F2',
  },
];

export const MODEL_OPTIONS: { value: ModelOption; label: string }[] = [
  { value: 'native_audio', label: 'Native Audio (Human Voice)' },
  { value: 'flash_live', label: 'Flash Live (Low Latency)' },
  { value: 'pro_audio', label: 'Pro Audio Dialog' },
];

export const VOICE_OPTIONS: {
  value: VoiceName;
  label: string;
  gender: VoiceGender;
  tone: string;
}[] = [
  { value: 'Leda', label: 'Moshi Leda', gender: 'female', tone: 'Official Default' },
  { value: 'Kore', label: 'Moshi Kore', gender: 'female', tone: 'Clear' },
  { value: 'Achernar', label: 'Moshi Achernar', gender: 'female', tone: 'Soft' },
];

export const VOICE_STYLE_OPTIONS: {
  value: VoiceStyle;
  label: string;
  description: string;
}[] = [
  {
    value: 'vtuber',
    label: 'Moshi VTuber (EN)',
    description: 'Official default — bright, cheeky, bouncy English VTuber energy',
  },
  {
    value: 'cute_warm',
    label: 'Cute & Warm',
    description: 'Soft, smiling, cozy human tone — zero robotic cadence',
  },
  {
    value: 'japanese_girl',
    label: 'Japanese Girl (EN)',
    description: 'Warm, sweet Japanese-accented English tone',
  },
  {
    value: 'default',
    label: 'Natural',
    description: 'Standard accent matching your selected language',
  },
];

export const THEME_OPTIONS: {
  value: AccentTone;
  label: string;
  tagline: string;
  primaryHex: string;
  secondaryHex: string;
  energyHex: string;
}[] = [
  {
    value: 'sakura',
    label: 'Sakura Petals',
    tagline: 'Pink glass · Blossom branches',
    primaryHex: '#E11D64',
    secondaryHex: '#C2386E',
    energyHex: '#FF85B3',
  },
  {
    value: 'botanical',
    label: 'Emerald Leaf',
    tagline: 'Jade glass · Sunlit foliage',
    primaryHex: '#059669',
    secondaryHex: '#0F766E',
    energyHex: '#34D399',
  },
  {
    value: 'diner',
    label: 'Golden Feast',
    tagline: 'Amber glass · Burgers & pizza',
    primaryHex: '#D9480F',
    secondaryHex: '#D97706',
    energyHex: '#F59E0B',
  },
  {
    value: 'ultron',
    label: 'Ultron Prime',
    tagline: 'Misty steel · Crimson core',
    primaryHex: '#FF2424',
    secondaryHex: '#6E0D14',
    energyHex: '#FF5E3A',
  },
];

export const ORB_INTENSITY_OPTIONS: { value: OrbIntensity; label: string }[] = [
  { value: 'calm', label: 'Calm' },
  { value: 'balanced', label: 'Balanced' },
  { value: 'energetic', label: 'Energetic' },
  { value: 'overdrive', label: 'Overdrive' },
];

export const LANGUAGE_OPTIONS: { value: PreferredLanguage; label: string }[] = [
  { value: 'hinglish', label: 'Hinglish' },
  { value: 'en', label: 'English' },
  { value: 'hi', label: 'Hindi' },
];

export const RESPONSE_LENGTH_OPTIONS: { value: ResponseLength; label: string }[] = [
  { value: 'concise', label: 'Concise' },
  { value: 'balanced', label: 'Balanced' },
  { value: 'detailed', label: 'Detailed' },
];
