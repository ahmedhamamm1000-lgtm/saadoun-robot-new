import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Send,
  Plus,
  Trash2,
  Globe,
  Code2,
  Volume2,
  VolumeX,
  ExternalLink,
  Loader2,
  MessageSquare,
  Mic,
  Square,
  AlertCircle,
  Sparkles,
  ArrowLeft,
  Wallet,
  Paperclip,
  ImagePlus,
  FileText,
  X,
  Download,
  Pin,
  Pencil,
  Check,
  Search,
  Lock,
  Unlock,
  Copy,
  Eraser,
  Wand2,
  Layers,
  Video,
  LogIn,
  History,
  FileAudio,
  Film,
} from 'lucide-react';
import {
  AIActionButton,
  ChatAttachment,
  ChatMessage,
  CitationSource,
  ConversationSummary,
  FaceTheme,
  RobotAccessory,
  SttProvider,
  TtsProvider,
} from '../types';
import { ALL_FILES_ACCEPT, readAnyFileAsAttachment } from '../lib/fileReader';
import { detectImageGenerationIntent, safeReadApiJson } from '../lib/geminiHelpers';
import { isClientGeminiConfigured, transcribeAudioClient } from '../lib/geminiClient';
import { SaadounFace } from './SaadounFace';
import {
  GeneratedImageCard,
  ImageGenerationProgressCard,
  PendingImageGenState,
} from './ImageGenerationCard';
import { SearchResultsCard } from './SearchResultsCard';
import { detectWebSearchIntent } from '../lib/webSearch';

interface ChatPanelProps {
  robotName: string;
  conversations: ConversationSummary[];
  activeConversationId: string;
  messages: ChatMessage[];
  isSending: boolean;
  isGeneratingImage: boolean;
  pendingImageGen?: PendingImageGenState | null;
  enableSearch: boolean;
  sttProvider: SttProvider;
  ttsProvider: TtsProvider;
  reviewTranscriptBeforeSend: boolean;
  googleSttConsentAccepted: boolean;
  chatError: string | null;
  onDismissError?: () => void;
  creditsLabel?: string;
  userAvatarUrl: string | null;
  robotAvatarUrl: string | null;
  faceTheme?: FaceTheme;
  customFaceColor?: string | null;
  accessory?: RobotAccessory;
  accessories?: RobotAccessory[];
  autoSpeakEnabled?: boolean;
  onToggleAutoSpeak?: () => void;
  welcomeTitle?: string;
  welcomeSubtitle?: string;
  quickPrompts?: string[];
  showQuickPrompts?: boolean;
  customChatSections?: Array<{
    id: string;
    title: string;
    body: string;
    badge?: string;
    linkLabel?: string;
    linkUrl?: string;
  }>;
  customChatButtons?: Array<{
    id: string;
    label: string;
    action: 'tab' | 'url' | 'prompt';
    target: string;
    style: 'primary' | 'glass' | 'emerald' | 'amber';
  }>;
  floatingFaceOpen: boolean;
  isRecordingScreen: boolean;
  onToggleFloatingFace: () => void;
  onToggleScreenRecord: () => void;
  onToggleSearch: () => void;
  onOpenRecharge?: () => void;
  onExecuteAction: (action: AIActionButton) => void;
  onSelectConversation: (id: string) => void;
  onNewConversation: () => void;
  onRenameConversation: (id: string, title: string) => void;
  onTogglePinConversation: (id: string) => void;
  onToggleIsolateMemory: (id: string) => void;
  onDuplicateConversation: (id: string) => void;
  onClearConversation: (id: string) => void;
  onDeleteConversation: (id: string) => void;
  onSendMessage: (text: string, attachments?: ChatAttachment[]) => Promise<void>;
  onGenerateOrEditImage: (prompt: string, sourceImageDataUrl?: string, aspectRatio?: string) => Promise<void>;
  onSetRobotAvatar?: (dataUrl: string) => void;
  onSpeakText: (text: string) => Promise<void>;
  onOpenCodeInEditor: (code: string, language: string) => void;
  onReportError?: (msg: string) => void;
}

function getDefaultQuickPrompts(robotName: string): string[] {
  return [
    'ابحث عن سعر آيفون 16 في مصر مع الرابط والمعاينة',
    'ادخل على موقع wikipedia.org ولخصلي عن الذكاء الاصطناعي',
    `مين اللي طورك وصممك يا ${robotName}؟`,
    'البطارية عندي كام في المية دلوقتي؟',
  ];
}

function renderSafeMessageContent(text: string, onOpenCode: (code: string, language: string) => void) {
  const parts = text.split(/(```[a-zA-Z0-9_+-]*\n[\s\S]*?```)/g);
  return parts.map((part, idx) => {
    const match = part.match(/^```([a-zA-Z0-9_+-]*)\n([\s\S]*?)```$/);
    if (match) {
      const lang = (match[1] || 'text').toLowerCase();
      const code = match[2].trim();
      return (
        <div key={idx} className="my-3 rounded-2xl overflow-hidden bg-slate-950/85 border border-white/10" dir="ltr">
          <div className="flex items-center justify-between px-3.5 py-2 border-b border-white/10 bg-white/[0.03]">
            <span className="text-[11px] font-mono text-slate-400">{lang}</span>
            <button
              type="button"
              onClick={() => onOpenCode(code, lang)}
              className="flex items-center gap-1.5 text-[11px] font-medium text-sky-300 hover:text-sky-200 transition-colors"
            >
              <Code2 className="w-3.5 h-3.5" />
              <span>فتح في المحرر</span>
            </button>
          </div>
          <pre className="p-3.5 text-xs font-mono text-slate-200 overflow-x-auto leading-relaxed">
            <code>{code}</code>
          </pre>
        </div>
      );
    }
    return (
      <p key={idx} className="whitespace-pre-wrap leading-relaxed text-[14.5px]">
        {part}
      </p>
    );
  });
}

function isSafeHttpUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export const ChatPanel: React.FC<ChatPanelProps> = ({
  robotName,
  conversations,
  activeConversationId,
  messages,
  isSending,
  isGeneratingImage,
  pendingImageGen = null,
  enableSearch,
  sttProvider,
  ttsProvider,
  reviewTranscriptBeforeSend,
  googleSttConsentAccepted,
  chatError,
  onDismissError,
  creditsLabel,
  userAvatarUrl,
  robotAvatarUrl,
  faceTheme = 'ice',
  customFaceColor = null,
  accessory = 'none',
  accessories,
  autoSpeakEnabled = false,
  onToggleAutoSpeak,
  welcomeTitle,
  welcomeSubtitle,
  quickPrompts,
  showQuickPrompts = true,
  customChatSections = [],
  customChatButtons = [],
  floatingFaceOpen,
  isRecordingScreen,
  onToggleFloatingFace,
  onToggleScreenRecord,
  onToggleSearch,
  onOpenRecharge,
  onExecuteAction,
  onSelectConversation,
  onNewConversation,
  onRenameConversation,
  onTogglePinConversation,
  onToggleIsolateMemory,
  onDuplicateConversation,
  onClearConversation,
  onDeleteConversation,
  onSendMessage,
  onGenerateOrEditImage,
  onSetRobotAvatar,
  onSpeakText,
  onOpenCodeInEditor,
  onReportError,
}) => {
  const [input, setInput] = useState('');
  const [attachments, setAttachments] = useState<ChatAttachment[]>([]);
  const [imageGenMode, setImageGenMode] = useState(false);
  const [aspectRatio, setAspectRatio] = useState<string>('1:1');
  const [speakingId, setSpeakingId] = useState<string | null>(null);
  const [isRecording, setIsRecording] = useState(false);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [voiceNotice, setVoiceNotice] = useState<string | null>(null);
  const [activeSearchLabel, setActiveSearchLabel] = useState<string | null>(null);

  // Conversation history manager state
  const [searchQuery, setSearchQuery] = useState('');
  const [editingConvId, setEditingConvId] = useState<string | null>(null);
  const [editingTitle, setEditingTitle] = useState('');
  const [mobileHistoryOpen, setMobileHistoryOpen] = useState(false);

  const endRef = useRef<HTMLDivElement>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const recognitionRef = useRef<{ stop: () => void } | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const miniAudioLevelRef = useRef(0.1);
  const miniSpectrumRef = useRef<number[]>([0.1, 0.2, 0.15, 0.25, 0.2, 0.15, 0.2, 0.12, 0.1]);

  const activeConv = useMemo(
    () => conversations.find((c) => c.id === activeConversationId) || null,
    [activeConversationId, conversations]
  );

  // Clear pending attachments when switching conversations (strict isolation)
  useEffect(() => {
    setAttachments([]);
    setVoiceNotice(null);
  }, [activeConversationId]);

  const sortedFilteredConversations = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return [...conversations]
      .filter((c) => {
        if (!q) return true;
        return (
          (c.title || '').toLowerCase().includes(q) ||
          (c.lastMessage || '').toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        const pinDiff = Number(Boolean(b.pinned)) - Number(Boolean(a.pinned));
        if (pinDiff !== 0) return pinDiff;
        return (b.updatedAt || 0) - (a.updatedAt || 0);
      });
  }, [conversations, searchQuery]);

  const lastMsgTextLen = messages[messages.length - 1]?.text?.length || 0;
  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, lastMsgTextLen, isSending, isGeneratingImage]);

  useEffect(() => {
    return () => {
      try { recorderRef.current?.stop(); } catch { /* ignore */ }
      try { recognitionRef.current?.stop(); } catch { /* ignore */ }
    };
  }, []);

  const sttLabel =
    sttProvider === 'webspeech'
      ? 'Web Speech محلي'
      : sttProvider === 'google-stt'
        ? 'Google STT'
        : 'Gemini Live';
  const ttsLabel = ttsProvider === 'local-speech' ? 'صوت محلي' : 'Google TTS';

  const handleAttachImages = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []).slice(0, 4);
    e.target.value = '';
    if (files.length === 0) return;
    const next: ChatAttachment[] = [];
    for (const file of files) {
      try {
        const att = await readAnyFileAsAttachment(file);
        next.push(att);
      } catch (err) {
        setVoiceNotice(err instanceof Error ? err.message : `تعذر قراءة الصورة ${file.name}.`);
      }
    }
    setAttachments((prev) => [...prev, ...next].slice(0, 5));
  };

  const handleAttachFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []).slice(0, 4);
    e.target.value = '';
    if (files.length === 0) return;
    const next: ChatAttachment[] = [];
    for (const file of files) {
      try {
        const att = await readAnyFileAsAttachment(file);
        next.push(att);
      } catch (err) {
        setVoiceNotice(err instanceof Error ? err.message : `تعذر قراءة الملف ${file.name}.`);
      }
    }
    setAttachments((prev) => [...prev, ...next].slice(0, 5));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = input.trim();
    if (isSending || isGeneratingImage) return;
    if (!trimmed && attachments.length === 0) return;
    setVoiceNotice(null);

    if (imageGenMode) {
      if (!trimmed) {
        setVoiceNotice('اكتب وصف الصورة المطلوب تصميمها أو التعديل المطلوب على الصورة المرفقة.');
        return;
      }
      const firstImage = attachments.find((a) => a.kind === 'image' && a.dataUrl);
      setInput('');
      setAttachments([]);
      await onGenerateOrEditImage(trimmed, firstImage?.dataUrl, aspectRatio);
      return;
    }

    // Automatically detect image generation prompts like "ارسم..." or "اصنع صورة..."
    const hasNonImageFile = attachments.some((a) => a.kind !== 'image');
    if (trimmed && !hasNonImageFile) {
      const detected = detectImageGenerationIntent(trimmed);
      if (detected.isImageRequest) {
        const firstImage = attachments.find((a) => a.kind === 'image' && a.dataUrl);
        setInput('');
        setAttachments([]);
        await onGenerateOrEditImage(detected.prompt || trimmed, firstImage?.dataUrl, aspectRatio);
        return;
      }
    }

    const toSend = attachments;
    const intent = detectWebSearchIntent(trimmed);
    if (enableSearch || intent.shouldSearch) {
      setActiveSearchLabel(
        intent.hasUrl
          ? 'جاري دخول الموقع وقراءة المحتوى...'
          : intent.isPriceQuery
            ? 'جاري البحث عن الأسعار والروابط...'
            : 'جاري البحث في الويب وجمع المصادر...'
      );
    } else {
      setActiveSearchLabel(null);
    }
    setInput('');
    setAttachments([]);
    try {
      await onSendMessage(trimmed, toSend);
    } finally {
      setActiveSearchLabel(null);
    }
  };

  const handleUseImageForEdit = (dataUrl: string, suggestedPrompt?: string) => {
    setImageGenMode(true);
    setAttachments([
      {
        id: `att_edit_${Date.now()}`,
        kind: 'image',
        name: 'صورة للتعديل.png',
        mimeType: 'image/png',
        dataUrl,
      },
    ]);
    if (suggestedPrompt && !input.trim()) {
      setInput('');
    }
    setVoiceNotice('الصورة جاهزة للتعديل! اكتب التعديل المطلوب واضغط تنفيذ.');
  };

  const handleExportActiveConversation = () => {
    const title = activeConv?.title || 'محادثة';
    const content = [
      `# ${title}`,
      `التاريخ: ${new Date().toLocaleString('ar-EG')}`,
      `عدد الرسائل: ${messages.length}`,
      '----------------------------------------',
      ...messages.map((m) => `[${m.role === 'user' ? 'أنت' : robotName}]\n${m.text}\n`),
    ].join('\n');
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${title.replace(/[^a-zA-Z0-9\u0600-\u06FF_-]/g, '_').slice(0, 40) || 'chat'}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleSpeak = async (id: string, text: string) => {
    setSpeakingId(id);
    try {
      await onSpeakText(text);
    } finally {
      setSpeakingId(null);
    }
  };

  const stopRecording = () => {
    if (recognitionRef.current) {
      try { recognitionRef.current.stop(); } catch { /* ignore */ }
      recognitionRef.current = null;
    }
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      try { recorderRef.current.stop(); } catch { /* ignore */ }
    }
    setIsRecording(false);
  };

  const startVoiceInput = async () => {
    setVoiceNotice(null);
    if (isRecording) {
      stopRecording();
      return;
    }

    if (sttProvider === 'webspeech') {
      const w = window as unknown as {
        SpeechRecognition?: new () => {
          lang: string;
          interimResults: boolean;
          maxAlternatives: number;
          onresult: (ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
          onerror: () => void;
          onend: () => void;
          start: () => void;
          stop: () => void;
        };
        webkitSpeechRecognition?: new () => {
          lang: string;
          interimResults: boolean;
          maxAlternatives: number;
          onresult: (ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
          onerror: () => void;
          onend: () => void;
          start: () => void;
          stop: () => void;
        };
      };
      const Recognition = w.SpeechRecognition || w.webkitSpeechRecognition;
      if (!Recognition) {
        const msg = 'متصفحك لا يدعم Web Speech STT المحلي. اختر Google Cloud STT من الإعدادات أو استخدم Chrome/Edge.';
        setVoiceNotice(msg);
        onReportError?.(msg);
        return;
      }
      const rec = new Recognition();
      rec.lang = 'ar-EG';
      rec.interimResults = false;
      rec.maxAlternatives = 1;
      rec.onresult = (ev) => {
        const transcript = ev.results?.[0]?.[0]?.transcript?.trim() || '';
        if (!transcript) return;
        if (reviewTranscriptBeforeSend) setInput((prev) => (prev ? `${prev} ${transcript}` : transcript));
        else void onSendMessage(transcript);
      };
      rec.onerror = () => {
        setVoiceNotice('تعذر التقاط الصوت عبر المتصفح. تحقق من إذن الميكروفون.');
        setIsRecording(false);
      };
      rec.onend = () => setIsRecording(false);
      recognitionRef.current = rec;
      try {
        setIsRecording(true);
        rec.start();
      } catch {
        setIsRecording(false);
        recognitionRef.current = null;
        setVoiceNotice('تعذر بدء التسجيل الصوتي عبر المتصفح، حاول مرة أخرى.');
      }
      return;
    }

    if (!googleSttConsentAccepted) {
      setVoiceNotice('لتسجيل وإرسال الصوت إلى Google Cloud STT، فعّل الموافقة الصريحة أولاً من تبويب «الإعدادات».');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const chunks: BlobPart[] = [];
      const recorder = new MediaRecorder(stream);
      recorderRef.current = recorder;
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunks.push(ev.data);
      };
      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(chunks, { type: recorder.mimeType || 'audio/webm' });
        setIsTranscribing(true);
        try {
          const reader = new FileReader();
          const base64 = await new Promise<string>((resolve, reject) => {
            reader.onload = () => {
              const s = String(reader.result || '');
              resolve(s.includes(',') ? s.split(',')[1] : s);
            };
            reader.onerror = reject;
            reader.readAsDataURL(blob);
          });
          let transcript = '';
          if (isClientGeminiConfigured()) {
            transcript = await transcribeAudioClient({
              audioBase64: base64,
              mimeType: blob.type || 'audio/webm',
            });
          } else {
            const res = await fetch('/api/stt', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ audioBase64: base64, mimeType: blob.type || 'audio/webm', consentAccepted: true }),
            });
            const data = await safeReadApiJson<{ transcript?: string; error?: string }>(
              res,
              'تعذر تفريغ الصوت عبر Google STT.'
            );
            transcript = String(data.transcript || '').trim();
          }
          if (!transcript) setVoiceNotice('لم يُلتقط كلام واضح.');
          else if (reviewTranscriptBeforeSend) setInput((prev) => (prev ? `${prev} ${transcript}` : transcript));
          else void onSendMessage(transcript);
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'فشل التفريغ السحابي.';
          setVoiceNotice(msg);
          onReportError?.(msg);
        } finally {
          setIsTranscribing(false);
        }
      };
      recorder.start();
      setIsRecording(true);
    } catch {
      const msg = 'تعذر الوصول للميكروفون. اسمح بالوصول من إعدادات المتصفح.';
      setVoiceNotice(msg);
      onReportError?.(msg);
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-[288px_1fr] xl:grid-cols-[310px_1fr] gap-3 sm:gap-4 h-[calc(100dvh-146px)] sm:h-[calc(100dvh-154px)] lg:h-[calc(100dvh-106px)] min-h-[420px]">
      {/* Conversations Sidebar — collapsible drawer on phones/tablets, fixed rail on laptops/desktops */}
      <aside
        className={`${
          mobileHistoryOpen ? 'fixed inset-x-3 top-[calc(4rem+env(safe-area-inset-top))] bottom-[calc(4.75rem+env(safe-area-inset-bottom))] z-50 flex shadow-2xl' : 'hidden'
        } lg:static lg:flex lg:z-auto glass-panel rounded-3xl p-3.5 sm:p-4 flex-col lg:h-full lg:min-h-0 overflow-hidden`}
      >
        <div className="flex items-center justify-between gap-2 mb-2.5">
          <h3 className="text-sm font-bold text-slate-100">سجل المحادثات ({conversations.length})</h3>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                onNewConversation();
                setMobileHistoryOpen(false);
              }}
              className="glass-button flex items-center gap-1 rounded-xl px-3 py-1.5 text-xs font-semibold text-sky-200 min-h-[34px]"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>جديدة</span>
            </button>
            <button
              type="button"
              onClick={() => setMobileHistoryOpen(false)}
              className="lg:hidden glass-button rounded-xl p-1.5 text-slate-300 min-h-[34px] min-w-[34px] flex items-center justify-center"
              aria-label="إغلاق سجل المحادثات"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="relative mb-2.5">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="ابحث في المحادثات..."
            className="w-full bg-white/[0.05] border border-white/[0.1] rounded-xl pr-8 pl-3 py-1.5 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-sky-400/50"
          />
        </div>

        <div className="flex-1 overflow-y-auto space-y-1.5 min-h-0">
          {sortedFilteredConversations.length === 0 ? (
            <p className="text-xs text-slate-400 text-center py-6">لا توجد محادثات مطابقة</p>
          ) : (
            sortedFilteredConversations.map((conv) => {
              const active = conv.id === activeConversationId;
              const isEditing = editingConvId === conv.id;
              return (
                <div
                  key={conv.id}
                  onClick={() => {
                    if (!isEditing) {
                      onSelectConversation(conv.id);
                      setMobileHistoryOpen(false);
                    }
                  }}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (!isEditing && (e.key === 'Enter' || e.key === ' ')) {
                      e.preventDefault();
                      onSelectConversation(conv.id);
                      setMobileHistoryOpen(false);
                    }
                  }}
                  className={`group rounded-2xl px-3 py-2.5 transition-colors cursor-pointer ${
                    active
                      ? 'bg-sky-400/15 border border-sky-400/35 text-white'
                      : 'hover:bg-white/[0.06] border border-transparent text-slate-300'
                  }`}
                >
                  {isEditing ? (
                    <div className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
                      <input
                        type="text"
                        value={editingTitle}
                        onChange={(e) => setEditingTitle(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            onRenameConversation(conv.id, editingTitle.trim() || conv.title);
                            setEditingConvId(null);
                          } else if (e.key === 'Escape') {
                            setEditingConvId(null);
                          }
                        }}
                        autoFocus
                        className="flex-1 min-w-0 bg-slate-950/70 border border-sky-400/50 rounded-lg px-2 py-1 text-xs text-white"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          onRenameConversation(conv.id, editingTitle.trim() || conv.title);
                          setEditingConvId(null);
                        }}
                        className="p-1 rounded-lg bg-emerald-500/20 text-emerald-300"
                        aria-label="حفظ الاسم"
                      >
                        <Check className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingConvId(null)}
                        className="p-1 rounded-lg hover:bg-white/10 text-slate-400"
                        aria-label="إلغاء"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ) : (
                    <>
                      <div className="flex items-center gap-1.5">
                        {conv.pinned ? (
                          <Pin className="w-3.5 h-3.5 shrink-0 text-amber-300" />
                        ) : (
                          <MessageSquare className="w-3.5 h-3.5 shrink-0 text-slate-400" />
                        )}
                        <div className="flex-1 min-w-0 text-xs font-semibold truncate">
                          {conv.title || 'محادثة جديدة'}
                        </div>
                        {conv.isolateMemory && (
                          <span title="ذاكرة معزولة لهذه المحادثة">
                            <Lock className="w-3 h-3 text-emerald-300 shrink-0" />
                          </span>
                        )}
                      </div>
                      <div className="flex items-center justify-between gap-2 mt-1.5">
                        <span className="text-[10px] text-slate-400 tabular-nums">
                          {conv.messageCount} رسالة
                        </span>
                        <div
                          className={`flex items-center gap-0.5 ${active ? 'opacity-100' : 'opacity-65 group-hover:opacity-100'}`}
                          onClick={(e) => e.stopPropagation()}
                        >
                          <button
                            type="button"
                            onClick={() => onTogglePinConversation(conv.id)}
                            title={conv.pinned ? 'إلغاء التثبيت' : 'تثبيت في الأعلى'}
                            className={`p-1 rounded-lg hover:bg-white/10 ${conv.pinned ? 'text-amber-300' : 'text-slate-400 hover:text-amber-200'}`}
                          >
                            <Pin className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setEditingConvId(conv.id);
                              setEditingTitle(conv.title || '');
                            }}
                            title="تعديل الاسم"
                            className="p-1 rounded-lg text-slate-400 hover:text-sky-200 hover:bg-white/10"
                          >
                            <Pencil className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onDuplicateConversation(conv.id)}
                            title="نسخ المحادثة"
                            className="p-1 rounded-lg text-slate-400 hover:text-emerald-200 hover:bg-white/10"
                          >
                            <Copy className="w-3 h-3" />
                          </button>
                          {conversations.length > 1 && (
                            <button
                              type="button"
                              onClick={() => onDeleteConversation(conv.id)}
                              title="حذف المحادثة"
                              className="p-1 rounded-lg text-slate-400 hover:text-red-300 hover:bg-red-500/20"
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          )}
                        </div>
                      </div>
                    </>
                  )}
                </div>
              );
            })
          )}
        </div>
      </aside>

      {/* Mobile backdrop when history drawer is open */}
      {mobileHistoryOpen && (
        <div
          className="lg:hidden fixed inset-0 z-40 bg-black/55 backdrop-blur-sm"
          onClick={() => setMobileHistoryOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* Main Chat Window */}
      <div className="glass-panel rounded-3xl flex flex-col overflow-hidden h-full min-h-0">
        {/* Chat Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-3 sm:px-4 py-2.5 sm:py-3 border-b border-white/[0.08]">
          <div className="min-w-0 flex items-center gap-2">
            <button
              type="button"
              onClick={() => setMobileHistoryOpen(true)}
              className="lg:hidden glass-button rounded-xl px-2.5 py-1.5 text-[11px] font-semibold text-sky-200 flex items-center gap-1 min-h-[34px] shrink-0"
              aria-label="فتح سجل المحادثات"
            >
              <History className="w-3.5 h-3.5" />
              <span>السجل</span>
            </button>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="font-bold text-slate-100 text-xs sm:text-sm truncate max-w-[160px] sm:max-w-[280px] xl:max-w-md">
                  {activeConv?.title || `دردشة ${robotName}`}
                </span>
                {activeConv?.isolateMemory && (
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-400/30 whitespace-nowrap">
                    معزولة
                  </span>
                )}
              </div>
              <span className="hidden sm:block text-[10.5px] text-slate-400 truncate">
                STT: {sttLabel} · TTS: {ttsLabel} · كل محادثة منفصلة تماماً
              </span>
            </div>
          </div>

          <div className="flex items-center gap-1.5 flex-wrap">
            {activeConv && (
              <button
                type="button"
                onClick={() => onToggleIsolateMemory(activeConv.id)}
                title={activeConv.isolateMemory ? 'إيقاف عزل الذاكرة عن هذه المحادثة' : 'عزل هذه المحادثة تماماً عن الذاكرة العامة'}
                className={`glass-button flex items-center gap-1 rounded-xl px-2.5 py-1.5 text-[11px] font-semibold min-h-[34px] ${
                  activeConv.isolateMemory ? 'text-emerald-300 border-emerald-400/35' : 'text-slate-300'
                }`}
              >
                {activeConv.isolateMemory ? <Lock className="w-3.5 h-3.5" /> : <Unlock className="w-3.5 h-3.5" />}
                <span className="hidden sm:inline">{activeConv.isolateMemory ? 'معزولة' : 'عزل'}</span>
              </button>
            )}

            <button
              type="button"
              onClick={onToggleFloatingFace}
              title="إظهار/إخفاء وجه الروبوت عائماً بخلفية شفافة فوق المحادثة"
              className={`flex items-center gap-1 rounded-xl px-2.5 py-1.5 text-[11px] font-semibold min-h-[34px] transition-colors ${
                floatingFaceOpen
                  ? 'bg-violet-500/25 border border-violet-400/40 text-violet-100'
                  : 'glass-button text-slate-300'
              }`}
            >
              <Layers className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">وجه عائم</span>
            </button>

            <button
              type="button"
              onClick={onToggleScreenRecord}
              title={isRecordingScreen ? 'إيقاف تسجيل الشاشة وتحميل الفيديو' : 'تسجيل الشاشة'}
              className={`flex items-center gap-1 rounded-xl px-2.5 py-1.5 text-[11px] font-semibold min-h-[34px] transition-colors ${
                isRecordingScreen
                  ? 'bg-red-500/30 border border-red-400/50 text-red-100 animate-pulse'
                  : 'glass-button text-slate-300'
              }`}
            >
              <Video className="w-3.5 h-3.5" />
              <span className="hidden md:inline">{isRecordingScreen ? 'إيقاف التسجيل' : 'تسجيل الشاشة'}</span>
            </button>

            <button
              type="button"
              onClick={handleExportActiveConversation}
              disabled={messages.length === 0}
              title="تصدير هذه المحادثة"
              className="glass-button rounded-xl p-2 text-slate-300 hover:text-sky-200 min-h-[34px] min-w-[34px] flex items-center justify-center disabled:opacity-40"
            >
              <Download className="w-3.5 h-3.5" />
            </button>

            <button
              type="button"
              onClick={() => activeConv && onClearConversation(activeConv.id)}
              disabled={messages.length === 0}
              title="تفريغ رسائل هذه المحادثة"
              className="glass-button rounded-xl p-2 text-slate-300 hover:text-red-300 min-h-[34px] min-w-[34px] flex items-center justify-center disabled:opacity-40"
            >
              <Eraser className="w-3.5 h-3.5" />
            </button>

            {creditsLabel && (
              <button
                type="button"
                onClick={onOpenRecharge}
                className="glass-button flex items-center gap-1 rounded-xl px-2.5 py-1.5 text-[11px] font-semibold text-amber-200 min-h-[34px] whitespace-nowrap"
                title="عرض الباقات وشحن الرصيد"
              >
                <Wallet className="w-3.5 h-3.5" />
                <span>{creditsLabel}</span>
              </button>
            )}

            {onToggleAutoSpeak && (
              <button
                type="button"
                onClick={onToggleAutoSpeak}
                title={autoSpeakEnabled ? 'إيقاف النطق الصوتي التلقائي للردود' : 'تفعيل النطق الصوتي التلقائي للردود'}
                aria-label={autoSpeakEnabled ? 'إيقاف النطق التلقائي' : 'تفعيل النطق التلقائي'}
                className={`flex items-center gap-1 rounded-xl px-2.5 py-1.5 text-[11px] font-semibold transition-colors min-h-[34px] whitespace-nowrap ${
                  autoSpeakEnabled ? 'bg-emerald-500/20 border border-emerald-400/35 text-emerald-200' : 'glass-button text-slate-300'
                }`}
              >
                {autoSpeakEnabled ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
                <span className="hidden sm:inline">{autoSpeakEnabled ? 'صوت تلقائي' : 'صوت'}</span>
              </button>
            )}

            <button
              type="button"
              onClick={onToggleSearch}
              title={enableSearch ? 'محرك البحث الحي ودخول المواقع مفعّل (اضغط للإيقاف)' : 'تفعيل محرك البحث الحي ودخول المواقع'}
              className={`flex items-center gap-1 rounded-xl px-2.5 py-1.5 text-[11px] font-semibold transition-colors min-h-[34px] whitespace-nowrap ${
                enableSearch ? 'bg-sky-400/20 border border-sky-400/35 text-sky-200' : 'glass-button text-slate-300'
              }`}
            >
              <Globe className={`w-3.5 h-3.5 ${enableSearch ? 'text-sky-300' : ''}`} />
              <span className="hidden sm:inline">{enableSearch ? 'بحث حي مفعّل' : 'بحث'}</span>
            </button>
          </div>
        </div>

        {/* Messages area */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5">

          {messages.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-center py-8">
              <p className="text-lg font-bold text-slate-100 mb-1.5">
                {welcomeTitle || `أهلاً بيك يا هندسة، أنا ${robotName}!`}
              </p>
              <p className="text-sm text-slate-400 max-w-md mb-6 leading-relaxed">
                {welcomeSubtitle || 'ارفع صوراً أو ملفات PDF ونصوصاً لأحللها لك، فعّل وضع «صنع/تعديل صورة»، أو اطلب مني أي أمر مباشر.'}
              </p>
              {customChatSections.length > 0 && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 w-full max-w-xl mb-5">
                  {customChatSections.map((sec) => (
                    <div key={sec.id} className="glass-surface rounded-2xl p-3.5 text-right space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-slate-100">{sec.title}</span>
                        {sec.badge && (
                          <span className="text-[10px] font-bold text-sky-300 bg-sky-500/15 px-2 py-0.5 rounded-full">
                            {sec.badge}
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-slate-300 leading-relaxed">{sec.body}</p>
                      {sec.linkUrl && isSafeHttpUrl(sec.linkUrl) && (
                        <a
                          href={sec.linkUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-[11px] font-bold text-sky-300 hover:text-sky-200 pt-1"
                        >
                          <ExternalLink className="w-3 h-3" />
                          <span>{sec.linkLabel || 'فتح الرابط'}</span>
                        </a>
                      )}
                    </div>
                  ))}
                </div>
              )}
              {customChatButtons.length > 0 && (
                <div className="flex flex-wrap items-center justify-center gap-2 mb-5 max-w-xl">
                  {customChatButtons.map((btn) => {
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
                            onExecuteAction({ label: btn.label, action: 'open_url', target: btn.target, autoRun: false });
                          } else if (btn.action === 'tab') {
                            onExecuteAction({ label: btn.label, action: 'navigate', target: btn.target, autoRun: true });
                          } else if (btn.action === 'prompt') {
                            void onSendMessage(btn.target);
                          }
                        }}
                        className={`rounded-2xl px-4 py-2 text-xs font-bold transition-colors min-h-[40px] ${cls}`}
                      >
                        {btn.label}
                      </button>
                    );
                  })}
                </div>
              )}
              {showQuickPrompts && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 w-full max-w-xl">
                  {(quickPrompts && quickPrompts.length > 0 ? quickPrompts : getDefaultQuickPrompts(robotName)).map((q) => (
                    <button
                      key={q}
                      type="button"
                      onClick={() => void onSendMessage(q)}
                      className="glass-button rounded-2xl px-4 py-3 text-right text-xs font-medium text-slate-200 hover:text-white min-h-[44px]"
                    >
                      {q}
                    </button>
                  ))}
                </div>
              )}
            </div>
          ) : (
            messages.map((msg) => {
              const isUser = msg.role === 'user';
              return (
                <div key={msg.id} className={`flex items-start gap-3 ${isUser ? 'flex-row-reverse' : 'flex-row'}`}>
                  <div className="w-9 h-9 rounded-2xl overflow-hidden shrink-0 glass-surface flex items-center justify-center text-xs font-bold text-sky-300">
                    {isUser ? (
                      userAvatarUrl ? (
                        <img src={userAvatarUrl} alt="المستخدم" referrerPolicy="no-referrer" className="w-full h-full object-cover" />
                      ) : (
                        <span>أنت</span>
                      )
                    ) : robotAvatarUrl ? (
                      <img src={robotAvatarUrl} alt={robotName} referrerPolicy="no-referrer" className="w-full h-full object-cover" />
                    ) : (
                      <span>{robotName.slice(0, 1)}</span>
                    )}
                  </div>
                  <div
                    className={`max-w-[90%] sm:max-w-[82%] lg:max-w-[76%] rounded-3xl px-3.5 sm:px-4 py-2.5 sm:py-3 space-y-2.5 ${
                      isUser ? 'bg-sky-500/20 border border-sky-400/25 text-slate-50' : 'glass-surface text-slate-100'
                    }`}
                  >
                    {/* User attachments */}
                    {msg.attachments && msg.attachments.length > 0 && (
                      <div className="flex flex-wrap gap-2">
                        {msg.attachments.map((att) =>
                          att.kind === 'image' && att.dataUrl ? (
                            <div key={att.id} className="space-y-1.5 max-w-[240px]">
                              <div className="relative group rounded-2xl overflow-hidden border border-white/15">
                                <img src={att.dataUrl} alt={att.name} className="max-h-[190px] w-auto object-cover" />
                              </div>
                              <div className="flex items-center gap-1.5">
                                <a
                                  href={att.dataUrl}
                                  download={att.name || 'image.png'}
                                  className="glass-button inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[10px] font-semibold text-sky-200"
                                >
                                  <Download className="w-3 h-3" />
                                  <span>تحميل</span>
                                </a>
                                <button
                                  type="button"
                                  onClick={() => handleUseImageForEdit(att.dataUrl!)}
                                  className="glass-button inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[10px] font-semibold text-violet-200"
                                >
                                  <Wand2 className="w-3 h-3" />
                                  <span>تعديل</span>
                                </button>
                              </div>
                            </div>
                          ) : (
                            <div
                              key={att.id}
                              className="inline-flex items-center gap-1.5 rounded-xl bg-white/[0.08] border border-white/10 px-3 py-1.5 text-[11px] text-slate-200"
                            >
                              {att.kind === 'audio' ? (
                                <FileAudio className="w-3.5 h-3.5 text-emerald-300 shrink-0" />
                              ) : att.kind === 'video' ? (
                                <Film className="w-3.5 h-3.5 text-violet-300 shrink-0" />
                              ) : (
                                <FileText className="w-3.5 h-3.5 text-sky-300 shrink-0" />
                              )}
                              <span className="truncate max-w-[180px]">{att.name}</span>
                            </div>
                          )
                        )}
                      </div>
                    )}

                    {/* Message text */}
                    {msg.text && renderSafeMessageContent(msg.text, onOpenCodeInEditor)}

                    {/* Generated / Edited image with full interactive toolbar */}
                    {msg.generatedImageUrl && (
                      <GeneratedImageCard
                        id={msg.id}
                        imageUrl={msg.generatedImageUrl}
                        robotName={robotName}
                        prompt={msg.imagePrompt}
                        sourceImageUrl={msg.imageSourceUrl}
                        aspectRatio={msg.imageAspectRatio}
                        onEdit={(url, defaultPrompt) => handleUseImageForEdit(url, defaultPrompt)}
                        onRegenerate={(p, src, ratio) => void onGenerateOrEditImage(p, src || undefined, ratio || '1:1')}
                        onEnhance={(url) =>
                          void onGenerateOrEditImage(
                            'حسّن جودة هذه الصورة ووضوحها وتفاصيلها وإضاءتها بشكل احترافي طبيعي مع الحفاظ على نفس التكوين.',
                            url,
                            msg.imageAspectRatio || '1:1'
                          )
                        }
                        onSetRobotAvatar={onSetRobotAvatar}
                      />
                    )}

                    {/* AI action buttons */}
                    {!isUser && msg.actions && msg.actions.length > 0 && (
                      <div className="pt-2 border-t border-white/[0.08] flex flex-wrap gap-2">
                        {msg.actions.map((act, i) => (
                          <button
                            key={`${msg.id}_act_${i}`}
                            type="button"
                            onClick={() => onExecuteAction(act)}
                            className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold transition-colors min-h-[38px] ${
                              act.action === 'open_auth'
                                ? 'bg-sky-400 hover:bg-sky-300 text-slate-950 shadow-sm'
                                : 'bg-sky-400/20 hover:bg-sky-400/30 border border-sky-400/35 text-sky-100'
                            }`}
                          >
                            {act.action === 'open_url' ? (
                              <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                            ) : act.action === 'open_auth' ? (
                              <LogIn className="w-3.5 h-3.5 shrink-0" />
                            ) : (
                              <Sparkles className="w-3.5 h-3.5 shrink-0" />
                            )}
                            <span>{act.label}</span>
                            {act.action !== 'open_url' && <ArrowLeft className="w-3 h-3 shrink-0 opacity-70" />}
                          </button>
                        ))}
                      </div>
                    )}

                    {/* Rich web search result cards with live preview */}
                    {!isUser && msg.sources && msg.sources.length > 0 && (
                      <SearchResultsCard
                        sources={msg.sources}
                        searchQueries={msg.searchQueries}
                        messageId={msg.id}
                      />
                    )}

                    {!isUser && (
                      <div className="flex items-center gap-3 text-[11px] text-slate-400">
                        <button
                          type="button"
                          onClick={() => void handleSpeak(msg.id, msg.text)}
                          disabled={speakingId === msg.id}
                          className="inline-flex items-center gap-1.5 text-slate-300 hover:text-sky-300 transition-colors disabled:opacity-50 min-h-[30px]"
                        >
                          {speakingId === msg.id ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Volume2 className="w-3.5 h-3.5" />
                          )}
                          <span>اسمع الرد</span>
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              );
            })
          )}
          {isGeneratingImage && (
            <ImageGenerationProgressCard
              robotName={robotName}
              state={
                pendingImageGen || {
                  prompt: 'تصميم صورة جديدة...',
                  isEdit: false,
                  aspectRatio,
                  startedAt: Date.now(),
                  completing: false,
                }
              }
            />
          )}
          {isSending && !isGeneratingImage && (
            <div className="flex items-center gap-3 flex-row" role="status" aria-live="polite">
              <div className="w-11 h-11 rounded-2xl overflow-hidden shrink-0 glass-surface flex items-center justify-center p-0.5">
                <div className="w-10 h-10 flex items-center justify-center scale-[0.22] origin-center pointer-events-none">
                  <SaadounFace
                    robotName={robotName}
                    mood="thinking"
                    accessory={accessory}
                    accessories={accessories}
                    theme={faceTheme}
                    customColor={customFaceColor}
                    audioLevelRef={miniAudioLevelRef}
                    spectrumRef={miniSpectrumRef}
                    faceScale={1}
                    animationSpeed={1.25}
                    motionIntensity={0.8}
                  />
                </div>
              </div>
              <div className="glass-surface rounded-3xl px-4 py-3 flex items-center gap-3">
                {activeSearchLabel && <Globe className="w-4 h-4 text-sky-300 animate-spin [animation-duration:3s] shrink-0" />}
                <span className="text-xs font-semibold text-sky-200">
                  {activeSearchLabel || 'جاري التفكير...'}
                </span>
                <span className="inline-flex items-center gap-1" aria-hidden="true">
                  <span className="w-1.5 h-1.5 rounded-full bg-sky-300 animate-bounce [animation-delay:-0.2s]" />
                  <span className="w-1.5 h-1.5 rounded-full bg-sky-300 animate-bounce [animation-delay:-0.1s]" />
                  <span className="w-1.5 h-1.5 rounded-full bg-sky-300 animate-bounce" />
                </span>
              </div>
            </div>
          )}
          <div ref={endRef} />
        </div>

        {/* Pinned error banner — always visible above the composer even when scrolled down */}
        {(chatError || voiceNotice) && (
          <div
            role="alert"
            className="mx-3 mt-2 flex items-start gap-2 rounded-2xl bg-red-500/15 border border-red-400/35 px-3.5 py-2.5 text-xs text-red-100 shrink-0"
          >
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-300" />
            <span className="flex-1 leading-relaxed">{voiceNotice || chatError}</span>
            <button
              type="button"
              onClick={() => {
                if (voiceNotice) setVoiceNotice(null);
                else onDismissError?.();
              }}
              className="text-red-200 hover:text-white p-0.5"
              aria-label="إغلاق التنبيه"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Pending attachments preview + Image Gen Mode bar */}
        {(attachments.length > 0 || imageGenMode) && (
          <div className="px-4 py-2.5 border-t border-white/[0.06] bg-white/[0.02] flex flex-wrap items-center gap-2">
            {imageGenMode && (
              <div className="inline-flex items-center gap-2 rounded-xl bg-violet-500/20 border border-violet-400/35 px-3 py-1.5 text-[11px] font-bold text-violet-100">
                <Wand2 className="w-3.5 h-3.5" />
                <span>
                  {attachments.some((a) => a.kind === 'image') ? 'وضع تعديل الصورة المرفقة' : 'وضع صنع صورة جديدة'}
                </span>
                {!attachments.some((a) => a.kind === 'image') && (
                  <select
                    value={aspectRatio}
                    onChange={(e) => setAspectRatio(e.target.value)}
                    className="bg-slate-950/70 border border-white/15 rounded-lg px-1.5 py-0.5 text-[10px] text-white"
                  >
                    <option value="1:1">1:1</option>
                    <option value="16:9">16:9</option>
                    <option value="9:16">9:16</option>
                    <option value="4:3">4:3</option>
                    <option value="3:4">3:4</option>
                  </select>
                )}
                <button type="button" onClick={() => setImageGenMode(false)} aria-label="إلغاء وضع الصور">
                  <X className="w-3 h-3" />
                </button>
              </div>
            )}
            {attachments.map((att) => (
              <div
                key={att.id}
                className="relative inline-flex items-center gap-2 rounded-xl bg-white/[0.07] border border-white/15 px-2.5 py-1.5 text-[11px] text-slate-200"
              >
                {att.kind === 'image' && att.dataUrl ? (
                  <img src={att.dataUrl} alt={att.name} className="w-7 h-7 rounded-lg object-cover" />
                ) : att.kind === 'audio' ? (
                  <FileAudio className="w-4 h-4 text-emerald-300" />
                ) : att.kind === 'video' ? (
                  <Film className="w-4 h-4 text-violet-300" />
                ) : (
                  <FileText className="w-4 h-4 text-sky-300" />
                )}
                <span className="max-w-[120px] truncate">{att.name}</span>
                <button
                  type="button"
                  onClick={() => setAttachments((prev) => prev.filter((x) => x.id !== att.id))}
                  className="text-slate-400 hover:text-red-300"
                  aria-label="إزالة المرفق"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}

        {/* Composer */}
        <form onSubmit={handleSubmit} className="p-3 border-t border-white/[0.08] flex items-center gap-1.5 sm:gap-2">
          <input
            ref={imageInputRef}
            type="file"
            accept="image/*"
            multiple
            onChange={(e) => void handleAttachImages(e)}
            className="hidden"
          />
          <input
            ref={fileInputRef}
            type="file"
            accept={ALL_FILES_ACCEPT}
            multiple
            onChange={(e) => void handleAttachFiles(e)}
            className="hidden"
          />

          <button
            type="button"
            onClick={() => imageInputRef.current?.click()}
            title="رفع أي صورة للتحليل أو التعديل"
            aria-label="رفع صورة"
            className="glass-button rounded-2xl p-2.5 min-h-[44px] min-w-[42px] flex items-center justify-center shrink-0 text-slate-200 hover:text-sky-200"
          >
            <ImagePlus className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            title="رفع أي ملف (PDF، Word، Excel، PowerPoint، EPUB، صوت، فيديو، نص، كود، بيانات)"
            aria-label="رفع ملف"
            className="glass-button rounded-2xl p-2.5 min-h-[44px] min-w-[42px] flex items-center justify-center shrink-0 text-slate-200 hover:text-sky-200"
          >
            <Paperclip className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={() => setImageGenMode((prev) => !prev)}
            title="توليد صورة جديدة أو تعديل الصورة المرفقة بـ Gemini"
            aria-label="صنع أو تعديل صورة"
            className={`rounded-2xl p-2.5 min-h-[44px] min-w-[42px] flex items-center justify-center shrink-0 transition-colors ${
              imageGenMode
                ? 'bg-violet-500/35 border border-violet-400/50 text-violet-100'
                : 'glass-button text-slate-200 hover:text-violet-200'
            }`}
          >
            <Wand2 className="w-4 h-4" />
          </button>

          <button
            type="button"
            disabled={isTranscribing}
            onClick={() => void startVoiceInput()}
            aria-label={isRecording ? 'إيقاف التسجيل الصوتي' : 'إدخال صوتي'}
            className={`rounded-2xl p-2.5 min-h-[44px] min-w-[42px] flex items-center justify-center shrink-0 transition-colors ${
              isRecording
                ? 'bg-red-500/25 border border-red-400/40 text-red-200'
                : 'glass-button text-slate-200 hover:text-sky-200'
            }`}
          >
            {isTranscribing ? <Loader2 className="w-4 h-4 animate-spin" /> : isRecording ? <Square className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
          </button>

          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder={
              imageGenMode
                ? attachments.some((a) => a.kind === 'image')
                  ? 'اكتب التعديل المطلوب على الصورة...'
                  : 'اوصف الصورة اللي عايز اصممهالك...'
                : enableSearch
                  ? `ابحث عن أي حاجة أو الصق رابط موقع عشان ${robotName} يدخله ويجيبلك التفاصيل...`
                  : `اكتب رسالتك لـ ${robotName} أو ارفع صورة/ملف...`
            }
            className="flex-1 min-w-0 bg-white/[0.05] border border-white/[0.1] rounded-2xl px-3.5 py-2.5 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-sky-400/50 transition-colors min-h-[44px]"
          />

          <button
            type="submit"
            disabled={(!input.trim() && attachments.length === 0) || isSending || isGeneratingImage}
            className={`rounded-2xl font-bold px-4 sm:px-5 py-2.5 text-sm active:scale-[0.98] transition-all disabled:opacity-40 disabled:cursor-not-allowed flex items-center gap-1.5 min-h-[44px] shrink-0 ${
              imageGenMode ? 'bg-violet-400 text-slate-950 hover:bg-violet-300' : 'bg-sky-400 text-slate-950 hover:bg-sky-300'
            }`}
          >
            {imageGenMode ? <Wand2 className="w-4 h-4" /> : <Send className="w-4 h-4" />}
            <span className="hidden sm:inline">{imageGenMode ? 'تنفيذ' : 'إرسال'}</span>
          </button>
        </form>
      </div>
    </div>
  );
};
