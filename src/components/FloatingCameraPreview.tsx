import React, { useEffect, useRef } from 'react';
import { CameraOff, Maximize2 } from 'lucide-react';
import type { LiveVisionResult } from '../types';

interface FloatingCameraPreviewProps {
  active: boolean;
  hidden: boolean;
  streamRef: React.MutableRefObject<MediaStream | null>;
  facingMode: 'user' | 'environment';
  latestResult: LiveVisionResult | null;
  isAnalyzing: boolean;
  onExpand: () => void;
  onStop: () => void;
}

export const FloatingCameraPreview: React.FC<FloatingCameraPreviewProps> = ({
  active,
  hidden,
  streamRef,
  facingMode,
  latestResult,
  isAnalyzing,
  onExpand,
  onStop,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    const video = videoRef.current;
    if (active && !hidden && video && streamRef.current) {
      if (video.srcObject !== streamRef.current) {
        video.srcObject = streamRef.current;
      }
      void video.play().catch(() => undefined);
    }
  }, [active, hidden, streamRef]);

  if (!active || hidden) return null;

  const matchedNames = (latestResult?.people || []).filter((p) => p.matched).map((p) => p.name);
  const badgeText = isAnalyzing
    ? 'جاري التحليل...'
    : matchedNames.length > 0
      ? matchedNames.join('، ')
      : 'رؤية حية';

  return (
    <div className="fixed bottom-20 lg:bottom-5 left-4 z-40 w-36 sm:w-44 rounded-2xl overflow-hidden border border-emerald-400/40 bg-slate-950/90 shadow-2xl backdrop-blur-md">
      <div className="relative aspect-[4/3] w-full bg-black">
        <video
          ref={videoRef}
          playsInline
          muted
          autoPlay
          className={`w-full h-full object-cover ${facingMode === 'user' ? 'scale-x-[-1]' : ''}`}
        />
        <div className="absolute top-1.5 right-1.5 left-1.5 flex items-center justify-between gap-1">
          <span className="flex items-center gap-1 rounded-lg bg-slate-950/80 px-1.5 py-0.5 text-[10px] font-bold text-emerald-200 max-w-[85%] truncate">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse shrink-0" />
            <span className="truncate">{badgeText}</span>
          </span>
        </div>
        <div className="absolute bottom-1.5 right-1.5 left-1.5 flex items-center justify-between gap-1">
          <button
            type="button"
            onClick={onExpand}
            className="rounded-lg bg-slate-950/80 p-1.5 text-sky-200 hover:bg-sky-500/30 transition-colors"
            title="فتح شاشة الكاميرا الكاملة"
            aria-label="فتح شاشة الكاميرا"
          >
            <Maximize2 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={onStop}
            className="rounded-lg bg-red-950/85 p-1.5 text-red-200 hover:bg-red-500/40 transition-colors"
            title="إيقاف الكاميرا"
            aria-label="إيقاف الكاميرا"
          >
            <CameraOff className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
};
