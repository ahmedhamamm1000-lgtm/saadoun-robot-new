import { GoogleGenAI, Modality } from '@google/genai';
import type { AIActionButton, ChatAttachment, CitationSource, VoiceOption } from '../types';
import { buildSaadounSystemPrompt } from './persona';
import {
  buildGeminiContents,
  extractGroundingSources,
  extractSafeUiActions,
  GEMINI_IMAGE_FALLBACK_MODEL,
  getFriendlyClientGeminiError,
  IMAGEN_MODEL,
  parseDataUrl,
  TEXT_CHAT_MODEL,
} from './geminiHelpers';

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
  return new GoogleGenAI({ apiKey });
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
  actions: AIActionButton[];
}

export async function sendGeminiChatClient(params: ClientChatParams): Promise<ClientChatResult> {
  const ai = createClientAi();
  const systemInstruction = buildSaadounSystemPrompt({
    robotName: params.robotName?.slice(0, 40),
    userName: params.userName?.slice(0, 80),
    memorySummary: params.memorySummary?.slice(0, 2000),
    globalSystemPrompt: params.globalSystemPrompt?.slice(0, 4000),
    userSystemPrompt: params.userSystemPrompt?.slice(0, 2000),
    deviceContext: params.deviceContext?.slice(0, 2000),
    voiceMode: false,
  });

  const contents = buildGeminiContents({
    message: params.message,
    history: params.history,
    attachments: params.attachments,
  });

  const runStreamOrGenerate = async (withSearch: boolean): Promise<ClientChatResult> => {
    const config: Record<string, unknown> = {
      systemInstruction,
      ...(withSearch ? { tools: [{ googleSearch: {} }] } : {}),
    };

    try {
      const stream = await ai.models.generateContentStream({
        model: TEXT_CHAT_MODEL,
        contents: contents as never,
        config: config as never,
      });

      let fullText = '';
      let lastChunk: unknown = null;
      for await (const chunk of stream) {
        lastChunk = chunk;
        const delta = chunk.text || '';
        if (delta) {
          fullText += delta;
          if (params.onTextChunk) {
            // Hide trailing incomplete [[UI_ACTIONS:...]] tag during live streaming
            const preview = fullText.replace(/\[\[UI_ACTIONS:[\s\S]*$/, '').trim();
            params.onTextChunk(preview);
          }
        }
      }

      if (!fullText.trim()) {
        throw new Error('EMPTY_STREAM_RESPONSE');
      }
      const { cleanText, actions } = extractSafeUiActions(fullText);
      const sources = extractGroundingSources(lastChunk);
      return { text: cleanText, sources, actions };
    } catch (streamErr) {
      // If streaming failed for a non-auth reason, try standard generateContent once
      const raw = streamErr instanceof Error ? streamErr.message : String(streamErr);
      if (/API_KEY_INVALID|403|PERMISSION_DENIED|RESOURCE_EXHAUSTED|429/i.test(raw)) {
        throw streamErr;
      }
      const response = await ai.models.generateContent({
        model: TEXT_CHAT_MODEL,
        contents: contents as never,
        config: config as never,
      });
      const rawText =
        response.text?.trim() ||
        'تمام يا هندسة، وصلتني رسالتك بس مفيش رد نصي واضح، جرب تسألني تاني!';
      const { cleanText, actions } = extractSafeUiActions(rawText);
      const sources = extractGroundingSources(response);
      return { text: cleanText, sources, actions };
    }
  };

  try {
    if (params.enableSearch) {
      try {
        return await runStreamOrGenerate(true);
      } catch (searchErr) {
        const raw = searchErr instanceof Error ? searchErr.message : String(searchErr);
        // Retry without search grounding if the key/model doesn't support googleSearch
        if (!/API_KEY_INVALID|403|PERMISSION_DENIED/i.test(raw)) {
          return await runStreamOrGenerate(false);
        }
        throw searchErr;
      }
    }
    return await runStreamOrGenerate(false);
  } catch (err) {
    throw new Error(getFriendlyClientGeminiError(err));
  }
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

  // 1. For pure text-to-image, try official imagen-3.0-generate-002 first
  if (!sourceParsed) {
    try {
      const imgRes = await ai.models.generateImages({
        model: IMAGEN_MODEL,
        prompt: cleanPrompt,
        config: {
          numberOfImages: 1,
          aspectRatio: safeRatio,
          outputMimeType: 'image/png',
        },
      });
      const generated = imgRes.generatedImages?.[0]?.image;
      const bytes = generated?.imageBytes;
      if (bytes) {
        const mimeType = generated?.mimeType || 'image/png';
        return {
          imageUrl: `data:${mimeType};base64,${bytes}`,
          mimeType,
          text: 'تم رسم وتصميم الصورة بنجاح يا هندسة!',
          model: IMAGEN_MODEL,
        };
      }
    } catch {
      // Fall through cleanly to gemini-2.5-flash-image via generateContent
    }
  }

  // 2. Fallback or image-editing via gemini-2.5-flash-image generateContent
  try {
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

    const response = await ai.models.generateContent({
      model: GEMINI_IMAGE_FALLBACK_MODEL,
      contents: [{ role: 'user', parts }] as never,
      config: {
        responseModalities: [Modality.IMAGE, Modality.TEXT],
      } as never,
    });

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
      throw new Error(
        textChunks.join(' ') ||
          'موديل الصور مرجعش صورة المرة دي. جرب وصف أوضح أو اتأكد إن مفتاح VITE_GEMINI_API_KEY يدعم توليد الصور.'
      );
    }

    return {
      imageUrl,
      mimeType,
      text:
        textChunks.join(' ') ||
        (sourceParsed ? 'تم تعديل الصورة بنجاح يا هندسة!' : 'تم تصميم الصورة بنجاح يا هندسة!'),
      model: GEMINI_IMAGE_FALLBACK_MODEL,
    };
  } catch (err) {
    throw new Error(getFriendlyClientGeminiError(err));
  }
}

/**
 * Direct client-side audio transcription via gemini-2.5-flash inlineData.
 */
export async function transcribeAudioClient(params: {
  audioBase64: string;
  mimeType: string;
}): Promise<string> {
  const ai = createClientAi();
  try {
    const response = await ai.models.generateContent({
      model: TEXT_CHAT_MODEL,
      contents: [
        {
          role: 'user',
          parts: [
            { inlineData: { data: params.audioBase64, mimeType: params.mimeType || 'audio/webm' } },
            { text: 'فرّغ الكلام العربي في التسجيل الصوتي بدقة كنص فقط دون أي إضافات أو تعليقات.' },
          ],
        },
      ] as never,
    });
    return response.text?.trim() || '';
  } catch (err) {
    throw new Error(getFriendlyClientGeminiError(err));
  }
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
  patch: Record<string, unknown>;
}

/**
 * Admin-only AI site editor (accepts typed Arabic/English instructions OR recorded voice audio).
 * Returns structured declarative patches applied live and saved to Firestore globalConfig.
 */
export async function runAdminSiteEditorClient(params: {
  instruction?: string;
  audioBase64?: string;
  audioMimeType?: string;
  currentSnapshotJson: string;
}): Promise<AdminEditorAIResult> {
  const ai = createClientAi();
  const systemInstruction = `أنت "مساعد المدير الذكي" المخصص حصرياً لمدير الموقع (المهندس أحمد رمضان همام).
مهمتك: فهم طلب المدير (سواء مكتوب أو منطوق في تسجيل صوتي) وتنفيذ أي تعديل يريده على الموقع فوراً عبر إرجاع كائن JSON صارم فقط بدون أي نص خارج JSON.

هيكل JSON المطلوب:
{
  "transcript": "النص المنطوق إن وُجد تسجيل صوتي (أو نفس الطلب النصي)",
  "reply": "رد مختصر وواضح باللهجة المصرية يؤكد ما تم تعديله بدقة، أو يوضح إن كان الطلب يتطلب تعديل كود مصدري غير متاح وقت التشغيل",
  "patch": {
    // ضع فقط الحقول التي طلب المدير تعديلها:
    "appName": "اسم التطبيق والروبوت الجديد (ينعكس في الهيدر، زر التحدث، والذاكرة)",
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
    "primaryAccentHex": "#38BDF8 (أو reset لإرجاعه للافتراضي)",
    "bgColorHex": "#07090F (أو reset)",
    "fontScale": 1.0,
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
    "resetVisualOverrides": true,
    "summary": "ملخص قصير للتعديل يظهر في سجل التعديلات"
  }
}

قواعد صارمة:
- إذا طلب المدير تغيير اسم الروبوت أو الموقع، استخدم "appName".
- إذا طلب إضافة معلومة للذاكرة أو تذكر شيء دائماً لكل المستخدمين، استخدم "addGlobalMemoryNote".
- إذا طلب تعديل شخصية الروبوت أو أسلوب رده أو تخصصه، استخدم "appendGlobalSystemPrompt" (أو "globalSystemPrompt" لو طلب استبداله كله).
- إذا طلب إضافة قسم أو كارت أو إعلان أو رابط جديد للموقع، استخدم "addCustomSection" (وبروابط https:// أو http:// آمنة فقط).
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
  parts.push({
    text: `الحالة الحالية للموقع:\n${params.currentSnapshotJson.slice(0, 6000)}\n\nطلب المدير:\n${
      params.instruction?.trim() || 'استمع إلى التسجيل الصوتي المرفق ونفّذ التعديل المطلوب بالكامل.'
    }`,
  });

  try {
    const response = await ai.models.generateContent({
      model: TEXT_CHAT_MODEL,
      contents: [{ role: 'user', parts }] as never,
      config: {
        systemInstruction,
        responseMimeType: 'application/json',
      } as never,
    });
    const raw = (response.text || '').trim();
    const cleaned = raw.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();
    const parsed = JSON.parse(cleaned) as Partial<AdminEditorAIResult>;
    return {
      reply:
        typeof parsed.reply === 'string' && parsed.reply.trim()
          ? parsed.reply.trim()
          : 'تم تنفيذ التعديل المطلوب وحفظه على الموقع يا هندسة!',
      transcript: typeof parsed.transcript === 'string' ? parsed.transcript.trim() : undefined,
      patch: parsed.patch && typeof parsed.patch === 'object' && !Array.isArray(parsed.patch) ? parsed.patch : {},
    };
  } catch (err) {
    throw new Error(getFriendlyClientGeminiError(err));
  }
}

