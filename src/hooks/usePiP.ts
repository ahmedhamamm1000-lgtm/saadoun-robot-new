import React, { useCallback, useEffect, useRef, useState } from 'react';
import { FaceTheme, RobotAccessory, RobotMood } from '../types';
import { FACE_THEMES } from '../lib/persona';
import { normalizeAccessories } from '../lib/accessories';

type DocPiPApi = {
  requestWindow: (options?: { width?: number; height?: number }) => Promise<Window>;
};

interface UsePiPOptions {
  robotName: string;
  mood: RobotMood;
  moodLabel: string;
  theme: FaceTheme;
  customFaceColor?: string | null;
  accessory: RobotAccessory;
  accessories?: RobotAccessory[];
  audioLevelRef: React.MutableRefObject<number>;
  spectrumRef: React.MutableRefObject<number[]>;
  isLiveActive: boolean;
  isMuted: boolean;
  isSpeaking?: boolean;
  onToggleLive: () => void;
  onStartLive?: () => void;
  onStopLive?: () => void;
  onToggleMute: () => void;
  onStopSpeaking: () => void;
  onOpenChat?: () => void;
  onToggleFullscreen?: () => void;
  onRestoreFull?: () => void;
}

function drawFaceFrame(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  opts: {
    mood: RobotMood;
    color: string;
    secondary: string;
    accessory: RobotAccessory;
    accessories?: RobotAccessory[];
    level: number;
    bins: number[];
    phase: number;
    blinking: boolean;
    videoHint?: string;
  }
) {
  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = '#07090F';
  ctx.fillRect(0, 0, w, h);

  const cx = w / 2;
  const cy = h / 2 - 4;
  const scale = Math.min(w / 320, h / 240);

  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(scale, scale);

  // Soft outer glow
  const glowR = 115 + opts.level * 22 + Math.sin(opts.phase * 0.6) * 4;
  const grad = ctx.createRadialGradient(0, 0, 18, 0, 0, glowR);
  grad.addColorStop(0, `${opts.color}38`);
  grad.addColorStop(1, 'rgba(7, 9, 15, 0)');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(0, 0, glowR, 0, Math.PI * 2);
  ctx.fill();

  // Visor body
  const vw = 236;
  const vh = 158;
  const vr = 56;
  ctx.beginPath();
  ctx.roundRect(-vw / 2, -vh / 2, vw, vh, vr);
  const vGrad = ctx.createLinearGradient(0, -vh / 2, 0, vh / 2);
  vGrad.addColorStop(0, 'rgba(30, 41, 59, 0.96)');
  vGrad.addColorStop(1, 'rgba(6, 10, 18, 0.99)');
  ctx.fillStyle = vGrad;
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.2)';
  ctx.stroke();

  const activeAcc = new Set(normalizeAccessories(opts.accessory, opts.accessories));

  // Optional headset (drawn behind visor rim)
  if (activeAcc.has('headset')) {
    ctx.strokeStyle = 'rgba(226,232,240,0.48)';
    ctx.lineWidth = 9;
    ctx.beginPath();
    ctx.arc(0, -10, 122, Math.PI, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = '#1E293B';
    ctx.beginPath();
    ctx.roundRect(-136, -30, 22, 62, 11);
    ctx.roundRect(114, -30, 22, 62, 11);
    ctx.fill();
  }

  // Optional helmet
  if (activeAcc.has('helmet')) {
    ctx.fillStyle = '#F59E0B';
    ctx.beginPath();
    ctx.ellipse(0, -vh / 2 + 12, 102, 42, 0, Math.PI, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#D97706';
    ctx.fillRect(-108, -vh / 2 + 8, 216, 12);
  }

  // Optional halo (raised slightly when helmet is also worn)
  if (activeAcc.has('halo')) {
    ctx.strokeStyle = opts.color;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.ellipse(0, activeAcc.has('helmet') ? -vh / 2 - 36 : -vh / 2 - 14, 58, 9, 0, 0, Math.PI * 2);
    ctx.stroke();
  }

  // Eyes
  ctx.fillStyle = opts.color;
  ctx.strokeStyle = opts.color;
  ctx.lineCap = 'round';
  ctx.shadowColor = opts.color;
  ctx.shadowBlur = 12;

  const eyeX = 50;
  const eyeY = -12 + (opts.mood === 'thinking' ? -4 : opts.mood === 'sad' ? 4 : 0);
  const eyeShiftX = opts.mood === 'thinking' ? -6 : Math.sin(opts.phase * 0.25) * 3;
  const eyeH = opts.blinking || opts.mood === 'sleeping' ? 4 : opts.mood === 'surprised' ? 48 : opts.mood === 'listening' ? 42 : opts.mood === 'sad' ? 28 : 38;
  const eyeW = opts.mood === 'surprised' ? 38 : 36;

  if (opts.mood === 'happy' && !opts.blinking) {
    ctx.lineWidth = 10;
    ctx.beginPath();
    ctx.moveTo(-eyeX - 20 + eyeShiftX, eyeY + 8);
    ctx.quadraticCurveTo(-eyeX + eyeShiftX, eyeY - 22, -eyeX + 20 + eyeShiftX, eyeY + 8);
    ctx.moveTo(eyeX - 20 + eyeShiftX, eyeY + 8);
    ctx.quadraticCurveTo(eyeX + eyeShiftX, eyeY - 22, eyeX + 20 + eyeShiftX, eyeY + 8);
    ctx.stroke();
  } else if (opts.mood === 'sleeping') {
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.moveTo(-eyeX - 18, eyeY);
    ctx.quadraticCurveTo(-eyeX, eyeY + 10, -eyeX + 18, eyeY);
    ctx.moveTo(eyeX - 18, eyeY);
    ctx.quadraticCurveTo(eyeX, eyeY + 10, eyeX + 18, eyeY);
    ctx.stroke();
  } else {
    ctx.beginPath();
    ctx.roundRect(-eyeX - eyeW / 2 + eyeShiftX, eyeY - eyeH / 2, eyeW, eyeH, eyeW / 2);
    ctx.roundRect(eyeX - eyeW / 2 + eyeShiftX, eyeY - eyeH / 2, eyeW, eyeH, eyeW / 2);
    ctx.fill();
    if (!opts.blinking) {
      ctx.shadowBlur = 0;
      ctx.fillStyle = 'rgba(255,255,255,0.68)';
      ctx.beginPath();
      ctx.arc(-eyeX - 6 + eyeShiftX, eyeY - 8, 4.5, 0, Math.PI * 2);
      ctx.arc(eyeX - 6 + eyeShiftX, eyeY - 8, 4.5, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.shadowColor = opts.color;
    ctx.shadowBlur = 10;
  }

  // Eyebrows for alert/sad
  if (opts.mood === 'alert') {
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(-eyeX - 18, eyeY - 28);
    ctx.lineTo(-eyeX + 18, eyeY - 16);
    ctx.moveTo(eyeX + 18, eyeY - 28);
    ctx.lineTo(eyeX - 18, eyeY - 16);
    ctx.stroke();
  } else if (opts.mood === 'sad') {
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(-eyeX - 18, eyeY - 16);
    ctx.lineTo(-eyeX + 18, eyeY - 26);
    ctx.moveTo(eyeX + 18, eyeY - 16);
    ctx.lineTo(eyeX - 18, eyeY - 26);
    ctx.stroke();
  }

  // Optional glasses
  if (activeAcc.has('glasses')) {
    ctx.shadowBlur = 0;
    ctx.strokeStyle = 'rgba(226,232,240,0.82)';
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.roundRect(-86, eyeY - 26, 72, 52, 16);
    ctx.roundRect(14, eyeY - 26, 72, 52, 16);
    ctx.moveTo(-14, eyeY);
    ctx.lineTo(14, eyeY);
    ctx.stroke();
  }

  // Reactive 9-bar lip-sync mouth
  ctx.strokeStyle = opts.color;
  ctx.shadowColor = opts.color;
  ctx.shadowBlur = 8;
  ctx.lineWidth = 6.5;
  for (let i = 0; i < 9; i++) {
    const centerDist = Math.abs(i - 4) / 4;
    const envelope = 1 - centerDist * 0.65;
    let halfH = 3;
    if (opts.mood === 'speaking' || opts.level > 0.04) {
      const binVal = opts.bins[i] ?? opts.level;
      const wave = Math.sin(opts.phase + i * 0.85) * 0.25 + 0.75;
      halfH = 3.5 + Math.max(opts.level, binVal) * 24 * envelope * wave;
    } else if (opts.mood === 'listening') {
      halfH = 3.5 + (Math.sin(opts.phase * 0.8 + i * 0.6) * 0.5 + 0.5) * 7 * envelope;
    } else if (opts.mood === 'surprised') {
      halfH = 10 * (1 - centerDist * 0.8);
    } else if (opts.mood === 'alert') {
      halfH = 4 + Math.abs(Math.sin(opts.phase * 1.4 + i)) * 6;
    } else {
      halfH = 2.5 + Math.sin(opts.phase * 0.4 + i * 0.4) * 1;
    }
    const smileOffset =
      opts.mood === 'happy'
        ? -Math.pow(centerDist, 1.8) * 9
        : opts.mood === 'sad'
          ? Math.pow(centerDist, 1.7) * 9
          : -Math.pow(centerDist, 2) * 2.5;
    const bx = (i - 4) * 14;
    const by = 42 + smileOffset;
    ctx.beginPath();
    ctx.moveTo(bx, by - halfH);
    ctx.lineTo(bx, by + halfH);
    ctx.stroke();
  }

  // Optional bowtie
  if (activeAcc.has('bowtie')) {
    ctx.shadowBlur = 0;
    ctx.fillStyle = opts.color;
    ctx.beginPath();
    ctx.moveTo(0, vh / 2 + 6);
    ctx.lineTo(-26, vh / 2 - 6);
    ctx.lineTo(-26, vh / 2 + 18);
    ctx.closePath();
    ctx.moveTo(0, vh / 2 + 6);
    ctx.lineTo(26, vh / 2 - 6);
    ctx.lineTo(26, vh / 2 + 18);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = opts.secondary;
    ctx.beginPath();
    ctx.arc(0, vh / 2 + 6, 6, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();

  if (opts.videoHint) {
    ctx.save();
    ctx.fillStyle = 'rgba(15, 23, 42, 0.82)';
    ctx.beginPath();
    ctx.roundRect(14, h - 34, w - 28, 26, 10);
    ctx.fill();
    ctx.fillStyle = '#E2E8F0';
    ctx.font = 'bold 12px Cairo, system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(opts.videoHint, w / 2, h - 21);
    ctx.restore();
  }
}

export function usePiP(options: UsePiPOptions) {
  const {
    robotName,
    mood,
    moodLabel,
    theme,
    accessory,
    audioLevelRef,
    spectrumRef,
    isLiveActive,
    isMuted,
  } = options;

  const [isOpen, setIsOpen] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const pipWinRef = useRef<Window | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const rafRef = useRef<number | null>(null);
  const blinkingRef = useRef(false);
  const blinkTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isClosingRef = useRef(false);
  const ignoreVideoEventUntilRef = useRef(0);
  const lastActionRef = useRef<{ want: boolean; at: number } | null>(null);

  const latestRef = useRef(options);
  latestRef.current = options;

  const docPiP =
    typeof window !== 'undefined'
      ? (window as unknown as { documentPictureInPicture?: DocPiPApi }).documentPictureInPicture
      : undefined;
  const isDocumentPiPSupported = Boolean(docPiP?.requestWindow);
  const isVideoPiPSupported =
    typeof document !== 'undefined' && Boolean(document.pictureInPictureEnabled);

  const stopLoop = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (blinkTimerRef.current) {
      clearTimeout(blinkTimerRef.current);
      blinkTimerRef.current = null;
    }
  }, []);

  const closePiP = useCallback(() => {
    isClosingRef.current = true;
    stopLoop();
    if (typeof navigator !== 'undefined' && 'mediaSession' in navigator) {
      try {
        navigator.mediaSession.setActionHandler('play', null);
        navigator.mediaSession.setActionHandler('pause', null);
        navigator.mediaSession.setActionHandler('stop', null);
        navigator.mediaSession.playbackState = 'none';
      } catch { /* ignore */ }
    }
    try { pipWinRef.current?.close(); } catch { /* ignore */ }
    pipWinRef.current = null;
    try {
      if (document.pictureInPictureElement) {
        void document.exitPictureInPicture?.();
      }
    } catch { /* ignore */ }
    if (videoRef.current) {
      try {
        const s = videoRef.current.srcObject as MediaStream | null;
        s?.getTracks().forEach((t) => t.stop());
      } catch { /* ignore */ }
      videoRef.current.remove();
      videoRef.current = null;
    }
    canvasRef.current = null;
    setIsOpen(false);
    setTimeout(() => { isClosingRef.current = false; }, 100);
  }, [stopLoop]);

  const startAnimationLoop = useCallback(() => {
    stopLoop();
    let phase = 0;

    const scheduleBlink = () => {
      blinkTimerRef.current = setTimeout(() => {
        blinkingRef.current = true;
        setTimeout(() => { blinkingRef.current = false; }, 135);
        scheduleBlink();
      }, 2400 + Math.random() * 2800);
    };
    scheduleBlink();

    const tick = () => {
      phase += 0.14;
      const canvas = canvasRef.current;
      const cur = latestRef.current;
      const themeCfg = FACE_THEMES.find((t) => t.id === cur.theme) || FACE_THEMES[0];
      const validHex = cur.customFaceColor && /^#[0-9a-fA-F]{6}$/.test(cur.customFaceColor) ? cur.customFaceColor : null;
      const color =
        cur.mood === 'alert'
          ? '#F87171'
          : cur.mood === 'sad'
            ? '#93C5FD'
            : cur.mood === 'calm'
              ? '#6EE7B7'
              : cur.mood === 'happy'
                ? validHex || themeCfg.secondary
                : validHex || themeCfg.primary;

      if (canvas) {
        const ctx = canvas.getContext('2d');
        if (ctx) {
          const isVideoMode = !pipWinRef.current;
          drawFaceFrame(ctx, canvas.width, canvas.height, {
            mood: cur.mood,
            color,
            secondary: themeCfg.secondary,
            accessory: cur.accessory,
            accessories: cur.accessories,
            level: cur.audioLevelRef.current,
            bins: cur.spectrumRef.current,
            phase,
            blinking: blinkingRef.current,
            videoHint: isVideoMode
              ? cur.isLiveActive
                ? 'المحادثة الحية شغّالة — اضغط ❚❚ للإيقاف'
                : 'اضغط ▶ لتشغيل المحادثة الحية'
              : undefined,
          });
        }
      }

      const win = pipWinRef.current;
      if (win && !win.closed) {
        const nameEl = win.document.getElementById('pip-name');
        const moodEl = win.document.getElementById('pip-mood');
        const liveBtn = win.document.getElementById('pip-live-btn') as HTMLButtonElement | null;
        const muteBtn = win.document.getElementById('pip-mute-btn') as HTMLButtonElement | null;
        const stopBtn = win.document.getElementById('pip-stop-btn') as HTMLButtonElement | null;
        if (nameEl) nameEl.textContent = cur.robotName;
        if (moodEl) moodEl.textContent = cur.moodLabel;
        if (liveBtn) {
          liveBtn.textContent = cur.isLiveActive ? 'إيقاف التحدث' : `تحدث مع ${cur.robotName} مباشر`;
          liveBtn.style.background = cur.isLiveActive ? '#EF4444' : '#38BDF8';
          liveBtn.style.color = cur.isLiveActive ? '#FFFFFF' : '#020617';
        }
        if (muteBtn) {
          muteBtn.textContent = cur.isMuted ? 'إلغاء الكتم' : 'كتم';
          muteBtn.disabled = !cur.isLiveActive;
          muteBtn.style.opacity = cur.isLiveActive ? '1' : '0.5';
          muteBtn.style.background = cur.isMuted ? 'rgba(245,158,11,0.3)' : 'rgba(255,255,255,0.12)';
          muteBtn.style.color = cur.isMuted ? '#FDE68A' : '#F1F5F9';
        }
        if (stopBtn) {
          stopBtn.style.opacity = cur.isSpeaking || cur.isLiveActive ? '1' : '0.55';
        }
      }

      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
  }, [stopLoop]);

  const togglePiP = useCallback(async () => {
    setNotice(null);
    if (isOpen) {
      closePiP();
      return;
    }

    // 1. Best experience: Interactive Document Picture-in-Picture with live Canvas face + buttons
    if (isDocumentPiPSupported && docPiP) {
      try {
        const pipWin = await docPiP.requestWindow({ width: 360, height: 412 });
        pipWinRef.current = pipWin;
        pipWin.document.documentElement.dir = 'rtl';
        pipWin.document.documentElement.lang = 'ar';
        pipWin.document.title = latestRef.current.robotName;

        const body = pipWin.document.body;
        body.style.margin = '0';
        body.style.padding = '12px';
        body.style.boxSizing = 'border-box';
        body.style.background = '#07090F';
        body.style.color = '#F1F5F9';
        body.style.fontFamily = 'Cairo, system-ui, -apple-system, sans-serif';
        body.style.display = 'flex';
        body.style.flexDirection = 'column';
        body.style.alignItems = 'center';
        body.style.gap = '8px';
        body.style.height = '100vh';
        body.style.overflow = 'auto';

        const canvas = pipWin.document.createElement('canvas');
        canvas.width = 336;
        canvas.height = 175;
        canvas.style.width = '100%';
        canvas.style.height = '165px';
        canvas.style.borderRadius = '18px';
        canvas.style.flexShrink = '0';
        canvasRef.current = canvas;

        const meta = pipWin.document.createElement('div');
        meta.style.textAlign = 'center';
        meta.style.lineHeight = '1.3';
        const nameEl = pipWin.document.createElement('div');
        nameEl.id = 'pip-name';
        nameEl.style.fontWeight = '800';
        nameEl.style.fontSize = '14px';
        nameEl.textContent = robotName;
        const moodEl = pipWin.document.createElement('div');
        moodEl.id = 'pip-mood';
        moodEl.style.fontSize = '11px';
        moodEl.style.color = '#7DD3FC';
        moodEl.textContent = moodLabel;
        meta.append(nameEl, moodEl);

        const btnStyle = (btn: HTMLButtonElement, bg: string, color: string, flex = '') => {
          btn.style.border = '1px solid rgba(255,255,255,0.12)';
          btn.style.borderRadius = '12px';
          btn.style.padding = '9px 12px';
          btn.style.fontSize = '12px';
          btn.style.fontWeight = '700';
          btn.style.fontFamily = 'inherit';
          btn.style.cursor = 'pointer';
          btn.style.background = bg;
          btn.style.color = color;
          btn.style.minHeight = '38px';
          btn.style.display = 'inline-flex';
          btn.style.alignItems = 'center';
          btn.style.justifyContent = 'center';
          btn.style.whiteSpace = 'nowrap';
          if (flex) btn.style.flex = flex;
        };

        const primaryRow = pipWin.document.createElement('div');
        primaryRow.style.display = 'flex';
        primaryRow.style.gap = '6px';
        primaryRow.style.width = '100%';

        const liveBtn = pipWin.document.createElement('button');
        liveBtn.id = 'pip-live-btn';
        btnStyle(
          liveBtn,
          isLiveActive ? '#EF4444' : '#38BDF8',
          isLiveActive ? '#FFFFFF' : '#020617',
          '1'
        );
        liveBtn.style.border = 'none';
        liveBtn.textContent = isLiveActive ? 'إيقاف التحدث' : `تحدث مع ${robotName} مباشر`;
        liveBtn.onclick = () => latestRef.current.onToggleLive();
        primaryRow.append(liveBtn);

        const secondaryRow = pipWin.document.createElement('div');
        secondaryRow.style.display = 'grid';
        secondaryRow.style.gridTemplateColumns = 'repeat(4, minmax(0, 1fr))';
        secondaryRow.style.gap = '6px';
        secondaryRow.style.width = '100%';

        const muteBtn = pipWin.document.createElement('button');
        muteBtn.id = 'pip-mute-btn';
        btnStyle(muteBtn, isMuted ? 'rgba(245,158,11,0.3)' : 'rgba(255,255,255,0.12)', isMuted ? '#FDE68A' : '#F1F5F9');
        muteBtn.textContent = isMuted ? 'إلغاء الكتم' : 'كتم';
        muteBtn.style.fontSize = '11px';
        muteBtn.style.padding = '7px 6px';
        muteBtn.disabled = !isLiveActive;
        muteBtn.style.opacity = isLiveActive ? '1' : '0.5';
        muteBtn.onclick = () => latestRef.current.onToggleMute();

        const stopBtn = pipWin.document.createElement('button');
        stopBtn.id = 'pip-stop-btn';
        btnStyle(stopBtn, 'rgba(255,255,255,0.09)', '#E2E8F0');
        stopBtn.textContent = 'إسكات';
        stopBtn.style.fontSize = '11px';
        stopBtn.style.padding = '7px 6px';
        stopBtn.onclick = () => latestRef.current.onStopSpeaking();

        const chatBtn = pipWin.document.createElement('button');
        btnStyle(chatBtn, 'rgba(255,255,255,0.09)', '#7DD3FC');
        chatBtn.textContent = 'دردشة';
        chatBtn.style.fontSize = '11px';
        chatBtn.style.padding = '7px 6px';
        chatBtn.onclick = () => {
          latestRef.current.onOpenChat?.();
          try { window.focus(); } catch { /* ignore */ }
        };

        const fullBtn = pipWin.document.createElement('button');
        btnStyle(fullBtn, 'rgba(255,255,255,0.09)', '#CBD5E1');
        fullBtn.textContent = 'ملء';
        fullBtn.style.fontSize = '11px';
        fullBtn.style.padding = '7px 6px';
        fullBtn.onclick = () => {
          latestRef.current.onToggleFullscreen?.();
          try { window.focus(); } catch { /* ignore */ }
          closePiP();
        };

        secondaryRow.append(muteBtn, stopBtn, chatBtn, fullBtn);

        const restoreBtn = pipWin.document.createElement('button');
        btnStyle(restoreBtn, 'rgba(56,189,248,0.16)', '#BAE6FD');
        restoreBtn.style.width = '100%';
        restoreBtn.style.fontSize = '12px';
        restoreBtn.style.borderColor = 'rgba(56,189,248,0.35)';
        restoreBtn.textContent = 'إرجاع النافذة كاملة';
        restoreBtn.onclick = () => {
          latestRef.current.onRestoreFull?.();
          try { window.focus(); } catch { /* ignore */ }
          closePiP();
        };

        const hint = pipWin.document.createElement('div');
        hint.textContent = 'كل أزرار الوجه والتحدث المباشر وإرجاع الشاشة متاحة هنا';
        hint.style.fontSize = '9.5px';
        hint.style.color = '#64748B';
        hint.style.textAlign = 'center';

        body.append(canvas, meta, primaryRow, secondaryRow, restoreBtn, hint);
        setIsOpen(true);
        startAnimationLoop();
        pipWin.addEventListener('pagehide', () => {
          stopLoop();
          pipWinRef.current = null;
          canvasRef.current = null;
          setIsOpen(false);
        });
        return;
      } catch {
        // Fall through to Video PiP fallback
      }
    }

    // 2. Fallback: Live Canvas -> Video Picture-in-Picture (works in Safari/Firefox/Android browsers!)
    if (isVideoPiPSupported) {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = 480;
        canvas.height = 360;
        canvasRef.current = canvas;
        startAnimationLoop();

        const stream = canvas.captureStream(30);
        const video = document.createElement('video');
        video.srcObject = stream;
        video.muted = true;
        video.playsInline = true;
        video.style.position = 'fixed';
        video.style.opacity = '0';
        video.style.pointerEvents = 'none';
        video.style.width = '1px';
        video.style.height = '1px';
        document.body.appendChild(video);
        videoRef.current = video;

        await video.play();

        const triggerLiveFromPiP = (wantActive: boolean, source: 'session' | 'video') => {
          if (isClosingRef.current) return;
          if (source === 'video' && Date.now() < ignoreVideoEventUntilRef.current) return;
          if (source === 'video' && !wantActive && document.pictureInPictureElement !== video) return;
          const now = Date.now();
          if (
            lastActionRef.current &&
            lastActionRef.current.want === wantActive &&
            now - lastActionRef.current.at < 250
          ) {
            return;
          }
          lastActionRef.current = { want: wantActive, at: now };

          const cur = latestRef.current;
          if (wantActive) {
            if (cur.onStartLive) {
              cur.onStartLive();
            } else if (!cur.isLiveActive) {
              cur.onToggleLive();
            }
            if (video.paused) {
              ignoreVideoEventUntilRef.current = Date.now() + 350;
              void video.play().catch(() => undefined);
            }
            if ('mediaSession' in navigator) {
              try {
                navigator.mediaSession.playbackState = 'playing';
              } catch { /* ignore */ }
            }
          } else {
            if (cur.onStopLive) {
              cur.onStopLive();
            } else if (cur.isLiveActive) {
              cur.onToggleLive();
            }
            cur.onStopSpeaking();
            if ('mediaSession' in navigator) {
              try {
                navigator.mediaSession.playbackState = 'paused';
              } catch { /* ignore */ }
            }
          }
        };

        // Wire MediaSession so Video PiP Play/Pause/Stop buttons directly start & stop Live Voice
        if ('mediaSession' in navigator) {
          try {
            if (typeof MediaMetadata !== 'undefined') {
              navigator.mediaSession.metadata = new MediaMetadata({
                title: latestRef.current.robotName,
                artist: latestRef.current.isLiveActive ? 'المحادثة الحية شغّالة' : 'اضغط تشغيل لبدء المحادثة الحية',
                album: 'المساعد الذكي',
              });
            }
            navigator.mediaSession.playbackState = latestRef.current.isLiveActive ? 'playing' : 'paused';
            navigator.mediaSession.setActionHandler('play', () => triggerLiveFromPiP(true, 'session'));
            navigator.mediaSession.setActionHandler('pause', () => triggerLiveFromPiP(false, 'session'));
            navigator.mediaSession.setActionHandler('stop', () => triggerLiveFromPiP(false, 'session'));
          } catch { /* ignore */ }
        }

        // Fallback for browsers that pause/play the <video> directly instead of calling MediaSession handlers
        video.addEventListener('play', () => triggerLiveFromPiP(true, 'video'));
        video.addEventListener('pause', () => triggerLiveFromPiP(false, 'video'));

        await video.requestPictureInPicture();
        setIsOpen(true);
        setNotice('تم تفعيل زر التشغيل والإيقاف في النافذة العائمة: اضغط ▶ لتشغيل المحادثة الحية و❚❚ لإيقافها.');
        video.addEventListener('leavepictureinpicture', () => closePiP());
        return;
      } catch {
        closePiP();
        setNotice('تعذر فتح نافذة صورة داخل صورة. جرّب فتح الموقع في Chrome أو Edge.');
        return;
      }
    }

    setNotice('ميزة النافذة العائمة (PiP) غير مدعومة في هذا المتصفح. جرّب Chrome أو Edge أو Safari الحديث.');
  }, [closePiP, docPiP, isDocumentPiPSupported, isLiveActive, isMuted, isOpen, isVideoPiPSupported, moodLabel, robotName, startAnimationLoop, stopLoop]);

  // Keep OS MediaSession Play/Pause state and hidden video playback synced with Live Voice while Video PiP is open
  useEffect(() => {
    if (!isOpen || pipWinRef.current) return;
    if (isLiveActive && videoRef.current?.paused) {
      ignoreVideoEventUntilRef.current = Date.now() + 350;
      void videoRef.current.play().catch(() => undefined);
    }
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
    try {
      navigator.mediaSession.playbackState = isLiveActive ? 'playing' : 'paused';
      if (typeof MediaMetadata !== 'undefined') {
        navigator.mediaSession.metadata = new MediaMetadata({
          title: robotName,
          artist: isLiveActive ? 'المحادثة الحية شغّالة' : 'اضغط تشغيل لبدء المحادثة الحية',
          album: moodLabel,
        });
      }
    } catch { /* ignore */ }
  }, [isLiveActive, isOpen, moodLabel, robotName]);

  // Keep reactive refs used smoothly
  useEffect(() => {
    void mood; void theme; void accessory; void audioLevelRef; void spectrumRef;
  }, [mood, theme, accessory, audioLevelRef, spectrumRef]);

  useEffect(() => () => closePiP(), [closePiP]);

  return {
    isOpen,
    isDocumentPiPSupported,
    isVideoPiPSupported,
    notice,
    togglePiP,
    closePiP,
    clearNotice: () => setNotice(null),
  };
}
