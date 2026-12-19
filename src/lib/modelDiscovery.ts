export interface ListedModelInfo {
  name?: string;
  displayName?: string;
  supportedActions?: string[];
}

export interface ModelAttemptError {
  model: string;
  error: unknown;
}

const DEPRECATED_OR_RETIRED_RE = /^gemini-(?:1\.5|2\.0)-|^gemini-pro(?:-vision)?$/i;
const EXCLUDED_TEXT_TOKEN_RE =
  /(embedding|embed|imagen|veo|lyria|tts|transcribe|live|native-audio|audio|image|aqa|bisheng|robotics|computer-use|deep-research|decision|whisper)/i;

export const DEFAULT_TEXT_MODEL_CANDIDATES = [
  'gemini-3.5-flash-lite',
  'gemini-helium',
  'gemini-flash-lite-latest',
  'gemini-flash-latest',
  'gemini-3-flash-preview',
  'gemini-4-hydrogen',
  'gemini-4-neon',
];

export const DEFAULT_IMAGE_MODEL_CANDIDATES = [
  'gemini-3.1-flash-lite-image',
  'gemini-2.5-flash-image',
  'gemini-3.1-flash-image',
  'gemini-nano-banana-3',
  'imagen-3.0-generate-002',
];

export function normalizeModelId(rawName?: string | null): string {
  if (!rawName || typeof rawName !== 'string') return '';
  return rawName.trim().replace(/^models\//i, '');
}

export function isDeprecatedModelId(modelId: string): boolean {
  return DEPRECATED_OR_RETIRED_RE.test(modelId.trim());
}

export function isExcludedTextModelId(modelId: string): boolean {
  const id = normalizeModelId(modelId).toLowerCase();
  if (!id || !id.startsWith('gemini-')) return true;
  if (isDeprecatedModelId(id)) return true;
  return EXCLUDED_TEXT_TOKEN_RE.test(id);
}

function scoreTextModel(id: string): number {
  const lower = id.toLowerCase();
  // Live verified fast free-tier & general models ranked highest
  if (lower === 'gemini-3.5-flash-lite') return 1100;
  if (lower === 'gemini-helium') return 1080;
  if (lower === 'gemini-flash-lite-latest') return 1040;
  if (lower === 'gemini-flash-latest') return 1020;
  if (lower === 'gemini-3-flash-preview') return 980;
  if (lower === 'gemini-3.5-flash') return 960;
  if (lower === 'gemini-4-helium') return 940;
  if (lower === 'gemini-4-hydrogen') return 900;
  if (lower === 'gemini-4-neon') return 860;
  // Google retired gemini-2.5-flash / gemini-2.5-flash-lite for new keys (404), keep strictly last resort
  if (lower === 'gemini-2.5-flash') return 120;
  if (lower === 'gemini-2.5-flash-lite') return 110;
  if (lower === 'gemini-2.5-pro') return 100;
  let score = 500;
  if (lower.includes('flash')) score += 180;
  if (lower.includes('lite')) score += 40;
  if (lower.includes('3.') || lower.includes('4') || lower.includes('helium')) score += 160;
  if (lower.includes('2.5')) score -= 350;
  if (lower.includes('pro')) score += 20;
  if (lower.includes('exp') || lower.includes('thinking')) score -= 120;
  if (lower.includes('preview')) score -= 30;
  if (/\d{2}-\d{4}|\d{3}$/.test(lower)) score -= 20;
  return score;
}

/**
 * Ranks models actually returned by Google's `models.list()` for the user's API key.
 * Always filters out deprecated/retiring models and non-text endpoints.
 */
export function rankDiscoveredTextModels(models: ListedModelInfo[]): string[] {
  const seen = new Set<string>();
  const valid: string[] = [];

  for (const m of models) {
    const id = normalizeModelId(m.name);
    if (!id || seen.has(id) || isExcludedTextModelId(id)) continue;

    // Require generateContent when supportedActions is provided
    if (Array.isArray(m.supportedActions) && m.supportedActions.length > 0) {
      const supportsGen = m.supportedActions.some(
        (a) => a === 'generateContent' || a === 'streamGenerateContent'
      );
      if (!supportsGen) continue;
    }

    seen.add(id);
    valid.push(id);
  }

  return valid.sort((a, b) => scoreTextModel(b) - scoreTextModel(a) || a.localeCompare(b));
}

function scoreImageModel(id: string): number {
  const lower = id.toLowerCase();
  if (lower === 'gemini-2.5-flash-image') return 1000;
  if (lower === 'gemini-3.1-flash-lite-image') return 960;
  if (lower === 'imagen-3.0-generate-002') return 940;
  if (lower === 'gemini-nano-banana-3') return 920;
  if (lower.includes('flash') && lower.includes('image')) return 880;
  if (lower.includes('imagen-3')) return 840;
  if (lower.includes('imagen')) return 800;
  return 600;
}

export function rankDiscoveredImageModels(models: ListedModelInfo[]): string[] {
  const seen = new Set<string>();
  const valid: string[] = [];

  for (const m of models) {
    const id = normalizeModelId(m.name);
    if (!id || seen.has(id) || isDeprecatedModelId(id)) continue;
    const lower = id.toLowerCase();
    const isImageModel = lower.includes('image') || lower.startsWith('imagen-') || lower.includes('nano-banana');
    if (!isImageModel) continue;
    seen.add(id);
    valid.push(id);
  }

  return valid.sort((a, b) => scoreImageModel(b) - scoreImageModel(a) || a.localeCompare(b));
}

/**
 * Prevents a trailing 404/NOT_FOUND alias error from masking an earlier real
 * Quota (429), Auth (403), Network, or Timeout error.
 */
export function pickHighestPriorityError(errors: ModelAttemptError[]): ModelAttemptError | null {
  if (errors.length === 0) return null;

  const priority = (err: unknown): number => {
    const raw = err instanceof Error ? err.message : String(err);
    if (/API_KEY_INVALID|API key not valid|403|PERMISSION_DENIED/i.test(raw)) return 100;
    if (/RESOURCE_EXHAUSTED|429|quota|billing|limit:\s*0/i.test(raw)) return 90;
    if (/Failed to fetch|NetworkError|network/i.test(raw)) return 80;
    if (/TIMEOUT_/i.test(raw)) return 70;
    if (/INVALID_ARGUMENT|400/i.test(raw)) return 50;
    if (/NOT_FOUND|404/i.test(raw)) return 10;
    return 40;
  };

  let best = errors[0];
  let bestScore = priority(best.error);
  for (let i = 1; i < errors.length; i++) {
    const sc = priority(errors[i].error);
    if (sc > bestScore) {
      best = errors[i];
      bestScore = sc;
    }
  }
  return best;
}

/**
 * Extracts a JSON object cleanly even if wrapped in markdown fences or extra prose.
 */
export function extractJsonObjectFromText(raw: string): string {
  const trimmed = (raw || '').trim();
  const unfenced = trimmed.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();
  if (unfenced.startsWith('{') && unfenced.endsWith('}')) return unfenced;
  const start = unfenced.indexOf('{');
  const end = unfenced.lastIndexOf('}');
  if (start >= 0 && end > start) {
    return unfenced.slice(start, end + 1);
  }
  return unfenced;
}

/**
 * Merges discovered models ahead of safe fallback defaults without duplicates.
 */
export function buildOrderedModelList(discovered: string[], defaults: string[], max = 6): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const raw of [...discovered, ...defaults]) {
    const id = normalizeModelId(raw);
    if (!id || seen.has(id) || isDeprecatedModelId(id)) continue;
    seen.add(id);
    out.push(id);
    if (out.length >= max) break;
  }
  return out;
}

/**
 * Parses clear, unambiguous Egyptian/standard Arabic admin rename/brand commands
 * so basic site renaming never gets completely blocked if all AI models are unreachable.
 */
export function tryParseDirectAdminCommand(
  rawInstruction?: string
): { patch: Record<string, unknown>; reply: string; summary: string } | null {
  const text = (rawInstruction || '').trim();
  if (!text) return null;

  const renameMatch = text.match(
    /^(?:من فضلك\s+|لو سمحت\s+)?(?:غي[ّ]?ر|بد[ّ]?ل|خل[ّ]?ي|سم[ّ]?ي|عد[ّ]?ل)\s+(?:اسمك|اسم الروبوت|الاسم|اسم الموقع|اسمه)\s+(?:لـ?\s*|إلى\s*|الى\s*|يبقى\s*|ل)?\s*["«']?([^"»'\n,.!؟]{2,32})["»']?$/i
  );
  if (renameMatch && renameMatch[1]) {
    const cleanName = renameMatch[1].replace(/^(?:ل|إلى|الى)\s+/i, '').trim();
    if (cleanName.length >= 2) {
      return {
        patch: { appName: cleanName, summary: `تغيير الاسم إلى «${cleanName}»` },
        reply: `تم تغيير اسم الروبوت والموقع إلى «${cleanName}» وتحديث الذاكرة وزر التحدث بنجاح! (نُفّذ الأمر مباشرة محلياً لأن نماذج Gemini النصية لم تستجب حالياً).`,
        summary: `تغيير الاسم إلى «${cleanName}»`,
      };
    }
  }

  return null;
}
