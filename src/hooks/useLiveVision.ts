import { useCallback, useEffect, useRef, useState } from 'react';
import type { GuardEvent, KnownFace, LiveVisionResult } from '../types';
import { describeLiveVisionClient, isClientGeminiConfigured } from '../lib/geminiClient';
import { safeReadApiJson } from '../lib/geminiHelpers';
import { computeFrameDifference, formatLiveVisionForContext, normalizeLiveVisionPayload } from '../lib/faceVision';

interface UseLiveVisionOptions {
  knownFaces: KnownFace[];
  onGuardEvent: (event: GuardEvent, speakGreeting?: boolean) => void;
  onMoodChange: (mood: 'happy' | 'alert' | 'idle' | 'thinking') => void;
  onReportError?: (msg: string) => void;
  onSpeakGreeting?: (text: string) => void;
  onSendLiveVideoFrame?: (base64Jpeg: string) => void;
  liveVoiceActive?: boolean;
}

export function useLiveVision(options: UseLiveVisionOptions) {
  const {
    knownFaces,
    onGuardEvent,
    onMoodChange,
    onReportError,
    onSpeakGreeting,
    onSendLiveVideoFrame,
    liveVoiceActive = false,
  } = options;

  const streamRef = useRef<MediaStream | null>(null);
  const videoElRef = useRef<HTMLVideoElement | null>(null);
  const hiddenVideoRef = useRef<HTMLVideoElement | null>(null);
  const sampleCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const prevSampleRef = useRef<Uint8ClampedArray | null>(null);
  const analyzingRef = useRef(false);
  const lastAutoScanAtRef = useRef(0);
  const lastGreetedRef = useRef<Map<string, number>>(new Map());

  const [cameraActive, setCameraActive] = useState(false);
  const [facingMode, setFacingMode] = useState<'user' | 'environment'>('user');
  const [autoScanEnabled, setAutoScanEnabled] = useState(true);
  const [autoGreetEnabled, setAutoGreetEnabled] = useState(true);
  const [scanIntervalSec, setScanIntervalSec] = useState(8);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [latestResult, setLatestResult] = useState<LiveVisionResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  const knownFacesRef = useRef(knownFaces);
  knownFacesRef.current = knownFaces;
  const latestResultRef = useRef(latestResult);
  latestResultRef.current = latestResult;
  const cameraActiveRef = useRef(cameraActive);
  cameraActiveRef.current = cameraActive;
  const autoScanRef = useRef(autoScanEnabled);
  autoScanRef.current = autoScanEnabled;
  const autoGreetRef = useRef(autoGreetEnabled);
  autoGreetRef.current = autoGreetEnabled;
  const scanIntervalRef = useRef(scanIntervalSec);
  scanIntervalRef.current = scanIntervalSec;
  const onGuardEventRef = useRef(onGuardEvent);
  onGuardEventRef.current = onGuardEvent;
  const onMoodChangeRef = useRef(onMoodChange);
  onMoodChangeRef.current = onMoodChange;
  const onReportErrorRef = useRef(onReportError);
  onReportErrorRef.current = onReportError;
  const onSpeakGreetingRef = useRef(onSpeakGreeting);
  onSpeakGreetingRef.current = onSpeakGreeting;
  const onSendLiveVideoFrameRef = useRef(onSendLiveVideoFrame);
  onSendLiveVideoFrameRef.current = onSendLiveVideoFrame;

  const attachStreamToVideo = useCallback((el: HTMLVideoElement | null) => {
    videoElRef.current = el;
    if (el && streamRef.current && el.srcObject !== streamRef.current) {
      el.srcObject = streamRef.current;
      void el.play().catch(() => undefined);
    }
  }, []);

  const ensureHiddenVideo = useCallback(() => {
    if (typeof document === 'undefined') return null;
    if (!hiddenVideoRef.current) {
      const v = document.createElement('video');
      v.playsInline = true;
      v.muted = true;
      v.autoplay = true;
      hiddenVideoRef.current = v;
    }
    return hiddenVideoRef.current;
  }, []);

  const stopCamera = useCallback(() => {
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) track.stop();
      streamRef.current = null;
    }
    if (videoElRef.current) videoElRef.current.srcObject = null;
    if (hiddenVideoRef.current) hiddenVideoRef.current.srcObject = null;
    prevSampleRef.current = null;
    setCameraActive(false);
    cameraActiveRef.current = false;
  }, []);

  const captureFrameDataUrl = useCallback((maxWidth = 512, quality = 0.78): string | null => {
    const activeVideo =
      (videoElRef.current && videoElRef.current.videoWidth > 0 ? videoElRef.current : null) ||
      (hiddenVideoRef.current && hiddenVideoRef.current.videoWidth > 0 ? hiddenVideoRef.current : null);
    if (!activeVideo) return null;
    const canvas = document.createElement('canvas');
    const scale = Math.min(1, maxWidth / activeVideo.videoWidth);
    canvas.width = Math.max(1, Math.round(activeVideo.videoWidth * scale));
    canvas.height = Math.max(1, Math.round(activeVideo.videoHeight * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(activeVideo, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', quality);
  }, []);

  const analyzeFrame = useCallback(
    async (question?: string, opts?: { isAuto?: boolean; silent?: boolean }): Promise<LiveVisionResult | null> => {
      if (!cameraActiveRef.current || analyzingRef.current) return latestResultRef.current;
      const frame = captureFrameDataUrl(512, 0.76);
      if (!frame) return null;

      analyzingRef.current = true;
      setIsAnalyzing(true);
      if (!opts?.isAuto) onMoodChangeRef.current('thinking');
      setError(null);

      try {
        let result: LiveVisionResult | null = null;
        const facesPayload = knownFacesRef.current.slice(0, 6);

        if (isClientGeminiConfigured()) {
          try {
            result = await describeLiveVisionClient({
              liveFrame: frame,
              knownFaces: facesPayload,
              question,
            });
          } catch (clientErr) {
            try {
              const res = await fetch('/api/vision/describe', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  liveFrame: frame,
                  knownFaces: facesPayload,
                  question,
                }),
              });
              const data = await safeReadApiJson(res, 'تعذر تحليل الكاميرا.');
              result = { ...normalizeLiveVisionPayload(data), updatedAt: Date.now() };
            } catch {
              throw clientErr;
            }
          }
        } else {
          const res = await fetch('/api/vision/describe', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              liveFrame: frame,
              knownFaces: facesPayload,
              question,
            }),
          });
          const data = await safeReadApiJson(res, 'تعذر تحليل الكاميرا.');
          result = { ...normalizeLiveVisionPayload(data), updatedAt: Date.now() };
        }

        if (result) {
          setLatestResult(result);
          latestResultRef.current = result;
          const matchedPeople = result.people.filter((p) => p.matched);
          const hasMatched = matchedPeople.length > 0;

          if (result.alertLevel === 'alert' || result.alertLevel === 'warning') {
            onMoodChangeRef.current('alert');
          } else if (hasMatched || result.alertLevel === 'welcome') {
            onMoodChangeRef.current('happy');
          } else if (!opts?.isAuto) {
            onMoodChangeRef.current('idle');
          }

          if (!opts?.silent) {
            onGuardEventRef.current(
              {
                id: `guard_${Date.now()}`,
                recognized: hasMatched,
                isDeveloper: hasMatched,
                alertLevel: result.alertLevel,
                summary:
                  (question ? result.answer : result.greeting || result.sceneDescription).slice(0, 380) ||
                  'تم تحليل المشهد.',
                createdAt: Date.now(),
              },
              false
            );
          }

          if (opts?.isAuto && autoGreetRef.current && hasMatched) {
            const now = Date.now();
            const firstMatched = matchedPeople[0];
            const lastAt = lastGreetedRef.current.get(firstMatched.name) || 0;
            if (now - lastAt > 25_000) {
              lastGreetedRef.current.set(firstMatched.name, now);
              const greetText = result.greeting || `أهلاً يا ${firstMatched.name}! منوّر الدنيا.`;
              onSpeakGreetingRef.current?.(greetText);
            }
          }
        }
        return result;
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'حصل خطأ أثناء تحليل الكاميرا الحية.';
        if (!opts?.isAuto) {
          setError(msg);
          onReportErrorRef.current?.(msg);
          onMoodChangeRef.current('idle');
        }
        return null;
      } finally {
        analyzingRef.current = false;
        setIsAnalyzing(false);
      }
    },
    [captureFrameDataUrl]
  );

  const startCamera = useCallback(
    async (overrideFacing?: 'user' | 'environment') => {
      setError(null);
      const nextFacing = overrideFacing ?? facingMode;
      if (streamRef.current) {
        for (const t of streamRef.current.getTracks()) t.stop();
        streamRef.current = null;
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: nextFacing, width: { ideal: 640 }, height: { ideal: 480 } },
          audio: false,
        });
        streamRef.current = stream;
        setFacingMode(nextFacing);

        const hv = ensureHiddenVideo();
        if (hv) {
          hv.srcObject = stream;
          await hv.play().catch(() => undefined);
        }
        if (videoElRef.current) {
          videoElRef.current.srcObject = stream;
          await videoElRef.current.play().catch(() => undefined);
        }

        prevSampleRef.current = null;
        lastAutoScanAtRef.current = 0;
        setCameraActive(true);
        cameraActiveRef.current = true;

        // Initial automatic frame scan shortly after video dimensions stabilize
        setTimeout(() => {
          if (cameraActiveRef.current && autoScanRef.current) {
            lastAutoScanAtRef.current = Date.now();
            void analyzeFrame(undefined, { isAuto: true, silent: true });
          }
        }, 900);
        return true;
      } catch {
        const msg = 'تعذر تشغيل الكاميرا. اسمح بالوصول للكاميرا من إعدادات المتصفح ثم أعد المحاولة.';
        setError(msg);
        onReportErrorRef.current?.(msg);
        return false;
      }
    },
    [analyzeFrame, ensureHiddenVideo, facingMode]
  );

  const switchFacingMode = useCallback(async () => {
    const next = facingMode === 'user' ? 'environment' : 'user';
    if (cameraActiveRef.current) {
      await startCamera(next);
    } else {
      setFacingMode(next);
    }
  }, [facingMode, startCamera]);

  // Smart continuous watcher: checks local motion diff before triggering Gemini Vision
  useEffect(() => {
    if (!cameraActive || !autoScanEnabled) return;
    const id = window.setInterval(() => {
      if (!cameraActiveRef.current || !autoScanRef.current || analyzingRef.current) return;
      const now = Date.now();
      if (now - lastAutoScanAtRef.current < scanIntervalRef.current * 1000) return;

      const activeVideo =
        (hiddenVideoRef.current && hiddenVideoRef.current.videoWidth > 0 ? hiddenVideoRef.current : null) ||
        (videoElRef.current && videoElRef.current.videoWidth > 0 ? videoElRef.current : null);
      if (!activeVideo) return;

      if (!sampleCanvasRef.current) {
        sampleCanvasRef.current = document.createElement('canvas');
        sampleCanvasRef.current.width = 48;
        sampleCanvasRef.current.height = 36;
      }
      const ctx = sampleCanvasRef.current.getContext('2d', { willReadFrequently: true });
      if (!ctx) return;
      ctx.drawImage(activeVideo, 0, 0, 48, 36);
      const data = ctx.getImageData(0, 0, 48, 36).data;
      const diff = computeFrameDifference(prevSampleRef.current, data);
      prevSampleRef.current = new Uint8ClampedArray(data);

      // Scan on first run or meaningful motion/scene change
      if (diff >= 0.035 || !latestResultRef.current) {
        lastAutoScanAtRef.current = now;
        void analyzeFrame(undefined, { isAuto: true, silent: true });
      }
    }, 1000);
    return () => window.clearInterval(id);
  }, [analyzeFrame, autoScanEnabled, cameraActive]);

  // Stream low-FPS frames to Gemini Live Voice whenever both camera & Live Voice are active
  useEffect(() => {
    if (!cameraActive || !liveVoiceActive) return;
    const id = window.setInterval(() => {
      if (!cameraActiveRef.current) return;
      const dataUrl = captureFrameDataUrl(384, 0.6);
      if (!dataUrl) return;
      const comma = dataUrl.indexOf(',');
      if (comma > 0) {
        onSendLiveVideoFrameRef.current?.(dataUrl.slice(comma + 1));
      }
    }, 2200);
    return () => window.clearInterval(id);
  }, [cameraActive, captureFrameDataUrl, liveVoiceActive]);

  useEffect(() => {
    return () => {
      stopCamera();
    };
  }, [stopCamera]);

  const getVisionContextText = useCallback(() => {
    return formatLiveVisionForContext(latestResultRef.current, knownFacesRef.current, cameraActiveRef.current);
  }, []);

  return {
    cameraActive,
    facingMode,
    autoScanEnabled,
    autoGreetEnabled,
    scanIntervalSec,
    isAnalyzing,
    latestResult,
    error,
    streamRef,
    setAutoScanEnabled,
    setAutoGreetEnabled,
    setScanIntervalSec,
    startCamera,
    stopCamera,
    switchFacingMode,
    attachStreamToVideo,
    captureFrameDataUrl,
    analyzeFrame,
    getVisionContextText,
    clearError: () => setError(null),
  };
}
