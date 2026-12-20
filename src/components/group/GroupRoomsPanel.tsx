import React, { useCallback, useEffect, useRef, useState } from 'react';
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
  Bot,
  Check,
  Copy,
  Crown,
  Hand,
  Link2,
  Loader2,
  Lock,
  LogIn,
  LogOut,
  Mic,
  MicOff,
  PhoneCall,
  PhoneOff,
  Plus,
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
  AlertCircle,
} from 'lucide-react';
import type { User as FirebaseUser } from 'firebase/auth';
import { db } from '../../lib/firebase';
import {
  buildGroupConversationContext,
  buildRoomInviteUrl,
  formatRoomCode,
  generateRoomCode8,
  normalizeRoomCodeInput,
  shouldTriggerGroupAi,
} from '../../lib/groupRooms';
import { isClientGeminiConfigured, runGroupChatReplyClient } from '../../lib/geminiClient';
import type {
  GlobalRobotSettings,
  GroupRoomMessage,
  GroupRoomParticipant,
  GroupRoomRecord,
} from '../../types';
import { useGroupVoiceCall } from './useGroupVoiceCall';

interface GroupRoomsPanelProps {
  user: FirebaseUser | null;
  effectiveDisplayName: string;
  effectiveUserAvatar: string;
  effectiveRobotName: string;
  isAdmin: boolean;
  isBanned: boolean;
  globalSettings: GlobalRobotSettings;
  consumeCredit: () => Promise<boolean>;
  onOpenAuth: () => void;
  initialRoomCode?: string | null;
  onClearInitialRoomCode?: () => void;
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

export const GroupRoomsPanel: React.FC<GroupRoomsPanelProps> = ({
  user,
  effectiveDisplayName,
  effectiveUserAvatar,
  effectiveRobotName,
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
  const [noteDraft, setNoteDraft] = useState('');
  const [handRaised, setHandRaised] = useState(false);
  const [isVoiceAskingAi, setIsVoiceAskingAi] = useState(false);
  const [voiceAiTranscript, setVoiceAiTranscript] = useState('');

  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const lastSpokenIdRef = useRef<string>('');
  const autoJoinedRef = useRef<string | null>(null);
  const recognitionRef = useRef<{ stop?: () => void } | null>(null);

  useEffect(() => {
    setNewRobotName(effectiveRobotName || 'سعدون');
  }, [effectiveRobotName]);

  const copyText = async (key: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  // Update current user's participant doc inside the active room
  const updateMyParticipant = useCallback(
    async (patch: Partial<Pick<GroupRoomParticipant, 'inCall' | 'isMuted' | 'handRaised' | 'isSpeaking'>>) => {
      if (!user || !activeRoomCode) return;
      try {
        await setDoc(
          doc(db, 'groupRooms', activeRoomCode, 'participants', user.uid),
          {
            uid: user.uid,
            displayName: (effectiveDisplayName || 'مستخدم').slice(0, 80),
            photoURL: (effectiveUserAvatar || '').slice(0, 200_000),
            inCall: patch.inCall ?? false,
            isMuted: patch.isMuted ?? false,
            handRaised: patch.handRaised ?? handRaised,
            isSpeaking: patch.isSpeaking ?? false,
            updatedAt: serverTimestamp(),
          },
          { merge: true }
        );
      } catch {
        // ignore transient errors
      }
    },
    [activeRoomCode, effectiveDisplayName, effectiveUserAvatar, handRaised, user]
  );

  const voiceCall = useGroupVoiceCall({
    roomCode: activeRoomCode,
    currentUid: user?.uid || null,
    participants,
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
        if (!isAdmin && Array.isArray(data.memberIds) && !data.memberIds.includes(user.uid)) {
          setErrorMsg('تم إخراجك من الغرفة أو غادرتها.');
          setActiveRoomCode(null);
          return;
        }
        setActiveRoom(data);
        setNoteDraft((prev) => (document.activeElement?.getAttribute('data-room-note') === 'true' ? prev : data.pinnedNote || ''));

        // Speak shared AI reply aloud for every member who hasn't muted the speaker
        if (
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
        setParticipants(snap.docs.map((d) => d.data() as GroupRoomParticipant));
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

    // Ensure my participant record is present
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
      }
    ) => {
      if (!user) return;
      const msgId = `msg_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
      const cleanText = payload.text.trim().slice(0, 8000);
      if (!cleanText) return;
      await setDoc(doc(db, 'groupRooms', roomCode, 'messages', msgId), {
        id: msgId,
        senderUid: user.uid,
        senderName: (payload.senderName || effectiveDisplayName || 'مستخدم').slice(0, 80),
        senderPhoto: payload.role === 'assistant' ? '' : (payload.senderPhoto ?? effectiveUserAvatar ?? '').slice(0, 200_000),
        role: payload.role,
        text: cleanText,
        ...(payload.triggeredBy ? { triggeredBy: payload.triggeredBy.slice(0, 80) } : {}),
        createdAt: serverTimestamp(),
      });
    },
    [effectiveDisplayName, effectiveUserAvatar, user]
  );

  const askRoomAi = useCallback(
    async (promptText: string, speakerName: string, speakForAll: boolean) => {
      if (!user || !activeRoom || !activeRoomCode) return;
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
      try {
        const ctx = buildGroupConversationContext(messages, activeRoom.robotName);
        const reply = await runGroupChatReplyClient({
          robotName: activeRoom.robotName,
          roomTitle: activeRoom.title,
          roomTopic: activeRoom.topic,
          conversationContext: ctx,
          latestSpeaker: speakerName,
          latestText: promptText,
          globalSystemPrompt: globalSettings.globalSystemPrompt,
        });
        await postMessage(activeRoomCode, {
          role: 'assistant',
          senderName: activeRoom.robotName,
          text: reply,
          triggeredBy: speakerName,
        });

        if (speakForAll) {
          const speechId = `sp_${Date.now().toString(36)}`;
          await updateDoc(doc(db, 'groupRooms', activeRoomCode), {
            lastAiSpeechId: speechId,
            lastAiSpeechText: reply.slice(0, 1900),
            updatedAt: serverTimestamp(),
          });
          if (!voiceCall.speakerMuted) {
            speakGroupAiReply(reply);
          }
          lastSpokenIdRef.current = speechId;
        }
      } catch (err) {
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
      // Pick a guaranteed unused 8-digit code
      let code = generateRoomCode8();
      for (let attempt = 0; attempt < 5; attempt++) {
        const exists = (await getDoc(doc(db, 'groupRooms', code))).exists();
        if (!exists) break;
        code = generateRoomCode8();
      }
      const roomDoc: GroupRoomRecord = {
        code,
        title: title.slice(0, 80),
        topic: newTopic.trim().slice(0, 300),
        robotName: (newRobotName.trim() || effectiveRobotName || 'سعدون').slice(0, 40),
        hostUid: user.uid,
        hostName: (effectiveDisplayName || 'المضيف').slice(0, 80),
        memberIds: [user.uid],
        autoAi: false,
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
        handRaised: false,
        isSpeaking: false,
        updatedAt: serverTimestamp(),
      });
      await postMessage(code, {
        role: 'system',
        senderName: 'النظام',
        text: `أنشأ ${effectiveDisplayName || 'المضيف'} الغرفة بكود ${formatRoomCode(code)}. شارك الكود أو الرابط مع أصحابك!`,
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

  const handleSendChat = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const text = chatInput.trim();
    if (!text || !activeRoom || !activeRoomCode || !user) return;
    setChatInput('');
    try {
      await postMessage(activeRoomCode, { role: 'user', text });
      if (shouldTriggerGroupAi(text, activeRoom.robotName, activeRoom.autoAi)) {
        await askRoomAi(text, effectiveDisplayName || 'عضو', true);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'تعذر إرسال الرسالة.');
    }
  };

  const handleToggleVoiceAskAi = () => {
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
      setErrorMsg('المتصفح الحالي لا يدعم تحويل الصوت لنص (جرّب Chrome أو اكتب رسالتك بـ @' + (activeRoom?.robotName || 'سعدون') + ').');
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
    void updateMyParticipant({ handRaised: next, inCall: voiceCall.inCall, isMuted: voiceCall.isMuted });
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
    }
  };

  const handleCloseAndDeleteRoom = async () => {
    if (!activeRoomCode || !activeRoom || !user) return;
    if (activeRoom.hostUid !== user.uid && !isAdmin) return;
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

  const handleKickMember = async (targetUid: string, targetName: string) => {
    if (!activeRoomCode || !activeRoom || !user) return;
    if (activeRoom.hostUid !== user.uid && !isAdmin) return;
    if (targetUid === activeRoom.hostUid) return;
    try {
      await updateDoc(doc(db, 'groupRooms', activeRoomCode), {
        memberIds: arrayRemove(targetUid),
        updatedAt: serverTimestamp(),
      });
      await deleteDoc(doc(db, 'groupRooms', activeRoomCode, 'participants', targetUid)).catch(() => {});
      await postMessage(activeRoomCode, {
        role: 'system',
        senderName: 'النظام',
        text: `تم إزالة ${targetName} من الغرفة.`,
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'تعذر إخراج العضو.');
    }
  };

  const handleToggleLock = async () => {
    if (!activeRoomCode || !activeRoom) return;
    await updateDoc(doc(db, 'groupRooms', activeRoomCode), {
      isLocked: !activeRoom.isLocked,
      updatedAt: serverTimestamp(),
    });
  };

  const handleToggleAutoAi = async () => {
    if (!activeRoomCode || !activeRoom) return;
    await updateDoc(doc(db, 'groupRooms', activeRoomCode), {
      autoAi: !activeRoom.autoAi,
      updatedAt: serverTimestamp(),
    });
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

  const isHost = Boolean(user && activeRoom && (activeRoom.hostUid === user.uid || isAdmin));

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
            اعمل غرفة جديدة وخد كود من <strong className="text-sky-300">8 أرقام</strong> ابعته لأصحابك؛ يدخلوا فوراً في نفس الشات والمكالمة الصوتية وتتكلموا كلكم مع <strong className="text-emerald-300">{effectiveRobotName}</strong> في وقت واحد!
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
                أنشئ غرفة بكود فريد من 8 أرقام وشاركه مع فريقك — مكالمة صوتية جماعية + شات حي + سبورة مشتركة + {effectiveRobotName} يشارككم كلكم!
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

  return (
    <div className="max-w-6xl mx-auto space-y-3 pb-16">
      {/* Room Header */}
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
              {activeRoom.autoAi && (
                <span className="inline-flex items-center gap-1 rounded-lg bg-emerald-500/20 border border-emerald-400/35 px-2 py-0.5 text-[10px] font-bold text-emerald-200">
                  <Bot className="w-3 h-3" /> رد AI تلقائي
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
            {isHost && (
              <>
                <button
                  type="button"
                  onClick={() => void handleToggleAutoAi()}
                  title="تفعيل أو إيقاف رد الذكاء الاصطناعي على كل رسالة"
                  className={`rounded-xl px-2.5 py-1.5 text-[11px] font-bold flex items-center gap-1 ${
                    activeRoom.autoAi ? 'bg-emerald-500/25 border border-emerald-400/40 text-emerald-200' : 'glass-button text-slate-300'
                  }`}
                >
                  <Bot className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">AI تلقائي</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleToggleLock()}
                  title={activeRoom.isLocked ? 'فتح الغرفة لدخول أصدقاء جدد' : 'قفل الغرفة ومنع دخول جدد'}
                  className={`rounded-xl p-2 ${
                    activeRoom.isLocked ? 'bg-amber-500/25 border border-amber-400/40 text-amber-200' : 'glass-button text-slate-300'
                  }`}
                >
                  {activeRoom.isLocked ? <Lock className="w-3.5 h-3.5" /> : <Unlock className="w-3.5 h-3.5" />}
                </button>
                <button
                  type="button"
                  onClick={() => void handleCloseAndDeleteRoom()}
                  title="إغلاق وحذف الغرفة للجميع"
                  className="rounded-xl bg-red-500/15 border border-red-400/30 p-2 text-red-200 hover:bg-red-500/30"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </>
            )}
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

        {/* Live Participants Bar */}
        <div className="flex items-center gap-2 overflow-x-auto pb-1">
          <span className="text-[11px] font-bold text-slate-400 shrink-0 tabular-nums">
            الأعضاء ({participants.length}/{activeRoom.memberIds?.length || 1}):
          </span>
          {participants.map((p) => {
            const pIsHost = p.uid === activeRoom.hostUid;
            return (
              <div
                key={p.uid}
                className={`shrink-0 flex items-center gap-2 rounded-2xl px-2.5 py-1.5 border text-[11px] ${
                  p.isSpeaking
                    ? 'bg-emerald-500/20 border-emerald-400/60 ring-1 ring-emerald-400/50'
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
                <span className="font-semibold text-slate-100 max-w-[100px] truncate">{p.displayName}</span>
                {pIsHost && <Crown className="w-3 h-3 text-amber-300 shrink-0" />}
                {p.handRaised && <Hand className="w-3 h-3 text-amber-300 animate-bounce shrink-0" />}
                {p.inCall && (p.isMuted ? <MicOff className="w-3 h-3 text-red-300 shrink-0" /> : <Mic className="w-3 h-3 text-emerald-300 shrink-0" />)}
                {isHost && !pIsHost && (
                  <button
                    type="button"
                    onClick={() => void handleKickMember(p.uid, p.displayName)}
                    title={`إزالة ${p.displayName}`}
                    className="text-slate-400 hover:text-red-300"
                  >
                    <UserMinus className="w-3 h-3" />
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {(errorMsg || voiceCall.callError) && (
        <div className="flex items-center justify-between gap-2 rounded-2xl bg-red-500/15 border border-red-400/30 px-4 py-2.5 text-xs text-red-200">
          <span>{errorMsg || voiceCall.callError}</span>
          <button type="button" onClick={() => setErrorMsg(null)}>
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Main Split: Chat + Optional Shared Whiteboard */}
      <div className={`grid gap-3 ${showNotePanel ? 'grid-cols-1 lg:grid-cols-[1.4fr_0.7fr]' : 'grid-cols-1'}`}>
        {/* Live Chat Panel */}
        <div className="glass-panel rounded-3xl flex flex-col h-[56vh] min-h-[420px] max-h-[680px] overflow-hidden">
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
              return (
                <div key={m.id} className={`flex ${isMine ? 'justify-start' : 'justify-end'}`}>
                  <div
                    className={`max-w-[88%] rounded-2xl px-3.5 py-2.5 space-y-1 text-xs sm:text-sm ${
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
                          onClick={() => void askRoomAi(m.text, m.senderName, true)}
                          className="text-emerald-300/80 hover:text-emerald-200 font-bold"
                        >
                          اسأل {activeRoom.robotName}
                        </button>
                      )}
                    </div>
                    <p className="whitespace-pre-wrap leading-relaxed">{m.text}</p>
                  </div>
                </div>
              );
            })}
            {aiThinking && (
              <div className="flex justify-end">
                <div className="glass-surface rounded-2xl px-4 py-2 text-xs text-emerald-300 flex items-center gap-2">
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>{activeRoom.robotName} بيفكر ويرد على المجموعة...</span>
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
                    <span>إنهاء المكالمة</span>
                  </button>
                  <button
                    type="button"
                    onClick={voiceCall.toggleMute}
                    className={`rounded-xl px-2.5 py-1.5 text-[11px] font-bold flex items-center gap-1 ${
                      voiceCall.isMuted ? 'bg-red-500/25 border border-red-400/40 text-red-200' : 'bg-emerald-500/25 border border-emerald-400/40 text-emerald-200'
                    }`}
                  >
                    {voiceCall.isMuted ? <MicOff className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
                    <span>{voiceCall.isMuted ? 'مكتوم' : 'الميك شغال'}</span>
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
                {voiceCall.speakerMuted ? <VolumeX className="w-3.5 h-3.5 text-red-300" /> : <Volume2 className="w-3.5 h-3.5 text-sky-300" />}
              </button>
              <button
                type="button"
                onClick={handleToggleHand}
                className={`rounded-xl px-2 py-1.5 text-[11px] font-bold flex items-center gap-1 ${
                  handRaised ? 'bg-amber-400 text-slate-950' : 'glass-button text-slate-300'
                }`}
              >
                <Hand className="w-3.5 h-3.5" />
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
              disabled={aiThinking}
              className={`rounded-xl px-3 py-1.5 text-[11px] font-bold flex items-center gap-1.5 disabled:opacity-50 ${
                isVoiceAskingAi
                  ? 'bg-red-500 text-white animate-pulse'
                  : 'bg-sky-500/20 border border-sky-400/35 text-sky-200 hover:bg-sky-500/30'
              }`}
            >
              <Bot className="w-3.5 h-3.5" />
              <span>{isVoiceAskingAi ? voiceAiTranscript || 'اتكلم الآن...' : `كلّم ${activeRoom.robotName} بصوتك`}</span>
            </button>
          </div>

          {/* Chat Composer */}
          <form
            onSubmit={handleSendChat}
            className="p-3 border-t border-white/[0.08] flex items-center gap-2 bg-slate-950/30"
          >
            <input
              type="text"
              value={chatInput}
              onChange={(e) => setChatInput(e.target.value)}
              placeholder={`اكتب لأصحابك أو اكتب @${activeRoom.robotName} لمشاركة الذكاء الاصطناعي...`}
              className="flex-1 rounded-2xl bg-white/[0.06] border border-white/[0.12] px-4 py-2.5 text-xs sm:text-sm text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-sky-400/60"
            />
            <button
              type="submit"
              disabled={!chatInput.trim()}
              className="rounded-2xl bg-sky-400 text-slate-950 font-bold px-4 py-2.5 text-xs hover:bg-sky-300 flex items-center gap-1.5 disabled:opacity-40"
            >
              <Send className="w-4 h-4" />
            </button>
          </form>
        </div>

        {/* Shared Pinned Note / Whiteboard */}
        {showNotePanel && (
          <div className="glass-panel rounded-3xl p-4 flex flex-col gap-3 h-[56vh] min-h-[320px] max-h-[680px]">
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
    </div>
  );
};
