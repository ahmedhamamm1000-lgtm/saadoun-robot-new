import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  Copy,
  RefreshCw,
  Trash2,
  Plus,
  Smartphone,
  Terminal,
  ShieldCheck,
  Database,
  Loader2,
} from 'lucide-react';
import { DiagnosticResult, LocalCommand, SyncQueueItem } from '../types';
import { ACTION_LABELS, BUILTIN_COMMANDS } from '../lib/commands';
import { isIndexedDbSupported } from '../lib/indexedDb';
import { safeReadApiJson } from '../lib/geminiHelpers';
import { ConfirmDialog } from './ConfirmDialog';

interface DiagnosticsPanelProps {
  serverReady: boolean | null;
  firestoreStatus: 'ok' | 'pending' | 'error';
  syncQueue: SyncQueueItem[];
  customCommands: LocalCommand[];
  onAddCommand: (phrase: string, action: LocalCommand['action'], reply?: string) => void;
  onDeleteCommand: (id: string) => void;
  onRetrySync: () => void;
  isDocumentPiPSupported: boolean;
  isVideoPiPSupported: boolean;
  recentErrors: string[];
  activeSttLabel: string;
  activeTtsLabel: string;
}

interface HealthInfo {
  ok: boolean;
  geminiReady: boolean;
  keyStorage: string;
  platform: string;
  database: string;
  chatModel: string;
  liveModel: string;
  ttsModel: string;
  sttModel: string;
  timestamp: string;
}

function getStatusIcon(status: DiagnosticResult['status']) {
  if (status === 'pass') return <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" aria-hidden="true" />;
  if (status === 'fail') return <XCircle className="w-4 h-4 text-red-400 shrink-0" aria-hidden="true" />;
  if (status === 'warn') return <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" aria-hidden="true" />;
  return <Activity className="w-4 h-4 text-slate-400 shrink-0" aria-hidden="true" />;
}

function getStatusText(status: DiagnosticResult['status']) {
  if (status === 'pass') return 'ناجح';
  if (status === 'fail') return 'فشل';
  if (status === 'warn') return 'تحذير';
  return 'غير مختبر';
}

export const DiagnosticsPanel: React.FC<DiagnosticsPanelProps> = ({
  serverReady,
  firestoreStatus,
  syncQueue,
  customCommands,
  onAddCommand,
  onDeleteCommand,
  onRetrySync,
  isDocumentPiPSupported,
  isVideoPiPSupported,
  recentErrors,
  activeSttLabel,
  activeTtsLabel,
}) => {
  const [results, setResults] = useState<DiagnosticResult[]>([]);
  const [healthInfo, setHealthInfo] = useState<HealthInfo | null>(null);
  const [runningLocal, setRunningLocal] = useState(false);
  const [runningLive, setRunningLive] = useState(false);
  const [copied, setCopied] = useState(false);
  const [liveConfirmTarget, setLiveConfirmTarget] = useState<'chat' | 'tts' | null>(null);
  const [deviceInfo, setDeviceInfo] = useState<Array<{ label: string; value: string }>>([]);

  // Custom command form
  const [newPhrase, setNewPhrase] = useState('');
  const [newAction, setNewAction] = useState<LocalCommand['action']>('custom_reply');
  const [newReply, setNewReply] = useState('');

  const loadDeviceInfo = useCallback(async () => {
    const info: Array<{ label: string; value: string }> = [
      { label: 'اللغة', value: navigator.language || 'غير معروف' },
      { label: 'حجم الشاشة', value: `${window.screen.width}×${window.screen.height}` },
      { label: 'نافذة العرض الحالية', value: `${window.innerWidth}×${window.innerHeight}` },
      { label: 'حالة الاتصال', value: navigator.onLine ? 'متصل بالإنترنت' : 'غير متصل' },
      { label: 'النظام التقريبي', value: navigator.platform || 'غير متاح' },
    ];
    const navConn = (navigator as Navigator & { connection?: { effectiveType?: string; downlink?: number } }).connection;
    if (navConn?.effectiveType) {
      info.push({
        label: 'الشبكة التقريبية',
        value: `${navConn.effectiveType}${navConn.downlink ? ` (${navConn.downlink} Mbps)` : ''}`,
      });
    }
    try {
      const navBat = navigator as Navigator & { getBattery?: () => Promise<{ level: number; charging: boolean }> };
      if (typeof navBat.getBattery === 'function') {
        const bat = await navBat.getBattery();
        info.push({
          label: 'البطارية (إن سمح المتصفح)',
          value: `${Math.round(bat.level * 100)}% ${bat.charging ? '(يشحن)' : ''}`,
        });
      }
    } catch {
      // Browser does not expose battery API
    }
    setDeviceInfo(info);
  }, []);

  const runLocalChecks = useCallback(async () => {
    setRunningLocal(true);
    const nowIso = new Date().toLocaleTimeString('ar-EG');
    const checks: DiagnosticResult[] = [];

    // 1. Server health (local endpoint, no quota cost)
    const start = Date.now();
    try {
      const res = await fetch('/api/health');
      const data = await safeReadApiJson<HealthInfo>(res, 'تعذر قراءة حالة الخادم.');
      setHealthInfo(data);
      checks.push({
        id: 'local_health',
        name: 'اتصال الخادم وجاهزية Google Env',
        scope: 'local',
        status: res.ok && data.ok ? (data.geminiReady ? 'pass' : 'warn') : 'fail',
        timestamp: nowIso,
        latencyMs: Date.now() - start,
        cause: data.geminiReady
          ? 'الخادم يعمل ومفتاح GEMINI_API_KEY مضبوط على الخادم (غير مرئي للمتصفح).'
          : 'الخادم يعمل لكن GEMINI_API_KEY غير متوفر في بيئة الخادم.',
        suggestion: data.geminiReady ? 'يمكنك اختبار الاتصال الحي عند الحاجة.' : 'أضف المفتاح في Settings > Secrets على المنصة.',
      });
    } catch {
      checks.push({
        id: 'local_health',
        name: 'اتصال الخادم',
        scope: 'local',
        status: 'fail',
        timestamp: nowIso,
        cause: 'تعذر الوصول إلى نقطة /api/health.',
        suggestion: 'تحقق من اتصال الإنترنت أو تشغيل الخادم.',
      });
    }

    // 2. Firestore status
    checks.push({
      id: 'local_firestore',
      name: 'قاعدة البيانات السحابية (Firestore)',
      scope: 'local',
      status: firestoreStatus === 'ok' ? 'pass' : firestoreStatus === 'pending' ? 'warn' : 'fail',
      timestamp: nowIso,
      cause:
        firestoreStatus === 'ok'
          ? 'الاتصال بـ Firebase Firestore جاهز.'
          : firestoreStatus === 'pending'
            ? 'لم يُؤكَّد الاتصال بعد.'
            : 'تعذر الوصول إلى Firestore حالياً (قد يعمل التخزين المحلي مؤقتاً).',
      suggestion: firestoreStatus === 'ok' ? 'مراجعة قواعد الأمان firestore.rules قبل المشاركة العامة.' : 'تأكد من الاتصال بالإنترنت وإعدادات Firebase.',
    });

    // 3. IndexedDB & Service Worker
    const idbOk = isIndexedDbSupported();
    checks.push({
      id: 'local_idb',
      name: 'التخزين المحلي (IndexedDB)',
      scope: 'local',
      status: idbOk ? 'pass' : 'warn',
      timestamp: nowIso,
      cause: idbOk ? 'المتصفح يدعم IndexedDB للعمل دون اتصال وقائمة المزامنة.' : 'المتصفح لا يدعم IndexedDB.',
      suggestion: idbOk ? 'لا يوجد إجراء مطلوب.' : 'استخدم متصفحاً حديثاً لتفعيل الحفظ المحلي الكامل.',
    });

    const swOk = 'serviceWorker' in navigator;
    checks.push({
      id: 'local_sw',
      name: 'دعم PWA و Service Worker',
      scope: 'local',
      status: swOk ? 'pass' : 'warn',
      timestamp: nowIso,
      cause: swOk ? 'الخدمة مدعومة وتعمل بإصدار كاش محدد.' : 'Service Worker غير متاح في هذا المتصفح.',
      suggestion: swOk ? 'يمكنك تثبيت التطبيق عبر زر التثبيت.' : 'تأكد من فتح الرابط عبر HTTPS أو متصفح حديث.',
    });

    // 4. Web Speech STT / TTS support
    const w = window as unknown as { SpeechRecognition?: unknown; webkitSpeechRecognition?: unknown };
    const webSpeechStt = Boolean(w.SpeechRecognition || w.webkitSpeechRecognition);
    const webSpeechTts = 'speechSynthesis' in window;
    checks.push({
      id: 'local_speech',
      name: 'دعم الصوت المحلي بالمتصفح (Web Speech)',
      scope: 'local',
      status: webSpeechStt && webSpeechTts ? 'pass' : 'warn',
      timestamp: nowIso,
      cause: `التفريغ المحلي (STT): ${webSpeechStt ? 'مدعوم' : 'غير مدعوم'} · النطق المحلي (TTS): ${webSpeechTts ? 'مدعوم' : 'غير مدعوم'}.`,
      suggestion: webSpeechStt ? 'يعمل محلياً دون إرسال صوت للسحابة.' : 'استخدم Chrome/Edge أو اختر Google STT بعد الموافقة الصريحة.',
    });

    // 5. PiP support
    checks.push({
      id: 'local_pip',
      name: 'صورة داخل صورة (PiP)',
      scope: 'local',
      status: isDocumentPiPSupported ? 'pass' : isVideoPiPSupported ? 'warn' : 'skipped',
      timestamp: nowIso,
      cause: isDocumentPiPSupported
        ? 'يدعم المتصفح Document PiP.'
        : isVideoPiPSupported
          ? 'يدعم Video PiP فقط وليس نافذة الوجه التفاعلية.'
          : 'غير مدعوم في هذا المتصفح.',
      suggestion: 'لا يمكن لأي موقع إجبار نافذة عائمة فوق تطبيقات أخرى بعد إغلاق المتصفح.',
    });

    // 6. Permissions query (read-only, never prompts user!)
    if (navigator.permissions?.query) {
      for (const perm of [
        { name: 'microphone' as PermissionName, label: 'إذن الميكروفون' },
        { name: 'camera' as PermissionName, label: 'إذن الكاميرا' },
      ]) {
        try {
          const status = await navigator.permissions.query({ name: perm.name });
          checks.push({
            id: `local_perm_${perm.name}`,
            name: perm.label,
            scope: 'local',
            status: status.state === 'granted' ? 'pass' : status.state === 'denied' ? 'fail' : 'warn',
            timestamp: nowIso,
            cause:
              status.state === 'granted'
                ? 'الإذن ممنوح حالياً.'
                : status.state === 'denied'
                  ? 'الإذن مرفوض من إعدادات المتصفح.'
                  : 'سيُطلب الإذن عند الضغط على زر التشغيل فقط.',
            suggestion: status.state === 'denied' ? 'اسمح بالوصول من أيقونة القفل بجانب شريط العنوان.' : 'لا يتم التشغيل التلقائي إطلاقاً.',
          });
        } catch {
          checks.push({
            id: `local_perm_${perm.name}`,
            name: perm.label,
            scope: 'local',
            status: 'skipped',
            timestamp: nowIso,
            cause: 'المتصفح لا يعرض حالة هذا الإذن برمجياً.',
            suggestion: 'جرّب تشغيل الأداة يدوياً عند الحاجة.',
          });
        }
      }
    }

    setResults((prev) => {
      const liveOnes = prev.filter((r) => r.scope === 'live');
      return [...checks, ...liveOnes];
    });
    await loadDeviceInfo();
    setRunningLocal(false);
  }, [firestoreStatus, isDocumentPiPSupported, isVideoPiPSupported, loadDeviceInfo]);

  useEffect(() => {
    void runLocalChecks();
  }, [runLocalChecks]);

  const executeLiveTest = async (target: 'chat' | 'tts') => {
    setLiveConfirmTarget(null);
    setRunningLive(true);
    try {
      const res = await fetch('/api/diagnostics/live', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ target, confirmedCostWarning: true }),
      });
      const data = await safeReadApiJson<{
        ok?: boolean;
        timestamp?: string;
        latencyMs?: number;
        summary?: string;
        error?: string;
        model?: string;
        suggestion?: string;
      }>(res, 'تعذر تنفيذ الفحص الحي.');
      const row: DiagnosticResult = {
        id: `live_${target}`,
        name: target === 'chat' ? 'فحص حي: Google Gemini النصي' : 'فحص حي: Google TTS',
        scope: 'live',
        status: data.ok ? 'pass' : 'fail',
        timestamp: new Date(data.timestamp || Date.now()).toLocaleTimeString('ar-EG'),
        latencyMs: typeof data.latencyMs === 'number' ? data.latencyMs : undefined,
        cause: `${data.summary || data.error || 'خطأ غير محدد'} (${data.model || ''})`,
        suggestion: data.suggestion || 'راجع إعدادات المشروع والحصة (Quota).',
      };
      setResults((prev) => [...prev.filter((r) => r.id !== row.id), row]);
    } catch {
      const row: DiagnosticResult = {
        id: `live_${target}`,
        name: target === 'chat' ? 'فحص حي: Google Gemini النصي' : 'فحص حي: Google TTS',
        scope: 'live',
        status: 'fail',
        timestamp: new Date().toLocaleTimeString('ar-EG'),
        cause: 'تعذر الوصول لنقطة الفحص الحي على الخادم.',
        suggestion: 'تأكد من الاتصال بالإنترنت وحالة الخادم.',
      };
      setResults((prev) => [...prev.filter((r) => r.id !== row.id), row]);
    } finally {
      setRunningLive(false);
    }
  };

  const handleCopyReport = async () => {
    const sanitized = {
      generatedAt: new Date().toISOString(),
      platform: healthInfo?.platform || 'Google AI Studio / Cloud Run',
      database: healthInfo?.database || 'Firebase Firestore (Enterprise)',
      modelsConfigured: healthInfo
        ? {
            chat: healthInfo.chatModel,
            live: healthInfo.liveModel,
            tts: healthInfo.ttsModel,
            stt: healthInfo.sttModel,
          }
        : 'not-loaded',
      activeSttService: activeSttLabel,
      activeTtsService: activeTtsLabel,
      serverEnvReady: Boolean(serverReady),
      keysIncluded: false,
      piiIncluded: false,
      syncQueuePending: syncQueue.length,
      checks: results.map((r) => ({
        name: r.name,
        scope: r.scope,
        status: r.status,
        latencyMs: r.latencyMs ?? null,
        summary: r.cause,
      })),
      deviceSummary: deviceInfo,
    };
    try {
      await navigator.clipboard.writeText(JSON.stringify(sanitized, null, 2));
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleAddCmd = (e: React.FormEvent) => {
    e.preventDefault();
    const p = newPhrase.trim();
    if (!p) return;
    onAddCommand(p, newAction, newAction === 'custom_reply' ? newReply.trim() : undefined);
    setNewPhrase('');
    setNewReply('');
  };

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 lg:grid-cols-[1.4fr_0.9fr] gap-4">
        {/* Self-Diagnostics Section */}
        <div className="glass-panel rounded-3xl p-5 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-slate-100">التشخيص الذاتي وفحص الخدمات</h2>
              <p className="text-xs text-slate-400 mt-0.5">
                يميز بوضوح بين الفحص المحلي المجاني والاختبار الحي لخدمات Google (الذي يستهلك حصة API).
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void runLocalChecks()}
                disabled={runningLocal}
                className="glass-button rounded-xl px-3.5 py-2 text-xs font-semibold text-slate-200 flex items-center gap-1.5 min-h-[40px]"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${runningLocal ? 'animate-spin' : ''}`} />
                <span>فحص محلي</span>
              </button>
              <button
                type="button"
                onClick={() => void handleCopyReport()}
                className="glass-button rounded-xl px-3.5 py-2 text-xs font-semibold text-sky-200 flex items-center gap-1.5 min-h-[40px]"
              >
                <Copy className="w-3.5 h-3.5" />
                <span>{copied ? 'تم النسخ!' : 'نسخ تقرير التشخيص'}</span>
              </button>
            </div>
          </div>

          {/* Architecture & Key Safety Notice */}
          <div className="glass-surface rounded-2xl p-4 space-y-2 text-xs leading-relaxed text-slate-300">
            <div className="flex items-center gap-2 font-bold text-slate-100">
              <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
              <span>حماية المفاتيح وخدمات Google الرسمية</span>
            </div>
            <p>
              يتم حفظ مفتاح <strong>GEMINI_API_KEY</strong> على الخادم فقط داخل متغيرات البيئة (<strong>Settings &gt; Secrets</strong> في Google AI Studio / Cloud Run). لا يحتوي هذا التطبيق على أي حقل لإدخال أو عرض المفاتيح في المتصفح ولا يُعيد قيمتها أبداً.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1 text-[11px] text-slate-400">
              <div>الاستضافة الفعلية: <strong className="text-slate-200">{healthInfo?.platform || 'Google AI Studio / Cloud Run'}</strong></div>
              <div>قاعدة البيانات: <strong className="text-slate-200">{healthInfo?.database || 'Firebase Firestore (Enterprise)'}</strong></div>
              <div>محرك STT النشط: <strong className="text-slate-200">{activeSttLabel}</strong></div>
              <div>محرك TTS النشط: <strong className="text-slate-200">{activeTtsLabel}</strong></div>
            </div>
          </div>

          {/* Explicit Live Tests */}
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <button
              type="button"
              disabled={runningLive}
              onClick={() => setLiveConfirmTarget('chat')}
              className="rounded-xl bg-sky-500/20 border border-sky-400/35 text-sky-200 px-4 py-2 text-xs font-bold hover:bg-sky-500/30 transition-colors flex items-center gap-1.5 min-h-[42px] disabled:opacity-50"
            >
              {runningLive ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Activity className="w-3.5 h-3.5" />}
              <span>اختبار حي: Gemini النصي</span>
            </button>
            <button
              type="button"
              disabled={runningLive}
              onClick={() => setLiveConfirmTarget('tts')}
              className="rounded-xl bg-sky-500/20 border border-sky-400/35 text-sky-200 px-4 py-2 text-xs font-bold hover:bg-sky-500/30 transition-colors flex items-center gap-1.5 min-h-[42px] disabled:opacity-50"
            >
              {runningLive ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Activity className="w-3.5 h-3.5" />}
              <span>اختبار حي: Google TTS</span>
            </button>
          </div>

          {/* Results List */}
          <div className="space-y-2">
            {results.map((r) => (
              <div key={r.id} className="glass-surface rounded-2xl p-3.5 space-y-1">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    {getStatusIcon(r.status)}
                    <span className="text-xs font-bold text-slate-100">{r.name}</span>
                  </div>
                  <div className="flex items-center gap-2 text-[11px] tabular-nums">
                    <span className="text-slate-400">{r.scope === 'live' ? 'فحص حي' : 'فحص محلي'}</span>
                    <span aria-hidden="true" className="text-slate-600">·</span>
                    <span className={r.status === 'pass' ? 'text-emerald-300 font-bold' : r.status === 'fail' ? 'text-red-300 font-bold' : 'text-amber-300 font-bold'}>
                      {getStatusText(r.status)}
                    </span>
                    {r.latencyMs !== undefined && <span className="text-slate-400">({r.latencyMs}ms)</span>}
                    <span className="text-slate-500">{r.timestamp}</span>
                  </div>
                </div>
                <p className="text-xs text-slate-300 leading-relaxed">{r.cause}</p>
                <p className="text-[11px] text-slate-400">الإجراء المقترح: {r.suggestion}</p>
              </div>
            ))}
          </div>

          {recentErrors.length > 0 && (
            <div className="rounded-2xl bg-red-500/10 border border-red-400/25 p-3.5 space-y-1.5">
              <div className="text-xs font-bold text-red-300">سجل الأخطاء الأخيرة (مفصول عن وجه الروبوت)</div>
              {recentErrors.slice(0, 5).map((err, i) => (
                <p key={i} className="text-xs text-red-200 leading-relaxed">• {err}</p>
              ))}
            </div>
          )}
        </div>

        {/* Side column: Device Info & Offline Sync Queue */}
        <div className="space-y-4">
          <div className="glass-panel rounded-3xl p-5 space-y-3">
            <div className="flex items-center gap-2">
              <Smartphone className="w-4 h-4 text-sky-300" />
              <h3 className="text-sm font-bold text-slate-100">معلومات الجهاز المسموح بها فقط</h3>
            </div>
            <p className="text-[11px] text-slate-400 leading-relaxed">
              تُعرض فقط البيانات التي يسمح بها المتصفح صراحةً. لا يحاول التطبيق قراءة IMEI أو التطبيقات أو الملفات أو اسم شبكة Wi-Fi.
            </p>
            <div className="space-y-2">
              {deviceInfo.map((item) => (
                <div key={item.label} className="glass-surface rounded-xl px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs">
                  <span className="text-slate-400">{item.label}</span>
                  <span className="text-slate-100 font-semibold tabular-nums" dir="ltr">{item.value}</span>
                </div>
              ))}
            </div>
          </div>

          <div className="glass-panel rounded-3xl p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Database className="w-4 h-4 text-sky-300" />
                <h3 className="text-sm font-bold text-slate-100">طابور المزامنة المحلية (Offline Queue)</h3>
              </div>
              <span className="text-xs text-slate-400 tabular-nums">{syncQueue.length} معلق</span>
            </div>
            <p className="text-[11px] text-slate-400 leading-relaxed">
              سياسة التعارض: <strong>آخر تعديل يفوز (LWW)</strong> مع أولوية علامات الحذف (Tombstones) لمنع عودة أي عنصر محذوف عند المزامنة.
            </p>
            {syncQueue.length > 0 && (
              <button
                type="button"
                onClick={onRetrySync}
                className="w-full glass-button rounded-xl py-2.5 text-xs font-semibold text-sky-200 min-h-[40px]"
              >
                إعادة محاولة المزامنة الآن
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Local Natural UI Commands CRUD */}
      <div className="glass-panel rounded-3xl p-5 space-y-4">
        <div className="flex items-center gap-2">
          <Terminal className="w-4 h-4 text-sky-300" />
          <h3 className="text-base font-bold text-slate-100">الأوامر المحلية السريعة (بدون إرسال للسحابة)</h3>
        </div>
        <p className="text-xs text-slate-400">
          اكتب أو قل هذه العبارات في الدردشة لتنفيذ إجراءات محلية فوراً داخل المتصفح. الأوامر المدمرة تطلب تأكيداً أولاً، ولا يدعم التطبيق أوامر خارج صلاحيات المتصفح.
        </p>

        <form onSubmit={handleAddCmd} className="grid grid-cols-1 md:grid-cols-[1fr_200px_1fr_auto] gap-2">
          <input
            type="text"
            value={newPhrase}
            onChange={(e) => setNewPhrase(e.target.value)}
            placeholder="العبارة المحلية (مثال: ابدأ التركيز)"
            className="bg-white/[0.05] border border-white/[0.12] rounded-xl px-3.5 py-2.5 text-xs text-slate-100 min-h-[42px]"
          />
          <select
            value={newAction}
            onChange={(e) => setNewAction(e.target.value as LocalCommand['action'])}
            className="bg-white/[0.06] border border-white/[0.12] rounded-xl px-3 py-2.5 text-xs text-slate-100 min-h-[42px]"
          >
            {Object.entries(ACTION_LABELS).map(([k, label]) => (
              <option key={k} value={k} className="bg-slate-900">{label}</option>
            ))}
          </select>
          <input
            type="text"
            value={newReply}
            onChange={(e) => setNewReply(e.target.value)}
            disabled={newAction !== 'custom_reply'}
            placeholder="الرد الثابت (عند اختيار رد محلي)"
            className="bg-white/[0.05] border border-white/[0.12] rounded-xl px-3.5 py-2.5 text-xs text-slate-100 disabled:opacity-40 min-h-[42px]"
          />
          <button
            type="submit"
            disabled={!newPhrase.trim()}
            className="rounded-xl bg-sky-400 text-slate-950 font-bold px-4 py-2.5 text-xs flex items-center justify-center gap-1.5 min-h-[42px] disabled:opacity-40"
          >
            <Plus className="w-4 h-4" />
            <span>إضافة</span>
          </button>
        </form>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
          {[...BUILTIN_COMMANDS, ...customCommands].map((cmd) => (
            <div key={cmd.id} className="glass-surface rounded-2xl p-3 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-xs font-bold text-slate-100 truncate">«{cmd.phrase}»</div>
                <div className="text-[11px] text-slate-400 truncate mt-0.5">{ACTION_LABELS[cmd.action]}</div>
              </div>
              {!cmd.builtIn && (
                <button
                  type="button"
                  onClick={() => onDeleteCommand(cmd.id)}
                  className="p-2 rounded-lg text-slate-400 hover:text-red-300 hover:bg-red-500/15 min-h-[36px] min-w-[36px] flex items-center justify-center"
                  aria-label={`حذف أمر ${cmd.phrase}`}
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          ))}
        </div>
      </div>

      <ConfirmDialog
        open={liveConfirmTarget !== null}
        title="تأكيد تشغيل اختبار حي على Google API"
        description={
          liveConfirmTarget === 'tts'
            ? 'سيتم إرسال عبارة اختبار قصيرة إلى خدمة Google Cloud TTS (gemini-3.8-flash-lite-tts) للتحقق من الجاهزية الفعلية.'
            : 'سيتم إرسال رسالة اختبار قصيرة إلى نموذج Google Gemini (gemini-helium) للتحقق من الجاهزية الفعلية.'
        }
        details={[
          'الخدمة: Google Gemini Developer API (عبر الخادم فقط)',
          'قد يستهلك هذا الطلب جزءاً ضئيلاً من حصتك (Quota) أو رصيدك في Google Cloud.',
          'لا يتم إرسال أي بيانات شخصية أو محادثات أو مفاتيح.',
        ]}
        confirmLabel="متابعة وتشغيل الاختبار الحي"
        variant="warning"
        onConfirm={() => {
          if (liveConfirmTarget) void executeLiveTest(liveConfirmTarget);
        }}
        onCancel={() => setLiveConfirmTarget(null)}
      />
    </div>
  );
};
