export type RobotMood = 'idle' | 'happy' | 'thinking' | 'listening' | 'speaking' | 'surprised' | 'sad' | 'calm' | 'alert' | 'sleeping';
export type RobotAccessory = 'none' | 'glasses' | 'headset' | 'halo' | 'helmet' | 'bowtie';
export type FaceTheme = 'ice' | 'emerald' | 'amber' | 'violet';
export type ThemeMode = 'dark' | 'light';
export type VoiceOption = 'Puck' | 'Kore' | 'Charon' | 'Zephyr' | 'Fenrir';
export type SttProvider = 'webspeech' | 'google-stt' | 'gemini-live';
export type TtsProvider = 'google-tts' | 'local-speech';
export type VoiceInteractionMode = 'continuous' | 'manual';
export type ActiveTab = 'face' | 'chat' | 'rooms' | 'guard' | 'code' | 'hardware' | 'customize' | 'diagnostics' | 'admin';

export type RobotGesture = 'laugh' | 'wink' | 'nod' | 'shake' | 'dance' | 'bounce' | 'spin';
export type FloatingFacePosition =
  | 'right'
  | 'left'
  | 'center'
  | 'top'
  | 'bottom'
  | 'top_right'
  | 'top_left'
  | 'bottom_right'
  | 'bottom_left'
  | 'right_step'
  | 'left_step'
  | 'up_step'
  | 'down_step'
  | 'random';

export type AIActionType =
  | 'navigate'
  | 'open_url'
  | 'open_auth'
  | 'open_profile_settings'
  | 'open_recharge'
  | 'open_pip'
  | 'open_fullscreen'
  | 'exit_fullscreen'
  | 'toggle_floating_face'
  | 'move_floating_face'
  | 'face_gesture'
  | 'start_screen_record'
  | 'stop_screen_record'
  | 'set_robot_name'
  | 'set_user_name'
  | 'set_theme_mode'
  | 'set_face_theme'
  | 'set_custom_face_color'
  | 'set_accessory'
  | 'set_voice'
  | 'set_stt_provider'
  | 'set_tts_provider'
  | 'set_face_scale'
  | 'set_face_offset_y'
  | 'set_animation_speed'
  | 'set_motion_intensity'
  | 'set_barge_in_sensitivity'
  | 'set_review_transcript'
  | 'set_memory_enabled'
  | 'set_rule_based_mood'
  | 'add_memory'
  | 'generate_robot_avatar'
  | 'generate_or_edit_image'
  | 'send_chat_message'
  | 'set_user_prompt'
  | 'toggle_search';

export interface AIActionButton {
  label: string;
  action: AIActionType;
  target?: string;
  value?: string | number | boolean;
  autoRun?: boolean;
}

export interface ChatAttachment {
  id: string;
  kind: 'image' | 'file' | 'audio' | 'video';
  name: string;
  mimeType: string;
  dataUrl?: string; // base64 data URL for images / PDFs / audio / video
  textContent?: string; // extracted text for docx/xlsx/pptx/epub/txt/code/csv/json files
  sizeBytes?: number;
}

export interface CitationSource {
  url: string;
  title?: string;
  domain?: string;
  snippet?: string;
  imageUrl?: string;
  price?: string;
  visited?: boolean;
  faviconUrl?: string;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  attachments?: ChatAttachment[];
  generatedImageUrl?: string | null;
  imagePrompt?: string;
  imageSourceUrl?: string | null;
  imageAspectRatio?: string;
  codeSnippet?: { language: string; code: string } | null;
  sources?: CitationSource[];
  searchQueries?: string[];
  actions?: AIActionButton[];
  mood?: RobotMood;
  createdAt: number;
  pendingSync?: boolean;
}

export interface ConversationSummary {
  id: string;
  title: string;
  lastMessage: string;
  messageCount: number;
  pinned?: boolean;
  isolateMemory?: boolean;
  updatedAt: number;
  createdAt: number;
}

export interface MemoryFact {
  id: string;
  content: string;
  category: 'identity' | 'preference' | 'project' | 'note';
  createdAt: number;
  updatedAt?: number;
}

export interface MemoryTombstone {
  id: string;
  deletedAt: number;
}

export interface LocalCommand {
  id: string;
  phrase: string;
  action: 'open_settings' | 'toggle_theme' | 'resize_up' | 'resize_down' | 'open_camera' | 'stop_camera' | 'clear_chat' | 'open_diagnostics' | 'open_chat' | 'custom_reply';
  reply?: string;
  builtIn?: boolean;
  createdAt: number;
}

export interface DiagnosticResult {
  id: string;
  name: string;
  scope: 'local' | 'live';
  status: 'pass' | 'warn' | 'fail' | 'skipped';
  timestamp: string;
  cause: string;
  suggestion: string;
  latencyMs?: number;
}

export interface SyncQueueItem {
  id: string;
  dedupeKey: string;
  type: 'memory_upsert' | 'memory_delete' | 'message_create';
  payload: Record<string, unknown>;
  status: 'pending' | 'syncing' | 'failed';
  attempts: number;
  createdAt: number;
}

export interface GuardEvent {
  id: string;
  recognized: boolean;
  isDeveloper: boolean;
  alertLevel: 'safe' | 'welcome' | 'warning' | 'alert';
  summary: string;
  createdAt: number;
}

export interface KnownFace {
  id: string;
  name: string;
  relation?: string;
  photoDataUrl: string;
  createdAt: number;
  updatedAt?: number;
}

export interface DetectedPersonInFrame {
  name: string;
  matched: boolean;
  confidence: 'high' | 'medium' | 'low';
  position?: string;
}

export interface LiveVisionResult {
  people: DetectedPersonInFrame[];
  objects: string[];
  sceneDescription: string;
  answer: string;
  greeting: string;
  alertLevel: 'safe' | 'welcome' | 'warning' | 'alert';
  updatedAt: number;
  model?: string;
}

export interface UserFeatureFlags {
  liveVoice?: boolean;
  imageGen?: boolean;
  webSearch?: boolean;
  guardCamera?: boolean;
  codeEditor?: boolean;
}

export interface RobotCustomization {
  robotName: string;
  userDisplayNameOverride: string;
  userSystemPrompt: string;
  accessory: RobotAccessory;
  accessories?: RobotAccessory[];
  theme: FaceTheme;
  customFaceColor?: string | null;
  themeMode: ThemeMode;
  voice: VoiceOption;
  sttProvider: SttProvider;
  ttsProvider: TtsProvider;
  voiceMode: VoiceInteractionMode;
  reviewTranscriptBeforeSend: boolean;
  googleSttConsentAccepted: boolean;
  bargeInSensitivity: number;
  faceScale: number;
  faceOffsetY: number;
  animationSpeed: number;
  motionIntensity: number;
  enableRuleBasedMood: boolean;
  memoryEnabled: boolean;
  rememberCameraPreviewOpen: boolean;
  localFaceRecognitionOptIn: boolean;
  useCustomRobotAvatar: boolean;
  robotAvatarDataUrl: string | null;
  userAvatarDataUrl: string | null;
  enableSearchGrounding: boolean;
}

export interface HardwareTelemetry {
  distanceCm: number | null;
  batteryPercent: number | null;
  batteryVoltage: number | null;
  isDocked: boolean;
  isCharging: boolean;
  lastDirection: string;
  speedPwm: number;
  updatedAt: number | null;
}

export interface PricingPlan {
  id: string;
  name: string;
  priceEgp: number;
  credits: number;
  dailyLimit: number;
  description: string;
}

export interface RechargeRequestRecord {
  id: string;
  ownerId: string;
  userDisplayName: string;
  planId: string;
  planName: string;
  amountEgp: number;
  creditsToAdd: number;
  newDailyLimit?: number;
  senderPhone: string;
  note?: string;
  screenshotDataUrl: string;
  status: 'pending' | 'approved' | 'rejected';
  adminNote?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface UserProfileRecord {
  uid: string;
  displayName: string;
  username?: string;
  photoURL: string;
  role: 'user' | 'admin';
  plan: 'free' | 'pro' | 'founder';
  robotName: string;
  voice: VoiceOption;
  accessory: RobotAccessory;
  accessories?: RobotAccessory[];
  userSystemPrompt?: string;
  dailyCreditsLimit?: number;
  dailyCreditsUsed?: number;
  bonusCredits?: number;
  lastCreditDate?: string;
  isBanned?: boolean;
  banReason?: string;
  banUntil?: string;
  planExpiresAt?: string;
  adminNotice?: string;
  featureFlags?: UserFeatureFlags;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface AuditLogRecord {
  id: string;
  action:
    | 'user_edit'
    | 'user_ban'
    | 'user_unban'
    | 'user_delete'
    | 'credits_update'
    | 'plan_change'
    | 'feature_flags'
    | 'bulk_action'
    | 'role_change'
    | 'recharge_approved'
    | 'recharge_rejected'
    | 'explorer_delete';
  targetUid: string;
  targetName: string;
  adminUid: string;
  adminEmail: string;
  summary: string;
  oldValue?: string;
  newValue?: string;
  createdAt?: unknown;
}

export interface GlobalRobotSettings {
  appName?: string;
  defaultVoice: VoiceOption;
  searchEnabledByDefault: boolean;
  guardSensitivity: number;
  announcement: string;
  maintenanceMode: boolean;
  globalSystemPrompt: string;
  defaultDailyCredits: number;
  vodafoneCashNumber: string;
  plans: PricingPlan[];
  siteConfigJson?: string;
}

export interface GroupRoomRecord {
  code: string;
  title: string;
  topic: string;
  robotName: string;
  hostUid: string;
  hostName: string;
  memberIds: string[];
  bannedUids?: string[];
  autoAi: boolean;
  aiEnabled?: boolean;
  aiWatchChat?: boolean;
  aiMood?: RobotMood;
  aiStatusText?: string;
  aiTheme?: FaceTheme;
  aiCustomColor?: string;
  aiAccessory?: RobotAccessory;
  aiAccessories?: RobotAccessory[];
  aiBrainNote?: string;
  allMuted?: boolean;
  forceStopCallAt?: number;
  isLocked: boolean;
  pinnedNote: string;
  lastAiSpeechId?: string;
  lastAiSpeechText?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface GroupRoomParticipant {
  uid: string;
  displayName: string;
  photoURL: string;
  inCall: boolean;
  isMuted: boolean;
  hostMuted?: boolean;
  handRaised: boolean;
  handRaisedAt?: number;
  isSpeaking: boolean;
  updatedAt?: unknown;
}

export interface GroupRoomMessage {
  id: string;
  senderUid: string;
  senderName: string;
  senderPhoto: string;
  role: 'user' | 'assistant' | 'system';
  text: string;
  triggeredBy?: string;
  attachmentKind?: 'image' | 'file';
  attachmentName?: string;
  attachmentMime?: string;
  attachmentDataUrl?: string;
  attachmentText?: string;
  attachmentSize?: number;
  createdAt?: unknown;
}

export interface GroupRoomSignal {
  id: string;
  fromUid: string;
  toUid: string;
  kind: 'offer' | 'answer' | 'ice';
  payload: string;
  createdAt?: unknown;
}

