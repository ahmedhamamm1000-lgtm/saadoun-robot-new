import type { AIActionButton, ChatAttachment, ChatMessage, CitationSource } from '../types';
import { ALLOWED_UI_ACTIONS } from './liveConfig';
import { enrichAndDedupeSources, getHostnameFromUrl } from './webSearch';

export interface ParsedDataUrl {
  data: string;
  mimeType: string;
}

export interface GeminiPart {
  text?: string;
  inlineData?: {
    data: string;
    mimeType: string;
  };
}

export interface GeminiContentItem {
  role: 'user' | 'model';
  parts: GeminiPart[];
}

export interface ImageGenerationIntent {
  isImageRequest: boolean;
  prompt: string;
}

export const TEXT_CHAT_MODEL = 'gemini-3.5-flash-lite';
export const IMAGEN_MODEL = 'imagen-3.0-generate-002';
export const GEMINI_IMAGE_FALLBACK_MODEL = 'gemini-3.1-flash-lite-image';

/**
 * Extracts raw Base64 data and normalized MIME type from a data URL.
 */
export function parseDataUrl(dataUrl: string | undefined | null): ParsedDataUrl | null {
  if (typeof dataUrl !== 'string' || !dataUrl.startsWith('data:')) return null;
  const match = dataUrl.match(/^data:([^;,]+)(?:;[^;,]+)*;base64,([A-Za-z0-9+/=\s]+)$/i);
  if (!match) return null;
  let mimeType = match[1].trim().toLowerCase();
  if (mimeType === 'image/jpg') mimeType = 'image/jpeg';
  else if (mimeType === 'audio/mp3') mimeType = 'audio/mpeg';
  else if (mimeType === 'audio/x-m4a') mimeType = 'audio/mp4';
  const data = match[2].replace(/\s+/g, '');
  if (!data) return null;
  return { data, mimeType };
}

/**
 * Detects whether the user prompt asks to generate/draw a new image.
 */
export function detectImageGenerationIntent(rawText: string): ImageGenerationIntent {
  const text = rawText.trim();
  if (!text) return { isImageRequest: false, prompt: '' };

  // Avoid false positives on coding/explanation questions
  if (/^(ازاي|إزاي|كيف|اشرح|شرح|ايه|إيه|ما هو|ما هي|ليه|هل)\b/i.test(text)) {
    return { isImageRequest: false, prompt: '' };
  }
  if (/\b(css|html|svg|canvas|chart|graph|diagram code|بياني)\b/i.test(text) && !/صورة/i.test(text)) {
    return { isImageRequest: false, prompt: '' };
  }

  const patterns: RegExp[] = [
    /^(?:من فضلك\s+|لو سمحت\s+|ممكن\s+)?(?:ترسم|ارسم|ارسملنا|ارسملي|رسم)\s+(?:لي\s+|لنا\s+)?(?:صورة\s+(?:لـ?\s*|عن\s*)?)?(.+)$/i,
    /^(?:من فضلك\s+|لو سمحت\s+|ممكن\s+)?(?:اصنع|اصنعلي|اصنعلنا|اعمل|اعملي|اعملنا|ولّد|ولّدلي|ولد|ولدلي|صمم|صمملي|صمملنا|أنشئ|أنشئلي|انشئ|انشئلي|كوّن|كون|توليد)\s+(?:لي\s+|لنا\s+)?صورة\s*(?:لـ?\s*|عن\s*|بـ?\s*)?(.+)$/i,
    /^(?:please\s+)?(?:draw|generate|create|make)\s+(?:me\s+)?(?:an?\s+)?(?:image|picture|photo|illustration)\s+(?:of\s+)?(.+)$/i,
    /^(?:please\s+)?draw\s+(?:me\s+)?(.+)$/i,
  ];

  for (const re of patterns) {
    const m = text.match(re);
    if (m && m[1] && m[1].trim().length >= 2) {
      return {
        isImageRequest: true,
        prompt: m[1].trim(),
      };
    }
  }

  return { isImageRequest: false, prompt: '' };
}

/**
 * Safely extracts optional [[UI_ACTIONS:[...]]] blocks from model output.
 */
export function extractSafeUiActions(rawText: string): {
  cleanText: string;
  actions: AIActionButton[];
} {
  const match = rawText.match(/\[\[UI_ACTIONS:([\s\S]*?)\]\]\s*$/);
  if (!match) return { cleanText: rawText.trim(), actions: [] };
  const cleanText = rawText.replace(/\[\[UI_ACTIONS:[\s\S]*?\]\]\s*$/, '').trim();
  const actions: AIActionButton[] = [];

  try {
    const parsed = JSON.parse(match[1]);
    if (Array.isArray(parsed)) {
      for (const item of parsed.slice(0, 6)) {
        if (!item || typeof item !== 'object') continue;
        const rec = item as Record<string, unknown>;
        const action = String(rec.action || '').trim();
        const label = String(rec.label || '').trim().slice(0, 48);
        if (!ALLOWED_UI_ACTIONS.has(action) || !label) continue;
        const target = typeof rec.target === 'string' ? rec.target.slice(0, 300) : undefined;
        if (action === 'open_url') {
          if (!target || !/^https?:\/\//i.test(target)) continue;
          actions.push({ label, action: 'open_url', target, autoRun: false });
          continue;
        }
        const value =
          typeof rec.value === 'string'
            ? rec.value.slice(0, 800)
            : typeof rec.value === 'number' || typeof rec.value === 'boolean'
              ? rec.value
              : undefined;
        actions.push({
          label,
          action: action as AIActionButton['action'],
          target,
          value,
          autoRun: Boolean(rec.autoRun),
        });
      }
    }
  } catch {
    // Ignore malformed UI action JSON safely
  }

  return {
    cleanText: cleanText || 'تم تنفيذ طلبك يا هندسة!',
    actions,
  };
}

/**
 * Builds valid multi-turn @google/genai `contents` array including inlineData attachments.
 */
export function buildGeminiContents(params: {
  message: string;
  history: Array<{ role: 'user' | 'assistant'; text: string }>;
  attachments?: ChatAttachment[];
}): GeminiContentItem[] {
  const contents: GeminiContentItem[] = [];

  for (const h of params.history.slice(-14)) {
    const txt = (h.text || '').trim();
    if (!txt) continue;
    contents.push({
      role: h.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: txt.slice(0, 4000) }],
    });
  }

  const currentParts: GeminiPart[] = [];
  const textFileBlocks: string[] = [];

  for (const att of (params.attachments || []).slice(0, 5)) {
    if (!att) continue;
    const safeName = (att.name || 'مرفق').slice(0, 100);
    if (att.dataUrl && (att.kind === 'image' || att.kind === 'audio' || att.kind === 'video' || att.mimeType === 'application/pdf' || att.dataUrl.startsWith('data:application/pdf'))) {
      const parsed = parseDataUrl(att.dataUrl);
      if (parsed) {
        currentParts.push({
          inlineData: {
            data: parsed.data,
            mimeType: att.mimeType && att.mimeType !== 'application/octet-stream' ? att.mimeType : parsed.mimeType,
          },
        });
        continue;
      }
    }
    if (typeof att.textContent === 'string' && att.textContent.trim().length > 0) {
      textFileBlocks.push(
        `\n--- محتوى الملف: ${safeName} (${att.mimeType || 'text/plain'}) ---\n${att.textContent.slice(0, 28000)}\n--- نهاية الملف ---`
      );
    }
  }

  const trimmed = (params.message || '').trim();
  const promptText = [
    trimmed || 'اقرأ وحلل المرفقات دي بدقة واشرحلي محتواها بالكامل بوضوح باللهجة المصرية.',
    ...textFileBlocks,
  ].join('\n');

  currentParts.push({ text: promptText });
  contents.push({ role: 'user', parts: currentParts });
  return contents;
}

/**
 * Merges Firestore messages with IndexedDB messages so lossless images/attachments
 * never disappear on page reload.
 */
export function mergeConversationMessages(
  remoteRows: ChatMessage[],
  localRows: ChatMessage[]
): ChatMessage[] {
  const map = new Map<string, ChatMessage>();

  for (const r of remoteRows) {
    map.set(r.id, { ...r });
  }

  for (const l of localRows) {
    const existing = map.get(l.id);
    if (!existing) {
      map.set(l.id, { ...l });
      continue;
    }
    map.set(l.id, {
      ...existing,
      // Prefer full lossless local binary/base64 media & structured metadata when available
      attachments:
        l.attachments && l.attachments.length > 0
          ? l.attachments
          : existing.attachments,
      generatedImageUrl: l.generatedImageUrl || existing.generatedImageUrl || null,
      imagePrompt: l.imagePrompt || existing.imagePrompt,
      imageSourceUrl: l.imageSourceUrl || existing.imageSourceUrl || null,
      imageAspectRatio: l.imageAspectRatio || existing.imageAspectRatio,
      sources:
        l.sources && l.sources.length > 0
          ? l.sources
          : existing.sources,
      actions:
        l.actions && l.actions.length > 0
          ? l.actions
          : existing.actions,
      codeSnippet: l.codeSnippet || existing.codeSnippet || null,
    });
  }

  return Array.from(map.values()).sort((a, b) => a.createdAt - b.createdAt);
}

/**
 * Strips heavy Base64 blobs before caching in localStorage (IndexedDB keeps full data).
 */
export function stripHeavyMediaForLocalStorage(messages: ChatMessage[]): ChatMessage[] {
  return messages.slice(-60).map((m) => ({
    ...m,
    generatedImageUrl:
      m.generatedImageUrl && m.generatedImageUrl.length < 40_000 ? m.generatedImageUrl : null,
    imageSourceUrl:
      m.imageSourceUrl && m.imageSourceUrl.length < 40_000 ? m.imageSourceUrl : null,
    attachments: m.attachments?.map((att) => ({
      ...att,
      dataUrl: att.dataUrl && att.dataUrl.length < 30_000 ? att.dataUrl : undefined,
      textContent: att.textContent ? att.textContent.slice(0, 4000) : undefined,
    })),
  }));
}

/**
 * Safe JSON parser for Firestore serialized optional arrays (sources/actions/attachments meta).
 */
export function safeParseJsonArray<T>(raw: unknown): T[] {
  if (typeof raw !== 'string' || !raw.trim()) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch {
    return [];
  }
}

export function extractGroundingSources(response: unknown): CitationSource[] {
  const rawSources: Array<Partial<CitationSource>> = [];
  const candidates = (
    response as {
      candidates?: Array<{
        groundingMetadata?: {
          groundingChunks?: Array<{ web?: { uri?: string; title?: string } }>;
          groundingSupports?: Array<{
            segment?: { text?: string };
            groundingChunkIndices?: number[];
          }>;
        };
      }>;
    }
  )?.candidates;

  for (const cand of candidates || []) {
    const chunks = cand.groundingMetadata?.groundingChunks || [];
    const supports = cand.groundingMetadata?.groundingSupports || [];
    const snippetByIdx = new Map<number, string>();
    for (const sup of supports) {
      const segText = sup.segment?.text?.trim();
      if (!segText) continue;
      for (const idx of sup.groundingChunkIndices || []) {
        if (!snippetByIdx.has(idx)) {
          snippetByIdx.set(idx, segText.slice(0, 240));
        }
      }
    }
    chunks.forEach((chunk, idx) => {
      const uri = chunk.web?.uri;
      if (uri && /^https?:\/\//i.test(uri)) {
        rawSources.push({
          url: uri,
          title: chunk.web?.title || getHostnameFromUrl(uri),
          snippet: snippetByIdx.get(idx),
        });
      }
    });
  }
  return enrichAndDedupeSources(rawSources, 8);
}

export function extractWebSearchQueries(response: unknown): string[] {
  const candidates = (
    response as {
      candidates?: Array<{
        groundingMetadata?: {
          webSearchQueries?: unknown[];
        };
      }>;
    }
  )?.candidates;
  const out: string[] = [];
  const seen = new Set<string>();
  for (const cand of candidates || []) {
    for (const q of cand.groundingMetadata?.webSearchQueries || []) {
      if (typeof q === 'string' && q.trim() && !seen.has(q.trim())) {
        seen.add(q.trim());
        out.push(q.trim().slice(0, 120));
      }
    }
  }
  return out.slice(0, 5);
}

export function getFriendlyClientGeminiError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err);
  if (/MISSING_VITE_KEY/i.test(raw)) {
    return 'مفتاح VITE_GEMINI_API_KEY مش مضبوط في إعدادات البيئة (Vercel Environment Variables أو .env). أضف المفتاح وأعد النشر علشان سعدون يشتغل مباشرة من المتصفح.';
  }
  if (/API_KEY_INVALID|API key not valid|403|PERMISSION_DENIED/i.test(raw)) {
    return 'مفتاح VITE_GEMINI_API_KEY غير صالح أو غير مفعّل أو مقيد بدومين مختلف. راجع إعدادات المفتاح وقيود HTTP Referrer.';
  }
  if (/RESOURCE_EXHAUSTED|429|quota/i.test(raw)) {
    return 'وصلنا للحد المؤقت لاستخدام Gemini API (Quota). استنى لحظات وجرب تاني أو راجع الفوترة.';
  }
  if (/NOT_FOUND|404/i.test(raw)) {
    return 'الموديلات النصية المطلوبة غير متاحة على مفتاحك أو في منطقتك حالياً. افتح «فحص وإصلاح تلقائي» داخل لوحة الإدارة لمعرفة النماذج المفعّلة فعلياً على مفتاحك.';
  }
  if (/Failed to fetch|NetworkError|network/i.test(raw)) {
    return 'تعذر الاتصال بخدمة Google Gemini حالياً. تأكد من اتصالك بالإنترنت وجرب تاني.';
  }
  return `حصل خطأ أثناء الاتصال بـ Gemini API: ${raw.slice(0, 180)}`;
}

/**
 * Pure parser for API responses that gracefully handles plain-text/HTML server errors
 * (e.g. Vercel's "A server error has occurred", 413 payload limits, 504 timeouts)
 * instead of throwing SyntaxError: Unexpected token 'A' is not valid JSON.
 */
export function parseApiResponseText<T = Record<string, unknown>>(
  rawText: string,
  status: number,
  ok: boolean,
  fallbackError = 'تعذر إتمام الطلب حالياً.'
): { ok: boolean; data: T | null; error: string | null } {
  const trimmed = (rawText || '').trim();
  if (trimmed) {
    try {
      const parsed = JSON.parse(trimmed) as T & { error?: unknown };
      if (!ok) {
        const msg =
          parsed && typeof parsed === 'object' && typeof parsed.error === 'string' && parsed.error.trim()
            ? parsed.error.trim()
            : fallbackError;
        return { ok: false, data: parsed, error: msg };
      }
      return { ok: true, data: parsed, error: null };
    } catch {
      // Non-JSON body (plain text / HTML error page from Vercel or proxy)
    }
  }

  if (status === 413 || /payload too large|request entity too large|body exceeded/i.test(trimmed)) {
    return {
      ok: false,
      data: null,
      error:
        'حجم الصورة أو الملف كبير جداً على الخادم. جرّب صورة أصغر أو أضف مفتاح VITE_GEMINI_API_KEY في إعدادات Vercel وأعد النشر ليتم الإرسال مباشرة من المتصفح.',
    };
  }
  if (status === 404) {
    return {
      ok: false,
      data: null,
      error:
        'مسار الخدمة (/api) غير متاح على الخادم حالياً. أضف مفتاح VITE_GEMINI_API_KEY في Vercel Environment Variables ثم اضغط Redeploy.',
    };
  }
  if (status === 504 || /timeout|timed out|FUNCTION_INVOCATION_TIMEOUT/i.test(trimmed)) {
    return {
      ok: false,
      data: null,
      error: 'انتهى وقت انتظار الخادم (Timeout). أعد المحاولة أو فعّل VITE_GEMINI_API_KEY على Vercel للتشغيل المباشر من المتصفح.',
    };
  }
  if (/A server error has occurred|FUNCTION_INVOCATION_FAILED|INTERNAL_SERVER_ERROR/i.test(trimmed) || status >= 500) {
    return {
      ok: false,
      data: null,
      error:
        'حصل خطأ داخلي في خادم Vercel عند معالجة الطلب. تأكد من إضافة VITE_GEMINI_API_KEY و/أو GEMINI_API_KEY في Vercel Environment Variables ثم اعمل Redeploy.',
    };
  }
  if (!ok) {
    return {
      ok: false,
      data: null,
      error: fallbackError,
    };
  }
  return {
    ok: false,
    data: null,
    error: 'وصل رد غير مفهوم من الخادم بدلاً من بيانات JSON. تأكد من إعدادات النشر ومفاتيح Gemini API ثم أعد المحاولة.',
  };
}

/**
 * Safely fetches and reads a JSON API response without throwing cryptic JSON SyntaxErrors.
 */
export async function safeReadApiJson<T = Record<string, unknown>>(
  res: Response,
  fallbackError = 'تعذر إتمام الطلب حالياً.'
): Promise<T> {
  const rawText = await res.text();
  const parsed = parseApiResponseText<T>(rawText, res.status, res.ok, fallbackError);
  if (!parsed.ok || parsed.data === null) {
    throw new Error(parsed.error || fallbackError);
  }
  return parsed.data;
}
