import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Mic,
  Square,
  Send,
  Sparkles,
  Loader2,
  CheckCircle2,
  AlertCircle,
  Undo2,
  Trash2,
  Volume2,
  VolumeX,
  Wand2,
  X,
  Brain,
  LayoutGrid,
} from 'lucide-react';
import type { GlobalRobotSettings } from '../types';
import {
  applyAdminSiteEditPatch,
  parseSiteOverrides,
  type AdminSiteEditPayload,
} from '../lib/siteConfig';
import { isClientGeminiConfigured, runAdminSiteEditorClient } from '../lib/geminiClient';

interface AdminEditorEntry {
  id: string;
  role: 'admin' | 'ai';
  text: string;
  appliedChanges?: string[];
  error?: boolean;
  at: number;
}

interface AdminAIVoiceEditorProps {
  isAdmin: boolean;
  globalSettings: GlobalRobotSettings;
  onSaveGlobalSettings: (next: GlobalRobotSettings) => Promise<void>;
  compact?: boolean;
  onClose?: () => void;
}

const EXAMPLE_COMMANDS = [
  'غيّر اسم الروبوت والموقع إلى بولت',
  'أضف في ذاكرته العامة إننا منصة متخصصة في الإلكترونيات والبرمجة',
  'غيّر اللون الرئيسي للموقع إلى #10B981',
  'أضف قسم جديد في الرئيسية بعنوان عرض خاص ومحتواه جرب الباقة الاحترافية',
  'غيّر نص زر التحدث إلى كلمني الآن يا هندسة',
];

function speakArabicFeedback(text: string) {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
  try {
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text.slice(0, 300));
    utter.lang = 'ar-EG';
    utter.rate = 1.02;
    const voices = window.speechSynthesis.getVoices();
    const ar = voices.find((v) => v.lang.startsWith('ar-EG')) || voices.find((v) => v.lang.startsWith('ar'));
    if (ar) utter.voice = ar;
    window.speechSynthesis.speak(utter);
  } catch {
    // ignore speech errors
  }
}

export const AdminAIVoiceEditor: React.FC<AdminAIVoiceEditorProps> = ({
  isAdmin,
  globalSettings,
  onSaveGlobalSettings,
  compact = false,
  onClose,
}) => {
  const [input, setInput] = useState('');
  const [entries, setEntries] = useState<AdminEditorEntry[]>([
    {
      id: 'welcome',
      role: 'ai',
      text: 'أهلاً يا هندسة! أنا مساعد المدير الصوتي لتعديل الموقع بالكامل. اتكلم أو اكتب أي تعديل (اسم الروبوت، الذاكرة العامة، البرومبت، الألوان، النصوص، الأزرار، الباقات، أو إضافة أقسام جديدة) وهنفذه وأحفظه لكل المستخدمين فوراً.',
      at: Date.now(),
    },
  ]);
  const [isBusy, setIsBusy] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [interimTranscript, setInterimTranscript] = useState('');
  const [voiceReplyEnabled, setVoiceReplyEnabled] = useState(true);
  const [previousSnapshot, setPreviousSnapshot] = useState<GlobalRobotSettings | null>(null);
  const [statusError, setStatusError] = useState<string | null>(null);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const recognitionRef = useRef<{ stop?: () => void } | null>(null);
  const endRef = useRef<HTMLDivElement | null>(null);

  const overrides = parseSiteOverrides(globalSettings.siteConfigJson);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [entries, isBusy]);

  const stopRecordingResources = useCallback(() => {
    if (recognitionRef.current?.stop) {
      try {
        recognitionRef.current.stop();
      } catch {
        // ignore
      }
      recognitionRef.current = null;
    }
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((t) => t.stop());
      mediaStreamRef.current = null;
    }
    setIsRecording(false);
  }, []);

  useEffect(() => () => stopRecordingResources(), [stopRecordingResources]);

  const executeInstruction = useCallback(
    async (opts: { instruction?: string; audioBase64?: string; audioMimeType?: string; spoken?: boolean }) => {
      if (!isAdmin) return;
      if (!isClientGeminiConfigured()) {
        setStatusError(
          'مفتاح VITE_GEMINI_API_KEY غير مضبوط في متغيرات البيئة. أضفه لتفعيل مساعد المدير الصوتي مباشرة من المتصفح.'
        );
        return;
      }

      setStatusError(null);
      setIsBusy(true);

      const userLabel = opts.instruction?.trim() || 'تسجيل صوتي بأمر تعديل...';
      const userEntryId = `u_${Date.now()}`;
      setEntries((prev) => [
        ...prev,
        { id: userEntryId, role: 'admin', text: userLabel, at: Date.now() },
      ]);

      try {
        const snapshot = {
          appName: globalSettings.appName || 'سعدون',
          globalSystemPrompt: globalSettings.globalSystemPrompt,
          announcement: globalSettings.announcement,
          defaultVoice: globalSettings.defaultVoice,
          defaultDailyCredits: globalSettings.defaultDailyCredits,
          vodafoneCashNumber: globalSettings.vodafoneCashNumber,
          searchEnabledByDefault: globalSettings.searchEnabledByDefault,
          maintenanceMode: globalSettings.maintenanceMode,
          plans: globalSettings.plans,
          overrides: {
            idleStatusText: overrides.idleStatusText,
            talkButtonLabel: overrides.talkButtonLabel,
            heroSubtitle: overrides.heroSubtitle,
            chatWelcomeTitle: overrides.chatWelcomeTitle,
            chatWelcomeSubtitle: overrides.chatWelcomeSubtitle,
            quickPrompts: overrides.quickPrompts,
            primaryAccentHex: overrides.primaryAccentHex,
            bgColorHex: overrides.bgColorHex,
            fontScale: overrides.fontScale,
            defaultThemeMode: overrides.defaultThemeMode,
            defaultFaceTheme: overrides.defaultFaceTheme,
            defaultCustomFaceColor: overrides.defaultCustomFaceColor,
            defaultAccessory: overrides.defaultAccessory,
            showCameraTab: overrides.showCameraTab,
            showCodeTab: overrides.showCodeTab,
            showHeroSubtitle: overrides.showHeroSubtitle,
            showQuickPrompts: overrides.showQuickPrompts,
            globalMemoryNotes: overrides.globalMemoryNotes,
            customSections: overrides.customSections,
          },
        };

        const aiResult = await runAdminSiteEditorClient({
          instruction: opts.instruction,
          audioBase64: opts.audioBase64,
          audioMimeType: opts.audioMimeType,
          currentSnapshotJson: JSON.stringify(snapshot),
        });

        if (aiResult.transcript && !opts.instruction) {
          setEntries((prev) =>
            prev.map((e) => (e.id === userEntryId ? { ...e, text: `🎙️ ${aiResult.transcript}` } : e))
          );
        }

        const patch = (aiResult.patch || {}) as AdminSiteEditPayload;
        const { nextSettings, appliedChanges } = applyAdminSiteEditPatch(globalSettings, patch);

        if (appliedChanges.length > 0) {
          setPreviousSnapshot(globalSettings);
          await onSaveGlobalSettings(nextSettings);
        }

        setEntries((prev) => [
          ...prev,
          {
            id: `a_${Date.now()}`,
            role: 'ai',
            text: aiResult.reply,
            appliedChanges,
            at: Date.now(),
          },
        ]);

        if (opts.spoken && voiceReplyEnabled) {
          speakArabicFeedback(aiResult.reply);
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'تعذر تنفيذ أمر التعديل حالياً.';
        setStatusError(msg);
        setEntries((prev) => [
          ...prev,
          {
            id: `e_${Date.now()}`,
            role: 'ai',
            text: msg,
            error: true,
            at: Date.now(),
          },
        ]);
      } finally {
        setIsBusy(false);
        setInterimTranscript('');
      }
    },
    [globalSettings, isAdmin, onSaveGlobalSettings, overrides, voiceReplyEnabled]
  );

  const handleToggleRecording = async () => {
    if (isRecording) {
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        mediaRecorderRef.current.stop();
      }
      stopRecordingResources();
      return;
    }

    setStatusError(null);
    setInterimTranscript('');

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaStreamRef.current = stream;
      audioChunksRef.current = [];

      const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
        ? 'audio/webm;codecs=opus'
        : MediaRecorder.isTypeSupported('audio/webm')
          ? 'audio/webm'
          : MediaRecorder.isTypeSupported('audio/mp4')
            ? 'audio/mp4'
            : undefined;
      const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      mediaRecorderRef.current = recorder;

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) audioChunksRef.current.push(ev.data);
      };

      recorder.onstop = () => {
        const finalMime = recorder.mimeType || 'audio/webm';
        const blob = new Blob(audioChunksRef.current, { type: finalMime });
        audioChunksRef.current = [];
        if (blob.size < 300) return;

        const reader = new FileReader();
        reader.onloadend = () => {
          const dataUrl = typeof reader.result === 'string' ? reader.result : '';
          const base64 = dataUrl.includes(',') ? dataUrl.split(',')[1] : '';
          if (base64) {
            void executeInstruction({
              audioBase64: base64,
              audioMimeType: finalMime.split(';')[0] || 'audio/webm',
              spoken: true,
            });
          }
        };
        reader.readAsDataURL(blob);
      };

      // Optional live Arabic preview while recording (non-blocking)
      const SpeechRec =
        (window as unknown as { SpeechRecognition?: new () => { lang: string; interimResults: boolean; continuous: boolean; onresult: ((e: { results: ArrayLike<{ 0: { transcript: string } }> }) => void) | null; start: () => void; stop: () => void }; webkitSpeechRecognition?: new () => { lang: string; interimResults: boolean; continuous: boolean; onresult: ((e: { results: ArrayLike<{ 0: { transcript: string } }> }) => void) | null; start: () => void; stop: () => void } }).SpeechRecognition ||
        (window as unknown as { webkitSpeechRecognition?: new () => { lang: string; interimResults: boolean; continuous: boolean; onresult: ((e: { results: ArrayLike<{ 0: { transcript: string } }> }) => void) | null; start: () => void; stop: () => void } }).webkitSpeechRecognition;
      if (SpeechRec) {
        try {
          const rec = new SpeechRec();
          rec.lang = 'ar-EG';
          rec.interimResults = true;
          rec.continuous = true;
          rec.onresult = (event) => {
            let text = '';
            for (let i = 0; i < event.results.length; i++) {
              text += event.results[i][0].transcript + ' ';
            }
            setInterimTranscript(text.trim());
          };
          rec.start();
          recognitionRef.current = rec;
        } catch {
          // fallback silently to Gemini audio transcription
        }
      }

      recorder.start();
      setIsRecording(true);
    } catch {
      setStatusError('من فضلك اسمح بالوصول للميكروفون علشان تقدر تتكلم مع مساعد المدير.');
      stopRecordingResources();
    }
  };

  const handleSubmitText = (e?: React.FormEvent) => {
    e?.preventDefault();
    const clean = input.trim();
    if (!clean || isBusy) return;
    setInput('');
    void executeInstruction({ instruction: clean, spoken: false });
  };

  const handleUndo = async () => {
    if (!previousSnapshot || isBusy) return;
    const toRestore = previousSnapshot;
    setPreviousSnapshot(null);
    await onSaveGlobalSettings(toRestore);
    setEntries((prev) => [
      ...prev,
      {
        id: `undo_${Date.now()}`,
        role: 'ai',
        text: 'تم التراجع عن آخر تعديل وإرجاع الحالة السابقة للموقع بنجاح.',
        at: Date.now(),
      },
    ]);
  };

  const handleQuickDeleteMemory = async (note: string) => {
    const { nextSettings } = applyAdminSiteEditPatch(globalSettings, {
      removeGlobalMemoryNote: note,
    });
    setPreviousSnapshot(globalSettings);
    await onSaveGlobalSettings(nextSettings);
  };

  const handleQuickDeleteSection = async (title: string) => {
    const { nextSettings } = applyAdminSiteEditPatch(globalSettings, {
      removeCustomSectionTitle: title,
    });
    setPreviousSnapshot(globalSettings);
    await onSaveGlobalSettings(nextSettings);
  };

  if (!isAdmin) return null;

  return (
    <div
      className={`glass-panel rounded-3xl flex flex-col overflow-hidden ${
        compact ? 'h-[min(620px,82dvh)] w-full max-w-2xl shadow-2xl border border-sky-400/25' : 'min-h-[540px]'
      }`}
    >
      {/* Header */}
      <div className="px-4 sm:px-5 py-3.5 border-b border-white/[0.08] flex items-center justify-between gap-3 bg-sky-500/10">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-9 h-9 rounded-2xl bg-sky-400/20 border border-sky-400/35 flex items-center justify-center text-sky-300 shrink-0">
            <Wand2 className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <h3 className="text-sm font-bold text-slate-100 truncate">
              مساعد المدير الصوتي لتعديل الموقع
            </h3>
            <p className="text-[11px] text-sky-200/80 truncate">
              حصري للمدير فقط · يعدل الاسم، الذاكرة، النصوص، الألوان، الأقسام، والباقات فوراً
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {previousSnapshot && (
            <button
              type="button"
              onClick={() => void handleUndo()}
              title="التراجع عن آخر تعديل"
              className="glass-button rounded-xl px-2.5 py-1.5 text-[11px] font-bold text-amber-200 flex items-center gap-1 min-h-[34px]"
            >
              <Undo2 className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">تراجع</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setVoiceReplyEnabled((v) => !v)}
            title={voiceReplyEnabled ? 'إيقاف الرد الصوتي' : 'تفعيل الرد الصوتي'}
            className={`rounded-xl p-2 min-h-[34px] min-w-[34px] flex items-center justify-center ${
              voiceReplyEnabled ? 'bg-emerald-500/20 border border-emerald-400/35 text-emerald-200' : 'glass-button text-slate-300'
            }`}
          >
            {voiceReplyEnabled ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
          </button>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="إغلاق مساعد المدير"
              className="glass-button rounded-xl p-2 text-slate-300 hover:text-white min-h-[34px] min-w-[34px] flex items-center justify-center"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* Live Snapshot Chips */}
      {!compact && (overrides.globalMemoryNotes.length > 0 || overrides.customSections.length > 0) && (
        <div className="px-4 sm:px-5 py-3 border-b border-white/[0.06] grid grid-cols-1 md:grid-cols-2 gap-3 bg-white/[0.02]">
          {overrides.globalMemoryNotes.length > 0 && (
            <div className="space-y-1.5">
              <div className="flex items-center gap-1.5 text-[11px] font-bold text-sky-300">
                <Brain className="w-3.5 h-3.5" />
                <span>الذاكرة الدائمة العامة ({overrides.globalMemoryNotes.length})</span>
              </div>
              <div className="space-y-1 max-h-24 overflow-y-auto">
                {overrides.globalMemoryNotes.map((note) => (
                  <div
                    key={note}
                    className="flex items-center justify-between gap-2 text-[11px] bg-white/[0.04] rounded-xl px-2.5 py-1.5 text-slate-200"
                  >
                    <span className="truncate">{note}</span>
                    <button
                      type="button"
                      onClick={() => void handleQuickDeleteMemory(note)}
                      className="text-slate-400 hover:text-red-300 shrink-0"
                      aria-label="حذف من الذاكرة"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {overrides.customSections.length > 0 && (
            <div className="space-y-1.5">
              <div className="flex items-center gap-1.5 text-[11px] font-bold text-emerald-300">
                <LayoutGrid className="w-3.5 h-3.5" />
                <span>الأقسام المضافة بالذكاء الاصطناعي ({overrides.customSections.length})</span>
              </div>
              <div className="space-y-1 max-h-24 overflow-y-auto">
                {overrides.customSections.map((sec) => (
                  <div
                    key={sec.id}
                    className="flex items-center justify-between gap-2 text-[11px] bg-white/[0.04] rounded-xl px-2.5 py-1.5 text-slate-200"
                  >
                    <span className="truncate">
                      <strong>{sec.title}</strong> ({sec.placement})
                    </span>
                    <button
                      type="button"
                      onClick={() => void handleQuickDeleteSection(sec.title)}
                      className="text-slate-400 hover:text-red-300 shrink-0"
                      aria-label="حذف القسم"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Conversation Feed */}
      <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-3">
        {statusError && (
          <div className="flex items-start gap-2 rounded-2xl bg-red-500/15 border border-red-400/30 px-3.5 py-2.5 text-xs text-red-200">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{statusError}</span>
          </div>
        )}

        {entries.map((entry) => (
          <div
            key={entry.id}
            className={`flex ${entry.role === 'admin' ? 'justify-start' : 'justify-end'}`}
          >
            <div
              className={`max-w-[88%] rounded-2xl px-4 py-3 text-xs sm:text-sm leading-relaxed space-y-2 ${
                entry.role === 'admin'
                  ? 'bg-sky-500/20 border border-sky-400/30 text-slate-100'
                  : entry.error
                    ? 'bg-red-500/15 border border-red-400/30 text-red-200'
                    : 'glass-surface text-slate-100'
              }`}
            >
              <p className="whitespace-pre-wrap">{entry.text}</p>
              {entry.appliedChanges && entry.appliedChanges.length > 0 && (
                <div className="pt-2 border-t border-white/[0.08] space-y-1">
                  {entry.appliedChanges.map((change, idx) => (
                    <div key={idx} className="flex items-center gap-1.5 text-[11px] text-emerald-300 font-semibold">
                      <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                      <span>{change}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        ))}

        {isBusy && (
          <div className="flex justify-end">
            <div className="glass-surface rounded-2xl px-4 py-2.5 text-xs text-sky-200 flex items-center gap-2">
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>جاري فهم طلبك وتنفيذ التعديل وحفظه على الموقع...</span>
            </div>
          </div>
        )}

        {isRecording && (
          <div className="rounded-2xl bg-red-500/15 border border-red-400/35 px-4 py-2.5 text-xs text-red-100 flex items-center gap-2">
            <span className="w-2.5 h-2.5 rounded-full bg-red-400 animate-pulse shrink-0" />
            <span className="flex-1 truncate">
              {interimTranscript || 'بسمعك يا هندسة... قول التعديل واضغط إيقاف للتنفيذ فوراً'}
            </span>
          </div>
        )}

        {entries.length === 1 && !isBusy && (
          <div className="pt-2 flex flex-wrap gap-2">
            {EXAMPLE_COMMANDS.map((cmd) => (
              <button
                key={cmd}
                type="button"
                onClick={() => void executeInstruction({ instruction: cmd, spoken: false })}
                className="glass-button rounded-xl px-3 py-1.5 text-[11px] text-slate-200 hover:text-white flex items-center gap-1.5"
              >
                <Sparkles className="w-3 h-3 text-sky-300 shrink-0" />
                <span>{cmd}</span>
              </button>
            ))}
          </div>
        )}

        <div ref={endRef} />
      </div>

      {/* Composer */}
      <form
        onSubmit={handleSubmitText}
        className="p-3 sm:p-4 border-t border-white/[0.08] flex items-center gap-2 bg-slate-950/30"
      >
        <button
          type="button"
          onClick={() => void handleToggleRecording()}
          disabled={isBusy}
          title={isRecording ? 'إيقاف التسجيل وتنفيذ التعديل' : 'تحدث بأمر التعديل صوتياً'}
          aria-label={isRecording ? 'إيقاف التسجيل الصوتي' : 'تحدث بأمر التعديل'}
          className={`shrink-0 rounded-2xl px-3.5 min-h-[46px] flex items-center gap-1.5 text-xs font-bold transition-all disabled:opacity-50 ${
            isRecording
              ? 'bg-red-500 text-white animate-pulse'
              : 'bg-sky-500/20 border border-sky-400/35 text-sky-200 hover:bg-sky-500/30'
          }`}
        >
          {isRecording ? <Square className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
          <span className="hidden sm:inline">{isRecording ? 'نفّذ الآن' : 'صوت'}</span>
        </button>

        <input
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          disabled={isBusy || isRecording}
          placeholder="قول أو اكتب أي تعديل على الموقع (اسم، ذاكرة، لون، قسم، باقة)..."
          className="flex-1 bg-white/[0.06] border border-white/[0.12] rounded-2xl px-4 py-2.5 text-xs sm:text-sm text-slate-100 placeholder:text-slate-400 min-h-[46px] focus:outline-none focus:border-sky-400/60"
        />

        <button
          type="submit"
          disabled={isBusy || isRecording || !input.trim()}
          className="shrink-0 rounded-2xl bg-sky-400 text-slate-950 font-bold px-4 min-h-[46px] flex items-center gap-1.5 text-xs hover:bg-sky-300 transition-colors disabled:opacity-40"
        >
          <Send className="w-4 h-4" />
          <span className="hidden sm:inline">تنفيذ</span>
        </button>
      </form>
    </div>
  );
};
