import { useCallback, useEffect, useRef, useState } from 'react';
import { GoogleGenAI, LiveServerMessage, Modality, Type } from '@google/genai';
import { AIActionButton, VoiceOption } from '../types';
import { buildSaadounSystemPrompt } from '../lib/persona';
import {
  buildLiveToolDeclarations,
  LIVE_MODEL,
  parseControlAppToolCall,
  resolveLiveConnectionTarget,
  sanitizeVoice,
} from '../lib/liveConfig';

interface UseLiveAudioOptions {
  robotName?: string;
  voice: VoiceOption;
  userName?: string;
  memorySummary?: string;
  globalSystemPrompt?: string;
  userSystemPrompt?: string;
  getDeviceContext?: () => Promise<string>;
  bargeInSensitivity?: number;
  onTurnComplete?: (userText: string, assistantText: string) => void;
  onToolCall?: (action: AIActionButton) => void;
  onError?: (message: string) => void;
}

type LiveSessionHandle = Awaited<ReturnType<GoogleGenAI['live']['connect']>>;

function downsampleTo16k(buffer: Float32Array, inputSampleRate: number): Int16Array {
  if (inputSampleRate === 16000) {
    const out = new Int16Array(buffer.length);
    for (let i = 0; i < buffer.length; i++) {
      const s = Math.max(-1, Math.min(1, buffer[i]));
      out[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
    }
    return out;
  }
  const ratio = inputSampleRate / 16000;
  const newLength = Math.round(buffer.length / ratio);
  const out = new Int16Array(newLength);
  for (let i = 0; i < newLength; i++) {
    const start = Math.floor(i * ratio);
    const end = Math.min(buffer.length, Math.floor((i + 1) * ratio));
    let sum = 0;
    let count = 0;
    for (let j = start; j < end; j++) { sum += buffer[j]; count++; }
    const sample = count > 0 ? sum / count : 0;
    const clamped = Math.max(-1, Math.min(1, sample));
    out[i] = clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff;
  }
  return out;
}

function int16ToBase64(int16: Int16Array): string {
  const bytes = new Uint8Array(int16.buffer);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function base64ToFloat32Pcm(base64: string): Float32Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  const int16 = new Int16Array(bytes.buffer);
  const float32 = new Float32Array(int16.length);
  for (let i = 0; i < int16.length; i++) float32[i] = int16[i] / 0x8000;
  return float32;
}

function getFriendlyLiveError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err);
  if (/API_KEY_INVALID|API key not valid|403|PERMISSION_DENIED/i.test(raw)) {
    return 'مفتاح VITE_GEMINI_API_KEY غير صالح أو غير مفعّل. راجع إعدادات المتغيرات في Vercel وقيود الـ HTTP Referrer.';
  }
  if (/RESOURCE_EXHAUSTED|429|quota/i.test(raw)) {
    return 'تم الوصول للحد المؤقت لاستخدام Gemini Live API. حاول مرة أخرى بعد قليل.';
  }
  if (/permission|denied|notallowed/i.test(raw)) {
    return 'من فضلك اسمح للتطبيق باستخدام الميكروفون علشان سعدون يسمعك.';
  }
  return 'تعذر الاتصال بالمحادثة الصوتية الحية حالياً. حاول مرة أخرى بعد ثوانٍ.';
}

export function useLiveAudio(options: UseLiveAudioOptions) {
  const { robotName, voice, userName, memorySummary, globalSystemPrompt, userSystemPrompt, getDeviceContext, bargeInSensitivity = 0.085, onTurnComplete, onToolCall, onError } = options;

  const [isActive, setIsActive] = useState(false);
  const [isConnecting, setIsConnecting] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [isUserTalking, setIsUserTalking] = useState(false);
  const [liveUserText, setLiveUserText] = useState('');
  const [liveAssistantText, setLiveAssistantText] = useState('');
  const [statusError, setStatusError] = useState<string | null>(null);

  const audioLevelRef = useRef(0);
  const spectrumRef = useRef<number[]>([0, 0, 0, 0, 0, 0, 0, 0, 0]);
  const isSpeakingRef = useRef(false);
  const isMutedRef = useRef(false);

  const wsRef = useRef<WebSocket | null>(null);
  const directSessionRef = useRef<LiveSessionHandle | null>(null);
  const latestDeviceContextRef = useRef('');
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const inputCtxRef = useRef<AudioContext | null>(null);
  const outputCtxRef = useRef<AudioContext | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const activeSourcesRef = useRef<Set<AudioBufferSourceNode>>(new Set());
  const nextStartTimeRef = useRef(0);
  const rafRef = useRef<number | null>(null);
  const vadFramesRef = useRef(0);
  const currentUserTurnRef = useRef('');
  const currentAssistantTurnRef = useRef('');
  const standaloneAudioRef = useRef<HTMLAudioElement | null>(null);
  const isActiveRef = useRef(false);
  const isConnectingRef = useRef(false);
  const isUserTalkingRef = useRef(false);

  const onTurnCompleteRef = useRef(onTurnComplete);
  onTurnCompleteRef.current = onTurnComplete;
  const onToolCallRef = useRef(onToolCall);
  onToolCallRef.current = onToolCall;
  const getDeviceContextRef = useRef(getDeviceContext);
  getDeviceContextRef.current = getDeviceContext;
  const onErrorRef = useRef(onError);
  onErrorRef.current = onError;
  const voiceRef = useRef(voice);
  voiceRef.current = voice;
  const userNameRef = useRef(userName);
  userNameRef.current = userName;
  const memorySummaryRef = useRef(memorySummary);
  memorySummaryRef.current = memorySummary;

  const robotNameRef = useRef(robotName);
  robotNameRef.current = robotName;
  const globalPromptRef = useRef(globalSystemPrompt);
  globalPromptRef.current = globalSystemPrompt;
  const userPromptRef = useRef(userSystemPrompt);
  userPromptRef.current = userSystemPrompt;
  const bargeInRef = useRef(bargeInSensitivity);
  bargeInRef.current = bargeInSensitivity;

  const stopAllPlayback = useCallback(() => {
    for (const source of activeSourcesRef.current) {
      try { source.stop(); source.disconnect(); } catch { /* ignore */ }
    }
    activeSourcesRef.current.clear();
    nextStartTimeRef.current = outputCtxRef.current ? outputCtxRef.current.currentTime : 0;
    if (standaloneAudioRef.current) {
      standaloneAudioRef.current.pause();
      standaloneAudioRef.current = null;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try { window.speechSynthesis.cancel(); } catch { /* ignore */ }
    }
    isSpeakingRef.current = false;
    setIsSpeaking(false);
    audioLevelRef.current = 0;
  }, []);

  const speakLocalSpeech = useCallback((text: string): boolean => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return false;
    stopAllPlayback();
    const clean = text.replace(/```[\s\S]*?```/g, ' الكود البرمجي معروض على الشاشة. ').replace(/[*_#`~]+/g, ' ').trim();
    if (!clean) return false;
    try {
      const utter = new SpeechSynthesisUtterance(clean);
      utter.lang = 'ar-EG';
      utter.rate = 1;
      const voices = window.speechSynthesis.getVoices();
      const arVoice = voices.find((v) => v.lang.startsWith('ar-EG')) || voices.find((v) => v.lang.startsWith('ar'));
      if (arVoice) utter.voice = arVoice;
      utter.onstart = () => {
        isSpeakingRef.current = true;
        setIsSpeaking(true);
        audioLevelRef.current = 0.45;
      };
      utter.onend = () => {
        isSpeakingRef.current = false;
        setIsSpeaking(false);
        audioLevelRef.current = 0;
      };
      utter.onerror = () => {
        isSpeakingRef.current = false;
        setIsSpeaking(false);
        audioLevelRef.current = 0;
      };
      window.speechSynthesis.speak(utter);
      return true;
    } catch {
      return false;
    }
  }, [stopAllPlayback]);

  const createAudioContextSafe = (preferredRate?: number): AudioContext => {
    if (preferredRate) {
      try {
        return new AudioContext({ sampleRate: preferredRate });
      } catch {
        // Fallback to browser default sample rate
      }
    }
    return new AudioContext();
  };

  const ensureOutputContext = useCallback(() => {
    if (!outputCtxRef.current || outputCtxRef.current.state === 'closed') {
      const ctx = createAudioContextSafe(24000);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 128;
      analyser.smoothingTimeConstant = 0.65;
      analyser.connect(ctx.destination);
      outputCtxRef.current = ctx;
      analyserRef.current = analyser;
    }
    if (outputCtxRef.current.state === 'suspended') void outputCtxRef.current.resume().catch(() => undefined);
    return { ctx: outputCtxRef.current, analyser: analyserRef.current! };
  }, []);

  useEffect(() => {
    const data = new Uint8Array(64);
    const tick = () => {
      if (analyserRef.current && isSpeakingRef.current) {
        analyserRef.current.getByteFrequencyData(data);
        let sum = 0;
        const bins: number[] = [];
        for (let i = 0; i < 9; i++) {
          const idx = Math.min(data.length - 1, 2 + i * 3);
          const v = data[idx] / 255;
          bins.push(v);
          sum += v;
        }
        const avg = Math.min(1, (sum / 9) * 1.45);
        audioLevelRef.current = audioLevelRef.current * 0.45 + avg * 0.55;
        spectrumRef.current = bins;
      } else {
        audioLevelRef.current *= 0.82;
        if (audioLevelRef.current < 0.01) audioLevelRef.current = 0;
        spectrumRef.current = spectrumRef.current.map((v) => v * 0.8);
      }
      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
    return () => { if (rafRef.current) cancelAnimationFrame(rafRef.current); };
  }, []);

  const schedulePcmChunk = useCallback((base64Pcm: string) => {
    const { ctx, analyser } = ensureOutputContext();
    const samples = base64ToFloat32Pcm(base64Pcm);
    if (samples.length === 0) return;
    const audioBuffer = ctx.createBuffer(1, samples.length, 24000);
    audioBuffer.getChannelData(0).set(samples);
    const source = ctx.createBufferSource();
    source.buffer = audioBuffer;
    source.connect(analyser);
    const now = ctx.currentTime;
    if (nextStartTimeRef.current < now + 0.02) nextStartTimeRef.current = now + 0.05;
    source.start(nextStartTimeRef.current);
    nextStartTimeRef.current += audioBuffer.duration;
    activeSourcesRef.current.add(source);
    isSpeakingRef.current = true;
    setIsSpeaking(true);
    source.onended = () => {
      activeSourcesRef.current.delete(source);
      if (activeSourcesRef.current.size === 0) {
        isSpeakingRef.current = false;
        setIsSpeaking(false);
      }
    };
  }, [ensureOutputContext]);

  const playWavBase64 = useCallback(async (base64Wav: string, mimeType = 'audio/wav') => {
    stopAllPlayback();
    const { ctx, analyser } = ensureOutputContext();
    try {
      const binary = atob(base64Wav);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
      const buffer = await ctx.decodeAudioData(bytes.buffer.slice(0));
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.connect(analyser);
      activeSourcesRef.current.add(source);
      isSpeakingRef.current = true;
      setIsSpeaking(true);
      source.onended = () => {
        activeSourcesRef.current.delete(source);
        if (activeSourcesRef.current.size === 0) {
          isSpeakingRef.current = false;
          setIsSpeaking(false);
        }
      };
      source.start(0);
    } catch {
      const audio = new Audio(`data:${mimeType};base64,${base64Wav}`);
      standaloneAudioRef.current = audio;
      isSpeakingRef.current = true;
      setIsSpeaking(true);
      audio.onended = () => { isSpeakingRef.current = false; setIsSpeaking(false); standaloneAudioRef.current = null; };
      audio.onerror = () => { isSpeakingRef.current = false; setIsSpeaking(false); standaloneAudioRef.current = null; };
      await audio.play().catch(() => undefined);
    }
  }, [ensureOutputContext, stopAllPlayback]);

  const stopSession = useCallback(() => {
    stopAllPlayback();
    if (processorRef.current) { try { processorRef.current.disconnect(); } catch { /* ignore */ } processorRef.current = null; }
    if (inputCtxRef.current) { void inputCtxRef.current.close().catch(() => undefined); inputCtxRef.current = null; }
    if (mediaStreamRef.current) {
      for (const track of mediaStreamRef.current.getTracks()) track.stop();
      mediaStreamRef.current = null;
    }
    if (directSessionRef.current) {
      const s = directSessionRef.current;
      directSessionRef.current = null;
      try { s.close(); } catch { /* ignore */ }
    }
    if (wsRef.current) {
      try {
        if (wsRef.current.readyState === WebSocket.OPEN) wsRef.current.send(JSON.stringify({ type: 'stop' }));
        wsRef.current.close();
      } catch { /* ignore */ }
      wsRef.current = null;
    }
    setIsActive(false);
    isActiveRef.current = false;
    setIsConnecting(false);
    isConnectingRef.current = false;
    setIsUserTalking(false);
    isUserTalkingRef.current = false;
    setIsMuted(false);
    isMutedRef.current = false;
    setLiveUserText('');
    setLiveAssistantText('');
    currentUserTurnRef.current = '';
    currentAssistantTurnRef.current = '';
  }, [stopAllPlayback]);

  const attachMicCapture = useCallback((stream: MediaStream, sendAudioChunk: (base64Pcm: string) => void) => {
    isConnectingRef.current = false;
    isActiveRef.current = true;
    setIsConnecting(false);
    setIsActive(true);
    const inputCtx =
      inputCtxRef.current && inputCtxRef.current.state !== 'closed'
        ? inputCtxRef.current
        : createAudioContextSafe(16000);
    inputCtxRef.current = inputCtx;
    if (inputCtx.state === 'suspended') void inputCtx.resume().catch(() => undefined);
    const source = inputCtx.createMediaStreamSource(stream);
    const processor = inputCtx.createScriptProcessor(2048, 1, 1);
    processorRef.current = processor;

    processor.onaudioprocess = (e) => {
      if (isMutedRef.current || !isActiveRef.current) return;
      const channelData = e.inputBuffer.getChannelData(0);
      let energy = 0;
      for (let i = 0; i < channelData.length; i++) energy += channelData[i] * channelData[i];
      const rms = Math.sqrt(energy / channelData.length);
      const threshold = isSpeakingRef.current ? bargeInRef.current : 0.025;
      if (rms > threshold) {
        vadFramesRef.current++;
        if (!isUserTalkingRef.current) {
          isUserTalkingRef.current = true;
          setIsUserTalking(true);
        }
        if (isSpeakingRef.current && vadFramesRef.current >= 2) stopAllPlayback();
      } else {
        vadFramesRef.current = 0;
        if (rms < 0.015 && isUserTalkingRef.current) {
          isUserTalkingRef.current = false;
          setIsUserTalking(false);
        }
      }
      if (!isSpeakingRef.current && rms > 0.02) {
        audioLevelRef.current = Math.max(audioLevelRef.current * 0.7, Math.min(0.6, rms * 4.5));
      }
      sendAudioChunk(int16ToBase64(downsampleTo16k(channelData, inputCtx.sampleRate)));
    };
    source.connect(processor);
    processor.connect(inputCtx.destination);
  }, [stopAllPlayback]);

  const startSession = useCallback(async () => {
    if (isActiveRef.current || isConnectingRef.current) return;
    isConnectingRef.current = true;
    setStatusError(null);
    setIsConnecting(true);
    setLiveUserText('');
    setLiveAssistantText('');
    currentUserTurnRef.current = '';
    currentAssistantTurnRef.current = '';

    try {
      ensureOutputContext();
      // Create & unlock input AudioContext inside the user gesture for mobile Safari/Chrome reliability
      const inputCtx = createAudioContextSafe(16000);
      if (inputCtx.state === 'suspended') void inputCtx.resume().catch(() => undefined);
      inputCtxRef.current = inputCtx;

      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 },
      });
      if (!isConnectingRef.current) {
        stream.getTracks().forEach((t) => t.stop());
        void inputCtx.close().catch(() => undefined);
        return;
      }
      mediaStreamRef.current = stream;

      const target = resolveLiveConnectionTarget(import.meta.env.VITE_GEMINI_API_KEY);
      if (target.mode === 'direct' && target.apiKey) {
        const deviceCtx = getDeviceContextRef.current ? await getDeviceContextRef.current().catch(() => '') : '';
        latestDeviceContextRef.current = deviceCtx;
        const systemInstruction = buildSaadounSystemPrompt({
          robotName: robotNameRef.current?.slice(0, 40),
          userName: userNameRef.current?.slice(0, 80),
          memorySummary: memorySummaryRef.current?.slice(0, 2000),
          globalSystemPrompt: globalPromptRef.current?.slice(0, 4000),
          userSystemPrompt: userPromptRef.current?.slice(0, 2000),
          deviceContext: deviceCtx.slice(0, 2000),
          voiceMode: true,
        });

        const liveAi = new GoogleGenAI({
          apiKey: target.apiKey,
          apiVersion: 'v1beta',
        });

        const session = await liveAi.live.connect({
          model: LIVE_MODEL,
          config: {
            responseModalities: [Modality.AUDIO],
            speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: sanitizeVoice(voiceRef.current) } } },
            inputAudioTranscription: {},
            outputAudioTranscription: {},
            systemInstruction,
            tools: buildLiveToolDeclarations(Type),
          },
          callbacks: {
            onopen: () => {
              if (!isConnectingRef.current) return;
              attachMicCapture(stream, (base64Pcm) => {
                const activeSession = directSessionRef.current;
                if (!activeSession) return;
                try {
                  activeSession.sendRealtimeInput({ audio: { data: base64Pcm, mimeType: 'audio/pcm;rate=16000' } });
                } catch { /* ignore */ }
              });
            },
            onmessage: (message: LiveServerMessage) => {
              if (message.toolCall?.functionCalls && message.toolCall.functionCalls.length > 0) {
                const responses: Array<{ id?: string; name?: string; response: Record<string, unknown> }> = [];
                for (const fc of message.toolCall.functionCalls) {
                  const args = (fc.args || {}) as Record<string, unknown>;
                  if (fc.name === 'control_app') {
                    const parsed = parseControlAppToolCall(args);
                    if (parsed.button) {
                      onToolCallRef.current?.(parsed.button);
                    }
                    responses.push({
                      id: fc.id,
                      name: fc.name,
                      response: { result: parsed.resultMessage },
                    });
                  } else if (fc.name === 'generate_or_edit_image') {
                    const prompt = typeof args.prompt === 'string' ? args.prompt.trim().slice(0, 600) : '';
                    const aspectRatio = typeof args.aspectRatio === 'string' ? args.aspectRatio.trim().slice(0, 12) : '1:1';
                    if (prompt) {
                      onToolCallRef.current?.({
                        label: 'توليد صورة بالصوت',
                        action: 'generate_or_edit_image',
                        target: aspectRatio,
                        value: prompt,
                        autoRun: true,
                      });
                      responses.push({
                        id: fc.id,
                        name: fc.name,
                        response: { result: 'تم فتح الدردشة وبدء توليد/تعديل الصورة الآن فعلياً.' },
                      });
                    } else {
                      responses.push({
                        id: fc.id,
                        name: fc.name,
                        response: { result: 'وصف الصورة مفقود، اطلب من المستخدم وصف الصورة بوضوح.' },
                      });
                    }
                  } else if (fc.name === 'send_chat_message') {
                    const messageText = typeof args.message === 'string' ? args.message.trim().slice(0, 1200) : '';
                    const mode = args.mode === 'post' ? 'post' : 'ask';
                    if (messageText) {
                      onToolCallRef.current?.({
                        label: mode === 'post' ? 'كتابة رد في الدردشة' : 'إرسال سؤال للدردشة',
                        action: 'send_chat_message',
                        target: mode,
                        value: messageText,
                        autoRun: true,
                      });
                      responses.push({
                        id: fc.id,
                        name: fc.name,
                        response: { result: mode === 'post' ? 'تم عرض الرد في نافذة الدردشة النصية بنجاح.' : 'تم إرسال الرسالة لمحرك الدردشة النصية بنجاح.' },
                      });
                    } else {
                      responses.push({
                        id: fc.id,
                        name: fc.name,
                        response: { result: 'نص الرسالة فارغ.' },
                      });
                    }
                  } else if (fc.name === 'get_device_info') {
                    responses.push({
                      id: fc.id,
                      name: fc.name,
                      response: { info: latestDeviceContextRef.current || 'معلومات الجهاز غير مرسلة حالياً.' },
                    });
                  }
                }
                const activeSession = directSessionRef.current;
                if (responses.length > 0 && activeSession) {
                  try {
                    activeSession.sendToolResponse({ functionResponses: responses as never });
                  } catch { /* ignore */ }
                }
              }

              const content = message.serverContent;
              if (!content) return;
              if (content.interrupted) stopAllPlayback();
              if (content.inputTranscription?.text) {
                currentUserTurnRef.current += content.inputTranscription.text;
                setLiveUserText(currentUserTurnRef.current);
              }
              if (content.outputTranscription?.text) {
                currentAssistantTurnRef.current += content.outputTranscription.text;
                setLiveAssistantText(currentAssistantTurnRef.current);
              }
              for (const part of content.modelTurn?.parts ?? []) {
                if (part.inlineData?.data) schedulePcmChunk(part.inlineData.data);
              }
              if (content.turnComplete) {
                const uText = currentUserTurnRef.current.trim();
                const aText = currentAssistantTurnRef.current.trim();
                if (uText || aText) onTurnCompleteRef.current?.(uText, aText);
                currentUserTurnRef.current = '';
                currentAssistantTurnRef.current = '';
              }
            },
            onerror: (err) => {
              const errText = getFriendlyLiveError(err);
              setStatusError(errText);
              onErrorRef.current?.(errText);
              stopSession();
            },
            onclose: () => {
              if (isActiveRef.current || isConnectingRef.current) {
                stopSession();
              }
            },
          },
        });

        if (!isConnectingRef.current && !isActiveRef.current) {
          try { session.close(); } catch { /* ignore */ }
          return;
        }
        directSessionRef.current = session;
        return;
      }

      // Fallback to server WebSocket proxy when VITE_GEMINI_API_KEY is unset (e.g. local AI Studio dev server)
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const ws = new WebSocket(`${protocol}//${window.location.host}/ws/live`);
      wsRef.current = ws;

      ws.onopen = async () => {
        const deviceCtx = getDeviceContextRef.current ? await getDeviceContextRef.current().catch(() => '') : '';
        ws.send(JSON.stringify({
          type: 'init',
          robotName: robotNameRef.current,
          voice: voiceRef.current,
          userName: userNameRef.current,
          memorySummary: memorySummaryRef.current,
          globalSystemPrompt: globalPromptRef.current,
          userSystemPrompt: userPromptRef.current,
          deviceContext: deviceCtx,
        }));
      };

      ws.onmessage = (event) => {
        let msg: {
          type?: string;
          data?: string;
          text?: string;
          message?: string;
          name?: string;
          action?: AIActionButton['action'];
          target?: string;
          value?: string | number | boolean;
        };
        try { msg = JSON.parse(event.data); } catch { return; }

        if (msg.type === 'tool_call' && msg.action) {
          onToolCallRef.current?.({
            label: msg.action,
            action: msg.action,
            target: msg.target,
            value: msg.value,
            autoRun: true,
          });
          return;
        }

        if (msg.type === 'ready') {
          attachMicCapture(stream, (base64Pcm) => {
            if (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) return;
            wsRef.current.send(JSON.stringify({ type: 'audio', data: base64Pcm }));
          });
          return;
        }
        if (msg.type === 'audio' && msg.data) schedulePcmChunk(msg.data);
        else if (msg.type === 'interrupted') stopAllPlayback();
        else if (msg.type === 'input_transcript' && msg.text) {
          currentUserTurnRef.current += msg.text;
          setLiveUserText(currentUserTurnRef.current);
        } else if (msg.type === 'output_transcript' && msg.text) {
          currentAssistantTurnRef.current += msg.text;
          setLiveAssistantText(currentAssistantTurnRef.current);
        } else if (msg.type === 'turn_complete') {
          const uText = currentUserTurnRef.current.trim();
          const aText = currentAssistantTurnRef.current.trim();
          if (uText || aText) onTurnCompleteRef.current?.(uText, aText);
          currentUserTurnRef.current = '';
          currentAssistantTurnRef.current = '';
        } else if (msg.type === 'error') {
          const errText = msg.message || 'تعذر الاتصال بالمحادثة الصوتية الحية.';
          setStatusError(errText);
          onErrorRef.current?.(errText);
          stopSession();
        } else if (msg.type === 'closed') {
          stopSession();
        }
      };

      ws.onerror = () => {
        const errText =
          'تعذر فتح قناة الصوت المباشر. على Vercel أو الاستضافات الـ Serverless يجب ضبط متغير البيئة VITE_GEMINI_API_KEY للاتصال مباشرة من المتصفح بـ Gemini Live API.';
        setStatusError(errText);
        onErrorRef.current?.(errText);
        stopSession();
      };
      ws.onclose = () => {
        if (isActiveRef.current || isConnectingRef.current) {
          stopSession();
        }
      };
    } catch (err) {
      const errText = getFriendlyLiveError(err);
      setStatusError(errText);
      onErrorRef.current?.(errText);
      stopSession();
    }
  }, [attachMicCapture, ensureOutputContext, schedulePcmChunk, stopAllPlayback, stopSession]);

  const toggleMute = useCallback(() => {
    setIsMuted((prev) => { const next = !prev; isMutedRef.current = next; return next; });
  }, []);

  const sendLiveContextUpdate = useCallback((summary: string, overrides?: { robotName?: string; globalSystemPrompt?: string }) => {
    const effectiveName = (overrides?.robotName ?? robotNameRef.current)?.slice(0, 40);
    const effectiveGlobalPrompt = (overrides?.globalSystemPrompt ?? globalPromptRef.current)?.slice(0, 4000);
    const sendNow = (deviceContext: string) => {
      latestDeviceContextRef.current = deviceContext;
      if (directSessionRef.current) {
        try {
          directSessionRef.current.sendContextUpdate({
            systemInstruction: buildSaadounSystemPrompt({
              robotName: effectiveName,
              memorySummary: summary.slice(0, 2000),
              userName: userNameRef.current?.slice(0, 80),
              globalSystemPrompt: effectiveGlobalPrompt,
              userSystemPrompt: userPromptRef.current?.slice(0, 2000),
              deviceContext: deviceContext.slice(0, 2000),
              voiceMode: true,
            }),
          });
        } catch { /* ignore */ }
      }
      if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
        wsRef.current.send(JSON.stringify({
          type: 'update_context',
          robotName: effectiveName,
          memorySummary: summary,
          userName: userNameRef.current,
          globalSystemPrompt: effectiveGlobalPrompt,
          userSystemPrompt: userPromptRef.current,
          deviceContext,
        }));
      }
    };
    if (getDeviceContextRef.current) {
      void getDeviceContextRef.current().then(sendNow).catch(() => sendNow(''));
    } else {
      sendNow('');
    }
  }, []);

  const sendVideoFrame = useCallback((base64Jpeg: string) => {
    if (!isActiveRef.current || !base64Jpeg) return;
    if (directSessionRef.current) {
      try {
        directSessionRef.current.sendRealtimeInput({ video: { data: base64Jpeg, mimeType: 'image/jpeg' } });
      } catch { /* ignore */ }
      return;
    }
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      try {
        wsRef.current.send(JSON.stringify({ type: 'video', data: base64Jpeg }));
      } catch { /* ignore */ }
    }
  }, []);

  useEffect(() => () => {
    stopSession();
    if (outputCtxRef.current) void outputCtxRef.current.close().catch(() => undefined);
  }, [stopSession]);

  return {
    isActive, isConnecting, isMuted, isSpeaking, isUserTalking,
    liveUserText, liveAssistantText, statusError, audioLevelRef, spectrumRef,
    startSession, stopSession, toggleMute, stopAllPlayback, playWavBase64, speakLocalSpeech,
    sendLiveContextUpdate, sendVideoFrame, clearError: () => setStatusError(null),
  };
}
