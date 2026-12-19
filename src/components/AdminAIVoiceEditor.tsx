import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Mic,
  Square,
  Send,
  Sparkles,
  Loader2,
  CheckCircle2,
  AlertCircle,
  AlertTriangle,
  Undo2,
  Trash2,
  Volume2,
  VolumeX,
  Wand2,
  X,
  Brain,
  LayoutGrid,
  Activity,
  Copy,
  Check,
  ShieldCheck,
  Wrench,
  MousePointerClick,
  ListChecks,
  Code2,
  FolderOpen,
  Download,
  FileCode2,
  Eye,
  EyeOff,
} from 'lucide-react';
import { doc, getDoc } from 'firebase/firestore';
import type { GlobalRobotSettings } from '../types';
import { db } from '../lib/firebase';
import {
  applyAdminSiteEditPatch,
  diagnoseAndRepairSiteConfig,
  parseSiteOverrides,
  type AdminSiteEditPayload,
} from '../lib/siteConfig';
import {
  getClientDiscoveredModelsSummary,
  isClientGeminiConfigured,
  runAdminSiteEditorClient,
} from '../lib/geminiClient';
import { safeReadApiJson } from '../lib/geminiHelpers';
import {
  buildPatchExportBundle,
  sanitizeAdminCss,
  SITE_FILE_MAP,
} from '../lib/siteCodeStudio';

interface ExecutionTraceItem {
  id: string;
  label: string;
  status: 'success' | 'failed' | 'source_required';
  detail?: string;
  at: number;
}

interface HealthCheckItem {
  id: string;
  name: string;
  status: 'pass' | 'warn' | 'fail';
  detail: string;
}

interface AdminEditorEntry {
  id: string;
  role: 'admin' | 'ai';
  text: string;
  thinkingSteps?: string[];
  appliedChanges?: string[];
  sourceCodeRequests?: string[];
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
  'أضف كود CSS حي يخلي الأزرار بتدرج زمردي وإطار متوهج ناعم',
  'أضف باتش كود للملف src/components/ChatPanel.tsx يضيف زر طباعة المحادثة',
  'أضف في ذاكرته العامة إننا منصة متخصصة في الإلكترونيات والبرمجة',
  'أضف زر جديد في الرئيسية باسم ابدأ الدردشة يفتح الدردشة بلون emerald',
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
      text: 'أهلاً يا هندسة! أنا مساعد المدير الصوتي لتعديل وإصلاح الموقع. اتكلم أو اكتب أي تعديل (الأزرار، الاسم، الذاكرة، البرومبت، الألوان، الزوايا، الأقسام، الباقات، أو فحص وإصلاح الأخطاء) وهتشوف خطوات التفكير وسجل التنفيذ الحقيقي هنا خطوة بخطوة.',
      at: Date.now(),
    },
  ]);
  const [isBusy, setIsBusy] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [isScanning, setIsScanning] = useState(false);
  const [interimTranscript, setInterimTranscript] = useState('');
  const [voiceReplyEnabled, setVoiceReplyEnabled] = useState(true);
  const [previousSnapshot, setPreviousSnapshot] = useState<GlobalRobotSettings | null>(null);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [previewTab, setPreviewTab] = useState<'trace' | 'thinking' | 'health' | 'code'>('trace');
  const [lastThinkingSteps, setLastThinkingSteps] = useState<string[]>([]);
  const [executionLog, setExecutionLog] = useState<ExecutionTraceItem[]>([]);
  const [healthChecks, setHealthChecks] = useState<HealthCheckItem[]>([]);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [cssDraft, setCssDraft] = useState('');
  const [fileFilter, setFileFilter] = useState('');

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const recognitionRef = useRef<{ stop?: () => void } | null>(null);
  const endRef = useRef<HTMLDivElement | null>(null);

  const overrides = parseSiteOverrides(globalSettings.siteConfigJson);

  useEffect(() => {
    setCssDraft(overrides.customCss);
  }, [overrides.customCss]);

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

  const copyBrief = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const downloadTextFile = (filename: string, content: string) => {
    try {
      const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch {
      // ignore download errors
    }
  };

  const handleSaveCustomCss = async () => {
    setPreviousSnapshot(globalSettings);
    const clean = sanitizeAdminCss(cssDraft);
    const { nextSettings } = applyAdminSiteEditPatch(globalSettings, {
      setCustomCss: clean,
      summary: clean ? 'حفظ وتطبيق CSS حي من استوديو الأكواد' : 'مسح CSS الحي',
    });
    await onSaveGlobalSettings(nextSettings);
    setExecutionLog((prev) => [
      {
        id: `css_${Date.now()}`,
        label: clean ? 'تم حفظ وتفعيل كود CSS الحي على الموقع بالكامل' : 'تم مسح كود CSS الحي',
        status: 'success' as const,
        at: Date.now(),
      },
      ...prev,
    ].slice(0, 40));
  };

  const handleToggleCustomCss = async () => {
    setPreviousSnapshot(globalSettings);
    const { nextSettings } = applyAdminSiteEditPatch(globalSettings, {
      toggleCustomCss: !overrides.customCssEnabled,
    });
    await onSaveGlobalSettings(nextSettings);
  };

  const handleDeleteCodePatch = async (idOrTitle: string) => {
    setPreviousSnapshot(globalSettings);
    const { nextSettings } = applyAdminSiteEditPatch(globalSettings, {
      removeCodePatchTitle: idOrTitle,
    });
    await onSaveGlobalSettings(nextSettings);
  };

  const runLiveDiagnosticsAndRepair = useCallback(async () => {
    if (!isAdmin || isScanning) return;
    setIsScanning(true);
    setPreviewTab('health');
    const checks: HealthCheckItem[] = [];
    const newLogs: ExecutionTraceItem[] = [];
    const now = Date.now();

    // 1. VITE_GEMINI_API_KEY + Real Models Discovery check
    if (isClientGeminiConfigured()) {
      checks.push({
        id: 'vite_key',
        name: 'مفتاح Gemini المباشر في المتصفح',
        status: 'pass',
        detail: 'مُفعّل وجاهز لتشغيل الصوت والدردشة والكاميرا مباشرة دون اعتماد على /api.',
      });
      const modelsInfo = await getClientDiscoveredModelsSummary(true);
      checks.push({
        id: 'gemini_models',
        name: 'النماذج المفعّلة فعلياً على مفتاحك',
        status: modelsInfo.discoveredCount > 0 ? 'pass' : 'warn',
        detail:
          modelsInfo.discoveredCount > 0
            ? `تم اكتشاف ${modelsInfo.discoveredCount} نموذج. نماذج النص المختارة: ${modelsInfo.textModels.slice(0, 4).join('، ')} · نماذج الصور: ${modelsInfo.imageModels.slice(0, 3).join('، ') || 'غير متاح'}`
            : `تعذر جلب قائمة النماذج من Google (${modelsInfo.error?.slice(0, 90) || 'خطأ غير معروف'}) — يتم استخدام القائمة الافتراضية تلقائياً.`,
      });
    } else {
      checks.push({
        id: 'vite_key',
        name: 'مفتاح Gemini المباشر في المتصفح',
        status: 'fail',
        detail: 'VITE_GEMINI_API_KEY غير مضبوط في بيئة النشر — أضفه في Vercel ثم أعد النشر.',
      });
      newLogs.push({
        id: `log_vite_${now}`,
        label: 'مفتاح VITE_GEMINI_API_KEY مفقود',
        status: 'failed',
        detail: 'لا يمكن حقن متغيرات البيئة من الواجهة؛ أضفه من لوحة Vercel.',
        at: now,
      });
    }

    // 2. Site config JSON integrity & automatic repair
    const { repairedSettings, issuesFound, repairsApplied } = diagnoseAndRepairSiteConfig(globalSettings);
    if (issuesFound.length === 0) {
      checks.push({
        id: 'site_config',
        name: 'سلامة إعدادات الموقع والأزرار والروابط',
        status: 'pass',
        detail: 'جميع الألوان، النصوص، الأزرار، والأقسام سليمة وآمنة بدون روابط ضارة.',
      });
    } else {
      checks.push({
        id: 'site_config',
        name: 'سلامة إعدادات الموقع والأزرار والروابط',
        status: 'warn',
        detail: `تم اكتشاف ${issuesFound.length} مشكلة وإصلاحها تلقائياً: ${issuesFound.join(' · ')}`,
      });
      try {
        setPreviousSnapshot(globalSettings);
        await onSaveGlobalSettings(repairedSettings);
        repairsApplied.forEach((rep, idx) => {
          newLogs.push({
            id: `repair_${now}_${idx}`,
            label: rep,
            status: 'success',
            detail: 'تم الإصلاح التلقائي وحفظه في قاعدة البيانات.',
            at: now,
          });
        });
      } catch (err) {
        newLogs.push({
          id: `repair_fail_${now}`,
          label: 'حفظ الإصلاح التلقائي في قاعدة البيانات',
          status: 'failed',
          detail: err instanceof Error ? err.message : 'تعذر الحفظ.',
          at: now,
        });
      }
    }

    // 3. /api/health server check
    try {
      const res = await fetch('/api/health');
      const health = await safeReadApiJson<{ ok?: boolean; hasGeminiKey?: boolean; isVercel?: boolean }>(
        res,
        'الخادم غير مستجيب.'
      );
      checks.push({
        id: 'api_health',
        name: 'اتصال الخادم (/api/health)',
        status: health.hasGeminiKey ? 'pass' : 'warn',
        detail: health.hasGeminiKey
          ? 'الخادم يعمل ومفتاح الخادم مهيأ بنجاح.'
          : 'الخادم يعمل لكن GEMINI_API_KEY غير مضبوط عليه (تعتمد الوظائف على مفتاح المتصفح المباشر).',
      });
    } catch (err) {
      checks.push({
        id: 'api_health',
        name: 'اتصال الخادم (/api/health)',
        status: 'warn',
        detail: err instanceof Error ? err.message : 'تعذر الوصول إلى مسار /api/health.',
      });
    }

    // 4. Firestore connectivity
    try {
      const snap = await getDoc(doc(db, 'settings', 'globalConfig'));
      checks.push({
        id: 'firestore',
        name: 'قاعدة البيانات (Firestore)',
        status: snap.exists() ? 'pass' : 'warn',
        detail: snap.exists()
          ? 'متصلة بنجاح وبيانات الموقع العامة محفوظة ومتزامنة.'
          : 'متصلة لكن مستند globalConfig لم يُحفظ بعد.',
      });
    } catch (err) {
      checks.push({
        id: 'firestore',
        name: 'قاعدة البيانات (Firestore)',
        status: 'fail',
        detail: err instanceof Error ? err.message : 'تعذر قراءة Firestore.',
      });
    }

    // 5. localStorage health
    try {
      const testKey = '__saadoun_health__';
      localStorage.setItem(testKey, '1');
      localStorage.removeItem(testKey);
      checks.push({
        id: 'local_storage',
        name: 'التخزين المحلي للمتصفح',
        status: 'pass',
        detail: 'يعمل بشكل سليم لحفظ التفضيلات والذاكرة المؤقتة.',
      });
    } catch {
      checks.push({
        id: 'local_storage',
        name: 'التخزين المحلي للمتصفح',
        status: 'warn',
        detail: 'التخزين المحلي ممتلئ أو مقيد في المتصفح الحالي.',
      });
    }

    setHealthChecks(checks);
    setExecutionLog((prev) => [
      {
        id: `scan_${now}`,
        label:
          repairsApplied.length > 0
            ? `فحص وإصلاح تلقائي: تم إصلاح ${repairsApplied.length} مشكلة`
            : 'فحص صحة الموقع مكتمل بدون تلف في الإعدادات',
        status: 'success' as const,
        at: now,
      },
      ...newLogs,
      ...prev,
    ].slice(0, 40));

    setEntries((prev) => [
      ...prev,
      {
        id: `diag_${now}`,
        role: 'ai',
        text:
          repairsApplied.length > 0
            ? `تم فحص الموقع بالكامل وإصلاح ${repairsApplied.length} مشكلة تلقائياً! راجع تبويب «فحص صحة الموقع» للتفاصيل.`
            : 'تم فحص الموقع بالكامل — كل إعدادات الواجهة والأزرار والروابط سليمة. راجع تبويب «فحص صحة الموقع» لرؤية حالة كل خدمة.',
        appliedChanges: repairsApplied,
        at: now,
      },
    ]);
    setIsScanning(false);
  }, [globalSettings, isAdmin, isScanning, onSaveGlobalSettings]);

  const executeInstruction = useCallback(
    async (opts: { instruction?: string; audioBase64?: string; audioMimeType?: string; spoken?: boolean }) => {
      if (!isAdmin) return;
      if (!isClientGeminiConfigured()) {
        const errText =
          'مفتاح VITE_GEMINI_API_KEY غير مضبوط في متغيرات البيئة. أضفه لتفعيل مساعد المدير الصوتي مباشرة من المتصفح.';
        setStatusError(errText);
        setExecutionLog((prev) => [
          { id: `err_${Date.now()}`, label: 'فشل تشغيل المساعد الصوتي', status: 'failed', detail: errText, at: Date.now() },
          ...prev,
        ]);
        return;
      }

      setStatusError(null);
      setIsBusy(true);
      setPreviewTab('thinking');
      setLastThinkingSteps([
        'جاري قراءة طلب المدير وتحليل الصوت أو النص...',
        'مطابقة الطلب مع الحالة الحالية للموقع والأزرار والألوان والذاكرة...',
      ]);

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
            buttonRadiusPx: overrides.buttonRadiusPx,
            cardBlurPx: overrides.cardBlurPx,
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
            customButtons: overrides.customButtons,
            customCssEnabled: overrides.customCssEnabled,
            customCssLength: overrides.customCss.length,
            customCssPreview: overrides.customCss.slice(0, 1200),
            codePatchesSummary: overrides.codePatches.map((p) => ({
              filePath: p.filePath,
              operation: p.operation,
              title: p.title,
            })),
          },
        };

        const aiResult = await runAdminSiteEditorClient({
          instruction: opts.instruction,
          audioBase64: opts.audioBase64,
          audioMimeType: opts.audioMimeType,
          currentSnapshotJson: JSON.stringify(snapshot),
        });

        const steps =
          aiResult.thinkingSteps.length > 0
            ? aiResult.thinkingSteps
            : ['تم تحليل طلب المدير ومطابقته مع إعدادات الموقع الحية.'];
        setLastThinkingSteps(steps);

        if (aiResult.transcript && !opts.instruction) {
          setEntries((prev) =>
            prev.map((e) => (e.id === userEntryId ? { ...e, text: `🎙️ ${aiResult.transcript}` } : e))
          );
        }

        const patch = (aiResult.patch || {}) as AdminSiteEditPayload;
        const { nextSettings, appliedChanges } = applyAdminSiteEditPatch(globalSettings, patch);
        const now = Date.now();
        const traceUpdates: ExecutionTraceItem[] = [];

        if (appliedChanges.length > 0) {
          setPreviousSnapshot(globalSettings);
          await onSaveGlobalSettings(nextSettings);
          appliedChanges.forEach((change, idx) => {
            traceUpdates.push({
              id: `ok_${now}_${idx}`,
              label: change,
              status: 'success',
              detail: 'تم التطبيق فوراً وحُفظ لجميع المستخدمين.',
              at: now,
            });
          });
        }

        if (aiResult.sourceCodeRequests.length > 0) {
          aiResult.sourceCodeRequests.forEach((req, idx) => {
            traceUpdates.push({
              id: `src_${now}_${idx}`,
              label: req,
              status: 'source_required',
              detail: 'تعديل الكود المصدري أو إعادة بناء حزمة Vercel غير متاح من داخل المتصفح — يمكنك نسخ هذا الطلب وتنفيذه في المشروع.',
              at: now,
            });
          });
        }

        if (traceUpdates.length === 0) {
          traceUpdates.push({
            id: `info_${now}`,
            label: 'لم يلزم تغيير في إعدادات الموقع',
            status: 'success',
            detail: aiResult.reply,
            at: now,
          });
        }

        setExecutionLog((prev) => [...traceUpdates, ...prev].slice(0, 40));
        setPreviewTab('trace');

        setEntries((prev) => [
          ...prev,
          {
            id: `a_${now}`,
            role: 'ai',
            text: aiResult.reply,
            thinkingSteps: steps,
            appliedChanges,
            sourceCodeRequests: aiResult.sourceCodeRequests,
            at: now,
          },
        ]);

        if (opts.spoken && voiceReplyEnabled) {
          speakArabicFeedback(aiResult.reply);
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'تعذر تنفيذ أمر التعديل حالياً.';
        setStatusError(msg);
        setExecutionLog((prev) => [
          {
            id: `fail_${Date.now()}`,
            label: `فشل تنفيذ: ${userLabel.slice(0, 60)}`,
            status: 'failed' as const,
            detail: msg,
            at: Date.now(),
          },
          ...prev,
        ].slice(0, 40));
        setPreviewTab('trace');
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

      const SpeechRec =
        (window as unknown as {
          SpeechRecognition?: new () => { lang: string; interimResults: boolean; continuous: boolean; onresult: ((e: { results: ArrayLike<{ 0: { transcript: string } }> }) => void) | null; start: () => void; stop: () => void };
          webkitSpeechRecognition?: new () => { lang: string; interimResults: boolean; continuous: boolean; onresult: ((e: { results: ArrayLike<{ 0: { transcript: string } }> }) => void) | null; start: () => void; stop: () => void };
        }).SpeechRecognition ||
        (window as unknown as {
          webkitSpeechRecognition?: new () => { lang: string; interimResults: boolean; continuous: boolean; onresult: ((e: { results: ArrayLike<{ 0: { transcript: string } }> }) => void) | null; start: () => void; stop: () => void };
        }).webkitSpeechRecognition;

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
    const now = Date.now();
    setExecutionLog((prev) => [
      { id: `undo_${now}`, label: 'تم التراجع واستعادة الحالة السابقة للموقع', status: 'success', at: now },
      ...prev,
    ]);
    setEntries((prev) => [
      ...prev,
      {
        id: `undo_${now}`,
        role: 'ai',
        text: 'تم التراجع عن آخر تعديل وإرجاع الحالة السابقة للموقع بنجاح.',
        at: now,
      },
    ]);
  };

  const handleQuickDeleteMemory = async (note: string) => {
    const { nextSettings } = applyAdminSiteEditPatch(globalSettings, { removeGlobalMemoryNote: note });
    setPreviousSnapshot(globalSettings);
    await onSaveGlobalSettings(nextSettings);
  };

  const handleQuickDeleteSection = async (title: string) => {
    const { nextSettings } = applyAdminSiteEditPatch(globalSettings, { removeCustomSectionTitle: title });
    setPreviousSnapshot(globalSettings);
    await onSaveGlobalSettings(nextSettings);
  };

  const handleQuickDeleteButton = async (label: string) => {
    const { nextSettings } = applyAdminSiteEditPatch(globalSettings, { removeCustomButtonLabel: label });
    setPreviousSnapshot(globalSettings);
    await onSaveGlobalSettings(nextSettings);
  };

  if (!isAdmin) return null;

  const successCount = executionLog.filter((i) => i.status === 'success').length;
  const failCount = executionLog.filter((i) => i.status === 'failed').length;
  const sourceCount = executionLog.filter((i) => i.status === 'source_required').length;

  return (
    <div className={compact ? 'h-[min(640px,84dvh)] w-full max-w-2xl' : 'grid grid-cols-1 xl:grid-cols-[1.25fr_0.95fr] gap-4'}>
      {/* LEFT / MAIN: Voice & Text Admin Command Console */}
      <div
        className={`glass-panel rounded-3xl flex flex-col overflow-hidden ${
          compact ? 'h-full shadow-2xl border border-sky-400/25' : 'min-h-[600px]'
        }`}
      >
        {/* Header */}
        <div className="px-4 sm:px-5 py-3.5 border-b border-white/[0.08] flex flex-wrap items-center justify-between gap-2 bg-sky-500/10">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-2xl bg-sky-400/20 border border-sky-400/35 flex items-center justify-center text-sky-300 shrink-0">
              <Wand2 className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-bold text-slate-100 truncate">
                مساعد المدير الصوتي لتعديل وإصلاح الموقع
              </h3>
              <p className="text-[11px] text-sky-200/80 truncate">
                حصري للمدير · يعدل الأزرار والاسم والذاكرة والألوان والأقسام ويُصلح الإعدادات فوراً
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              disabled={isScanning}
              onClick={() => void runLiveDiagnosticsAndRepair()}
              className="rounded-xl bg-emerald-500/20 border border-emerald-400/35 px-3 py-1.5 text-[11px] font-bold text-emerald-200 hover:bg-emerald-500/30 flex items-center gap-1.5 min-h-[34px] disabled:opacity-50"
            >
              {isScanning ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Wrench className="w-3.5 h-3.5" />}
              <span>فحص وإصلاح تلقائي</span>
            </button>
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

        {/* Active Site Overrides Quick Chips */}
        {!compact &&
          (overrides.globalMemoryNotes.length > 0 ||
            overrides.customSections.length > 0 ||
            overrides.customButtons.length > 0) && (
            <div className="px-4 sm:px-5 py-3 border-b border-white/[0.06] grid grid-cols-1 md:grid-cols-3 gap-2.5 bg-white/[0.02]">
              {overrides.globalMemoryNotes.length > 0 && (
                <div className="space-y-1">
                  <div className="flex items-center gap-1 text-[11px] font-bold text-sky-300">
                    <Brain className="w-3.5 h-3.5" />
                    <span>الذاكرة العامة ({overrides.globalMemoryNotes.length})</span>
                  </div>
                  <div className="space-y-1 max-h-20 overflow-y-auto">
                    {overrides.globalMemoryNotes.map((note) => (
                      <div key={note} className="flex items-center justify-between gap-1.5 text-[11px] bg-white/[0.04] rounded-lg px-2 py-1 text-slate-200">
                        <span className="truncate">{note}</span>
                        <button type="button" onClick={() => void handleQuickDeleteMemory(note)} className="text-slate-400 hover:text-red-300 shrink-0" aria-label="حذف">
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {overrides.customButtons.length > 0 && (
                <div className="space-y-1">
                  <div className="flex items-center gap-1 text-[11px] font-bold text-amber-300">
                    <MousePointerClick className="w-3.5 h-3.5" />
                    <span>الأزرار المخصصة ({overrides.customButtons.length})</span>
                  </div>
                  <div className="space-y-1 max-h-20 overflow-y-auto">
                    {overrides.customButtons.map((btn) => (
                      <div key={btn.id} className="flex items-center justify-between gap-1.5 text-[11px] bg-white/[0.04] rounded-lg px-2 py-1 text-slate-200">
                        <span className="truncate">
                          <strong>{btn.label}</strong> ({btn.placement})
                        </span>
                        <button type="button" onClick={() => void handleQuickDeleteButton(btn.label)} className="text-slate-400 hover:text-red-300 shrink-0" aria-label="حذف الزر">
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {overrides.customSections.length > 0 && (
                <div className="space-y-1">
                  <div className="flex items-center gap-1 text-[11px] font-bold text-emerald-300">
                    <LayoutGrid className="w-3.5 h-3.5" />
                    <span>الأقسام المضافة ({overrides.customSections.length})</span>
                  </div>
                  <div className="space-y-1 max-h-20 overflow-y-auto">
                    {overrides.customSections.map((sec) => (
                      <div key={sec.id} className="flex items-center justify-between gap-1.5 text-[11px] bg-white/[0.04] rounded-lg px-2 py-1 text-slate-200">
                        <span className="truncate">
                          <strong>{sec.title}</strong> ({sec.placement})
                        </span>
                        <button type="button" onClick={() => void handleQuickDeleteSection(sec.title)} className="text-slate-400 hover:text-red-300 shrink-0" aria-label="حذف القسم">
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
            <div key={entry.id} className={`flex ${entry.role === 'admin' ? 'justify-start' : 'justify-end'}`}>
              <div
                className={`max-w-[90%] rounded-2xl px-4 py-3 text-xs sm:text-sm leading-relaxed space-y-2 ${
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
                        <span>نجح: {change}</span>
                      </div>
                    ))}
                  </div>
                )}

                {entry.sourceCodeRequests && entry.sourceCodeRequests.length > 0 && (
                  <div className="pt-2 border-t border-amber-400/20 space-y-1.5">
                    {entry.sourceCodeRequests.map((req, idx) => (
                      <div key={idx} className="rounded-xl bg-amber-500/10 border border-amber-400/25 px-3 py-2 text-[11px] text-amber-200 space-y-1">
                        <div className="flex items-center gap-1.5 font-bold">
                          <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                          <span>يتطلب تعديل كود مصدري (خارج إعدادات التشغيل الحية)</span>
                        </div>
                        <p className="text-amber-100/90 leading-relaxed">{req}</p>
                        <button
                          type="button"
                          onClick={() => void copyBrief(`${entry.id}_${idx}`, req)}
                          className="inline-flex items-center gap-1 text-[10px] font-bold text-amber-300 hover:text-white pt-0.5"
                        >
                          {copiedId === `${entry.id}_${idx}` ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                          <span>{copiedId === `${entry.id}_${idx}` ? 'تم النسخ' : 'نسخ طلب التعديل البرمجي'}</span>
                        </button>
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
                <span>جاري التفكير وتنفيذ التعديلات على الموقع...</span>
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
            className={`shrink-0 rounded-2xl px-4 min-h-[46px] flex items-center gap-1.5 text-xs font-bold transition-all disabled:opacity-50 ${
              isRecording
                ? 'bg-red-500 text-white animate-pulse'
                : 'bg-sky-500/25 border border-sky-400/40 text-sky-100 hover:bg-sky-500/35'
            }`}
          >
            {isRecording ? <Square className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
            <span>{isRecording ? 'نفّذ الآن' : 'تحدث'}</span>
          </button>

          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            disabled={isBusy || isRecording}
            placeholder="اشرح التعديل أو الخطأ المطلوب إصلاحه..."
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

      {/* RIGHT: Live Thinking, Diagnostics & Execution Preview Screen */}
      {!compact && (
        <div className="glass-panel rounded-3xl flex flex-col overflow-hidden min-h-[600px]">
          <div className="px-4 py-3.5 border-b border-white/[0.08] bg-white/[0.02] space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Activity className="w-4 h-4 text-emerald-300" />
                <h4 className="text-sm font-bold text-slate-100">شاشة المعاينة والتفكير وسجل التنفيذ</h4>
              </div>
              <div className="flex items-center gap-1.5 text-[10px] font-bold tabular-nums">
                <span className="rounded-lg bg-emerald-500/15 text-emerald-300 px-2 py-0.5">نجح {successCount}</span>
                {failCount > 0 && <span className="rounded-lg bg-red-500/15 text-red-300 px-2 py-0.5">فشل {failCount}</span>}
                {sourceCount > 0 && <span className="rounded-lg bg-amber-500/15 text-amber-300 px-2 py-0.5">كود {sourceCount}</span>}
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
              {[
                { id: 'trace' as const, label: 'السجل', icon: ListChecks },
                { id: 'thinking' as const, label: 'التفكير', icon: Brain },
                { id: 'code' as const, label: `الأكواد (${overrides.codePatches.length})`, icon: Code2 },
                { id: 'health' as const, label: 'الفحص', icon: ShieldCheck },
              ].map((t) => {
                const Icon = t.icon;
                const active = previewTab === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setPreviewTab(t.id)}
                    className={`flex items-center justify-center gap-1 rounded-xl py-2 px-1.5 text-[11px] font-bold transition-colors ${
                      active ? 'bg-sky-400 text-slate-950' : 'glass-button text-slate-300 hover:text-white'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">{t.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex-1 overflow-y-auto p-4 space-y-2.5">
            {previewTab === 'trace' && (
              executionLog.length === 0 ? (
                <div className="text-center py-14 space-y-2">
                  <ListChecks className="w-8 h-8 text-slate-500 mx-auto" />
                  <p className="text-xs text-slate-400">
                    لا توجد عمليات تنفيذ بعد. أعطِ أمراً صوتياً أو اضغط «فحص وإصلاح تلقائي» لتظهر كل خطوة وحالتها هنا.
                  </p>
                </div>
              ) : (
                executionLog.map((item) => (
                  <div
                    key={item.id}
                    className={`rounded-2xl p-3.5 border space-y-1.5 ${
                      item.status === 'success'
                        ? 'bg-emerald-500/10 border-emerald-400/25'
                        : item.status === 'failed'
                          ? 'bg-red-500/10 border-red-400/25'
                          : 'bg-amber-500/10 border-amber-400/25'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-1.5 text-xs font-bold">
                        {item.status === 'success' ? (
                          <CheckCircle2 className="w-4 h-4 text-emerald-300 shrink-0" />
                        ) : item.status === 'failed' ? (
                          <AlertCircle className="w-4 h-4 text-red-300 shrink-0" />
                        ) : (
                          <AlertTriangle className="w-4 h-4 text-amber-300 shrink-0" />
                        )}
                        <span className="text-slate-100">{item.label}</span>
                      </div>
                      <span
                        className={`text-[10px] font-bold px-2 py-0.5 rounded-lg shrink-0 ${
                          item.status === 'success'
                            ? 'bg-emerald-500/20 text-emerald-200'
                            : item.status === 'failed'
                              ? 'bg-red-500/20 text-red-200'
                              : 'bg-amber-500/20 text-amber-200'
                        }`}
                      >
                        {item.status === 'success' ? 'نجح' : item.status === 'failed' ? 'فشل' : 'يتطلب كود'}
                      </span>
                    </div>
                    {item.detail && <p className="text-[11px] text-slate-300 leading-relaxed">{item.detail}</p>}
                    <div className="flex items-center justify-between pt-0.5">
                      <span className="text-[10px] text-slate-400 tabular-nums">
                        {new Date(item.at).toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
                      </span>
                      {item.status === 'source_required' && (
                        <button
                          type="button"
                          onClick={() => void copyBrief(item.id, item.label)}
                          className="inline-flex items-center gap-1 text-[10px] font-bold text-amber-300 hover:text-white"
                        >
                          {copiedId === item.id ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                          <span>{copiedId === item.id ? 'تم النسخ' : 'نسخ'}</span>
                        </button>
                      )}
                    </div>
                  </div>
                ))
              )
            )}

            {previewTab === 'thinking' && (
              lastThinkingSteps.length === 0 ? (
                <div className="text-center py-14 space-y-2">
                  <Brain className="w-8 h-8 text-slate-500 mx-auto" />
                  <p className="text-xs text-slate-400">
                    ستظهر هنا خطوات تفكير وتخطيط الذكاء الاصطناعي أثناء تنفيذ كل أمر.
                  </p>
                </div>
              ) : (
                <div className="space-y-2.5">
                  {lastThinkingSteps.map((step, idx) => (
                    <div key={idx} className="glass-surface rounded-2xl p-3.5 flex items-start gap-2.5 border border-sky-400/20">
                      <span className="w-6 h-6 rounded-lg bg-sky-500/20 text-sky-300 text-[11px] font-extrabold flex items-center justify-center shrink-0 tabular-nums">
                        {idx + 1}
                      </span>
                      <p className="text-xs text-slate-200 leading-relaxed pt-0.5">{step}</p>
                    </div>
                  ))}
                  {isBusy && (
                    <div className="flex items-center gap-2 text-xs text-sky-300 px-2 pt-1">
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>جاري إكمال التحليل وتطبيق التغييرات...</span>
                    </div>
                  )}
                </div>
              )
            )}

            {previewTab === 'health' && (
              healthChecks.length === 0 ? (
                <div className="text-center py-12 space-y-3">
                  <ShieldCheck className="w-9 h-9 text-emerald-400/70 mx-auto" />
                  <p className="text-xs text-slate-300">
                    اضغط الزر بالأسفل لفحص المفاتيح، قاعدة البيانات، الخادم، وسلامة جميع الأزرار والروابط مع إصلاح تلقائي لأي تلف في الإعدادات.
                  </p>
                  <button
                    type="button"
                    disabled={isScanning}
                    onClick={() => void runLiveDiagnosticsAndRepair()}
                    className="inline-flex items-center gap-2 rounded-2xl bg-emerald-400 text-slate-950 font-bold px-5 py-2.5 text-xs hover:bg-emerald-300 disabled:opacity-50"
                  >
                    {isScanning ? <Loader2 className="w-4 h-4 animate-spin" /> : <Wrench className="w-4 h-4" />}
                    <span>تشغيل الفحص والإصلاح الآن</span>
                  </button>
                </div>
              ) : (
                healthChecks.map((hc) => (
                  <div
                    key={hc.id}
                    className={`rounded-2xl p-3.5 border space-y-1 ${
                      hc.status === 'pass'
                        ? 'bg-emerald-500/10 border-emerald-400/25'
                        : hc.status === 'fail'
                          ? 'bg-red-500/10 border-red-400/25'
                          : 'bg-amber-500/10 border-amber-400/25'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 text-xs font-bold">
                      <span className="text-slate-100">{hc.name}</span>
                      <span
                        className={`text-[10px] px-2 py-0.5 rounded-lg ${
                          hc.status === 'pass'
                            ? 'bg-emerald-500/20 text-emerald-200'
                            : hc.status === 'fail'
                              ? 'bg-red-500/20 text-red-200'
                              : 'bg-amber-500/20 text-amber-200'
                        }`}
                      >
                        {hc.status === 'pass' ? 'سليم' : hc.status === 'fail' ? 'خطأ' : 'تحذير'}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-300 leading-relaxed">{hc.detail}</p>
                  </div>
                ))
              )
            )}
            {previewTab === 'code' && (
              <div className="space-y-4">
                {/* Live CSS Injector */}
                <div className="rounded-2xl border border-sky-400/25 bg-sky-500/[0.06] p-3.5 space-y-2.5">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div className="flex items-center gap-1.5 text-xs font-bold text-sky-200">
                      <Code2 className="w-4 h-4 shrink-0" />
                      <span>CSS الحي (يُطبّق فوراً على الموقع بالكامل)</span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => void handleToggleCustomCss()}
                        className={`rounded-lg px-2 py-1 text-[10px] font-bold flex items-center gap-1 ${
                          overrides.customCssEnabled
                            ? 'bg-emerald-500/20 text-emerald-200'
                            : 'bg-slate-500/20 text-slate-300'
                        }`}
                      >
                        {overrides.customCssEnabled ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3" />}
                        <span>{overrides.customCssEnabled ? 'مفعّل' : 'متوقف'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleSaveCustomCss()}
                        className="rounded-lg bg-sky-400 text-slate-950 px-2.5 py-1 text-[10px] font-bold hover:bg-sky-300"
                      >
                        حفظ وتطبيق
                      </button>
                    </div>
                  </div>
                  <textarea
                    value={cssDraft}
                    onChange={(e) => setCssDraft(e.target.value)}
                    dir="ltr"
                    rows={5}
                    placeholder="/* مثال: تعديل ألوان أو أزرار أو مسافات الموقع فوراً */\nbutton { transition: transform 0.2s ease; }"
                    className="w-full rounded-xl bg-slate-950/75 border border-white/10 p-2.5 font-mono text-[11px] text-sky-100 placeholder:text-slate-500 focus:outline-none focus:border-sky-400/60"
                  />
                </div>

                {/* Generated Root File Code Patches */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 text-xs font-bold text-amber-200">
                      <FileCode2 className="w-4 h-4 shrink-0" />
                      <span>باتشات ملفات المشروع ({overrides.codePatches.length})</span>
                    </div>
                    {(overrides.codePatches.length > 0 || overrides.customCss.trim()) && (
                      <button
                        type="button"
                        onClick={() =>
                          downloadTextFile(
                            'saadoun-site-patches.md',
                            buildPatchExportBundle(overrides.codePatches, overrides.customCss)
                          )
                        }
                        className="glass-button rounded-lg px-2 py-1 text-[10px] font-bold text-slate-200 flex items-center gap-1 hover:text-white"
                      >
                        <Download className="w-3 h-3" />
                        <span>تصدير الكل</span>
                      </button>
                    )}
                  </div>

                  {overrides.codePatches.length === 0 ? (
                    <p className="text-[11px] text-slate-400 rounded-xl border border-white/[0.08] bg-white/[0.02] p-3">
                      اطلب من المساعد الصوتي أو النصي تعديل أي ملف (مثلاً: «عدّل src/components/ChatPanel.tsx عشان يضيف...») وسيُنشئ الباتش الكامل هنا جاهزاً للنسخ أو التحميل.
                    </p>
                  ) : (
                    overrides.codePatches.map((patch) => (
                      <div key={patch.id} className="rounded-2xl border border-amber-400/25 bg-slate-950/60 p-3 space-y-2">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span
                                className={`text-[10px] font-bold px-1.5 py-0.5 rounded-md ${
                                  patch.operation === 'add'
                                    ? 'bg-emerald-500/20 text-emerald-200'
                                    : patch.operation === 'remove'
                                      ? 'bg-red-500/20 text-red-200'
                                      : 'bg-amber-500/20 text-amber-200'
                                }`}
                              >
                                {patch.operation === 'add' ? 'إضافة' : patch.operation === 'remove' ? 'حذف' : 'تعديل'}
                              </span>
                              <code className="text-[10px] text-sky-300 font-mono truncate" dir="ltr">
                                {patch.filePath}
                              </code>
                            </div>
                            <p className="text-xs font-bold text-slate-100 mt-1">{patch.title}</p>
                            {patch.description && (
                              <p className="text-[11px] text-slate-400 leading-relaxed">{patch.description}</p>
                            )}
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => void copyBrief(patch.id, patch.code)}
                              title="نسخ الكود"
                              className="glass-button rounded-lg p-1.5 text-slate-300 hover:text-white"
                            >
                              {copiedId === patch.id ? <Check className="w-3.5 h-3.5 text-emerald-300" /> : <Copy className="w-3.5 h-3.5" />}
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                downloadTextFile(
                                  patch.filePath.split('/').pop() || `${patch.id}.${patch.language}`,
                                  patch.code
                                )
                              }
                              title="تحميل الملف"
                              className="glass-button rounded-lg p-1.5 text-slate-300 hover:text-white"
                            >
                              <Download className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleDeleteCodePatch(patch.id)}
                              title="حذف الباتش"
                              className="glass-button rounded-lg p-1.5 text-slate-400 hover:text-red-300"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                        <pre
                          dir="ltr"
                          className="max-h-40 overflow-auto rounded-xl bg-black/50 border border-white/[0.08] p-2.5 text-[10.5px] font-mono text-slate-200 leading-relaxed"
                        >
                          <code>{patch.code}</code>
                        </pre>
                      </div>
                    ))
                  )}
                </div>

                {/* Real Project File Map Browser */}
                <div className="space-y-2 pt-1">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-slate-200">
                    <FolderOpen className="w-4 h-4 text-sky-300 shrink-0" />
                    <span>خريطة ملفات الموقع ({SITE_FILE_MAP.length})</span>
                  </div>
                  <input
                    type="text"
                    value={fileFilter}
                    onChange={(e) => setFileFilter(e.target.value)}
                    placeholder="ابحث باسم ملف أو وظيفته..."
                    className="w-full rounded-xl bg-white/[0.05] border border-white/[0.1] px-3 py-1.5 text-[11px] text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-sky-400/50"
                  />
                  <div className="space-y-1 max-h-56 overflow-y-auto pr-0.5">
                    {SITE_FILE_MAP.filter((f) => {
                      const q = fileFilter.trim().toLowerCase();
                      if (!q) return true;
                      return f.path.toLowerCase().includes(q) || f.role.toLowerCase().includes(q);
                    }).map((f) => (
                      <button
                        key={f.path}
                        type="button"
                        onClick={() => setInput(`عدّل الملف ${f.path} عشان `)}
                        className="w-full text-right rounded-xl bg-white/[0.03] hover:bg-white/[0.07] border border-white/[0.06] px-2.5 py-2 transition-colors flex flex-col gap-0.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <code className="text-[11px] font-mono text-sky-300 truncate" dir="ltr">
                            {f.path}
                          </code>
                          <span className="text-[9px] font-bold text-slate-400 shrink-0">{f.category}</span>
                        </div>
                        <span className="text-[10.5px] text-slate-400 line-clamp-1">{f.role}</span>
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>

          <div className="px-4 py-3 border-t border-white/[0.08] bg-slate-950/30 text-[11px] text-slate-400 leading-relaxed">
            ملاحظة أمانة: إعدادات الموقع وCSS الحي والأزرار والذاكرة تُطبّق فوراً على كل المستخدمين. أما ملفات السورس (<code className="text-amber-300">.tsx/.ts</code>) فلا يمكن للمتصفح الكتابة عليها مباشرة فوق Vercel؛ لذا يولّد لك المساعد الباتش الكامل داخل تبويب <strong className="text-sky-300">الأكواد</strong> لنسخه أو تحميله ورفعه.
          </div>
        </div>
      )}
    </div>
  );
};
