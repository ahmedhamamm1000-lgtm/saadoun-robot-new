import { GoogleGenAI, Modality } from '@google/genai';
import type { AIActionButton, ChatAttachment, CitationSource, VoiceOption } from '../types';
import { buildSaadounSystemPrompt } from './persona';
import {
  buildGeminiContents,
  extractGroundingSources,
  extractSafeUiActions,
  extractWebSearchQueries,
  getFriendlyClientGeminiError,
  parseDataUrl,
} from './geminiHelpers';
import { detectWebSearchIntent, enrichAndDedupeSources } from './webSearch';
import {
  buildOrderedModelList,
  DEFAULT_IMAGE_MODEL_CANDIDATES,
  DEFAULT_TEXT_MODEL_CANDIDATES,
  extractJsonObjectFromText,
  pickHighestPriorityError,
  rankDiscoveredImageModels,
  rankDiscoveredTextModels,
  tryParseDirectAdminCommand,
  type ListedModelInfo,
  type ModelAttemptError,
} from './modelDiscovery';
import { buildSiteFileMapPromptText } from './siteCodeStudio';
import { buildVisionSystemPrompt, normalizeLiveVisionPayload } from './faceVision';
import type { KnownFace, LiveVisionResult } from '../types';

export function getClientGeminiApiKey(): string {
  const raw = import.meta.env?.VITE_GEMINI_API_KEY;
  return typeof raw === 'string' ? raw.trim() : '';
}

export function isClientGeminiConfigured(): boolean {
  return getClientGeminiApiKey().length > 0;
}

function createClientAi(): GoogleGenAI {
  const apiKey = getClientGeminiApiKey();
  if (!apiKey) {
    throw new Error('MISSING_VITE_KEY');
  }
  // Match the working Live Voice apiVersion so v1beta models resolve consistently
  return new GoogleGenAI({ apiKey, apiVersion: 'v1beta' });
}

interface DiscoveredModelsCache {
  apiKey: string;
  at: number;
  textModels: string[];
  imageModels: string[];
  discoveredCount: number;
  error?: string;
}

const MODEL_CACHE_TTL_MS = 10 * 60 * 1000;
let discoveredModelsCache: DiscoveredModelsCache | null = null;
const deadModelsCache = new Set<string>();

function isModelUnavailableError(err: unknown): boolean {
  const raw = err instanceof Error ? err.message : String(err);
  return /NOT_FOUND|404|no longer available/i.test(raw);
}

function markModelDead(modelId: string, err: unknown): void {
  if (isModelUnavailableError(err)) {
    deadModelsCache.add(modelId.trim().replace(/^models\//i, '').toLowerCase());
  }
}

function filterLiveModels(models: string[]): string[] {
  const alive = models.filter((m) => !deadModelsCache.has(m.trim().replace(/^models\//i, '').toLowerCase()));
  return alive.length > 0 ? alive : models;
}

async function discoverClientModels(ai: GoogleGenAI, forceRefresh = false): Promise<{
  textModels: string[];
  imageModels: string[];
  discoveredCount: number;
  error?: string;
}> {
  const currentKey = getClientGeminiApiKey();
  if (forceRefresh) {
    deadModelsCache.clear();
  }
  if (
    !forceRefresh &&
    discoveredModelsCache &&
    discoveredModelsCache.apiKey === currentKey &&
    Date.now() - discoveredModelsCache.at < MODEL_CACHE_TTL_MS
  ) {
    return {
      ...discoveredModelsCache,
      textModels: filterLiveModels(discoveredModelsCache.textModels),
      imageModels: filterLiveModels(discoveredModelsCache.imageModels),
    };
  }

  try {
    const pager = await withTimeout(
      ai.models.list({ config: { pageSize: 100 } }),
      6000,
      'MODELS_LIST'
    );
    const listed: ListedModelInfo[] = [];
    for await (const m of pager) {
      listed.push({
        name: m.name,
        displayName: m.displayName,
        supportedActions: m.supportedActions,
      });
      if (listed.length >= 160) break;
    }

    const textRanked = rankDiscoveredTextModels(listed);
    const imageRanked = rankDiscoveredImageModels(listed);
    const textModels = buildOrderedModelList(textRanked, DEFAULT_TEXT_MODEL_CANDIDATES, 8);
    const imageModels = buildOrderedModelList(imageRanked, DEFAULT_IMAGE_MODEL_CANDIDATES, 6);

    discoveredModelsCache = {
      apiKey: currentKey,
      at: Date.now(),
      textModels,
      imageModels,
      discoveredCount: listed.length,
    };
    return {
      ...discoveredModelsCache,
      textModels: filterLiveModels(textModels),
      imageModels: filterLiveModels(imageModels),
    };
  } catch (err) {
    const fallback: DiscoveredModelsCache = {
      apiKey: currentKey,
      at: Date.now() - (MODEL_CACHE_TTL_MS - 60_000), // retry again in 1 min
      textModels: [...DEFAULT_TEXT_MODEL_CANDIDATES],
      imageModels: [...DEFAULT_IMAGE_MODEL_CANDIDATES],
      discoveredCount: 0,
      error: err instanceof Error ? err.message : String(err),
    };
    discoveredModelsCache = fallback;
    return {
      ...fallback,
      textModels: filterLiveModels(fallback.textModels),
      imageModels: filterLiveModels(fallback.imageModels),
    };
  }
}

export async function getClientDiscoveredModelsSummary(forceRefresh = true): Promise<{
  textModels: string[];
  imageModels: string[];
  discoveredCount: number;
  error?: string;
}> {
  const ai = createClientAi();
  return discoverClientModels(ai, forceRefresh);
}

function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`TIMEOUT_${label}`));
    }, ms);
    promise.then(
      (val) => {
        clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

function isQuotaError(err: unknown): boolean {
  const raw = err instanceof Error ? err.message : String(err);
  return /RESOURCE_EXHAUSTED|429|quota|billing|limit:\s*0/i.test(raw);
}

function isAuthError(err: unknown): boolean {
  const raw = err instanceof Error ? err.message : String(err);
  return /API_KEY_INVALID|API key not valid|403|PERMISSION_DENIED/i.test(raw);
}

export interface ClientChatParams {
  robotName?: string;
  message: string;
  history: Array<{ role: 'user' | 'assistant'; text: string }>;
  enableSearch?: boolean;
  userName?: string;
  memorySummary?: string;
  deviceContext?: string;
  globalSystemPrompt?: string;
  userSystemPrompt?: string;
  attachments?: ChatAttachment[];
  onTextChunk?: (partialCleanText: string) => void;
}

export interface ClientChatResult {
  text: string;
  sources: CitationSource[];
  searchQueries?: string[];
  actions: AIActionButton[];
}

export async function sendGeminiChatClient(params: ClientChatParams): Promise<ClientChatResult> {
  const ai = createClientAi();
  const searchIntent = detectWebSearchIntent(params.message);
  const shouldSearch = Boolean(params.enableSearch) || searchIntent.shouldSearch;

  const systemInstruction = buildSaadounSystemPrompt({
    robotName: params.robotName?.slice(0, 40),
    userName: params.userName?.slice(0, 80),
    memorySummary: params.memorySummary?.slice(0, 2000),
    globalSystemPrompt: params.globalSystemPrompt?.slice(0, 4000),
    userSystemPrompt: params.userSystemPrompt?.slice(0, 2000),
    deviceContext: params.deviceContext?.slice(0, 2000),
    voiceMode: false,
    searchMode: shouldSearch,
  });

  const contents = buildGeminiContents({
    message: params.message,
    history: params.history,
    attachments: params.attachments,
  });

  const mergeWithVisitedUrls = (found: CitationSource[]): CitationSource[] =>
    enrichAndDedupeSources(
      [
        ...searchIntent.urls.map((u) => ({ url: u, visited: true })),
        ...found,
      ],
      8
    );

  const runStreamOrGenerate = async (
    model: string,
    mode: 'search_and_url' | 'search_only' | 'plain'
  ): Promise<ClientChatResult> => {
    const tools =
      mode === 'search_and_url'
        ? [{ googleSearch: {} }, { urlContext: {} }]
        : mode === 'search_only'
          ? [{ googleSearch: {} }]
          : undefined;
    const config: Record<string, unknown> = {
      systemInstruction,
      ...(tools ? { tools } : {}),
    };

    try {
      const stream = await withTimeout(
        ai.models.generateContentStream({
          model,
          contents: contents as never,
          config: config as never,
        }),
        14000,
        'CHAT_STREAM_START'
      );

      let fullText = '';
      let lastChunk: unknown = null;
      const collectedSources: CitationSource[] = [];
      const collectedQueries: string[] = [];

      const consumeStream = async () => {
        for await (const chunk of stream) {
          lastChunk = chunk;
          const delta = chunk.text || '';
          if (delta) {
            fullText += delta;
            if (params.onTextChunk) {
              const preview = fullText.replace(/\[\[UI_ACTIONS:[\s\S]*$/, '').trim();
              params.onTextChunk(preview);
            }
          }
          const chunkSources = extractGroundingSources(chunk);
          if (chunkSources.length > 0) collectedSources.push(...chunkSources);
          const chunkQueries = extractWebSearchQueries(chunk);
          for (const q of chunkQueries) {
            if (!collectedQueries.includes(q)) collectedQueries.push(q);
          }
        }
      };

      await withTimeout(consumeStream(), 20000, 'CHAT_STREAM_BODY');

      if (!fullText.trim()) {
        throw new Error('EMPTY_STREAM_RESPONSE');
      }
      const { cleanText, actions } = extractSafeUiActions(fullText);
      const sources = mergeWithVisitedUrls(
        collectedSources.length > 0 ? collectedSources : extractGroundingSources(lastChunk)
      );
      return { text: cleanText, sources, searchQueries: collectedQueries.slice(0, 5), actions };
    } catch (streamErr) {
      if (isAuthError(streamErr)) {
        throw streamErr;
      }
      const response = await withTimeout(
        ai.models.generateContent({
          model,
          contents: contents as never,
          config: config as never,
        }),
        18000,
        'CHAT_GENERATE'
      );
      const rawText = response.text?.trim() || '';
      if (!rawText) {
        throw new Error('EMPTY_GENERATE_RESPONSE');
      }
      const { cleanText, actions } = extractSafeUiActions(rawText);
      const sources = mergeWithVisitedUrls(extractGroundingSources(response));
      const searchQueries = extractWebSearchQueries(response);
      return { text: cleanText, sources, searchQueries, actions };
    }
  };

  const runInteractionFallback = async (model: string): Promise<ClientChatResult> => {
    const hasMedia = Boolean(params.attachments && params.attachments.some((a) => Boolean(a.dataUrl)));
    if (hasMedia) {
      throw new Error('INTERACTION_FALLBACK_SKIP_MEDIA');
    }
    const inputSteps = [
      ...params.history.slice(-10).map((h) => ({
        type: h.role === 'user' ? 'user_input' : 'model_output',
        content: [{ type: 'text', text: h.text.slice(0, 3500) }],
      })),
      {
        type: 'user_input',
        content: [{ type: 'text', text: params.message.trim() }],
      },
    ];
    const interaction = await withTimeout(
      ai.interactions.create({
        model,
        input: inputSteps.length === 1 ? params.message.trim() : (inputSteps as never),
        system_instruction: systemInstruction,
        store: false,
      }),
      18000,
      'CHAT_INTERACTION'
    );
    const rawText = interaction.output_text?.trim() || '';
    if (!rawText) throw new Error('EMPTY_INTERACTION_RESPONSE');
    const { cleanText, actions } = extractSafeUiActions(rawText);
    return { text: cleanText, sources: mergeWithVisitedUrls([]), searchQueries: [], actions };
  };

  const { textModels } = await discoverClientModels(ai);
  const attempts: ModelAttemptError[] = [];

  for (const model of textModels) {
    const modes: Array<'search_and_url' | 'search_only' | 'plain'> = shouldSearch
      ? searchIntent.hasUrl
        ? ['search_and_url', 'search_only', 'plain']
        : ['search_only', 'plain']
      : ['plain'];

    for (const mode of modes) {
      try {
        return await runStreamOrGenerate(model, mode);
      } catch (err) {
        if (mode === 'plain') {
          try {
            return await runInteractionFallback(model);
          } catch {
            // keep original error below
          }
        }
        attempts.push({ model, error: err });
        if (isAuthError(err)) {
          throw new Error(getFriendlyClientGeminiError(err));
        }
        // Mark retired/404 model dead immediately for this session and move on
        if (isModelUnavailableError(err)) {
          markModelDead(model, err);
          break;
        }
        // If quota exhausted in plain mode, move to next model; if in search mode, gracefully fall back to plain
        if (isQuotaError(err) && mode === 'plain') {
          break;
        }
      }
    }
  }

  const best = pickHighestPriorityError(attempts);
  const rawLast = best?.error instanceof Error ? best.error.message : String(best?.error || '');
  if (/TIMEOUT_/i.test(rawLast)) {
    throw new Error('انتهى وقت انتظار رد الدردشة من Gemini. جرّب رسالة أقصر أو تأكد من استقرار الإنترنت.');
  }
  throw new Error(getFriendlyClientGeminiError(best?.error || new Error('تعذر الحصول على رد من الدردشة.')));
}

export interface ClientImageResult {
  imageUrl: string;
  mimeType: string;
  text: string;
  model: string;
}

export async function generateGeminiImageClient(params: {
  prompt: string;
  sourceImageDataUrl?: string;
  aspectRatio?: string;
}): Promise<ClientImageResult> {
  const ai = createClientAi();
  const cleanPrompt = params.prompt.trim().slice(0, 2000);
  if (!cleanPrompt) {
    throw new Error('اكتب وصف الصورة المطلوب رسمها أو تعديلها الأول.');
  }

  const allowedRatios = new Set(['1:1', '3:4', '4:3', '9:16', '16:9']);
  const safeRatio = params.aspectRatio && allowedRatios.has(params.aspectRatio) ? params.aspectRatio : '1:1';
  const sourceParsed = parseDataUrl(params.sourceImageDataUrl);

  const tryGenerateContentImage = async (modelName: string): Promise<ClientImageResult> => {
    const parts: Array<Record<string, unknown>> = [];
    if (sourceParsed) {
      parts.push({
        inlineData: {
          data: sourceParsed.data,
          mimeType: sourceParsed.mimeType,
        },
      });
    }
    parts.push({ text: cleanPrompt });

    const response = await withTimeout(
      ai.models.generateContent({
        model: modelName,
        contents: [{ role: 'user', parts }] as never,
        config: {
          responseModalities: [Modality.IMAGE, Modality.TEXT],
        } as never,
      }),
      35000,
      'IMAGE_GEN'
    );

    const respParts = response.candidates?.[0]?.content?.parts || [];
    let imageUrl = '';
    let mimeType = 'image/png';
    const textChunks: string[] = [];

    for (const part of respParts) {
      if (part.inlineData?.data && !imageUrl) {
        mimeType = part.inlineData.mimeType || 'image/png';
        imageUrl = `data:${mimeType};base64,${part.inlineData.data}`;
      } else if (typeof part.text === 'string' && part.text.trim()) {
        textChunks.push(part.text.trim());
      }
    }

    if (!imageUrl) {
      throw new Error(textChunks.join(' ') || `موديل ${modelName} لم يرجع صورة.`);
    }

    return {
      imageUrl,
      mimeType,
      text:
        textChunks.join(' ') ||
        (sourceParsed ? 'تم تعديل الصورة بنجاح يا هندسة!' : 'تم تصميم الصورة بنجاح يا هندسة!'),
      model: modelName,
    };
  };

  const { imageModels } = await discoverClientModels(ai);
  let quotaHits = 0;
  let totalAttempts = 0;
  const attempts: ModelAttemptError[] = [];

  for (const modelName of imageModels) {
    const isImagen = /^imagen-/i.test(modelName);
    if (isImagen && sourceParsed) continue; // Imagen endpoint is text-to-image only

    try {
      totalAttempts++;
      if (isImagen) {
        const imgRes = await withTimeout(
          ai.models.generateImages({
            model: modelName,
            prompt: cleanPrompt,
            config: {
              numberOfImages: 1,
              aspectRatio: safeRatio,
              outputMimeType: 'image/png',
            },
          }),
          35000,
          'IMAGEN'
        );
        const generated = imgRes.generatedImages?.[0]?.image;
        const bytes = generated?.imageBytes;
        if (bytes) {
          const mimeType = generated?.mimeType || 'image/png';
          return {
            imageUrl: `data:${mimeType};base64,${bytes}`,
            mimeType,
            text: 'تم رسم وتصميم الصورة بنجاح يا هندسة!',
            model: modelName,
          };
        }
        throw new Error(`موديل ${modelName} لم يرجع صورة.`);
      }

      return await tryGenerateContentImage(modelName);
    } catch (err) {
      attempts.push({ model: modelName, error: err });
      if (isModelUnavailableError(err)) markModelDead(modelName, err);
      if (isQuotaError(err)) quotaHits++;
      if (isAuthError(err)) throw new Error(getFriendlyClientGeminiError(err));
    }
  }

  if (quotaHits > 0 && quotaHits === totalAttempts) {
    throw new Error(
      'حصة توليد الصور على مفتاح Gemini الحالي (Quota) غير متاحة أو مخلصة — ملاحظة مهمة: الخطة المجانية بتشغل الصوت والنص لكن Google بتطلب تفعيل الفوترة (Billing) في Google AI Studio علشان تفتح موديلات توليد وتعديل الصور (Imagen / Gemini Image).'
    );
  }
  if (quotaHits > 0) {
    throw new Error(
      'وصلنا لحد الاستخدام (Quota) لموديلات الصور على هذا المفتاح. الصوت والنص شغالين لكن توليد الصور محتاج تفعيل الفوترة أو الانتظار قليلاً في Google AI Studio.'
    );
  }
  const best = pickHighestPriorityError(attempts);
  throw new Error(getFriendlyClientGeminiError(best?.error || new Error('تعذر توليد الصورة.')));
}

export interface ClientCameraAnalysisResult {
  recognized: boolean;
  isDeveloper: boolean;
  alertLevel: 'safe' | 'welcome' | 'warning' | 'alert';
  greeting: string;
  description: string;
  model: string;
}

/**
 * Direct client-side single-frame camera scene analysis via VITE_GEMINI_API_KEY
 * with timeout and multi-model fallback (prevents Vercel /api non-JSON failures).
 */
export async function analyzeCameraFrameClient(params: {
  liveFrame: string;
  referenceFrame?: string | null;
  guardActive?: boolean;
}): Promise<ClientCameraAnalysisResult> {
  const ai = createClientAi();
  const liveParsed = parseDataUrl(params.liveFrame);
  if (!liveParsed) {
    throw new Error('صورة الكاميرا غير صالحة للتحليل.');
  }
  const refParsed = parseDataUrl(params.referenceFrame);

  const promptParts: Array<Record<string, unknown>> = [];
  if (refParsed) {
    promptParts.push({ text: 'الصورة المرجعية الاختيارية المحفوظة محلياً:' });
    promptParts.push({ inlineData: { data: refParsed.data, mimeType: refParsed.mimeType } });
  }
  promptParts.push({ text: 'اللقطة الحالية من الكاميرا (لقطة واحدة فقط بموافقة المستخدم):' });
  promptParts.push({ inlineData: { data: liveParsed.data, mimeType: liveParsed.mimeType } });
  promptParts.push({
    text: `حلّل اللقطة الحالية وأرجع كائن JSON صارم فقط بالحقول التالية:
{
  "recognized": boolean,
  "isDeveloper": boolean,
  "alertLevel": "safe" | "welcome" | "warning" | "alert",
  "greeting": "تحية أو وصف قصير جداً باللهجة المصرية",
  "description": "وصف واضح ومفيد ومختصر لما يظهر في المشهد بالعربية المصرية"
}
${refParsed ? 'قارن الوجه في اللقطة بالصورة المرجعية؛ لو متطابق اجعل isDeveloper و recognized = true و alertLevel = "welcome".' : 'لا توجد صورة مرجعية، اجعل isDeveloper و recognized = false و alertLevel = "safe" ما لم يظهر خطر واضح.'}`,
  });

  const { textModels } = await discoverClientModels(ai);
  const attempts: ModelAttemptError[] = [];
  for (const model of textModels) {
    try {
      const response = await withTimeout(
        ai.models.generateContent({
          model,
          contents: [{ role: 'user', parts: promptParts }] as never,
          config: {
            responseMimeType: 'application/json',
          } as never,
        }),
        18000,
        'CAMERA_VISION'
      );
      const raw = (response.text || '').trim();
      const cleaned = extractJsonObjectFromText(raw);
      const parsed = JSON.parse(cleaned) as Partial<ClientCameraAnalysisResult>;
      const level =
        parsed.alertLevel === 'welcome' || parsed.alertLevel === 'warning' || parsed.alertLevel === 'alert'
          ? parsed.alertLevel
          : 'safe';
      return {
        recognized: Boolean(parsed.recognized),
        isDeveloper: Boolean(parsed.isDeveloper),
        alertLevel: level,
        greeting: typeof parsed.greeting === 'string' && parsed.greeting.trim() ? parsed.greeting.trim() : 'تم تحليل المشهد بنجاح',
        description:
          typeof parsed.description === 'string' && parsed.description.trim()
            ? parsed.description.trim()
            : 'اللقطة واضحة ولم يُرصد أي خطر.',
        model,
      };
    } catch (err) {
      attempts.push({ model, error: err });
      if (isModelUnavailableError(err)) markModelDead(model, err);
      if (isAuthError(err)) throw new Error(getFriendlyClientGeminiError(err));
    }
  }

  const best = pickHighestPriorityError(attempts);
  throw new Error(getFriendlyClientGeminiError(best?.error || new Error('تعذر تحليل لقطة الكاميرا.')));
}

/**
 * Direct client-side live vision: compares the current camera frame against enrolled knownFaces
 * and describes visible objects/people in Egyptian Arabic.
 */
export async function describeLiveVisionClient(params: {
  liveFrame: string;
  knownFaces: KnownFace[];
  question?: string;
}): Promise<LiveVisionResult> {
  const ai = createClientAi();
  const liveParsed = parseDataUrl(params.liveFrame);
  if (!liveParsed) {
    throw new Error('صورة الكاميرا غير صالحة للتحليل.');
  }

  const safeKnown = (params.knownFaces || []).slice(0, 6);
  const systemInstruction = buildVisionSystemPrompt(safeKnown);
  const parts: Array<Record<string, unknown>> = [];

  for (let i = 0; i < safeKnown.length; i += 1) {
    const f = safeKnown[i];
    const parsed = parseDataUrl(f.photoDataUrl);
    if (!parsed) continue;
    parts.push({ text: `الصورة المرجعية رقم ${i + 1}: ${f.name}${f.relation ? ` (${f.relation})` : ''}` });
    parts.push({ inlineData: { data: parsed.data, mimeType: parsed.mimeType } });
  }

  const cleanQ =
    params.question?.trim().slice(0, 400) ||
    'تعرّف على الأشخاص الظاهرين مقارنة بالصور المرجعية، وعدّد الأشياء المرئية في المكان، وأجب باللهجة المصرية.';
  parts.push({ text: `اللقطة الحالية المباشرة من الكاميرا — سؤال المستخدم: ${cleanQ}` });
  parts.push({ inlineData: { data: liveParsed.data, mimeType: liveParsed.mimeType } });
  parts.push({
    text: `أرجع كائن JSON صارم فقط بالشكل التالي:
{
  "people": [{"name": "الاسم أو شخص غير مسجل", "matched": true, "confidence": "high|medium|low", "position": "وسط|يمين|يسار"}],
  "objects": ["شيء 1", "شيء 2"],
  "sceneDescription": "وصف دقيق للمشهد باللهجة المصرية",
  "answer": "إجابة مباشرة وودودة على سؤال المستخدم",
  "greeting": "تحية قصيرة عند التعرف على شخص معروف أو نص فارغ",
  "alertLevel": "safe|welcome|warning|alert"
}`,
  });

  const { textModels } = await discoverClientModels(ai);
  const attempts: ModelAttemptError[] = [];
  for (const model of textModels) {
    try {
      const response = await withTimeout(
        ai.models.generateContent({
          model,
          contents: [{ role: 'user', parts }] as never,
          config: {
            systemInstruction,
            responseMimeType: 'application/json',
          } as never,
        }),
        20000,
        'LIVE_VISION_DESCRIBE'
      );
      const raw = (response.text || '').trim();
      const cleaned = extractJsonObjectFromText(raw);
      const parsed = JSON.parse(cleaned) as Record<string, unknown>;
      return {
        ...normalizeLiveVisionPayload({ ...parsed, model }),
        updatedAt: Date.now(),
      };
    } catch (err) {
      attempts.push({ model, error: err });
      if (isModelUnavailableError(err)) markModelDead(model, err);
      if (isAuthError(err)) throw new Error(getFriendlyClientGeminiError(err));
      if (isQuotaError(err)) break;
    }
  }

  const best = pickHighestPriorityError(attempts);
  throw new Error(getFriendlyClientGeminiError(best?.error || new Error('تعذر تحليل الكاميرا الحية حالياً.')));
}

/**
 * Direct client-side audio transcription via discovered Gemini text model inlineData.
 */
export async function transcribeAudioClient(params: {
  audioBase64: string;
  mimeType: string;
}): Promise<string> {
  const ai = createClientAi();
  const { textModels } = await discoverClientModels(ai);
  const attempts: ModelAttemptError[] = [];

  for (const model of textModels) {
    try {
      const response = await withTimeout(
        ai.models.generateContent({
          model,
          contents: [
            {
              role: 'user',
              parts: [
                { inlineData: { data: params.audioBase64, mimeType: params.mimeType || 'audio/webm' } },
                { text: 'فرّغ الكلام العربي في التسجيل الصوتي بدقة كنص فقط دون أي إضافات أو تعليقات.' },
              ],
            },
          ] as never,
        }),
        18000,
        'AUDIO_STT'
      );
      return response.text?.trim() || '';
    } catch (err) {
      attempts.push({ model, error: err });
      if (isModelUnavailableError(err)) markModelDead(model, err);
      if (isAuthError(err)) throw new Error(getFriendlyClientGeminiError(err));
    }
  }

  const best = pickHighestPriorityError(attempts);
  throw new Error(getFriendlyClientGeminiError(best?.error || new Error('تعذر تفريغ الصوت.')));
}

/**
 * Compresses a Base64 data URL image so it safely fits under Firestore's 1MB document limit.
 */
export function compressDataUrlForFirestore(
  dataUrl: string,
  maxBytes = 420_000
): Promise<string | null> {
  if (!dataUrl || !dataUrl.startsWith('data:image/')) return Promise.resolve(null);
  if (dataUrl.length <= maxBytes) return Promise.resolve(dataUrl);

  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      try {
        const tryEncode = (maxDim: number, quality: number): string => {
          const canvas = document.createElement('canvas');
          const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
          canvas.width = Math.max(1, Math.round(img.width * scale));
          canvas.height = Math.max(1, Math.round(img.height * scale));
          const ctx = canvas.getContext('2d');
          if (!ctx) return '';
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          return canvas.toDataURL('image/jpeg', quality);
        };
        const candidates = [
          tryEncode(720, 0.78),
          tryEncode(560, 0.68),
          tryEncode(420, 0.58),
        ];
        const fit = candidates.find((c) => c && c.length <= maxBytes);
        resolve(fit || null);
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = dataUrl;
  });
}

/**
 * Keep voice helper exported so components can cleanly inspect client voice support.
 */
export function isClientGeminiVoiceAvailable(_voice?: VoiceOption): boolean {
  return isClientGeminiConfigured();
}

export interface AdminEditorAIResult {
  reply: string;
  transcript?: string;
  thinkingSteps: string[];
  sourceCodeRequests: string[];
  patch: Record<string, unknown>;
}

/**
 * Admin-only AI site editor (accepts typed Arabic/English instructions OR recorded voice audio).
 * Returns structured declarative patches + thinking trace + honest source-code boundary notes.
 */
export async function runAdminSiteEditorClient(params: {
  instruction?: string;
  audioBase64?: string;
  audioMimeType?: string;
  attachedErrorText?: string;
  attachedFileName?: string;
  attachedFileContent?: string;
  attachedScreenshotDataUrl?: string;
  currentSnapshotJson: string;
}): Promise<AdminEditorAIResult> {
  const ai = createClientAi();
  const systemInstruction = `أنت "كبير مهندسي الموقع ومساعد المدير الذكي" المخصص حصرياً لمدير الموقع (المهندس أحمد رمضان همام).
مهمتك: فهم طلب المدير (مكتوب أو منطوق صوتياً أو مرفق بخطأ/ملف كود/لقطة شاشة)، التفكير بخطوات هندسية دقيقة، تشخيص السبب الجذري لأي خطأ، وتنفيذ كل ما يمكن تطبيقه فوراً على إعدادات الموقع الحية + توليد باتشات كود متعددة الملفات (multi-file atomic patches) إن لزم، وإرجاع كائن JSON صارم فقط بدون أي نص خارج JSON.

هيكل JSON المطلوب:
{
  "transcript": "النص المنطوق إن وُجد تسجيل صوتي (أو نفس الطلب النصي)",
  "thinkingSteps": [
    "خطوة 1: التشخيص الدقيق للمشكلة أو الطلب وتحديد الملفات المتأثرة",
    "خطوة 2: اختيار التعديلات الحية الآمنة التي تُطبّق فوراً على الواجهة والذاكرة والـ CSS",
    "خطوة 3: تصميم باتشات الكود الدقيقة (إضافة/تعديل/حذف) لكل ملف متأثر والتحقق من الأمان"
  ],
  "sourceCodeRequests": [
    "إن كان هناك جزء يتطلب تعديل كود مصدري حقيقي على السورس المرفوع على Vercel/GitHub، اذكره هنا بوضوح وأمانة مع المسارات؛ وإلا اترك المصفوفة فارغة []"
  ],
  "reply": "رد احترافي واضح ومختصر باللهجة المصرية يؤكد ما تم إصلاحه وتطبيقه فوراً، وما تم توليده في تبويب الأكواد، ويشير بأمانة إلى ما يحتاج رفع على GitHub/Vercel",
  "patch": {
    "appName": "اسم التطبيق والروبوت الجديد",
    "globalSystemPrompt": "استبدال البرومبت العام بالكامل",
    "appendGlobalSystemPrompt": "إضافة توجيه جديد للبرومبت العام بدون مسح القديم",
    "addGlobalMemoryNote": "معلومة جديدة تُحفظ في الذاكرة الدائمة العامة للروبوت مع الجميع",
    "removeGlobalMemoryNote": "كلمة مفتاحية لحذف معلومة من الذاكرة العامة",
    "clearGlobalMemoryNotes": true,
    "announcement": "نص شريط الإشعارات أعلى الموقع (نص فارغ لإخفائه)",
    "idleStatusText": "النص الظاهر أسفل وجه الروبوت مكان جاهز ومستعد للكلام",
    "talkButtonLabel": "نص زر التحدث الرئيسي",
    "heroSubtitle": "النص التعريفي الصغير أسفل الحالة في الرئيسية",
    "chatWelcomeTitle": "عنوان الترحيب داخل الدردشة",
    "chatWelcomeSubtitle": "وصف الترحيب داخل الدردشة",
    "quickPrompts": ["اقتراح 1", "اقتراح 2", "اقتراح 3", "اقتراح 4"],
    "primaryAccentHex": "#38BDF8 (أو reset)",
    "bgColorHex": "#07090F (أو reset)",
    "fontScale": 1.0,
    "buttonRadiusPx": 16,
    "cardBlurPx": 28,
    "defaultVoice": "Puck | Kore | Charon | Zephyr | Fenrir",
    "defaultThemeMode": "dark | light",
    "defaultFaceTheme": "ice | emerald | amber | violet",
    "defaultCustomFaceColor": "#HEX (أو reset)",
    "defaultAccessory": "none | glasses | headset | halo | helmet | bowtie",
    "searchEnabledByDefault": true,
    "maintenanceMode": false,
    "defaultDailyCredits": 15,
    "vodafoneCashNumber": "010...",
    "showCameraTab": true,
    "showCodeTab": true,
    "showHeroSubtitle": true,
    "showQuickPrompts": true,
    "addCustomButton": {
      "label": "نص الزر الجديد",
      "action": "tab | url | prompt",
      "target": "chat | face | guard | code | customize | rooms | https://... | نص رسالة ترسل للروبوت",
      "placement": "header | hero | chat | footer",
      "style": "primary | glass | emerald | amber"
    },
    "removeCustomButtonLabel": "نص الزر المراد حذفه",
    "clearCustomButtons": true,
    "addCustomSection": {
      "title": "عنوان القسم أو البطاقة الجديدة",
      "body": "محتوى القسم أو البطاقة الجديدة",
      "badge": "شارة قصيرة اختيارية",
      "linkLabel": "نص زر الرابط اختياري",
      "linkUrl": "https://... آمن فقط إن وجد",
      "placement": "hero | chat | footer"
    },
    "removeCustomSectionTitle": "عنوان القسم المراد حذفه",
    "clearCustomSections": true,
    "addOrUpdatePlan": {
      "name": "اسم الباقة",
      "priceEgp": 100,
      "credits": 300,
      "dailyLimit": 50,
      "description": "وصف مختصر"
    },
    "removePlanName": "اسم الباقة المراد حذفها",
    "setCustomCss": "كود CSS كامل حي يُحقن فوراً في الموقع (بدون وسوم <style> أو @import)",
    "appendCustomCss": "قواعد CSS إضافية تُضاف فوراً فوق القواعد الحية الموجودة",
    "clearCustomCss": true,
    "toggleCustomCss": true,
    "codePatches": [
      {
        "filePath": "مسار الملف الحقيقي من خريطة الموقع مثل src/components/ChatPanel.tsx",
        "operation": "add | modify | remove",
        "language": "tsx | ts | css | json | firestore",
        "title": "عنوان مختصر ودقيق للتعديل",
        "description": "شرح السبب الجذري وما الذي يتغير وأين يوضع بدقة",
        "code": "الكود الكامل الحقيقي الجاهز للتطبيق أو التصدير كملف .diff"
      }
    ],
    "removeCodePatchTitle": "عنوان أو مسار الباتش المراد حذفه",
    "clearCodePatches": true,
    "resetVisualOverrides": true,
    "summary": "ملخص قصير للتعديل يظهر في سجل التعديلات"
  }
}

خريطة ملفات الموقع الحقيقية المتاحة لك:
${buildSiteFileMapPromptText()}

قواعد صارمة:
- لأي تعديل شكلي أو تصميم أو أنيميشن أو ألوان أو مسافات أو إخفاء/تكبير عناصر أو أزرار: استخدم حقول الإعدادات + "appendCustomCss" / "setCustomCss" ليتم تطبيقه فوراً حياً على الموقع بالكامل!
- لأي طلب إنشاء/تعديل/حذف كود أو إصلاح خطأ في عدة ملفات جذرية (.tsx/.ts/server.ts/firestore.rules): اصنع جميع الباتشات معاً داخل مصفوفة "codePatches" بالمسارات الصحيحة من خريطة الموقع، بحيث تكون كاملة وقابلة للتصدير كـ Git Patch (.diff)، واذكر بأمانة في "sourceCodeRequests" وفي "reply" أن الحفظ المباشر على قرص Vercel غير متاح من المتصفح ويلزم نسخ/تحميل الباتش ورفعه على GitHub ثم Redeploy.
- إن أُرفق لك خطأ برمجي (Stack Trace) أو ملف كود أو لقطة شاشة: حلّلها بعناية شديدة واذكر السبب الجذري في "thinkingSteps" واكتب الإصلاح الكامل داخل "codePatches".
- لا تكتب أي ثغرات أمنية أو روابط غير آمنة أو تعطيل لقواعد الحماية.
- لا تخترع تعديلات لم يطلبها المدير.`;

  const parts: Array<Record<string, unknown>> = [];
  if (params.audioBase64) {
    parts.push({
      inlineData: {
        data: params.audioBase64,
        mimeType: params.audioMimeType || 'audio/webm',
      },
    });
  }
  if (params.attachedScreenshotDataUrl && params.attachedScreenshotDataUrl.includes(',')) {
    const [header, b64] = params.attachedScreenshotDataUrl.split(',');
    const mimeMatch = header.match(/data:([^;]+);base64/);
    if (b64) {
      parts.push({
        inlineData: {
          data: b64,
          mimeType: mimeMatch?.[1] || 'image/jpeg',
        },
      });
    }
  }

  const contextSections: string[] = [
    `الحالة الحالية للموقع:\n${params.currentSnapshotJson.slice(0, 6500)}`,
  ];
  if (params.attachedErrorText?.trim()) {
    contextSections.push(`سجل الخطأ / Stack Trace المرفق:\n\`\`\`\n${params.attachedErrorText.trim().slice(0, 6000)}\n\`\`\``);
  }
  if (params.attachedFileContent?.trim()) {
    contextSections.push(
      `محتوى الملف المرفق (${params.attachedFileName || 'source-file'}):\n\`\`\`\n${params.attachedFileContent.trim().slice(0, 14000)}\n\`\`\``
    );
  }
  contextSections.push(
    `طلب المدير:\n${params.instruction?.trim() || 'حلّل المرفقات أو التسجيل الصوتي ونفّذ التعديلات والإصلاحات بالكامل.'}`
  );

  parts.push({ text: contextSections.join('\n\n') });

  const { textModels } = await discoverClientModels(ai);
  const attempts: ModelAttemptError[] = [];

  for (const model of textModels) {
    // Try JSON mode first, then plain mode if a model rejects responseMimeType
    for (const useJsonMime of [true, false]) {
      try {
        const response = await withTimeout(
          ai.models.generateContent({
            model,
            contents: [{ role: 'user', parts }] as never,
            config: {
              systemInstruction,
              ...(useJsonMime ? { responseMimeType: 'application/json' } : {}),
            } as never,
          }),
          30000,
          'ADMIN_EDITOR'
        );
        const raw = (response.text || '').trim();
        const cleaned = extractJsonObjectFromText(raw);
        const parsed = JSON.parse(cleaned) as Partial<AdminEditorAIResult>;
        const thinkingSteps = Array.isArray(parsed.thinkingSteps)
          ? parsed.thinkingSteps.map((s) => String(s || '').trim()).filter(Boolean).slice(0, 12)
          : [];
        const sourceCodeRequests = Array.isArray(parsed.sourceCodeRequests)
          ? parsed.sourceCodeRequests.map((s) => String(s || '').trim()).filter(Boolean).slice(0, 8)
          : [];
        return {
          reply:
            typeof parsed.reply === 'string' && parsed.reply.trim()
              ? parsed.reply.trim()
              : 'تم تحليل طلبك وتطبيق التعديلات المتاحة على الموقع يا هندسة!',
          transcript: typeof parsed.transcript === 'string' ? parsed.transcript.trim() : undefined,
          thinkingSteps: [`تم استخدام النموذج المتاح على مفتاحك: ${model}`, ...thinkingSteps].slice(0, 12),
          sourceCodeRequests,
          patch: parsed.patch && typeof parsed.patch === 'object' && !Array.isArray(parsed.patch) ? parsed.patch : {},
        };
      } catch (err) {
        attempts.push({ model, error: err });
        if (isAuthError(err)) throw new Error(getFriendlyClientGeminiError(err));
        if (isModelUnavailableError(err)) {
          markModelDead(model, err);
          break;
        }
        if (isQuotaError(err)) break;
      }
    }
  }

  // Transparent safety net for clear direct admin rename commands when all cloud text models are unavailable
  const direct = tryParseDirectAdminCommand(params.instruction);
  if (direct) {
    return {
      reply: direct.reply,
      transcript: params.instruction?.trim(),
      thinkingSteps: [
        `تمت تجربة النماذج المتاحة (${textModels.slice(0, 4).join(', ')}) ولم يستجب أي نموذج حالياً.`,
        'التعرف المباشر على أمر تغيير الاسم من نص المدير.',
        direct.summary,
      ],
      sourceCodeRequests: [],
      patch: direct.patch,
    };
  }

  const best = pickHighestPriorityError(attempts);
  throw new Error(getFriendlyClientGeminiError(best?.error || new Error('تعذر تشغيل مساعد المدير الذكي.')));
}

/**
 * Generates an AI reply aware of every participant speaking in a live group room.
 */
export async function runGroupChatReplyClient(params: {
  robotName: string;
  roomTitle: string;
  roomTopic?: string;
  aiBrainNote?: string;
  conversationContext: string;
  latestSpeaker: string;
  latestText: string;
  attachedImageDataUrl?: string;
  attachedFileName?: string;
  attachedFileText?: string;
  globalSystemPrompt?: string;
}): Promise<string> {
  const ai = createClientAi();
  const safeRobot = (params.robotName || 'سعدون').trim().slice(0, 40);
  const systemInstruction = `أنت "${safeRobot}"، نفس النسخة والعقل الذكي التفاعلي الموجود داخل غرفة محادثة ومكالمة جماعية باسم "${params.roomTitle}".
${params.roomTopic ? `موضوع الغرفة: ${params.roomTopic}\n` : ''}${params.aiBrainNote ? `ذاكرة الغرفة المشتركة (يتفق عليها كل الأعضاء):\n${params.aiBrainNote.slice(0, 1500)}\n` : ''}${params.globalSystemPrompt ? `توجيهات عامة: ${params.globalSystemPrompt.slice(0, 600)}\n` : ''}
قواعد الرد في الغرفة الجماعية:
- أنت تراقب المحادثة وتفهم كل الأعضاء معاً كعقل واحد مشترك في نفس الوقت.
- خاطب الشخص الذي وجّه لك الكلام باسمه عند الحاجة واربط إجابتك بكلام بقية الأعضاء والصور والملفات المشاركة.
- إذا أُرفقت صورة أو ملف فاقرأه وحلّله بدقة للمجموعة كلها.
- اجعل ردودك طبيعية وواضحة ومناسبة للقراءة الصوتية والنصية داخل المكالمة (2 إلى 6 جمل إلا إذا طلبوا شرحاً طويلاً).
- تحدث باللهجة المصرية الودودة أو لغة المتحدث.
- لا تخترع رسائل عن لسان أعضاء آخرين.`;

  const parts: Array<Record<string, unknown>> = [];
  if (params.attachedImageDataUrl && params.attachedImageDataUrl.includes(',')) {
    const [header, b64] = params.attachedImageDataUrl.split(',');
    const mimeMatch = header.match(/data:([^;]+);base64/);
    if (b64) {
      parts.push({
        inlineData: {
          data: b64,
          mimeType: mimeMatch?.[1] || 'image/jpeg',
        },
      });
    }
  }

  let prompt = `سجل المحادثة الجماعية الحالي:\n${params.conversationContext}\n\nآخر رسالة من (${params.latestSpeaker}): ${params.latestText}`;
  if (params.attachedFileText?.trim()) {
    prompt += `\n\nمحتوى الملف المرفق (${params.attachedFileName || 'file'}):\n\`\`\`\n${params.attachedFileText.trim().slice(0, 10000)}\n\`\`\``;
  }
  prompt += `\n\nاكتب ردك الآن كـ ${safeRobot} للمجموعة كلها:`;
  parts.push({ text: prompt });

  const { textModels } = await discoverClientModels(ai);
  const attempts: ModelAttemptError[] = [];

  for (const model of textModels) {
    try {
      const response = await withTimeout(
        ai.models.generateContent({
          model,
          contents: [{ role: 'user', parts }] as never,
          config: { systemInstruction } as never,
        }),
        24000,
        'GROUP_CHAT'
      );
      const text = (response.text || '').trim();
      if (text) return text;
    } catch (err) {
      attempts.push({ model, error: err });
      if (isAuthError(err)) throw new Error(getFriendlyClientGeminiError(err));
      if (isModelUnavailableError(err)) {
        markModelDead(model, err);
        continue;
      }
      if (isQuotaError(err)) continue;
    }
  }

  const best = pickHighestPriorityError(attempts);
  throw new Error(getFriendlyClientGeminiError(best?.error || new Error('تعذر توليد رد الذكاء الاصطناعي داخل الغرفة.')));
}


