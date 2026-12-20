/**
 * Generates a cryptographically strong 8-digit numeric room code (10000000 - 99999999).
 */
export function generateRoomCode8(): string {
  const min = 10_000_000;
  const span = 90_000_000;
  const g = globalThis as { crypto?: { getRandomValues?: (arr: Uint32Array) => Uint32Array } };
  if (g.crypto?.getRandomValues) {
    const arr = new Uint32Array(1);
    g.crypto.getRandomValues(arr);
    return String(min + (arr[0] % span));
  }
  return String(min + Math.floor(Math.random() * span));
}

/**
 * Formats an 8-digit room code nicely as XXXX-XXXX for display.
 */
export function formatRoomCode(code: string): string {
  const digits = code.replace(/\D/g, '').slice(0, 8);
  if (digits.length !== 8) return digits;
  return `${digits.slice(0, 4)}-${digits.slice(4)}`;
}

/**
 * Normalizes user input (spaces, dashes, Arabic numerals) to a strict 8-digit ASCII string or null.
 */
export function normalizeRoomCodeInput(raw: string): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const arabicDigits = '٠١٢٣٤٥٦٧٨٩';
  const normalized = raw
    .replace(/[٠-٩]/g, (ch) => String(arabicDigits.indexOf(ch)))
    .replace(/\D/g, '');
  return /^[0-9]{8}$/.test(normalized) ? normalized : null;
}

/**
 * Checks whether a group chat message should trigger an AI reply.
 */
export function shouldTriggerGroupAi(text: string, robotName: string, autoAi: boolean): boolean {
  const clean = text.trim();
  if (!clean) return false;
  if (autoAi) return true;

  const lower = clean.toLowerCase();
  const safeRobot = (robotName || 'سعدون').trim().toLowerCase();
  const triggers = ['@سعدون', '@ai', '@bot', '@روبوت', `@${safeRobot}`, 'يا سعدون', 'يا ذكاء'];
  if (safeRobot && safeRobot !== 'سعدون') {
    triggers.push(`يا ${safeRobot}`);
  }
  return triggers.some((t) => lower.includes(t));
}

export interface GroupContextMessageLike {
  role: 'user' | 'assistant' | 'system';
  senderName: string;
  text: string;
  attachmentKind?: 'image' | 'file';
  attachmentName?: string;
  attachmentText?: string;
}

/**
 * Builds a speaker-attributed context string for Gemini inside a group room,
 * including shared images and file excerpts so the synced AI reads everything.
 */
export function buildGroupConversationContext(
  messages: GroupContextMessageLike[],
  robotName: string,
  maxItems = 22
): string {
  const slice = messages.filter((m) => m.role !== 'system').slice(-maxItems);
  if (slice.length === 0) return 'لا توجد رسائل سابقة في الغرفة بعد.';
  return slice
    .map((m) => {
      const speaker = m.role === 'assistant' ? `${robotName} (الذكاء الاصطناعي)` : m.senderName || 'عضو';
      let line = `${speaker}: ${m.text.trim().slice(0, 450)}`;
      if (m.attachmentKind === 'image') {
        line += ` [أرفق صورة: ${m.attachmentName || 'image'}]`;
      } else if (m.attachmentKind === 'file') {
        line += ` [أرفق ملف: ${m.attachmentName || 'file'}]`;
        if (m.attachmentText?.trim()) {
          line += `\nمحتوى الملف (${m.attachmentName || 'file'}):\n${m.attachmentText.trim().slice(0, 1200)}`;
        }
      }
      return line;
    })
    .join('\n');
}

/**
 * Safely validates image/file data URLs to prevent active HTML/SVG/JS execution.
 */
export function isSafeAttachmentDataUrl(dataUrl: unknown, kind: 'image' | 'file'): boolean {
  if (typeof dataUrl !== 'string' || !dataUrl.startsWith('data:')) return false;
  if (kind === 'image') {
    return /^data:image\/(?:jpeg|jpg|png|webp|gif);base64,/i.test(dataUrl);
  }
  if (/^data:(?:text\/html|image\/svg\+xml|application\/xhtml\+xml|text\/javascript)/i.test(dataUrl)) {
    return false;
  }
  return /^data:(?:text\/plain|text\/csv|text\/markdown|application\/json|application\/pdf|application\/octet-stream)(?:;charset=[^;,]+)?;base64,/i.test(dataUrl);
}

/**
 * Formats byte count cleanly for Arabic UI display.
 */
export function formatAttachmentSize(bytes?: number): string {
  if (!bytes || !Number.isFinite(bytes) || bytes <= 0) return '';
  if (bytes < 1024) return `${Math.round(bytes)} بايت`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} ك.ب`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} م.ب`;
}

/**
 * Builds a shareable invite URL containing `?room=XXXXXXXX`.
 */
export function buildRoomInviteUrl(code: string, origin?: string): string {
  const cleanCode = normalizeRoomCodeInput(code);
  if (!cleanCode) return '';
  const base =
    origin || (typeof window !== 'undefined' && window.location?.origin ? window.location.origin : '');
  if (!base) return `?room=${cleanCode}`;
  return `${base.replace(/\/$/, '')}/?room=${cleanCode}`;
}

/**
 * Safely extracts an 8-digit room join code from URL search params.
 */
export function extractRoomCodeFromSearch(search: string): string | null {
  try {
    const params = new URLSearchParams(search);
    return normalizeRoomCodeInput(params.get('room') || '');
  } catch {
    return null;
  }
}
