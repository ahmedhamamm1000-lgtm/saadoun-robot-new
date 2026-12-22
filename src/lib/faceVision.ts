import type { DetectedPersonInFrame, KnownFace, LiveVisionResult } from '../types';

export type VisionIntent =
  | { kind: 'identify_person'; question: string }
  | { kind: 'describe_scene'; question: string }
  | { kind: 'enroll_face'; name: string }
  | null;

const ENROLL_PATTERNS = [
  /(?:احفظ|سجل|سجّل|عرف|عرّف|خزن|خزّن)\s+(?:وجهي|وشي|شكلي|صورتي|الوجه\s+ده|الشخص\s+ده)\s+(?:باسم|اسم|انه|إنّ?ه)\s+([^\n.,!?؟،]{2,40})/i,
  /(?:اسمي|أنا\s+اسمي|انا\s+اسمي|ده\s+اسمه|دي\s+اسمها)\s+([^\n.,!?؟،]{2,32}).*(?:احفظ|سجل|سجّل|افتكر|اتعرف|اعرف)/i,
  /(?:احفظ|سجل|سجّل|افتكرني)\s+باسم\s+([^\n.,!?؟،]{2,40})/i,
];

const IDENTIFY_REGEX =
  /(أنا\s*مين|انا\s*مين|مين\s*أنا|مين\s*انا|تعرفني|انت\s*عارفني|أنت\s*عارفني|فاكرني|مين\s*(اللي\s*)?(قدامك|ده|دي|معايا|في\s*الكاميرا|بالكاميرا|واقف)|الشخص\s*(اللي\s*)?(قدامك|ده)|who\s+am\s+i|who\s+is\s+(this|there|in\s+front))/i;

const DESCRIBE_REGEX =
  /(إيه\s*اللي\s*(أنت|انت)?\s*شايف|ايه\s*اللي\s*(أنت|انت)?\s*شايف|شايف\s*(إيه|ايه)|ماذا\s*ترى|أوصف\s*(لي|ليّ)?\s*(اللي|المكان|قدامك)|اوصف\s*(لي|ليّ)?\s*(اللي|المكان|قدامك)|في\s*(إيه|ايه)\s*(في\s*المكان|قدامك|حواليا|جنبي)|إيه\s*الأشياء|ايه\s*الحاجات\s*اللي\s*قدامك|شوف\s*(قدامك|المكان|الكاميرا)|افتح\s*عينك|what\s+do\s+you\s+see|what\s+is\s+in\s+front)/i;

export function detectVisionQuestionIntent(text: string): VisionIntent {
  const clean = text.trim();
  if (!clean) return null;

  for (const rx of ENROLL_PATTERNS) {
    const m = clean.match(rx);
    if (m && m[1]) {
      const name = m[1].trim().replace(/["'«»]/g, '').slice(0, 60);
      if (name.length >= 2) {
        return { kind: 'enroll_face', name };
      }
    }
  }

  if (IDENTIFY_REGEX.test(clean)) {
    return { kind: 'identify_person', question: clean };
  }

  if (DESCRIBE_REGEX.test(clean)) {
    return { kind: 'describe_scene', question: clean };
  }

  return null;
}

export function computeFrameDifference(
  prevSample: Uint8ClampedArray | null,
  currSample: Uint8ClampedArray
): number {
  if (!prevSample || prevSample.length !== currSample.length || currSample.length === 0) {
    return 1;
  }
  let diffSum = 0;
  let count = 0;
  for (let i = 0; i < currSample.length; i += 4) {
    const lumPrev = prevSample[i] * 0.299 + prevSample[i + 1] * 0.587 + prevSample[i + 2] * 0.114;
    const lumCurr = currSample[i] * 0.299 + currSample[i + 1] * 0.587 + currSample[i + 2] * 0.114;
    diffSum += Math.abs(lumCurr - lumPrev);
    count += 1;
  }
  return count > 0 ? diffSum / (count * 255) : 0;
}

export function normalizeLiveVisionPayload(raw: unknown): Omit<LiveVisionResult, 'updatedAt'> {
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const people: DetectedPersonInFrame[] = Array.isArray(obj.people)
    ? obj.people
        .slice(0, 8)
        .filter((p): p is Record<string, unknown> => Boolean(p && typeof p === 'object'))
        .map((p) => {
          const conf =
            p.confidence === 'high' || p.confidence === 'medium' || p.confidence === 'low'
              ? p.confidence
              : p.matched
                ? 'medium'
                : 'low';
          return {
            name: String(p.name || 'شخص غير مسجل').trim().slice(0, 60) || 'شخص غير مسجل',
            matched: Boolean(p.matched),
            confidence: conf,
            position: typeof p.position === 'string' ? p.position.trim().slice(0, 40) : undefined,
          };
        })
    : [];

  const objects: string[] = Array.isArray(obj.objects)
    ? obj.objects
        .map((o) => String(o || '').trim().slice(0, 40))
        .filter(Boolean)
        .slice(0, 12)
    : [];

  const sceneDescription =
    typeof obj.sceneDescription === 'string' && obj.sceneDescription.trim()
      ? obj.sceneDescription.trim().slice(0, 600)
      : 'اللقطة واضحة وجاري متابعة المشهد.';

  const answer =
    typeof obj.answer === 'string' && obj.answer.trim()
      ? obj.answer.trim().slice(0, 800)
      : sceneDescription;

  const greeting =
    typeof obj.greeting === 'string' && obj.greeting.trim()
      ? obj.greeting.trim().slice(0, 220)
      : '';

  const alertLevel: LiveVisionResult['alertLevel'] =
    obj.alertLevel === 'welcome' || obj.alertLevel === 'warning' || obj.alertLevel === 'alert'
      ? obj.alertLevel
      : people.some((p) => p.matched)
        ? 'welcome'
        : 'safe';

  return {
    people,
    objects,
    sceneDescription,
    answer,
    greeting,
    alertLevel,
    model: typeof obj.model === 'string' ? obj.model : undefined,
  };
}

export function formatLiveVisionForContext(
  latest: LiveVisionResult | null,
  knownFaces: KnownFace[],
  cameraActive: boolean
): string {
  if (!cameraActive) {
    return knownFaces.length > 0
      ? `- الكاميرا الحية: مغلقة حالياً (يوجد ${knownFaces.length} أشخاص مسجلين في الذاكرة البصرية: ${knownFaces
          .slice(0, 10)
          .map((f) => f.name)
          .join('، ')})`
      : '- الكاميرا الحية: مغلقة حالياً';
  }

  const lines: string[] = ['- الكاميرا الحية: مفتوحة وتراقب المشهد الآن.'];
  if (knownFaces.length > 0) {
    lines.push(
      `- الأشخاص المسجلون للتعرف عليهم: ${knownFaces
        .slice(0, 12)
        .map((f) => (f.relation ? `${f.name} (${f.relation})` : f.name))
        .join('، ')}`
    );
  }
  if (latest) {
    const matched = latest.people.filter((p) => p.matched).map((p) => p.name);
    const unknownCount = latest.people.filter((p) => !p.matched).length;
    if (matched.length > 0) {
      lines.push(`- الأشخاص المعروفون الظاهرون أمام الكاميرا الآن: ${matched.join('، ')}`);
    } else if (unknownCount > 0) {
      lines.push(`- يوجد أمام الكاميرا الآن ${unknownCount} شخص غير مسجل بعد.`);
    } else {
      lines.push('- لم يُرصد أي وجه واضح في آخر لقطة.');
    }
    if (latest.objects.length > 0) {
      lines.push(`- الأشياء المرئية في المكان: ${latest.objects.join('، ')}`);
    }
    if (latest.sceneDescription) {
      lines.push(`- وصف آخر لقطة من الكاميرا: ${latest.sceneDescription}`);
    }
  }
  return lines.join('\n');
}

export function compressFacePhoto(
  dataUrl: string,
  maxDim = 320,
  quality = 0.78
): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('CANVAS_ERROR'));
          return;
        }
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        let encoded = canvas.toDataURL('image/jpeg', quality);
        if (encoded.length > 165_000) {
          encoded = canvas.toDataURL('image/jpeg', 0.58);
        }
        if (encoded.length > 175_000) {
          const smallCanvas = document.createElement('canvas');
          const s2 = Math.min(1, 220 / Math.max(img.width, img.height));
          smallCanvas.width = Math.max(1, Math.round(img.width * s2));
          smallCanvas.height = Math.max(1, Math.round(img.height * s2));
          smallCanvas.getContext('2d')?.drawImage(img, 0, 0, smallCanvas.width, smallCanvas.height);
          encoded = smallCanvas.toDataURL('image/jpeg', 0.55);
        }
        resolve(encoded);
      } catch (err) {
        reject(err);
      }
    };
    img.onerror = () => reject(new Error('INVALID_IMAGE'));
    img.src = dataUrl;
  });
}

export function buildVisionSystemPrompt(knownFaces: KnownFace[]): string {
  const namesList =
    knownFaces.length > 0
      ? knownFaces
          .slice(0, 6)
          .map((f, idx) => `الصورة المرجعية رقم ${idx + 1}: اسم الشخص "${f.name}"${f.relation ? ` (${f.relation})` : ''}`)
          .join('\n')
      : 'لا توجد وجوه مرجعية مسجلة حالياً.';

  return `أنت نظام الرؤية الحية والتعرف على الأوجه والأشياء للمساعد الذكي المصري "سعدون".
تستقبل الآن صوراً مرجعية لأشخاص مسجلين طوعاً (إن وجدت) ثم الصورة الأخيرة وهي اللقطة الحالية المباشرة من كاميرا الجهاز.

الأشخاص المرجعيون:
${namesList}

المطلوب منك بدقة:
1. قارن كل وجه ظاهر في اللقطة الأخيرة مع الصور المرجعية أعلاه.
   - إذا تطابق وجه مع أحد الأشخاص المرجعيين بثقة جيدة أو متوسطة، ضع اسمه الحقيقي بالضبط مع "matched": true.
   - إذا ظهر شخص لا يطابق أي صورة مرجعية، ضع "name": "شخص غير مسجل" مع "matched": false.
   - إذا لم يظهر أي شخص، اترك مصفوفة people فارغة [].
2. عدّد أهم الأشياء والعناصر المرئية في المكان (أثاث، أجهزة، أكواب، كتب، هواتف، نباتات، إضاءة، إلخ) في مصفوفة objects باللغة العربية الواضحة.
3. اكتب وصفاً طبيعياً وواضحاً ودقيقاً باللهجة المصرية لما تراه الآن في sceneDescription.
4. أجب مباشرة وبودّ على سؤال المستخدم في answer باللهجة المصرية (مثلاً لو سأل "أنا مين؟" وعرفت أنه أحمد، قل له: "أنت أحمد يا هندسة!"؛ ولو غير مسجل قل له بلطف: "أنا شايف شخص جديد لسه متسجلش عندي، اضغط حفظ وجه عشان أفتكرك دايماً!").
5. لا تخمّن أي معلومات حساسة أو صحية أو عمرية غير ظاهرة. أعد JSON صارم فقط بدون أي نص خارجه.`;
}
