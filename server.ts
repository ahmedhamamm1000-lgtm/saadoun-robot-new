import dotenv from 'dotenv';
dotenv.config();

import express from 'express';
import http from 'http';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import dns from 'node:dns/promises';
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

import {
  buildGeminiContents,
  extractGroundingSources,
  extractSafeUiActions as extractClientSafeUiActions,
  extractWebSearchQueries,
  GEMINI_IMAGE_FALLBACK_MODEL,
  IMAGEN_MODEL,
  TEXT_CHAT_MODEL,
} from './src/lib/geminiHelpers';
import {
  detectWebSearchIntent,
  enrichAndDedupeSources,
  extractPageMetadataFromHtml,
  isBlockedHostOrIp,
  normalizeSafeHttpUrl,
  type PagePreviewMetadata,
} from './src/lib/webSearch';
import { buildVisionSystemPrompt, normalizeLiveVisionPayload } from './src/lib/faceVision';

const __filename = (() => {
  try {
    return typeof import.meta?.url === 'string' ? fileURLToPath(import.meta.url) : process.argv[1] || '';
  } catch {
    return process.argv[1] || '';
  }
})();
const __dirname = __filename ? path.dirname(__filename) : process.cwd();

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

function getServerApiKey(): string {
  return (process.env.GEMINI_API_KEY || '').trim();
}

function getAi() {
  return new GoogleGenAI({
    apiKey: getServerApiKey(),
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

function getLiveAi() {
  return new GoogleGenAI({
    apiKey: getServerApiKey(),
    apiVersion: 'v1beta',
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

function getAudioAi() {
  return new GoogleGenAI({
    apiKey: getServerApiKey(),
    apiVersion: 'v1beta',
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

function getStandardAi() {
  return new GoogleGenAI({ apiKey: getServerApiKey() });
}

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
const previewRateLimiter = createRateLimiter(30, 60_000, 'preview');

// In-memory LRU-capped cache for safe URL previews (10 min TTL)
const PREVIEW_CACHE_TTL_MS = 10 * 60_000;
const previewCache = new Map<string, { data: PagePreviewMetadata; expiresAt: number }>();

async function assertPublicHttpUrl(rawUrl: string): Promise<URL> {
  const safe = normalizeSafeHttpUrl(rawUrl);
  if (!safe) {
    throw new Error('الرابط غير صالح أو غير مدعوم. استخدم رابط http:// أو https:// صحيح.');
  }
  const parsed = new URL(safe);
  const host = parsed.hostname.toLowerCase();
  if (isBlockedHostOrIp(host)) {
    throw new Error('تم حجب هذا العنوان لأسباب أمنية (شبكة داخلية أو محلية).');
  }
  // Verify resolved DNS records do not point to private/loopback/metadata IPs
  try {
    const records = await dns.lookup(host, { all: true });
    if (!records || records.length === 0) {
      throw new Error('تعذر العثور على خادم هذا الموقع.');
    }
    for (const rec of records) {
      if (isBlockedHostOrIp(rec.address)) {
        throw new Error('تم حجب هذا العنوان لأسباب أمنية (يشير لشبكة داخلية).');
      }
    }
  } catch (err) {
    if (err instanceof Error && err.message.includes('أمنية')) throw err;
    throw new Error('تعذر الوصول إلى اسم نطاق الموقع المطلوب.');
  }
  return parsed;
}

async function fetchSafePagePreview(rawUrl: string, timeoutMs = 6000): Promise<PagePreviewMetadata> {
  const safeInitial = normalizeSafeHttpUrl(rawUrl);
  if (!safeInitial) {
    throw new Error('الرابط غير صالح أو غير مدعوم.');
  }

  const cached = previewCache.get(safeInitial);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.data;
  }

  let currentUrl = await assertPublicHttpUrl(safeInitial);
  let res: Response | null = null;

  for (let hop = 0; hop <= 3; hop += 1) {
    res = await fetch(currentUrl.toString(), {
      method: 'GET',
      redirect: 'manual',
      signal: AbortSignal.timeout(timeoutMs),
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; SaadounSearchPreview/1.0)',
        Accept: 'text/html,application/xhtml+xml,text/plain;q=0.8,*/*;q=0.2',
        'Accept-Language': 'ar,en;q=0.9',
      },
    });

    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers.get('location');
      if (!loc || hop === 3) break;
      const nextUrl = new URL(loc, currentUrl);
      currentUrl = await assertPublicHttpUrl(nextUrl.toString());
      continue;
    }
    break;
  }

  if (!res || !res.ok) {
    throw new Error(`الموقع رفض المعاينة أو غير متاح حالياً (رمز ${res?.status ?? 'غير معروف'}).`);
  }

  const contentType = (res.headers.get('content-type') || '').toLowerCase();
  if (!contentType.includes('text/html') && !contentType.includes('application/xhtml') && !contentType.includes('text/plain')) {
    throw new Error('هذا الرابط لا يشير إلى صفحة ويب قابلة للمعاينة.');
  }

  // Read capped response body (max 450 KB)
  const reader = res.body?.getReader();
  let html = '';
  if (reader) {
    const decoder = new TextDecoder('utf-8', { fatal: false });
    let totalBytes = 0;
    const maxBytes = 450_000;
    while (totalBytes < maxBytes) {
      const { value, done } = await reader.read();
      if (done) break;
      if (value) {
        totalBytes += value.byteLength;
        html += decoder.decode(value, { stream: true });
      }
    }
    try { await reader.cancel(); } catch { /* ignore */ }
  } else {
    html = (await res.text()).slice(0, 450_000);
  }

  const metadata = extractPageMetadataFromHtml(html, currentUrl.toString());
  if (previewCache.size >= 200) {
    const firstKey = previewCache.keys().next().value;
    if (firstKey) previewCache.delete(firstKey);
  }
  previewCache.set(safeInitial, { data: metadata, expiresAt: Date.now() + PREVIEW_CACHE_TTL_MS });
  return metadata;
}

app.post('/api/search/preview', previewRateLimiter, async (req, res) => {
  try {
    const { url } = req.body ?? {};
    if (typeof url !== 'string' || !url.trim()) {
      res.status(400).json({ error: 'الرابط مطلوب لإنشاء المعاينة.' });
      return;
    }
    const preview = await fetchSafePagePreview(url.trim(), 6000);
    res.json({ ok: true, preview });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'تعذر جلب معاينة الموقع حالياً.';
    res.status(400).json({ error: message });
  }
});

app.get('/api/health', (_req, res) => {
  const ready = getServerApiKey().length > 0;
  res.json({
    ok: true,
    geminiReady: ready,
    keyStorage: 'server-env',
    platform: IS_VERCEL ? 'Vercel Serverless' : 'Google AI Studio / Cloud Run',
    liveTransport: IS_VERCEL ? 'browser-direct' : 'ws-proxy',
    database: 'Firebase Firestore (Enterprise)',
    liveModel: LIVE_MODEL,
    chatModel: IS_VERCEL ? TEXT_CHAT_MODEL : CHAT_MODEL,
    imageModel: IS_VERCEL ? GEMINI_IMAGE_FALLBACK_MODEL : IMAGE_MODEL,
    ttsModel: TTS_MODEL,
    sttModel: IS_VERCEL ? TEXT_CHAT_MODEL : STT_MODEL,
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
    if (!getServerApiKey()) {
      res.status(503).json({
        error: 'مفتاح GEMINI_API_KEY غير متوفر في بيئة الخادم. أضف GEMINI_API_KEY أو VITE_GEMINI_API_KEY في Vercel Environment Variables ثم أعد النشر (Redeploy).',
      });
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

    const searchIntent = detectWebSearchIntent(trimmedMessage);
    const shouldUseSearch = Boolean(enableSearch) || searchIntent.shouldSearch;

    const systemInstruction = buildSaadounSystemPrompt({
      robotName: typeof robotName === 'string' ? robotName.slice(0, 40) : undefined,
      userName: typeof userName === 'string' ? userName.slice(0, 80) : undefined,
      memorySummary: typeof memorySummary === 'string' ? memorySummary.slice(0, 2000) : undefined,
      globalSystemPrompt: typeof globalSystemPrompt === 'string' ? globalSystemPrompt.slice(0, 4000) : undefined,
      userSystemPrompt: typeof userSystemPrompt === 'string' ? userSystemPrompt.slice(0, 2000) : undefined,
      deviceContext: typeof deviceContext === 'string' ? deviceContext.slice(0, 2000) : undefined,
      voiceMode: false,
      searchMode: shouldUseSearch,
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

    const enrichTopSources = async (
      rawList: Array<{ url: string; title?: string; snippet?: string; visited?: boolean }>
    ) => {
      const merged = enrichAndDedupeSources(
        [
          ...searchIntent.urls.map((u) => ({ url: u, visited: true })),
          ...rawList,
        ],
        8
      );
      if (!shouldUseSearch || merged.length === 0) return merged;
      // Enrich up to 2 top sources quickly (max 3s total) with OpenGraph image/description/price
      const targets = merged.slice(0, 2);
      const previews = await Promise.allSettled(
        targets.map((s) => fetchSafePagePreview(s.url, 2800))
      );
      return merged.map((src, idx) => {
        if (idx >= previews.length) return src;
        const p = previews[idx];
        if (p.status !== 'fulfilled') return src;
        const meta = p.value;
        return {
          ...src,
          title: meta.title || src.title,
          snippet: src.snippet || meta.description || meta.excerpt,
          imageUrl: meta.imageUrl || src.imageUrl,
          price: meta.price || src.price,
          faviconUrl: meta.faviconUrl || src.faviconUrl,
        };
      });
    };

    const runStandardChat = async () => {
      const stdAi = getStandardAi();
      const contents = buildGeminiContents({
        message: trimmedMessage,
        history: safeHistory,
        attachments: rawAttachments as never,
      });
      const fallbackModels = Array.from(
        new Set([TEXT_CHAT_MODEL, 'gemini-helium', 'gemini-flash-lite-latest', 'gemini-flash-latest', 'gemini-3-flash-preview'])
      );
      const callModel = async (model: string, mode: 'search_and_url' | 'search_only' | 'plain') => {
        const tools =
          mode === 'search_and_url'
            ? [{ googleSearch: {} }, { urlContext: {} }]
            : mode === 'search_only'
              ? [{ googleSearch: {} }]
              : undefined;
        const response = await stdAi.models.generateContent({
          model,
          contents: contents as never,
          config: {
            systemInstruction,
            ...(tools ? { tools } : {}),
          } as never,
        });
        const rawText =
          response.text?.trim() || 'تمام يا هندسة، وصلتني رسالتك بس مفيش رد نصي واضح، جرب تسألني تاني!';
        const { cleanText: text, actions } = extractClientSafeUiActions(rawText);
        const extractedSources = extractGroundingSources(response);
        const searchQueries = extractWebSearchQueries(response);
        const sources = await enrichTopSources(extractedSources);
        return { text, sources, searchQueries, actions, searchUsed: shouldUseSearch && mode !== 'plain' };
      };
      let lastErr: unknown = null;
      const modes: Array<'search_and_url' | 'search_only' | 'plain'> = shouldUseSearch
        ? searchIntent.hasUrl
          ? ['search_and_url', 'search_only', 'plain']
          : ['search_only', 'plain']
        : ['plain'];
      for (const model of fallbackModels) {
        for (const mode of modes) {
          try {
            return await callModel(model, mode);
          } catch (err) {
            lastErr = err;
            const raw = err instanceof Error ? err.message : String(err);
            if (/NOT_FOUND|404|no longer available/i.test(raw)) break;
          }
        }
      }
      throw lastErr || new Error('تعذر الحصول على رد من نموذج الدردشة.');
    };

    if (IS_VERCEL) {
      const stdResult = await runStandardChat();
      res.json(stdResult);
      return;
    }

    try {
      const runInteraction = async (mode: 'search_and_url' | 'search_only' | 'plain') => {
        const tools =
          mode === 'search_and_url'
            ? [{ type: 'google_search' }, { type: 'url_context' }]
            : mode === 'search_only'
              ? [{ type: 'google_search' }]
              : undefined;
        return await getAi().interactions.create({
          model: CHAT_MODEL,
          input:
            inputSteps.length === 1 && currentContent.length === 1
              ? combinedText
              : (inputSteps as never),
          system_instruction: systemInstruction,
          ...(tools ? { tools: tools as never } : {}),
          store: false,
        });
      };

      let interaction;
      let usedSearch = false;
      if (shouldUseSearch) {
        try {
          interaction = await runInteraction('search_and_url');
          usedSearch = true;
        } catch {
          try {
            interaction = await runInteraction('search_only');
            usedSearch = true;
          } catch {
            interaction = await runInteraction('plain');
          }
        }
      } else {
        interaction = await runInteraction('plain');
      }

      const rawText = interaction.output_text?.trim() || 'تمام يا هندسة، وصلتني رسالتك بس مفيش رد نصي واضح، جرب تسألني تاني!';
      const { cleanText: text, actions } = extractSafeUiActions(rawText);
      const rawSources: Array<{ url: string; title?: string; snippet?: string }> = [];
      for (const step of interaction.steps ?? []) {
        if (step.type === 'model_output') {
          for (const block of step.content ?? []) {
            if (block.type === 'text' && Array.isArray(block.annotations)) {
              for (const ann of block.annotations) {
                if (ann.type === 'url_citation' && ann.url) {
                  rawSources.push({ url: ann.url, title: ann.title });
                }
              }
            }
          }
        }
      }
      const sources = await enrichTopSources(rawSources);
      res.json({ text, sources, searchQueries: [], actions, searchUsed: usedSearch });
    } catch (primaryErr) {
      console.warn('[/api/chat primary model failed, falling back to gemini-2.5-flash]', primaryErr instanceof Error ? primaryErr.message : primaryErr);
      const stdResult = await runStandardChat();
      res.json(stdResult);
    }
  } catch (err) {
    console.error('[/api/chat error]', err);
    const friendly = getFriendlyGeminiError(err);
    res.status(friendly.status).json({ error: friendly.message });
  }
});

// Official Google Gemini Image Generation & Editing (supports both AI Studio & Vercel standard models)
app.post('/api/images/generate', aiRateLimiter, async (req, res) => {
  try {
    if (!getServerApiKey()) {
      res.status(503).json({
        error: 'مفتاح GEMINI_API_KEY غير متوفر في بيئة الخادم. أضف GEMINI_API_KEY أو VITE_GEMINI_API_KEY في Vercel Environment Variables ثم أعد النشر (Redeploy).',
      });
      return;
    }
    const { prompt, sourceImage, aspectRatio } = req.body ?? {};
    const cleanPrompt = typeof prompt === 'string' ? prompt.trim().slice(0, 2000) : '';
    if (!cleanPrompt) {
      res.status(400).json({ error: 'اكتب وصف الصورة المطلوب توليدها أو تعديلها.' });
      return;
    }

    const src = parseDataUrlImage(sourceImage);
    const allowedRatios = new Set(['1:1', '2:3', '3:2', '3:4', '4:3', '4:5', '5:4', '9:16', '16:9', '21:9']);
    const safeRatio = typeof aspectRatio === 'string' && allowedRatios.has(aspectRatio) ? aspectRatio : '1:1';
    const stdRatios = new Set(['1:1', '3:4', '4:3', '9:16', '16:9']);
    const safeStdRatio = stdRatios.has(safeRatio) ? safeRatio : '1:1';

    const runStandardImageGen = async () => {
      const stdAi = getStandardAi();
      // Try Imagen 3 first for pure text-to-image
      if (!src) {
        try {
          const imgRes = await stdAi.models.generateImages({
            model: IMAGEN_MODEL,
            prompt: cleanPrompt,
            config: {
              numberOfImages: 1,
              aspectRatio: safeStdRatio,
              outputMimeType: 'image/png',
            },
          });
          const generated = imgRes.generatedImages?.[0]?.image;
          if (generated?.imageBytes) {
            const mimeType = generated.mimeType || 'image/png';
            return {
              imageUrl: `data:${mimeType};base64,${generated.imageBytes}`,
              mimeType,
              text: 'تم رسم وتصميم الصورة بنجاح يا هندسة!',
              model: IMAGEN_MODEL,
            };
          }
        } catch (imagenErr) {
          console.warn('[/api/images/generate imagen fallback]', imagenErr instanceof Error ? imagenErr.message : imagenErr);
        }
      }

      const parts: Array<Record<string, unknown>> = [];
      if (src) {
        parts.push({ inlineData: { data: src.data, mimeType: src.mimeType } });
      }
      parts.push({ text: cleanPrompt });

      const response = await stdAi.models.generateContent({
        model: GEMINI_IMAGE_FALLBACK_MODEL,
        contents: [{ role: 'user', parts }] as never,
        config: {
          responseModalities: [Modality.IMAGE, Modality.TEXT],
        } as never,
      });

      const respParts = response.candidates?.[0]?.content?.parts || [];
      let imageData = '';
      let mimeType = 'image/png';
      const textChunks: string[] = [];
      for (const part of respParts) {
        if (part.inlineData?.data && !imageData) {
          imageData = part.inlineData.data;
          mimeType = part.inlineData.mimeType || 'image/png';
        } else if (typeof part.text === 'string' && part.text.trim()) {
          textChunks.push(part.text.trim());
        }
      }
      if (!imageData) {
        throw new Error(textChunks.join(' ') || 'لم يتم إرجاع صورة من نموذج الصور.');
      }
      return {
        imageUrl: `data:${mimeType};base64,${imageData}`,
        mimeType,
        text: textChunks.join(' ') || (src ? 'تم تعديل الصورة بنجاح يا هندسة!' : 'تم تصميم الصورة بنجاح يا هندسة!'),
        model: GEMINI_IMAGE_FALLBACK_MODEL,
      };
    };

    if (IS_VERCEL) {
      const stdImg = await runStandardImageGen();
      res.json(stdImg);
      return;
    }

    const input = src
      ? [
          { type: 'image', mime_type: src.mimeType, data: src.data },
          { type: 'text', text: cleanPrompt },
        ]
      : cleanPrompt;

    try {
      const interaction = await getAi().interactions.create({
        model: IMAGE_MODEL,
        input: input as never,
        response_format: {
          type: 'image',
          ...(src ? {} : { aspect_ratio: safeRatio }),
        } as never,
        store: false,
      });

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
        throw new Error(interaction.output_text?.trim() || 'NO_IMAGE_RETURNED');
      }
      const mimeType = outImg.mime_type || 'image/png';
      res.json({
        imageUrl: `data:${mimeType};base64,${outImg.data}`,
        mimeType,
        text: interaction.output_text?.trim() || (src ? 'تم تعديل الصورة بنجاح يا هندسة!' : 'تم تصميم الصورة بنجاح يا هندسة!'),
        model: IMAGE_MODEL,
      });
    } catch (primaryErr) {
      console.warn('[/api/images/generate primary model failed, falling back]', primaryErr instanceof Error ? primaryErr.message : primaryErr);
      const stdImg = await runStandardImageGen();
      res.json(stdImg);
    }
  } catch (err) {
    const raw = err instanceof Error ? err.message : String(err);
    console.error('[/api/images/generate error]', raw);
    const friendly = getFriendlyGeminiError(err);
    if (friendly.code === 'QUOTA_EXCEEDED' || friendly.code === 'AUTH_OR_KEY_ERROR' || friendly.code === 'MODEL_UNAVAILABLE') {
      res.status(friendly.status).json({
        error: `تعذر توليد الصورة: ${friendly.message} تأكد أن مفتاح Gemini API صالح ومفعّل عليه توليد الصور (Paid Tier أو حصة متاحة).`,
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

    const interaction = await getAudioAi().interactions.create({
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

// Official Google Cloud STT via Gemini (fallback to gemini-2.5-flash on Vercel)
app.post('/api/stt', aiRateLimiter, async (req, res) => {
  try {
    if (!getServerApiKey()) {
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

    const runStdStt = async () => {
      const response = await getStandardAi().models.generateContent({
        model: TEXT_CHAT_MODEL,
        contents: [
          {
            role: 'user',
            parts: [
              { inlineData: { data: audio.data, mimeType: audio.mimeType } },
              { text: 'فرّغ الكلام العربي بدقة كنص فقط دون أي إضافات أو تعليقات.' },
            ],
          },
        ] as never,
      });
      return { transcript: response.text?.trim() || '', model: TEXT_CHAT_MODEL };
    };

    if (IS_VERCEL) {
      res.json(await runStdStt());
      return;
    }

    try {
      const interaction = await getAudioAi().interactions.create({
        model: STT_MODEL,
        input: [
          { type: 'audio', mime_type: audio.mimeType, data: audio.data },
          { type: 'text', text: 'فرّغ الكلام العربي بدقة كنص فقط دون أي إضافات أو تعليقات.' },
        ] as never,
        store: false,
      });

      const transcript = interaction.output_text?.trim() || '';
      res.json({ transcript, model: STT_MODEL });
    } catch {
      res.json(await runStdStt());
    }
  } catch (err) {
    console.error('[/api/stt error]', err instanceof Error ? err.message : 'unknown');
    const friendly = getFriendlyGeminiError(err);
    res.status(friendly.status).json({ error: friendly.message, code: friendly.code });
  }
});

// On-demand single-frame Google Vision analysis (explicit consent required, zero storage)
app.post('/api/vision/guard', aiRateLimiter, async (req, res) => {
  try {
    if (!getServerApiKey()) {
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

    let rawJson = '{}';
    let usedModel = CHAT_MODEL;
    if (IS_VERCEL) {
      usedModel = TEXT_CHAT_MODEL;
      const parts: Array<Record<string, unknown>> = [];
      if (refImg) parts.push({ inlineData: { data: refImg.data, mimeType: refImg.mimeType } });
      parts.push({ inlineData: { data: liveImg.data, mimeType: liveImg.mimeType } });
      parts.push({ text: promptText });
      const response = await getStandardAi().models.generateContent({
        model: TEXT_CHAT_MODEL,
        contents: [{ role: 'user', parts }] as never,
        config: {
          systemInstruction: `أنت نظام وصف المشهد المرئي الاختياري للمساعد الذكي (${guardActive ? 'وضع الانتباه' : 'تحليل عند الطلب'}). لا تحفظ أي صور. أعد النتيجة بتنسيق JSON دقيق فقط بالحقول personDetected, recognized, isDeveloper, alertLevel, greeting, description.`,
          responseMimeType: 'application/json',
        } as never,
      });
      rawJson = response.text?.trim() || '{}';
    } else {
      const interaction = await getAi().interactions.create({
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
      rawJson = interaction.output_text?.trim() || '{}';
    }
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
      model: usedModel,
    });
  } catch (err) {
    console.error('[/api/vision/guard error]', err instanceof Error ? err.message : 'unknown');
    const friendly = getFriendlyGeminiError(err);
    res.status(friendly.status).json({ error: friendly.message, code: friendly.code });
  }
});

// Live continuous vision: multi-face recognition + room/object description (zero storage on server)
app.post('/api/vision/describe', aiRateLimiter, async (req, res) => {
  try {
    if (!getServerApiKey()) {
      res.status(503).json({ error: 'مفتاح GEMINI_API_KEY غير متوفر حالياً في بيئة الخادم.' });
      return;
    }
    const { liveFrame, knownFaces, question } = req.body ?? {};
    const liveImg = parseDataUrlImage(liveFrame);
    if (!liveImg) {
      res.status(400).json({ error: 'صورة الكاميرا غير صالحة أو حجمها كبير جداً.' });
      return;
    }

    const safeKnown: Array<{ id: string; name: string; relation?: string; photoDataUrl: string; createdAt: number; parsed: { data: string; mimeType: string } }> = [];
    if (Array.isArray(knownFaces)) {
      for (const item of knownFaces.slice(0, 6)) {
        if (!item || typeof item !== 'object') continue;
        const name = String((item as Record<string, unknown>).name || '').trim().slice(0, 60);
        const relationRaw = (item as Record<string, unknown>).relation;
        const relation = typeof relationRaw === 'string' ? relationRaw.trim().slice(0, 60) : undefined;
        const parsed = parseDataUrlImage((item as Record<string, unknown>).photoDataUrl);
        if (!name || !parsed) continue;
        safeKnown.push({
          id: String((item as Record<string, unknown>).id || `kf_${safeKnown.length}`),
          name,
          relation,
          photoDataUrl: String((item as Record<string, unknown>).photoDataUrl),
          createdAt: Date.now(),
          parsed,
        });
      }
    }

    const cleanQuestion =
      typeof question === 'string' && question.trim()
        ? question.trim().slice(0, 400)
        : 'تعرّف على أي شخص ظاهر أمام الكاميرا مقارنة بالصور المرجعية إن وجدت، وعدّد أهم الأشياء التي تراها في المكان، وأجب بإيجاز باللهجة المصرية.';

    const systemInstruction = buildVisionSystemPrompt(safeKnown);

    const interactionInput: Array<Record<string, unknown>> = [];
    const stdParts: Array<Record<string, unknown>> = [];

    for (let i = 0; i < safeKnown.length; i += 1) {
      const f = safeKnown[i];
      const label = `الصورة المرجعية رقم ${i + 1}: ${f.name}${f.relation ? ` (${f.relation})` : ''}`;
      interactionInput.push({ type: 'text', text: label });
      interactionInput.push({ type: 'image', mime_type: f.parsed.mimeType, data: f.parsed.data });
      stdParts.push({ text: label });
      stdParts.push({ inlineData: { data: f.parsed.data, mimeType: f.parsed.mimeType } });
    }

    const liveLabel = `اللقطة الحالية المباشرة من الكاميرا — سؤال المستخدم: ${cleanQuestion}`;
    interactionInput.push({ type: 'text', text: liveLabel });
    interactionInput.push({ type: 'image', mime_type: liveImg.mimeType, data: liveImg.data });
    stdParts.push({ text: liveLabel });
    stdParts.push({ inlineData: { data: liveImg.data, mimeType: liveImg.mimeType } });

    const visionSchema = {
      type: 'object',
      properties: {
        people: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              name: { type: 'string' },
              matched: { type: 'boolean' },
              confidence: { type: 'string', enum: ['high', 'medium', 'low'] },
              position: { type: 'string' },
            },
            required: ['name', 'matched', 'confidence'],
          },
        },
        objects: { type: 'array', items: { type: 'string' } },
        sceneDescription: { type: 'string' },
        answer: { type: 'string' },
        greeting: { type: 'string' },
        alertLevel: { type: 'string', enum: ['safe', 'welcome', 'warning', 'alert'] },
      },
      required: ['people', 'objects', 'sceneDescription', 'answer', 'greeting', 'alertLevel'],
    };

    const runStandardVision = async () => {
      const response = await getStandardAi().models.generateContent({
        model: TEXT_CHAT_MODEL,
        contents: [{ role: 'user', parts: stdParts }] as never,
        config: {
          systemInstruction,
          responseMimeType: 'application/json',
        } as never,
      });
      return { raw: response.text?.trim() || '{}', model: TEXT_CHAT_MODEL };
    };

    let rawJson = '{}';
    let usedModel = CHAT_MODEL;

    if (IS_VERCEL) {
      const std = await runStandardVision();
      rawJson = std.raw;
      usedModel = std.model;
    } else {
      try {
        const interaction = await getAi().interactions.create({
          model: CHAT_MODEL,
          input: interactionInput as never,
          system_instruction: systemInstruction,
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: visionSchema as never,
          },
          store: false,
        });
        rawJson = interaction.output_text?.trim() || '{}';
      } catch (primaryErr) {
        console.warn('[/api/vision/describe primary fallback]', primaryErr instanceof Error ? primaryErr.message : primaryErr);
        const std = await runStandardVision();
        rawJson = std.raw;
        usedModel = std.model;
      }
    }

    let parsedObj: Record<string, unknown> = {};
    try {
      parsedObj = JSON.parse(rawJson.replace(/^```json\s*/i, '').replace(/```\s*$/, '').trim()) as Record<string, unknown>;
    } catch {
      parsedObj = { sceneDescription: rawJson.slice(0, 400), answer: rawJson.slice(0, 500) };
    }
    const normalized = normalizeLiveVisionPayload({ ...parsedObj, model: usedModel });
    res.json({ ...normalized, updatedAt: Date.now() });
  } catch (err) {
    console.error('[/api/vision/describe error]', err instanceof Error ? err.message : 'unknown');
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
      const interaction = await getAudioAi().interactions.create({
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

    if (IS_VERCEL) {
      const response = await getStandardAi().models.generateContent({
        model: TEXT_CHAT_MODEL,
        contents: 'أجب بكلمة واحدة فقط: جاهز',
      });
      const ok = Boolean(response.text && response.text.trim().length > 0);
      res.json({
        ok,
        target: 'chat',
        model: TEXT_CHAT_MODEL,
        status: ok ? 200 : 502,
        latencyMs: Date.now() - started,
        timestamp,
        summary: ok ? 'تم الاتصال بنموذج Google Gemini النصي بنجاح.' : 'تم الرد بدون نص واضح.',
        suggestion: ok ? 'الخدمة جاهزة للاستخدام.' : 'راجع صلاحيات المفتاح أو الحصة المتاحة.',
      });
      return;
    }

    const interaction = await getAi().interactions.create({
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

// Always return JSON for unknown /api/* routes and Express errors (body-parser 413/400 etc.)
app.all('/api/*', (_req, res) => {
  res.status(404).json({ error: 'مسار الخدمة المطلوب غير موجود.' });
});

app.use((err: unknown, req: express.Request, res: express.Response, next: express.NextFunction) => {
  if (!req.path.startsWith('/api')) {
    next(err);
    return;
  }
  const e = err as { status?: number; statusCode?: number; type?: string; message?: string };
  const status = e?.status || e?.statusCode || 500;
  if (e?.type === 'entity.too.large' || status === 413) {
    res.status(413).json({
      error: 'حجم الصورة أو الملف كبير جداً على الخادم. جرّب صورة أصغر أو فعّل VITE_GEMINI_API_KEY على Vercel للتشغيل المباشر من المتصفح.',
    });
    return;
  }
  if (e?.type === 'entity.parse.failed') {
    res.status(400).json({ error: 'صيغة الطلب المرسلة غير صالحة.' });
    return;
  }
  console.error('[Express /api error]', e?.message || err);
  res.status(status >= 400 && status < 600 ? status : 500).json({
    error: 'حصل خطأ في الخادم أثناء معالجة الطلب. حاول مرة أخرى أو راجع إعدادات مفاتيح Gemini.',
  });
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
    let liveSession: Awaited<ReturnType<ReturnType<typeof getLiveAi>['live']['connect']>> | null = null;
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
          liveSession = await getLiveAi().live.connect({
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
  if (!IS_PROD && !IS_VERCEL) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: process.env.DISABLE_HMR === 'false' ? undefined : false,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    const staticDir = fs.existsSync(distDir) ? distDir : __dirname;
    app.use(
      express.static(staticDir, {
        setHeaders: (res, filePath) => {
          const base = path.basename(filePath);
          if (base === 'index.html' || base === 'sw.js') {
            res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
          } else if (filePath.includes(`${path.sep}assets${path.sep}`)) {
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          }
        },
      })
    );
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api/') || req.path.startsWith('/ws/')) { next(); return; }
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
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
