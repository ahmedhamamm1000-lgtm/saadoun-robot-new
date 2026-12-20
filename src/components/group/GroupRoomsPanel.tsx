import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  arrayRemove,
  arrayUnion,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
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
  AlertCircle,
  Ban,
  Bell,
  Bot,
  Brain,
  Check,
  Copy,
  Crown,
  Download,
  Eye,
  FileText,
  Hand,
  Image as ImageIcon,
  Link2,
  Loader2,
  Lock,
  LogIn,
  LogOut,
  Mic,
  MicOff,
  Paperclip,
  PhoneCall,
  PhoneOff,
  Plus,
  Power,
  RefreshCw,
  Send,
  Sparkles,
  StickyNote,
  Trash2,
  Unlock,
  UserMinus,
  Users,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type { User as FirebaseUser } from 'firebase/auth';
import { db } from '../../lib/firebase';
import {
  buildGroupConversationContext,
  buildRoomInviteUrl,
  formatAttachmentSize,
  formatRoomCode,
  generateRoomCode8,
  isSafeAttachmentDataUrl,
  normalizeRoomCodeInput,
  shouldTriggerGroupAi,
} from '../../lib/groupRooms';
import { isClientGeminiConfigured, runGroupChatReplyClient } from '../../lib/geminiClient';
import { normalizeAccessories } from '../../lib/accessories';
import { SaadounFace } from '../SaadounFace';
import type {
  FaceTheme,
  GlobalRobotSettings,
  GroupRoomMessage,
  GroupRoomParticipant,
  GroupRoomRecord,
  RobotAccessory,
  RobotMood,
} from '../../types';
import { useGroupVoiceCall } from './useGroupVoiceCall';

interface GroupRoomsPanelProps {
  user: FirebaseUser | null;
  effectiveDisplayName: string;
  effectiveUserAvatar: string;
  effectiveRobotName: string;
  faceTheme: FaceTheme;
  customFaceColor?: string | null;
  faceAccessory: RobotAccessory;
  faceAccessories?: RobotAccessory[];
  isAdmin: boolean;
  isBanned: boolean;
  globalSettings: GlobalRobotSettings;
  consumeCredit: () => Promise<boolean>;
  onOpenAuth: () => void;
  initialRoomCode?: string | null;
  onClearInitialRoomCode?: () => void;
}

interface PendingAttachment {
  kind: 'image' | 'file';
  name: string;
  mime: string;
  dataUrl: string;
  text?: string;
  size: number;
}

interface HandToast {
  id: string;
  uid: string;
  displayName: string;
  createdAt: number;
}

const VALID_THEMES: FaceTheme[] = ['ice', 'emerald', 'amber', 'violet'];
const MAX_DATA_URL_LEN = 400_000;
const MAX_FILE_TEXT_LEN = 11_800;

function sanitizeTheme(theme?: string): FaceTheme {
  return VALID_THEMES.includes(theme as FaceTheme) ? (theme as FaceTheme) : 'ice';
}

function sanitizeCustomColor(color?: string | null): string {
  if (!color || typeof color !== 'string') return '';
  return /^#[0-9a-fA-F]{6}$/.test(color.trim()) ? color.trim() : '';
}

function speakGroupAiReply(text: string) {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
  try {
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text.slice(0, 600));
    utter.lang = 'ar-EG';
    utter.rate = 1.02;
    const voices = window.speechSynthesis.getVoices();
    const ar = voices.find((v) => v.lang.startsWith('ar-EG')) || voices.find((v) => v.lang.startsWith('ar'));
    if (ar) utter.voice = ar;
    window.speechSynthesis.speak(utter);
  } catch {
    // ignore speech synthesis errors
  }
}

function playRaiseHandChime() {
  if (typeof window === 'undefined') return;
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(660, now);
    osc.frequency.exponentialRampToValueAtTime(880, now + 0.14);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.exponentialRampToValueAtTime(0.09, now + 0.03);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.35);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.36);
    window.setTimeout(() => {
      void ctx.close().catch(() => {});
    }, 500);
  } catch {
    // ignore audio chime errors when autoplay is blocked
  }
}

function uint8ToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

async function compressImageToDataUrl(file: File): Promise<PendingAttachment> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('تعذر قراءة ملف الصورة.'));
      el.src = objectUrl;
    });

    const attempts: Array<{ maxSide: number; quality: number }> = [
      { maxSide: 960, quality: 0.72 },
      { maxSide: 720, quality: 0.6 },
      { maxSide: 520, quality: 0.48 },
    ];

    for (const attempt of attempts) {
      const scale = Math.min(1, attempt.maxSide / Math.max(img.width, img.height, 1));
      const width = Math.max(1, Math.round(img.width * scale));
      const height = Math.max(1, Math.round(img.height * scale));
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('تعذر معالجة الصورة في المتصفح.');
      ctx.drawImage(img, 0, 0, width, height);
      const dataUrl = canvas.toDataURL('image/jpeg', attempt.quality);
      if (dataUrl.length <= MAX_DATA_URL_LEN && isSafeAttachmentDataUrl(dataUrl, 'image')) {
        return {
          kind: 'image',
          name: file.name.slice(0, 120) || 'image.jpg',
          mime: 'image/jpeg',
          dataUrl,
          size: Math.round((dataUrl.length * 3) / 4),
        };
      }
    }
    throw new Error('حجم الصورة كبير جداً بعد الضغط. جرّب صورة أصغر.');
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

async function readSafeFileAttachment(file: File): Promise<PendingAttachment> {
  const name = (file.name || 'file.txt').slice(0, 120);
  const lower = name.toLowerCase();
  const isPdf = file.type === 'application/pdf' || lower.endsWith('.pdf');
  const isTextLike =
    !isPdf &&
    (file.type.startsWith('text/') ||
      file.type === 'application/json' ||
      /\.(txt|md|json|csv|js|jsx|ts|tsx|mjs|py|cpp|c|h|ino|css|html|xml|yml|yaml|sql|log|env\.example)$/i.test(
        lower
      ));

  if (isPdf) {
    if (file.size > 290 * 1024) {
      throw new Error('ملف PDF يجب أن يكون أقل من 290 كيلوبايت للمشاركة المباشرة داخل الغرفة.');
    }
    const buf = new Uint8Array(await file.arrayBuffer());
    const b64 = uint8ToBase64(buf);
    const dataUrl = `data:application/pdf;base64,${b64}`;
    if (dataUrl.length > MAX_DATA_URL_LEN || !isSafeAttachmentDataUrl(dataUrl, 'file')) {
      throw new Error('تعذر إرفاق ملف PDF بأمان.');
    }
    return {
      kind: 'file',
      name,
      mime: 'application/pdf',
      dataUrl,
      text: `ملف PDF مرفق باسم ${name} (${formatAttachmentSize(file.size)})`,
      size: file.size,
    };
  }

  if (isTextLike) {
    const rawText = await file.text();
    const clippedText = rawText.slice(0, MAX_FILE_TEXT_LEN);
    // Encode source/text files strictly as safe text/plain so browsers never execute HTML/JS payloads on download
    const safeMime = lower.endsWith('.json')
      ? 'application/json'
      : lower.endsWith('.csv')
        ? 'text/csv'
        : lower.endsWith('.md')
          ? 'text/markdown'
          : 'text/plain';
    const bytes = new TextEncoder().encode(clippedText);
    const dataUrl = `data:${safeMime};charset=utf-8;base64,${uint8ToBase64(bytes)}`;
    if (dataUrl.length > MAX_DATA_URL_LEN || !isSafeAttachmentDataUrl(dataUrl, 'file')) {
      throw new Error('محتوى الملف النصي كبير جداً. شارك جزءاً أصغر منه.');
    }
    return {
      kind: 'file',
      name,
      mime: safeMime,
      dataUrl,
      text: clippedText,
      size: file.size,
    };
  }

  if (file.size > 260 * 1024) {
    throw new Error('الحد الأقصى لحجم الملف المرفق داخل الغرفة هو 260 كيلوبايت.');
  }
  const buf = new Uint8Array(await file.arrayBuffer());
  const dataUrl = `data:application/octet-stream;base64,${uint8ToBase64(buf)}`;
  if (dataUrl.length > MAX_DATA_URL_LEN || !isSafeAttachmentDataUrl(dataUrl, 'file')) {
    throw new Error('نوع الملف غير مدعوم للمشاركة المباشرة.');
  }
  return {
    kind: 'file',
    name,
    mime: 'application/octet-stream',
    dataUrl,
    size: file.size,
  };
}

export const GroupRoomsPanel: React.FC<GroupRoomsPanelProps> = ({
  user,
  effectiveDisplayName,
  effectiveUserAvatar,
  effectiveRobotName,
  faceTheme,
  customFaceColor = null,
  faceAccessory,
  faceAccessories,
  isAdmin,
  isBanned,
  globalSettings,
  consumeCredit,
  onOpenAuth,
  initialRoomCode,
  onClearInitialRoomCode,
}) => {
  const [myRooms, setMyRooms] = useState<GroupRoomRecord[]>([]);
  const [activeRoomCode, setActiveRoomCode] = useState<string | null>(null);
  const [activeRoom, setActiveRoom] = useState<GroupRoomRecord | null>(null);
  const [participants, setParticipants] = useState<GroupRoomParticipant[]>([]);
  const [messages, setMessages] = useState<GroupRoomMessage[]>([]);

  // Lobby form state
  const [newTitle, setNewTitle] = useState('');
  const [newTopic, setNewTopic] = useState('');
  const [newRobotName, setNewRobotName] = useState(effectiveRobotName || 'سعدون');
  const [joinInput, setJoinInput] = useState(initialRoomCode || '');
  const [busyAction, setBusyAction] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Room chat / UI state
  const [chatInput, setChatInput] = useState('');
  const [aiThinking, setAiThinking] = useState(false);
  const [showNotePanel, setShowNotePanel] = useState(false);
  const [showBrainEditor, setShowBrainEditor] = useState(false);
  const [noteDraft, setNoteDraft] = useState('');
  const [brainDraft, setBrainDraft] = useState('');
  const [handRaised, setHandRaised] = useState(false);
  const [isVoiceAskingAi, setIsVoiceAskingAi] = useState(false);
  const [voiceAiTranscript, setVoiceAiTranscript] = useState('');
  const [pendingAttachment, setPendingAttachment] = useState<PendingAttachment | null>(null);
  const [lightboxImage, setLightboxImage] = useState<{ url: string; name: string } | null>(null);
  const [expandedFileIds, setExpandedFileIds] = useState<Record<string, boolean>>({});
  const [handToasts, setHandToasts] = useState<HandToast[]>([]);
  const [roomBannerNotice, setRoomBannerNotice] = useState<string | null>(null);

  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const lastSpokenIdRef = useRef<string>('');
  const autoJoinedRef = useRef<string | null>(null);
  const recognitionRef = useRef<{ stop?: () => void } | null>(null);
  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const prevHandsRef = useRef<Map<string, boolean> | null>(null);
  const aiResetTimerRef = useRef<number | null>(null);

  // Live animated mouth refs for the embedded synced <SaadounFace />
  const aiAudioLevelRef = useRef<number>(0);
  const aiSpectrumRef = useRef<number[]>(new Array(16).fill(0));

  useEffect(() => {
    setNewRobotName(effectiveRobotName || 'سعدون');
  }, [effectiveRobotName]);

  const myParticipant = useMemo(
    () => (user ? participants.find((p) => p.uid === user.uid) : undefined),
    [participants, user]
  );

  const isHost = Boolean(user && activeRoom && (activeRoom.hostUid === user.uid || isAdmin));
  const isHostMutedMe = Boolean(myParticipant?.hostMuted) || Boolean(activeRoom?.allMuted && !isHost);
  const roomAiEnabled = activeRoom ? activeRoom.aiEnabled !== false : true;
  const roomAiWatchChat = activeRoom ? activeRoom.aiWatchChat !== false : true;

  const effectiveAiMood: RobotMood = useMemo(() => {
    if (!roomAiEnabled) return 'sleeping';
    if (aiThinking) return 'thinking';
    return activeRoom?.aiMood || 'idle';
  }, [activeRoom?.aiMood, aiThinking, roomAiEnabled]);

  // Keep local handRaised synced with host lowering my hand
  useEffect(() => {
    if (myParticipant && typeof myParticipant.handRaised === 'boolean') {
      setHandRaised(myParticipant.handRaised);
    }
  }, [myParticipant]);

  // Animate embedded <SaadounFace /> mouth bars whenever the shared room AI is speaking
  useEffect(() => {
    let rafId = 0;
    const animate = (t: number) => {
      if (effectiveAiMood === 'speaking') {
        const wave = 0.45 + 0.35 * Math.sin(t / 85) + 0.18 * Math.sin(t / 47);
        aiAudioLevelRef.current = Math.max(0.15, Math.min(1, wave));
        for (let i = 0; i < 16; i++) {
          const val = 0.2 + 0.65 * Math.abs(Math.sin(t / 110 + i * 0.55));
          aiSpectrumRef.current[i] = Math.min(1, val * wave * 1.4);
        }
      } else if (effectiveAiMood === 'thinking') {
        aiAudioLevelRef.current = 0.08;
        for (let i = 0; i < 16; i++) {
          aiSpectrumRef.current[i] = 0.08 + 0.12 * Math.max(0, Math.sin(t / 240 - i * 0.45));
        }
      } else {
        aiAudioLevelRef.current *= 0.85;
        for (let i = 0; i < 16; i++) {
          aiSpectrumRef.current[i] *= 0.85;
        }
      }
      rafId = window.requestAnimationFrame(animate);
    };
    rafId = window.requestAnimationFrame(animate);
    return () => window.cancelAnimationFrame(rafId);
  }, [effectiveAiMood]);

  // Clean up AI mood reset timer on unmount
  useEffect(() => {
    return () => {
      if (aiResetTimerRef.current !== null) {
        window.clearTimeout(aiResetTimerRef.current);
      }
    };
  }, []);

  const copyText = async (key: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  // Update current user's participant doc WITHOUT overwriting hostMuted (preserves host enforcement!)
  const updateMyParticipant = useCallback(
    async (
      patch: Partial<
        Pick<GroupRoomParticipant, 'inCall' | 'isMuted' | 'handRaised' | 'handRaisedAt' | 'isSpeaking'>
      >
    ) => {
      if (!user || !activeRoomCode) return;
      try {
        await setDoc(
          doc(db, 'groupRooms', activeRoomCode, 'participants', user.uid),
          {
            uid: user.uid,
            displayName: (effectiveDisplayName || 'مستخدم').slice(0, 80),
            photoURL: (effectiveUserAvatar || '').slice(0, 200_000),
            inCall: patch.inCall ?? myParticipant?.inCall ?? false,
            isMuted: patch.isMuted ?? myParticipant?.isMuted ?? false,
            handRaised: patch.handRaised ?? handRaised,
            ...(patch.handRaisedAt !== undefined ? { handRaisedAt: patch.handRaisedAt } : {}),
            isSpeaking: patch.isSpeaking ?? myParticipant?.isSpeaking ?? false,
            updatedAt: serverTimestamp(),
          },
          { merge: true }
        );
      } catch {
        // ignore transient errors
      }
    },
    [activeRoomCode, effectiveDisplayName, effectiveUserAvatar, handRaised, myParticipant, user]
  );

  const voiceCall = useGroupVoiceCall({
    roomCode: activeRoomCode,
    currentUid: user?.uid || null,
    participants,
    forceMutedByHost: isHostMutedMe,
    forceStopCallAt: activeRoom?.forceStopCallAt,
    onHostForceStopCall: () => {
      setRoomBannerNotice('أنهى صاحب الغرفة المكالمة الصوتية للجميع.');
      window.setTimeout(() => setRoomBannerNotice(null), 5000);
    },
    onUpdateMyCallState: (patch) => {
      void updateMyParticipant(patch);
    },
  });

  // Load current user's recent rooms (bounded query)
  useEffect(() => {
    if (!user) {
      setMyRooms([]);
      return;
    }
    const q = query(
      collection(db, 'groupRooms'),
      where('memberIds', 'array-contains', user.uid),
      limit(20)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs
          .map((d) => d.data() as GroupRoomRecord)
          .filter((r) => r && r.code);
        setMyRooms(list);
      },
      () => {
        // ignore permission error on logout transition
      }
    );
    return () => unsub();
  }, [user]);

  // Subscribe to active room metadata, participants, and messages
  useEffect(() => {
    if (!user || !activeRoomCode) {
      setActiveRoom(null);
      setParticipants([]);
      setMessages([]);
      prevHandsRef.current = null;
      setHandToasts([]);
      return;
    }

    const roomRef = doc(db, 'groupRooms', activeRoomCode);
    const unsubRoom = onSnapshot(
      roomRef,
      (snap) => {
        if (!snap.exists()) {
          setErrorMsg('تم إغلاق الغرفة أو حذفها.');
          setActiveRoomCode(null);
          return;
        }
        const data = snap.data() as GroupRoomRecord;
        if (!isAdmin && Array.isArray(data.bannedUids) && data.bannedUids.includes(user.uid)) {
          setErrorMsg('تم حظرك من دخول هذه الغرفة من قِبل صاحب الغرفة.');
          setActiveRoomCode(null);
          return;
        }
        if (!isAdmin && Array.isArray(data.memberIds) && !data.memberIds.includes(user.uid)) {
          setErrorMsg('تم إخراجك من الغرفة أو غادرتها.');
          setActiveRoomCode(null);
          return;
        }
        setActiveRoom(data);
        setNoteDraft((prev) =>
          document.activeElement?.getAttribute('data-room-note') === 'true' ? prev : data.pinnedNote || ''
        );
        setBrainDraft((prev) =>
          document.activeElement?.getAttribute('data-room-brain') === 'true' ? prev : data.aiBrainNote || ''
        );

        // Speak shared AI reply aloud for every member who hasn't muted the speaker
        if (
          data.aiEnabled !== false &&
          data.lastAiSpeechId &&
          data.lastAiSpeechText &&
          lastSpokenIdRef.current !== '' &&
          data.lastAiSpeechId !== lastSpokenIdRef.current &&
          !voiceCall.speakerMuted
        ) {
          speakGroupAiReply(data.lastAiSpeechText);
        }
        if (data.lastAiSpeechId) {
          lastSpokenIdRef.current = data.lastAiSpeechId;
        }
      },
      (err) => {
        setErrorMsg(err.message || 'تعذر مزامنة الغرفة.');
      }
    );

    const unsubParticipants = onSnapshot(
      query(collection(db, 'groupRooms', activeRoomCode, 'participants'), limit(20)),
      (snap) => {
        const list = snap.docs.map((d) => d.data() as GroupRoomParticipant);
        setParticipants(list);

        // Detect newly raised hands for live notification banner + chime
        const nextMap = new Map<string, boolean>();
        list.forEach((p) => nextMap.set(p.uid, Boolean(p.handRaised)));

        if (prevHandsRef.current !== null) {
          const newlyRaised = list.filter(
            (p) => p.handRaised && !prevHandsRef.current?.get(p.uid)
          );
          if (newlyRaised.length > 0) {
            playRaiseHandChime();
            const added: HandToast[] = newlyRaised.map((p) => ({
              id: `hand_${p.uid}_${Date.now()}`,
              uid: p.uid,
              displayName: p.displayName || 'عضو',
              createdAt: Date.now(),
            }));
            setHandToasts((prev) => {
              const filtered = prev.filter((t) => !added.some((a) => a.uid === t.uid));
              return [...added, ...filtered].slice(0, 4);
            });
            added.forEach((toast) => {
              window.setTimeout(() => {
                setHandToasts((prev) => prev.filter((t) => t.id !== toast.id));
              }, 9500);
            });
          }
        }
        prevHandsRef.current = nextMap;
      },
      () => {}
    );

    const unsubMessages = onSnapshot(
      query(
        collection(db, 'groupRooms', activeRoomCode, 'messages'),
        orderBy('createdAt', 'asc'),
        limit(80)
      ),
      (snap) => {
        setMessages(snap.docs.map((d) => d.data() as GroupRoomMessage));
      },
      () => {}
    );

    // Ensure my participant record is present (never overwrite hostMuted!)
    void setDoc(
      doc(db, 'groupRooms', activeRoomCode, 'participants', user.uid),
      {
        uid: user.uid,
        displayName: (effectiveDisplayName || 'مستخدم').slice(0, 80),
        photoURL: (effectiveUserAvatar || '').slice(0, 200_000),
        inCall: false,
        isMuted: false,
        handRaised: false,
        isSpeaking: false,
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    ).catch(() => {});

    return () => {
      unsubRoom();
      unsubParticipants();
      unsubMessages();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeRoomCode, isAdmin, user?.uid]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, aiThinking]);

  const postMessage = useCallback(
    async (
      roomCode: string,
      payload: {
        role: 'user' | 'assistant' | 'system';
        text: string;
        senderName?: string;
        senderPhoto?: string;
        triggeredBy?: string;
        attachment?: PendingAttachment | null;
      }
    ) => {
      if (!user) return;
      const msgId = `msg_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
      const fallbackText =
        payload.attachment?.kind === 'image'
          ? `أرسل صورة: ${payload.attachment.name}`
          : payload.attachment?.kind === 'file'
            ? `أرسل ملفاً: ${payload.attachment.name}`
            : '';
      const cleanText = (payload.text.trim() || fallbackText).slice(0, 8000);
      if (!cleanText) return;

      const att = payload.attachment;
      const safeAtt =
        att && isSafeAttachmentDataUrl(att.dataUrl, att.kind) && att.dataUrl.length <= 420_000
          ? {
              attachmentKind: att.kind,
              attachmentName: att.name.slice(0, 120),
              attachmentMime: att.mime.slice(0, 80),
              attachmentDataUrl: att.dataUrl,
              ...(att.text ? { attachmentText: att.text.slice(0, MAX_FILE_TEXT_LEN) } : {}),
              attachmentSize: Math.max(0, Math.round(att.size)),
            }
          : {};

      await setDoc(doc(db, 'groupRooms', roomCode, 'messages', msgId), {
        id: msgId,
        senderUid: user.uid,
        senderName: (payload.senderName || effectiveDisplayName || 'مستخدم').slice(0, 80),
        senderPhoto:
          payload.role === 'assistant' ? '' : (payload.senderPhoto ?? effectiveUserAvatar ?? '').slice(0, 200_000),
        role: payload.role,
        text: cleanText,
        ...(payload.triggeredBy ? { triggeredBy: payload.triggeredBy.slice(0, 80) } : {}),
        ...safeAtt,
        createdAt: serverTimestamp(),
      });
    },
    [effectiveDisplayName, effectiveUserAvatar, user]
  );

  const askRoomAi = useCallback(
    async (
      promptText: string,
      speakerName: string,
      speakForAll: boolean,
      attachment?: {
        kind?: 'image' | 'file';
        name?: string;
        dataUrl?: string;
        text?: string;
      }
    ) => {
      if (!user || !activeRoom || !activeRoomCode) return;
      if (activeRoom.aiEnabled === false) {
        setErrorMsg(`الذكاء الاصطناعي (${activeRoom.robotName}) متوقف حالياً — اضغط زر التشغيل لتفعيله.`);
        return;
      }
      if (isBanned) {
        setErrorMsg('حسابك مجمّد مؤقتاً ولا يمكن استخدام الذكاء الاصطناعي.');
        return;
      }
      if (!isClientGeminiConfigured()) {
        setErrorMsg('مفتاح VITE_GEMINI_API_KEY غير مضبوط حالياً لتشغيل الذكاء الاصطناعي داخل الغرفة.');
        return;
      }
      const allowed = await consumeCredit();
      if (!allowed) {
        setErrorMsg('نفد رصيدك اليومي — اشحن الباقة لتستمر في مناداة الذكاء الاصطناعي داخل الغرفة.');
        return;
      }

      setAiThinking(true);
      setErrorMsg(null);
      if (aiResetTimerRef.current !== null) {
        window.clearTimeout(aiResetTimerRef.current);
        aiResetTimerRef.current = null;
      }

      const readingStatus =
        attachment?.kind === 'image'
          ? `يحلّل الصورة (${attachment.name || 'صورة'}) للجميع...`
          : attachment?.kind === 'file'
            ? `يقرأ الملف (${attachment.name || 'ملف'}) ويفهمه للجميع...`
            : `يقرأ المحادثة ويفكر في رد لـ ${speakerName}...`;

      void updateDoc(doc(db, 'groupRooms', activeRoomCode), {
        aiMood: 'thinking',
        aiStatusText: readingStatus.slice(0, 160),
        updatedAt: serverTimestamp(),
      }).catch(() => {});

      try {
        const ctx = buildGroupConversationContext(messages, activeRoom.robotName);
        const reply = await runGroupChatReplyClient({
          robotName: activeRoom.robotName,
          roomTitle: activeRoom.title,
          roomTopic: activeRoom.topic,
          aiBrainNote: activeRoom.aiBrainNote,
          conversationContext: ctx,
          latestSpeaker: speakerName,
          latestText: promptText,
          attachedImageDataUrl:
            attachment?.kind === 'image' && isSafeAttachmentDataUrl(attachment.dataUrl, 'image')
              ? attachment.dataUrl
              : undefined,
          attachedFileName: attachment?.kind === 'file' ? attachment.name : undefined,
          attachedFileText: attachment?.kind === 'file' ? attachment.text : undefined,
          globalSystemPrompt: globalSettings.globalSystemPrompt,
        });

        await postMessage(activeRoomCode, {
          role: 'assistant',
          senderName: activeRoom.robotName,
          text: reply,
          triggeredBy: speakerName,
        });

        const speechId = `sp_${Date.now().toString(36)}`;
        await updateDoc(doc(db, 'groupRooms', activeRoomCode), {
          aiMood: speakForAll ? 'speaking' : 'happy',
          aiStatusText: speakForAll ? `يتحدث الآن مع الجميع (${activeRoom.robotName})` : 'أرسل رده للجميع',
          ...(speakForAll
            ? {
                lastAiSpeechId: speechId,
                lastAiSpeechText: reply.slice(0, 1900),
              }
            : {}),
          updatedAt: serverTimestamp(),
        }).catch(() => {});

        if (speakForAll) {
          if (!voiceCall.speakerMuted) {
            speakGroupAiReply(reply);
          }
          lastSpokenIdRef.current = speechId;
        }

        // Return synced face calmly back to watching mode
        const speakMs = Math.min(9000, Math.max(3200, reply.length * 42));
        aiResetTimerRef.current = window.setTimeout(() => {
          void updateDoc(doc(db, 'groupRooms', activeRoomCode), {
            aiMood: 'idle',
            aiStatusText: 'يراقب المحادثة ويفهم الكل',
            updatedAt: serverTimestamp(),
          }).catch(() => {});
        }, speakMs);
      } catch (err) {
        void updateDoc(doc(db, 'groupRooms', activeRoomCode), {
          aiMood: 'idle',
          aiStatusText: 'يراقب المحادثة ويفهم الكل',
          updatedAt: serverTimestamp(),
        }).catch(() => {});
        setErrorMsg(err instanceof Error ? err.message : 'تعذر رد الذكاء الاصطناعي داخل الغرفة.');
      } finally {
        setAiThinking(false);
      }
    },
    [
      activeRoom,
      activeRoomCode,
      consumeCredit,
      globalSettings.globalSystemPrompt,
      isBanned,
      messages,
      postMessage,
      user,
      voiceCall.speakerMuted,
    ]
  );

  const handleCreateRoom = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!user) {
      onOpenAuth();
      return;
    }
    const title = newTitle.trim() || `غرفة ${effectiveDisplayName || 'الأصدقاء'}`;
    setBusyAction(true);
    setErrorMsg(null);
    try {
      let code = generateRoomCode8();
      for (let attempt = 0; attempt < 5; attempt++) {
        const exists = (await getDoc(doc(db, 'groupRooms', code))).exists();
        if (!exists) break;
        code = generateRoomCode8();
      }
      const normAccessories = normalizeAccessories(faceAccessory, faceAccessories);
      const roomDoc: GroupRoomRecord = {
        code,
        title: title.slice(0, 80),
        topic: newTopic.trim().slice(0, 300),
        robotName: (newRobotName.trim() || effectiveRobotName || 'سعدون').slice(0, 40),
        hostUid: user.uid,
        hostName: (effectiveDisplayName || 'المضيف').slice(0, 80),
        memberIds: [user.uid],
        bannedUids: [],
        autoAi: false,
        aiEnabled: true,
        aiWatchChat: true,
        aiMood: 'idle',
        aiStatusText: 'يراقب المحادثة ويفهم الكل',
        aiTheme: sanitizeTheme(faceTheme),
        aiCustomColor: sanitizeCustomColor(customFaceColor),
        aiAccessory: faceAccessory || 'none',
        aiAccessories: normAccessories,
        aiBrainNote: '',
        allMuted: false,
        isLocked: false,
        pinnedNote: '',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      await setDoc(doc(db, 'groupRooms', code), roomDoc);
      await setDoc(doc(db, 'groupRooms', code, 'participants', user.uid), {
        uid: user.uid,
        displayName: (effectiveDisplayName || 'المضيف').slice(0, 80),
        photoURL: (effectiveUserAvatar || '').slice(0, 200_000),
        inCall: false,
        isMuted: false,
        hostMuted: false,
        handRaised: false,
        isSpeaking: false,
        updatedAt: serverTimestamp(),
      });
      await postMessage(code, {
        role: 'system',
        senderName: 'النظام',
        text: `أنشأ ${effectiveDisplayName || 'المضيف'} الغرفة بكود ${formatRoomCode(code)}. نفس وجه وعقل ${roomDoc.robotName} متزامن الآن لكل الأعضاء!`,
      });
      lastSpokenIdRef.current = 'init';
      setActiveRoomCode(code);
      setNewTitle('');
      setNewTopic('');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'تعذر إنشاء الغرفة الجماعية.');
    } finally {
      setBusyAction(false);
    }
  };

  const handleJoinRoomByCode = useCallback(
    async (rawCode: string) => {
      if (!user) {
        onOpenAuth();
        return;
      }
      const code = normalizeRoomCodeInput(rawCode);
      if (!code) {
        setErrorMsg('من فضلك أدخل كود الغرفة الصحيح المكون من 8 أرقام.');
        return;
      }
      setBusyAction(true);
      setErrorMsg(null);
      try {
        const roomRef = doc(db, 'groupRooms', code);
        const snap = await getDoc(roomRef);
        if (!snap.exists()) {
          setErrorMsg(`لا توجد غرفة بالكود ${formatRoomCode(code)}. تأكد من الأرقام الثمانية.`);
          return;
        }
        const data = snap.data() as GroupRoomRecord;
        if (!isAdmin && Array.isArray(data.bannedUids) && data.bannedUids.includes(user.uid)) {
          setErrorMsg('تم حظرك من دخول هذه الغرفة من قِبل صاحب الغرفة.');
          return;
        }
        const alreadyMember = Array.isArray(data.memberIds) && data.memberIds.includes(user.uid);
        if (!alreadyMember && !isAdmin) {
          if (data.isLocked) {
            setErrorMsg('هذه الغرفة مقفلة حالياً من قِبل المضيف.');
            return;
          }
          if ((data.memberIds || []).length >= 16) {
            setErrorMsg('الغرفة ممتلئة (الحد الأقصى 16 عضواً).');
            return;
          }
          await updateDoc(roomRef, {
            memberIds: arrayUnion(user.uid),
            updatedAt: serverTimestamp(),
          });
        }
        await setDoc(
          doc(db, 'groupRooms', code, 'participants', user.uid),
          {
            uid: user.uid,
            displayName: (effectiveDisplayName || 'عضو').slice(0, 80),
            photoURL: (effectiveUserAvatar || '').slice(0, 200_000),
            inCall: false,
            isMuted: false,
            handRaised: false,
            isSpeaking: false,
            updatedAt: serverTimestamp(),
          },
          { merge: true }
        );
        if (!alreadyMember) {
          await postMessage(code, {
            role: 'system',
            senderName: 'النظام',
            text: `انضم ${effectiveDisplayName || 'عضو'} إلى الغرفة!`,
          });
        }
        lastSpokenIdRef.current = data.lastAiSpeechId || 'init';
        setActiveRoomCode(code);
        setJoinInput('');
        onClearInitialRoomCode?.();
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'تعذر الانضمام إلى الغرفة.');
      } finally {
        setBusyAction(false);
      }
    },
    [effectiveDisplayName, effectiveUserAvatar, isAdmin, onClearInitialRoomCode, onOpenAuth, postMessage, user]
  );

  // Auto-join from `?room=XXXXXXXX` invite link once signed in
  useEffect(() => {
    if (user && initialRoomCode && autoJoinedRef.current !== initialRoomCode && !activeRoomCode) {
      autoJoinedRef.current = initialRoomCode;
      void handleJoinRoomByCode(initialRoomCode);
    }
  }, [activeRoomCode, handleJoinRoomByCode, initialRoomCode, user]);

  const handlePickImage = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setErrorMsg(null);
    try {
      const att = await compressImageToDataUrl(file);
      setPendingAttachment(att);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'تعذر تجهيز الصورة.');
    }
  };

  const handlePickFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setErrorMsg(null);
    try {
      if (file.type.startsWith('image/')) {
        const att = await compressImageToDataUrl(file);
        setPendingAttachment(att);
      } else {
        const att = await readSafeFileAttachment(file);
        setPendingAttachment(att);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'تعذر إرفاق الملف.');
    }
  };

  const handleSendChat = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const text = chatInput.trim();
    const att = pendingAttachment;
    if ((!text && !att) || !activeRoom || !activeRoomCode || !user) return;
    setChatInput('');
    setPendingAttachment(null);
    try {
      await postMessage(activeRoomCode, { role: 'user', text, attachment: att });
      const triggerText =
        text || (att?.kind === 'image' ? `شارك صورة: ${att.name}` : `شارك ملفاً: ${att?.name || ''}`);
      if (
        roomAiEnabled &&
        shouldTriggerGroupAi(triggerText, activeRoom.robotName, Boolean(activeRoom.autoAi && roomAiWatchChat))
      ) {
        await askRoomAi(
          triggerText,
          effectiveDisplayName || 'عضو',
          true,
          att ? { kind: att.kind, name: att.name, dataUrl: att.dataUrl, text: att.text } : undefined
        );
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'تعذر إرسال الرسالة.');
    }
  };

  const handleToggleVoiceAskAi = () => {
    if (!roomAiEnabled) {
      setErrorMsg(`الذكاء الاصطناعي (${activeRoom?.robotName || 'سعدون'}) متوقف حالياً.`);
      return;
    }
    if (isVoiceAskingAi) {
      try {
        recognitionRef.current?.stop?.();
      } catch {
        // ignore
      }
      setIsVoiceAskingAi(false);
      return;
    }

    const SpeechRec =
      (window as unknown as {
        SpeechRecognition?: new () => {
          lang: string;
          interimResults: boolean;
          continuous: boolean;
          onresult: ((e: { results: ArrayLike<{ 0: { transcript: string } }> }) => void) | null;
          onend: (() => void) | null;
          onerror: (() => void) | null;
          start: () => void;
          stop: () => void;
        };
        webkitSpeechRecognition?: new () => {
          lang: string;
          interimResults: boolean;
          continuous: boolean;
          onresult: ((e: { results: ArrayLike<{ 0: { transcript: string } }> }) => void) | null;
          onend: (() => void) | null;
          onerror: (() => void) | null;
          start: () => void;
          stop: () => void;
        };
      }).SpeechRecognition ||
      (window as unknown as {
        webkitSpeechRecognition?: new () => {
          lang: string;
          interimResults: boolean;
          continuous: boolean;
          onresult: ((e: { results: ArrayLike<{ 0: { transcript: string } }> }) => void) | null;
          onend: (() => void) | null;
          onerror: (() => void) | null;
          start: () => void;
          stop: () => void;
        };
      }).webkitSpeechRecognition;

    if (!SpeechRec || !activeRoomCode || !activeRoom) {
      setErrorMsg(
        'المتصفح الحالي لا يدعم تحويل الصوت لنص (جرّب Chrome أو اكتب رسالتك بـ @' +
          (activeRoom?.robotName || 'سعدون') +
          ').'
      );
      return;
    }

    setErrorMsg(null);
    setVoiceAiTranscript('');
    let captured = '';
    try {
      const rec = new SpeechRec();
      rec.lang = 'ar-EG';
      rec.interimResults = true;
      rec.continuous = false;
      rec.onresult = (event) => {
        let t = '';
        for (let i = 0; i < event.results.length; i++) {
          t += event.results[i][0].transcript + ' ';
        }
        captured = t.trim();
        setVoiceAiTranscript(captured);
      };
      rec.onerror = () => {
        setIsVoiceAskingAi(false);
        setVoiceAiTranscript('');
      };
      rec.onend = () => {
        setIsVoiceAskingAi(false);
        const finalSaid = captured.trim();
        setVoiceAiTranscript('');
        if (finalSaid && activeRoomCode) {
          void (async () => {
            await postMessage(activeRoomCode, {
              role: 'user',
              text: `🎙️ ${finalSaid}`,
            });
            await askRoomAi(finalSaid, effectiveDisplayName || 'عضو', true);
          })();
        }
      };
      recognitionRef.current = rec;
      setIsVoiceAskingAi(true);
      rec.start();
    } catch {
      setIsVoiceAskingAi(false);
    }
  };

  const handleToggleHand = () => {
    const next = !handRaised;
    setHandRaised(next);
    void updateMyParticipant({
      handRaised: next,
      handRaisedAt: next ? Date.now() : 0,
      inCall: voiceCall.inCall,
      isMuted: voiceCall.isMuted,
    });
  };

  const handleLeaveRoom = async () => {
    if (!activeRoomCode || !user || !activeRoom) return;
    voiceCall.leaveCall();
    try {
      await deleteDoc(doc(db, 'groupRooms', activeRoomCode, 'participants', user.uid)).catch(() => {});
      if (activeRoom.hostUid !== user.uid) {
        await postMessage(activeRoomCode, {
          role: 'system',
          senderName: 'النظام',
          text: `غادر ${effectiveDisplayName || 'عضو'} الغرفة.`,
        }).catch(() => {});
        await updateDoc(doc(db, 'groupRooms', activeRoomCode), {
          memberIds: arrayRemove(user.uid),
          updatedAt: serverTimestamp(),
        }).catch(() => {});
      }
    } finally {
      setActiveRoomCode(null);
      setHandRaised(false);
      setPendingAttachment(null);
    }
  };

  const handleCloseAndDeleteRoom = async () => {
    if (!activeRoomCode || !activeRoom || !user || !isHost) return;
    voiceCall.leaveCall();
    setBusyAction(true);
    try {
      const [pSnap, mSnap, sSnap] = await Promise.all([
        getDocs(collection(db, 'groupRooms', activeRoomCode, 'participants')),
        getDocs(collection(db, 'groupRooms', activeRoomCode, 'messages')),
        getDocs(collection(db, 'groupRooms', activeRoomCode, 'signals')),
      ]);
      await Promise.all([
        ...pSnap.docs.map((d) => deleteDoc(d.ref).catch(() => {})),
        ...mSnap.docs.map((d) => deleteDoc(d.ref).catch(() => {})),
        ...sSnap.docs.map((d) => deleteDoc(d.ref).catch(() => {})),
      ]);
      await deleteDoc(doc(db, 'groupRooms', activeRoomCode));
      setActiveRoomCode(null);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'تعذر إغلاق الغرفة.');
    } finally {
      setBusyAction(false);
    }
  };

  // ---------- HOST MODERATION CONTROLS ----------
  const handleHostToggleMuteMember = async (p: GroupRoomParticipant) => {
    if (!activeRoomCode || !isHost || p.uid === activeRoom?.hostUid) return;
    const nextMuted = !p.hostMuted;
    try {
      await updateDoc(doc(db, 'groupRooms', activeRoomCode, 'participants', p.uid), {
        hostMuted: nextMuted,
        isMuted: nextMuted ? true : false,
        ...(nextMuted ? { isSpeaking: false } : {}),
        updatedAt: serverTimestamp(),
      });
      await postMessage(activeRoomCode, {
        role: 'system',
        senderName: 'النظام',
        text: nextMuted ? `قام صاحب الغرفة بكتم ${p.displayName}.` : `سمح صاحب الغرفة لـ ${p.displayName} بالتحدث.`,
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'تعذر تحديث حالة كتم العضو.');
    }
  };

  const handleHostAllowSpeak = async (targetUid: string, targetName: string) => {
    if (!activeRoomCode || !isHost) return;
    try {
      await updateDoc(doc(db, 'groupRooms', activeRoomCode, 'participants', targetUid), {
        hostMuted: false,
        isMuted: false,
        handRaised: false,
        handRaisedAt: 0,
        updatedAt: serverTimestamp(),
      });
      setHandToasts((prev) => prev.filter((t) => t.uid !== targetUid));
      await postMessage(activeRoomCode, {
        role: 'system',
        senderName: 'النظام',
        text: `سمح صاحب الغرفة لـ ${targetName} بالكلام وأنزل يده.`,
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'تعذر السماح للعضو بالكلام.');
    }
  };

  const handleHostLowerHand = async (targetUid: string) => {
    if (!activeRoomCode || !isHost) return;
    try {
      await updateDoc(doc(db, 'groupRooms', activeRoomCode, 'participants', targetUid), {
        handRaised: false,
        handRaisedAt: 0,
        updatedAt: serverTimestamp(),
      });
      setHandToasts((prev) => prev.filter((t) => t.uid !== targetUid));
    } catch {
      // ignore
    }
  };

  const handleHostToggleAllMuted = async () => {
    if (!activeRoomCode || !activeRoom || !isHost) return;
    const next = !activeRoom.allMuted;
    try {
      await updateDoc(doc(db, 'groupRooms', activeRoomCode), {
        allMuted: next,
        updatedAt: serverTimestamp(),
      });
      await postMessage(activeRoomCode, {
        role: 'system',
        senderName: 'النظام',
        text: next ? 'قام صاحب الغرفة بكتم جميع الأعضاء.' : 'قام صاحب الغرفة بإلغاء كتم الجميع.',
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'تعذر تطبيق كتم الجميع.');
    }
  };

  const handleHostStopCallForEveryone = async () => {
    if (!activeRoomCode || !isHost) return;
    voiceCall.leaveCall();
    try {
      await updateDoc(doc(db, 'groupRooms', activeRoomCode), {
        forceStopCallAt: Date.now(),
        updatedAt: serverTimestamp(),
      });
      await postMessage(activeRoomCode, {
        role: 'system',
        senderName: 'النظام',
        text: 'أنهى صاحب الغرفة المكالمة الصوتية لجميع الأعضاء.',
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'تعذر إنهاء المكالمة للجميع.');
    }
  };

  const handleKickMember = async (targetUid: string, targetName: string, alsoBan: boolean) => {
    if (!activeRoomCode || !activeRoom || !user || !isHost) return;
    if (targetUid === activeRoom.hostUid) return;
    try {
      await updateDoc(doc(db, 'groupRooms', activeRoomCode), {
        memberIds: arrayRemove(targetUid),
        ...(alsoBan ? { bannedUids: arrayUnion(targetUid) } : {}),
        updatedAt: serverTimestamp(),
      });
      await deleteDoc(doc(db, 'groupRooms', activeRoomCode, 'participants', targetUid)).catch(() => {});
      setHandToasts((prev) => prev.filter((t) => t.uid !== targetUid));
      await postMessage(activeRoomCode, {
        role: 'system',
        senderName: 'النظام',
        text: alsoBan ? `تم طرد وحظر ${targetName} من الغرفة.` : `تم إخراج ${targetName} من الغرفة.`,
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'تعذر تنفيذ الإجراء على العضو.');
    }
  };

  const handleUnbanUid = async (targetUid: string) => {
    if (!activeRoomCode || !isHost) return;
    try {
      await updateDoc(doc(db, 'groupRooms', activeRoomCode), {
        bannedUids: arrayRemove(targetUid),
        updatedAt: serverTimestamp(),
      });
    } catch {
      // ignore
    }
  };

  const handleToggleLock = async () => {
    if (!activeRoomCode || !activeRoom || !isHost) return;
    await updateDoc(doc(db, 'groupRooms', activeRoomCode), {
      isLocked: !activeRoom.isLocked,
      updatedAt: serverTimestamp(),
    });
  };

  const handleToggleAutoAi = async () => {
    if (!activeRoomCode || !activeRoom || !isHost) return;
    const next = !activeRoom.autoAi;
    await updateDoc(doc(db, 'groupRooms', activeRoomCode), {
      autoAi: next,
      ...(next ? { aiWatchChat: true } : {}),
      updatedAt: serverTimestamp(),
    });
  };

  const handleToggleAiPower = async () => {
    if (!activeRoomCode || !activeRoom || !isHost) return;
    const nextEnabled = !roomAiEnabled;
    await updateDoc(doc(db, 'groupRooms', activeRoomCode), {
      aiEnabled: nextEnabled,
      aiMood: nextEnabled ? 'idle' : 'sleeping',
      aiStatusText: nextEnabled ? 'يراقب المحادثة ويفهم الكل' : 'متوقف مؤقتاً بأمر صاحب الغرفة',
      updatedAt: serverTimestamp(),
    });
    await postMessage(activeRoomCode, {
      role: 'system',
      senderName: 'النظام',
      text: nextEnabled
        ? `تم تشغيل ${activeRoom.robotName} ومزامنته مع الجميع.`
        : `تم إيقاف ${activeRoom.robotName} مؤقتاً.`,
    });
  };

  const handleToggleWatchChat = async () => {
    if (!activeRoomCode || !activeRoom || !isHost) return;
    const next = !roomAiWatchChat;
    await updateDoc(doc(db, 'groupRooms', activeRoomCode), {
      aiWatchChat: next,
      aiStatusText: next ? 'يراقب المحادثة ويفهم الكل' : 'ينتظر المناداة فقط',
      updatedAt: serverTimestamp(),
    });
  };

  const handleSyncHostFaceToRoom = async () => {
    if (!activeRoomCode || !isHost) return;
    try {
      await updateDoc(doc(db, 'groupRooms', activeRoomCode), {
        aiTheme: sanitizeTheme(faceTheme),
        aiCustomColor: sanitizeCustomColor(customFaceColor),
        aiAccessory: faceAccessory || 'none',
        aiAccessories: normalizeAccessories(faceAccessory, faceAccessories),
        updatedAt: serverTimestamp(),
      });
      setCopiedKey('face_synced');
      setTimeout(() => setCopiedKey(null), 1600);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'تعذر مزامنة مظهر الوجه.');
    }
  };

  const handleSavePinnedNote = async () => {
    if (!activeRoomCode) return;
    try {
      await updateDoc(doc(db, 'groupRooms', activeRoomCode), {
        pinnedNote: noteDraft.slice(0, 4000),
        updatedAt: serverTimestamp(),
      });
      setCopiedKey('note_saved');
      setTimeout(() => setCopiedKey(null), 1500);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'تعذر حفظ الملاحظة المشتركة.');
    }
  };

  const handleSaveAiBrain = async () => {
    if (!activeRoomCode) return;
    try {
      await updateDoc(doc(db, 'groupRooms', activeRoomCode), {
        aiBrainNote: brainDraft.slice(0, 2000),
        updatedAt: serverTimestamp(),
      });
      setCopiedKey('brain_saved');
      setTimeout(() => setCopiedKey(null), 1500);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'تعذر حفظ ذاكرة العقل المشترك.');
    }
  };

  const raisedHandsCount = participants.filter((p) => p.handRaised).length;

  // ---------- UNAUTHENTICATED ----------
  if (!user) {
    return (
      <div className="max-w-xl mx-auto py-12 px-4">
        <div className="glass-panel rounded-3xl p-8 text-center space-y-4">
          <div className="w-16 h-16 rounded-2xl bg-sky-500/20 border border-sky-400/35 flex items-center justify-center text-sky-300 mx-auto">
            <Users className="w-8 h-8" />
          </div>
          <h2 className="text-xl font-extrabold text-slate-100">الغرف الجماعية والمكالمات مع الذكاء الاصطناعي</h2>
          <p className="text-sm text-slate-300 leading-relaxed">
            متاحة لجميع المستخدمين مجاناً! اعمل غرفة بكود من <strong className="text-sky-300">8 أرقام</strong> ابعته لأصحابك؛ يدخلوا فوراً في نفس الشات والمكالمة الصوتية ويشارككم وجه وعقل <strong className="text-emerald-300">{effectiveRobotName}</strong> في نفس اللحظة مع مشاركة الصور والملفات.
          </p>
          {initialRoomCode && (
            <p className="text-xs font-bold text-amber-300 bg-amber-500/10 border border-amber-400/30 rounded-xl px-3 py-2 inline-block">
              لديك دعوة جاهزة للغرفة رقم: <span dir="ltr" className="font-mono">{formatRoomCode(initialRoomCode)}</span>
            </p>
          )}
          <div>
            <button
              type="button"
              onClick={onOpenAuth}
              className="inline-flex items-center gap-2 rounded-2xl bg-sky-400 text-slate-950 font-bold px-6 py-3 text-sm hover:bg-sky-300 transition-colors"
            >
              <LogIn className="w-4 h-4" />
              <span>سجّل دخولك لإنشاء أو دخول غرفة</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  // ---------- LOBBY VIEW ----------
  if (!activeRoomCode || !activeRoom) {
    return (
      <div className="max-w-5xl mx-auto space-y-5 pb-12">
        <div className="glass-panel rounded-3xl p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4 border border-sky-400/20">
          <div className="flex items-start gap-3">
            <div className="w-12 h-12 rounded-2xl bg-sky-500/20 border border-sky-400/35 flex items-center justify-center text-sky-300 shrink-0">
              <Users className="w-6 h-6" />
            </div>
            <div>
              <h2 className="text-lg sm:text-xl font-extrabold text-slate-100">الغرف الجماعية والمكالمات المباشرة</h2>
              <p className="text-xs sm:text-sm text-slate-300 mt-0.5 leading-relaxed">
                متاحة لجميع المستخدمين — أنشئ غرفة بكود 8 أرقام مع نفس وجه وعقل {effectiveRobotName} الحي متزامناً للجميع، تحكم كامل لصاحب الغرفة، إشعارات رفع اليد، ومشاركة الصور والملفات!
              </p>
            </div>
          </div>
        </div>

        {errorMsg && (
          <div className="flex items-center justify-between gap-2 rounded-2xl bg-red-500/15 border border-red-400/30 px-4 py-3 text-xs text-red-200">
            <div className="flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
            <button type="button" onClick={() => setErrorMsg(null)}>
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {/* Create Room */}
          <form onSubmit={handleCreateRoom} className="glass-panel rounded-3xl p-5 space-y-3.5">
            <div className="flex items-center gap-2 text-sm font-bold text-emerald-300">
              <Plus className="w-4 h-4" />
              <span>إنشاء غرفة جديدة</span>
            </div>
            <div className="space-y-2.5">
              <input
                type="text"
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                maxLength={80}
                placeholder="اسم الغرفة (مثلاً: شلة المشروع / جلسة مذاكرة)"
                className="w-full rounded-2xl bg-white/[0.06] border border-white/[0.12] px-4 py-2.5 text-sm text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-emerald-400/60"
              />
              <input
                type="text"
                value={newTopic}
                onChange={(e) => setNewTopic(e.target.value)}
                maxLength={300}
                placeholder="موضوع الغرفة للذكاء الاصطناعي (اختياري)"
                className="w-full rounded-2xl bg-white/[0.06] border border-white/[0.12] px-4 py-2.5 text-xs sm:text-sm text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-emerald-400/60"
              />
              <input
                type="text"
                value={newRobotName}
                onChange={(e) => setNewRobotName(e.target.value)}
                maxLength={40}
                placeholder="اسم الذكاء الاصطناعي داخل الغرفة"
                className="w-full rounded-2xl bg-white/[0.06] border border-white/[0.12] px-4 py-2.5 text-xs sm:text-sm text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-emerald-400/60"
              />
            </div>
            <button
              type="submit"
              disabled={busyAction}
              className="w-full rounded-2xl bg-emerald-400 text-slate-950 font-extrabold py-3 text-sm hover:bg-emerald-300 transition-colors flex items-center justify-center gap-2 disabled:opacity-50"
            >
              {busyAction ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
              <span>إنشاء غرفة وتوليد كود 8 أرقام</span>
            </button>
          </form>

          {/* Join by 8-Digit Code */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleJoinRoomByCode(joinInput);
            }}
            className="glass-panel rounded-3xl p-5 flex flex-col justify-between gap-4"
          >
            <div className="space-y-3">
              <div className="flex items-center gap-2 text-sm font-bold text-sky-300">
                <Link2 className="w-4 h-4" />
                <span>الانضمام بكود من 8 أرقام</span>
              </div>
              <p className="text-xs text-slate-300 leading-relaxed">
                أدخل الكود اللي بعتهولك صاحبك (يدعم الأرقام العربية أو الإنجليزية أو الفواصل) وهتدخل فوراً في الشات والمكالمة.
              </p>
              <input
                type="text"
                value={joinInput}
                onChange={(e) => setJoinInput(e.target.value)}
                dir="ltr"
                inputMode="numeric"
                maxLength={12}
                placeholder="4829-1054"
                className="w-full text-center tracking-[0.25em] font-mono text-xl font-extrabold rounded-2xl bg-slate-950/60 border border-sky-400/35 px-4 py-3.5 text-sky-200 placeholder:text-slate-600 focus:outline-none focus:border-sky-400"
              />
            </div>
            <button
              type="submit"
              disabled={busyAction || !normalizeRoomCodeInput(joinInput)}
              className="w-full rounded-2xl bg-sky-400 text-slate-950 font-extrabold py-3 text-sm hover:bg-sky-300 transition-colors flex items-center justify-center gap-2 disabled:opacity-40"
            >
              {busyAction ? <Loader2 className="w-4 h-4 animate-spin" /> : <Users className="w-4 h-4" />}
              <span>دخول الغرفة الآن</span>
            </button>
          </form>
        </div>

        {/* My Recent Rooms */}
        {myRooms.length > 0 && (
          <div className="glass-panel rounded-3xl p-5 space-y-3">
            <h3 className="text-sm font-bold text-slate-100">غرفي السابقة والنشطة ({myRooms.length})</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {myRooms.map((room) => (
                <button
                  key={room.code}
                  type="button"
                  onClick={() => {
                    lastSpokenIdRef.current = room.lastAiSpeechId || 'init';
                    setActiveRoomCode(room.code);
                  }}
                  className="text-right glass-surface hover:bg-white/[0.08] rounded-2xl p-4 space-y-2 transition-colors border border-white/[0.08]"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-sm text-slate-100 truncate">{room.title}</span>
                    {room.isLocked && <Lock className="w-3.5 h-3.5 text-amber-300 shrink-0" />}
                  </div>
                  <div className="flex items-center justify-between text-[11px] text-slate-400">
                    <code dir="ltr" className="font-mono text-sky-300 font-bold">
                      {formatRoomCode(room.code)}
                    </code>
                    <span>{room.memberIds?.length || 1} أعضاء</span>
                  </div>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    );
  }

  // ---------- ACTIVE ROOM VIEW ----------
  const inviteUrl = buildRoomInviteUrl(activeRoom.code);
  const bannedCount = activeRoom.bannedUids?.length || 0;

  return (
    <div className="max-w-6xl mx-auto space-y-3 pb-16">
      {/* Live Raise-Hand Notification Toasts */}
      {handToasts.length > 0 && (
        <div className="space-y-2">
          {handToasts.map((toast) => (
            <div
              key={toast.id}
              className="rounded-2xl bg-amber-500/20 border border-amber-400/50 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 shadow-lg"
            >
              <div className="flex items-center gap-2 text-xs sm:text-sm font-bold text-amber-100">
                <Bell className="w-4 h-4 text-amber-300 animate-bounce shrink-0" />
                <span>
                  <strong className="text-amber-300">{toast.displayName}</strong> رفع يده ويطلب التحدث!
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                {isHost && (
                  <>
                    <button
                      type="button"
                      onClick={() => void handleHostAllowSpeak(toast.uid, toast.displayName)}
                      className="rounded-xl bg-emerald-400 text-slate-950 font-bold px-3 py-1 text-[11px] hover:bg-emerald-300"
                    >
                      السماح بالكلام
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleHostLowerHand(toast.uid)}
                      className="rounded-xl bg-white/10 text-amber-100 font-bold px-2.5 py-1 text-[11px] hover:bg-white/20"
                    >
                      إنزال اليد
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={() => setHandToasts((prev) => prev.filter((t) => t.id !== toast.id))}
                  className="text-amber-200/80 hover:text-white p-1"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Room Header & Host Controls */}
      <div className="glass-panel rounded-3xl p-4 space-y-3 border border-sky-400/20">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0 space-y-0.5">
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-base sm:text-lg font-extrabold text-slate-100 truncate">{activeRoom.title}</h2>
              {activeRoom.isLocked && (
                <span className="inline-flex items-center gap-1 rounded-lg bg-amber-500/20 border border-amber-400/35 px-2 py-0.5 text-[10px] font-bold text-amber-200">
                  <Lock className="w-3 h-3" /> مقفلة
                </span>
              )}
              {activeRoom.allMuted && (
                <span className="inline-flex items-center gap-1 rounded-lg bg-red-500/20 border border-red-400/35 px-2 py-0.5 text-[10px] font-bold text-red-200">
                  <MicOff className="w-3 h-3" /> كتم الجميع مفعّل
                </span>
              )}
              {!roomAiEnabled && (
                <span className="inline-flex items-center gap-1 rounded-lg bg-slate-700/60 border border-white/15 px-2 py-0.5 text-[10px] font-bold text-slate-300">
                  <Power className="w-3 h-3" /> الذكاء متوقف
                </span>
              )}
            </div>
            {activeRoom.topic && <p className="text-xs text-slate-300 truncate">{activeRoom.topic}</p>}
          </div>

          {/* 8-Digit Share Code + Actions */}
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => void copyText('code', activeRoom.code)}
              title="نسخ الكود المكون من 8 أرقام"
              className="rounded-xl bg-sky-500/20 border border-sky-400/40 px-3 py-1.5 text-xs font-extrabold text-sky-200 hover:bg-sky-500/30 flex items-center gap-1.5"
            >
              <code dir="ltr" className="font-mono tracking-wider">
                {formatRoomCode(activeRoom.code)}
              </code>
              {copiedKey === 'code' ? <Check className="w-3.5 h-3.5 text-emerald-300" /> : <Copy className="w-3.5 h-3.5" />}
            </button>
            <button
              type="button"
              onClick={() => void copyText('link', inviteUrl)}
              className="glass-button rounded-xl px-2.5 py-1.5 text-[11px] font-bold text-slate-200 hover:text-white flex items-center gap-1"
            >
              {copiedKey === 'link' ? <Check className="w-3.5 h-3.5 text-emerald-300" /> : <Link2 className="w-3.5 h-3.5" />}
              <span>{copiedKey === 'link' ? 'تم النسخ' : 'رابط الدعوة'}</span>
            </button>
            <button
              type="button"
              onClick={() => setShowNotePanel((v) => !v)}
              className={`rounded-xl px-2.5 py-1.5 text-[11px] font-bold flex items-center gap-1 ${
                showNotePanel ? 'bg-amber-400 text-slate-950' : 'glass-button text-slate-200 hover:text-white'
              }`}
            >
              <StickyNote className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">السبورة</span>
            </button>
            <button
              type="button"
              onClick={() => void handleLeaveRoom()}
              title="مغادرة الغرفة"
              className="glass-button rounded-xl px-2.5 py-1.5 text-[11px] font-bold text-slate-200 hover:text-white flex items-center gap-1"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">خروج</span>
            </button>
          </div>
        </div>

        {/* Dedicated Host Moderation Bar */}
        {isHost && (
          <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-white/[0.08]">
            <span className="inline-flex items-center gap-1 text-[10px] font-extrabold text-amber-300 ml-1">
              <Crown className="w-3.5 h-3.5" />
              <span>تحكم صاحب الغرفة:</span>
            </span>
            <button
              type="button"
              onClick={() => void handleHostToggleAllMuted()}
              className={`rounded-xl px-2.5 py-1.5 text-[11px] font-bold flex items-center gap-1 ${
                activeRoom.allMuted
                  ? 'bg-red-500/30 border border-red-400/50 text-red-100'
                  : 'glass-button text-slate-200 hover:text-white'
              }`}
            >
              {activeRoom.allMuted ? <Mic className="w-3.5 h-3.5" /> : <MicOff className="w-3.5 h-3.5" />}
              <span>{activeRoom.allMuted ? 'إلغاء كتم الجميع' : 'كتم الجميع'}</span>
            </button>
            <button
              type="button"
              onClick={() => void handleHostStopCallForEveryone()}
              className="rounded-xl bg-red-500/15 border border-red-400/35 px-2.5 py-1.5 text-[11px] font-bold text-red-200 hover:bg-red-500/30 flex items-center gap-1"
            >
              <PhoneOff className="w-3.5 h-3.5" />
              <span>إنهاء المكالمة للكل</span>
            </button>
            <button
              type="button"
              onClick={() => void handleToggleAutoAi()}
              className={`rounded-xl px-2.5 py-1.5 text-[11px] font-bold flex items-center gap-1 ${
                activeRoom.autoAi
                  ? 'bg-emerald-500/25 border border-emerald-400/40 text-emerald-200'
                  : 'glass-button text-slate-300'
              }`}
            >
              <Bot className="w-3.5 h-3.5" />
              <span>رد AI تلقائي</span>
            </button>
            <button
              type="button"
              onClick={() => void handleToggleLock()}
              className={`rounded-xl px-2.5 py-1.5 text-[11px] font-bold flex items-center gap-1 ${
                activeRoom.isLocked
                  ? 'bg-amber-500/25 border border-amber-400/40 text-amber-200'
                  : 'glass-button text-slate-300'
              }`}
            >
              {activeRoom.isLocked ? <Lock className="w-3.5 h-3.5" /> : <Unlock className="w-3.5 h-3.5" />}
              <span>{activeRoom.isLocked ? 'فتح الغرفة' : 'قفل الغرفة'}</span>
            </button>
            <button
              type="button"
              onClick={() => void handleCloseAndDeleteRoom()}
              className="rounded-xl bg-red-500/20 border border-red-400/35 px-2.5 py-1.5 text-[11px] font-bold text-red-200 hover:bg-red-500/35 flex items-center gap-1 mr-auto"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>حذف الغرفة</span>
            </button>
          </div>
        )}

        {/* Synced Live <SaadounFace /> AI Hub Inside the Room */}
        <div className="rounded-2xl bg-slate-950/60 border border-sky-400/25 p-3 flex flex-col md:flex-row items-center gap-4">
          <div className="relative w-full md:w-52 h-36 sm:h-40 rounded-2xl bg-slate-950/80 border border-white/[0.08] overflow-hidden shrink-0 flex items-center justify-center">
            <SaadounFace
              robotName={activeRoom.robotName}
              mood={effectiveAiMood}
              accessory={activeRoom.aiAccessory || faceAccessory}
              accessories={activeRoom.aiAccessories || faceAccessories}
              theme={sanitizeTheme(activeRoom.aiTheme || faceTheme)}
              customColor={activeRoom.aiCustomColor || customFaceColor || null}
              audioLevelRef={aiAudioLevelRef}
              spectrumRef={aiSpectrumRef}
              faceScale={0.78}
              motionIntensity={roomAiEnabled ? 0.9 : 0.3}
            />
            {!roomAiEnabled && (
              <div className="absolute inset-0 bg-slate-950/55 flex items-center justify-center">
                <span className="rounded-xl bg-slate-900/90 border border-white/15 px-3 py-1 text-[11px] font-bold text-slate-300">
                  متوقف مؤقتاً
                </span>
              </div>
            )}
          </div>

          <div className="flex-1 w-full min-w-0 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="text-sm font-extrabold text-slate-100">{activeRoom.robotName}</span>
                  <span className="text-[10px] font-bold text-sky-300 bg-sky-500/15 border border-sky-400/30 rounded-lg px-2 py-0.5">
                    نفس الوجه والعقل للجميع
                  </span>
                </div>
                <p className="text-[11px] sm:text-xs text-slate-300 mt-0.5 flex items-center gap-1.5">
                  <Eye className={`w-3.5 h-3.5 shrink-0 ${roomAiEnabled && roomAiWatchChat ? 'text-emerald-300' : 'text-slate-500'}`} />
                  <span>
                    {roomAiEnabled
                      ? activeRoom.aiStatusText || 'يراقب المحادثة ويفهم الكل'
                      : 'الذكاء الاصطناعي متوقف — اضغط تشغيل ليعود لمراقبة المحادثة'}
                  </span>
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {isHost && (
                  <>
                    <button
                      type="button"
                      onClick={() => void handleToggleAiPower()}
                      className={`rounded-xl px-3 py-1.5 text-[11px] font-extrabold flex items-center gap-1.5 transition-colors ${
                        roomAiEnabled
                          ? 'bg-emerald-400 text-slate-950 hover:bg-emerald-300'
                          : 'bg-slate-700 text-slate-100 hover:bg-slate-600'
                      }`}
                    >
                      <Power className="w-3.5 h-3.5" />
                      <span>{roomAiEnabled ? 'شغّال (إيقاف)' : 'تشغيل الذكاء'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleToggleWatchChat()}
                      title="مراقبة المحادثة وفهمها باستمرار"
                      className={`rounded-xl px-2.5 py-1.5 text-[11px] font-bold flex items-center gap-1 ${
                        roomAiWatchChat
                          ? 'bg-sky-500/20 border border-sky-400/35 text-sky-200'
                          : 'glass-button text-slate-400'
                      }`}
                    >
                      <Eye className="w-3.5 h-3.5" />
                      <span className="hidden sm:inline">مراقبة الشات</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleSyncHostFaceToRoom()}
                      title="مزامنة مظهر وجهك الحالي وإكسسواراتك مع الجميع في الغرفة"
                      className="glass-button rounded-xl px-2.5 py-1.5 text-[11px] font-bold text-slate-200 flex items-center gap-1"
                    >
                      {copiedKey === 'face_synced' ? (
                        <Check className="w-3.5 h-3.5 text-emerald-300" />
                      ) : (
                        <RefreshCw className="w-3.5 h-3.5" />
                      )}
                      <span className="hidden sm:inline">
                        {copiedKey === 'face_synced' ? 'تتم المزامنة!' : 'تحديث الشكل للكل'}
                      </span>
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={() => setShowBrainEditor((v) => !v)}
                  className={`rounded-xl px-2.5 py-1.5 text-[11px] font-bold flex items-center gap-1 ${
                    showBrainEditor
                      ? 'bg-purple-500/30 border border-purple-400/50 text-purple-100'
                      : 'glass-button text-slate-200'
                  }`}
                >
                  <Brain className="w-3.5 h-3.5" />
                  <span>العقل المشترك</span>
                </button>
              </div>
            </div>

            {showBrainEditor ? (
              <div className="space-y-1.5">
                <textarea
                  data-room-brain="true"
                  value={brainDraft}
                  onChange={(e) => setBrainDraft(e.target.value)}
                  maxLength={2000}
                  rows={2}
                  placeholder="اكتب تعليمات أو معلومات يتذكرها عقل الروبوت المشترك عند كل أعضاء الغرفة..."
                  className="w-full rounded-xl bg-slate-900/80 border border-purple-400/30 px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-purple-400 resize-none"
                />
                <div className="flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => void handleSaveAiBrain()}
                    className="rounded-lg bg-purple-400 text-slate-950 font-bold px-3 py-1 text-[11px] hover:bg-purple-300"
                  >
                    {copiedKey === 'brain_saved' ? 'تم التحديث للجميع!' : 'حفظ في عقل الغرفة'}
                  </button>
                </div>
              </div>
            ) : (
              activeRoom.aiBrainNote && (
                <p className="text-[11px] text-purple-200/90 bg-purple-500/10 border border-purple-400/20 rounded-xl px-3 py-1.5 line-clamp-2">
                  <strong className="text-purple-300">ذاكرة مشتركة:</strong> {activeRoom.aiBrainNote}
                </p>
              )
            )}
          </div>
        </div>

        {/* Live Participants Bar with Full Host Per-Member Actions */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-[11px] text-slate-400">
            <span className="font-bold tabular-nums">
              الأعضاء ({participants.length}/{activeRoom.memberIds?.length || 1})
              {raisedHandsCount > 0 && (
                <span className="mr-2 text-amber-300 font-extrabold">
                  · ✋ {raisedHandsCount} رافع يده
                </span>
              )}
            </span>
            {isHost && bannedCount > 0 && (
              <span className="text-red-300 font-bold">المحظورين: {bannedCount}</span>
            )}
          </div>

          <div className="flex items-center gap-2 overflow-x-auto pb-1">
            {participants.map((p) => {
              const pIsHost = p.uid === activeRoom.hostUid;
              return (
                <div
                  key={p.uid}
                  className={`shrink-0 flex items-center gap-1.5 rounded-2xl px-2.5 py-1.5 border text-[11px] ${
                    p.isSpeaking
                      ? 'bg-emerald-500/20 border-emerald-400/60 ring-1 ring-emerald-400/50'
                      : p.handRaised
                        ? 'bg-amber-500/15 border-amber-400/50'
                        : p.hostMuted
                          ? 'bg-red-500/15 border-red-400/35'
                          : p.inCall
                            ? 'bg-sky-500/15 border-sky-400/35'
                            : 'bg-white/[0.04] border-white/[0.08]'
                  }`}
                >
                  {p.photoURL ? (
                    <img src={p.photoURL} alt={p.displayName} className="w-6 h-6 rounded-full object-cover" />
                  ) : (
                    <div className="w-6 h-6 rounded-full bg-slate-700 text-slate-200 flex items-center justify-center font-bold text-[10px]">
                      {(p.displayName || 'م').slice(0, 1)}
                    </div>
                  )}
                  <span className="font-semibold text-slate-100 max-w-[96px] truncate">{p.displayName}</span>
                  {pIsHost && <Crown className="w-3 h-3 text-amber-300 shrink-0" />}
                  {p.handRaised && <Hand className="w-3 h-3 text-amber-300 animate-bounce shrink-0" />}
                  {(p.inCall || p.hostMuted) &&
                    (p.isMuted || p.hostMuted ? (
                      <MicOff className="w-3 h-3 text-red-300 shrink-0" />
                    ) : (
                      <Mic className="w-3 h-3 text-emerald-300 shrink-0" />
                    ))}

                  {isHost && !pIsHost && (
                    <div className="flex items-center gap-0.5 border-r border-white/15 pr-1.5 mr-0.5">
                      {p.handRaised && (
                        <button
                          type="button"
                          onClick={() => void handleHostAllowSpeak(p.uid, p.displayName)}
                          title={`السماح لـ ${p.displayName} بالكلام وإنزال اليد`}
                          className="p-0.5 text-amber-300 hover:text-emerald-300"
                        >
                          <Check className="w-3.5 h-3.5" />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => void handleHostToggleMuteMember(p)}
                        title={p.hostMuted ? `فك كتم ${p.displayName}` : `كتم ${p.displayName}`}
                        className={`p-0.5 ${p.hostMuted ? 'text-emerald-300 hover:text-emerald-200' : 'text-slate-300 hover:text-amber-300'}`}
                      >
                        {p.hostMuted ? <Mic className="w-3 h-3" /> : <MicOff className="w-3 h-3" />}
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleKickMember(p.uid, p.displayName, false)}
                        title={`إخراج ${p.displayName}`}
                        className="p-0.5 text-slate-300 hover:text-red-300"
                      >
                        <UserMinus className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleKickMember(p.uid, p.displayName, true)}
                        title={`طرد وحظر ${p.displayName} من العودة`}
                        className="p-0.5 text-red-300/80 hover:text-red-200"
                      >
                        <Ban className="w-3 h-3" />
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {isHost && bannedCount > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
              <span className="text-slate-400">فك حظر:</span>
              {(activeRoom.bannedUids || []).map((bUid) => (
                <button
                  key={bUid}
                  type="button"
                  onClick={() => void handleUnbanUid(bUid)}
                  className="rounded-lg bg-red-500/15 border border-red-400/30 px-2 py-0.5 text-red-200 hover:bg-red-500/25 flex items-center gap-1"
                >
                  <span className="font-mono">{bUid.slice(0, 6)}…</span>
                  <X className="w-3 h-3" />
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {roomBannerNotice && (
        <div className="rounded-2xl bg-amber-500/15 border border-amber-400/35 px-4 py-2 text-xs text-amber-200 font-bold flex items-center justify-between">
          <span>{roomBannerNotice}</span>
          <button type="button" onClick={() => setRoomBannerNotice(null)}>
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {(errorMsg || voiceCall.callError) && (
        <div className="flex items-center justify-between gap-2 rounded-2xl bg-red-500/15 border border-red-400/30 px-4 py-2.5 text-xs text-red-200">
          <span>{errorMsg || voiceCall.callError}</span>
          <button
            type="button"
            onClick={() => {
              setErrorMsg(null);
              voiceCall.setCallError(null);
            }}
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Main Split: Chat + Optional Shared Whiteboard */}
      <div className={`grid gap-3 ${showNotePanel ? 'grid-cols-1 lg:grid-cols-[1.4fr_0.7fr]' : 'grid-cols-1'}`}>
        {/* Live Chat Panel */}
        <div className="glass-panel rounded-3xl flex flex-col h-[56vh] min-h-[430px] max-h-[700px] overflow-hidden">
          <div className="flex-1 overflow-y-auto p-4 space-y-3">
            {messages.map((m) => {
              if (m.role === 'system') {
                return (
                  <div key={m.id} className="text-center">
                    <span className="inline-block rounded-full bg-white/[0.05] px-3 py-1 text-[11px] text-slate-400">
                      {m.text}
                    </span>
                  </div>
                );
              }
              const isMine = m.role === 'user' && m.senderUid === user.uid;
              const isAi = m.role === 'assistant';
              const hasSafeImage =
                m.attachmentKind === 'image' && isSafeAttachmentDataUrl(m.attachmentDataUrl, 'image');
              const hasSafeFile =
                m.attachmentKind === 'file' && isSafeAttachmentDataUrl(m.attachmentDataUrl, 'file');
              const isExpanded = Boolean(expandedFileIds[m.id]);

              return (
                <div key={m.id} className={`flex ${isMine ? 'justify-start' : 'justify-end'}`}>
                  <div
                    className={`max-w-[88%] rounded-2xl px-3.5 py-2.5 space-y-2 text-xs sm:text-sm ${
                      isAi
                        ? 'bg-emerald-500/15 border border-emerald-400/30 text-slate-100'
                        : isMine
                          ? 'bg-sky-500/20 border border-sky-400/30 text-slate-100'
                          : 'glass-surface text-slate-100'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-3 text-[10px]">
                      <span className={`font-bold flex items-center gap-1 ${isAi ? 'text-emerald-300' : 'text-sky-300'}`}>
                        {isAi && <Bot className="w-3 h-3" />}
                        {m.senderName}
                      </span>
                      {!isAi && (
                        <button
                          type="button"
                          onClick={() =>
                            void askRoomAi(
                              m.text,
                              m.senderName,
                              true,
                              hasSafeImage
                                ? {
                                    kind: 'image',
                                    name: m.attachmentName,
                                    dataUrl: m.attachmentDataUrl,
                                  }
                                : hasSafeFile
                                  ? {
                                      kind: 'file',
                                      name: m.attachmentName,
                                      text: m.attachmentText,
                                    }
                                  : undefined
                            )
                          }
                          className="text-emerald-300/90 hover:text-emerald-200 font-bold"
                        >
                          {hasSafeImage
                            ? `اسأل ${activeRoom.robotName} عنها`
                            : hasSafeFile
                              ? `اسأل ${activeRoom.robotName} عنه`
                              : `اسأل ${activeRoom.robotName}`}
                        </button>
                      )}
                    </div>

                    {hasSafeImage && m.attachmentDataUrl && (
                      <div className="space-y-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            setLightboxImage({
                              url: m.attachmentDataUrl!,
                              name: m.attachmentName || 'image.jpg',
                            })
                          }
                          className="block rounded-xl overflow-hidden border border-white/10 hover:border-sky-400/50 transition-colors"
                        >
                          <img
                            src={m.attachmentDataUrl}
                            alt={m.attachmentName || 'صورة مشاركة'}
                            className="max-h-64 w-auto object-contain bg-slate-950/50"
                          />
                        </button>
                        <div className="flex items-center justify-between text-[10px] text-slate-300">
                          <span className="truncate max-w-[180px]">{m.attachmentName}</span>
                          <a
                            href={m.attachmentDataUrl}
                            download={m.attachmentName || 'image.jpg'}
                            className="inline-flex items-center gap-1 text-sky-300 hover:text-sky-200 font-bold"
                          >
                            <Download className="w-3 h-3" />
                            <span>تحميل</span>
                          </a>
                        </div>
                      </div>
                    )}

                    {hasSafeFile && m.attachmentDataUrl && (
                      <div className="rounded-xl bg-slate-950/55 border border-white/10 p-2.5 space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0">
                            <FileText className="w-4 h-4 text-sky-300 shrink-0" />
                            <div className="min-w-0">
                              <p className="text-xs font-bold text-slate-100 truncate">{m.attachmentName || 'ملف'}</p>
                              {m.attachmentSize ? (
                                <p className="text-[10px] text-slate-400">{formatAttachmentSize(m.attachmentSize)}</p>
                              ) : null}
                            </div>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            {m.attachmentText && (
                              <button
                                type="button"
                                onClick={() =>
                                  setExpandedFileIds((prev) => ({ ...prev, [m.id]: !prev[m.id] }))
                                }
                                className="rounded-lg bg-white/10 px-2 py-1 text-[10px] font-bold text-slate-200 hover:bg-white/20"
                              >
                                {isExpanded ? 'إخفاء' : 'معاينة'}
                              </button>
                            )}
                            <a
                              href={m.attachmentDataUrl}
                              download={m.attachmentName || 'file.txt'}
                              className="rounded-lg bg-sky-500/20 border border-sky-400/35 px-2 py-1 text-[10px] font-bold text-sky-200 hover:bg-sky-500/30 inline-flex items-center gap-1"
                            >
                              <Download className="w-3 h-3" />
                              <span>تحميل</span>
                            </a>
                          </div>
                        </div>
                        {isExpanded && m.attachmentText && (
                          <pre
                            dir="auto"
                            className="max-h-44 overflow-auto rounded-lg bg-slate-950/80 p-2 text-[11px] text-slate-200 whitespace-pre-wrap font-mono border border-white/[0.06]"
                          >
                            {m.attachmentText}
                          </pre>
                        )}
                      </div>
                    )}

                    <p className="whitespace-pre-wrap leading-relaxed">{m.text}</p>
                  </div>
                </div>
              );
            })}
            {aiThinking && (
              <div className="flex justify-end">
                <div className="glass-surface rounded-2xl px-4 py-2 text-xs text-emerald-300 flex items-center gap-2">
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>{activeRoom.robotName} يقرأ المحادثة ويفكر ويرد على المجموعة...</span>
                </div>
              </div>
            )}
            <div ref={messagesEndRef} />
          </div>

          {/* Voice Call & Shared AI Control Bar */}
          <div className="px-3 py-2 border-t border-white/[0.08] bg-slate-950/40 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              {voiceCall.inCall ? (
                <>
                  <button
                    type="button"
                    onClick={voiceCall.leaveCall}
                    className="rounded-xl bg-red-500 text-white px-3 py-1.5 text-[11px] font-bold flex items-center gap-1.5"
                  >
                    <PhoneOff className="w-3.5 h-3.5" />
                    <span>مغادرة المكالمة</span>
                  </button>
                  <button
                    type="button"
                    onClick={voiceCall.toggleMute}
                    className={`rounded-xl px-2.5 py-1.5 text-[11px] font-bold flex items-center gap-1 ${
                      isHostMutedMe
                        ? 'bg-red-500/35 border border-red-400/50 text-red-100'
                        : voiceCall.isMuted
                          ? 'bg-red-500/25 border border-red-400/40 text-red-200'
                          : 'bg-emerald-500/25 border border-emerald-400/40 text-emerald-200'
                    }`}
                  >
                    {voiceCall.isMuted || isHostMutedMe ? <MicOff className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
                    <span>
                      {isHostMutedMe ? 'مكتوم من المضيف' : voiceCall.isMuted ? 'مكتوم' : 'الميك شغال'}
                    </span>
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={() => void voiceCall.joinCall()}
                  className="rounded-xl bg-emerald-400 text-slate-950 px-3 py-1.5 text-[11px] font-extrabold hover:bg-emerald-300 flex items-center gap-1.5"
                >
                  <PhoneCall className="w-3.5 h-3.5" />
                  <span>دخول المكالمة الصوتية</span>
                </button>
              )}

              <button
                type="button"
                onClick={voiceCall.toggleSpeakerMute}
                title={voiceCall.speakerMuted ? 'تشغيل السماعة' : 'كتم السماعة'}
                className="glass-button rounded-xl p-1.5 text-slate-200 hover:text-white"
              >
                {voiceCall.speakerMuted ? (
                  <VolumeX className="w-3.5 h-3.5 text-red-300" />
                ) : (
                  <Volume2 className="w-3.5 h-3.5 text-sky-300" />
                )}
              </button>
              <button
                type="button"
                onClick={handleToggleHand}
                title={handRaised ? 'إنزال اليد' : 'رفع اليد لطلب الكلام'}
                className={`rounded-xl px-2.5 py-1.5 text-[11px] font-bold flex items-center gap-1 ${
                  handRaised ? 'bg-amber-400 text-slate-950' : 'glass-button text-slate-300 hover:text-white'
                }`}
              >
                <Hand className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">{handRaised ? 'يدك مرفوعة' : 'ارفع يدك'}</span>
              </button>
              {voiceCall.inCall && (
                <span className="text-[10px] text-emerald-300 font-bold tabular-nums">
                  متصلين: {voiceCall.connectedPeers.length + 1}
                </span>
              )}
            </div>

            <button
              type="button"
              onClick={handleToggleVoiceAskAi}
              disabled={aiThinking || !roomAiEnabled}
              className={`rounded-xl px-3 py-1.5 text-[11px] font-bold flex items-center gap-1.5 disabled:opacity-45 ${
                isVoiceAskingAi
                  ? 'bg-red-500 text-white animate-pulse'
                  : 'bg-sky-500/20 border border-sky-400/35 text-sky-200 hover:bg-sky-500/30'
              }`}
            >
              <Bot className="w-3.5 h-3.5" />
              <span>{isVoiceAskingAi ? voiceAiTranscript || 'اتكلم الآن...' : `كلّم ${activeRoom.robotName} بصوتك`}</span>
            </button>
          </div>

          {/* Pending Attachment Preview */}
          {pendingAttachment && (
            <div className="px-3 pt-2 bg-slate-950/35 border-t border-white/[0.06] flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                {pendingAttachment.kind === 'image' ? (
                  <img
                    src={pendingAttachment.dataUrl}
                    alt={pendingAttachment.name}
                    className="w-10 h-10 rounded-lg object-cover border border-white/15"
                  />
                ) : (
                  <div className="w-10 h-10 rounded-lg bg-sky-500/20 border border-sky-400/30 flex items-center justify-center text-sky-300">
                    <FileText className="w-5 h-5" />
                  </div>
                )}
                <div className="min-w-0 text-[11px]">
                  <p className="font-bold text-slate-100 truncate">{pendingAttachment.name}</p>
                  <p className="text-slate-400">{formatAttachmentSize(pendingAttachment.size)}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setPendingAttachment(null)}
                className="text-slate-400 hover:text-red-300 p-1"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          {/* Chat Composer with Image & File Upload */}
          <form
            onSubmit={handleSendChat}
            className="p-3 border-t border-white/[0.08] flex items-center gap-2 bg-slate-950/30"
          >
            <input
              ref={imageInputRef}
              type="file"
              accept="image/*"
              onChange={(e) => void handlePickImage(e)}
              className="hidden"
            />
            <input
              ref={fileInputRef}
              type="file"
              accept=".txt,.md,.json,.csv,.js,.jsx,.ts,.tsx,.py,.cpp,.c,.h,.ino,.css,.html,.xml,.sql,.log,.pdf"
              onChange={(e) => void handlePickFile(e)}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => imageInputRef.current?.click()}
              title="إرفاق صورة"
              className="glass-button rounded-xl p-2.5 text-slate-200 hover:text-sky-300 shrink-0"
            >
              <ImageIcon className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              title="إرفاق ملف"
              className="glass-button rounded-xl p-2.5 text-slate-200 hover:text-emerald-300 shrink-0"
            >
              <Paperclip className="w-4 h-4" />
            </button>
            <input
              type="text"
              value={chatInput}
              onChange={(e) => setChatInput(e.target.value)}
              placeholder={`اكتب لأصحابك أو @${activeRoom.robotName} ليشارككم...`}
              className="flex-1 min-w-0 rounded-2xl bg-white/[0.06] border border-white/[0.12] px-4 py-2.5 text-xs sm:text-sm text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-sky-400/60"
            />
            <button
              type="submit"
              disabled={!chatInput.trim() && !pendingAttachment}
              className="rounded-2xl bg-sky-400 text-slate-950 font-bold px-4 py-2.5 text-xs hover:bg-sky-300 flex items-center gap-1.5 disabled:opacity-40 shrink-0"
            >
              <Send className="w-4 h-4" />
            </button>
          </form>
        </div>

        {/* Shared Pinned Note / Whiteboard */}
        {showNotePanel && (
          <div className="glass-panel rounded-3xl p-4 flex flex-col gap-3 h-[56vh] min-h-[320px] max-h-[700px]">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-bold text-amber-300">
                <StickyNote className="w-4 h-4" />
                <span>السبورة / الملاحظات المشتركة</span>
              </div>
              <button
                type="button"
                onClick={() => void handleSavePinnedNote()}
                className="rounded-lg bg-amber-400 text-slate-950 px-2.5 py-1 text-[10px] font-bold hover:bg-amber-300"
              >
                {copiedKey === 'note_saved' ? 'تم الحفظ!' : 'حفظ للجميع'}
              </button>
            </div>
            <textarea
              data-room-note="true"
              value={noteDraft}
              onChange={(e) => setNoteDraft(e.target.value)}
              maxLength={4000}
              placeholder="اكتبوا أفكاركم، الروابط، خطوات المشروع، أو المهام هنا لتتزامن لحظياً مع كل أعضاء الغرفة..."
              className="flex-1 w-full rounded-2xl bg-slate-950/55 border border-white/[0.1] p-3 text-xs sm:text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-amber-400/50 resize-none leading-relaxed"
            />
          </div>
        )}
      </div>

      {/* Image Lightbox Modal */}
      {lightboxImage && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/90 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setLightboxImage(null)}
        >
          <div
            className="max-w-4xl w-full space-y-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between text-slate-100">
              <span className="text-sm font-bold truncate">{lightboxImage.name}</span>
              <div className="flex items-center gap-2">
                <a
                  href={lightboxImage.url}
                  download={lightboxImage.name}
                  className="rounded-xl bg-sky-400 text-slate-950 font-bold px-3 py-1.5 text-xs inline-flex items-center gap-1"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>تحميل</span>
                </a>
                <button
                  type="button"
                  onClick={() => setLightboxImage(null)}
                  className="rounded-xl bg-white/10 p-1.5 text-white hover:bg-white/20"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            <img
              src={lightboxImage.url}
              alt={lightboxImage.name}
              className="w-full max-h-[80vh] object-contain rounded-2xl border border-white/15 bg-slate-950"
            />
          </div>
        </div>
      )}
    </div>
  );
};
