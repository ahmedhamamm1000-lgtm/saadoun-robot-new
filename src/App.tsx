import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Mic,
  MicOff,
  Maximize2,
  Minimize2,
  MessageSquare,
  Camera,
  Code2,
  Cpu,
  Sliders,
  Settings,
  Smile,
  LogIn,
  VolumeX,
  Loader2,
  Sun,
  Moon,
  Activity,
  PictureInPicture2,
  Layers,
  Wallet,
  User as UserIcon,
  Wand2,
  ExternalLink,
  Bell,
  Ban,
  Users,
  X,
} from 'lucide-react';
import {
  onAuthStateChanged,
  onIdTokenChanged,
  signInWithPopup,
  signOut,
  updateProfile,
  User as FirebaseUser,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  increment,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  ADMIN_EMAIL,
  ADMIN_USERNAME,
  auth,
  db,
  googleProvider,
  isVerifiedAdminEmail,
  testFirestoreConnection,
} from './lib/firebase';
import {
  inspectLinkedProviders,
  isSyntheticLocalEmail,
  isValidUsername,
} from './lib/accountLinking';
import {
  clearAllAccessories,
  normalizeAccessories,
  primaryAccessoryFromList,
  wearAllAccessories,
} from './lib/accessories';
import {
  DEFAULT_FEATURE_FLAGS,
  formatDateAr,
  isUserBanActive,
  resolveUserFeatureFlags,
} from './components/admin/adminUserUtils';
import {
  ActiveTab,
  AIActionButton,
  ChatAttachment,
  ChatMessage,
  ConversationSummary,
  FaceTheme,
  UserFeatureFlags,
  FloatingFacePosition,
  GlobalRobotSettings,
  GuardEvent,
  KnownFace,
  LocalCommand,
  MemoryFact,
  PricingPlan,
  RobotAccessory,
  RobotCustomization,
  RobotGesture,
  RobotMood,
  SttProvider,
  SyncQueueItem,
  TtsProvider,
  UserProfileRecord,
  VoiceOption,
} from './types';
import {
  extractFirstCodeBlock,
  inferMoodFromText,
  PERMANENT_DEVELOPER_NAME,
} from './lib/persona';
import {
  idbAddTombstone,
  idbClearAllMemoriesAndRecordTombstones,
  idbDeleteCommand,
  idbDeleteConversationMessages,
  idbEnqueueSync,
  idbGetCommands,
  idbGetMemories,
  idbGetMessages,
  idbGetSyncQueue,
  idbGetTombstones,
  idbMarkSyncFailed,
  idbRemoveSyncItem,
  idbSaveCommand,
  idbSaveMemories,
  idbSaveMessage,
  mergeMemoriesWithTombstones,
} from './lib/indexedDb';
import { matchLocalCommand, matchNaturalAppIntent } from './lib/commands';
import {
  formatDeviceContextForPrompt,
  formatDirectDeviceReply,
  readDeviceSnapshot,
} from './lib/deviceContext';
import {
  compressDataUrlForFirestore,
  generateGeminiImageClient,
  isClientGeminiConfigured,
  sendGeminiChatClient,
} from './lib/geminiClient';
import {
  detectImageGenerationIntent,
  mergeConversationMessages,
  safeParseJsonArray,
  safeReadApiJson,
  stripHeavyMediaForLocalStorage,
} from './lib/geminiHelpers';
import {
  combineGlobalAndUserMemory,
  parseSiteOverrides,
  resolveEffectiveRobotName,
} from './lib/siteConfig';
import { ADMIN_CUSTOM_CSS_ELEMENT_ID, sanitizeAdminCss } from './lib/siteCodeStudio';
import { detectWebSearchIntent, serializeSourcesForFirestore } from './lib/webSearch';
import { ESP32_SAADOUN_SKETCH } from './lib/esp32Sketch';
import { useLiveAudio } from './hooks/useLiveAudio';
import { useLiveVision } from './hooks/useLiveVision';
import { usePiP } from './hooks/usePiP';
import { SaadounFace } from './components/SaadounFace';
import { FloatingFaceOverlay } from './components/FloatingFaceOverlay';
import { FloatingCameraPreview } from './components/FloatingCameraPreview';
import { ChatPanel } from './components/ChatPanel';
import { GuardModePanel } from './components/GuardModePanel';
import { compressFacePhoto, detectVisionQuestionIntent } from './lib/faceVision';
import { CodeEditorPanel } from './components/CodeEditorPanel';
import { HardwareBridgePanel } from './components/HardwareBridgePanel';
import { CustomizationPanel } from './components/CustomizationPanel';
import { DiagnosticsPanel } from './components/DiagnosticsPanel';
import { AdminPanel } from './components/AdminPanel';
import { AdminAIVoiceEditor } from './components/AdminAIVoiceEditor';
import { GroupRoomsPanel } from './components/group/GroupRoomsPanel';
import { extractRoomCodeFromSearch } from './lib/groupRooms';
import { ConfirmDialog } from './components/ConfirmDialog';
import { AuthModal } from './components/AuthModal';
import { UserSettingsModal } from './components/UserSettingsModal';
import { RechargeModal } from './components/RechargeModal';
import { OfflineBanner, PWAInstallButton } from './components/PWAInstallButton';

const STORAGE_KEY_CUSTOM = 'saadoun_customization_v1';
const STORAGE_KEY_MEMORIES = 'saadoun_memories_v1';
const STORAGE_KEY_CONVS = 'saadoun_conversations_v1';
const STORAGE_KEY_MSGS_PREFIX = 'saadoun_msgs_v1_';
const STORAGE_KEY_REF_PHOTO = 'saadoun_dev_ref_photo_v1';
const STORAGE_KEY_GUARD_LOGS = 'saadoun_guard_logs_v1';
const STORAGE_KEY_KNOWN_FACES = 'saadoun_known_faces_v1';
const STORAGE_KEY_GUEST_CREDITS = 'saadoun_guest_credits_v1';

const DEFAULT_PLANS: PricingPlan[] = [
  {
    id: 'starter_50',
    name: 'باقة البداية',
    priceEgp: 50,
    credits: 150,
    dailyLimit: 30,
    description: 'مناسبة للاستخدام اليومي الخفيف والدردشة السريعة.',
  },
  {
    id: 'pro_monthly',
    name: 'الباقة الاحترافية',
    priceEgp: 120,
    credits: 500,
    dailyLimit: 80,
    description: 'مثالية للمهندسين والطلاب مع رصيد يومي مضاعف.',
  },
  {
    id: 'founder_vip',
    name: 'باقة المطورين VIP',
    priceEgp: 250,
    credits: 1500,
    dailyLimit: 200,
    description: 'أعلى رصيد إضافي وحد يومي كبير للمشاريع المكثفة.',
  },
];

const DEFAULT_CUSTOMIZATION: RobotCustomization = {
  robotName: 'سعدون',
  userDisplayNameOverride: '',
  userSystemPrompt: '',
  accessory: 'none',
  theme: 'ice',
  customFaceColor: null,
  themeMode: 'dark',
  voice: 'Puck',
  sttProvider: 'gemini-live',
  ttsProvider: 'google-tts',
  voiceMode: 'continuous',
  reviewTranscriptBeforeSend: true,
  googleSttConsentAccepted: false,
  bargeInSensitivity: 0.085,
  faceScale: 1,
  faceOffsetY: 0,
  animationSpeed: 1,
  motionIntensity: 1,
  enableRuleBasedMood: true,
  memoryEnabled: true,
  rememberCameraPreviewOpen: false,
  localFaceRecognitionOptIn: false,
  useCustomRobotAvatar: false,
  robotAvatarDataUrl: null,
  userAvatarDataUrl: null,
  enableSearchGrounding: true,
};

const DEFAULT_GLOBAL_SETTINGS: GlobalRobotSettings = {
  appName: 'سعدون',
  defaultVoice: 'Puck',
  searchEnabledByDefault: true,
  guardSensitivity: 28,
  announcement: '',
  maintenanceMode: false,
  globalSystemPrompt: '',
  defaultDailyCredits: 15,
  vodafoneCashNumber: '01000000000',
  plans: DEFAULT_PLANS,
};

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

function isSafeHttpUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

const MOOD_LABELS: Record<RobotMood, string> = {
  idle: 'جاهز ومستعد للكلام',
  happy: 'مبسوط وفخور',
  thinking: 'بيفكر بتركيز...',
  listening: 'سامعك يا هندسة',
  speaking: 'بيتكلم دلوقتي',
  surprised: 'مندهش!',
  sad: 'حزين قليلاً',
  calm: 'هادئ ومطمئن',
  alert: 'تنبيه!',
  sleeping: 'وضع الراحة',
};

function safeLoadJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    if (typeof fallback === 'object' && fallback !== null && !Array.isArray(fallback)) {
      return { ...fallback, ...(parsed as object) } as T;
    }
    return parsed as T;
  } catch {
    return fallback;
  }
}

function makeInitialConversation(robotName = 'سعدون'): ConversationSummary {
  const now = Date.now();
  return {
    id: `conv_${now}`,
    title: `محادثة جديدة مع ${robotName}`,
    lastMessage: '',
    messageCount: 0,
    createdAt: now,
    updatedAt: now,
  };
}

export default function App() {
  const [pendingRoomCode, setPendingRoomCode] = useState<string | null>(() => {
    if (typeof window === 'undefined') return null;
    return extractRoomCodeFromSearch(window.location.search);
  });
  const [activeTab, setActiveTab] = useState<ActiveTab>(() => {
    if (typeof window !== 'undefined' && extractRoomCodeFromSearch(window.location.search)) {
      return 'rooms';
    }
    return 'face';
  });
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [moodOverride, setMoodOverride] = useState<RobotMood | null>(null);
  const [faceGesture, setFaceGesture] = useState<RobotGesture | null>(null);
  const gestureTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const moodTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [floatingPosCmd, setFloatingPosCmd] = useState<{
    id: number;
    target: FloatingFacePosition;
  } | null>(null);
  const [serverReady, setServerReady] = useState<boolean | null>(null);
  const [firestoreStatus, setFirestoreStatus] = useState<'ok' | 'pending' | 'error'>('pending');
  const [recentErrors, setRecentErrors] = useState<string[]>([]);
  const [confirmClearChatOpen, setConfirmClearChatOpen] = useState(false);
  const [clearChatTargetId, setClearChatTargetId] = useState<string | null>(null);
  const [floatingFaceOpen, setFloatingFaceOpen] = useState(false);
  const [isGeneratingImage, setIsGeneratingImage] = useState(false);
  const [autoSpeakEnabled, setAutoSpeakEnabled] = useState<boolean>(() => {
    try {
      return localStorage.getItem('saadoun_auto_speak_v1') === '1';
    } catch {
      return false;
    }
  });
  const [pendingImageGen, setPendingImageGen] = useState<{
    prompt: string;
    isEdit: boolean;
    aspectRatio: string;
    startedAt: number;
    completing: boolean;
  } | null>(null);
  const [isRecordingScreen, setIsRecordingScreen] = useState(false);
  const screenRecorderRef = useRef<MediaRecorder | null>(null);
  const screenChunksRef = useRef<Blob[]>([]);
  const screenStreamRef = useRef<MediaStream | null>(null);
  const lastLiveToolCallAtRef = useRef<number>(0);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [guestLiveNotice, setGuestLiveNotice] = useState(false);
  const [userSettingsOpen, setUserSettingsOpen] = useState(false);
  const [rechargeModalOpen, setRechargeModalOpen] = useState(false);
  const [rechargeReason, setRechargeReason] = useState<string | null>(null);
  const [adminVoiceModalOpen, setAdminVoiceModalOpen] = useState(false);

  const reportError = useCallback((msg: string) => {
    setRecentErrors((prev) => [`${new Date().toLocaleTimeString('ar-EG')} — ${msg}`, ...prev].slice(0, 12));
  }, []);

  // Auth state
  const [user, setUser] = useState<FirebaseUser | null>(null);
  const [authVersion, setAuthVersion] = useState(0);
  const [authReady, setAuthReady] = useState(false);
  const [isListedAdmin, setIsListedAdmin] = useState(false);
  const activeAuthUser = auth.currentUser && user && auth.currentUser.uid === user.uid ? auth.currentUser : user;
  const isPrimaryOwner = useMemo(() => {
    void authVersion;
    if (!activeAuthUser) return false;
    const info = inspectLinkedProviders(activeAuthUser.providerData, activeAuthUser.email);
    if (isVerifiedAdminEmail(info.email || activeAuthUser.email, activeAuthUser.emailVerified)) {
      return true;
    }
    return Boolean(
      activeAuthUser.providerData?.some(
        (p) =>
          String(p?.providerId || '').toLowerCase() === 'google.com' &&
          isVerifiedAdminEmail(p?.email, true)
      )
    );
  }, [activeAuthUser, authVersion]);
  const isAdmin = useMemo(() => {
    void authVersion;
    return Boolean(activeAuthUser && (isPrimaryOwner || isListedAdmin));
  }, [activeAuthUser, authVersion, isListedAdmin, isPrimaryOwner]);

  // User profile & credit state
  const [userPlan, setUserPlan] = useState<UserProfileRecord['plan']>('free');
  const [userDailyLimitOverride, setUserDailyLimitOverride] = useState<number | null>(null);
  const [userDailyUsed, setUserDailyUsed] = useState<number>(0);
  const [userBonusCredits, setUserBonusCredits] = useState<number>(0);
  const [userLastCreditDate, setUserLastCreditDate] = useState<string>(todayIso());
  const [userFirestoreName, setUserFirestoreName] = useState<string>('');
  const [userUsername, setUserUsername] = useState<string>('');
  const [userFirestorePhoto, setUserFirestorePhoto] = useState<string | null>(null);
  const [userBanInfo, setUserBanInfo] = useState<{
    isBanned: boolean;
    banReason: string;
    banUntil: string;
  }>({ isBanned: false, banReason: '', banUntil: '' });
  const [userAdminNotice, setUserAdminNotice] = useState<string>('');
  const [dismissedNotice, setDismissedNotice] = useState<string>('');
  const [userPlanExpiresAt, setUserPlanExpiresAt] = useState<string>('');
  const [userFeatureFlags, setUserFeatureFlags] =
    useState<Required<UserFeatureFlags>>(DEFAULT_FEATURE_FLAGS);
  const isCurrentUserBanned = !isAdmin && isUserBanActive(userBanInfo);
  const effectiveFlags = isAdmin ? DEFAULT_FEATURE_FLAGS : userFeatureFlags;

  // Guest local credits (reset daily)
  const [guestCredits, setGuestCredits] = useState<{ used: number; date: string }>(() => {
    const loaded = safeLoadJson<{ used: number; date: string }>(STORAGE_KEY_GUEST_CREDITS, {
      used: 0,
      date: todayIso(),
    });
    return loaded.date === todayIso() ? loaded : { used: 0, date: todayIso() };
  });

  // Global admin settings
  const [globalSettings, setGlobalSettings] = useState<GlobalRobotSettings>(DEFAULT_GLOBAL_SETTINGS);

  // Redirect non-admins away from restricted tabs (ESP32, Diagnostics, Admin) or disabled feature-flag tabs
  useEffect(() => {
    if (
      (!isAdmin && (activeTab === 'hardware' || activeTab === 'diagnostics' || activeTab === 'admin')) ||
      (activeTab === 'guard' && !effectiveFlags.guardCamera) ||
      (activeTab === 'code' && !effectiveFlags.codeEditor)
    ) {
      setActiveTab('face');
    }
  }, [activeTab, isAdmin, effectiveFlags.guardCamera, effectiveFlags.codeEditor]);

  // App state (local-first with IndexedDB + optional Firestore sync)
  const [customization, setCustomization] = useState<RobotCustomization>(() =>
    safeLoadJson(STORAGE_KEY_CUSTOM, DEFAULT_CUSTOMIZATION)
  );
  const [memories, setMemories] = useState<MemoryFact[]>(() =>
    safeLoadJson(STORAGE_KEY_MEMORIES, [])
  );
  const [customCommands, setCustomCommands] = useState<LocalCommand[]>([]);
  const [syncQueue, setSyncQueue] = useState<SyncQueueItem[]>([]);

  const [conversations, setConversations] = useState<ConversationSummary[]>(() => {
    const loaded = safeLoadJson<ConversationSummary[]>(STORAGE_KEY_CONVS, []);
    return loaded.length > 0 ? loaded : [makeInitialConversation()];
  });
  const [activeConversationId, setActiveConversationId] = useState<string>(
    () => conversations[0]?.id || ''
  );
  const [messages, setMessages] = useState<ChatMessage[]>(() =>
    activeConversationId ? safeLoadJson(`${STORAGE_KEY_MSGS_PREFIX}${activeConversationId}`, []) : []
  );
  const [isSendingChat, setIsSendingChat] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);

  // Camera / Vision
  const [referencePhoto, setReferencePhoto] = useState<string | null>(() => {
    try { return localStorage.getItem(STORAGE_KEY_REF_PHOTO); } catch { return null; }
  });
  const [guardLogs, setGuardLogs] = useState<GuardEvent[]>(() =>
    safeLoadJson(STORAGE_KEY_GUARD_LOGS, [])
  );
  const [knownFaces, setKnownFaces] = useState<KnownFace[]>(() =>
    safeLoadJson(STORAGE_KEY_KNOWN_FACES, [])
  );
  const getVisionContextRef = useRef<() => string>(() => '');
  const handleVisionQueryRef = useRef<(q?: string) => Promise<string | null>>(async () => null);
  const handleEnrollFromLiveRef = useRef<(name: string) => Promise<{ ok: boolean; message: string }>>(async () => ({ ok: false, message: '' }));
  const startCameraRef = useRef<() => Promise<boolean>>(async () => false);
  const stopCameraRef = useRef<() => void>(() => undefined);

  // Code Editor state
  const [editorCode, setEditorCode] = useState<string>(ESP32_SAADOUN_SKETCH);
  const [editorLanguage, setEditorLanguage] = useState<string>('cpp');

  // Typing / live transcript display
  const [displayedTranscript, setDisplayedTranscript] = useState<string>('');
  const lastAssistantTextRef = useRef('');
  const loadedConvIdRef = useRef<string>(activeConversationId);

  // Apply dual theme class to <html>
  useEffect(() => {
    const root = document.documentElement;
    if (customization.themeMode === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, [customization.themeMode]);

  // Hydrate IndexedDB on boot
  useEffect(() => {
    void (async () => {
      const [idbMems, idbCmds, idbQueue] = await Promise.all([
        idbGetMemories(),
        idbGetCommands(),
        idbGetSyncQueue(),
      ]);
      const tombstones = await idbGetTombstones();
      if (idbMems.length > 0) {
        setMemories((prev) => mergeMemoriesWithTombstones(prev, idbMems, tombstones));
      }
      if (idbCmds.length > 0) setCustomCommands(idbCmds);
      setSyncQueue(idbQueue);
    })();
  }, []);

  const activeConversation = useMemo(
    () => conversations.find((c) => c.id === activeConversationId) || null,
    [conversations, activeConversationId]
  );

  const siteOverrides = useMemo(
    () => parseSiteOverrides(globalSettings.siteConfigJson),
    [globalSettings.siteConfigJson]
  );

  const effectiveRobotName = useMemo(
    () => resolveEffectiveRobotName(globalSettings.appName, customization.robotName),
    [customization.robotName, globalSettings.appName]
  );

  const memorySummary = useMemo(() => {
    if (!customization.memoryEnabled || memories.length === 0) return '';
    return memories.slice(0, 20).map((m) => `- ${m.content}`).join('\n');
  }, [customization.memoryEnabled, memories]);

  const effectiveMemorySummary = useMemo(
    () =>
      activeConversation?.isolateMemory
        ? combineGlobalAndUserMemory(siteOverrides.globalMemoryNotes, '')
        : combineGlobalAndUserMemory(siteOverrides.globalMemoryNotes, memorySummary),
    [activeConversation?.isolateMemory, memorySummary, siteOverrides.globalMemoryNotes]
  );

  // Sync document title & safe CSS custom property overrides from Admin AI edits
  useEffect(() => {
    document.title = `${effectiveRobotName} — المساعد الروبوت الذكي التفاعلي`;
  }, [effectiveRobotName]);

  useEffect(() => {
    const root = document.documentElement;
    if (siteOverrides.primaryAccentHex) {
      root.style.setProperty('--admin-accent', siteOverrides.primaryAccentHex);
      root.style.setProperty('--focus-ring', siteOverrides.primaryAccentHex);
    } else {
      root.style.removeProperty('--admin-accent');
      root.style.removeProperty('--focus-ring');
    }
    if (siteOverrides.bgColorHex) {
      root.style.setProperty('--bg-app', siteOverrides.bgColorHex);
    } else {
      root.style.removeProperty('--bg-app');
    }
    if (siteOverrides.fontScale && siteOverrides.fontScale !== 1) {
      root.style.fontSize = `${Math.round(siteOverrides.fontScale * 100)}%`;
    } else {
      root.style.fontSize = '';
    }
    if (siteOverrides.buttonRadiusPx !== null && Number.isFinite(siteOverrides.buttonRadiusPx)) {
      root.style.setProperty('--btn-radius', `${siteOverrides.buttonRadiusPx}px`);
    } else {
      root.style.removeProperty('--btn-radius');
    }
    if (siteOverrides.cardBlurPx !== null && Number.isFinite(siteOverrides.cardBlurPx)) {
      root.style.setProperty('--card-blur', `${siteOverrides.cardBlurPx}px`);
    } else {
      root.style.removeProperty('--card-blur');
    }
  }, [siteOverrides.bgColorHex, siteOverrides.buttonRadiusPx, siteOverrides.cardBlurPx, siteOverrides.fontScale, siteOverrides.primaryAccentHex]);

  // Apply sanitized live CSS rules written or edited via Admin AI Site Code Studio
  useEffect(() => {
    const css = siteOverrides.customCssEnabled ? sanitizeAdminCss(siteOverrides.customCss) : '';
    let styleEl = document.getElementById(ADMIN_CUSTOM_CSS_ELEMENT_ID) as HTMLStyleElement | null;
    if (!css) {
      if (styleEl) styleEl.remove();
      return;
    }
    if (!styleEl) {
      styleEl = document.createElement('style');
      styleEl.id = ADMIN_CUSTOM_CSS_ELEMENT_ID;
      document.head.appendChild(styleEl);
    }
    styleEl.textContent = css;
  }, [siteOverrides.customCss, siteOverrides.customCssEnabled]);

  // Persist local preferences safely
  useEffect(() => {
    try { localStorage.setItem(STORAGE_KEY_CUSTOM, JSON.stringify(customization)); } catch { /* ignore */ }
  }, [customization]);

  useEffect(() => {
    try { localStorage.setItem(STORAGE_KEY_MEMORIES, JSON.stringify(memories)); } catch { /* ignore */ }
    void idbSaveMemories(memories);
  }, [memories]);

  useEffect(() => {
    try { localStorage.setItem(STORAGE_KEY_CONVS, JSON.stringify(conversations)); } catch { /* ignore */ }
  }, [conversations]);

  useEffect(() => {
    if (!activeConversationId || loadedConvIdRef.current !== activeConversationId) return;
    try {
      const compact = stripHeavyMediaForLocalStorage(messages);
      localStorage.setItem(`${STORAGE_KEY_MSGS_PREFIX}${activeConversationId}`, JSON.stringify(compact));
    } catch { /* ignore */ }
  }, [activeConversationId, messages]);

  useEffect(() => {
    try { localStorage.setItem('saadoun_auto_speak_v1', autoSpeakEnabled ? '1' : '0'); } catch { /* ignore */ }
  }, [autoSpeakEnabled]);

  useEffect(() => {
    try { localStorage.setItem(STORAGE_KEY_GUARD_LOGS, JSON.stringify(guardLogs.slice(0, 30))); } catch { /* ignore */ }
  }, [guardLogs]);

  useEffect(() => {
    try { localStorage.setItem(STORAGE_KEY_KNOWN_FACES, JSON.stringify(knownFaces.slice(0, 12))); } catch { /* ignore */ }
  }, [knownFaces]);

  // Sync enrolled known faces privately from Firestore for signed-in users
  useEffect(() => {
    if (!user) return;
    const q = query(collection(db, 'users', user.uid, 'knownFaces'), orderBy('createdAt', 'desc'), limit(12));
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list: KnownFace[] = snap.docs
          .map((d) => {
            const data = d.data();
            const createdRaw = data.createdAt as { toMillis?: () => number } | number | undefined;
            const createdAt =
              typeof createdRaw === 'number'
                ? createdRaw
                : typeof createdRaw?.toMillis === 'function'
                  ? createdRaw.toMillis()
                  : Date.now();
            return {
              id: d.id,
              name: String(data.name || '').trim(),
              relation: typeof data.relation === 'string' && data.relation.trim() ? data.relation.trim() : undefined,
              photoDataUrl: String(data.photoDataUrl || ''),
              createdAt,
            };
          })
          .filter((f) => f.name && f.photoDataUrl.startsWith('data:image/'));
        setKnownFaces(list);
      },
      () => {
        // Keep localStorage fallback if offline or permission unavailable
      }
    );
    return () => unsub();
  }, [user]);

  // Persist guest credits locally
  useEffect(() => {
    try { localStorage.setItem(STORAGE_KEY_GUEST_CREDITS, JSON.stringify(guestCredits)); } catch { /* ignore */ }
  }, [guestCredits]);

  // Load global settings for ALL users (even signed-out guests) + check client/server Gemini readiness
  useEffect(() => {
    if (isClientGeminiConfigured()) {
      setServerReady(true);
    } else {
      fetch('/api/health')
        .then((r) => safeReadApiJson<{ geminiReady?: boolean }>(r, 'unavailable'))
        .then((data) => setServerReady(Boolean(data.geminiReady)))
        .catch(() => setServerReady(false));
    }
    testFirestoreConnection()
      .then(() => setFirestoreStatus('ok'))
      .catch(() => setFirestoreStatus('error'));
    getDoc(doc(db, 'settings', 'globalConfig'))
      .then((snap) => {
        if (!snap.exists()) return;
        const gs = snap.data() as Partial<GlobalRobotSettings>;
        const nextAppName =
          typeof gs.appName === 'string' && gs.appName.trim() ? gs.appName.trim() : 'سعدون';
        const parsedOv = parseSiteOverrides(typeof gs.siteConfigJson === 'string' ? gs.siteConfigJson : '');
        setGlobalSettings({
          appName: nextAppName,
          defaultVoice: gs.defaultVoice || 'Puck',
          searchEnabledByDefault: gs.searchEnabledByDefault ?? true,
          guardSensitivity: typeof gs.guardSensitivity === 'number' ? gs.guardSensitivity : 28,
          announcement: gs.announcement || '',
          maintenanceMode: Boolean(gs.maintenanceMode),
          globalSystemPrompt: typeof gs.globalSystemPrompt === 'string' ? gs.globalSystemPrompt : '',
          defaultDailyCredits:
            typeof gs.defaultDailyCredits === 'number' ? gs.defaultDailyCredits : 15,
          vodafoneCashNumber:
            typeof gs.vodafoneCashNumber === 'string' && gs.vodafoneCashNumber.trim()
              ? gs.vodafoneCashNumber
              : '01000000000',
          plans: Array.isArray(gs.plans) && gs.plans.length > 0 ? gs.plans : DEFAULT_PLANS,
          siteConfigJson: typeof gs.siteConfigJson === 'string' ? gs.siteConfigJson : '',
        });
        if (nextAppName && (nextAppName !== 'سعدون' || parsedOv.appNameUpdatedAt > 0)) {
          setCustomization((prev) => ({
            ...prev,
            robotName: nextAppName,
          }));
        }
      })
      .catch(() => undefined);
  }, []);

  // Process offline sync queue when signed in and online
  const processSyncQueue = useCallback(async () => {
    if (!user || !navigator.onLine) return;
    const queue = await idbGetSyncQueue();
    if (queue.length === 0) {
      setSyncQueue([]);
      return;
    }
    for (const item of queue) {
      try {
        if (item.type === 'memory_upsert') {
          const id = String(item.payload.id || '');
          if (!id) { await idbRemoveSyncItem(item.id); continue; }
          const memRef = doc(db, 'users', user.uid, 'memories', id);
          const existingSnap = await getDoc(memRef);
          if (existingSnap.exists()) {
            await updateDoc(memRef, {
              content: String(item.payload.content || '').slice(0, 400),
              category: item.payload.category || 'note',
              updatedAt: serverTimestamp(),
            });
          } else {
            await setDoc(memRef, {
              ownerId: user.uid,
              content: String(item.payload.content || '').slice(0, 400),
              category: item.payload.category || 'note',
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          }
          await idbRemoveSyncItem(item.id);
        } else if (item.type === 'memory_delete') {
          const id = String(item.payload.id || '');
          if (id) await deleteDoc(doc(db, 'users', user.uid, 'memories', id));
          await idbRemoveSyncItem(item.id);
        } else {
          await idbRemoveSyncItem(item.id);
        }
      } catch {
        await idbMarkSyncFailed(item);
      }
    }
    setSyncQueue(await idbGetSyncQueue());
  }, [user]);

  useEffect(() => {
    const onOnline = () => void processSyncQueue();
    window.addEventListener('online', onOnline);
    return () => window.removeEventListener('online', onOnline);
  }, [processSyncQueue]);

  // Append message helper (full lossless IndexedDB + bounded Firestore sync)
  const persistMessage = useCallback(
    async (convId: string, msg: ChatMessage, updatedTitle?: string) => {
      await idbSaveMessage(convId, msg);
      if (!user) return;
      try {
        const attachmentLabel =
          msg.attachments && msg.attachments.length > 0
            ? `[مرفق: ${msg.attachments.map((a) => a.name).join('، ')}]`
            : '';
        const safeText = (msg.text || attachmentLabel || 'رسالة').slice(0, 12000);
        const compressedImage = msg.generatedImageUrl
          ? await compressDataUrlForFirestore(msg.generatedImageUrl, 420_000)
          : null;
        const attachmentsMetaList = (msg.attachments || []).slice(0, 5).map((a) => ({
          id: a.id,
          kind: a.kind,
          name: (a.name || 'file').slice(0, 100),
          mimeType: (a.mimeType || 'application/octet-stream').slice(0, 80),
          sizeBytes: typeof a.sizeBytes === 'number' ? a.sizeBytes : undefined,
        }));
        const attachmentsMeta =
          attachmentsMetaList.length > 0
            ? JSON.stringify(attachmentsMetaList).slice(0, 19500)
            : '';
        const sourcesJson =
          msg.sources && msg.sources.length > 0
            ? serializeSourcesForFirestore(msg.sources) || ''
            : '';
        const actionsJson =
          msg.actions && msg.actions.length > 0
            ? JSON.stringify(msg.actions.slice(0, 6)).slice(0, 7800)
            : '';

        await setDoc(doc(db, 'users', user.uid, 'conversations', convId, 'messages', msg.id), {
          ownerId: user.uid,
          role: msg.role,
          text: safeText,
          codeLanguage: msg.codeSnippet?.language || '',
          codeText: (msg.codeSnippet?.code || '').slice(0, 8000),
          mood: msg.mood || 'idle',
          ...(compressedImage ? { generatedImageUrl: compressedImage } : {}),
          ...(msg.imagePrompt ? { imagePrompt: msg.imagePrompt.slice(0, 2000) } : {}),
          ...(msg.imageAspectRatio ? { imageAspectRatio: msg.imageAspectRatio.slice(0, 16) } : {}),
          ...(attachmentsMeta ? { attachmentsMeta } : {}),
          ...(sourcesJson ? { sourcesJson } : {}),
          ...(actionsJson ? { actionsJson } : {}),
          createdAt: serverTimestamp(),
        });
        await updateDoc(doc(db, 'users', user.uid, 'conversations', convId), {
          ...(updatedTitle ? { title: updatedTitle.slice(0, 100) } : {}),
          lastMessage: safeText.slice(0, 160),
          messageCount: increment(1),
          updatedAt: serverTimestamp(),
        }).catch(async () => {
          await setDoc(
            doc(db, 'users', user.uid, 'conversations', convId),
            {
              ownerId: user.uid,
              title: (updatedTitle || `دردشة ${effectiveRobotName}`).slice(0, 100),
              lastMessage: safeText.slice(0, 160),
              messageCount: 1,
              pinned: false,
              isolateMemory: false,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            },
            { merge: true }
          );
        });
      } catch {
        // Already safely stored in IndexedDB locally
      }
    },
    [effectiveRobotName, user]
  );

  // Effective display name & credit calculations
  const effectiveDisplayName =
    customization.userDisplayNameOverride || userFirestoreName || user?.displayName || 'مستخدم';
  const effectiveUserAvatar =
    customization.userAvatarDataUrl || userFirestorePhoto || user?.photoURL || null;

  const today = todayIso();
  const effectiveDailyLimit =
    user && userDailyLimitOverride !== null ? userDailyLimitOverride : globalSettings.defaultDailyCredits;
  const effectiveDailyUsed = user
    ? userLastCreditDate === today
      ? userDailyUsed
      : 0
    : guestCredits.date === today
      ? guestCredits.used
      : 0;
  const effectiveBonusCredits = user ? Math.max(0, userBonusCredits) : 0;
  const remainingCredits = isAdmin
    ? 999999
    : Math.max(0, effectiveDailyLimit - effectiveDailyUsed) + effectiveBonusCredits;

  const openRechargePrompt = useCallback(
    (reason: string) => {
      setRechargeReason(reason);
      setRechargeModalOpen(true);
    },
    []
  );

  const consumeCredit = useCallback(async (): Promise<boolean> => {
    if (isAdmin) return true;
    const nowDate = todayIso();
    const usedToday = user
      ? userLastCreditDate === nowDate
        ? userDailyUsed
        : 0
      : guestCredits.date === nowDate
        ? guestCredits.used
        : 0;
    const bonus = user ? Math.max(0, userBonusCredits) : 0;
    const remDaily = Math.max(0, effectiveDailyLimit - usedToday);

    if (remDaily + bonus <= 0) {
      const msg =
        'عفواً، رصيدك اليومي خلص! يجب شحن الرصيد عبر فودافون كاش للمتابعة مع ' +
        effectiveRobotName +
        '.';
      const botMsg: ChatMessage = {
        id: `m_credit_${Date.now()}`,
        role: 'assistant',
        text: msg,
        actions: [{ label: 'فتح صفحة الشحن والخطط', action: 'open_recharge' }],
        mood: 'sad',
        createdAt: Date.now(),
      };
      setMessages((prev) => [...prev, botMsg]);
      openRechargePrompt(msg);
      return false;
    }

    if (user) {
      let nextUsed = usedToday;
      let nextBonus = bonus;
      if (remDaily > 0) nextUsed = usedToday + 1;
      else nextBonus = Math.max(0, bonus - 1);

      setUserDailyUsed(nextUsed);
      setUserBonusCredits(nextBonus);
      setUserLastCreditDate(nowDate);
      void updateDoc(doc(db, 'users', user.uid), {
        dailyCreditsUsed: nextUsed,
        bonusCredits: nextBonus,
        lastCreditDate: nowDate,
        updatedAt: serverTimestamp(),
      }).catch(() => undefined);
    } else {
      setGuestCredits({ used: usedToday + 1, date: nowDate });
    }
    return true;
  }, [
    effectiveDailyLimit,
    effectiveRobotName,
    guestCredits.date,
    guestCredits.used,
    isAdmin,
    openRechargePrompt,
    user,
    userBonusCredits,
    userDailyUsed,
    userLastCreditDate,
  ]);

  const getDeviceContextString = useCallback(async (): Promise<string> => {
    const snap = await readDeviceSnapshot();
    return formatDeviceContextForPrompt(snap, {
      robotName: effectiveRobotName,
      accessory: customization.accessory,
      theme: customization.theme,
      customFaceColor: customization.customFaceColor,
      themeMode: customization.themeMode,
      voice: customization.voice,
      sttProvider: customization.sttProvider,
      ttsProvider: customization.ttsProvider,
      faceScale: customization.faceScale,
      faceOffsetY: customization.faceOffsetY,
      animationSpeed: customization.animationSpeed,
      motionIntensity: customization.motionIntensity,
      bargeInSensitivity: customization.bargeInSensitivity,
      reviewTranscriptBeforeSend: customization.reviewTranscriptBeforeSend,
      memoryEnabled: customization.memoryEnabled,
      remainingCredits,
      dailyLimit: effectiveDailyLimit,
      dailyUsed: effectiveDailyUsed,
      bonusCredits: effectiveBonusCredits,
      isAdmin,
      isRecordingScreen,
      visionContext: getVisionContextRef.current(),
    });
  }, [
    customization.accessory,
    customization.animationSpeed,
    customization.bargeInSensitivity,
    customization.customFaceColor,
    customization.faceOffsetY,
    customization.faceScale,
    customization.memoryEnabled,
    customization.motionIntensity,
    customization.reviewTranscriptBeforeSend,
    customization.sttProvider,
    customization.theme,
    customization.themeMode,
    customization.ttsProvider,
    customization.voice,
    effectiveBonusCredits,
    effectiveDailyLimit,
    effectiveDailyUsed,
    effectiveRobotName,
    isAdmin,
    isRecordingScreen,
    remainingCredits,
  ]);

  const executeAiActionRef = useRef<(act: AIActionButton) => void>(() => undefined);
  const handleAddMemoryRef = useRef<(content: string, category: MemoryFact['category']) => Promise<void>>(async () => undefined);
  const handleGenerateAvatarRef = useRef<(prompt: string) => Promise<void>>(async () => undefined);
  const handleGenerateImageRef = useRef<(prompt: string, aspectRatio?: string) => Promise<void>>(async () => undefined);
  const handleSendChatRef = useRef<(text: string) => Promise<void>>(async () => undefined);
  const handlePostAssistantMessageRef = useRef<(text: string) => void>(() => undefined);

  // Live Audio Hook (Gemini 4 Live with Barge-in, Function Calling & Real-Time Lip-Sync)
  const live = useLiveAudio({
    robotName: effectiveRobotName,
    voice: customization.voice,
    userName: effectiveDisplayName !== 'مستخدم' ? effectiveDisplayName : undefined,
    memorySummary: effectiveMemorySummary,
    globalSystemPrompt: globalSettings.globalSystemPrompt,
    userSystemPrompt: customization.userSystemPrompt,
    getDeviceContext: getDeviceContextString,
    bargeInSensitivity: customization.bargeInSensitivity,
    onToolCall: (act) => {
      lastLiveToolCallAtRef.current = Date.now();
      executeAiActionRef.current(act);
    },
    onError: reportError,
    onTurnComplete: (uText, aText) => {
      // Fallback intent execution from live voice transcript if no tool_call arrived
      if (uText && Date.now() - lastLiveToolCallAtRef.current > 3500) {
        const intent = matchNaturalAppIntent(uText);
        if (intent && intent.kind === 'action' && intent.action) {
          executeAiActionRef.current(intent.action);
        }
      }
      const now = Date.now();
      const added: ChatMessage[] = [];
      if (uText) added.push({ id: `m_u_${now}`, role: 'user', text: uText, createdAt: now });
      if (aText) {
        const inferred = customization.enableRuleBasedMood ? inferMoodFromText(aText) : 'speaking';
        setMoodOverride(inferred);
        setTimeout(() => setMoodOverride(null), 2600);
        added.push({
          id: `m_a_${now + 1}`,
          role: 'assistant',
          text: aText,
          codeSnippet: extractFirstCodeBlock(aText),
          mood: inferred,
          createdAt: now + 1,
        });
      }
      if (added.length > 0) {
        setMessages((prev) => [...prev, ...added]);
        setConversations((prev) =>
          prev.map((c) =>
            c.id === activeConversationId
              ? {
                  ...c,
                  title: c.messageCount === 0 && uText ? uText.slice(0, 42) : c.title,
                  lastMessage: (aText || uText).slice(0, 120),
                  messageCount: c.messageCount + added.length,
                  updatedAt: now,
                }
              : c
          )
        );
        for (const m of added) {
          void persistMessage(
            activeConversationId,
            m,
            messages.length === 0 && m.role === 'user' ? m.text.slice(0, 42) : undefined
          );
        }
      }
    },
  });

  // Character-by-character live typing effect synced with live audio output
  useEffect(() => {
    const target = live.liveAssistantText;
    if (!target) {
      setDisplayedTranscript('');
      lastAssistantTextRef.current = '';
      return;
    }
    if (target.length <= lastAssistantTextRef.current.length) {
      setDisplayedTranscript(target);
      lastAssistantTextRef.current = target;
      return;
    }
    let idx = lastAssistantTextRef.current.length;
    const timer = setInterval(() => {
      idx = Math.min(target.length, idx + 2);
      setDisplayedTranscript(target.slice(0, idx));
      if (idx >= target.length) {
        clearInterval(timer);
        lastAssistantTextRef.current = target;
      }
    }, 22);
    return () => clearInterval(timer);
  }, [live.liveAssistantText]);

  // Listen to Firebase Auth state and hydrate user data with tombstone-safe merge
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (fbUser) => {
      setUser(fbUser);
      setAuthReady(true);
      if (!fbUser) {
        setIsListedAdmin(false);
        setUserPlan('free');
        setUserDailyLimitOverride(null);
        setUserDailyUsed(0);
        setUserBonusCredits(0);
        setUserLastCreditDate(todayIso());
        setUserFirestoreName('');
        setUserUsername('');
        setUserFirestorePhoto(null);
        setUserBanInfo({ isBanned: false, banReason: '', banUntil: '' });
        setUserAdminNotice('');
        setUserPlanExpiresAt('');
        setUserFeatureFlags(DEFAULT_FEATURE_FLAGS);
        return;
      }

      // Refresh auth user & force fresh ID token so Firestore rules see updated email_verified immediately
      try {
        await fbUser.reload();
        await fbUser.getIdToken(true);
        if (auth.currentUser) setUser(auth.currentUser);
        setAuthVersion((v) => v + 1);
      } catch {
        // non-fatal offline reload
      }
      try {
        const adminDoc = await getDoc(doc(db, 'admins', fbUser.uid));
        setIsListedAdmin(adminDoc.exists());
      } catch {
        setIsListedAdmin(false);
      }

      try {
        const userRef = doc(db, 'users', fbUser.uid);
        const snap = await getDoc(userRef);
        const nowDate = todayIso();
        if (!snap.exists()) {
          const initialPhoto = (fbUser.photoURL || '').slice(0, 200000);
          await setDoc(userRef, {
            uid: fbUser.uid,
            displayName: (fbUser.displayName || 'مستخدم').slice(0, 80),
            photoURL: initialPhoto,
            role: 'user',
            plan: 'free',
            robotName: customization.robotName.slice(0, 40),
            voice: customization.voice,
            accessory: customization.accessory,
            accessories: normalizeAccessories(customization.accessory, customization.accessories),
            userSystemPrompt: '',
            dailyCreditsUsed: 0,
            bonusCredits: 0,
            lastCreditDate: nowDate,
            isBanned: false,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          setUserPlan('free');
          setUserDailyLimitOverride(null);
          setUserDailyUsed(0);
          setUserBonusCredits(0);
          setUserLastCreditDate(nowDate);
          setUserFirestoreName(fbUser.displayName || 'مستخدم');
          setUserFirestorePhoto(initialPhoto || null);
          setUserBanInfo({ isBanned: false, banReason: '', banUntil: '' });
          setUserAdminNotice('');
          setUserPlanExpiresAt('');
          setUserFeatureFlags(DEFAULT_FEATURE_FLAGS);
        } else {
          const data = snap.data() as Partial<UserProfileRecord>;
          setUserPlan(data.plan || 'free');
          setUserDailyLimitOverride(
            typeof data.dailyCreditsLimit === 'number' ? data.dailyCreditsLimit : null
          );
          setUserDailyUsed(data.lastCreditDate === nowDate ? Number(data.dailyCreditsUsed || 0) : 0);
          setUserBonusCredits(Number(data.bonusCredits || 0));
          setUserLastCreditDate(nowDate);
          setUserFirestoreName(data.displayName || fbUser.displayName || 'مستخدم');
          setUserUsername(typeof data.username === 'string' ? data.username : '');
          setUserFirestorePhoto(data.photoURL || fbUser.photoURL || null);
          setUserBanInfo({
            isBanned: Boolean(data.isBanned),
            banReason: typeof data.banReason === 'string' ? data.banReason : '',
            banUntil: typeof data.banUntil === 'string' ? data.banUntil : '',
          });
          setUserAdminNotice(typeof data.adminNotice === 'string' ? data.adminNotice : '');
          setUserPlanExpiresAt(typeof data.planExpiresAt === 'string' ? data.planExpiresAt : '');
          setUserFeatureFlags(resolveUserFeatureFlags(data.featureFlags));
          const hydratedAccs = normalizeAccessories(data.accessory || customization.accessory, data.accessories);
          setCustomization((prev) => ({
            ...prev,
            voice: data.voice || prev.voice,
            accessory: data.accessory || primaryAccessoryFromList(hydratedAccs) || prev.accessory,
            accessories: Array.isArray(data.accessories) ? hydratedAccs : prev.accessories,
            robotName: data.robotName || prev.robotName,
            userSystemPrompt:
              typeof data.userSystemPrompt === 'string'
                ? data.userSystemPrompt
                : prev.userSystemPrompt,
          }));
        }

        const providerInfo = inspectLinkedProviders(fbUser.providerData, fbUser.email);
        const resolvedRealEmail = (providerInfo.email || '').trim().toLowerCase();
        const usernameLookupEmail = (providerInfo.passwordEmail || resolvedRealEmail).trim().toLowerCase();
        if (resolvedRealEmail && !isSyntheticLocalEmail(resolvedRealEmail)) {
          await setDoc(
            doc(db, 'users', fbUser.uid, 'private', 'profile'),
            { ownerId: fbUser.uid, email: resolvedRealEmail, updatedAt: serverTimestamp() },
            { merge: true }
          );
        }
        // Auto-bind @ahmed to the verified primary admin (ahmedhamamm1000@gmail.com),
        // cleanly replacing any stale legacy mapping in Firestore.
        const isPrimaryAdminUser =
          isVerifiedAdminEmail(resolvedRealEmail, fbUser.emailVerified) ||
          Boolean(
            fbUser.providerData?.some(
              (p) =>
                String(p?.providerId || '').toLowerCase() === 'google.com' &&
                isVerifiedAdminEmail(p?.email, true)
            )
          );
        const existingProfileUsername = snap.exists()
          ? String((snap.data() as Partial<UserProfileRecord>).username || '').trim().toLowerCase()
          : '';
        if (isPrimaryAdminUser) {
          const targetEmailForAdmin = (usernameLookupEmail || ADMIN_EMAIL).trim().toLowerCase();
          try {
            const adminUnameRef = doc(db, 'usernames', ADMIN_USERNAME);
            const adminUnameSnap = await getDoc(adminUnameRef);
            if (
              !adminUnameSnap.exists() ||
              adminUnameSnap.data().uid !== fbUser.uid ||
              String(adminUnameSnap.data().email || '').trim().toLowerCase() !== targetEmailForAdmin
            ) {
              await setDoc(adminUnameRef, {
                uid: fbUser.uid,
                email: targetEmailForAdmin,
                createdAt: serverTimestamp(),
              });
            }
            if (existingProfileUsername !== ADMIN_USERNAME) {
              await updateDoc(doc(db, 'users', fbUser.uid), {
                username: ADMIN_USERNAME,
                updatedAt: serverTimestamp(),
              });
              setUserUsername(ADMIN_USERNAME);
            }
          } catch {
            // non-fatal primary username sync error
          }
        } else if (existingProfileUsername && isValidUsername(existingProfileUsername) && usernameLookupEmail) {
          try {
            const uRef = doc(db, 'usernames', existingProfileUsername);
            const uSnap = await getDoc(uRef);
            if (!uSnap.exists()) {
              await setDoc(uRef, {
                uid: fbUser.uid,
                email: usernameLookupEmail,
                createdAt: serverTimestamp(),
              });
            } else if (
              uSnap.data().uid === fbUser.uid &&
              String(uSnap.data().email || '').trim().toLowerCase() !== usernameLookupEmail
            ) {
              await updateDoc(uRef, { email: usernameLookupEmail });
            }
          } catch {
            // non-fatal username sync error
          }
        }

        const globalSnap = await getDoc(doc(db, 'settings', 'globalConfig'));
        if (globalSnap.exists()) {
          const gs = globalSnap.data() as Partial<GlobalRobotSettings>;
          const nextAppName =
            typeof gs.appName === 'string' && gs.appName.trim() ? gs.appName.trim() : 'سعدون';
          const parsedOv = parseSiteOverrides(typeof gs.siteConfigJson === 'string' ? gs.siteConfigJson : '');
          setGlobalSettings({
            appName: nextAppName,
            defaultVoice: gs.defaultVoice || 'Puck',
            searchEnabledByDefault: gs.searchEnabledByDefault ?? true,
            guardSensitivity: typeof gs.guardSensitivity === 'number' ? gs.guardSensitivity : 28,
            announcement: gs.announcement || '',
            maintenanceMode: Boolean(gs.maintenanceMode),
            globalSystemPrompt: typeof gs.globalSystemPrompt === 'string' ? gs.globalSystemPrompt : '',
            defaultDailyCredits:
              typeof gs.defaultDailyCredits === 'number' ? gs.defaultDailyCredits : 15,
            vodafoneCashNumber:
              typeof gs.vodafoneCashNumber === 'string' && gs.vodafoneCashNumber.trim()
                ? gs.vodafoneCashNumber
                : '01000000000',
            plans: Array.isArray(gs.plans) && gs.plans.length > 0 ? gs.plans : DEFAULT_PLANS,
            siteConfigJson: typeof gs.siteConfigJson === 'string' ? gs.siteConfigJson : '',
          });
          if (nextAppName && (nextAppName !== 'سعدون' || parsedOv.appNameUpdatedAt > 0)) {
            setCustomization((prev) => ({
              ...prev,
              robotName: nextAppName,
            }));
          }
        }

        // Tombstone-safe memory sync
        const tombstones = await idbGetTombstones();
        const memSnap = await getDocs(
          query(
            collection(db, 'users', fbUser.uid, 'memories'),
            where('ownerId', '==', fbUser.uid),
            orderBy('createdAt', 'desc'),
            limit(40)
          )
        );
        const remoteMemories: MemoryFact[] = [];
        memSnap.forEach((d) => {
          const m = d.data();
          remoteMemories.push({
            id: d.id,
            content: String(m.content || ''),
            category: m.category || 'note',
            createdAt: typeof m.createdAt?.toMillis === 'function' ? m.createdAt.toMillis() : Date.now(),
            updatedAt: typeof m.updatedAt?.toMillis === 'function' ? m.updatedAt.toMillis() : undefined,
          });
        });
        setMemories((prev) => mergeMemoriesWithTombstones(prev, remoteMemories, tombstones));

        const convSnap = await getDocs(
          query(
            collection(db, 'users', fbUser.uid, 'conversations'),
            where('ownerId', '==', fbUser.uid),
            orderBy('updatedAt', 'desc'),
            limit(25)
          )
        );
        const remoteConvs: ConversationSummary[] = [];
        convSnap.forEach((d) => {
          const c = d.data();
          remoteConvs.push({
            id: d.id,
            title: String(c.title || 'محادثة'),
            lastMessage: String(c.lastMessage || ''),
            messageCount: Number(c.messageCount || 0),
            pinned: Boolean(c.pinned),
            isolateMemory: Boolean(c.isolateMemory),
            createdAt: typeof c.createdAt?.toMillis === 'function' ? c.createdAt.toMillis() : Date.now(),
            updatedAt: typeof c.updatedAt?.toMillis === 'function' ? c.updatedAt.toMillis() : Date.now(),
          });
        });
        if (remoteConvs.length > 0) {
          setConversations(remoteConvs);
          setActiveConversationId(remoteConvs[0].id);
        } else {
          const first = makeInitialConversation(customization.robotName);
          await setDoc(doc(db, 'users', fbUser.uid, 'conversations', first.id), {
            ownerId: fbUser.uid,
            title: first.title,
            lastMessage: '',
            messageCount: 0,
            pinned: false,
            isolateMemory: false,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          setConversations([first]);
          setActiveConversationId(first.id);
        }
        setFirestoreStatus('ok');
      } catch {
        setFirestoreStatus('error');
      }
    });
    return unsub;
  }, []);

  // Re-render reactively whenever ID token or linked auth providers update (e.g., after linkWithCredential / linkWithPopup)
  useEffect(() => {
    const unsubToken = onIdTokenChanged(auth, (fbUser) => {
      if (fbUser) {
        setUser(fbUser);
        setAuthVersion((v) => v + 1);
      }
    });
    return unsubToken;
  }, []);

  // Listen in real time to /admins/{uid} so delegated admin grants sync instantaneously
  useEffect(() => {
    if (!user?.uid) {
      setIsListedAdmin(false);
      return;
    }
    const unsubAdmin = onSnapshot(
      doc(db, 'admins', user.uid),
      (snap) => {
        setIsListedAdmin(snap.exists());
        setAuthVersion((v) => v + 1);
      },
      () => {
        setIsListedAdmin(false);
      }
    );
    return () => {
      unsubAdmin();
    };
  }, [user?.uid]);

  const loadConversationMessages = useCallback(
    async (convId: string) => {
      setChatError(null);
      setActiveConversationId(convId);
      setMessages([]);
      const idbRows = await idbGetMessages(convId);
      const localFallback =
        idbRows.length > 0
          ? idbRows
          : safeLoadJson<ChatMessage[]>(`${STORAGE_KEY_MSGS_PREFIX}${convId}`, []);
      if (!user) {
        loadedConvIdRef.current = convId;
        setMessages(localFallback);
        return;
      }
      try {
        const snap = await getDocs(
          query(
            collection(db, 'users', user.uid, 'conversations', convId, 'messages'),
            where('ownerId', '==', user.uid),
            orderBy('createdAt', 'asc'),
            limit(60)
          )
        );
        const remoteRows: ChatMessage[] = [];
        snap.forEach((d) => {
          const data = d.data();
          const attachmentsMeta = safeParseJsonArray<ChatAttachment>(data.attachmentsMeta);
          const sources = safeParseJsonArray<ChatMessage['sources'] extends Array<infer T> | undefined ? T : never>(data.sourcesJson);
          const actions = safeParseJsonArray<AIActionButton>(data.actionsJson);
          remoteRows.push({
            id: d.id,
            role: data.role === 'user' ? 'user' : 'assistant',
            text: String(data.text || ''),
            attachments: attachmentsMeta.length > 0 ? attachmentsMeta : undefined,
            generatedImageUrl: typeof data.generatedImageUrl === 'string' && data.generatedImageUrl ? data.generatedImageUrl : null,
            imagePrompt: typeof data.imagePrompt === 'string' ? data.imagePrompt : undefined,
            imageAspectRatio: typeof data.imageAspectRatio === 'string' ? data.imageAspectRatio : undefined,
            sources: sources.length > 0 ? sources : undefined,
            actions: actions.length > 0 ? actions : undefined,
            codeSnippet: data.codeText
              ? { language: String(data.codeLanguage || 'text'), code: String(data.codeText) }
              : null,
            mood: data.mood || 'idle',
            createdAt: typeof data.createdAt?.toMillis === 'function' ? data.createdAt.toMillis() : Date.now(),
          });
        });
        const merged = mergeConversationMessages(remoteRows, localFallback);
        loadedConvIdRef.current = convId;
        setMessages(merged);
      } catch {
        loadedConvIdRef.current = convId;
        setMessages(localFallback);
      }
    },
    [user]
  );

  const handleOpenAuth = useCallback(() => {
    setAuthModalOpen(true);
  }, []);

  const handleSignOut = async () => {
    setUserSettingsOpen(false);
    await signOut(auth);
  };

  const handleSaveUserProfile = useCallback(
    async (patch: {
      displayName: string;
      photoURL: string | null;
      robotName: string;
      userSystemPrompt: string;
    }) => {
      const cleanName = patch.displayName.trim().slice(0, 80);
      const cleanRobot = patch.robotName.trim().slice(0, 40) || 'سعدون';
      const cleanPrompt = patch.userSystemPrompt.slice(0, 2000);
      setCustomization((prev) => ({
        ...prev,
        userDisplayNameOverride: cleanName,
        userAvatarDataUrl: patch.photoURL || prev.userAvatarDataUrl,
        robotName: cleanRobot,
        userSystemPrompt: cleanPrompt,
      }));
      if (cleanName) setUserFirestoreName(cleanName);
      if (patch.photoURL) setUserFirestorePhoto(patch.photoURL);
      if (user) {
        try {
          if (cleanName) {
            await updateProfile(user, { displayName: cleanName }).catch(() => undefined);
          }
          const candidatePhoto = patch.photoURL || effectiveUserAvatar || '';
          const safePhoto = candidatePhoto.length <= 200000 ? candidatePhoto : '';
          if (candidatePhoto.length > 200000) {
            reportError('حجم الصورة الشخصية كبير جداً للحفظ السحابي، تم الاحتفاظ بها محلياً فقط.');
          }
          await updateDoc(doc(db, 'users', user.uid), {
            displayName: cleanName || effectiveDisplayName,
            ...(candidatePhoto.length <= 200000 ? { photoURL: safePhoto } : {}),
            robotName: cleanRobot,
            userSystemPrompt: cleanPrompt,
            updatedAt: serverTimestamp(),
          });
        } catch (err) {
          reportError(err instanceof Error ? err.message : 'تعذر حفظ بيانات الحساب سحابياً.');
        }
      }
    },
    [effectiveDisplayName, effectiveUserAvatar, reportError, user]
  );

  const handleNewConversation = async () => {
    const conv = makeInitialConversation(effectiveRobotName);
    setChatError(null);
    setConversations((prev) => [conv, ...prev]);
    loadedConvIdRef.current = conv.id;
    setActiveConversationId(conv.id);
    setMessages([]);
    if (user) {
      try {
        await setDoc(doc(db, 'users', user.uid, 'conversations', conv.id), {
          ownerId: user.uid,
          title: conv.title,
          lastMessage: '',
          messageCount: 0,
          pinned: false,
          isolateMemory: false,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } catch {
        reportError('تعذر إنشاء المحادثة سحابياً، لكنها محفوظة محلياً على جهازك.');
      }
    }
  };

  const handleRenameConversation = useCallback(
    async (id: string, title: string) => {
      const clean = title.trim().slice(0, 100);
      if (!clean) return;
      setConversations((prev) =>
        prev.map((c) => (c.id === id ? { ...c, title: clean, updatedAt: Date.now() } : c))
      );
      if (user) {
        try {
          await updateDoc(doc(db, 'users', user.uid, 'conversations', id), {
            title: clean,
            updatedAt: serverTimestamp(),
          });
        } catch {
          // Keep local rename intact
        }
      }
    },
    [user]
  );

  const handleTogglePinConversation = useCallback(
    async (id: string) => {
      const target = conversations.find((c) => c.id === id);
      if (!target) return;
      const nextPinned = !target.pinned;
      setConversations((prev) =>
        prev.map((c) => (c.id === id ? { ...c, pinned: nextPinned } : c))
      );
      if (user) {
        try {
          await updateDoc(doc(db, 'users', user.uid, 'conversations', id), {
            pinned: nextPinned,
            updatedAt: serverTimestamp(),
          });
        } catch {
          // Keep local pin state intact
        }
      }
    },
    [conversations, user]
  );

  const handleToggleIsolateMemory = useCallback(
    async (id: string) => {
      const target = conversations.find((c) => c.id === id);
      if (!target) return;
      const nextIsolated = !target.isolateMemory;
      setConversations((prev) =>
        prev.map((c) => (c.id === id ? { ...c, isolateMemory: nextIsolated } : c))
      );
      if (user) {
        try {
          await updateDoc(doc(db, 'users', user.uid, 'conversations', id), {
            isolateMemory: nextIsolated,
            updatedAt: serverTimestamp(),
          });
        } catch {
          // Keep local isolation state intact
        }
      }
    },
    [conversations, user]
  );

  const handleDuplicateConversation = useCallback(
    async (id: string) => {
      const source = conversations.find((c) => c.id === id);
      if (!source) return;
      const now = Date.now();
      const newConv: ConversationSummary = {
        id: `conv_${now}`,
        title: `${source.title.slice(0, 88)} (نسخة)`,
        lastMessage: source.lastMessage,
        messageCount: source.messageCount,
        pinned: false,
        isolateMemory: Boolean(source.isolateMemory),
        createdAt: now,
        updatedAt: now,
      };
      const sourceMessages =
        id === activeConversationId
          ? messages
          : (await idbGetMessages(id)).length > 0
            ? await idbGetMessages(id)
            : safeLoadJson<ChatMessage[]>(`${STORAGE_KEY_MSGS_PREFIX}${id}`, []);
      setConversations((prev) => [newConv, ...prev]);
      setActiveConversationId(newConv.id);
      setMessages(sourceMessages);
      try {
        localStorage.setItem(`${STORAGE_KEY_MSGS_PREFIX}${newConv.id}`, JSON.stringify(sourceMessages));
      } catch { /* ignore */ }
      for (const m of sourceMessages) {
        void idbSaveMessage(newConv.id, m);
      }
      if (user) {
        try {
          await setDoc(doc(db, 'users', user.uid, 'conversations', newConv.id), {
            ownerId: user.uid,
            title: newConv.title,
            lastMessage: newConv.lastMessage.slice(0, 160),
            messageCount: sourceMessages.length,
            pinned: false,
            isolateMemory: Boolean(newConv.isolateMemory),
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        } catch { /* local copy saved */ }
      }
    },
    [activeConversationId, conversations, messages, user]
  );

  const handleClearConversation = useCallback((id: string) => {
    setClearChatTargetId(id);
    setConfirmClearChatOpen(true);
  }, []);

  const performClearConversation = useCallback(
    async (id: string) => {
      if (id === activeConversationId) setMessages([]);
      setConversations((prev) =>
        prev.map((c) => (c.id === id ? { ...c, lastMessage: '', messageCount: 0, updatedAt: Date.now() } : c))
      );
      try { localStorage.removeItem(`${STORAGE_KEY_MSGS_PREFIX}${id}`); } catch { /* ignore */ }
      await idbDeleteConversationMessages(id);
      if (user) {
        try {
          await updateDoc(doc(db, 'users', user.uid, 'conversations', id), {
            lastMessage: '',
            messageCount: 0,
            updatedAt: serverTimestamp(),
          });
        } catch { /* local cleared */ }
      }
    },
    [activeConversationId, user]
  );

  const handleDeleteConversation = async (id: string) => {
    const remaining = conversations.filter((c) => c.id !== id);
    const nextList = remaining.length > 0 ? remaining : [makeInitialConversation(effectiveRobotName)];
    setConversations(nextList);
    try { localStorage.removeItem(`${STORAGE_KEY_MSGS_PREFIX}${id}`); } catch { /* ignore */ }
    await idbDeleteConversationMessages(id);
    if (activeConversationId === id) {
      const nextId = remaining[0]?.id || nextList[0].id;
      if (remaining[0]?.id) void loadConversationMessages(nextId);
      else {
        setActiveConversationId(nextId);
        setMessages([]);
      }
    }
    if (user) {
      try {
        await deleteDoc(doc(db, 'users', user.uid, 'conversations', id));
      } catch {
        reportError('تم حذف المحادثة محلياً وتعذر حذف نسختها السحابية حالياً.');
      }
    }
  };

  const handleSpeakText = useCallback(
    async (text: string) => {
      if (customization.ttsProvider === 'local-speech' || isClientGeminiConfigured()) {
        const ok = live.speakLocalSpeech(text);
        if (!ok) reportError('صوت النظام المحلي غير مدعوم في هذا المتصفح.');
        return;
      }
      try {
        const res = await fetch('/api/tts', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text, voice: customization.voice }),
        });
        const data = await safeReadApiJson<{ audioBase64?: string; mimeType?: string; error?: string }>(
          res,
          'تعذر تشغيل الصوت السحابي حالياً.'
        );
        if (data.audioBase64) {
          await live.playWavBase64(data.audioBase64, data.mimeType || 'audio/wav');
        } else {
          const fallbackOk = live.speakLocalSpeech(text);
          if (!fallbackOk) {
            reportError(data.error || 'تعذر تشغيل الصوت السحابي أو المحلي.');
          }
        }
      } catch (err) {
        const fallbackOk = live.speakLocalSpeech(text);
        if (!fallbackOk) {
          reportError(err instanceof Error ? err.message : 'تعذر تشغيل الصوت حالياً.');
        }
      }
    },
    [customization.ttsProvider, customization.voice, live, reportError]
  );

  const handleChangeCustomization = useCallback(
    async (patch: Partial<RobotCustomization>) => {
      setCustomization((prev) => {
        const next = { ...prev, ...patch };
        if (
          user &&
          (patch.voice !== undefined ||
            patch.accessory !== undefined ||
            patch.accessories !== undefined ||
            patch.robotName !== undefined ||
            patch.userSystemPrompt !== undefined)
        ) {
          const normalized = normalizeAccessories(next.accessory, next.accessories);
          void updateDoc(doc(db, 'users', user.uid), {
            voice: next.voice,
            accessory: primaryAccessoryFromList(normalized),
            accessories: normalized,
            robotName: next.robotName.slice(0, 40),
            userSystemPrompt: (next.userSystemPrompt || '').slice(0, 2000),
            updatedAt: serverTimestamp(),
          }).catch(() => undefined);
        }
        return next;
      });
    },
    [user]
  );

  // Authoritative admin save handler (updates Firestore, local robotName/memory, and active Live session!)
  const handleSaveGlobalSettings = useCallback(
    async (next: GlobalRobotSettings) => {
      const cleanName = (next.appName || 'سعدون').trim().slice(0, 40) || 'سعدون';
      const payload: GlobalRobotSettings = {
        ...next,
        appName: cleanName,
      };
      await setDoc(doc(db, 'settings', 'globalConfig'), {
        ...payload,
        updatedAt: serverTimestamp(),
      });
      setGlobalSettings(payload);
      const ov = parseSiteOverrides(payload.siteConfigJson);
      void handleChangeCustomization({
        robotName: cleanName,
        voice: payload.defaultVoice,
        enableSearchGrounding: payload.searchEnabledByDefault,
        ...(ov.defaultThemeMode ? { themeMode: ov.defaultThemeMode } : {}),
        ...(ov.defaultFaceTheme ? { theme: ov.defaultFaceTheme } : {}),
        ...(ov.defaultCustomFaceColor ? { customFaceColor: ov.defaultCustomFaceColor } : {}),
        ...(ov.defaultAccessory ? { accessory: ov.defaultAccessory } : {}),
      });
      live.sendLiveContextUpdate(
        combineGlobalAndUserMemory(ov.globalMemoryNotes, memorySummary),
        { robotName: cleanName, globalSystemPrompt: payload.globalSystemPrompt }
      );
    },
    [handleChangeCustomization, live, memorySummary]
  );

  const executeLocalCommand = useCallback(
    (cmd: LocalCommand): string | null => {
      switch (cmd.action) {
        case 'open_settings':
          setActiveTab('customize');
          return 'تم فتح صفحة الإعدادات والتخصيص محلياً.';
        case 'toggle_theme':
          void handleChangeCustomization({
            themeMode: customization.themeMode === 'dark' ? 'light' : 'dark',
          });
          return `تم التبديل إلى المظهر ${customization.themeMode === 'dark' ? 'الفاتح' : 'الداكن'} محلياً.`;
        case 'resize_up':
          void handleChangeCustomization({
            faceScale: Math.min(1.25, Number((customization.faceScale + 0.1).toFixed(2))),
          });
          return 'تم تكبير وجه الروبوت.';
        case 'resize_down':
          void handleChangeCustomization({
            faceScale: Math.max(0.7, Number((customization.faceScale - 0.1).toFixed(2))),
          });
          return 'تم تصغير وجه الروبوت.';
        case 'open_camera':
          setActiveTab('guard');
          void startCameraRef.current();
          return 'تم فتح وتشغيل الكاميرا الحية للتعرف على الأوجه والأشياء.';
        case 'stop_camera':
          stopCameraRef.current();
          setActiveTab('face');
          return 'تم إيقاف الكاميرا والعودة للواجهة الرئيسية.';
        case 'open_diagnostics':
          if (!isAdmin) return 'لوحة التشخيص متاحة لحساب المطور فقط.';
          setActiveTab('diagnostics');
          return 'تم فتح لوحة التشخيص الذاتي.';
        case 'open_chat':
          setActiveTab('chat');
          return 'تم فتح الدردشة النصية.';
        case 'clear_chat':
          setClearChatTargetId(activeConversationId);
          setConfirmClearChatOpen(true);
          return 'الرجاء تأكيد مسح المحادثة الحالية من نافذة التأكيد.';
        case 'custom_reply':
          return cmd.reply || 'تم تنفيذ الأمر المحلي.';
        default:
          return null;
      }
    },
    [activeConversationId, customization.faceScale, customization.themeMode, handleChangeCustomization, isAdmin]
  );

  const pushGuestLoginMessage = useCallback(
    (userText?: string) => {
      const now = Date.now();
      const introText = `أهلاً بيك يا هندسة! أنا **${effectiveRobotName}**، روبوت ذكي ومساعد شخصي مصري من ابتكار وتطوير **${PERMANENT_DEVELOPER_NAME}**. بساعدك في الدردشة الصوتية والنصية، تحليل الصور والملفات، البرمجة والإلكترونيات، والتحكم الكامل في الواجهة.\n\n**يجب تسجيل الدخول لاستكمال المحادثة** واستخدام كل المزايا وحفظ محادثاتك ورصيدك بأمان.`;
      const botMsg: ChatMessage = {
        id: `m_auth_${now + 1}`,
        role: 'assistant',
        text: introText,
        actions: [{ label: 'تسجيل الدخول الآن', action: 'open_auth' }],
        mood: 'happy',
        createdAt: now + 1,
      };
      if (userText) {
        const userMsg: ChatMessage = { id: `m_u_${now}`, role: 'user', text: userText, createdAt: now };
        setMessages((prev) => [...prev, userMsg, botMsg]);
      } else {
        setMessages((prev) => [...prev, botMsg]);
      }
      setMoodOverride('happy');
      setTimeout(() => setMoodOverride(null), 2600);
    },
    [effectiveRobotName]
  );

  const handleGenerateOrEditImage = useCallback(
    async (prompt: string, sourceImageDataUrl?: string, aspectRatio = '1:1', setAsRobotAvatar = false) => {
      setChatError(null);
      if (!user) {
        pushGuestLoginMessage(prompt);
        return;
      }
      if (isCurrentUserBanned) {
        setChatError(`حسابك موقوف مؤقتاً: ${userBanInfo.banReason || 'راجع إدارة النظام.'}`);
        return;
      }
      if (!effectiveFlags.imageGen) {
        setChatError('ميزة توليد وتعديل الصور متوقفة حالياً لهذا الحساب من قبل الإدارة.');
        return;
      }
      const allowed = await consumeCredit();
      if (!allowed) return;
      const now = Date.now();
      const userMsg: ChatMessage = {
        id: `m_u_${now}`,
        role: 'user',
        text: setAsRobotAvatar
          ? `اصنع صورة جديدة للروبوت: ${prompt}`
          : sourceImageDataUrl
            ? `عدّل الصورة: ${prompt}`
            : `ارسم صورة: ${prompt}`,
        attachments: sourceImageDataUrl
          ? [{ id: `src_${now}`, name: 'source-image.png', mimeType: 'image/png', kind: 'image', dataUrl: sourceImageDataUrl }]
          : undefined,
        createdAt: now,
      };
      setMessages((prev) => [...prev, userMsg]);
      setIsGeneratingImage(true);
      setPendingImageGen({
        prompt,
        isEdit: Boolean(sourceImageDataUrl),
        aspectRatio,
        startedAt: Date.now(),
        completing: false,
      });
      setMoodOverride('thinking');
      void persistMessage(activeConversationId, userMsg, messages.length === 0 ? prompt.slice(0, 42) : undefined);

      try {
        let imgUrl = '';
        let replyText = '';

        if (isClientGeminiConfigured()) {
          try {
            const result = await generateGeminiImageClient({
              prompt,
              sourceImageDataUrl,
              aspectRatio,
            });
            imgUrl = result.imageUrl;
            replyText = result.text;
          } catch (clientImgErr) {
            try {
              const res = await fetch('/api/images/generate', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  prompt,
                  sourceImage: sourceImageDataUrl,
                  aspectRatio,
                }),
              });
              const data = await safeReadApiJson<{ imageUrl?: string; imageDataUrl?: string; text?: string; error?: string }>(
                res,
                'تعذر إنشاء الصورة حالياً.'
              );
              imgUrl = String(data.imageUrl || data.imageDataUrl || '');
              replyText = String(data.text || '');
              if (!imgUrl) throw clientImgErr;
            } catch {
              throw clientImgErr;
            }
          }
        } else {
          const res = await fetch('/api/images/generate', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              prompt,
              sourceImage: sourceImageDataUrl,
              aspectRatio,
            }),
          });
          const data = await safeReadApiJson<{ imageUrl?: string; imageDataUrl?: string; text?: string; error?: string }>(
            res,
            'تعذر إنشاء الصورة حالياً.'
          );
          imgUrl = String(data.imageUrl || data.imageDataUrl || '');
          replyText = String(data.text || '');
        }

        if (!imgUrl) {
          throw new Error('لم يتم استلام بيانات صورة صالحة. تأكد من إعداد مفتاح VITE_GEMINI_API_KEY.');
        }

        // Let the Gemini-style shimmering card smoothly finish at 100% before revealing the image
        setPendingImageGen((prev) => (prev ? { ...prev, completing: true } : null));
        await new Promise((resolve) => setTimeout(resolve, 420));

        if (setAsRobotAvatar && imgUrl) {
          void handleChangeCustomization({
            robotAvatarDataUrl: imgUrl,
            useCustomRobotAvatar: true,
          });
        }
        const botMsg: ChatMessage = {
          id: `m_img_${Date.now()}`,
          role: 'assistant',
          text: setAsRobotAvatar
            ? 'تم إنشاء الصورة الجديدة وتعيينها كصورتي فوراً يا هندسة!'
            : replyText || (sourceImageDataUrl ? 'تم تعديل الصورة بنجاح يا هندسة!' : 'تم إنشاء الصورة بنجاح يا هندسة!'),
          generatedImageUrl: imgUrl,
          imagePrompt: prompt,
          imageSourceUrl: sourceImageDataUrl || null,
          imageAspectRatio: aspectRatio,
          mood: 'happy',
          createdAt: Date.now(),
        };
        setMessages((prev) => [...prev, botMsg]);
        setConversations((prev) =>
          prev.map((c) =>
            c.id === activeConversationId
              ? {
                  ...c,
                  lastMessage: botMsg.text.slice(0, 120),
                  messageCount: c.messageCount + 2,
                  updatedAt: Date.now(),
                }
              : c
          )
        );
        void persistMessage(activeConversationId, botMsg);
        if (autoSpeakEnabled) void handleSpeakText(botMsg.text);
        setMoodOverride('happy');
        setTimeout(() => setMoodOverride(null), 2600);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'تعذر إنشاء الصورة حالياً.';
        setChatError(msg);
        reportError(msg);
        const errMsg: ChatMessage = {
          id: `m_err_${Date.now()}`,
          role: 'assistant',
          text: `معذرة يا هندسة، مقدرتش أطلع الصورة المرة دي.\nالسبب: ${msg}`,
          mood: 'sad',
          createdAt: Date.now(),
        };
        setMessages((prev) => [...prev, errMsg]);
        setMoodOverride('sad');
        setTimeout(() => setMoodOverride(null), 2200);
      } finally {
        setPendingImageGen(null);
        setIsGeneratingImage(false);
      }
    },
    [activeConversationId, autoSpeakEnabled, consumeCredit, handleChangeCustomization, handleSpeakText, messages.length, persistMessage, pushGuestLoginMessage, reportError, user]
  );

  const handleSendChat = useCallback(
    async (text: string, attachments?: ChatAttachment[]) => {
      setChatError(null);
      if (!user) {
        pushGuestLoginMessage(text);
        return;
      }
      if (isCurrentUserBanned) {
        setChatError(`حسابك موقوف: ${userBanInfo.banReason || 'راجع إدارة النظام.'}`);
        return;
      }
      const now = Date.now();
      const hasAttachments = Array.isArray(attachments) && attachments.length > 0;

      // Auto-route explicit image generation prompts (e.g. "ارسم...", "اصنع صورة...") to image gen
      if (text.trim() && !(attachments || []).some((a) => a.kind !== 'image')) {
        const detected = detectImageGenerationIntent(text);
        if (detected.isImageRequest) {
          const srcImg = (attachments || []).find((a) => a.kind === 'image' && a.dataUrl)?.dataUrl;
          await handleGenerateOrEditImage(detected.prompt || text, srcImg, '1:1');
          return;
        }
      }

      const userMsg: ChatMessage = {
        id: `m_u_${now}`,
        role: 'user',
        text,
        attachments: hasAttachments ? attachments : undefined,
        createdAt: now,
      };

      // Only match local/natural commands when the user isn't uploading a file/image or asking to visit a URL
      const hasUrlInText = detectWebSearchIntent(text).hasUrl;
      if (!hasAttachments && !hasUrlInText) {
        const matchedCmd = matchLocalCommand(text, customCommands, effectiveRobotName);
        if (matchedCmd) {
          const reply = executeLocalCommand(matchedCmd);
          if (reply) {
            const botMsg: ChatMessage = {
              id: `m_a_${Date.now()}`,
              role: 'assistant',
              text: `${reply} (أمر محلي)`,
              mood: 'calm',
              createdAt: Date.now(),
            };
            setMessages((prev) => [...prev, userMsg, botMsg]);
            void persistMessage(activeConversationId, userMsg);
            void persistMessage(activeConversationId, botMsg);
            if (autoSpeakEnabled) void handleSpeakText(botMsg.text);
            return;
          }
        }

        const visionIntent = detectVisionQuestionIntent(text);
        if (visionIntent && effectiveFlags.guardCamera) {
          if (visionIntent.kind === 'enroll_face') {
            const res = await handleEnrollFromLiveRef.current(visionIntent.name);
            const botMsg: ChatMessage = {
              id: `m_a_${Date.now()}`,
              role: 'assistant',
              text: res.message,
              mood: res.ok ? 'happy' : 'thinking',
              actions: res.ok ? undefined : [{ label: 'افتح الكاميرا لتسجيل الوجه', action: 'navigate', target: 'guard' }],
              createdAt: Date.now(),
            };
            setMessages((prev) => [...prev, userMsg, botMsg]);
            void persistMessage(activeConversationId, userMsg);
            void persistMessage(activeConversationId, botMsg);
            if (autoSpeakEnabled) void handleSpeakText(botMsg.text);
            return;
          }

          setIsSendingChat(true);
          setMoodOverride('thinking');
          setMessages((prev) => [...prev, userMsg]);
          void persistMessage(activeConversationId, userMsg);
          try {
            const answer = await handleVisionQueryRef.current(visionIntent.question);
            if (answer) {
              const botMsg: ChatMessage = {
                id: `m_a_${Date.now()}`,
                role: 'assistant',
                text: answer,
                mood: 'happy',
                actions: [{ label: 'عرض الكاميرا الحية', action: 'navigate', target: 'guard' }],
                createdAt: Date.now(),
              };
              setMessages((prev) => [...prev, botMsg]);
              void persistMessage(activeConversationId, botMsg);
              if (autoSpeakEnabled) void handleSpeakText(answer);
              setMoodOverride('happy');
              setTimeout(() => setMoodOverride(null), 2600);
              return;
            }
          } finally {
            setIsSendingChat(false);
          }
          const failMsg: ChatMessage = {
            id: `m_a_${Date.now()}`,
            role: 'assistant',
            text: 'افتح الكاميرا من تبويب «الكاميرا» واسمح للمتصفح بالوصول عشان أقدر أشوفك وأوصفلك كل اللي قدامي.',
            mood: 'calm',
            actions: [{ label: 'فتح الكاميرا الآن', action: 'navigate', target: 'guard' }],
            createdAt: Date.now(),
          };
          setMessages((prev) => [...prev, failMsg]);
          void persistMessage(activeConversationId, failMsg);
          if (autoSpeakEnabled) void handleSpeakText(failMsg.text);
          return;
        }

        const natural = matchNaturalAppIntent(text);
        if (natural) {
          let replyText = natural.reply;
          let attachedActions: AIActionButton[] | undefined;
          if (natural.kind === 'device_info' && natural.deviceQuery) {
            const snap = await readDeviceSnapshot();
            replyText = formatDirectDeviceReply(snap, natural.deviceQuery, {
              remainingCredits,
              dailyLimit: effectiveDailyLimit,
              dailyUsed: effectiveDailyUsed,
              bonusCredits: effectiveBonusCredits,
              isAdmin,
            });
          } else if (natural.kind === 'action' && natural.action) {
            executeAiActionRef.current(natural.action);
            attachedActions = [natural.action];
          }
          const botMsg: ChatMessage = {
            id: `m_a_${Date.now()}`,
            role: 'assistant',
            text: replyText,
            actions: attachedActions,
            mood: 'happy',
            createdAt: Date.now(),
          };
          setMessages((prev) => [...prev, userMsg, botMsg]);
          setConversations((prev) =>
            prev.map((c) =>
              c.id === activeConversationId
                ? {
                    ...c,
                    title: c.messageCount === 0 ? text.slice(0, 42) : c.title,
                    lastMessage: replyText.slice(0, 120),
                    messageCount: c.messageCount + 2,
                    updatedAt: Date.now(),
                  }
                : c
            )
          );
          void persistMessage(activeConversationId, userMsg, messages.length === 0 ? text.slice(0, 42) : undefined);
          void persistMessage(activeConversationId, botMsg);
          if (autoSpeakEnabled) void handleSpeakText(replyText);
          return;
        }
      }

      // Enforce daily credit balance (admins bypass)
      const allowed = await consumeCredit();
      if (!allowed) return;

      const isFirst = messages.length === 0;
      const titleCandidate = (text || attachments?.[0]?.name || 'محادثة جديدة').slice(0, 42);
      setMessages((prev) => [...prev, userMsg]);
      setIsSendingChat(true);
      setMoodOverride('thinking');

      setConversations((prev) =>
        prev.map((c) =>
          c.id === activeConversationId
            ? {
                ...c,
                title: isFirst ? titleCandidate : c.title,
                lastMessage: (text || attachments?.[0]?.name || '').slice(0, 120),
                messageCount: c.messageCount + 1,
                updatedAt: now,
              }
            : c
        )
      );
      void persistMessage(activeConversationId, userMsg, isFirst ? titleCandidate : undefined);

      const streamMsgId = `m_a_${Date.now()}`;
      let streamBubbleAdded = false;

      try {
        const deviceContext = await getDeviceContextString();
        let replyText = '';
        let sources: ChatMessage['sources'] = [];
        let searchQueries: string[] = [];
        let safeActions: AIActionButton[] = [];

        if (isClientGeminiConfigured()) {
          try {
            const result = await sendGeminiChatClient({
              robotName: effectiveRobotName,
              message: text,
              history: messages.slice(-12).map((m) => ({ role: m.role, text: m.text })),
              enableSearch: customization.enableSearchGrounding && effectiveFlags.webSearch,
              userName: effectiveDisplayName !== 'مستخدم' ? effectiveDisplayName : undefined,
              memorySummary: effectiveMemorySummary,
              deviceContext,
              globalSystemPrompt: globalSettings.globalSystemPrompt,
              userSystemPrompt: customization.userSystemPrompt,
              attachments: hasAttachments ? attachments : undefined,
              onTextChunk: (partial) => {
                if (!partial) return;
                if (!streamBubbleAdded) {
                  streamBubbleAdded = true;
                  setMessages((prev) => [
                    ...prev,
                    {
                      id: streamMsgId,
                      role: 'assistant',
                      text: partial,
                      mood: 'speaking',
                      createdAt: Date.now(),
                    },
                  ]);
                } else {
                  setMessages((prev) =>
                    prev.map((m) => (m.id === streamMsgId ? { ...m, text: partial } : m))
                  );
                }
              },
            });
            replyText = result.text;
            sources = result.sources;
            searchQueries = result.searchQueries || [];
            safeActions = result.actions;
          } catch (clientChatErr) {
            try {
              const res = await fetch('/api/chat', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  robotName: effectiveRobotName,
                  message: text,
                  history: messages.slice(-10).map((m) => ({ role: m.role, text: m.text })),
                  enableSearch: customization.enableSearchGrounding && effectiveFlags.webSearch,
                  userName: effectiveDisplayName !== 'مستخدم' ? effectiveDisplayName : undefined,
                  memorySummary: effectiveMemorySummary,
                  deviceContext,
                  globalSystemPrompt: globalSettings.globalSystemPrompt,
                  userSystemPrompt: customization.userSystemPrompt,
                  attachments: hasAttachments ? attachments : undefined,
                }),
              });
              const data = await safeReadApiJson<{
                text?: string;
                sources?: ChatMessage['sources'];
                searchQueries?: string[];
                actions?: AIActionButton[];
                error?: string;
              }>(res, 'تعذر الحصول على رد.');
              replyText = String(data.text || '');
              sources = Array.isArray(data.sources) ? data.sources : [];
              searchQueries = Array.isArray(data.searchQueries) ? data.searchQueries : [];
              safeActions = Array.isArray(data.actions) ? data.actions : [];
              if (!replyText.trim()) throw clientChatErr;
            } catch {
              throw clientChatErr;
            }
          }
        } else {
          const res = await fetch('/api/chat', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              robotName: effectiveRobotName,
              message: text,
              history: messages.slice(-10).map((m) => ({ role: m.role, text: m.text })),
              enableSearch: customization.enableSearchGrounding,
              userName: effectiveDisplayName !== 'مستخدم' ? effectiveDisplayName : undefined,
              memorySummary: effectiveMemorySummary,
              deviceContext,
              globalSystemPrompt: globalSettings.globalSystemPrompt,
              userSystemPrompt: customization.userSystemPrompt,
              attachments: hasAttachments ? attachments : undefined,
            }),
          });
          const data = await safeReadApiJson<{
            text?: string;
            sources?: ChatMessage['sources'];
            searchQueries?: string[];
            actions?: AIActionButton[];
            error?: string;
          }>(res, 'تعذر الحصول على رد.');
          replyText = String(data.text || '');
          sources = Array.isArray(data.sources) ? data.sources : [];
          searchQueries = Array.isArray(data.searchQueries) ? data.searchQueries : [];
          safeActions = Array.isArray(data.actions) ? data.actions : [];
        }

        const inferred = customization.enableRuleBasedMood ? inferMoodFromText(replyText) : 'speaking';
        const botMsg: ChatMessage = {
          id: streamMsgId,
          role: 'assistant',
          text: replyText,
          codeSnippet: extractFirstCodeBlock(replyText),
          sources,
          searchQueries: searchQueries.length > 0 ? searchQueries : undefined,
          actions: safeActions,
          mood: inferred,
          createdAt: Date.now(),
        };

        if (streamBubbleAdded) {
          setMessages((prev) => prev.map((m) => (m.id === streamMsgId ? botMsg : m)));
        } else {
          setMessages((prev) => [...prev, botMsg]);
        }

        setMoodOverride(inferred);
        setTimeout(() => setMoodOverride(null), 2600);
        setConversations((prev) =>
          prev.map((c) =>
            c.id === activeConversationId
              ? {
                  ...c,
                  lastMessage: replyText.slice(0, 120),
                  messageCount: c.messageCount + 1,
                  updatedAt: Date.now(),
                }
              : c
          )
        );
        void persistMessage(activeConversationId, botMsg);

        if (autoSpeakEnabled && replyText) {
          void handleSpeakText(replyText);
        }

        // Auto-execute allowlisted safe in-app actions (never external URLs)
        for (const act of safeActions) {
          if (act.autoRun && act.action !== 'open_url') {
            executeAiActionRef.current(act);
          }
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'حصل خطأ في الاتصال بـ Gemini API.';
        setChatError(msg);
        reportError(msg);
        const errMsg: ChatMessage = {
          id: `m_err_${Date.now()}`,
          role: 'assistant',
          text: `مقدرتش أرد على رسالتك حالياً يا هندسة.\nالسبب: ${msg}`,
          mood: 'sad',
          createdAt: Date.now(),
        };
        if (streamBubbleAdded) {
          setMessages((prev) => prev.map((m) => (m.id === streamMsgId ? errMsg : m)));
        } else {
          setMessages((prev) => [...prev, errMsg]);
        }
        setMoodOverride('sad');
        setTimeout(() => setMoodOverride(null), 2200);
      } finally {
        setIsSendingChat(false);
      }
    },
    [
      activeConversationId,
      autoSpeakEnabled,
      consumeCredit,
      customCommands,
      customization.enableRuleBasedMood,
      customization.enableSearchGrounding,
      customization.userSystemPrompt,
      effectiveBonusCredits,
      effectiveDailyLimit,
      effectiveDailyUsed,
      effectiveDisplayName,
      effectiveMemorySummary,
      effectiveRobotName,
      executeLocalCommand,
      getDeviceContextString,
      globalSettings.globalSystemPrompt,
      handleGenerateOrEditImage,
      handleSpeakText,
      isAdmin,
      messages,
      persistMessage,
      pushGuestLoginMessage,
      remainingCredits,
      reportError,
      user,
    ]
  );

  const handleAddMemory = useCallback(
    async (content: string, category: MemoryFact['category']) => {
      if (!customization.memoryEnabled) return;
      const now = Date.now();
      const fact: MemoryFact = {
        id: `mem_${now}`,
        content: content.slice(0, 400),
        category,
        createdAt: now,
        updatedAt: now,
      };
      setMemories((prev) => {
        const next = [fact, ...prev];
        live.sendLiveContextUpdate(next.slice(0, 20).map((m) => `- ${m.content}`).join('\n'));
        return next;
      });
      if (user) {
        if (!navigator.onLine) {
          await idbEnqueueSync({ dedupeKey: `mem_upsert_${fact.id}`, type: 'memory_upsert', payload: fact as unknown as Record<string, unknown> });
          setSyncQueue(await idbGetSyncQueue());
          return;
        }
        try {
          await setDoc(doc(db, 'users', user.uid, 'memories', fact.id), {
            ownerId: user.uid,
            content: fact.content,
            category: fact.category,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        } catch {
          await idbEnqueueSync({ dedupeKey: `mem_upsert_${fact.id}`, type: 'memory_upsert', payload: fact as unknown as Record<string, unknown> });
          setSyncQueue(await idbGetSyncQueue());
        }
      }
    },
    [customization.memoryEnabled, live, user]
  );

  const handleDeleteMemory = useCallback(
    async (id: string) => {
      await idbAddTombstone(id);
      setMemories((prev) => prev.filter((m) => m.id !== id));
      if (user) {
        if (!navigator.onLine) {
          await idbEnqueueSync({ dedupeKey: `mem_del_${id}`, type: 'memory_delete', payload: { id } });
          setSyncQueue(await idbGetSyncQueue());
          return;
        }
        try {
          await deleteDoc(doc(db, 'users', user.uid, 'memories', id));
        } catch {
          await idbEnqueueSync({ dedupeKey: `mem_del_${id}`, type: 'memory_delete', payload: { id } });
          setSyncQueue(await idbGetSyncQueue());
        }
      }
    },
    [user]
  );

  const handleDeleteAllMemories = useCallback(async () => {
    const ids = memories.map((m) => m.id);
    await idbClearAllMemoriesAndRecordTombstones(ids);
    setMemories([]);
    live.sendLiveContextUpdate('');
    if (user) {
      for (const id of ids) {
        if (!navigator.onLine) {
          await idbEnqueueSync({ dedupeKey: `mem_del_${id}`, type: 'memory_delete', payload: { id } });
        } else {
          try { await deleteDoc(doc(db, 'users', user.uid, 'memories', id)); } catch {
            await idbEnqueueSync({ dedupeKey: `mem_del_${id}`, type: 'memory_delete', payload: { id } });
          }
        }
      }
      setSyncQueue(await idbGetSyncQueue());
    }
  }, [live, memories, user]);

  const handleAddCommand = useCallback(async (phrase: string, action: LocalCommand['action'], reply?: string) => {
    const cmd: LocalCommand = {
      id: `cmd_${Date.now()}`,
      phrase: phrase.slice(0, 60),
      action,
      reply: reply?.slice(0, 200),
      builtIn: false,
      createdAt: Date.now(),
    };
    setCustomCommands((prev) => [...prev, cmd]);
    await idbSaveCommand(cmd);
  }, []);

  const handleDeleteCommand = useCallback(async (id: string) => {
    setCustomCommands((prev) => prev.filter((c) => c.id !== id));
    await idbDeleteCommand(id);
  }, []);

  const handleSaveReferencePhoto = (dataUrl: string | null) => {
    setReferencePhoto(dataUrl);
    try {
      if (dataUrl) localStorage.setItem(STORAGE_KEY_REF_PHOTO, dataUrl);
      else localStorage.removeItem(STORAGE_KEY_REF_PHOTO);
    } catch { /* ignore */ }
  };

  const handleGuardEvent = useCallback(
    (event: GuardEvent, speakGreeting = false) => {
      setGuardLogs((prev) => [event, ...prev].slice(0, 30));
      if (speakGreeting && event.summary) void handleSpeakText(event.summary);
      if (user) {
        void setDoc(doc(db, 'users', user.uid, 'guardLogs', event.id), {
          ownerId: user.uid,
          recognized: event.recognized,
          isDeveloper: event.isDeveloper,
          alertLevel: event.alertLevel,
          summary: event.summary.slice(0, 400),
          createdAt: serverTimestamp(),
        }).catch(() => undefined);
      }
    },
    [handleSpeakText, user]
  );

  const handleAddKnownFace = useCallback(
    async (faceInput: Omit<KnownFace, 'id' | 'createdAt'>) => {
      const id = `face_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      const record: KnownFace = {
        id,
        name: faceInput.name.trim().slice(0, 60),
        relation: faceInput.relation?.trim().slice(0, 60) || undefined,
        photoDataUrl: faceInput.photoDataUrl,
        createdAt: Date.now(),
      };
      setKnownFaces((prev) => [record, ...prev.filter((f) => f.id !== id)].slice(0, 12));
      if (user) {
        await setDoc(doc(db, 'users', user.uid, 'knownFaces', id), {
          id,
          ownerId: user.uid,
          name: record.name,
          ...(record.relation ? { relation: record.relation } : {}),
          photoDataUrl: record.photoDataUrl,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        }).catch(() => undefined);
      }
    },
    [user]
  );

  const handleDeleteKnownFace = useCallback(
    async (id: string) => {
      setKnownFaces((prev) => prev.filter((f) => f.id !== id));
      if (user) {
        await deleteDoc(doc(db, 'users', user.uid, 'knownFaces', id)).catch(() => undefined);
      }
    },
    [user]
  );

  const liveVision = useLiveVision({
    knownFaces,
    onGuardEvent: handleGuardEvent,
    onMoodChange: (m) => {
      setMoodOverride(m);
      if (m !== 'alert') setTimeout(() => setMoodOverride(null), 3000);
    },
    onReportError: reportError,
    onSpeakGreeting: (greetingText) => {
      if (autoSpeakEnabled) void handleSpeakText(greetingText);
    },
    onSendLiveVideoFrame: live.sendVideoFrame,
    liveVoiceActive: live.isActive,
  });

  getVisionContextRef.current = liveVision.getVisionContextText;
  startCameraRef.current = liveVision.startCamera;
  stopCameraRef.current = liveVision.stopCamera;

  handleVisionQueryRef.current = async (question?: string) => {
    if (!liveVision.cameraActive) {
      const started = await liveVision.startCamera();
      if (!started) return null;
      await new Promise((r) => setTimeout(r, 950));
    }
    const result = await liveVision.analyzeFrame(question);
    if (!result) return null;
    const objLine = result.objects.length > 0 ? `\n\nالأشياء المرئية: ${result.objects.join('، ')}.` : '';
    return `${result.answer || result.sceneDescription}${objLine}`;
  };

  handleEnrollFromLiveRef.current = async (name: string) => {
    if (!liveVision.cameraActive) {
      const started = await liveVision.startCamera();
      if (!started) {
        return { ok: false, message: 'اسمح للكاميرا الأول من تبويب «الكاميرا» عشان ألتقط صورتك وأحفظ وجهك.' };
      }
      await new Promise((r) => setTimeout(r, 950));
    }
    const frame = liveVision.captureFrameDataUrl(380, 0.82);
    if (!frame) {
      return { ok: false, message: 'الكاميرا لسه بتجهّز — جرب تاني بعد ثانية.' };
    }
    const compressed = await compressFacePhoto(frame, 300, 0.78);
    await handleAddKnownFace({ name, photoDataUrl: compressed });
    return { ok: true, message: `تمام! حفظت وجهك باسم **${name}** عندي. كل ما تظهر قدام الكاميرا هعرفك على طول!` };
  };

  const stopScreenRecord = useCallback(() => {
    try {
      if (screenRecorderRef.current && screenRecorderRef.current.state !== 'inactive') {
        screenRecorderRef.current.stop();
      }
    } catch { /* ignore */ }
    if (screenStreamRef.current) {
      screenStreamRef.current.getTracks().forEach((t) => t.stop());
      screenStreamRef.current = null;
    }
    setIsRecordingScreen(false);
  }, []);

  const startScreenRecord = useCallback(async () => {
    if (isRecordingScreen) return;
    if (!navigator.mediaDevices?.getDisplayMedia || typeof MediaRecorder === 'undefined') {
      reportError('متصفحك الحالي لا يدعم تسجيل الشاشة (getDisplayMedia).');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true });
      screenStreamRef.current = stream;
      screenChunksRef.current = [];
      const preferredMime = MediaRecorder.isTypeSupported('video/webm;codecs=vp9')
        ? 'video/webm;codecs=vp9'
        : MediaRecorder.isTypeSupported('video/webm')
          ? 'video/webm'
          : MediaRecorder.isTypeSupported('video/mp4')
            ? 'video/mp4'
            : undefined;
      const recorder = preferredMime
        ? new MediaRecorder(stream, { mimeType: preferredMime })
        : new MediaRecorder(stream);
      screenRecorderRef.current = recorder;
      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) screenChunksRef.current.push(ev.data);
      };
      recorder.onstop = () => {
        const blob = new Blob(screenChunksRef.current, { type: 'video/webm' });
        if (blob.size > 0) {
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url;
          a.download = `saadoun-screen-${Date.now()}.webm`;
          a.click();
          setTimeout(() => URL.revokeObjectURL(url), 4000);
        }
        screenChunksRef.current = [];
        if (screenStreamRef.current) {
          screenStreamRef.current.getTracks().forEach((t) => t.stop());
          screenStreamRef.current = null;
        }
        setIsRecordingScreen(false);
      };
      stream.getVideoTracks()[0]?.addEventListener('ended', () => stopScreenRecord());
      recorder.start(1000);
      setIsRecordingScreen(true);
    } catch {
      reportError('تم إلغاء اختيار الشاشة أو تعذر بدء التسجيل.');
      setIsRecordingScreen(false);
    }
  }, [isRecordingScreen, reportError, stopScreenRecord]);

  const toggleFullscreen = async () => {
    if (!isFullscreen) {
      setIsFullscreen(true);
      setActiveTab('face');
      try { await document.documentElement.requestFullscreen?.(); } catch { /* fallback CSS fullscreen */ }
    } else {
      setIsFullscreen(false);
      try { if (document.fullscreenElement) await document.exitFullscreen?.(); } catch { /* ignore */ }
    }
  };

  useEffect(() => {
    const onFsChange = () => {
      if (!document.fullscreenElement && isFullscreen) setIsFullscreen(false);
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, [isFullscreen]);

  useEffect(() => {
    handleAddMemoryRef.current = handleAddMemory;
  }, [handleAddMemory]);

  useEffect(() => {
    handleGenerateAvatarRef.current = (prompt: string) => handleGenerateOrEditImage(prompt, undefined, '1:1', true);
    handleGenerateImageRef.current = (prompt: string, aspectRatio = '1:1') => {
      // If user recently attached an image in chat, offer editing on it automatically
      const lastImg = [...messages].reverse().find((m) =>
        m.role === 'user' && m.attachments?.some((a) => a.kind === 'image' && a.dataUrl)
      )?.attachments?.find((a) => a.kind === 'image' && a.dataUrl)?.dataUrl;
      const wantsEdit = /عدّل|عدل|غيّر|غير|شيل|أضف|اضف|خليها|edit|change|remove|add/i.test(prompt);
      return handleGenerateOrEditImage(prompt, wantsEdit ? lastImg : undefined, aspectRatio || '1:1', false);
    };
  }, [handleGenerateOrEditImage, messages]);

  useEffect(() => {
    handleSendChatRef.current = (text: string) => handleSendChat(text);
    handlePostAssistantMessageRef.current = (text: string) => {
      const now = Date.now();
      const botMsg: ChatMessage = {
        id: `m_live_${now}`,
        role: 'assistant',
        text: text.slice(0, 2000),
        codeSnippet: extractFirstCodeBlock(text),
        mood: 'speaking',
        createdAt: now,
      };
      setMessages((prev) => [...prev, botMsg]);
      void persistMessage(activeConversationId, botMsg);
    };
  }, [activeConversationId, handleSendChat, persistMessage]);

  useEffect(() => {
    if (user && guestLiveNotice) setGuestLiveNotice(false);
  }, [guestLiveNotice, user]);

  const handleStartLiveSession = useCallback(async () => {
    if (!user) {
      setGuestLiveNotice(true);
      setMoodOverride('happy');
      setTimeout(() => setMoodOverride(null), 2600);
      return;
    }
    if (isCurrentUserBanned) {
      reportError(`حسابك موقوف: ${userBanInfo.banReason || 'راجع إدارة النظام.'}`);
      return;
    }
    if (!effectiveFlags.liveVoice) {
      reportError('ميزة المحادثة الصوتية الحية متوقفة لهذا الحساب من قبل الإدارة.');
      return;
    }
    setGuestLiveNotice(false);
    const allowed = await consumeCredit();
    if (!allowed) return;
    await live.startSession();
  }, [consumeCredit, effectiveFlags.liveVoice, isCurrentUserBanned, live, reportError, user, userBanInfo.banReason]);

  // Compute live face mood
  const currentMood: RobotMood = useMemo(() => {
    if (moodOverride) return moodOverride;
    if (live.isSpeaking) return 'speaking';
    if (live.isUserTalking || (live.isActive && !live.isMuted)) return 'listening';
    if (live.isConnecting || isSendingChat || isGeneratingImage) return 'thinking';
    return 'idle';
  }, [isGeneratingImage, isSendingChat, live.isActive, live.isConnecting, live.isMuted, live.isSpeaking, live.isUserTalking, moodOverride]);

  const pip = usePiP({
    robotName: effectiveRobotName,
    mood: currentMood,
    moodLabel: MOOD_LABELS[currentMood],
    theme: customization.theme,
    customFaceColor: customization.customFaceColor,
    accessory: customization.accessory,
    accessories: customization.accessories,
    audioLevelRef: live.audioLevelRef,
    spectrumRef: live.spectrumRef,
    isLiveActive: live.isActive || live.isConnecting,
    isMuted: live.isMuted,
    isSpeaking: live.isSpeaking,
    onToggleLive: () => {
      if (live.isActive || live.isConnecting) live.stopSession();
      else void handleStartLiveSession();
    },
    onStartLive: () => {
      if (!live.isActive && !live.isConnecting) {
        void handleStartLiveSession();
      }
    },
    onStopLive: () => {
      live.stopSession();
    },
    onToggleMute: live.toggleMute,
    onStopSpeaking: live.stopAllPlayback,
    onOpenChat: () => setActiveTab('chat'),
    onToggleFullscreen: () => void toggleFullscreen(),
    onRestoreFull: () => {
      setFloatingFaceOpen(false);
      setActiveTab('face');
      try { window.focus(); } catch { /* ignore */ }
    },
  });

  // Safe AI action executor (used by clickable buttons, Live tool_call, and autoRun in-app controls)
  const executeAiAction = useCallback(
    (act: AIActionButton) => {
      switch (act.action) {
        case 'navigate': {
          const allowedTabs: ActiveTab[] = ['face', 'chat', 'guard', 'code', 'customize'];
          if (isAdmin) allowedTabs.push('hardware', 'diagnostics', 'admin');
          if (act.target && allowedTabs.includes(act.target as ActiveTab)) {
            setActiveTab(act.target as ActiveTab);
          }
          break;
        }
        case 'open_url': {
          if (act.target && isSafeHttpUrl(act.target)) {
            const a = document.createElement('a');
            a.href = act.target;
            a.target = '_blank';
            a.rel = 'noopener noreferrer';
            a.click();
          }
          break;
        }
        case 'open_auth':
          setAuthModalOpen(true);
          break;
        case 'open_profile_settings':
          if (user) setUserSettingsOpen(true);
          else setAuthModalOpen(true);
          break;
        case 'open_recharge':
          setRechargeReason(null);
          setRechargeModalOpen(true);
          break;
        case 'open_pip':
          void pip.togglePiP();
          break;
        case 'open_fullscreen':
          if (!isFullscreen) void toggleFullscreen();
          break;
        case 'exit_fullscreen':
          if (isFullscreen) void toggleFullscreen();
          break;
        case 'toggle_floating_face':
          setFloatingFaceOpen((prev) => (typeof act.value === 'boolean' ? act.value : !prev));
          break;
        case 'move_floating_face': {
          const allowedPos: FloatingFacePosition[] = [
            'right',
            'left',
            'center',
            'top',
            'bottom',
            'top_right',
            'top_left',
            'bottom_right',
            'bottom_left',
            'right_step',
            'left_step',
            'up_step',
            'down_step',
            'random',
          ];
          const rawPos = String(act.target || act.value || 'center') as FloatingFacePosition;
          const targetPos: FloatingFacePosition = allowedPos.includes(rawPos) ? rawPos : 'center';
          setFloatingFaceOpen(true);
          setFloatingPosCmd({ id: Date.now() + Math.floor(Math.random() * 1000), target: targetPos });
          break;
        }
        case 'face_gesture': {
          const raw = String(act.value || act.target || '').trim().toLowerCase();
          const animGestures: RobotGesture[] = ['laugh', 'wink', 'nod', 'shake', 'dance', 'bounce', 'spin'];
          const moodMap: Record<string, RobotMood> = {
            happy: 'happy',
            sad: 'sad',
            surprised: 'surprised',
            alert: 'alert',
            sleep: 'sleeping',
            sleeping: 'sleeping',
            calm: 'calm',
            thinking: 'thinking',
          };

          if (animGestures.includes(raw as RobotGesture)) {
            const g = raw as RobotGesture;
            if (gestureTimerRef.current) clearTimeout(gestureTimerRef.current);
            setFaceGesture(null);
            requestAnimationFrame(() => setFaceGesture(g));
            gestureTimerRef.current = setTimeout(() => setFaceGesture(null), 2600);

            if (g === 'laugh' || g === 'dance' || g === 'bounce' || g === 'wink') {
              if (moodTimerRef.current) clearTimeout(moodTimerRef.current);
              setMoodOverride('happy');
              moodTimerRef.current = setTimeout(() => setMoodOverride(null), 2600);
            }
          } else if (moodMap[raw]) {
            if (moodTimerRef.current) clearTimeout(moodTimerRef.current);
            setMoodOverride(moodMap[raw]);
            moodTimerRef.current = setTimeout(
              () => setMoodOverride(null),
              moodMap[raw] === 'sleeping' ? 6000 : 3200
            );
          }
          break;
        }
        case 'start_screen_record':
          void startScreenRecord();
          break;
        case 'stop_screen_record':
          stopScreenRecord();
          break;
        case 'set_robot_name':
          if (typeof act.value === 'string' && act.value.trim()) {
            void handleChangeCustomization({ robotName: act.value.trim().slice(0, 32) });
          }
          break;
        case 'set_user_name':
          if (typeof act.value === 'string' && act.value.trim()) {
            const clean = act.value.trim().slice(0, 80);
            void handleChangeCustomization({ userDisplayNameOverride: clean });
            setUserFirestoreName(clean);
            if (user) {
              void updateDoc(doc(db, 'users', user.uid), {
                displayName: clean,
                updatedAt: serverTimestamp(),
              }).catch(() => undefined);
            }
          }
          break;
        case 'set_theme_mode':
          if (act.value === 'light' || act.value === 'dark') {
            void handleChangeCustomization({ themeMode: act.value });
          }
          break;
        case 'set_face_theme':
          if (act.value && ['ice', 'emerald', 'amber', 'violet'].includes(String(act.value))) {
            void handleChangeCustomization({ theme: act.value as FaceTheme, customFaceColor: null });
          }
          break;
        case 'set_custom_face_color': {
          const hex = typeof act.value === 'string' ? act.value.trim() : '';
          if (/^#[0-9a-fA-F]{6}$/.test(hex)) {
            void handleChangeCustomization({ customFaceColor: hex });
          } else if (hex === 'none' || hex === 'reset' || hex === '') {
            void handleChangeCustomization({ customFaceColor: null });
          }
          break;
        }
        case 'set_accessory': {
          const val = String(act.value || '').trim();
          if (val === 'all') {
            const all = wearAllAccessories();
            void handleChangeCustomization({ accessories: all, accessory: primaryAccessoryFromList(all) });
          } else if (val === 'none') {
            void handleChangeCustomization({ accessories: clearAllAccessories(), accessory: 'none' });
          } else if (['glasses', 'headset', 'halo', 'helmet', 'bowtie'].includes(val)) {
            void handleChangeCustomization({
              accessory: val as RobotAccessory,
              accessories: [val as Exclude<RobotAccessory, 'none'>],
            });
          }
          break;
        }
        case 'set_voice':
          if (
            act.value &&
            ['Puck', 'Kore', 'Charon', 'Zephyr', 'Fenrir'].includes(String(act.value))
          ) {
            void handleChangeCustomization({ voice: act.value as VoiceOption });
          }
          break;
        case 'set_stt_provider':
          if (act.value && ['gemini-live', 'webspeech', 'google-stt'].includes(String(act.value))) {
            void handleChangeCustomization({ sttProvider: act.value as SttProvider });
          }
          break;
        case 'set_tts_provider':
          if (act.value && ['google-tts', 'local-speech'].includes(String(act.value))) {
            void handleChangeCustomization({ ttsProvider: act.value as TtsProvider });
          }
          break;
        case 'set_face_scale': {
          const next =
            act.value === 'up'
              ? customization.faceScale + 0.1
              : act.value === 'down'
                ? customization.faceScale - 0.1
                : Number(act.value);
          if (Number.isFinite(next)) {
            void handleChangeCustomization({ faceScale: Math.max(0.7, Math.min(1.25, Number(next.toFixed(2)))) });
          }
          break;
        }
        case 'set_face_offset_y': {
          const next =
            act.value === 'up'
              ? customization.faceOffsetY - 12
              : act.value === 'down'
                ? customization.faceOffsetY + 12
                : Number(act.value);
          if (Number.isFinite(next)) {
            void handleChangeCustomization({ faceOffsetY: Math.max(-36, Math.min(36, Math.round(next))) });
          }
          break;
        }
        case 'set_animation_speed': {
          const next =
            act.value === 'up'
              ? customization.animationSpeed + 0.2
              : act.value === 'down'
                ? customization.animationSpeed - 0.2
                : Number(act.value);
          if (Number.isFinite(next)) {
            void handleChangeCustomization({ animationSpeed: Math.max(0.5, Math.min(2, Number(next.toFixed(1)))) });
          }
          break;
        }
        case 'set_motion_intensity': {
          const next =
            act.value === 'up'
              ? customization.motionIntensity + 0.2
              : act.value === 'down'
                ? customization.motionIntensity - 0.2
                : Number(act.value);
          if (Number.isFinite(next)) {
            void handleChangeCustomization({ motionIntensity: Math.max(0.2, Math.min(1.5, Number(next.toFixed(1)))) });
          }
          break;
        }
        case 'set_barge_in_sensitivity': {
          const next =
            act.value === 'up'
              ? customization.bargeInSensitivity - 0.015
              : act.value === 'down'
                ? customization.bargeInSensitivity + 0.015
                : Number(act.value);
          if (Number.isFinite(next)) {
            void handleChangeCustomization({ bargeInSensitivity: Math.max(0.03, Math.min(0.2, Number(next.toFixed(3)))) });
          }
          break;
        }
        case 'set_review_transcript':
          void handleChangeCustomization({
            reviewTranscriptBeforeSend:
              typeof act.value === 'boolean' ? act.value : !customization.reviewTranscriptBeforeSend,
          });
          break;
        case 'set_memory_enabled':
          void handleChangeCustomization({
            memoryEnabled: typeof act.value === 'boolean' ? act.value : !customization.memoryEnabled,
          });
          break;
        case 'set_rule_based_mood':
          void handleChangeCustomization({
            enableRuleBasedMood:
              typeof act.value === 'boolean' ? act.value : !customization.enableRuleBasedMood,
          });
          break;
        case 'add_memory':
          if (typeof act.value === 'string' && act.value.trim()) {
            void handleAddMemoryRef.current(act.value.trim().slice(0, 350), 'note');
          }
          break;
        case 'generate_robot_avatar':
          if (typeof act.value === 'string' && act.value.trim()) {
            setActiveTab('chat');
            void handleGenerateAvatarRef.current(act.value.trim().slice(0, 400));
          }
          break;
        case 'generate_or_edit_image':
          if (typeof act.value === 'string' && act.value.trim()) {
            setActiveTab('chat');
            const ratio = typeof act.target === 'string' && act.target ? act.target : '1:1';
            void handleGenerateImageRef.current(act.value.trim().slice(0, 600), ratio);
          }
          break;
        case 'send_chat_message':
          if (typeof act.value === 'string' && act.value.trim()) {
            setActiveTab('chat');
            if (act.target === 'post') {
              handlePostAssistantMessageRef.current(act.value.trim());
            } else {
              void handleSendChatRef.current(act.value.trim());
            }
          }
          break;
        case 'set_user_prompt':
          if (typeof act.value === 'string') {
            void handleChangeCustomization({ userSystemPrompt: act.value.slice(0, 2000) });
          }
          break;
        case 'toggle_search':
          void handleChangeCustomization({
            enableSearchGrounding:
              typeof act.value === 'boolean' ? act.value : !customization.enableSearchGrounding,
          });
          break;
        default:
          break;
      }
    },
    [
      customization.animationSpeed,
      customization.bargeInSensitivity,
      customization.enableRuleBasedMood,
      customization.enableSearchGrounding,
      customization.faceOffsetY,
      customization.faceScale,
      customization.memoryEnabled,
      customization.motionIntensity,
      customization.reviewTranscriptBeforeSend,
      handleChangeCustomization,
      isAdmin,
      isFullscreen,
      pip,
      startScreenRecord,
      stopScreenRecord,
      user,
    ]
  );

  useEffect(() => {
    executeAiActionRef.current = executeAiAction;
  }, [executeAiAction]);

  useEffect(() => {
    if (pip.notice) {
      reportError(pip.notice);
    }
  }, [pip.notice, reportError]);

  const navItems: Array<{ id: ActiveTab; label: string; icon: typeof Smile }> = [
    { id: 'face', label: 'الوجه', icon: Smile },
    { id: 'chat', label: 'الدردشة', icon: MessageSquare },
    { id: 'rooms', label: 'غرف جماعية', icon: Users },
    ...(siteOverrides.showCameraTab && effectiveFlags.guardCamera ? [{ id: 'guard' as ActiveTab, label: 'الكاميرا', icon: Camera }] : []),
    ...(siteOverrides.showCodeTab && effectiveFlags.codeEditor ? [{ id: 'code' as ActiveTab, label: 'الأكواد', icon: Code2 }] : []),
    ...(isAdmin ? [{ id: 'hardware' as ActiveTab, label: 'ESP32', icon: Cpu }] : []),
    { id: 'customize', label: 'الإعدادات', icon: Sliders },
    ...(isAdmin ? [{ id: 'diagnostics' as ActiveTab, label: 'التشخيص', icon: Activity }] : []),
  ];

  const creditsLabel = isAdmin ? 'غير محدود' : `${remainingCredits} نقطة`;

  const activeSttLabel =
    customization.sttProvider === 'webspeech'
      ? 'Web Speech API (محلي)'
      : customization.sttProvider === 'google-stt'
        ? 'Google Cloud STT (gemini-3.5-transcribe)'
        : 'Google Gemini Live (gemini-4-live)';
  const activeTtsLabel =
    customization.ttsProvider === 'local-speech'
      ? 'صوت الجهاز المحلي (SpeechSynthesis)'
      : 'Google TTS (gemini-3.8-flash-lite-tts)';

  return (
    <div
      className={`relative min-h-dvh w-full overflow-x-hidden transition-colors duration-200 ${
        customization.themeMode === 'dark' ? 'bg-[#07090F] text-slate-100' : 'bg-slate-100 text-slate-900'
      }`}
    >
      {/* Skip to main content link for keyboard accessibility */}
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:right-3 focus:z-[200] focus:rounded-xl focus:bg-sky-400 focus:text-slate-950 focus:px-4 focus:py-2 focus:text-xs focus:font-bold"
      >
        تخطي إلى المحتوى الرئيسي
      </a>

      {/* Backdrop image softened in light mode */}
      <div className="fixed inset-0 pointer-events-none z-0">
        <img
          src="/src/assets/images/saadoun_backdrop_1797673509262.jpg"
          alt=""
          aria-hidden="true"
          className={`w-full h-full object-cover ${customization.themeMode === 'dark' ? 'opacity-50' : 'opacity-12'}`}
        />
        <div
          className={`absolute inset-0 ${
            customization.themeMode === 'dark'
              ? 'bg-gradient-to-b from-[#07090F]/70 via-[#07090F]/55 to-[#07090F]/92'
              : 'bg-gradient-to-b from-slate-100/80 via-slate-50/70 to-slate-200/85'
          }`}
        />
      </div>

      {/* Main shell */}
      <div className="relative z-10 flex flex-col min-h-dvh">
        {!isFullscreen && (
          <header
            className={`fixed top-0 left-0 right-0 z-40 border-b backdrop-blur-2xl pt-safe ${
              customization.themeMode === 'dark'
                ? 'border-white/[0.08] bg-[#07090F]/82'
                : 'border-slate-900/10 bg-white/85'
            }`}
          >
            <div className="max-w-[1440px] mx-auto px-3 sm:px-5 lg:px-6 h-14 flex items-center justify-between gap-2 sm:gap-4 lg:gap-6">
              <button
                type="button"
                onClick={() => setActiveTab('face')}
                className={`text-base sm:text-lg font-extrabold tracking-tight whitespace-nowrap shrink-0 max-w-[130px] sm:max-w-[200px] truncate transition-colors ${
                  customization.themeMode === 'dark' ? 'text-white hover:text-sky-200' : 'text-slate-900 hover:text-sky-700'
                }`}
              >
                {effectiveRobotName}
              </button>

              <nav aria-label="التنقل الرئيسي" className="hidden lg:flex flex-1 min-w-0 justify-start 2xl:justify-center items-center gap-2 xl:gap-3 overflow-x-auto text-[12px] xl:text-[13px] font-medium px-1">
                {navItems.map((item) => {
                  const isRooms = item.id === 'rooms';
                  const isChat = item.id === 'chat';
                  return (
                    <button
                      key={item.id}
                      type="button"
                      aria-current={activeTab === item.id ? 'page' : undefined}
                      onClick={() => setActiveTab(item.id)}
                      className={`whitespace-nowrap shrink-0 py-1 border-b-2 transition-colors flex items-center gap-1 ${
                        activeTab === item.id
                          ? customization.themeMode === 'dark'
                            ? 'text-white border-sky-400 font-bold'
                            : 'text-slate-950 border-sky-600 font-bold'
                          : isRooms
                            ? customization.themeMode === 'dark'
                              ? 'border-transparent text-sky-300 hover:text-sky-100 font-semibold'
                              : 'border-transparent text-sky-700 hover:text-sky-900 font-semibold'
                            : customization.themeMode === 'dark'
                              ? 'border-transparent text-slate-300 hover:text-white'
                              : 'border-transparent text-slate-600 hover:text-slate-950'
                      }`}
                    >
                      {isChat && <MessageSquare className="w-3.5 h-3.5 shrink-0" />}
                      {isRooms && <Users className="w-3.5 h-3.5 shrink-0" />}
                      {isRooms ? (
                        <>
                          <span className="xl:hidden">غرف</span>
                          <span className="hidden xl:inline">{item.label}</span>
                        </>
                      ) : (
                        <span>{item.label}</span>
                      )}
                    </button>
                  );
                })}
                {isAdmin && (
                  <button
                    type="button"
                    aria-current={activeTab === 'admin' ? 'page' : undefined}
                    onClick={() => setActiveTab('admin')}
                    className={`whitespace-nowrap shrink-0 py-1 border-b-2 transition-colors flex items-center gap-1 ${
                      activeTab === 'admin'
                        ? customization.themeMode === 'dark'
                          ? 'text-emerald-300 border-emerald-400 font-bold'
                          : 'text-emerald-800 border-emerald-600 font-bold'
                        : customization.themeMode === 'dark'
                          ? 'border-transparent text-emerald-300/90 hover:text-emerald-200 font-semibold'
                          : 'border-transparent text-emerald-700 hover:text-emerald-900 font-semibold'
                    }`}
                  >
                    <Settings className="w-3.5 h-3.5 shrink-0" />
                    <span>الإدارة</span>
                  </button>
                )}
                {siteOverrides.customButtons
                  .filter((b) => b.placement === 'header')
                  .map((btn) => {
                    const cls =
                      btn.style === 'primary'
                        ? 'bg-sky-400 text-slate-950 hover:bg-sky-300'
                        : btn.style === 'emerald'
                          ? 'bg-emerald-400 text-slate-950 hover:bg-emerald-300'
                          : btn.style === 'amber'
                            ? 'bg-amber-400 text-slate-950 hover:bg-amber-300'
                            : 'glass-button text-slate-200 hover:text-white';
                    return (
                      <button
                        key={btn.id}
                        type="button"
                        onClick={() => {
                          if (btn.action === 'url' && isSafeHttpUrl(btn.target)) {
                            const a = document.createElement('a');
                            a.href = btn.target;
                            a.target = '_blank';
                            a.rel = 'noopener noreferrer';
                            a.click();
                          } else if (btn.action === 'tab') {
                            setActiveTab(btn.target as ActiveTab);
                          } else if (btn.action === 'prompt') {
                            setActiveTab('chat');
                            void handleSendChatRef.current(btn.target);
                          }
                        }}
                        className={`whitespace-nowrap shrink-0 rounded-xl px-3 py-1.5 text-xs font-bold transition-colors ${cls}`}
                      >
                        {btn.label}
                      </button>
                    );
                  })}
              </nav>

              <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
                {!isAdmin && (
                  <button
                    type="button"
                    onClick={() => {
                      setRechargeReason(null);
                      setRechargeModalOpen(true);
                    }}
                    className={`hidden sm:flex glass-button items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-xs font-bold whitespace-nowrap shrink-0 min-h-[38px] tabular-nums ${
                      remainingCredits <= 0 ? 'text-red-300 border-red-400/40' : 'text-amber-300'
                    }`}
                    title="الرصيد المتبقي اليوم — اضغط للشحن والباقات"
                  >
                    <Wallet className="w-3.5 h-3.5" />
                    <span>{remainingCredits}</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() =>
                    void handleChangeCustomization({
                      themeMode: customization.themeMode === 'dark' ? 'light' : 'dark',
                    })
                  }
                  aria-label={customization.themeMode === 'dark' ? 'التبديل للوضع الفاتح' : 'التبديل للوضع الداكن'}
                  className={`glass-button rounded-xl p-2 min-h-[38px] min-w-[38px] flex items-center justify-center ${
                    customization.themeMode === 'dark' ? 'text-slate-200' : 'text-slate-800'
                  }`}
                >
                  {customization.themeMode === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
                </button>

                {isAdmin && (
                  <button
                    type="button"
                    onClick={() => setAdminVoiceModalOpen(true)}
                    title="مساعد المدير الصوتي لتعديل الموقع بالكامل"
                    aria-label="مساعد المدير الصوتي"
                    className="flex items-center gap-1.5 rounded-xl bg-sky-500/20 border border-sky-400/35 text-sky-200 hover:bg-sky-500/30 font-bold px-2.5 py-1.5 text-xs whitespace-nowrap shrink-0 min-h-[38px]"
                  >
                    <Wand2 className="w-3.5 h-3.5" />
                    <span className="hidden 2xl:inline">تعديل بالصوت</span>
                  </button>
                )}

                <PWAInstallButton />

                {authReady &&
                  (user ? (
                    <button
                      type="button"
                      onClick={() => setUserSettingsOpen(true)}
                      className={`glass-button flex items-center gap-2 rounded-xl px-2.5 py-1.5 text-xs font-semibold whitespace-nowrap shrink-0 min-h-[38px] ${
                        customization.themeMode === 'dark' ? 'text-slate-200' : 'text-slate-800'
                      }`}
                      title="إعدادات الحساب والملف الشخصي"
                      aria-label="إعدادات الحساب"
                    >
                      {effectiveUserAvatar ? (
                        <img src={effectiveUserAvatar} alt={effectiveDisplayName} referrerPolicy="no-referrer" className="w-6 h-6 rounded-full object-cover" />
                      ) : (
                        <UserIcon className="w-4 h-4" />
                      )}
                      <span className="hidden xl:inline max-w-[78px] truncate">{effectiveDisplayName}</span>
                      <Settings className="w-3.5 h-3.5 opacity-80" />
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={handleOpenAuth}
                      className="flex items-center gap-1.5 rounded-xl bg-sky-400 text-slate-950 font-bold px-3.5 py-2 text-xs hover:bg-sky-300 transition-colors whitespace-nowrap shrink-0 min-h-[38px]"
                    >
                      <LogIn className="w-3.5 h-3.5" />
                      <span>دخول</span>
                    </button>
                  ))}
              </div>
            </div>
          </header>
        )}

        {!isFullscreen && <div className="h-[calc(3.5rem+env(safe-area-inset-top))] shrink-0" aria-hidden="true" />}

        {!isFullscreen && globalSettings.announcement && (
          <div className="bg-sky-500/15 border-b border-sky-400/20 px-4 py-2 text-center text-xs text-sky-900 dark:text-sky-100">
            {globalSettings.announcement}
          </div>
        )}



        {!isFullscreen && !isCurrentUserBanned && userAdminNotice && dismissedNotice !== userAdminNotice && (
          <div className="bg-amber-500/15 border-b border-amber-400/30 px-4 py-2.5 flex items-center justify-center gap-2.5 text-xs text-amber-100">
            <Bell className="w-4 h-4 text-amber-300 shrink-0" />
            <span className="font-semibold">{userAdminNotice}</span>
            <button
              type="button"
              onClick={() => setDismissedNotice(userAdminNotice)}
              className="p-1 rounded-lg hover:bg-white/10 text-amber-200"
              aria-label="إخفاء التنبيه"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {isCurrentUserBanned && (
          <div className="fixed inset-0 z-[150] bg-slate-950/92 backdrop-blur-xl flex items-center justify-center p-5">
            <div className="glass-panel rounded-3xl max-w-md w-full p-7 text-center space-y-4 border border-red-400/35">
              <div className="w-14 h-14 rounded-2xl bg-red-500/20 border border-red-400/35 flex items-center justify-center mx-auto">
                <Ban className="w-7 h-7 text-red-300" />
              </div>
              <h2 className="text-xl font-extrabold text-slate-100">تم تجميد هذا الحساب مؤقتاً</h2>
              <p className="text-sm text-red-200 leading-relaxed">
                {userBanInfo.banReason || 'تم إيقاف صلاحية استخدام الذكاء الاصطناعي لهذا الحساب من قبل الإدارة.'}
              </p>
              {userBanInfo.banUntil ? (
                <p className="text-xs text-slate-300">
                  موعد رفع الحظر التلقائي: <strong className="text-amber-200">{formatDateAr(userBanInfo.banUntil)}</strong>
                </p>
              ) : (
                <p className="text-xs text-slate-400">الحظر مستمر حتى يتم رفعه من الإدارة.</p>
              )}
              <button
                type="button"
                onClick={() => void handleSignOut()}
                className="w-full rounded-2xl bg-red-500/25 border border-red-400/40 text-red-100 font-bold py-3 text-sm hover:bg-red-500/35 transition-colors"
              >
                تسجيل الخروج
              </button>
            </div>
          </div>
        )}

        <main
          id="main-content"
          className={`flex-1 w-full mx-auto ${
            isFullscreen
              ? 'fixed inset-0 z-50 h-[100dvh] w-full flex flex-col items-center justify-between overflow-hidden bg-[#07090F] text-slate-100 pt-[calc(0.75rem+env(safe-area-inset-top))] pb-[calc(1rem+env(safe-area-inset-bottom))] px-4 sm:px-6'
              : 'max-w-[1440px] px-3 sm:px-5 lg:px-6 pt-3 sm:pt-5 pb-20 lg:pb-6'
          }`}
        >
          {/* FACE STAGE — clean, ZERO error/yellow status banners beneath the robot face */}
          {activeTab === 'face' && (
            <section
              className={`flex flex-col items-center w-full ${
                isFullscreen
                  ? 'h-full justify-between gap-2 sm:gap-3'
                  : 'min-h-[calc(100dvh-152px)] lg:min-h-[calc(100dvh-116px)] justify-center gap-4 sm:gap-5 py-2 sm:py-4'
              }`}
            >
              {isFullscreen && (
                <div className="shrink-0 w-full max-w-3xl flex items-center justify-between gap-3 pt-0.5">
                  <div className="min-w-0">
                    <h2 className="text-sm sm:text-base font-extrabold text-slate-100 truncate">
                      {effectiveRobotName}
                    </h2>
                    <p className="text-[11px] sm:text-xs font-semibold text-sky-300/90 truncate">
                      {live.liveUserText.trim()
                        ? live.liveUserText.trim()
                        : live.isConnecting
                          ? 'جاري فتح قناة الصوت الحي...'
                          : currentMood === 'idle' && siteOverrides.idleStatusText
                            ? siteOverrides.idleStatusText
                            : MOOD_LABELS[currentMood]}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void toggleFullscreen()}
                    className="glass-button shrink-0 rounded-2xl px-3.5 py-2 text-slate-100 hover:text-white min-h-[42px] flex items-center gap-1.5 text-xs font-bold"
                    aria-label="الخروج من ملء الشاشة"
                  >
                    <Minimize2 className="w-4 h-4" />
                    <span>إرجاع</span>
                  </button>
                </div>
              )}

              <div
                className={
                  isFullscreen
                    ? 'flex-1 min-h-0 w-full flex flex-col items-center justify-center'
                    : 'flex flex-col items-center justify-center w-full'
                }
              >
                <SaadounFace
                  robotName={effectiveRobotName}
                  mood={currentMood}
                  gesture={faceGesture}
                  accessory={customization.accessory}
                  accessories={customization.accessories}
                  theme={customization.theme}
                  customColor={customization.customFaceColor}
                  audioLevelRef={live.audioLevelRef}
                  spectrumRef={live.spectrumRef}
                  useCustomAvatar={customization.useCustomRobotAvatar}
                  customAvatarUrl={customization.robotAvatarDataUrl}
                  fullscreen={isFullscreen}
                  faceScale={customization.faceScale}
                  faceOffsetY={customization.faceOffsetY}
                  animationSpeed={customization.animationSpeed}
                  motionIntensity={customization.motionIntensity}
                />
              </div>

              {!isFullscreen && (
                <div className="text-center max-w-2xl px-2 min-h-[44px] flex flex-col items-center justify-center">
                  {live.liveUserText.trim() ? (
                    <p
                      className={`text-sm sm:text-base font-bold leading-relaxed flex items-center justify-center gap-2 ${
                        customization.themeMode === 'dark' ? 'text-emerald-300' : 'text-emerald-700'
                      }`}
                    >
                      <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse shrink-0" />
                      <span>{live.liveUserText.trim()}</span>
                    </p>
                  ) : (
                    <p
                      className={`text-sm font-semibold ${
                        customization.themeMode === 'dark' ? 'text-sky-200/90' : 'text-sky-800'
                      }`}
                    >
                      {live.isConnecting
                        ? 'جاري فتح قناة الصوت الحي...'
                        : currentMood === 'idle' && siteOverrides.idleStatusText
                          ? siteOverrides.idleStatusText
                          : MOOD_LABELS[currentMood]}
                    </p>
                  )}
                  {siteOverrides.showHeroSubtitle && (
                    <p className={`text-xs mt-1 ${customization.themeMode === 'dark' ? 'text-slate-400' : 'text-slate-600'}`}>
                      {siteOverrides.heroSubtitle || `ابتكار وتطوير ${PERMANENT_DEVELOPER_NAME}`}
                    </p>
                  )}
                </div>
              )}

              <div
                className={
                  isFullscreen
                    ? 'shrink-0 w-full max-w-2xl flex flex-col items-center gap-2.5'
                    : 'w-full flex flex-col items-center gap-3'
                }
              >
                {guestLiveNotice && !user && (
                  <div className="glass-panel w-full max-w-xl rounded-3xl px-5 py-4 text-center space-y-2.5 border border-sky-400/30">
                    <p className="text-xs sm:text-sm leading-relaxed text-slate-100">
                      أهلاً بيك يا هندسة! أنا <strong className="text-sky-300">{effectiveRobotName}</strong>، روبوت ذكي ومساعد شخصي مصري من ابتكار وتطوير <strong className="text-sky-300">{PERMANENT_DEVELOPER_NAME}</strong>. يجب تسجيل الدخول لاستكمال المحادثة الصوتية أو النصية.
                    </p>
                    <button
                      type="button"
                      onClick={() => setAuthModalOpen(true)}
                      className="inline-flex items-center gap-2 rounded-2xl bg-sky-400 hover:bg-sky-300 text-slate-950 font-bold px-5 py-2 text-xs sm:text-sm min-h-[42px]"
                    >
                      <LogIn className="w-4 h-4" />
                      <span>تسجيل الدخول لاستكمال المحادثة</span>
                    </button>
                  </div>
                )}

                {displayedTranscript && (
                  <div
                    className={`glass-panel w-full max-w-2xl rounded-2xl sm:rounded-3xl px-4 sm:px-6 text-center space-y-1.5 ${
                      isFullscreen ? 'py-2.5 max-h-24 overflow-y-auto' : 'py-4'
                    }`}
                  >
                    <p
                      className={`${
                        isFullscreen ? 'text-sm sm:text-base' : 'text-base sm:text-lg'
                      } font-medium text-slate-100 leading-relaxed`}
                    >
                      {displayedTranscript}
                    </p>
                  </div>
                )}

                {/* Primary Live Voice Controls — cleanly grouped and always reachable in fullscreen */}
                <div className="flex flex-wrap items-center justify-center gap-2 sm:gap-2.5 w-full">
                  {!live.isActive && !live.isConnecting ? (
                    <button
                      type="button"
                      onClick={() => void handleStartLiveSession()}
                      className="flex items-center justify-center gap-2 rounded-2xl bg-sky-400 text-slate-950 font-bold px-5 sm:px-7 py-3 text-xs sm:text-sm shadow-[0_12px_36px_rgba(56,189,248,0.28)] hover:bg-sky-300 active:scale-[0.98] transition-all min-h-[46px] sm:min-h-[50px]"
                      style={siteOverrides.primaryAccentHex ? { backgroundColor: siteOverrides.primaryAccentHex } : undefined}
                    >
                      <Mic className="w-4 h-4 sm:w-5 sm:h-5 shrink-0" />
                      <span>{siteOverrides.talkButtonLabel || `تحدث مع ${effectiveRobotName} مباشرة`}</span>
                    </button>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={live.stopSession}
                        className="flex items-center justify-center gap-2 rounded-2xl bg-red-500/25 border border-red-400/40 text-red-100 font-bold px-4 sm:px-6 py-3 text-xs sm:text-sm hover:bg-red-500/35 transition-colors min-h-[46px] sm:min-h-[50px]"
                      >
                        {live.isConnecting ? <Loader2 className="w-4 h-4 sm:w-5 sm:h-5 animate-spin shrink-0" /> : <MicOff className="w-4 h-4 sm:w-5 sm:h-5 shrink-0" />}
                        <span>إنهاء المحادثة</span>
                      </button>

                      <button
                        type="button"
                        onClick={live.toggleMute}
                        className={`glass-button rounded-2xl px-3.5 sm:px-4 py-3 text-xs sm:text-sm font-semibold flex items-center gap-1.5 min-h-[46px] sm:min-h-[50px] ${
                          live.isMuted ? 'text-amber-300 border-amber-400/35' : 'text-slate-100'
                        }`}
                        aria-label={live.isMuted ? 'تشغيل الميكروفون' : 'كتم الميكروفون'}
                      >
                        {live.isMuted ? <MicOff className="w-4 h-4 shrink-0" /> : <Mic className="w-4 h-4 shrink-0" />}
                        <span>{live.isMuted ? 'مكتوم' : 'كتم'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={live.stopAllPlayback}
                        className={`glass-button rounded-2xl px-3.5 sm:px-4 py-3 text-xs sm:text-sm font-semibold flex items-center gap-1.5 min-h-[46px] sm:min-h-[50px] ${
                          live.isSpeaking ? 'text-sky-200 border-sky-400/35' : 'text-slate-200'
                        }`}
                        aria-label="إيقاف النطق الآن"
                      >
                        <VolumeX className="w-4 h-4 shrink-0" />
                        <span>إسكات</span>
                      </button>
                    </>
                  )}

                  <div className="flex items-center justify-center gap-2">
                    {!isFullscreen && (
                      <button
                        type="button"
                        onClick={() => setFloatingFaceOpen((v) => !v)}
                        className={`glass-button rounded-2xl p-3 min-h-[46px] min-w-[46px] sm:min-h-[50px] sm:min-w-[50px] flex items-center justify-center ${
                          floatingFaceOpen
                            ? 'text-sky-400 border-sky-400/40'
                            : customization.themeMode === 'dark'
                            ? 'text-slate-200 hover:text-white'
                            : 'text-slate-800'
                        }`}
                        title="الوجه العائم الشفاف مع كامل الأزرار"
                        aria-label="الوجه العائم الشفاف"
                      >
                        <Layers className="w-5 h-5" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => void pip.togglePiP()}
                      className={`glass-button rounded-2xl p-3 min-h-[46px] min-w-[46px] sm:min-h-[50px] sm:min-w-[50px] flex items-center justify-center ${
                        pip.isOpen
                          ? 'text-sky-400 border-sky-400/40'
                          : isFullscreen || customization.themeMode === 'dark'
                          ? 'text-slate-200 hover:text-white'
                          : 'text-slate-800'
                      }`}
                      title="نافذة عائمة فوق التطبيقات (PiP)"
                      aria-label="صورة داخل صورة"
                    >
                      <PictureInPicture2 className="w-5 h-5" />
                    </button>
                    {isFullscreen ? (
                      <button
                        type="button"
                        onClick={() => {
                          void toggleFullscreen();
                          setActiveTab('chat');
                        }}
                        className="glass-button rounded-2xl px-3.5 py-3 min-h-[46px] sm:min-h-[50px] flex items-center gap-1.5 text-xs sm:text-sm font-semibold text-sky-200 hover:text-white"
                        title="الذهاب إلى الدردشة"
                        aria-label="فتح الدردشة"
                      >
                        <MessageSquare className="w-4 h-4 shrink-0" />
                        <span>دردشة</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => void toggleFullscreen()}
                        className={`glass-button rounded-2xl p-3 min-h-[46px] min-w-[46px] sm:min-h-[50px] sm:min-w-[50px] flex items-center justify-center ${
                          customization.themeMode === 'dark' ? 'text-slate-200 hover:text-white' : 'text-slate-800'
                        }`}
                        title="وضع رأس الروبوت بملء الشاشة"
                        aria-label="ملء الشاشة"
                      >
                        <Maximize2 className="w-5 h-5" />
                      </button>
                    )}
                  </div>
                </div>
              </div>

              {!isFullscreen && siteOverrides.customButtons.some((b) => b.placement === 'hero') && (
                <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
                  {siteOverrides.customButtons
                    .filter((b) => b.placement === 'hero')
                    .map((btn) => {
                      const cls =
                        btn.style === 'primary'
                          ? 'bg-sky-400 text-slate-950 hover:bg-sky-300'
                          : btn.style === 'emerald'
                            ? 'bg-emerald-400 text-slate-950 hover:bg-emerald-300'
                            : btn.style === 'amber'
                              ? 'bg-amber-400 text-slate-950 hover:bg-amber-300'
                              : 'glass-button text-slate-100 hover:text-white';
                      return (
                        <button
                          key={btn.id}
                          type="button"
                          onClick={() => {
                            if (btn.action === 'url' && isSafeHttpUrl(btn.target)) {
                              const a = document.createElement('a');
                              a.href = btn.target;
                              a.target = '_blank';
                              a.rel = 'noopener noreferrer';
                              a.click();
                            } else if (btn.action === 'tab') {
                              setActiveTab(btn.target as ActiveTab);
                            } else if (btn.action === 'prompt') {
                              setActiveTab('chat');
                              void handleSendChatRef.current(btn.target);
                            }
                          }}
                          className={`rounded-2xl px-4 py-2.5 text-xs sm:text-sm font-bold transition-colors min-h-[42px] ${cls}`}
                        >
                          {btn.label}
                        </button>
                      );
                    })}
                </div>
              )}

              {!isFullscreen && siteOverrides.customSections.some((s) => s.placement === 'hero') && (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 w-full max-w-4xl pt-3">
                  {siteOverrides.customSections
                    .filter((s) => s.placement === 'hero')
                    .map((sec) => (
                      <div key={sec.id} className="glass-surface rounded-2xl p-4 text-right space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <h3 className="text-xs sm:text-sm font-bold text-slate-100">{sec.title}</h3>
                          {sec.badge && (
                            <span className="text-[10px] font-bold text-sky-300 bg-sky-500/15 px-2 py-0.5 rounded-full shrink-0">
                              {sec.badge}
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-slate-300 leading-relaxed">{sec.body}</p>
                        {sec.linkUrl && isSafeHttpUrl(sec.linkUrl) && (
                          <a
                            href={sec.linkUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-xs font-bold text-sky-300 hover:text-sky-200 pt-1"
                          >
                            <ExternalLink className="w-3.5 h-3.5" />
                            <span>{sec.linkLabel || 'فتح الرابط'}</span>
                          </a>
                        )}
                      </div>
                    ))}
                </div>
              )}

              {!isFullscreen && (
                <div className={`flex flex-wrap items-center justify-center gap-2.5 text-xs pt-2 ${customization.themeMode === 'dark' ? 'text-slate-300' : 'text-slate-700'}`}>
                  <button
                    type="button"
                    onClick={() => setActiveTab('chat')}
                    className="glass-button rounded-xl px-3.5 py-2 font-semibold inline-flex items-center gap-1.5 hover:text-sky-300 transition-colors min-h-[38px]"
                  >
                    <MessageSquare className="w-3.5 h-3.5 shrink-0" />
                    <span>دردشة نصية وصوتية</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab('rooms')}
                    className="rounded-xl px-3.5 py-2 font-bold inline-flex items-center gap-1.5 bg-sky-500/20 border border-sky-400/40 text-sky-300 hover:bg-sky-500/30 transition-colors min-h-[38px]"
                  >
                    <Users className="w-3.5 h-3.5 shrink-0" />
                    <span>غرف جماعية</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab('guard')}
                    className="glass-button rounded-xl px-3.5 py-2 font-semibold inline-flex items-center gap-1.5 hover:text-sky-300 transition-colors min-h-[38px]"
                  >
                    <Camera className="w-3.5 h-3.5 shrink-0" />
                    <span>كاميرا ورؤية مستمرة</span>
                  </button>
                  {isAdmin && (
                    <button
                      type="button"
                      onClick={() => setActiveTab('diagnostics')}
                      className="glass-button rounded-xl px-3.5 py-2 font-semibold inline-flex items-center gap-1.5 hover:text-sky-300 transition-colors min-h-[38px]"
                    >
                      <Activity className="w-3.5 h-3.5 shrink-0" />
                      <span>التشخيص الذاتي {recentErrors.length > 0 ? `(${recentErrors.length})` : ''}</span>
                    </button>
                  )}
                </div>
              )}
            </section>
          )}

          {activeTab === 'chat' && (
            <ChatPanel
              robotName={effectiveRobotName}
              conversations={conversations}
              activeConversationId={activeConversationId}
              messages={messages}
              isSending={isSendingChat}
              isGeneratingImage={isGeneratingImage}
              pendingImageGen={pendingImageGen}
              enableSearch={customization.enableSearchGrounding}
              sttProvider={customization.sttProvider}
              ttsProvider={customization.ttsProvider}
              reviewTranscriptBeforeSend={customization.reviewTranscriptBeforeSend}
              googleSttConsentAccepted={customization.googleSttConsentAccepted}
              chatError={chatError}
              onDismissError={() => setChatError(null)}
              creditsLabel={creditsLabel}
              userAvatarUrl={effectiveUserAvatar}
              robotAvatarUrl={customization.robotAvatarDataUrl || '/src/assets/images/saadoun_avatar_1797673509093.jpg'}
              faceTheme={customization.theme}
              customFaceColor={customization.customFaceColor}
              accessory={customization.accessory}
              accessories={customization.accessories}
              autoSpeakEnabled={autoSpeakEnabled}
              onToggleAutoSpeak={() => setAutoSpeakEnabled((prev) => !prev)}
              welcomeTitle={siteOverrides.chatWelcomeTitle || undefined}
              welcomeSubtitle={siteOverrides.chatWelcomeSubtitle || undefined}
              quickPrompts={siteOverrides.quickPrompts.length > 0 ? siteOverrides.quickPrompts : undefined}
              showQuickPrompts={siteOverrides.showQuickPrompts}
              customChatSections={siteOverrides.customSections.filter((s) => s.placement === 'chat')}
              customChatButtons={siteOverrides.customButtons.filter((b) => b.placement === 'chat')}
              floatingFaceOpen={floatingFaceOpen}
              isRecordingScreen={isRecordingScreen}
              onToggleFloatingFace={() => setFloatingFaceOpen((prev) => !prev)}
              onToggleScreenRecord={() => {
                if (isRecordingScreen) stopScreenRecord();
                else void startScreenRecord();
              }}
              onToggleSearch={() => void handleChangeCustomization({ enableSearchGrounding: !customization.enableSearchGrounding })}
              onOpenRecharge={() => {
                setRechargeReason(null);
                setRechargeModalOpen(true);
              }}
              onExecuteAction={executeAiAction}
              onSelectConversation={(id) => void loadConversationMessages(id)}
              onNewConversation={() => void handleNewConversation()}
              onRenameConversation={(id, title) => void handleRenameConversation(id, title)}
              onTogglePinConversation={(id) => void handleTogglePinConversation(id)}
              onToggleIsolateMemory={(id) => void handleToggleIsolateMemory(id)}
              onDuplicateConversation={(id) => void handleDuplicateConversation(id)}
              onClearConversation={handleClearConversation}
              onDeleteConversation={(id) => void handleDeleteConversation(id)}
              onSendMessage={handleSendChat}
              onGenerateOrEditImage={handleGenerateOrEditImage}
              onSetRobotAvatar={(dataUrl) => {
                void handleChangeCustomization({
                  robotAvatarDataUrl: dataUrl,
                  useCustomRobotAvatar: true,
                });
              }}
              onSpeakText={handleSpeakText}
              onOpenCodeInEditor={(code, language) => {
                setEditorCode(code);
                setEditorLanguage(language === 'ino' ? 'cpp' : language);
                setActiveTab('code');
              }}
              onReportError={reportError}
            />
          )}

          {activeTab === 'rooms' && (
            <GroupRoomsPanel
              user={user}
              effectiveDisplayName={effectiveDisplayName}
              effectiveUserAvatar={effectiveUserAvatar || ''}
              effectiveRobotName={effectiveRobotName}
              faceTheme={customization.theme}
              customFaceColor={customization.customFaceColor}
              faceAccessory={customization.accessory}
              faceAccessories={customization.accessories}
              isAdmin={isAdmin}
              isBanned={isCurrentUserBanned}
              globalSettings={globalSettings}
              consumeCredit={consumeCredit}
              onOpenAuth={handleOpenAuth}
              initialRoomCode={pendingRoomCode}
              onClearInitialRoomCode={() => {
                setPendingRoomCode(null);
                if (typeof window !== 'undefined' && window.location.search.includes('room=')) {
                  const url = new URL(window.location.href);
                  url.searchParams.delete('room');
                  window.history.replaceState({}, '', url.toString());
                }
              }}
            />
          )}

          {activeTab === 'guard' && effectiveFlags.guardCamera && (
            <GuardModePanel
              guardLogs={guardLogs}
              knownFaces={knownFaces}
              cameraActive={liveVision.cameraActive}
              facingMode={liveVision.facingMode}
              autoScanEnabled={liveVision.autoScanEnabled}
              autoGreetEnabled={liveVision.autoGreetEnabled}
              scanIntervalSec={liveVision.scanIntervalSec}
              isAnalyzing={liveVision.isAnalyzing}
              latestResult={liveVision.latestResult}
              error={liveVision.error}
              onStartCamera={liveVision.startCamera}
              onStopCamera={liveVision.stopCamera}
              onSwitchFacing={liveVision.switchFacingMode}
              onAttachVideo={liveVision.attachStreamToVideo}
              onCaptureFrame={liveVision.captureFrameDataUrl}
              onAnalyzeNow={(q) => liveVision.analyzeFrame(q)}
              onToggleAutoScan={liveVision.setAutoScanEnabled}
              onToggleAutoGreet={liveVision.setAutoGreetEnabled}
              onChangeScanInterval={liveVision.setScanIntervalSec}
              onAddKnownFace={handleAddKnownFace}
              onDeleteKnownFace={handleDeleteKnownFace}
              onAskQuestionInChat={(q) => {
                setActiveTab('chat');
                void handleSendChat(q);
              }}
            />
          )}

          {activeTab === 'code' && effectiveFlags.codeEditor && (
            <CodeEditorPanel
              robotName={effectiveRobotName}
              code={editorCode}
              language={editorLanguage}
              onChangeCode={setEditorCode}
              onChangeLanguage={setEditorLanguage}
              onAskSaadoun={(prompt) => {
                setActiveTab('chat');
                void handleSendChat(prompt);
              }}
            />
          )}

          {activeTab === 'hardware' && isAdmin && (
            <HardwareBridgePanel
              onOpenSketchInEditor={(sketch) => {
                setEditorCode(sketch);
                setEditorLanguage('cpp');
                setActiveTab('code');
              }}
            />
          )}

          {activeTab === 'customize' && (
            <CustomizationPanel
              customization={customization}
              memories={memories}
              isSignedIn={Boolean(user)}
              onChangeCustomization={(patch) => void handleChangeCustomization(patch)}
              onAddMemory={(content, category) => void handleAddMemory(content, category)}
              onDeleteMemory={(id) => void handleDeleteMemory(id)}
              onDeleteAllMemories={() => void handleDeleteAllMemories()}
            />
          )}

          {activeTab === 'diagnostics' && isAdmin && (
            <DiagnosticsPanel
              serverReady={serverReady}
              firestoreStatus={firestoreStatus}
              syncQueue={syncQueue}
              customCommands={customCommands}
              onAddCommand={(phrase, action, reply) => void handleAddCommand(phrase, action, reply)}
              onDeleteCommand={(id) => void handleDeleteCommand(id)}
              onRetrySync={() => void processSyncQueue()}
              isDocumentPiPSupported={pip.isDocumentPiPSupported}
              isVideoPiPSupported={pip.isVideoPiPSupported}
              recentErrors={recentErrors}
              activeSttLabel={activeSttLabel}
              activeTtsLabel={activeTtsLabel}
            />
          )}

          {activeTab === 'admin' && isAdmin && (
            <AdminPanel
              isAdmin={isAdmin}
              isSignedIn={Boolean(user)}
              serverReady={serverReady}
              globalSettings={globalSettings}
              onSignIn={handleOpenAuth}
              onSaveGlobalSettings={handleSaveGlobalSettings}
              onSettingsSaved={(next) => {
                setGlobalSettings(next);
                void handleChangeCustomization({
                  robotName: (next.appName || 'سعدون').trim().slice(0, 40) || 'سعدون',
                  voice: next.defaultVoice,
                  enableSearchGrounding: next.searchEnabledByDefault,
                });
              }}
            />
          )}

          {!isFullscreen && siteOverrides.customButtons.some((b) => b.placement === 'footer') && (
            <div className="max-w-5xl mx-auto mt-5 flex flex-wrap items-center justify-center gap-2.5">
              {siteOverrides.customButtons
                .filter((b) => b.placement === 'footer')
                .map((btn) => {
                  const cls =
                    btn.style === 'primary'
                      ? 'bg-sky-400 text-slate-950 hover:bg-sky-300'
                      : btn.style === 'emerald'
                        ? 'bg-emerald-400 text-slate-950 hover:bg-emerald-300'
                        : btn.style === 'amber'
                          ? 'bg-amber-400 text-slate-950 hover:bg-amber-300'
                          : 'glass-button text-slate-200 hover:text-white';
                  return (
                    <button
                      key={btn.id}
                      type="button"
                      onClick={() => {
                        if (btn.action === 'url' && isSafeHttpUrl(btn.target)) {
                          const a = document.createElement('a');
                          a.href = btn.target;
                          a.target = '_blank';
                          a.rel = 'noopener noreferrer';
                          a.click();
                        } else if (btn.action === 'tab') {
                          setActiveTab(btn.target as ActiveTab);
                        } else if (btn.action === 'prompt') {
                          setActiveTab('chat');
                          void handleSendChatRef.current(btn.target);
                        }
                      }}
                      className={`rounded-xl px-3.5 py-2 text-xs font-bold transition-colors ${cls}`}
                    >
                      {btn.label}
                    </button>
                  );
                })}
            </div>
          )}

          {!isFullscreen && siteOverrides.customSections.some((s) => s.placement === 'footer') && (
            <footer className="max-w-5xl mx-auto mt-6 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 pb-4">
              {siteOverrides.customSections
                .filter((s) => s.placement === 'footer')
                .map((sec) => (
                  <div key={sec.id} className="glass-surface rounded-2xl p-4 text-right space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-xs font-bold text-slate-100">{sec.title}</h3>
                      {sec.badge && (
                        <span className="text-[10px] font-bold text-sky-300 bg-sky-500/15 px-2 py-0.5 rounded-full">
                          {sec.badge}
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-slate-300 leading-relaxed">{sec.body}</p>
                    {sec.linkUrl && isSafeHttpUrl(sec.linkUrl) && (
                      <a
                        href={sec.linkUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-xs font-bold text-sky-300 hover:text-sky-200 pt-1"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        <span>{sec.linkLabel || 'فتح الرابط'}</span>
                      </a>
                    )}
                  </div>
                ))}
            </footer>
          )}
        </main>

        {!isFullscreen && (
          <nav
            aria-label="التنقل السفلي"
            className={`lg:hidden fixed bottom-0 left-0 right-0 z-40 backdrop-blur-2xl border-t pb-safe ${
              customization.themeMode === 'dark'
                ? 'bg-[#07090F]/88 border-white/[0.08]'
                : 'bg-white/90 border-slate-900/10'
            }`}
          >
            {(() => {
              const mobileItems = [
                { id: 'face' as ActiveTab, label: 'الوجه', icon: Smile },
                { id: 'chat' as ActiveTab, label: 'دردشة', icon: MessageSquare },
                { id: 'rooms' as ActiveTab, label: 'غرف', icon: Users },
                ...(siteOverrides.showCameraTab && effectiveFlags.guardCamera ? [{ id: 'guard' as ActiveTab, label: 'كاميرا', icon: Camera }] : []),
                ...(siteOverrides.showCodeTab && effectiveFlags.codeEditor ? [{ id: 'code' as ActiveTab, label: 'أكواد', icon: Code2 }] : []),
                { id: 'customize' as ActiveTab, label: 'إعدادات', icon: Sliders },
                ...(isAdmin ? [{ id: 'admin' as ActiveTab, label: 'إدارة', icon: Settings }] : []),
              ];
              return (
                <div className="flex items-center justify-around h-16">
                  {mobileItems.map((item) => {
                    const Icon = item.icon;
                    const active = activeTab === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        aria-current={active ? 'page' : undefined}
                        onClick={() => setActiveTab(item.id)}
                        className={`flex-1 flex flex-col items-center justify-center gap-1 min-h-[48px] transition-colors ${
                          active
                            ? customization.themeMode === 'dark'
                              ? 'text-sky-300'
                              : 'text-sky-700 font-bold'
                            : customization.themeMode === 'dark'
                              ? 'text-slate-400 hover:text-slate-200'
                              : 'text-slate-600 hover:text-slate-950'
                        }`}
                      >
                        <Icon className="w-5 h-5" />
                        <span className="text-[10px] font-semibold">{item.label}</span>
                      </button>
                    );
                  })}
                </div>
              );
            })()}
          </nav>
        )}

        {!isFullscreen && isAdmin && (activeTab === 'customize' || activeTab === 'diagnostics') && (
          <div className="lg:hidden fixed bottom-20 left-4 z-30 flex gap-2">
            <button
              type="button"
              onClick={() => setActiveTab('diagnostics')}
              className="glass-button flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold text-slate-200 min-h-[40px]"
            >
              <Activity className="w-3.5 h-3.5" />
              <span>التشخيص</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('hardware')}
              className="glass-button flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold text-slate-200 min-h-[40px]"
            >
              <Cpu className="w-3.5 h-3.5" />
              <span>ESP32</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('admin')}
              className="glass-button flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold text-sky-200 min-h-[40px]"
            >
              <Settings className="w-3.5 h-3.5" />
              <span>الإدارة</span>
            </button>
          </div>
        )}
      </div>

      <AuthModal
        open={authModalOpen}
        onClose={() => setAuthModalOpen(false)}
        onSuccess={() => {
          setAuthModalOpen(false);
          const current = auth.currentUser;
          if (!current) return;
          const info = inspectLinkedProviders(current.providerData, current.email);
          const isPrimaryAdminNow =
            isVerifiedAdminEmail(info.email || current.email, current.emailVerified) ||
            Boolean(
              current.providerData?.some(
                (p) =>
                  String(p?.providerId || '').toLowerCase() === 'google.com' &&
                  isVerifiedAdminEmail(p?.email, true)
              )
            );
          if (isPrimaryAdminNow) {
            setActiveTab('admin');
            return;
          }
          void getDoc(doc(db, 'admins', current.uid))
            .then((snap) => {
              if (snap.exists()) {
                setIsListedAdmin(true);
                setActiveTab('admin');
              }
            })
            .catch(() => undefined);
        }}
      />

      <UserSettingsModal
        open={userSettingsOpen}
        user={user}
        currentUsername={userUsername}
        isAdmin={isAdmin}
        userDisplayName={effectiveDisplayName}
        userEmail={user?.email || ''}
        userAvatarUrl={effectiveUserAvatar}
        planName={isAdmin ? 'مدير النظام' : userPlan === 'founder' ? 'المؤسس' : userPlan === 'pro' ? 'احترافي' : 'مجاني'}
        dailyLimit={effectiveDailyLimit}
        dailyUsed={effectiveDailyUsed}
        bonusCredits={effectiveBonusCredits}
        remainingCredits={remainingCredits}
        customization={customization}
        onSaveProfile={handleSaveUserProfile}
        onUsernameUpdated={(uname) => setUserUsername(uname)}
        onAuthRefreshed={async () => {
          if (auth.currentUser) {
            await auth.currentUser.reload().catch(() => undefined);
            await auth.currentUser.getIdToken(true).catch(() => undefined);
            setUser(auth.currentUser);
            setAuthVersion((v) => v + 1);
            try {
              const adminDoc = await getDoc(doc(db, 'admins', auth.currentUser.uid));
              setIsListedAdmin(adminDoc.exists());
            } catch {
              // ignore
            }
          }
        }}
        planExpiresAt={userPlanExpiresAt}
        onOpenFullCustomization={() => {
          setUserSettingsOpen(false);
          setActiveTab('customize');
        }}
        onOpenRecharge={() => {
          setUserSettingsOpen(false);
          setRechargeReason(null);
          setRechargeModalOpen(true);
        }}
        onSignOut={handleSignOut}
        onClose={() => setUserSettingsOpen(false)}
      />

      <RechargeModal
        open={rechargeModalOpen}
        userUid={user?.uid || null}
        userDisplayName={effectiveDisplayName}
        vodafoneCashNumber={globalSettings.vodafoneCashNumber}
        plans={globalSettings.plans.length > 0 ? globalSettings.plans : DEFAULT_PLANS}
        remainingCredits={remainingCredits}
        dailyLimit={effectiveDailyLimit}
        reasonMessage={rechargeReason}
        onRequireSignIn={() => {
          setRechargeModalOpen(false);
          setAuthModalOpen(true);
        }}
        onClose={() => {
          setRechargeModalOpen(false);
          setRechargeReason(null);
        }}
      />

      <ConfirmDialog
        open={confirmClearChatOpen}
        title="تأكيد مسح المحادثة الحالية"
        description="هل تريد مسح جميع الرسائل من المحادثة المحددة؟ لا يمكن التراجع عن هذا الإجراء محلياً."
        confirmLabel="نعم، امسح المحادثة"
        variant="danger"
        onConfirm={() => {
          const targetId = clearChatTargetId || activeConversationId;
          setConfirmClearChatOpen(false);
          setClearChatTargetId(null);
          if (targetId) void performClearConversation(targetId);
        }}
        onCancel={() => {
          setConfirmClearChatOpen(false);
          setClearChatTargetId(null);
        }}
      />

      {isAdmin && adminVoiceModalOpen && (
        <div
          className="fixed inset-0 z-[115] bg-slate-950/75 backdrop-blur-md flex items-center justify-center p-3 sm:p-5"
          onClick={() => setAdminVoiceModalOpen(false)}
        >
          <div onClick={(e) => e.stopPropagation()} className="w-full max-w-2xl">
            <AdminAIVoiceEditor
              isAdmin={isAdmin}
              globalSettings={globalSettings}
              onSaveGlobalSettings={handleSaveGlobalSettings}
              compact
              onClose={() => setAdminVoiceModalOpen(false)}
            />
          </div>
        </div>
      )}

      <FloatingFaceOverlay
        open={floatingFaceOpen && !isFullscreen}
        robotName={effectiveRobotName}
        mood={currentMood}
        gesture={faceGesture}
        positionCmd={floatingPosCmd}
        accessory={customization.accessory}
        accessories={customization.accessories}
        theme={customization.theme}
        customColor={customization.customFaceColor}
        audioLevelRef={live.audioLevelRef}
        spectrumRef={live.spectrumRef}
        useCustomAvatar={customization.useCustomRobotAvatar}
        customAvatarUrl={customization.robotAvatarDataUrl}
        animationSpeed={customization.animationSpeed}
        motionIntensity={customization.motionIntensity}
        isLiveActive={live.isActive}
        isConnecting={live.isConnecting}
        isMuted={live.isMuted}
        isSpeaking={live.isSpeaking}
        onToggleLive={() => {
          if (live.isActive || live.isConnecting) live.stopSession();
          else void handleStartLiveSession();
        }}
        onToggleMute={live.toggleMute}
        onStopSpeaking={live.stopAllPlayback}
        onTogglePiP={() => void pip.togglePiP()}
        onToggleFullscreen={() => void toggleFullscreen()}
        onRestoreFull={() => {
          setFloatingFaceOpen(false);
          setActiveTab('face');
        }}
        onClose={() => setFloatingFaceOpen(false)}
      />

      <FloatingCameraPreview
        active={liveVision.cameraActive}
        hidden={activeTab === 'guard' || isFullscreen}
        streamRef={liveVision.streamRef}
        facingMode={liveVision.facingMode}
        latestResult={liveVision.latestResult}
        isAnalyzing={liveVision.isAnalyzing}
        onExpand={() => setActiveTab('guard')}
        onStop={liveVision.stopCamera}
      />

      <OfflineBanner />
    </div>
  );
}
