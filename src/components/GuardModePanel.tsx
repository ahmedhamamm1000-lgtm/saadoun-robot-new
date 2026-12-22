import React, { useEffect, useRef, useState } from 'react';
import {
  Camera,
  CameraOff,
  Eye,
  Loader2,
  RefreshCw,
  ScanFace,
  Sparkles,
  Trash2,
  Upload,
  UserPlus,
  Users,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { GuardEvent, KnownFace, LiveVisionResult } from '../types';
import { compressFacePhoto } from '../lib/faceVision';

interface FaceDetectorBox {
  boundingBox: { x: number; y: number; width: number; height: number };
}

interface NativeFaceDetector {
  detect(input: HTMLVideoElement): Promise<FaceDetectorBox[]>;
}

declare global {
  interface Window {
    FaceDetector?: new (opts?: { fastMode?: boolean; maxDetectedFaces?: number }) => NativeFaceDetector;
  }
}

interface GuardModePanelProps {
  guardLogs: GuardEvent[];
  knownFaces: KnownFace[];
  cameraActive: boolean;
  facingMode: 'user' | 'environment';
  autoScanEnabled: boolean;
  autoGreetEnabled: boolean;
  scanIntervalSec: number;
  isAnalyzing: boolean;
  latestResult: LiveVisionResult | null;
  error: string | null;
  onStartCamera: () => Promise<boolean>;
  onStopCamera: () => void;
  onSwitchFacing: () => Promise<void>;
  onAttachVideo: (el: HTMLVideoElement | null) => void;
  onCaptureFrame: (maxWidth?: number, quality?: number) => string | null;
  onAnalyzeNow: (question?: string) => Promise<LiveVisionResult | null>;
  onToggleAutoScan: (val: boolean) => void;
  onToggleAutoGreet: (val: boolean) => void;
  onChangeScanInterval: (sec: number) => void;
  onAddKnownFace: (face: Omit<KnownFace, 'id' | 'createdAt'>) => Promise<void>;
  onDeleteKnownFace: (id: string) => Promise<void>;
  onAskQuestionInChat?: (question: string) => void;
}

export const GuardModePanel: React.FC<GuardModePanelProps> = ({
  guardLogs,
  knownFaces,
  cameraActive,
  facingMode,
  autoScanEnabled,
  autoGreetEnabled,
  scanIntervalSec,
  isAnalyzing,
  latestResult,
  error,
  onStartCamera,
  onStopCamera,
  onSwitchFacing,
  onAttachVideo,
  onCaptureFrame,
  onAnalyzeNow,
  onToggleAutoScan,
  onToggleAutoGreet,
  onChangeScanInterval,
  onAddKnownFace,
  onDeleteKnownFace,
  onAskQuestionInChat,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const overlayRef = useRef<HTMLCanvasElement | null>(null);

  const [newName, setNewName] = useState('');
  const [newRelation, setNewRelation] = useState('');
  const [savingFace, setSavingFace] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [saveNotice, setSaveNotice] = useState<string | null>(null);
  const [detectedCount, setDetectedCount] = useState(0);

  // Attach shared live stream to visible video element
  useEffect(() => {
    onAttachVideo(videoRef.current);
    return () => {
      onAttachVideo(null);
    };
  }, [onAttachVideo, cameraActive]);

  // Real-time on-device face bounding boxes using native browser FaceDetector API when available
  useEffect(() => {
    if (!cameraActive) {
      setDetectedCount(0);
      const canvas = overlayRef.current;
      if (canvas) {
        const ctx = canvas.getContext('2d');
        ctx?.clearRect(0, 0, canvas.width, canvas.height);
      }
      return;
    }

    const DetectorCtor = typeof window !== 'undefined' ? window.FaceDetector : undefined;
    if (!DetectorCtor) return;

    let detector: NativeFaceDetector | null = null;
    try {
      detector = new DetectorCtor({ fastMode: true, maxDetectedFaces: 5 });
    } catch {
      return;
    }

    let cancelled = false;
    const timer = window.setInterval(async () => {
      if (cancelled || !detector) return;
      const video = videoRef.current;
      const canvas = overlayRef.current;
      if (!video || !canvas || video.videoWidth === 0 || video.videoHeight === 0) return;

      if (canvas.width !== video.videoWidth || canvas.height !== video.videoHeight) {
        canvas.width = video.videoWidth;
        canvas.height = video.videoHeight;
      }
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      try {
        const faces = await detector.detect(video);
        if (cancelled) return;
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        setDetectedCount(faces.length);

        const matchedNames = (latestResult?.people || []).filter((p) => p.matched).map((p) => p.name);
        faces.forEach((face, idx) => {
          const { x, y, width, height } = face.boundingBox;
          const isMirrored = facingMode === 'user';
          const drawX = isMirrored ? canvas.width - (x + width) : x;
          const label = matchedNames[idx] || (latestResult?.people[idx]?.name ?? 'وجه مرصود');
          const matched = Boolean(matchedNames[idx]);

          ctx.strokeStyle = matched ? '#34d399' : '#38bdf8';
          ctx.lineWidth = 3;
          const c = Math.min(24, width * 0.22, height * 0.22);

          // Crisp corner brackets
          ctx.beginPath();
          ctx.moveTo(drawX, y + c); ctx.lineTo(drawX, y); ctx.lineTo(drawX + c, y);
          ctx.moveTo(drawX + width - c, y); ctx.lineTo(drawX + width, y); ctx.lineTo(drawX + width, y + c);
          ctx.moveTo(drawX, y + height - c); ctx.lineTo(drawX, y + height); ctx.lineTo(drawX + c, y + height);
          ctx.moveTo(drawX + width - c, y + height); ctx.lineTo(drawX + width, y + height); ctx.lineTo(drawX + width, y + height - c);
          ctx.stroke();

          ctx.font = 'bold 16px Cairo, sans-serif';
          const textWidth = ctx.measureText(label).width;
          const boxW = textWidth + 18;
          const boxH = 26;
          const tagY = Math.max(4, y - boxH - 6);
          ctx.fillStyle = matched ? 'rgba(6, 78, 59, 0.85)' : 'rgba(15, 23, 42, 0.85)';
          ctx.fillRect(drawX, tagY, boxW, boxH);
          ctx.fillStyle = matched ? '#a7f3d0' : '#bae6fd';
          ctx.textBaseline = 'middle';
          ctx.fillText(label, drawX + 9, tagY + boxH / 2);
        });
      } catch {
        // Ignore transient detector frame error
      }
    }, 320);

    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [cameraActive, facingMode, latestResult]);

  const handleEnrollFromCamera = async () => {
    setLocalError(null);
    setSaveNotice(null);
    const cleanName = newName.trim().slice(0, 60);
    if (!cleanName) {
      setLocalError('اكتب اسم الشخص الأول قبل حفظ الوجه.');
      return;
    }
    if (knownFaces.length >= 12) {
      setLocalError('وصلت للحد الأقصى (12 شخص). احذف شخصاً قديماً أولاً.');
      return;
    }
    const rawFrame = onCaptureFrame(380, 0.82);
    if (!rawFrame) {
      setLocalError('شغّل الكاميرا الأول عشان ألتقط صورة واضحة للوجه.');
      return;
    }
    setSavingFace(true);
    try {
      const compressed = await compressFacePhoto(rawFrame, 300, 0.78);
      await onAddKnownFace({
        name: cleanName,
        relation: newRelation.trim().slice(0, 60) || undefined,
        photoDataUrl: compressed,
      });
      setNewName('');
      setNewRelation('');
      setSaveNotice(`تم حفظ وجه "${cleanName}" بنجاح! هتعرف عليه دايماً.`);
      if (cameraActive) {
        void onAnalyzeNow('تأكد إنك شايف الشخص الجديد اللي اتسجل وحيّيه باسمه!');
      }
    } catch {
      setLocalError('تعذر حفظ الوجه حالياً. حاول مرة تانية.');
    } finally {
      setSavingFace(false);
    }
  };

  const handleEnrollFromFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setLocalError(null);
    setSaveNotice(null);
    const cleanName = newName.trim().slice(0, 60);
    if (!cleanName) {
      setLocalError('اكتب اسم الشخص في الخانة الأول قبل رفع الصورة.');
      return;
    }
    if (knownFaces.length >= 12) {
      setLocalError('وصلت للحد الأقصى (12 شخص). احذف شخصاً قديماً أولاً.');
      return;
    }
    const reader = new FileReader();
    reader.onload = async () => {
      setSavingFace(true);
      try {
        const compressed = await compressFacePhoto(String(reader.result), 300, 0.78);
        await onAddKnownFace({
          name: cleanName,
          relation: newRelation.trim().slice(0, 60) || undefined,
          photoDataUrl: compressed,
        });
        setNewName('');
        setNewRelation('');
        setSaveNotice(`تم حفظ صورة "${cleanName}" بنجاح!`);
      } catch {
        setLocalError('تعذر قراءة الصورة المختارة.');
      } finally {
        setSavingFace(false);
      }
    };
    reader.readAsDataURL(file);
  };

  const matchedPeople = (latestResult?.people || []).filter((p) => p.matched);
  const unknownPeople = (latestResult?.people || []).filter((p) => !p.matched);

  return (
    <div className="grid grid-cols-1 lg:grid-cols-[1.4fr_0.95fr] gap-4">
      {/* Live Camera & Scene Recognition */}
      <div className="glass-panel rounded-3xl p-5 flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-slate-100">الرؤية الحية والتعرف على الأوجه والأشياء</h2>
            <p className="text-xs text-slate-400 mt-0.5">
              تبقى الكاميرا مفتوحة وتتابع الأشخاص والأشياء حتى لو انتقلت لتبويب الدردشة أو الوجه.
            </p>
          </div>
          <div className="flex items-center gap-2">
            {cameraActive && (
              <button
                type="button"
                onClick={() => void onSwitchFacing()}
                className="glass-button flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold text-slate-200 min-h-[40px]"
                title="تبديل الكاميرا الأمامية / الخلفية"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">{facingMode === 'user' ? 'الخلفية' : 'الأمامية'}</span>
              </button>
            )}
            {!cameraActive ? (
              <button
                type="button"
                onClick={() => void onStartCamera()}
                className="flex items-center gap-2 rounded-xl bg-sky-400 text-slate-950 font-bold px-4 py-2 text-xs hover:bg-sky-300 transition-colors min-h-[40px]"
              >
                <Camera className="w-4 h-4" />
                <span>تشغيل الكاميرا المستمرة</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={onStopCamera}
                className="glass-button flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold text-red-300 border-red-400/30 hover:bg-red-500/15 min-h-[40px]"
              >
                <CameraOff className="w-4 h-4" />
                <span>إيقاف الكاميرا</span>
              </button>
            )}
          </div>
        </div>

        <div className="relative aspect-[4/3] sm:aspect-[16/10] w-full rounded-2xl overflow-hidden bg-slate-950/90 border border-white/10">
          <video
            ref={videoRef}
            playsInline
            muted
            autoPlay
            className={`w-full h-full object-cover ${facingMode === 'user' ? 'scale-x-[-1]' : ''} ${cameraActive ? 'opacity-100' : 'opacity-0'}`}
          />
          <canvas
            ref={overlayRef}
            className="absolute inset-0 w-full h-full pointer-events-none object-cover"
          />

          {!cameraActive && (
            <div className="absolute inset-0 flex flex-col items-center justify-center text-center p-6">
              <Eye className="w-12 h-12 text-sky-400/70 mb-3" />
              <p className="text-sm font-bold text-slate-100">الكاميرا جاهزة للتشغيل المستمر</p>
              <p className="text-xs text-slate-400 mt-1 max-w-sm">
                اضغط «تشغيل الكاميرا المستمرة» علشان سعدون يفتح عينه ويتعرف عليك وعلى أي شخص والأشياء اللي في المكان طول الوقت.
              </p>
            </div>
          )}

          {cameraActive && (
            <>
              <div className="absolute top-3 right-3 left-3 flex flex-wrap items-center justify-between gap-2 text-[11px] font-bold">
                <span className="flex items-center gap-1.5 rounded-xl bg-slate-950/75 border border-emerald-400/40 px-3 py-1.5 text-emerald-200 backdrop-blur-md">
                  <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                  <span>{isAnalyzing ? 'جاري التحليل الآن...' : 'الكاميرا نشطة مستمرة'}</span>
                </span>
                {detectedCount > 0 && (
                  <span className="rounded-xl bg-slate-950/75 border border-sky-400/40 px-2.5 py-1.5 text-sky-200 backdrop-blur-md">
                    {detectedCount} وجه في الكادر
                  </span>
                )}
              </div>

              {(matchedPeople.length > 0 || unknownPeople.length > 0) && (
                <div className="absolute bottom-3 right-3 left-3 flex flex-wrap gap-2">
                  {matchedPeople.map((p, i) => (
                    <span
                      key={`${p.name}_${i}`}
                      className="rounded-xl bg-emerald-950/85 border border-emerald-400/50 px-3 py-1.5 text-xs font-extrabold text-emerald-200 backdrop-blur-md"
                    >
                      {p.name}
                    </span>
                  ))}
                  {unknownPeople.map((_, i) => (
                    <span
                      key={`unk_${i}`}
                      className="rounded-xl bg-amber-950/85 border border-amber-400/50 px-3 py-1.5 text-xs font-bold text-amber-200 backdrop-blur-md"
                    >
                      شخص غير مسجل
                    </span>
                  ))}
                </div>
              )}
            </>
          )}
        </div>

        {(error || localError) && (
          <div className="rounded-2xl bg-red-500/15 border border-red-400/30 px-4 py-3 text-xs text-red-200">
            {error || localError}
          </div>
        )}
        {saveNotice && (
          <div className="rounded-2xl bg-emerald-500/15 border border-emerald-400/30 px-4 py-3 text-xs text-emerald-200">
            {saveNotice}
          </div>
        )}

        {/* Instant Vision Questions */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <button
            type="button"
            disabled={!cameraActive || isAnalyzing}
            onClick={() => void onAnalyzeNow('أنا مين؟ ومين الأشخاص اللي قدامك دلوقتي؟')}
            className="flex items-center justify-center gap-2 rounded-2xl bg-emerald-500/20 border border-emerald-400/40 text-emerald-200 py-3 px-4 text-sm font-bold hover:bg-emerald-500/30 transition-colors min-h-[46px] disabled:opacity-40"
          >
            {isAnalyzing ? <Loader2 className="w-4 h-4 animate-spin" /> : <ScanFace className="w-4 h-4" />}
            <span>أنا مين / مين قدامي؟</span>
          </button>
          <button
            type="button"
            disabled={!cameraActive || isAnalyzing}
            onClick={() => void onAnalyzeNow('إيه اللي أنت شايفه قدامك دلوقتي في المكان بالتفصيل؟')}
            className="flex items-center justify-center gap-2 rounded-2xl bg-sky-500/20 border border-sky-400/40 text-sky-200 py-3 px-4 text-sm font-bold hover:bg-sky-500/30 transition-colors min-h-[46px] disabled:opacity-40"
          >
            {isAnalyzing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
            <span>إيه اللي أنت شايفه؟</span>
          </button>
        </div>

        {/* Continuous Vision Controls */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
          <button
            type="button"
            onClick={() => onToggleAutoScan(!autoScanEnabled)}
            className={`rounded-2xl px-3 py-2.5 font-semibold border transition-colors min-h-[42px] flex items-center justify-center gap-1.5 ${
              autoScanEnabled
                ? 'bg-sky-500/20 border-sky-400/40 text-sky-200'
                : 'glass-surface border-white/10 text-slate-400'
            }`}
          >
            <Eye className="w-3.5 h-3.5" />
            <span>{autoScanEnabled ? 'التعرف التلقائي: شغال' : 'التعرف التلقائي: موقوف'}</span>
          </button>

          <button
            type="button"
            onClick={() => onToggleAutoGreet(!autoGreetEnabled)}
            className={`rounded-2xl px-3 py-2.5 font-semibold border transition-colors min-h-[42px] flex items-center justify-center gap-1.5 ${
              autoGreetEnabled
                ? 'bg-emerald-500/20 border-emerald-400/40 text-emerald-200'
                : 'glass-surface border-white/10 text-slate-400'
            }`}
          >
            {autoGreetEnabled ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
            <span>{autoGreetEnabled ? 'ترحيب صوتي: شغال' : 'ترحيب صوتي: صامت'}</span>
          </button>

          <div className="glass-surface rounded-2xl px-3 py-2 flex items-center justify-between gap-2 min-h-[42px]">
            <span className="text-slate-300 font-semibold">الفحص كل:</span>
            <select
              value={scanIntervalSec}
              onChange={(e) => onChangeScanInterval(Number(e.target.value))}
              className="bg-slate-900/70 border border-white/15 rounded-lg px-2 py-1 text-xs text-slate-100"
            >
              <option value={5}>5 ثوانٍ</option>
              <option value={8}>8 ثوانٍ</option>
              <option value={15}>15 ثانية</option>
              <option value={25}>25 ثانية</option>
            </select>
          </div>
        </div>

        {/* Live Result Card */}
        {latestResult && (
          <div className="rounded-2xl p-4 glass-surface border border-sky-400/25 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-sm font-bold text-slate-100">
                {latestResult.greeting || 'تحليل المشهد المباشر'}
              </div>
              <span className="text-[11px] text-slate-400 tabular-nums">
                {new Date(latestResult.updatedAt).toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
              </span>
            </div>
            <p className="text-xs text-slate-200 leading-relaxed">{latestResult.answer || latestResult.sceneDescription}</p>
            {latestResult.objects.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 pt-1">
                <span className="text-[11px] font-bold text-slate-400">الأشياء المرصودة:</span>
                {latestResult.objects.map((obj, idx) => (
                  <span
                    key={`${obj}_${idx}`}
                    className="rounded-lg bg-white/[0.06] border border-white/10 px-2 py-0.5 text-[11px] text-sky-200"
                  >
                    {obj}
                  </span>
                ))}
              </div>
            )}
            {onAskQuestionInChat && (
              <button
                type="button"
                onClick={() => onAskQuestionInChat('إيه اللي أنت شايفه في الكاميرا دلوقتي؟')}
                className="text-[11px] font-bold text-sky-300 hover:underline pt-1"
              >
                اسألني في الدردشة عن المشهد الحالي ←
              </button>
            )}
          </div>
        )}
      </div>

      {/* Known Faces Registry + Recent Log */}
      <div className="flex flex-col gap-4">
        <div className="glass-panel rounded-3xl p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Users className="w-4 h-4 text-emerald-300 shrink-0" />
              <h3 className="text-sm font-bold text-slate-100">الأشخاص المسجلون ({knownFaces.length}/12)</h3>
            </div>
          </div>
          <p className="text-xs text-slate-400 leading-relaxed">
            سجّل نفسك أو أصحابك بالاسم؛ كل ما تظهروا أمام الكاميرا سعدون هيتعرف عليكم ويعرف يقول اسم كل واحد لو سألته «أنا مين؟».
          </p>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <input
              type="text"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="الاسم (مثلاً: أحمد)"
              maxLength={60}
              className="w-full bg-white/[0.06] border border-white/[0.12] rounded-xl px-3 py-2.5 text-xs text-slate-100 min-h-[40px]"
            />
            <input
              type="text"
              value={newRelation}
              onChange={(e) => setNewRelation(e.target.value)}
              placeholder="الوصف (مثلاً: المالك / صديق)"
              maxLength={60}
              className="w-full bg-white/[0.06] border border-white/[0.12] rounded-xl px-3 py-2.5 text-xs text-slate-100 min-h-[40px]"
            />
          </div>

          <div className="flex flex-col sm:flex-row gap-2">
            <button
              type="button"
              disabled={savingFace || !cameraActive}
              onClick={() => void handleEnrollFromCamera()}
              className="flex-1 flex items-center justify-center gap-1.5 rounded-xl bg-emerald-400 text-slate-950 font-bold px-3 py-2.5 text-xs hover:bg-emerald-300 min-h-[40px] disabled:opacity-40"
            >
              {savingFace ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <UserPlus className="w-3.5 h-3.5" />}
              <span>حفظ الوجه من الكاميرا</span>
            </button>
            <label className="glass-button flex items-center justify-center gap-1.5 rounded-xl px-3 py-2.5 text-xs font-semibold text-slate-100 cursor-pointer min-h-[40px]">
              <Upload className="w-3.5 h-3.5" />
              <span>رفع صورة</span>
              <input type="file" accept="image/*" onChange={handleEnrollFromFile} className="hidden" />
            </label>
          </div>

          <div className="space-y-2 max-h-[260px] overflow-y-auto pt-1">
            {knownFaces.length === 0 ? (
              <div className="rounded-2xl bg-white/[0.03] border border-dashed border-white/15 p-4 text-center text-xs text-slate-400">
                لسه مفيش أشخاص مسجلين. اكتب اسمك واضغط «حفظ الوجه من الكاميرا»!
              </div>
            ) : (
              knownFaces.map((face) => (
                <div
                  key={face.id}
                  className="flex items-center justify-between gap-3 glass-surface rounded-2xl p-2.5"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <img
                      src={face.photoDataUrl}
                      alt={face.name}
                      className="w-11 h-11 rounded-xl object-cover shrink-0 border border-white/15"
                    />
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-slate-100 truncate">{face.name}</div>
                      {face.relation && (
                        <div className="text-[11px] text-slate-400 truncate">{face.relation}</div>
                      )}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void onDeleteKnownFace(face.id)}
                    className="p-2 rounded-xl text-red-300 hover:bg-red-500/15 min-w-[36px] min-h-[36px] flex items-center justify-center"
                    aria-label={`حذف ${face.name}`}
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))
            )}
          </div>
        </div>

        <div className="glass-panel rounded-3xl p-5 flex-1 max-h-[260px] flex flex-col">
          <h3 className="text-sm font-bold text-slate-100 mb-3">سجل الرؤية والتعرف</h3>
          <div className="flex-1 overflow-y-auto space-y-2.5">
            {guardLogs.length === 0 ? (
              <p className="text-xs text-slate-400 text-center py-6">لا توجد أحداث مسجلة بعد</p>
            ) : (
              guardLogs.slice(0, 12).map((log) => (
                <div key={log.id} className="glass-surface rounded-2xl p-3">
                  <div className="flex items-center justify-between gap-2 text-[11px] mb-1">
                    <span className={`font-bold ${log.recognized ? 'text-emerald-300' : 'text-sky-200'}`}>
                      {log.recognized ? 'تعرّف على شخص معروف' : 'وصف مشهد'}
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
    </div>
  );
};
