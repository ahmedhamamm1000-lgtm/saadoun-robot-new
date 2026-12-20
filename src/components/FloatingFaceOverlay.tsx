import React, { useEffect, useRef, useState } from 'react';
import {
  GripHorizontal,
  Minimize2,
  Maximize2,
  X,
  Mic,
  MicOff,
  VolumeX,
  PictureInPicture2,
  Loader2,
  Expand,
} from 'lucide-react';
import { FaceTheme, FloatingFacePosition, RobotAccessory, RobotGesture, RobotMood } from '../types';
import { SaadounFace } from './SaadounFace';

interface FloatingFaceOverlayProps {
  open: boolean;
  robotName: string;
  mood: RobotMood;
  gesture?: RobotGesture | null;
  positionCmd?: { id: number; target: FloatingFacePosition } | null;
  accessory: RobotAccessory;
  accessories?: RobotAccessory[];
  theme: FaceTheme;
  customColor?: string | null;
  audioLevelRef: React.MutableRefObject<number>;
  spectrumRef: React.MutableRefObject<number[]>;
  useCustomAvatar: boolean;
  customAvatarUrl: string | null;
  animationSpeed: number;
  motionIntensity: number;
  isLiveActive?: boolean;
  isConnecting?: boolean;
  isMuted?: boolean;
  isSpeaking?: boolean;
  onToggleLive?: () => void;
  onToggleMute?: () => void;
  onStopSpeaking?: () => void;
  onTogglePiP?: () => void;
  onToggleFullscreen?: () => void;
  onRestoreFull?: () => void;
  onClose: () => void;
}

const SIZES = [
  { id: 'sm', label: 'S', scale: 0.44, width: 210 },
  { id: 'md', label: 'M', scale: 0.56, width: 256 },
  { id: 'lg', label: 'L', scale: 0.7, width: 300 },
] as const;

export const FloatingFaceOverlay: React.FC<FloatingFaceOverlayProps> = ({
  open,
  robotName,
  mood,
  gesture = null,
  positionCmd = null,
  accessory,
  accessories,
  theme,
  customColor = null,
  audioLevelRef,
  spectrumRef,
  useCustomAvatar,
  customAvatarUrl,
  animationSpeed,
  motionIntensity,
  isLiveActive = false,
  isConnecting = false,
  isMuted = false,
  isSpeaking = false,
  onToggleLive,
  onToggleMute,
  onStopSpeaking,
  onTogglePiP,
  onToggleFullscreen,
  onRestoreFull,
  onClose,
}) => {
  const [sizeIdx, setSizeIdx] = useState<number>(1);
  const [isAnimatingMove, setIsAnimatingMove] = useState(false);
  const [pos, setPos] = useState<{ x: number; y: number }>(() => ({
    x: typeof window !== 'undefined' ? Math.max(8, window.innerWidth - 268) : 16,
    y: 74,
  }));
  const overlayRef = useRef<HTMLDivElement>(null);
  const posRef = useRef(pos);
  posRef.current = pos;
  const sizeIdxRef = useRef(sizeIdx);
  sizeIdxRef.current = sizeIdx;
  const dragRef = useRef<{
    active: boolean;
    pointerId: number | null;
    startX: number;
    startY: number;
    origX: number;
    origY: number;
  }>({
    active: false,
    pointerId: null,
    startX: 0,
    startY: 0,
    origX: 0,
    origY: 0,
  });

  const getBounds = () => {
    const curW = (SIZES[sizeIdxRef.current] || SIZES[1]).width;
    const curH = overlayRef.current?.offsetHeight || 295;
    const pad = 4;
    return {
      minX: pad,
      minY: pad,
      maxX: Math.max(pad, window.innerWidth - curW - pad),
      maxY: Math.max(pad, window.innerHeight - curH - pad),
    };
  };

  const clampPos = (x: number, y: number) => {
    const { minX, minY, maxX, maxY } = getBounds();
    return {
      x: Math.max(minX, Math.min(maxX, x)),
      y: Math.max(minY, Math.min(maxY, y)),
    };
  };

  const beginDrag = (e: React.PointerEvent<HTMLElement>) => {
    setIsAnimatingMove(false);
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch { /* ignore */ }
    dragRef.current = {
      active: true,
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      origX: posRef.current.x,
      origY: posRef.current.y,
    };
  };

  const endDrag = (e: React.PointerEvent<HTMLElement>) => {
    if (dragRef.current.pointerId === e.pointerId) {
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch { /* ignore */ }
    }
    dragRef.current.active = false;
    dragRef.current.pointerId = null;
  };

  useEffect(() => {
    const onMove = (ev: PointerEvent) => {
      if (!dragRef.current.active) return;
      const dx = ev.clientX - dragRef.current.startX;
      const dy = ev.clientY - dragRef.current.startY;
      setPos(clampPos(dragRef.current.origX + dx, dragRef.current.origY + dy));
    };
    const onUp = () => {
      dragRef.current.active = false;
      dragRef.current.pointerId = null;
    };
    const onResize = () => {
      setPos((prev) => clampPos(prev.x, prev.y));
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    window.addEventListener('resize', onResize);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      window.removeEventListener('resize', onResize);
    };
  }, []);

  // Re-clamp when size changes
  useEffect(() => {
    if (!open) return;
    setPos((prev) => clampPos(prev.x, prev.y));
  }, [sizeIdx, open]);

  // Execute voice / chat directional move commands smoothly across the entire screen
  useEffect(() => {
    if (!positionCmd || !open || typeof window === 'undefined') return;
    const { minX, minY, maxX, maxY } = getBounds();
    const midX = Math.round((minX + maxX) / 2);
    const midY = Math.round((minY + maxY) / 2);
    const stepX = Math.max(80, Math.round(window.innerWidth * 0.22));
    const stepY = Math.max(70, Math.round(window.innerHeight * 0.2));
    const cur = posRef.current;

    let next = cur;
    switch (positionCmd.target) {
      case 'right':
        next = { x: maxX, y: cur.y };
        break;
      case 'left':
        next = { x: minX, y: cur.y };
        break;
      case 'center':
        next = { x: midX, y: midY };
        break;
      case 'top':
        next = { x: midX, y: minY + 54 <= maxY ? minY + 54 : minY };
        break;
      case 'bottom':
        next = { x: midX, y: maxY };
        break;
      case 'top_right':
        next = { x: maxX, y: minY + 54 <= maxY ? minY + 54 : minY };
        break;
      case 'top_left':
        next = { x: minX, y: minY + 54 <= maxY ? minY + 54 : minY };
        break;
      case 'bottom_right':
        next = { x: maxX, y: maxY };
        break;
      case 'bottom_left':
        next = { x: minX, y: maxY };
        break;
      case 'right_step':
        next = { x: cur.x + stepX, y: cur.y };
        break;
      case 'left_step':
        next = { x: cur.x - stepX, y: cur.y };
        break;
      case 'up_step':
        next = { x: cur.x, y: cur.y - stepY };
        break;
      case 'down_step':
        next = { x: cur.x, y: cur.y + stepY };
        break;
      case 'random':
        next = {
          x: Math.round(minX + Math.random() * Math.max(1, maxX - minX)),
          y: Math.round(minY + Math.random() * Math.max(1, maxY - minY)),
        };
        break;
      default:
        break;
    }

    setIsAnimatingMove(true);
    setPos(clampPos(next.x, next.y));
    const timer = setTimeout(() => setIsAnimatingMove(false), 460);
    return () => clearTimeout(timer);
  }, [positionCmd, open]);

  if (!open) return null;
  const curSize = SIZES[sizeIdx] || SIZES[1];

  return (
    <div
      ref={overlayRef}
      style={{
        left: `${pos.x}px`,
        top: `${pos.y}px`,
        width: `${curSize.width}px`,
        transition: isAnimatingMove
          ? 'left 420ms cubic-bezier(0.22, 1, 0.36, 1), top 420ms cubic-bezier(0.22, 1, 0.36, 1)'
          : 'none',
      }}
      className="fixed z-50 select-none bg-transparent pointer-events-none flex flex-col items-center"
      aria-label={`وجه ${robotName} العائم الشفاف`}
    >
      {/* Top drag & size bar */}
      <div className="pointer-events-auto w-full flex items-center justify-between gap-1 px-2 py-1 mb-1 rounded-full bg-slate-950/65 hover:bg-slate-950/85 backdrop-blur-md border border-white/15 text-slate-100 transition-colors">
        <button
          type="button"
          onPointerDown={beginDrag}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
          className="flex-1 flex items-center gap-1 cursor-grab active:cursor-grabbing text-[10.5px] font-bold px-1.5 py-0.5 touch-none"
          title="اسحب لتحريك الوجه في أي مكان بالشاشة"
        >
          <GripHorizontal className="w-3.5 h-3.5 text-sky-300 shrink-0" />
          <span className="truncate max-w-[100px]">{robotName}</span>
        </button>

        <div className="flex items-center gap-0.5">
          <button
            type="button"
            onClick={() => setSizeIdx((prev) => Math.max(0, prev - 1))}
            disabled={sizeIdx === 0}
            className="p-1 rounded-full hover:bg-white/15 disabled:opacity-35"
            aria-label="تصغير الوجه العائم"
          >
            <Minimize2 className="w-3 h-3" />
          </button>
          <button
            type="button"
            onClick={() => setSizeIdx((prev) => Math.min(SIZES.length - 1, prev + 1))}
            disabled={sizeIdx === SIZES.length - 1}
            className="p-1 rounded-full hover:bg-white/15 disabled:opacity-35"
            aria-label="تكبير الوجه العائم"
          >
            <Maximize2 className="w-3 h-3" />
          </button>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-full hover:bg-red-500/35 text-red-200"
            aria-label="إخفاء الوجه العائم"
          >
            <X className="w-3 h-3" />
          </button>
        </div>
      </div>

      {/* Completely transparent draggable floating live face */}
      <div
        onPointerDown={beginDrag}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        className="pointer-events-auto flex items-center justify-center bg-transparent cursor-grab active:cursor-grabbing touch-none"
        title="اسحب الوجه لتحريكه في أي مكان بالشاشة"
      >
        <div
          style={{
            transform: `scale(${curSize.scale})`,
            transformOrigin: 'top center',
            height: `${Math.round(255 * curSize.scale)}px`,
          }}
          className="flex items-start justify-center pointer-events-none"
        >
          <SaadounFace
            robotName={robotName}
            mood={mood}
            gesture={gesture}
            accessory={accessory}
            accessories={accessories}
            theme={theme}
            customColor={customColor}
            audioLevelRef={audioLevelRef}
            spectrumRef={spectrumRef}
            useCustomAvatar={useCustomAvatar}
            customAvatarUrl={customAvatarUrl}
            fullscreen={false}
            faceScale={1}
            faceOffsetY={0}
            animationSpeed={animationSpeed}
            motionIntensity={motionIntensity}
          />
        </div>
      </div>

      {/* Full face controls bar ALWAYS visible underneath the transparent floating face */}
      <div className="pointer-events-auto w-full mt-1 rounded-2xl bg-slate-950/70 backdrop-blur-md border border-white/15 p-1.5 space-y-1.5 shadow-xl">
        {onToggleLive && (
          <button
            type="button"
            onClick={onToggleLive}
            className={`w-full flex items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-[11.5px] font-bold transition-colors min-h-[36px] ${
              isLiveActive || isConnecting
                ? 'bg-red-500/85 hover:bg-red-500 text-white'
                : 'bg-sky-400 hover:bg-sky-300 text-slate-950'
            }`}
          >
            {isConnecting ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : isLiveActive ? (
              <MicOff className="w-3.5 h-3.5" />
            ) : (
              <Mic className="w-3.5 h-3.5" />
            )}
            <span>
              {isLiveActive || isConnecting ? 'إيقاف التحدث' : `تحدث مع ${robotName} مباشر`}
            </span>
          </button>
        )}

        <div className="grid grid-cols-4 gap-1">
          {onToggleMute && (
            <button
              type="button"
              onClick={onToggleMute}
              disabled={!isLiveActive}
              title={isMuted ? 'إلغاء كتم الميكروفون' : 'كتم الميكروفون'}
              className={`flex items-center justify-center gap-1 rounded-xl py-1.5 text-[10px] font-semibold transition-colors disabled:opacity-40 ${
                isMuted
                  ? 'bg-amber-500/30 text-amber-200 border border-amber-400/40'
                  : 'bg-white/10 hover:bg-white/20 text-slate-100'
              }`}
            >
              {isMuted ? <MicOff className="w-3 h-3" /> : <Mic className="w-3 h-3" />}
              <span>{isMuted ? 'مكتوم' : 'كتم'}</span>
            </button>
          )}
          {onStopSpeaking && (
            <button
              type="button"
              onClick={onStopSpeaking}
              title="إسكات النطق فوراً"
              className={`flex items-center justify-center gap-1 rounded-xl py-1.5 text-[10px] font-semibold transition-colors ${
                isSpeaking
                  ? 'bg-sky-400/30 text-sky-100 border border-sky-400/40'
                  : 'bg-white/10 hover:bg-white/20 text-slate-200'
              }`}
            >
              <VolumeX className="w-3 h-3" />
              <span>إسكات</span>
            </button>
          )}
          {onTogglePiP && (
            <button
              type="button"
              onClick={onTogglePiP}
              title="نافذة عائمة خارج التطبيق (PiP)"
              className="flex items-center justify-center gap-1 rounded-xl py-1.5 text-[10px] font-semibold bg-white/10 hover:bg-white/20 text-slate-200"
            >
              <PictureInPicture2 className="w-3 h-3" />
              <span>PiP</span>
            </button>
          )}
          {onToggleFullscreen && (
            <button
              type="button"
              onClick={onToggleFullscreen}
              title="ملء الشاشة"
              className="flex items-center justify-center gap-1 rounded-xl py-1.5 text-[10px] font-semibold bg-white/10 hover:bg-white/20 text-slate-200"
            >
              <Maximize2 className="w-3 h-3" />
              <span>ملء</span>
            </button>
          )}
        </div>

        {onRestoreFull && (
          <button
            type="button"
            onClick={onRestoreFull}
            className="w-full flex items-center justify-center gap-1.5 rounded-xl px-3 py-1.5 text-[11px] font-bold bg-sky-400/15 hover:bg-sky-400/25 border border-sky-400/35 text-sky-200 transition-colors"
            title="إرجاع الوجه والتطبيق كامل للشاشة"
          >
            <Expand className="w-3.5 h-3.5" />
            <span>إرجاع النافذة كاملة</span>
          </button>
        )}
      </div>
    </div>
  );
};
