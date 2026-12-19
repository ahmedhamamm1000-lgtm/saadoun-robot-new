import React, { useEffect, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  Maximize2,
  RefreshCw,
  Share2,
  Sparkles,
  Wand2,
  X,
  FileText,
} from 'lucide-react';

export interface PendingImageGenState {
  prompt: string;
  isEdit: boolean;
  aspectRatio: string;
  startedAt: number;
  completing: boolean;
}

function getAspectClass(aspectRatio?: string): string {
  switch (aspectRatio) {
    case '16:9':
      return 'aspect-video';
    case '9:16':
      return 'aspect-[9/14] max-w-[260px]';
    case '4:3':
      return 'aspect-[4/3]';
    case '3:4':
      return 'aspect-[3/4] max-w-[290px]';
    default:
      return 'aspect-square max-w-[340px]';
  }
}

function getStageText(pct: number, isEdit: boolean): string {
  if (pct >= 100) return 'تمت الصورة بنجاح!';
  if (pct >= 92) return 'لمسات أخيرة وبتظهر حالاً...';
  if (pct >= 72) return 'تحسين الجودة وتوازن الإضاءة...';
  if (pct >= 45) return isEdit ? 'تطبيق التعديل بدقة على الصورة...' : 'تشكيل التفاصيل الدقيقة والألوان...';
  if (pct >= 20) return isEdit ? 'قراءة عناصر الصورة الأصلية...' : 'تجهيز التكوين والمشهد الفني...';
  return isEdit ? 'فهم التعديل المطلوب...' : 'فهم الوصف وإعداد التصميم...';
}

export const ImageGenerationProgressCard: React.FC<{
  state: PendingImageGenState;
  robotName: string;
}> = ({ state, robotName }) => {
  const [progress, setProgress] = useState(0);

  useEffect(() => {
    if (state.completing) {
      setProgress(100);
      return;
    }
    setProgress(2);
    const interval = setInterval(() => {
      setProgress((prev) => {
        if (prev >= 96) return 96;
        // Fast start, smooth easing toward 96% like Gemini / ChatGPT image cards
        const step =
          prev < 25 ? 4.5 : prev < 55 ? 2.6 : prev < 80 ? 1.4 : 0.65;
        return Math.min(96, Number((prev + step).toFixed(1)));
      });
    }, 180);
    return () => clearInterval(interval);
  }, [state.startedAt, state.completing]);

  const pct = Math.round(progress);
  const aspectCls = getAspectClass(state.aspectRatio);

  return (
    <div className="flex gap-3 flex-row-reverse">
      <div className="w-9 h-9 rounded-2xl overflow-hidden shrink-0 glass-surface flex items-center justify-center text-xs font-bold text-violet-300">
        <Sparkles className="w-4 h-4 animate-pulse" />
      </div>

      <div className="max-w-[90%] sm:max-w-[78%] w-full rounded-3xl glass-surface p-3.5 sm:p-4 space-y-3">
        <div className="flex items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-1.5 font-bold text-violet-200 min-w-0">
            <Sparkles className="w-3.5 h-3.5 shrink-0 text-sky-300 image-sparkle-spin" />
            <span className="truncate">
              {state.isEdit ? `${robotName} بيعدّل الصورة` : `${robotName} بيصنع الصورة`}
            </span>
          </div>
          <span className="font-mono font-extrabold text-sky-300 tabular-nums shrink-0 text-sm">
            {pct}%
          </span>
        </div>

        {/* Gemini / ChatGPT style luminous shimmering rounded card */}
        <div
          className={`relative w-full ${aspectCls} rounded-2xl overflow-hidden border border-white/15 image-shimmer-card flex flex-col items-center justify-center p-5 text-center select-none`}
          role="progressbar"
          aria-valuenow={pct}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label="نسبة إنشاء الصورة"
        >
          <div className="image-shimmer-sweep pointer-events-none" />

          {/* Glowing center 4-point Gemini-inspired sparkle emblem */}
          <div className="relative z-10 flex flex-col items-center gap-3">
            <div className="relative w-16 h-16 flex items-center justify-center">
              <div className="absolute inset-0 rounded-full bg-gradient-to-tr from-sky-400/40 via-violet-400/45 to-cyan-300/35 blur-xl image-sparkle-pulse" />
              <svg
                viewBox="0 0 64 64"
                className="relative w-12 h-12 drop-shadow-[0_0_16px_rgba(125,211,252,0.75)] image-sparkle-pulse"
                aria-hidden="true"
              >
                <defs>
                  <linearGradient id="saadounSparkleGrad" x1="0%" y1="0%" x2="100%" y2="100%">
                    <stop offset="0%" stopColor="#7DD3FC" />
                    <stop offset="50%" stopColor="#C4B5FD" />
                    <stop offset="100%" stopColor="#67E8F9" />
                  </linearGradient>
                </defs>
                <path
                  d="M32 4 C34.5 20.5, 43.5 29.5, 60 32 C43.5 34.5, 34.5 43.5, 32 60 C29.5 43.5, 20.5 34.5, 4 32 C20.5 29.5, 29.5 20.5, 32 4 Z"
                  fill="url(#saadounSparkleGrad)"
                />
              </svg>
            </div>

            <div className="space-y-1">
              <div className="text-2xl sm:text-3xl font-black tracking-tight tabular-nums bg-gradient-to-r from-sky-200 via-violet-200 to-cyan-200 bg-clip-text text-transparent">
                {pct}%
              </div>
              <p className="text-[11.5px] sm:text-xs font-semibold text-slate-100/90 drop-shadow-sm">
                {getStageText(pct, state.isEdit)}
              </p>
            </div>
          </div>

          {/* Bottom sleek progress bar */}
          <div className="absolute bottom-3 left-3 right-3 h-1.5 rounded-full bg-white/15 overflow-hidden z-10">
            <div
              className="h-full rounded-full bg-gradient-to-r from-sky-400 via-violet-400 to-cyan-300 transition-[width] duration-200 ease-out"
              style={{ width: `${pct}%` }}
            />
          </div>
        </div>

        <p className="text-[11px] text-slate-400 line-clamp-2 leading-relaxed">
          الوصف: {state.prompt}
        </p>
      </div>
    </div>
  );
};

async function dataUrlToBlob(url: string): Promise<Blob> {
  const res = await fetch(url);
  return await res.blob();
}

export const GeneratedImageCard: React.FC<{
  id: string;
  imageUrl: string;
  robotName: string;
  prompt?: string;
  sourceImageUrl?: string | null;
  aspectRatio?: string;
  onEdit: (imageUrl: string, defaultPrompt?: string) => void;
  onRegenerate?: (prompt: string, sourceImageUrl?: string | null, aspectRatio?: string) => void;
  onEnhance?: (imageUrl: string) => void;
  onSetRobotAvatar?: (imageUrl: string) => void;
}> = ({
  id,
  imageUrl,
  robotName,
  prompt,
  sourceImageUrl,
  aspectRatio,
  onEdit,
  onRegenerate,
  onEnhance,
  onSetRobotAvatar,
}) => {
  const [zoomOpen, setZoomOpen] = useState(false);
  const [copiedImg, setCopiedImg] = useState(false);
  const [copiedPrompt, setCopiedPrompt] = useState(false);
  const [downloaded, setDownloaded] = useState(false);
  const [avatarSet, setAvatarSet] = useState(false);

  useEffect(() => {
    if (!zoomOpen) return;
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') setZoomOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [zoomOpen]);

  const handleDownload = async () => {
    try {
      const a = document.createElement('a');
      a.href = imageUrl;
      const ext = imageUrl.includes('image/jpeg') ? 'jpg' : imageUrl.includes('image/webp') ? 'webp' : 'png';
      a.download = `saadoun-image-${id}.${ext}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setDownloaded(true);
      setTimeout(() => setDownloaded(false), 1800);
    } catch {
      // Fallback
    }
  };

  const handleCopyImage = async () => {
    try {
      const blob = await dataUrlToBlob(imageUrl);
      const pngBlob =
        blob.type === 'image/png' ? blob : blob;
      if (navigator.clipboard && typeof ClipboardItem !== 'undefined') {
        await navigator.clipboard.write([new ClipboardItem({ [pngBlob.type || 'image/png']: pngBlob })]);
        setCopiedImg(true);
        setTimeout(() => setCopiedImg(false), 1800);
      }
    } catch {
      // Ignore if browser blocks image clipboard
    }
  };

  const handleShare = async () => {
    try {
      const blob = await dataUrlToBlob(imageUrl);
      const file = new File([blob], `saadoun-${id}.png`, { type: blob.type || 'image/png' });
      if (navigator.share && (!navigator.canShare || navigator.canShare({ files: [file] }))) {
        await navigator.share({
          files: [file],
          title: `صورة من ${robotName}`,
          text: prompt || `صورة تم تصميمها بواسطة ${robotName}`,
        });
      }
    } catch {
      // User cancelled or unsupported
    }
  };

  const handleCopyPrompt = async () => {
    if (!prompt) return;
    try {
      await navigator.clipboard.writeText(prompt);
      setCopiedPrompt(true);
      setTimeout(() => setCopiedPrompt(false), 1800);
    } catch {
      // Ignore
    }
  };

  const canShare =
    typeof navigator !== 'undefined' && typeof navigator.share === 'function';

  return (
    <div className="space-y-2.5 image-reveal-in">
      {/* Main image container with overlay quick controls */}
      <div className="relative group rounded-2xl overflow-hidden border border-white/15 bg-slate-950/60 max-w-md shadow-xl">
        <button
          type="button"
          onClick={() => setZoomOpen(true)}
          className="block w-full text-left cursor-zoom-in focus:outline-none"
          title="اضغط للتكبير ومعاينة الصورة كاملة"
        >
          <img
            src={imageUrl}
            alt={prompt || 'صورة تم تصميمها بالذكاء الاصطناعي'}
            className="w-full h-auto object-contain max-h-[420px] transition-transform duration-300 group-hover:scale-[1.015]"
          />
        </button>

        {/* Top floating overlay icons */}
        <div className="absolute top-2.5 left-2.5 flex items-center gap-1.5 opacity-95 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity">
          <button
            type="button"
            onClick={() => setZoomOpen(true)}
            title="معاينة بحجم كامل"
            aria-label="تكبير الصورة"
            className="rounded-xl bg-slate-950/75 hover:bg-slate-950/95 backdrop-blur-md border border-white/20 p-2 text-white shadow-lg"
          >
            <Maximize2 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => void handleDownload()}
            title="تحميل الصورة"
            aria-label="تحميل الصورة"
            className="rounded-xl bg-sky-500/90 hover:bg-sky-400 backdrop-blur-md p-2 text-slate-950 shadow-lg"
          >
            {downloaded ? <Check className="w-3.5 h-3.5" /> : <Download className="w-3.5 h-3.5" />}
          </button>
        </div>
      </div>

      {/* Full action toolbar neatly surrounding the image */}
      <div className="flex flex-wrap items-center gap-1.5 max-w-md">
        <button
          type="button"
          onClick={() => void handleDownload()}
          className="inline-flex items-center gap-1.5 rounded-xl bg-sky-400 hover:bg-sky-300 text-slate-950 px-3 py-1.5 text-[11px] font-bold transition-colors min-h-[34px]"
        >
          {downloaded ? <Check className="w-3.5 h-3.5" /> : <Download className="w-3.5 h-3.5" />}
          <span>{downloaded ? 'تم التحميل' : 'تحميل'}</span>
        </button>

        <button
          type="button"
          onClick={() => onEdit(imageUrl, prompt)}
          className="glass-button inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-[11px] font-bold text-violet-200 hover:text-white min-h-[34px]"
        >
          <Wand2 className="w-3.5 h-3.5" />
          <span>تعديل</span>
        </button>

        {onEnhance && (
          <button
            type="button"
            onClick={() => onEnhance(imageUrl)}
            className="glass-button inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-[11px] font-bold text-cyan-200 hover:text-white min-h-[34px]"
            title="تحسين الإضاءة والدقة والتفاصيل"
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>تحسين</span>
          </button>
        )}

        {onRegenerate && prompt && (
          <button
            type="button"
            onClick={() => onRegenerate(prompt, sourceImageUrl, aspectRatio)}
            className="glass-button inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-[11px] font-bold text-slate-200 hover:text-white min-h-[34px]"
            title="إعادة توليد نسخة جديدة"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>إعادة</span>
          </button>
        )}

        <button
          type="button"
          onClick={() => void handleCopyImage()}
          className="glass-button inline-flex items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-[11px] font-semibold text-slate-200 hover:text-white min-h-[34px]"
          title="نسخ الصورة للحافظة"
        >
          {copiedImg ? <Check className="w-3.5 h-3.5 text-emerald-300" /> : <Copy className="w-3.5 h-3.5" />}
          <span>{copiedImg ? 'تم النسخ' : 'نسخ'}</span>
        </button>

        {canShare && (
          <button
            type="button"
            onClick={() => void handleShare()}
            className="glass-button inline-flex items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-[11px] font-semibold text-slate-200 hover:text-white min-h-[34px]"
            title="مشاركة الصورة"
          >
            <Share2 className="w-3.5 h-3.5" />
            <span>مشاركة</span>
          </button>
        )}

        {prompt && (
          <button
            type="button"
            onClick={() => void handleCopyPrompt()}
            className="glass-button inline-flex items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-[11px] font-semibold text-slate-300 hover:text-white min-h-[34px]"
            title="نسخ الوصف"
          >
            {copiedPrompt ? <Check className="w-3.5 h-3.5 text-emerald-300" /> : <FileText className="w-3.5 h-3.5" />}
            <span>{copiedPrompt ? 'نُسخ الوصف' : 'الوصف'}</span>
          </button>
        )}

        {onSetRobotAvatar && (
          <button
            type="button"
            onClick={() => {
              onSetRobotAvatar(imageUrl);
              setAvatarSet(true);
              setTimeout(() => setAvatarSet(false), 2000);
            }}
            className="glass-button inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-[11px] font-bold text-emerald-200 hover:text-white min-h-[34px]"
          >
            {avatarSet ? <Check className="w-3.5 h-3.5" /> : <Sparkles className="w-3.5 h-3.5" />}
            <span>{avatarSet ? 'تم التعيين!' : `صورة ${robotName}`}</span>
          </button>
        )}
      </div>

      {/* Fullscreen Lightbox Modal */}
      {zoomOpen && (
        <div
          className="fixed inset-0 z-[100] bg-slate-950/90 backdrop-blur-xl flex flex-col items-center justify-between p-4 sm:p-6"
          onClick={() => setZoomOpen(false)}
          role="dialog"
          aria-modal="true"
          aria-label="معاينة الصورة كاملة"
        >
          <div className="w-full max-w-5xl flex items-center justify-between gap-3" onClick={(e) => e.stopPropagation()}>
            <p className="text-xs sm:text-sm text-slate-200 truncate font-semibold">
              {prompt || `صورة من ${robotName}`}
            </p>
            <button
              type="button"
              onClick={() => setZoomOpen(false)}
              className="glass-button rounded-2xl p-2.5 text-white hover:bg-white/20 min-h-[42px] min-w-[42px] flex items-center justify-center"
              aria-label="إغلاق المعاينة"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <div
            className="flex-1 min-h-0 flex items-center justify-center w-full py-4"
            onClick={(e) => e.stopPropagation()}
          >
            <img
              src={imageUrl}
              alt={prompt || 'معاينة الصورة'}
              className="max-w-full max-h-full rounded-2xl object-contain shadow-2xl border border-white/10"
            />
          </div>

          <div className="flex flex-wrap items-center justify-center gap-2" onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              onClick={() => void handleDownload()}
              className="inline-flex items-center gap-1.5 rounded-2xl bg-sky-400 hover:bg-sky-300 text-slate-950 font-bold px-5 py-2.5 text-xs sm:text-sm min-h-[44px]"
            >
              <Download className="w-4 h-4" />
              <span>تحميل الصورة</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setZoomOpen(false);
                onEdit(imageUrl, prompt);
              }}
              className="glass-button inline-flex items-center gap-1.5 rounded-2xl px-4 py-2.5 text-xs sm:text-sm font-bold text-violet-200 min-h-[44px]"
            >
              <Wand2 className="w-4 h-4" />
              <span>تعديل الصورة</span>
            </button>
            {onSetRobotAvatar && (
              <button
                type="button"
                onClick={() => {
                  onSetRobotAvatar(imageUrl);
                  setZoomOpen(false);
                }}
                className="glass-button inline-flex items-center gap-1.5 rounded-2xl px-4 py-2.5 text-xs sm:text-sm font-bold text-emerald-200 min-h-[44px]"
              >
                <Sparkles className="w-4 h-4" />
                <span>تعيين كصورة {robotName}</span>
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
