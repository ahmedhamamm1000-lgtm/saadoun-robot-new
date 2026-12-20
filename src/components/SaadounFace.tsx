import React, { useEffect, useRef, useState } from 'react';
import { FaceTheme, RobotAccessory, RobotGesture, RobotMood } from '../types';
import { FACE_THEMES } from '../lib/persona';
import { normalizeAccessories } from '../lib/accessories';

interface SaadounFaceProps {
  robotName?: string;
  mood: RobotMood;
  gesture?: RobotGesture | null;
  accessory: RobotAccessory;
  accessories?: RobotAccessory[];
  theme: FaceTheme;
  customColor?: string | null;
  audioLevelRef: React.MutableRefObject<number>;
  spectrumRef: React.MutableRefObject<number[]>;
  useCustomAvatar?: boolean;
  customAvatarUrl?: string | null;
  fullscreen?: boolean;
  faceScale?: number;
  faceOffsetY?: number;
  animationSpeed?: number;
  motionIntensity?: number;
}

function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '');
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export const SaadounFace: React.FC<SaadounFaceProps> = ({
  robotName = 'سعدون',
  mood,
  gesture = null,
  accessory,
  accessories,
  theme,
  customColor = null,
  audioLevelRef,
  spectrumRef,
  useCustomAvatar = false,
  customAvatarUrl = null,
  fullscreen = false,
  faceScale = 1,
  faceOffsetY = 0,
  animationSpeed = 1,
  motionIntensity = 1,
}) => {
  const activeAccessories = new Set(normalizeAccessories(accessory, accessories));
  const hasHalo = activeAccessories.has('halo');
  const hasHelmet = activeAccessories.has('helmet');
  const hasHeadset = activeAccessories.has('headset');
  const hasGlasses = activeAccessories.has('glasses');
  const hasBowtie = activeAccessories.has('bowtie');
  const themeConfig = FACE_THEMES.find((t) => t.id === theme) || FACE_THEMES[0];
  const validCustomHex = customColor && /^#[0-9a-fA-F]{6}$/.test(customColor) ? customColor : null;
  const basePrimary = validCustomHex || themeConfig.primary;
  const baseGlow = validCustomHex ? hexToRgba(validCustomHex, 0.45) : themeConfig.glow;
  const primaryColor =
    mood === 'alert'
      ? '#F87171'
      : mood === 'sad'
        ? '#93C5FD'
        : mood === 'calm'
          ? '#6EE7B7'
          : mood === 'happy'
            ? validCustomHex || themeConfig.secondary
            : basePrimary;
  const glowColor =
    mood === 'alert'
      ? 'rgba(248, 113, 113, 0.5)'
      : mood === 'sad'
        ? 'rgba(147, 197, 253, 0.35)'
        : baseGlow;

  const containerRef = useRef<HTMLDivElement>(null);
  const mouthBarsRef = useRef<(SVGLineElement | null)[]>([]);
  const pulseRingRef = useRef<SVGCircleElement | null>(null);
  const [gaze, setGaze] = useState({ x: 0, y: 0 });
  const [isBlinking, setIsBlinking] = useState(false);

  useEffect(() => {
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced) return;

    let timeoutId: ReturnType<typeof setTimeout>;
    const scheduleBlink = () => {
      const baseDelay = (2600 + Math.random() * 3400) / Math.max(0.5, animationSpeed);
      timeoutId = setTimeout(() => {
        if (mood !== 'sleeping') {
          setIsBlinking(true);
          setTimeout(() => setIsBlinking(false), 140);
        }
        scheduleBlink();
      }, baseDelay);
    };
    scheduleBlink();
    return () => clearTimeout(timeoutId);
  }, [mood, animationSpeed]);

  useEffect(() => {
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced) {
      setGaze({ x: 0, y: 0 });
      return;
    }
    if (mood === 'thinking') {
      setGaze({ x: -10 * motionIntensity, y: -9 * motionIntensity });
      return;
    }
    if (mood === 'sad') {
      setGaze({ x: 0, y: 8 * motionIntensity });
      return;
    }
    if (mood === 'sleeping') {
      setGaze({ x: 0, y: 6 });
      return;
    }
    const handleMove = (e: PointerEvent) => {
      const rect = containerRef.current?.getBoundingClientRect();
      if (!rect) return;
      const dx = (e.clientX - (rect.left + rect.width / 2)) / (rect.width * 0.9);
      const dy = (e.clientY - (rect.top + rect.height / 2)) / (rect.height * 0.9);
      setGaze({
        x: Math.max(-14, Math.min(14, dx * 16)) * motionIntensity,
        y: Math.max(-10, Math.min(10, dy * 12)) * motionIntensity,
      });
    };
    window.addEventListener('pointermove', handleMove, { passive: true });
    return () => window.removeEventListener('pointermove', handleMove);
  }, [mood, motionIntensity]);

  useEffect(() => {
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    let rafId: number;
    let phase = 0;

    const animate = () => {
      phase += 0.12 * animationSpeed;
      const level = audioLevelRef.current;
      const bins = spectrumRef.current;
      const amp = prefersReduced ? 0.35 : motionIntensity;

      mouthBarsRef.current.forEach((bar, i) => {
        if (!bar) return;
        const centerDist = Math.abs(i - 4) / 4;
        const baseEnvelope = 1 - centerDist * 0.65;
        let halfHeight = 3;
        if (mood === 'speaking' || level > 0.04) {
          const binVal = bins[i] ?? level;
          const wave = Math.sin(phase + i * 0.85) * 0.25 + 0.75;
          halfHeight = 4 + Math.max(level, binVal) * 32 * baseEnvelope * wave * amp;
        } else if (mood === 'listening') {
          halfHeight = 4 + (Math.sin(phase * 0.8 + i * 0.6) * 0.5 + 0.5) * 9 * baseEnvelope * amp;
        } else if (mood === 'happy') halfHeight = 3.5;
        else if (mood === 'calm') halfHeight = 3 + Math.sin(phase * 0.25 + i * 0.3) * 0.9 * amp;
        else if (mood === 'sad') halfHeight = 3;
        else if (mood === 'surprised') halfHeight = 14 * (1 - centerDist * 0.8);
        else if (mood === 'alert') halfHeight = 5 + Math.abs(Math.sin(phase * 1.4 + i)) * 8 * amp;
        else if (mood === 'thinking') halfHeight = 3 + (Math.sin(phase * 0.9 - i * 0.7) * 0.5 + 0.5) * 5 * amp;
        else halfHeight = 3 + Math.sin(phase * 0.35 + i * 0.4) * 1.2 * amp;

        const smileOffset =
          mood === 'happy'
            ? -Math.pow(centerDist, 1.8) * 12
            : mood === 'calm'
              ? -Math.pow(centerDist, 1.9) * 6
              : mood === 'sad'
                ? Math.pow(centerDist, 1.7) * 12
                : mood === 'alert'
                  ? Math.pow(centerDist, 1.6) * 6
                  : -Math.pow(centerDist, 2) * 3;
        const baseY = 236 + smileOffset;
        bar.setAttribute('y1', String(baseY - halfHeight));
        bar.setAttribute('y2', String(baseY + halfHeight));
      });
      if (pulseRingRef.current) {
        const scale =
          1 +
          level * 0.14 * amp +
          (mood === 'listening' ? Math.sin(phase * 0.7) * 0.035 * amp : 0);
        pulseRingRef.current.style.transform = `scale(${scale.toFixed(3)})`;
        pulseRingRef.current.style.opacity = String(
          mood === 'listening' || mood === 'speaking' || level > 0.05
            ? Math.min(0.75, 0.3 + level * 0.42)
            : 0.14
        );
      }
      rafId = requestAnimationFrame(animate);
    };
    rafId = requestAnimationFrame(animate);
    return () => cancelAnimationFrame(rafId);
  }, [audioLevelRef, spectrumRef, mood, animationSpeed, motionIntensity]);

  const eyeHeight =
    isBlinking || mood === 'sleeping'
      ? 6
      : mood === 'surprised'
        ? 68
        : mood === 'listening'
          ? 58
          : mood === 'sad'
            ? 38
            : mood === 'calm'
              ? 44
              : 52;
  const eyeWidth = mood === 'surprised' ? 54 : 50;
  const eyeRadius = mood === 'surprised' ? 27 : 22;

  const moodAriaMap: Record<RobotMood, string> = {
    idle: 'جاهز',
    happy: 'سعيد',
    thinking: 'يفكر',
    listening: 'يستمع',
    speaking: 'يتكلم',
    surprised: 'مندهش',
    sad: 'حزين',
    calm: 'هادئ',
    alert: 'تنبيه',
    sleeping: 'نائم',
  };

  return (
    <div
      ref={containerRef}
      style={{
        transform: `translateY(${faceOffsetY}px) scale(${faceScale})`,
        transition: 'transform 220ms cubic-bezier(0.16, 1, 0.3, 1)',
      }}
      className={`relative flex items-center justify-center select-none mx-auto ${
        fullscreen
          ? 'w-full max-w-[min(88vw,560px)] max-h-[50dvh] sm:max-h-[56dvh] aspect-[5/4]'
          : 'w-[min(86vw,340px)] sm:w-[min(78vw,380px)] lg:w-[min(420px,46dvh)] aspect-[5/4]'
      }`}
    >
      <div
        className="absolute inset-6 rounded-full blur-3xl transition-colors duration-500 pointer-events-none"
        style={{ background: glowColor, opacity: 0.42 }}
      />

      {useCustomAvatar && customAvatarUrl ? (
        <div
          className={`relative w-64 h-64 sm:w-80 sm:h-80 rounded-[2.75rem] overflow-hidden glass-panel shadow-2xl ${
            gesture ? `saadoun-gesture-${gesture}` : ''
          }`}
        >
          <img
            src={customAvatarUrl}
            alt={`صورة المساعد ${robotName}`}
            referrerPolicy="no-referrer"
            className="w-full h-full object-cover"
          />
          <svg viewBox="0 0 360 80" className="absolute bottom-3 left-1/2 -translate-x-1/2 w-48 h-12 drop-shadow-lg" aria-hidden="true">
            {Array.from({ length: 9 }).map((_, i) => (
              <line
                key={i}
                ref={(el) => {
                  mouthBarsRef.current[i] = el;
                }}
                transform="translate(0, -195)"
                x1={96 + i * 21}
                y1={232}
                x2={96 + i * 21}
                y2={240}
                stroke={primaryColor}
                strokeWidth="9"
                strokeLinecap="round"
              />
            ))}
          </svg>
        </div>
      ) : (
        <svg
          viewBox="0 0 420 330"
          className={`relative w-full h-full overflow-visible drop-shadow-[0_24px_48px_rgba(0,0,0,0.45)] ${
            gesture ? `saadoun-gesture-${gesture}` : ''
          }`}
          role="img"
          aria-label={`وجه الروبوت التفاعلي ${robotName} — الحالة: ${moodAriaMap[mood]}`}
        >
          <defs>
            <linearGradient id="visorGlass" x1="0%" y1="0%" x2="0%" y2="100%">
              <stop offset="0%" stopColor="rgba(30, 41, 59, 0.94)" />
              <stop offset="55%" stopColor="rgba(10, 14, 24, 0.97)" />
              <stop offset="100%" stopColor="rgba(5, 8, 15, 0.99)" />
            </linearGradient>
            <linearGradient id="visorRim" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="rgba(255,255,255,0.28)" />
              <stop offset="50%" stopColor="rgba(255,255,255,0.06)" />
              <stop offset="100%" stopColor="rgba(255,255,255,0.18)" />
            </linearGradient>
            <linearGradient id="gloss" x1="0%" y1="0%" x2="0%" y2="100%">
              <stop offset="0%" stopColor="rgba(255,255,255,0.14)" />
              <stop offset="100%" stopColor="rgba(255,255,255,0)" />
            </linearGradient>
            <filter id="softGlow" x="-40%" y="-40%" width="180%" height="180%">
              <feGaussianBlur stdDeviation="7" result="blur" />
              <feMerge>
                <feMergeNode in="blur" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>
          </defs>

          <circle
            ref={pulseRingRef}
            cx="210"
            cy="168"
            r="146"
            fill="none"
            stroke={primaryColor}
            strokeWidth="1.5"
            style={{ transformOrigin: '210px 168px', transition: 'stroke 300ms ease' }}
            opacity="0.14"
          />

          {hasHeadset && (
            <g>
              <path d="M42 162 C42 42, 378 42, 378 162" fill="none" stroke="rgba(226,232,240,0.45)" strokeWidth="14" strokeLinecap="round" />
              <rect x="24" y="132" width="32" height="86" rx="16" fill="#1E293B" stroke="rgba(255,255,255,0.22)" strokeWidth="2" />
              <rect x="364" y="132" width="32" height="86" rx="16" fill="#1E293B" stroke="rgba(255,255,255,0.22)" strokeWidth="2" />
              <rect x="30" y="156" width="8" height="38" rx="4" fill={primaryColor} opacity="0.85" />
              <rect x="382" y="156" width="8" height="38" rx="4" fill={primaryColor} opacity="0.85" />
              <path d="M376 196 Q356 254 274 254" fill="none" stroke="rgba(226,232,240,0.55)" strokeWidth="5" strokeLinecap="round" />
              <circle cx="268" cy="254" r="7" fill={primaryColor} />
            </g>
          )}
          {hasHelmet && (
            <g>
              <path d="M72 95 C80 28, 340 28, 348 95 Z" fill="#F59E0B" stroke="#FDE68A" strokeWidth="2.5" opacity="0.92" />
              <rect x="195" y="34" width="30" height="44" rx="10" fill="#FDE68A" opacity="0.5" />
              <rect x="52" y="88" width="316" height="16" rx="8" fill="#D97706" />
            </g>
          )}
          {hasHalo && (
            <ellipse
              cx="210"
              cy={hasHelmet ? 18 : 32}
              rx="86"
              ry="14"
              fill="none"
              stroke={primaryColor}
              strokeWidth="6"
              filter="url(#softGlow)"
              opacity="0.92"
            />
          )}

          <rect x="48" y="64" width="324" height="224" rx="84" fill="url(#visorGlass)" stroke="url(#visorRim)" strokeWidth="2.5" />
          <path d="M112 72 H308 C338 72 356 96 356 124 C290 108 130 108 64 124 C64 96 82 72 112 72 Z" fill="url(#gloss)" />

          <g transform={`translate(${gaze.x}, ${gaze.y})`} style={{ transition: 'transform 180ms cubic-bezier(0.16, 1, 0.3, 1)' }} filter="url(#softGlow)">
            {gesture === 'wink' ? (
              <>
                <rect x={144 - eyeWidth / 2} y={156 - eyeHeight / 2} width={eyeWidth} height={eyeHeight} rx={eyeRadius} fill={primaryColor} />
                <circle cx="155" cy="144" r="6" fill="rgba(255,255,255,0.65)" />
                <path d="M244 160 Q276 132 308 160" fill="none" stroke={primaryColor} strokeWidth="14" strokeLinecap="round" />
              </>
            ) : (mood === 'happy' || gesture === 'laugh') && !isBlinking ? (
              <>
                <path d="M112 162 Q144 120 176 162" fill="none" stroke={primaryColor} strokeWidth="16" strokeLinecap="round" />
                <path d="M244 162 Q276 120 308 162" fill="none" stroke={primaryColor} strokeWidth="16" strokeLinecap="round" />
              </>
            ) : mood === 'sleeping' ? (
              <>
                <path d="M116 158 Q144 172 172 158" fill="none" stroke={primaryColor} strokeWidth="10" strokeLinecap="round" opacity="0.7" />
                <path d="M248 158 Q276 172 304 158" fill="none" stroke={primaryColor} strokeWidth="10" strokeLinecap="round" opacity="0.7" />
              </>
            ) : mood === 'sad' ? (
              <>
                <path d="M116 132 L172 118" stroke={primaryColor} strokeWidth="7" strokeLinecap="round" opacity="0.85" />
                <path d="M304 132 L248 118" stroke={primaryColor} strokeWidth="7" strokeLinecap="round" opacity="0.85" />
                <rect x={144 - eyeWidth / 2} y={160 - eyeHeight / 2} width={eyeWidth} height={eyeHeight} rx={eyeRadius} fill={primaryColor} />
                <rect x={276 - eyeWidth / 2} y={160 - eyeHeight / 2} width={eyeWidth} height={eyeHeight} rx={eyeRadius} fill={primaryColor} />
              </>
            ) : mood === 'alert' ? (
              <>
                <path d="M114 128 L174 146" stroke={primaryColor} strokeWidth="9" strokeLinecap="round" />
                <path d="M306 128 L246 146" stroke={primaryColor} strokeWidth="9" strokeLinecap="round" />
                <rect x="119" y="148" width="50" height="38" rx="18" fill={primaryColor} />
                <rect x="251" y="148" width="50" height="38" rx="18" fill={primaryColor} />
              </>
            ) : (
              <>
                <rect x={144 - eyeWidth / 2} y={156 - eyeHeight / 2} width={eyeWidth} height={eyeHeight} rx={eyeRadius} fill={primaryColor} style={{ transition: 'all 120ms ease-out' }} />
                <rect x={276 - eyeWidth / 2} y={156 - eyeHeight / 2} width={eyeWidth} height={eyeHeight} rx={eyeRadius} fill={primaryColor} style={{ transition: 'all 120ms ease-out' }} />
                {!isBlinking && (
                  <>
                    <circle cx="155" cy="144" r="6" fill="rgba(255,255,255,0.65)" />
                    <circle cx="287" cy="144" r="6" fill="rgba(255,255,255,0.65)" />
                  </>
                )}
              </>
            )}
            {mood === 'thinking' && (
              <>
                <line x1="118" y1="112" x2="168" y2="118" stroke={primaryColor} strokeWidth="6" strokeLinecap="round" opacity="0.6" />
                <line x1="252" y1="120" x2="300" y2="108" stroke={primaryColor} strokeWidth="6" strokeLinecap="round" opacity="0.6" />
              </>
            )}
          </g>

          {hasGlasses && (
            <g opacity="0.9">
              <rect x="92" y="118" width="98" height="72" rx="22" fill="rgba(125,211,252,0.06)" stroke="rgba(226,232,240,0.75)" strokeWidth="5" />
              <rect x="230" y="118" width="98" height="72" rx="22" fill="rgba(125,211,252,0.06)" stroke="rgba(226,232,240,0.75)" strokeWidth="5" />
              <path d="M190 150 Q210 138 230 150" fill="none" stroke="rgba(226,232,240,0.75)" strokeWidth="5" />
              <line x1="56" y1="146" x2="92" y2="146" stroke="rgba(226,232,240,0.6)" strokeWidth="5" strokeLinecap="round" />
              <line x1="328" y1="146" x2="364" y2="146" stroke="rgba(226,232,240,0.6)" strokeWidth="5" strokeLinecap="round" />
            </g>
          )}

          <g filter="url(#softGlow)">
            {Array.from({ length: 9 }).map((_, i) => (
              <line
                key={i}
                ref={(el) => {
                  mouthBarsRef.current[i] = el;
                }}
                x1={130 + i * 20}
                y1={232}
                x2={130 + i * 20}
                y2={240}
                stroke={primaryColor}
                strokeWidth="8.5"
                strokeLinecap="round"
                opacity={0.94}
              />
            ))}
          </g>

          {hasBowtie && (
            <g transform="translate(210, 298)">
              <polygon points="0,0 -44,-20 -44,20" fill={primaryColor} opacity="0.9" />
              <polygon points="0,0 44,-20 44,20" fill={primaryColor} opacity="0.9" />
              <circle cx="0" cy="0" r="10" fill={themeConfig.secondary} />
            </g>
          )}
        </svg>
      )}
    </div>
  );
};
