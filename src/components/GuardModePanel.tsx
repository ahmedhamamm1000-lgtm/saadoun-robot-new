import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Camera, CameraOff, ScanFace, Upload, Trash2, Loader2, Eye, ShieldAlert } from 'lucide-react';
import { GuardEvent } from '../types';
import { analyzeCameraFrameClient, isClientGeminiConfigured } from '../lib/geminiClient';
import { safeReadApiJson } from '../lib/geminiHelpers';
import { ConfirmDialog } from './ConfirmDialog';

interface GuardModePanelProps {
  guardLogs: GuardEvent[];
  referencePhoto: string | null;
  rememberCameraPreviewOpen: boolean;
  localFaceRecognitionOptIn: boolean;
  onChangeRememberCamera: (val: boolean) => void;
  onChangeLocalFaceOptIn: (val: boolean) => void;
  onSaveReferencePhoto: (dataUrl: string | null) => void;
  onGuardEvent: (event: GuardEvent, speakGreeting?: boolean) => void;
  onMoodChange: (mood: 'happy' | 'alert' | 'idle' | 'thinking') => void;
  onReportError?: (msg: string) => void;
}

export const GuardModePanel: React.FC<GuardModePanelProps> = ({
  guardLogs,
  referencePhoto,
  rememberCameraPreviewOpen,
  localFaceRecognitionOptIn,
  onChangeRememberCamera,
  onChangeLocalFaceOptIn,
  onSaveReferencePhoto,
  onGuardEvent,
  onMoodChange,
  onReportError,
}) => {
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const [cameraActive, setCameraActive] = useState(false);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [showAnalyzeConfirm, setShowAnalyzeConfirm] = useState(false);
  const [showFaceConsentConfirm, setShowFaceConsentConfirm] = useState(false);
  const [lastResult, setLastResult] = useState<{
    greeting: string;
    description: string;
    alertLevel: 'safe' | 'welcome' | 'warning' | 'alert';
    isDeveloper: boolean;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const stopCamera = useCallback(() => {
    if (streamRef.current) {
      for (const t of streamRef.current.getTracks()) t.stop();
      streamRef.current = null;
    }
    if (videoRef.current) videoRef.current.srcObject = null;
    setCameraActive(false);
  }, []);

  const startCamera = useCallback(async () => {
    setError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } },
        audio: false,
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
      setCameraActive(true);
    } catch {
      const msg = 'تعذر تشغيل الكاميرا. اسمح بالوصول من إعدادات المتصفح عند الحاجة (لا يتم التشغيل تلقائياً دون موافقة).';
      setError(msg);
      onReportError?.(msg);
    }
  }, [onReportError]);

  const captureDataUrl = useCallback((maxWidth = 480): string | null => {
    const video = videoRef.current;
    const canvas = canvasRef.current;
    if (!video || !canvas || video.videoWidth === 0) return null;
    const scale = Math.min(1, maxWidth / video.videoWidth);
    canvas.width = Math.round(video.videoWidth * scale);
    canvas.height = Math.round(video.videoHeight * scale);
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', 0.78);
  }, []);

  // Only invoked AFTER explicit user confirmation inside ConfirmDialog
  const analyzeCurrentFrameConfirmed = useCallback(async () => {
    setShowAnalyzeConfirm(false);
    const frame = captureDataUrl(480);
    if (!frame || isAnalyzing) return;
    setIsAnalyzing(true);
    onMoodChange('thinking');
    setError(null);
    try {
      let data: {
        greeting?: string;
        description?: string;
        alertLevel?: string;
        isDeveloper?: boolean;
        recognized?: boolean;
      } | null = null;

      if (isClientGeminiConfigured()) {
        try {
          data = await analyzeCameraFrameClient({
            liveFrame: frame,
            referenceFrame: localFaceRecognitionOptIn ? referencePhoto : null,
            guardActive: false,
          });
        } catch (clientErr) {
          // Only fall back to /api/vision/guard if server might be configured
          try {
            const res = await fetch('/api/vision/guard', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                liveFrame: frame,
                referenceFrame: localFaceRecognitionOptIn ? referencePhoto : null,
                guardActive: false,
                consentAccepted: true,
              }),
            });
            data = await safeReadApiJson(res, 'تعذر تحليل اللقطة.');
          } catch {
            throw clientErr;
          }
        }
      } else {
        const res = await fetch('/api/vision/guard', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            liveFrame: frame,
            referenceFrame: localFaceRecognitionOptIn ? referencePhoto : null,
            guardActive: false,
            consentAccepted: true,
          }),
        });
        data = await safeReadApiJson(res, 'تعذر تحليل اللقطة.');
      }

      const result = {
        greeting: String(data?.greeting || ''),
        description: String(data?.description || ''),
        alertLevel:
          data?.alertLevel === 'welcome' || data?.alertLevel === 'warning' || data?.alertLevel === 'alert'
            ? data.alertLevel
            : 'safe',
        isDeveloper: Boolean(data?.isDeveloper),
      } as const;
      setLastResult(result);
      if (result.alertLevel === 'alert' || result.alertLevel === 'warning') onMoodChange('alert');
      else if (result.isDeveloper || result.alertLevel === 'welcome') onMoodChange('happy');
      else onMoodChange('idle');
      onGuardEvent(
        {
          id: `guard_${Date.now()}`,
          recognized: Boolean(data?.recognized),
          isDeveloper: result.isDeveloper,
          alertLevel: result.alertLevel,
          summary: result.greeting || result.description,
          createdAt: Date.now(),
        },
        false
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'حصلت مشكلة أثناء تحليل اللقطة.';
      setError(msg);
      onReportError?.(msg);
      onMoodChange('idle');
    } finally {
      setIsAnalyzing(false);
    }
  }, [captureDataUrl, isAnalyzing, localFaceRecognitionOptIn, onGuardEvent, onMoodChange, onReportError, referencePhoto]);

  useEffect(() => () => stopCamera(), [stopCamera]);

  const handleUploadReference = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!localFaceRecognitionOptIn) return;
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const c = document.createElement('canvas');
        const max = 420;
        const scale = Math.min(1, max / Math.max(img.width, img.height));
        c.width = Math.round(img.width * scale);
        c.height = Math.round(img.height * scale);
        c.getContext('2d')?.drawImage(img, 0, 0, c.width, c.height);
        onSaveReferencePhoto(c.toDataURL('image/jpeg', 0.8));
      };
      img.onerror = () => {
        setError('تعذر قراءة الصورة المرجعية المختارة.');
      };
      img.src = String(reader.result);
    };
    reader.onerror = () => {
      setError('تعذر تحميل الملف المرجعي.');
    };
    reader.readAsDataURL(file);
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-[1.35fr_0.9fr] gap-4">
      <div className="glass-panel rounded-3xl p-5 flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-slate-100">الكاميرا وتحليل المشهد عند الطلب</h2>
            <p className="text-xs text-slate-400 mt-0.5">
              لا تُشغّل الكاميرا تلقائياً ولا تُرفع أي صورة إلى Google إلا بعد موافقتك الصريحة على لقطة واحدة فقط.
            </p>
          </div>
          {!cameraActive ? (
            <button
              type="button"
              onClick={() => void startCamera()}
              className="flex items-center gap-2 rounded-xl bg-sky-400 text-slate-950 font-bold px-4 py-2 text-xs hover:bg-sky-300 transition-colors min-h-[42px]"
            >
              <Camera className="w-4 h-4" />
              <span>تشغيل المعاينة</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={stopCamera}
              className="glass-button flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold text-red-300 border-red-400/30 hover:bg-red-500/15 min-h-[42px]"
            >
              <CameraOff className="w-4 h-4" />
              <span>إيقاف الكاميرا</span>
            </button>
          )}
        </div>

        <div className="relative aspect-[4/3] sm:aspect-[16/10] w-full rounded-2xl overflow-hidden bg-slate-950/90 border border-white/10">
          <video
            ref={videoRef}
            playsInline
            muted
            className={`w-full h-full object-cover scale-x-[-1] ${cameraActive ? 'opacity-100' : 'opacity-0'}`}
          />
          <canvas ref={canvasRef} className="hidden" />
          {!cameraActive && (
            <div className="absolute inset-0 flex flex-col items-center justify-center text-center p-6">
              <Eye className="w-12 h-12 text-slate-500 mb-3" />
              <p className="text-sm font-semibold text-slate-200">المعاينة متوقفة افتراضياً</p>
              <p className="text-xs text-slate-400 mt-1">
                اضغط «تشغيل المعاينة» لفتح الكاميرا محلياً داخل المتصفح فقط.
              </p>
            </div>
          )}
          {cameraActive && (
            <div className="absolute top-3 right-3 left-3 flex items-center justify-between gap-2 text-[11px] font-semibold">
              <span className="glass-surface rounded-xl px-3 py-1.5 text-slate-100">
                معاينة محلية فقط — لا يوجد إرسال تلقائي
              </span>
            </div>
          )}
        </div>

        {error && (
          <div className="rounded-2xl bg-red-500/15 border border-red-400/30 px-4 py-3 text-xs text-red-200">
            {error}
          </div>
        )}

        <div className="flex flex-col sm:flex-row gap-3">
          <button
            type="button"
            disabled={!cameraActive || isAnalyzing}
            onClick={() => setShowAnalyzeConfirm(true)}
            className="flex-1 flex items-center justify-center gap-2 rounded-2xl bg-sky-500/20 border border-sky-400/35 text-sky-200 py-3 text-sm font-bold hover:bg-sky-500/30 transition-colors min-h-[48px] disabled:opacity-40"
          >
            {isAnalyzing ? <Loader2 className="w-4 h-4 animate-spin" /> : <ScanFace className="w-4 h-4" />}
            <span>حلّل المشهد الآن</span>
          </button>
          <button
            type="button"
            disabled={!cameraActive}
            onClick={stopCamera}
            className="glass-button rounded-2xl px-5 py-3 text-xs font-semibold text-slate-200 min-h-[48px] disabled:opacity-40"
          >
            إيقاف فوري
          </button>
        </div>

        <label className="flex items-start justify-between gap-3 glass-surface rounded-2xl px-4 py-3 cursor-pointer">
          <span className="text-xs text-slate-300 leading-relaxed">
            تذكر تفضيل فتح المعاينة محلياً عند زيارة هذا القسم (لا يتجاوز إذن المتصفح ولا يشغّل التحليل أو الرفع التلقائي)
          </span>
          <input
            type="checkbox"
            checked={rememberCameraPreviewOpen}
            onChange={(e) => onChangeRememberCamera(e.target.checked)}
            className="w-4 h-4 mt-0.5 accent-sky-400 shrink-0"
          />
        </label>

        {lastResult && (
          <div className="rounded-2xl p-4 glass-surface border border-sky-400/25">
            <div className="text-sm font-bold text-slate-100">{lastResult.greeting}</div>
            <p className="text-xs text-slate-300 mt-1 leading-relaxed">{lastResult.description}</p>
            <p className="text-[11px] text-slate-400 mt-2">
              تم تحليل لقطة واحدة فقط عبر Google Gemini Vision ولم يتم تخزين الصورة بعد التحليل.
            </p>
          </div>
        )}
      </div>

      {/* Optional Local Face Reference (disabled by default) */}
      <div className="flex flex-col gap-4">
        <div className="glass-panel rounded-3xl p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <ShieldAlert className="w-4 h-4 text-amber-400 shrink-0" />
              <h3 className="text-sm font-bold text-slate-100">مقارنة وجه مرجعية (معطّلة افتراضياً)</h3>
            </div>
            <button
              type="button"
              onClick={() => {
                if (!localFaceRecognitionOptIn) setShowFaceConsentConfirm(true);
                else onChangeLocalFaceOptIn(false);
              }}
              className={`rounded-xl px-3 py-1.5 text-xs font-bold min-h-[36px] ${
                localFaceRecognitionOptIn
                  ? 'bg-amber-500/20 border border-amber-400/35 text-amber-300'
                  : 'glass-button text-slate-300'
              }`}
            >
              {localFaceRecognitionOptIn ? 'تعطيل الآن' : 'تفعيل اختياري'}
            </button>
          </div>

          <p className="text-xs text-slate-400 leading-relaxed">
            هذه الميزة معطّلة افتراضياً حمايةً للخصوصية. لا تُستخدم أبداً لتسجيل الدخول أو اتخاذ قرارات أمنية أو حساسة.
          </p>

          {localFaceRecognitionOptIn && (
            <div className="flex items-center gap-4 pt-2 border-t border-white/10">
              <div className="w-16 h-16 rounded-2xl overflow-hidden glass-surface shrink-0 flex items-center justify-center text-slate-500">
                {referencePhoto ? (
                  <img src={referencePhoto} alt="صورة مرجعية اختيارية" referrerPolicy="no-referrer" className="w-full h-full object-cover" />
                ) : (
                  <ScanFace className="w-7 h-7" />
                )}
              </div>
              <div className="flex flex-col gap-2 flex-1">
                <label className="glass-button rounded-xl px-3 py-2 text-xs font-semibold text-slate-100 flex items-center justify-center gap-2 cursor-pointer min-h-[38px]">
                  <Upload className="w-3.5 h-3.5" />
                  <span>حفظ صورة مرجعية محلياً</span>
                  <input type="file" accept="image/*" onChange={handleUploadReference} className="hidden" />
                </label>
                {referencePhoto && (
                  <button
                    type="button"
                    onClick={() => {
                      onSaveReferencePhoto(null);
                      onChangeLocalFaceOptIn(false);
                    }}
                    className="flex items-center justify-center gap-1.5 rounded-xl bg-red-500/15 border border-red-400/30 px-3 py-2 text-xs font-semibold text-red-300 min-h-[38px]"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>حذف الصورة فوراً وتعطيل الميزة</span>
                  </button>
                )}
              </div>
            </div>
          )}
        </div>

        <div className="glass-panel rounded-3xl p-5 flex-1 max-h-[340px] flex flex-col">
          <h3 className="text-sm font-bold text-slate-100 mb-3">سجل تحليلات المشهد (نصوص فقط)</h3>
          <div className="flex-1 overflow-y-auto space-y-2.5">
            {guardLogs.length === 0 ? (
              <p className="text-xs text-slate-400 text-center py-8">لم يتم إجراء أي تحليل بعد</p>
            ) : (
              guardLogs.slice(0, 12).map((log) => (
                <div key={log.id} className="glass-surface rounded-2xl p-3">
                  <div className="flex items-center justify-between gap-2 text-[11px] mb-1">
                    <span className="font-bold text-slate-200">
                      {log.isDeveloper ? 'تطابق مع المرجع' : 'وصف مشهد'}
                    </span>
                    <span className="text-slate-400 tabular-nums">
                      {new Date(log.createdAt).toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' })}
                    </span>
                  </div>
                  <p className="text-xs text-slate-300 leading-relaxed">{log.summary}</p>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      <ConfirmDialog
        open={showAnalyzeConfirm}
        title="تأكيد إرسال لقطة واحدة إلى Google Vision"
        description="هل توافق على التقاط صورة واحدة فقط من المعاينة الحالية وإرسالها إلى خدمة Google Gemini Vision لتحليل المشهد؟"
        details={[
          'الخدمة المستقبلة: Google Gemini Vision مباشرة من المتصفح (أو عبر الخادم كبديل)',
          'يتم إرسال لقطة واحدة فقط الآن ولا يوجد تصوير أو رفع مستمر.',
          'لا يتم حفظ الصورة في قاعدة البيانات أو التخزين بعد انتهاء التحليل.',
          'قد يستهلك الطلب حصة (Quota) من مشروع Google الخاص بك.',
        ]}
        confirmLabel="أوافق، حلّل اللقطة الآن"
        variant="warning"
        onConfirm={() => void analyzeCurrentFrameConfirmed()}
        onCancel={() => setShowAnalyzeConfirm(false)}
      />

      <ConfirmDialog
        open={showFaceConsentConfirm}
        title="موافقة صريحة على الصورة المرجعية الاختيارية"
        description="تسمح هذه الميزة بحفظ صورة مرجعية محلياً على جهازك فقط لإرسالها مع اللقطة عند ضغطك على «حلّل المشهد الآن»."
        details={[
          'تُحفظ الصورة محلياً داخل متصفحك ويمكنك حذفها فوراً بضغطة واحدة.',
          'لا تُستخدم الميزة أبداً كوسيلة تحقق أو تسجيل دخول أو قرار أمني.',
        ]}
        confirmLabel="أوافق على تفعيل الميزة الاختيارية"
        variant="warning"
        onConfirm={() => {
          onChangeLocalFaceOptIn(true);
          setShowFaceConsentConfirm(false);
        }}
        onCancel={() => setShowFaceConsentConfirm(false)}
      />
    </div>
  );
};
