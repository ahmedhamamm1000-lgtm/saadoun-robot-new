import dotenv from 'dotenv';
dotenv.config();

import express from 'express';
import http from 'http';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { WebSocketServer, WebSocket } from 'ws';
import { GoogleGenAI, LiveServerMessage, Modality, Type } from '@google/genai';
import { buildSaadounSystemPrompt } from './src/lib/persona';
import {
  ALLOWED_UI_ACTIONS,
  buildLiveToolDeclarations,
  LIVE_MODEL,
  parseControlAppToolCall,
  sanitizeVoice,
} from './src/lib/liveConfig';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';
const IS_VERCEL = Boolean(process.env.VERCEL);

const ALLOWED_IMAGE_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);
const ALLOWED_AUDIO_MIMES = new Set(['audio/webm', 'audio/wav', 'audio/x-wav', 'audio/mpeg', 'audio/mp3', 'audio/mp4', 'audio/ogg', 'audio/x-m4a', 'audio/aac', 'audio/flac']);
const ALLOWED_VIDEO_MIMES = new Set(['video/mp4', 'video/webm', 'video/quicktime']);
const MAX_IMAGE_BASE64_LENGTH = 8 * 1024 * 1024;
const MAX_DOC_BASE64_LENGTH = 6 * 1024 * 1024;
const MAX_AUDIO_BASE64_LENGTH = 8 * 1024 * 1024;
const MAX_VIDEO_BASE64_LENGTH = 9 * 1024 * 1024;

const CHAT_MODEL = 'gemini-helium';
const IMAGE_MODEL = 'gemini-3.1-flash-lite-image';
const TTS_MODEL = 'gemini-3.8-flash-lite-tts';
const STT_MODEL = 'gemini-3.5-transcribe';

const apiKey = process.env.GEMINI_API_KEY || '';

const ai = new GoogleGenAI({
  apiKey,
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

const liveAi = new GoogleGenAI({
  apiKey,
  apiVersion: 'v1beta',
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

const audioAi = new GoogleGenAI({
  apiKey,
  apiVersion: 'v1beta',
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

function getFriendlyGeminiError(err: unknown): { status: number; message: string; code: string } {
  const raw = err instanceof Error ? err.message : String(err);
  if (/API_KEY_INVALID|API key not valid|403|PERMISSION_DENIED/i.test(raw)) {
    return {
      status: 403,
      code: 'AUTH_OR_KEY_ERROR',
      message: 'مفتاح Google Gemini API غير صالح أو غير مفعّل في بيئة الخادم. راجع إعدادات Secrets على الخادم.',
    };
  }
  if (/RESOURCE_EXHAUSTED|429|quota/i.test(raw)) {
    return {
      status: 429,
      code: 'QUOTA_EXCEEDED',
      message: 'تم الوصول للحد المؤقت لاستخدام Gemini API. حاول مرة أخرى بعد قليل أو راجع الحصة (Quota).',
    };
  }
  if (/NOT_FOUND|404|model/i.test(raw)) {
    return {
      status: 404,
      code: 'MODEL_UNAVAILABLE',
      message: 'النموذج المطلوب غير متاح حالياً في هذه المنطقة أو لهذا المشروع.',
    };
  }
  return {
    status: 502,
    code: 'UPSTREAM_ERROR',
    message: 'تعذر الاتصال بخدمة Google حالياً. حاول مرة أخرى بعد ثوانٍ.',
  };
}

function parseDataUrlImage(dataUrl: unknown): { data: string; mimeType: string } | null {
  if (typeof dataUrl !== 'string') return null;
  const match = dataUrl.match(/^data:(image\/(?:jpeg|jpg|png|webp|gif));base64,([A-Za-z0-9+/=\s]+)$/i);
  if (!match) return null;
  const rawMime = match[1].toLowerCase();
  const mimeType = rawMime === 'image/jpg' ? 'image/jpeg' : rawMime;
  const data = match[2].replace(/\s+/g, '');
  if (!ALLOWED_IMAGE_MIMES.has(mimeType) || data.length > MAX_IMAGE_BASE64_LENGTH) return null;
  return { data, mimeType };
}

function parseDataUrlAudio(dataUrl: unknown): { data: string; mimeType: string } | null {
  if (typeof dataUrl !== 'string') return null;
  const match = dataUrl.match(/^data:([^;,]+)(?:;[^;,]+)*;base64,([A-Za-z0-9+/=\s]+)$/i);
  if (!match) return null;
  const rawMime = match[1].trim().toLowerCase();
  const mimeType = rawMime === 'audio/mp3' ? 'audio/mpeg' : rawMime === 'audio/x-m4a' ? 'audio/mp4' : rawMime;
  const data = match[2].replace(/\s+/g, '');
  if (!ALLOWED_AUDIO_MIMES.has(rawMime) && !ALLOWED_AUDIO_MIMES.has(mimeType)) return null;
  if (data.length > MAX_AUDIO_BASE64_LENGTH) return null;
  return { data, mimeType };
}

function parseDataUrlVideo(dataUrl: unknown): { data: string; mimeType: string } | null {
  if (typeof dataUrl !== 'string') return null;
  const match = dataUrl.match(/^data:(video\/(?:mp4|webm|quicktime))(?:;[^;,]+)*;base64,([A-Za-z0-9+/=\s]+)$/i);
  if (!match) return null;
  const mimeType = match[1].trim().toLowerCase();
  const data = match[2].replace(/\s+/g, '');
  if (!ALLOWED_VIDEO_MIMES.has(mimeType) || data.length > MAX_VIDEO_BASE64_LENGTH) return null;
  return { data, mimeType };
}

function parseAudioPayload(base64Data: unknown, mimeTypeRaw: unknown): { data: string; mimeType: string } | null {
  if (typeof base64Data !== 'string' || base64Data.length < 16 || base64Data.length > MAX_AUDIO_BASE64_LENGTH) return null;
  const cleanMime = typeof mimeTypeRaw === 'string' ? mimeTypeRaw.split(';')[0].trim().toLowerCase() : 'audio/webm';
  if (!ALLOWED_AUDIO_MIMES.has(cleanMime)) return null;
  if (!/^[A-Za-z0-9+/=\s]+$/.test(base64Data)) return null;
  return { data: base64Data.replace(/\s+/g, ''), mimeType: cleanMime };
}

function isAllowedOrigin(
  originHeader: string | undefined,
  hostHeader: string | undefined,
  forwardedHostHeader?: string | string[] | undefined
): boolean {
  if (!originHeader) return true; // Same-origin fetch / non-browser health check
  try {
    const originUrl = new URL(originHeader);
    if (hostHeader && originUrl.host === hostHeader) return true;
    const rawForwarded = Array.isArray(forwardedHostHeader) ? forwardedHostHeader[0] : forwardedHostHeader;
    if (rawForwarded) {
      const forwardedHost = rawForwarded.split(',')[0].trim();
      if (forwardedHost && originUrl.host === forwardedHost) return true;
    }
    const vercelUrl = process.env.VERCEL_URL?.trim();
    if (vercelUrl && originUrl.host === vercelUrl.replace(/^https?:\/\//i, '')) return true;
    const vercelProdUrl = process.env.VERCEL_PROJECT_PRODUCTION_URL?.trim();
    if (vercelProdUrl && originUrl.host === vercelProdUrl.replace(/^https?:\/\//i, '')) return true;
    const appUrl = process.env.APP_URL;
    if (appUrl) {
      const configured = new URL(appUrl);
      if (originUrl.origin === configured.origin) return true;
    }
    if (originUrl.hostname === 'localhost' || originUrl.hostname === '127.0.0.1') return true;
    return false;
  } catch {
    return false;
  }
}

// Lightweight in-memory rate limiter (no external deps)
const rateBuckets = new Map<string, { count: number; resetAt: number }>();
function createRateLimiter(maxRequests: number, windowMs: number, bucketPrefix: string) {
  return (req: express.Request, res: express.Response, next: express.NextFunction) => {
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    const key = `${bucketPrefix}:${ip}`;
    const now = Date.now();
    const existing = rateBuckets.get(key);
    if (!existing || existing.resetAt <= now) {
      rateBuckets.set(key, { count: 1, resetAt: now + windowMs });
      if (rateBuckets.size > 5000) {
        for (const [k, v] of rateBuckets) {
          if (v.resetAt <= now) rateBuckets.delete(k);
        }
      }
      next();
      return;
    }
    if (existing.count >= maxRequests) {
      res.setHeader('Retry-After', String(Math.ceil((existing.resetAt - now) / 1000)));
      res.status(429).json({ error: 'تم تجاوز معدل الطلبات المسموح به مؤقتاً. انتظر قليلاً ثم أعد المحاولة.' });
      return;
    }
    existing.count += 1;
    next();
  };
}

export const app = express();
app.set('trust proxy', 1);
app.disable('x-powered-by');

// Safe security headers (no X-Frame-Options so AI Studio preview iframe works cleanly)
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(self), microphone=(self), geolocation=()');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
  next();
});

app.use(express.json({ limit: '16mb' }));

// General API rate limit + Origin check on state-changing POST requests
app.use('/api', createRateLimiter(60, 60_000, 'api'));
app.use('/api', (req, res, next) => {
  if (req.method === 'POST' && !isAllowedOrigin(req.headers.origin, req.headers.host, req.headers['x-forwarded-host'])) {
    res.status(403).json({ error: 'تم رفض الطلب لأسباب أمنية (Origin غير مطابق).' });
    return;
  }
  next();
});

const aiRateLimiter = createRateLimiter(18, 60_000, 'ai');
const diagRateLimiter = createRateLimiter(6, 60_000, 'diag');

app.get('/api/health', (_req, res) => {
  const ready = Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY.trim().length > 0);
  res.json({
    ok: true,
    geminiReady: ready,
    keyStorage: 'server-env',
    platform: IS_VERCEL ? 'Vercel Serverless' : 'Google AI Studio / Cloud Run',
    liveTransport: IS_VERCEL ? 'browser-direct' : 'ws-proxy',
    database: 'Firebase Firestore (Enterprise)',
    liveModel: LIVE_MODEL,
    chatModel: CHAT_MODEL,
    ttsModel: TTS_MODEL,
    sttModel: STT_MODEL,
    timestamp: new Date().toISOString(),
  });
});

function parseDataUrlPdf(dataUrl: unknown): { data: string; mimeType: string } | null {
  if (typeof dataUrl !== 'string') return null;
  const match = dataUrl.match(/^data:(application\/pdf);base64,([A-Za-z0-9+/=]+)$/);
  if (!match) return null;
  const [, mimeType, data] = match;
  if (data.length > MAX_DOC_BASE64_LENGTH) return null;
  return { data, mimeType };
}

function extractSafeUiActions(rawText: string): {
  cleanText: string;
  actions: Array<{ label: string; action: string; target?: string; value?: string | number | boolean; autoRun?: boolean }>;
} {
  const match = rawText.match(/\[\[UI_ACTIONS:([\s\S]*?)\]\]\s*$/);
  if (!match) return { cleanText: rawText.trim(), actions: [] };
  const cleanText = rawText.replace(/\[\[UI_ACTIONS:[\s\S]*?\]\]\s*$/, '').trim();
  const actions: Array<{ label: string; action: string; target?: string; value?: string | number | boolean; autoRun?: boolean }> = [];
  try {
    const parsed = JSON.parse(match[1]);
    if (Array.isArray(parsed)) {
      for (const item of parsed.slice(0, 6)) {
        if (!item || typeof item !== 'object') continue;
        const action = String((item as Record<string, unknown>).action || '');
        const label = String((item as Record<string, unknown>).label || '').trim().slice(0, 48);
        if (!ALLOWED_UI_ACTIONS.has(action) || !label) continue;
        const targetRaw = (item as Record<string, unknown>).target;
        const target = typeof targetRaw === 'string' ? targetRaw.slice(0, 300) : undefined;
        // Strict URL safety check: only http(s) allowed and never autoRun external URLs
        if (action === 'open_url') {
          if (!target || !/^https?:\/\//i.test(target)) continue;
          actions.push({ label, action, target, autoRun: false });
          continue;
        }
        const valueRaw = (item as Record<string, unknown>).value;
        const value =
          typeof valueRaw === 'string'
            ? valueRaw.slice(0, 800)
            : typeof valueRaw === 'number' || typeof valueRaw === 'boolean'
              ? valueRaw
              : undefined;
        const autoRun = Boolean((item as Record<string, unknown>).autoRun);
        actions.push({ label, action, target, value, autoRun });
      }
    }
  } catch {
    // Ignore malformed action JSON safely
  }
  return { cleanText: cleanText || 'تم تنفيذ طلبك يا هندسة!', actions };
}

app.post('/api/chat', aiRateLimiter, async (req, res) => {
  try {
    if (!process.env.GEMINI_API_KEY) {
      res.status(503).json({ error: 'مفتاح GEMINI_API_KEY غير متوفر في بيئة الخادم الحالية.' });
      return;
    }
    const {
      message,
      history,
      enableSearch,
      userName,
      memorySummary,
      robotName,
      globalSystemPrompt,
      userSystemPrompt,
      deviceContext,
      attachments,
    } = req.body ?? {};
    const trimmedMessage = typeof message === 'string' ? message.trim() : '';
    const rawAttachments = Array.isArray(attachments) ? attachments.slice(0, 5) : [];
    if ((!trimmedMessage && rawAttachments.length === 0) || trimmedMessage.length > 8000) {
      res.status(400).json({ error: 'الرسالة أو المرفق مطلوب ولازم النص يكون أقل من 8000 حرف.' });
      return;
    }

    const safeHistory = Array.isArray(history)
      ? history
          .slice(-12)
          .filter(
            (item): item is { role: 'user' | 'assistant'; text: string } =>
              Boolean(item) && (item.role === 'user' || item.role === 'assistant') && typeof item.text === 'string' && item.text.trim().length > 0
          )
          .map((item) => ({ role: item.role, text: item.text.slice(0, 4000) }))
      : [];

    const systemInstruction = buildSaadounSystemPrompt({
      robotName: typeof robotName === 'string' ? robotName.slice(0, 40) : undefined,
      userName: typeof userName === 'string' ? userName.slice(0, 80) : undefined,
      memorySummary: typeof memorySummary === 'string' ? memorySummary.slice(0, 2000) : undefined,
      globalSystemPrompt: typeof globalSystemPrompt === 'string' ? globalSystemPrompt.slice(0, 4000) : undefined,
      userSystemPrompt: typeof userSystemPrompt === 'string' ? userSystemPrompt.slice(0, 2000) : undefined,
      deviceContext: typeof deviceContext === 'string' ? deviceContext.slice(0, 2000) : undefined,
      voiceMode: false,
    });

    // Build multimodal content blocks for current user turn
    const currentContent: Array<Record<string, unknown>> = [];
    const textFileBlocks: string[] = [];

    for (const att of rawAttachments) {
      if (!att || typeof att !== 'object') continue;
      const a = att as { kind?: string; name?: string; mimeType?: string; dataUrl?: string; textContent?: string };
      const safeName = String(a.name || 'مرفق').slice(0, 100);
      if (a.kind === 'image') {
        const img = parseDataUrlImage(a.dataUrl);
        if (img) {
          currentContent.push({ type: 'image', mime_type: img.mimeType, data: img.data });
        }
      } else if (a.kind === 'audio' || (typeof a.mimeType === 'string' && a.mimeType.startsWith('audio/'))) {
        const aud = parseDataUrlAudio(a.dataUrl);
        if (aud) {
          currentContent.push({ type: 'audio', mime_type: aud.mimeType, data: aud.data });
        }
      } else if (a.kind === 'video' || (typeof a.mimeType === 'string' && a.mimeType.startsWith('video/'))) {
        const vid = parseDataUrlVideo(a.dataUrl);
        if (vid) {
          currentContent.push({ type: 'video', mime_type: vid.mimeType, data: vid.data });
        }
      } else if (a.mimeType === 'application/pdf' || (typeof a.dataUrl === 'string' && a.dataUrl.startsWith('data:application/pdf'))) {
        const pdf = parseDataUrlPdf(a.dataUrl);
        if (pdf) {
          currentContent.push({ type: 'document', mime_type: 'application/pdf', data: pdf.data });
        }
      } else if (typeof a.textContent === 'string' && a.textContent.trim().length > 0) {
        textFileBlocks.push(`\n--- محتوى الملف: ${safeName} ---\n${a.textContent.slice(0, 28000)}\n--- نهاية الملف ---`);
      }
    }

    const combinedText = [
      trimmedMessage || 'اقرأ وحلل المرفقات التالية بدقة واشرحلي محتواها بوضوح باللهجة المصرية.',
      ...textFileBlocks,
    ].join('\n');
    currentContent.push({ type: 'text', text: combinedText });

    const inputSteps: Array<Record<string, unknown>> = [];
    for (const h of safeHistory) {
      inputSteps.push({
        type: h.role === 'user' ? 'user_input' : 'model_output',
        content: [{ type: 'text', text: h.text }],
      });
    }
    inputSteps.push({ type: 'user_input', content: currentContent });

    const interaction = await ai.interactions.create({
      model: CHAT_MODEL,
      input:
        inputSteps.length === 1 && currentContent.length === 1
          ? combinedText
          : (inputSteps as never),
      system_instruction: systemInstruction,
      ...(enableSearch ? { tools: [{ type: 'google_search' }] } : {}),
      store: false,
    });

    const rawText = interaction.output_text?.trim() || 'تمام يا هندسة، وصلتني رسالتك بس مفيش رد نصي واضح، جرب تسألني تاني!';
    const { cleanText: text, actions } = extractSafeUiActions(rawText);
    const sources: Array<{ url: string; title?: string }> = [];
    const seenUrls = new Set<string>();
    for (const step of interaction.steps ?? []) {
      if (step.type === 'model_output') {
        for (const block of step.content ?? []) {
          if (block.type === 'text' && Array.isArray(block.annotations)) {
            for (const ann of block.annotations) {
              if (ann.type === 'url_citation' && ann.url && !seenUrls.has(ann.url)) {
                seenUrls.add(ann.url);
                sources.push({ url: ann.url, title: ann.title });
              }
            }
          }
        }
      }
    }
    res.json({ text, sources, actions });
  } catch (err) {
    console.error('[/api/chat error]', err);
    const friendly = getFriendlyGeminiError(err);
    res.status(friendly.status).json({ error: friendly.message });
  }
});

// Official Google Gemini Image Generation & Editing (gemini-3.1-flash-lite-image)
app.post('/api/images/generate', aiRateLimiter, async (req, res) => {
  try {
    if (!process.env.GEMINI_API_KEY) {
      res.status(503).json({ error: 'مفتاح GEMINI_API_KEY غير متوفر في بيئة الخادم الحالية.' });
      return;
    }
    const { prompt, sourceImage, aspectRatio } = req.body ?? {};
    const cleanPrompt = typeof prompt === 'string' ? prompt.trim().slice(0, 2000) : '';
    if (!cleanPrompt) {
      res.status(400).json({ error: 'اكتب وصف الصورة المطلوب توليدها أو تعديلها.' });
      return;
    }

    const src = parseDataUrlImage(sourceImage);
    const input = src
      ? [
          { type: 'image', mime_type: src.mimeType, data: src.data },
          { type: 'text', text: cleanPrompt },
        ]
      : cleanPrompt;

    const allowedRatios = new Set(['1:1', '2:3', '3:2', '3:4', '4:3', '4:5', '5:4', '9:16', '16:9', '21:9']);
    const safeRatio = typeof aspectRatio === 'string' && allowedRatios.has(aspectRatio) ? aspectRatio : '1:1';

    const interaction = await ai.interactions.create({
      model: IMAGE_MODEL,
      input: input as never,
      response_format: {
        type: 'image',
        ...(src ? {} : { aspect_ratio: safeRatio }),
      } as never,
      store: false,
    });

    // Prefer convenience property, then fallback-scan model_output steps per SDK contract
    let outImg: { data?: string; mime_type?: string } | undefined = interaction.output_image;
    if (!outImg?.data) {
      for (const step of interaction.steps ?? []) {
        if (step.type === 'model_output') {
          for (const block of step.content ?? []) {
            if (block.type === 'image' && block.data) {
              outImg = { data: block.data, mime_type: block.mime_type };
              break;
            }
          }
        }
        if (outImg?.data) break;
      }
    }

    if (!outImg?.data) {
      const modelNote = interaction.output_text?.trim();
      res.status(502).json({
        error:
          modelNote ||
          'لم يتم إرجاع صورة من نموذج الصور هذه المرة. تأكد من أن مفتاح Gemini API مفعّل عليه الفوترة (Paid Tier) في Settings > Secrets أو جرّب وصفاً مختلفاً.',
        code: 'NO_IMAGE_RETURNED',
      });
      return;
    }
    const mimeType = outImg.mime_type || 'image/png';
    res.json({
      imageUrl: `data:${mimeType};base64,${outImg.data}`,
      mimeType,
      text: interaction.output_text?.trim() || (src ? 'تم تعديل الصورة بنجاح يا هندسة!' : 'تم تصميم الصورة بنجاح يا هندسة!'),
      model: IMAGE_MODEL,
    });
  } catch (err) {
    const raw = err instanceof Error ? err.message : String(err);
    console.error('[/api/images/generate error]', raw);
    const friendly = getFriendlyGeminiError(err);
    if (friendly.code === 'QUOTA_EXCEEDED' || friendly.code === 'AUTH_OR_KEY_ERROR' || friendly.code === 'MODEL_UNAVAILABLE') {
      res.status(friendly.status).json({
        error: `توليد وتعديل الصور يحتاج مفتاح Gemini API مفعّل عليه الفوترة (Paid Tier) لنموذج ${IMAGE_MODEL} في Settings > Secrets. (${friendly.message})`,
        code: friendly.code,
      });
      return;
    }
    res.status(friendly.status).json({ error: friendly.message, code: friendly.code });
  }
});

app.post('/api/tts', aiRateLimiter, async (req, res) => {
  try {
    if (!process.env.GEMINI_API_KEY) {
      res.status(503).json({ error: 'مفتاح GEMINI_API_KEY غير متوفر حالياً في بيئة الخادم.' });
      return;
    }
    const { text, voice } = req.body ?? {};
    if (typeof text !== 'string' || !text.trim()) {
      res.status(400).json({ error: 'النص مطلوب لتحويله لصوت.' });
      return;
    }
    const cleanText = text
      .replace(/```[\s\S]*?```/g, ' الكود البرمجي معروض قدامك على الشاشة. ')
      .replace(/[*_#`~]+/g, ' ')
      .trim()
      .slice(0, 1800);

    const interaction = await audioAi.interactions.create({
      model: TTS_MODEL,
      input: [
        {
          type: 'text',
          text: cleanText,
          annotations: [
            {
              type: 'speech_metadata',
              style: 'Warm, friendly, natural Egyptian Arabic companion speaking clearly and enthusiastically',
            },
          ],
        },
      ],
      response_format: { type: 'audio' },
      generation_config: { speech_config: [{ voice: sanitizeVoice(voice) }] },
      store: false,
    });

    const audio = interaction.output_audio;
    if (!audio?.data) {
      res.status(502).json({ error: 'لم يتم توليد الصوت هذه المرة، حاول مرة أخرى.' });
      return;
    }
    res.json({ audioBase64: audio.data, mimeType: audio.mime_type || 'audio/wav', model: TTS_MODEL });
  } catch (err) {
    console.error('[/api/tts error]', err instanceof Error ? err.message : 'unknown');
    const friendly = getFriendlyGeminiError(err);
    res.status(friendly.status).json({ error: friendly.message, code: friendly.code });
  }
});

// Official Google Cloud STT via Gemini Interactions API (explicit consent required)
app.post('/api/stt', aiRateLimiter, async (req, res) => {
  try {
    if (!process.env.GEMINI_API_KEY) {
      res.status(503).json({ error: 'مفتاح GEMINI_API_KEY غير متوفر حالياً في بيئة الخادم.' });
      return;
    }
    const { audioBase64, mimeType, consentAccepted } = req.body ?? {};
    if (consentAccepted !== true) {
      res.status(400).json({ error: 'يجب تأكيد الموافقة الصريحة قبل إرسال الصوت إلى خدمة Google للتفريغ النصي.' });
      return;
    }
    const audio = parseAudioPayload(audioBase64, mimeType);
    if (!audio) {
      res.status(400).json({ error: 'ملف الصوت غير صالح أو يتجاوز الحجم المسموح به.' });
      return;
    }

    const interaction = await audioAi.interactions.create({
      model: STT_MODEL,
      input: [
        { type: 'audio', mime_type: audio.mimeType, data: audio.data },
        { type: 'text', text: 'فرّغ الكلام العربي بدقة كنص فقط دون أي إضافات أو تعليقات.' },
      ] as never,
      store: false,
    });

    const transcript = interaction.output_text?.trim() || '';
    res.json({ transcript, model: STT_MODEL });
  } catch (err) {
    console.error('[/api/stt error]', err instanceof Error ? err.message : 'unknown');
    const friendly = getFriendlyGeminiError(err);
    res.status(friendly.status).json({ error: friendly.message, code: friendly.code });
  }
});

// On-demand single-frame Google Vision analysis (explicit consent required, zero storage)
app.post('/api/vision/guard', aiRateLimiter, async (req, res) => {
  try {
    if (!process.env.GEMINI_API_KEY) {
      res.status(503).json({ error: 'مفتاح GEMINI_API_KEY غير متوفر حالياً في بيئة الخادم.' });
      return;
    }
    const { liveFrame, referenceFrame, guardActive, consentAccepted } = req.body ?? {};
    if (consentAccepted !== true) {
      res.status(400).json({ error: 'يتطلب تحليل الصورة موافقة صريحة من المستخدم قبل إرسالها إلى Google Vision.' });
      return;
    }
    const liveImg = parseDataUrlImage(liveFrame);
    if (!liveImg) {
      res.status(400).json({ error: 'صورة الكاميرا غير صالحة أو حجمها كبير جداً.' });
      return;
    }
    const refImg = parseDataUrlImage(referenceFrame);
    const promptText = refImg
      ? `الصورة الأولى هي صورة مرجعية اختارها المستخدم طوعاً للمقارنة. الصورة الثانية هي لقطة واحدة فقط طلب المستخدم تحليلها الآن. صف المشهد بإيجاز باللهجة المصرية واذكر إن كان هناك شخص ظاهر وما إذا كان يبدو مطابقاً للصورة المرجعية أم لا.`
      : `هذه لقطة واحدة فقط من كاميرا المستخدم طلب تحليلها الآن. صف المشهد بإيجاز باللهجة المصرية: هل يوجد شخص أو عناصر بارزة أو حركة واضحة؟ لا تخمّن بيانات شخصية أو صحية.`;

    const inputParts: Array<Record<string, unknown>> = [];
    if (refImg) inputParts.push({ type: 'image', mime_type: refImg.mimeType, data: refImg.data });
    inputParts.push({ type: 'image', mime_type: liveImg.mimeType, data: liveImg.data });
    inputParts.push({ type: 'text', text: promptText });

    const interaction = await ai.interactions.create({
      model: CHAT_MODEL,
      input: inputParts as never,
      system_instruction: `أنت نظام وصف المشهد المرئي الاختياري للمساعد الذكي (${guardActive ? 'وضع الانتباه' : 'تحليل عند الطلب'}). لا تحفظ أي صور. أعد النتيجة بتنسيق JSON دقيق فقط.`,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            personDetected: { type: 'boolean' },
            recognized: { type: 'boolean' },
            isDeveloper: { type: 'boolean' },
            alertLevel: { type: 'string', enum: ['safe', 'welcome', 'warning', 'alert'] },
            greeting: { type: 'string' },
            description: { type: 'string' },
          },
          required: ['personDetected', 'recognized', 'isDeveloper', 'alertLevel', 'greeting', 'description'],
        },
      },
      store: false,
    });

    const rawJson = interaction.output_text?.trim() || '{}';
    let parsed: Record<string, unknown> = {};
    try {
      parsed = JSON.parse(rawJson) as Record<string, unknown>;
    } catch {
      parsed = { personDetected: false, recognized: false, isDeveloper: false, alertLevel: 'safe', greeting: 'تم تحليل اللقطة بنجاح.', description: rawJson.slice(0, 200) };
    }

    res.json({
      personDetected: Boolean(parsed.personDetected),
      recognized: Boolean(parsed.recognized),
      isDeveloper: Boolean(parsed.isDeveloper),
      alertLevel: parsed.alertLevel === 'welcome' || parsed.alertLevel === 'warning' || parsed.alertLevel === 'alert' ? parsed.alertLevel : 'safe',
      greeting: String(parsed.greeting || 'تم تحليل المشهد المطلوب بنجاح.'),
      description: String(parsed.description || 'لم يتم تخزين الصورة بعد التحليل.'),
      model: CHAT_MODEL,
    });
  } catch (err) {
    console.error('[/api/vision/guard error]', err instanceof Error ? err.message : 'unknown');
    const friendly = getFriendlyGeminiError(err);
    res.status(friendly.status).json({ error: friendly.message, code: friendly.code });
  }
});

// Explicit user-triggered Live Google API Diagnostics (quota/cost warning confirmed on client)
app.post('/api/diagnostics/live', diagRateLimiter, async (req, res) => {
  const { target, confirmedCostWarning } = req.body ?? {};
  if (confirmedCostWarning !== true) {
    res.status(400).json({ error: 'يجب تأكيد تحذير الحصة والتكلفة قبل تشغيل الاختبار الحي.' });
    return;
  }
  const timestamp = new Date().toISOString();
  if (!process.env.GEMINI_API_KEY) {
    res.status(503).json({
      ok: false,
      target: target === 'tts' ? 'tts' : 'chat',
      model: target === 'tts' ? TTS_MODEL : CHAT_MODEL,
      status: 503,
      latencyMs: 0,
      timestamp,
      summary: 'مفتاح GEMINI_API_KEY غير متوفر في بيئة الخادم.',
      suggestion: 'أضف GEMINI_API_KEY في Settings > Secrets على المنصة أو متغيرات بيئة Cloud Run.',
    });
    return;
  }
  const started = Date.now();
  try {
    if (target === 'tts') {
      const interaction = await audioAi.interactions.create({
        model: TTS_MODEL,
        input: [{ type: 'text', text: 'اختبار صوتي قصير' }],
        response_format: { type: 'audio' },
        generation_config: { speech_config: [{ voice: 'Puck' }] },
        store: false,
      });
      const ok = Boolean(interaction.output_audio?.data);
      res.json({
        ok,
        target: 'tts',
        model: TTS_MODEL,
        status: ok ? 200 : 502,
        latencyMs: Date.now() - started,
        timestamp,
        summary: ok ? 'تم استلام رد صوتي بنجاح من خدمة Google TTS.' : 'لم يُعد الخادم بيانات صوتية.',
        suggestion: ok ? 'الخدمة جاهزة للاستخدام.' : 'تحقق من تفعيل النموذج وحصة المشروع.',
      });
      return;
    }

    const interaction = await ai.interactions.create({
      model: CHAT_MODEL,
      input: 'أجب بكلمة واحدة فقط: جاهز',
      store: false,
    });
    const ok = Boolean(interaction.output_text && interaction.output_text.trim().length > 0);
    res.json({
      ok,
      target: 'chat',
      model: CHAT_MODEL,
      status: ok ? 200 : 502,
      latencyMs: Date.now() - started,
      timestamp,
      summary: ok ? 'تم الاتصال بنموذج Google Gemini النصي بنجاح.' : 'تم الرد بدون نص واضح.',
      suggestion: ok ? 'الخدمة جاهزة للاستخدام.' : 'راجع صلاحيات المفتاح أو الحصة المتاحة.',
    });
  } catch (err) {
    const friendly = getFriendlyGeminiError(err);
    res.status(friendly.status).json({
      ok: false,
      target: target === 'tts' ? 'tts' : 'chat',
      model: target === 'tts' ? TTS_MODEL : CHAT_MODEL,
      status: friendly.status,
      latencyMs: Date.now() - started,
      timestamp,
      summary: friendly.message,
      suggestion:
        friendly.code === 'QUOTA_EXCEEDED'
          ? 'انتظر قليلاً أو راجع حدود الفوترة والحصة (Billing / Quota) في مشروع Google Cloud.'
          : friendly.code === 'AUTH_OR_KEY_ERROR'
            ? 'تحقق من صحة مفتاح GEMINI_API_KEY وتفعيل Gemini API على المشروع.'
            : 'أعد المحاولة لاحقاً أو تحقق من اتصال الخادم.',
    });
  }
});

function setupWebSocketServer(server: http.Server) {
  const wss = new WebSocketServer({
    server,
    path: '/ws/live',
    maxPayload: 2 * 1024 * 1024,
    verifyClient: ({ origin, req }: { origin: string; req: http.IncomingMessage }) =>
      isAllowedOrigin(origin, req.headers.host, req.headers['x-forwarded-host']),
  });

  wss.on('connection', (clientWs: WebSocket) => {
    let liveSession: Awaited<ReturnType<typeof liveAi.live.connect>> | null = null;
    let sessionReady = false;
    let closed = false;

    const safeSend = (payload: Record<string, unknown>) => {
      if (!closed && clientWs.readyState === WebSocket.OPEN) {
        clientWs.send(JSON.stringify(payload));
      }
    };

    const cleanupSession = async () => {
      sessionReady = false;
      const s = liveSession;
      liveSession = null;
      if (s) {
        try { s.close(); } catch { /* ignore */ }
      }
    };

    let latestDeviceContext = '';

    clientWs.on('message', async (rawData) => {
      if (closed) return;
      let msg: {
        type?: string;
        data?: string;
        text?: string;
        voice?: string;
        userName?: string;
        robotName?: string;
        memorySummary?: string;
        globalSystemPrompt?: string;
        userSystemPrompt?: string;
        deviceContext?: string;
      };
      try {
        msg = JSON.parse(rawData.toString());
      } catch {
        safeSend({ type: 'error', message: 'صيغة الرسالة غير صالحة.' });
        return;
      }

      if (msg.type === 'init') {
        if (!process.env.GEMINI_API_KEY) {
          safeSend({ type: 'error', message: 'مفتاح GEMINI_API_KEY غير متوفر في بيئة الخادم.' });
          return;
        }
        await cleanupSession();
        latestDeviceContext = typeof msg.deviceContext === 'string' ? msg.deviceContext.slice(0, 2000) : '';
        try {
          const systemInstruction = buildSaadounSystemPrompt({
            robotName: typeof msg.robotName === 'string' ? msg.robotName.slice(0, 40) : undefined,
            userName: typeof msg.userName === 'string' ? msg.userName.slice(0, 80) : undefined,
            memorySummary: typeof msg.memorySummary === 'string' ? msg.memorySummary.slice(0, 2000) : undefined,
            globalSystemPrompt: typeof msg.globalSystemPrompt === 'string' ? msg.globalSystemPrompt.slice(0, 4000) : undefined,
            userSystemPrompt: typeof msg.userSystemPrompt === 'string' ? msg.userSystemPrompt.slice(0, 2000) : undefined,
            deviceContext: latestDeviceContext,
            voiceMode: true,
          });
          liveSession = await liveAi.live.connect({
            model: LIVE_MODEL,
            config: {
              responseModalities: [Modality.AUDIO],
              speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: sanitizeVoice(msg.voice) } } },
              inputAudioTranscription: {},
              outputAudioTranscription: {},
              systemInstruction,
              tools: buildLiveToolDeclarations(Type),
            },
            callbacks: {
              onopen: () => { sessionReady = true; safeSend({ type: 'ready' }); },
              onmessage: (message: LiveServerMessage) => {
                if (message.toolCall?.functionCalls && message.toolCall.functionCalls.length > 0) {
                  const responses: Array<{ id?: string; name?: string; response: Record<string, unknown> }> = [];
                  for (const fc of message.toolCall.functionCalls) {
                    const args = (fc.args || {}) as Record<string, unknown>;
                    if (fc.name === 'control_app') {
                      const parsed = parseControlAppToolCall(args);
                      if (parsed.button) {
                        safeSend({
                          type: 'tool_call',
                          name: 'control_app',
                          action: parsed.button.action,
                          target: parsed.button.target,
                          value: parsed.button.value,
                        });
                      }
                      responses.push({
                        id: fc.id,
                        name: fc.name,
                        response: { result: parsed.resultMessage },
                      });
                    } else if (fc.name === 'get_device_info') {
                      responses.push({
                        id: fc.id,
                        name: fc.name,
                        response: {
                          info: latestDeviceContext || 'معلومات الجهاز غير مرسلة حالياً.',
                        },
                      });
                    }
                  }
                  if (responses.length > 0 && liveSession) {
                    try {
                      liveSession.sendToolResponse({ functionResponses: responses as never });
                    } catch { /* ignore */ }
                  }
                }

                const content = message.serverContent;
                if (!content) return;
                if (content.interrupted) safeSend({ type: 'interrupted' });
                if (content.inputTranscription?.text) safeSend({ type: 'input_transcript', text: content.inputTranscription.text });
                if (content.outputTranscription?.text) safeSend({ type: 'output_transcript', text: content.outputTranscription.text });
                for (const part of content.modelTurn?.parts ?? []) {
                  if (part.inlineData?.data) safeSend({ type: 'audio', data: part.inlineData.data });
                }
                if (content.turnComplete) safeSend({ type: 'turn_complete' });
              },
              onerror: (err) => {
                console.error('[Gemini Live error]', err instanceof Error ? err.message : 'unknown');
                safeSend({ type: 'error', message: 'انقطع الاتصال بالصوت الحي مؤقتاً. يمكنك إعادة المحاولة.' });
              },
              onclose: () => { sessionReady = false; safeSend({ type: 'closed' }); },
            },
          });
        } catch (err) {
          console.error('[Gemini Live connect failed]', err instanceof Error ? err.message : 'unknown');
          const friendly = getFriendlyGeminiError(err);
          safeSend({ type: 'error', message: friendly.message });
        }
        return;
      }

      if (!liveSession || !sessionReady) return;
      if (msg.type === 'audio' && typeof msg.data === 'string' && msg.data.length > 0) {
        try { liveSession.sendRealtimeInput({ audio: { data: msg.data, mimeType: 'audio/pcm;rate=16000' } }); } catch { /* ignore */ }
      } else if (msg.type === 'video' && typeof msg.data === 'string' && msg.data.length > 0) {
        try { liveSession.sendRealtimeInput({ video: { data: msg.data, mimeType: 'image/jpeg' } }); } catch { /* ignore */ }
      } else if (msg.type === 'text' && typeof msg.text === 'string' && msg.text.trim().length > 0) {
        try { liveSession.sendRealtimeInput({ text: msg.text.trim().slice(0, 2000) }); } catch { /* ignore */ }
      } else if (msg.type === 'update_context') {
        if (typeof msg.deviceContext === 'string') {
          latestDeviceContext = msg.deviceContext.slice(0, 2000);
        }
        try {
          liveSession.sendContextUpdate({
            systemInstruction: buildSaadounSystemPrompt({
              robotName: typeof msg.robotName === 'string' ? msg.robotName.slice(0, 40) : undefined,
              userName: typeof msg.userName === 'string' ? msg.userName.slice(0, 80) : undefined,
              memorySummary: typeof msg.memorySummary === 'string' ? msg.memorySummary.slice(0, 2000) : undefined,
              globalSystemPrompt: typeof msg.globalSystemPrompt === 'string' ? msg.globalSystemPrompt.slice(0, 4000) : undefined,
              userSystemPrompt: typeof msg.userSystemPrompt === 'string' ? msg.userSystemPrompt.slice(0, 2000) : undefined,
              deviceContext: latestDeviceContext,
              voiceMode: true,
            }),
          });
        } catch { /* ignore */ }
      } else if (msg.type === 'stop') {
        await cleanupSession();
        safeSend({ type: 'closed' });
      }
    });

    clientWs.on('close', () => { closed = true; void cleanupSession(); });
    clientWs.on('error', () => { closed = true; void cleanupSession(); });
  });
}

async function startServer() {
  const server = http.createServer(app);
  setupWebSocketServer(server);
  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({ server: { middlewareMode: true }, appType: 'spa' });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    const staticDir = fs.existsSync(distDir) ? distDir : __dirname;
    app.use(express.static(staticDir));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api/') || req.path.startsWith('/ws/')) { next(); return; }
      res.sendFile(path.join(staticDir, 'index.html'));
    });
  }
  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Saadoun server listening on http://localhost:${PORT} (${IS_PROD ? 'production' : 'development'})`);
  });
}

const isDirectExecution = (() => {
  try {
    const entry = process.argv[1];
    if (!entry) return false;
    return path.resolve(entry) === path.resolve(__filename);
  } catch {
    return false;
  }
})();

if (!IS_VERCEL && isDirectExecution) {
  startServer().catch((err) => {
    console.error('Failed to start server:', err);
    process.exit(1);
  });
}

export default app;
