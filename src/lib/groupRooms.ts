export interface GroupContextMessageLike {
  role: 'user' | 'assistant' | 'system';
  senderName: string;
  text: string;
}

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

/**
 * Builds a speaker-attributed context string for Gemini inside a group room.
 */
export function buildGroupConversationContext(
  messages: GroupContextMessageLike[],
  robotName: string,
  maxItems = 18
): string {
  const slice = messages.filter((m) => m.role !== 'system').slice(-maxItems);
  if (slice.length === 0) return 'لا توجد رسائل سابقة في الغرفة بعد.';
  return slice
    .map((m) => {
      const speaker = m.role === 'assistant' ? `${robotName} (الذكاء الاصطناعي)` : m.senderName || 'عضو';
      return `${speaker}: ${m.text.trim().slice(0, 400)}`;
    })
    .join('\n');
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
