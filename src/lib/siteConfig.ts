import type {
  FaceTheme,
  GlobalRobotSettings,
  PricingPlan,
  RobotAccessory,
  ThemeMode,
  VoiceOption,
} from '../types';
import {
  MAX_CODE_PATCHES,
  sanitizeAdminCss,
  sanitizeSiteCodePatch,
  type SiteCodeOperation,
  type SiteCodePatch,
} from './siteCodeStudio';

export interface SiteCustomButton {
  id: string;
  label: string;
  action: 'tab' | 'url' | 'prompt';
  target: string;
  placement: 'header' | 'hero' | 'chat' | 'footer';
  style: 'primary' | 'glass' | 'emerald' | 'amber';
}

export interface SiteCustomSection {
  id: string;
  title: string;
  body: string;
  badge?: string;
  linkLabel?: string;
  linkUrl?: string;
  placement: 'hero' | 'chat' | 'footer';
}

export interface AdminChangeLogEntry {
  id: string;
  summary: string;
  at: number;
}

export interface SiteOverrides {
  idleStatusText: string;
  talkButtonLabel: string;
  heroSubtitle: string;
  chatWelcomeTitle: string;
  chatWelcomeSubtitle: string;
  quickPrompts: string[];
  primaryAccentHex: string;
  bgColorHex: string;
  fontScale: number;
  buttonRadiusPx: number | null;
  cardBlurPx: number | null;
  defaultThemeMode: ThemeMode | '';
  defaultFaceTheme: FaceTheme | '';
  defaultCustomFaceColor: string;
  defaultAccessory: RobotAccessory | '';
  showCameraTab: boolean;
  showCodeTab: boolean;
  showHeroSubtitle: boolean;
  showQuickPrompts: boolean;
  globalMemoryNotes: string[];
  customSections: SiteCustomSection[];
  customButtons: SiteCustomButton[];
  customCss: string;
  customCssEnabled: boolean;
  codePatches: SiteCodePatch[];
  appNameUpdatedAt: number;
  changeLog: AdminChangeLogEntry[];
}

export const DEFAULT_SITE_OVERRIDES: SiteOverrides = {
  idleStatusText: '',
  talkButtonLabel: '',
  heroSubtitle: '',
  chatWelcomeTitle: '',
  chatWelcomeSubtitle: '',
  quickPrompts: [],
  primaryAccentHex: '',
  bgColorHex: '',
  fontScale: 1,
  buttonRadiusPx: null,
  cardBlurPx: null,
  defaultThemeMode: '',
  defaultFaceTheme: '',
  defaultCustomFaceColor: '',
  defaultAccessory: '',
  showCameraTab: true,
  showCodeTab: true,
  showHeroSubtitle: true,
  showQuickPrompts: true,
  globalMemoryNotes: [],
  customSections: [],
  customButtons: [],
  customCss: '',
  customCssEnabled: true,
  codePatches: [],
  appNameUpdatedAt: 0,
  changeLog: [],
};

const VALID_HEX = /^#[0-9a-fA-F]{6}$/;
const VALID_VOICES = new Set<VoiceOption>(['Puck', 'Kore', 'Charon', 'Zephyr', 'Fenrir']);
const VALID_THEMES = new Set<FaceTheme>(['ice', 'emerald', 'amber', 'violet']);
const VALID_ACCESSORIES = new Set<RobotAccessory>(['none', 'glasses', 'headset', 'halo', 'helmet', 'bowtie']);
const VALID_PLACEMENTS = new Set<SiteCustomSection['placement']>(['hero', 'chat', 'footer']);
const VALID_BUTTON_PLACEMENTS = new Set<SiteCustomButton['placement']>(['header', 'hero', 'chat', 'footer']);
const VALID_BUTTON_STYLES = new Set<SiteCustomButton['style']>(['primary', 'glass', 'emerald', 'amber']);
const VALID_BUTTON_TABS = new Set(['face', 'chat', 'rooms', 'guard', 'code', 'customize']);

function isSafeHttpUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function sanitizeHex(input: unknown): string {
  if (typeof input !== 'string') return '';
  const trimmed = input.trim();
  if (!trimmed || trimmed === 'reset' || trimmed === 'none') return '';
  return VALID_HEX.test(trimmed) ? trimmed.toUpperCase() : '';
}

export function parseSiteOverrides(rawJson?: string | null): SiteOverrides {
  if (!rawJson || typeof rawJson !== 'string') return { ...DEFAULT_SITE_OVERRIDES };
  try {
    const parsed = JSON.parse(rawJson) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object') return { ...DEFAULT_SITE_OVERRIDES };

    const quickPrompts = Array.isArray(parsed.quickPrompts)
      ? parsed.quickPrompts
          .map((item) => (typeof item === 'string' ? item.trim().slice(0, 120) : ''))
          .filter(Boolean)
          .slice(0, 8)
      : [];

    const globalMemoryNotes = Array.isArray(parsed.globalMemoryNotes)
      ? parsed.globalMemoryNotes
          .map((item) => (typeof item === 'string' ? item.trim().slice(0, 400) : ''))
          .filter(Boolean)
          .slice(0, 40)
      : [];

    const customSections: SiteCustomSection[] = Array.isArray(parsed.customSections)
      ? parsed.customSections
          .slice(0, 12)
          .map((s, idx): SiteCustomSection | null => {
            if (!s || typeof s !== 'object') return null;
            const rec = s as Record<string, unknown>;
            const title = typeof rec.title === 'string' ? rec.title.trim().slice(0, 80) : '';
            const body = typeof rec.body === 'string' ? rec.body.trim().slice(0, 600) : '';
            if (!title && !body) return null;
            const rawUrl = typeof rec.linkUrl === 'string' ? rec.linkUrl.trim().slice(0, 300) : '';
            const safeUrl = rawUrl && isSafeHttpUrl(rawUrl) ? rawUrl : undefined;
            const placement = VALID_PLACEMENTS.has(rec.placement as SiteCustomSection['placement'])
              ? (rec.placement as SiteCustomSection['placement'])
              : 'hero';
            return {
              id:
                typeof rec.id === 'string' && rec.id.trim()
                  ? rec.id.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 48)
                  : `sec_${idx + 1}`,
              title: title || 'قسم جديد',
              body,
              badge: typeof rec.badge === 'string' ? rec.badge.trim().slice(0, 32) || undefined : undefined,
              linkLabel:
                safeUrl && typeof rec.linkLabel === 'string'
                  ? rec.linkLabel.trim().slice(0, 40) || 'فتح الرابط'
                  : undefined,
              linkUrl: safeUrl,
              placement,
            };
          })
          .filter((x): x is SiteCustomSection => x !== null)
      : [];

    const changeLog: AdminChangeLogEntry[] = Array.isArray(parsed.changeLog)
      ? parsed.changeLog
          .slice(0, 20)
          .map((entry, idx): AdminChangeLogEntry | null => {
            if (!entry || typeof entry !== 'object') return null;
            const rec = entry as Record<string, unknown>;
            const summary = typeof rec.summary === 'string' ? rec.summary.trim().slice(0, 240) : '';
            if (!summary) return null;
            return {
              id: typeof rec.id === 'string' && rec.id ? rec.id.slice(0, 48) : `log_${idx}`,
              summary,
              at: typeof rec.at === 'number' && Number.isFinite(rec.at) ? rec.at : Date.now(),
            };
          })
          .filter((x): x is AdminChangeLogEntry => x !== null)
      : [];

    const customButtons: SiteCustomButton[] = Array.isArray(parsed.customButtons)
      ? parsed.customButtons
          .slice(0, 12)
          .map((b, idx): SiteCustomButton | null => {
            if (!b || typeof b !== 'object') return null;
            const rec = b as Record<string, unknown>;
            const label = typeof rec.label === 'string' ? rec.label.trim().slice(0, 40) : '';
            const rawTarget = typeof rec.target === 'string' ? rec.target.trim().slice(0, 300) : '';
            const action = rec.action === 'url' || rec.action === 'prompt' || rec.action === 'tab' ? rec.action : null;
            if (!label || !action || !rawTarget) return null;
            if (action === 'url' && !isSafeHttpUrl(rawTarget)) return null;
            if (action === 'tab' && !VALID_BUTTON_TABS.has(rawTarget)) return null;
            const placement = VALID_BUTTON_PLACEMENTS.has(rec.placement as SiteCustomButton['placement'])
              ? (rec.placement as SiteCustomButton['placement'])
              : 'hero';
            const style = VALID_BUTTON_STYLES.has(rec.style as SiteCustomButton['style'])
              ? (rec.style as SiteCustomButton['style'])
              : 'glass';
            return {
              id:
                typeof rec.id === 'string' && rec.id.trim()
                  ? rec.id.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 48)
                  : `btn_${idx + 1}`,
              label,
              action,
              target: rawTarget,
              placement,
              style,
            };
          })
          .filter((x): x is SiteCustomButton => x !== null)
      : [];

    const rawFontScale = Number(parsed.fontScale);
    const fontScale = Number.isFinite(rawFontScale)
      ? Math.max(0.85, Math.min(1.25, Number(rawFontScale.toFixed(2))))
      : 1;

    const rawRadius = parsed.buttonRadiusPx;
    const buttonRadiusPx =
      typeof rawRadius === 'number' && Number.isFinite(rawRadius)
        ? Math.max(4, Math.min(32, Math.round(rawRadius)))
        : null;

    const rawBlur = parsed.cardBlurPx;
    const cardBlurPx =
      typeof rawBlur === 'number' && Number.isFinite(rawBlur)
        ? Math.max(0, Math.min(48, Math.round(rawBlur)))
        : null;

    return {
      idleStatusText: typeof parsed.idleStatusText === 'string' ? parsed.idleStatusText.trim().slice(0, 120) : '',
      talkButtonLabel: typeof parsed.talkButtonLabel === 'string' ? parsed.talkButtonLabel.trim().slice(0, 60) : '',
      heroSubtitle: typeof parsed.heroSubtitle === 'string' ? parsed.heroSubtitle.trim().slice(0, 160) : '',
      chatWelcomeTitle: typeof parsed.chatWelcomeTitle === 'string' ? parsed.chatWelcomeTitle.trim().slice(0, 100) : '',
      chatWelcomeSubtitle:
        typeof parsed.chatWelcomeSubtitle === 'string' ? parsed.chatWelcomeSubtitle.trim().slice(0, 240) : '',
      quickPrompts,
      primaryAccentHex: sanitizeHex(parsed.primaryAccentHex),
      bgColorHex: sanitizeHex(parsed.bgColorHex),
      fontScale,
      buttonRadiusPx,
      cardBlurPx,
      defaultThemeMode:
        parsed.defaultThemeMode === 'dark' || parsed.defaultThemeMode === 'light'
          ? parsed.defaultThemeMode
          : '',
      defaultFaceTheme: VALID_THEMES.has(parsed.defaultFaceTheme as FaceTheme)
        ? (parsed.defaultFaceTheme as FaceTheme)
        : '',
      defaultCustomFaceColor: sanitizeHex(parsed.defaultCustomFaceColor),
      defaultAccessory: VALID_ACCESSORIES.has(parsed.defaultAccessory as RobotAccessory)
        ? (parsed.defaultAccessory as RobotAccessory)
        : '',
      showCameraTab: parsed.showCameraTab !== false,
      showCodeTab: parsed.showCodeTab !== false,
      showHeroSubtitle: parsed.showHeroSubtitle !== false,
      showQuickPrompts: parsed.showQuickPrompts !== false,
      globalMemoryNotes,
      customSections,
      customButtons,
      customCss: sanitizeAdminCss(parsed.customCss),
      customCssEnabled: parsed.customCssEnabled !== false,
      codePatches: Array.isArray(parsed.codePatches)
        ? parsed.codePatches
            .slice(0, MAX_CODE_PATCHES)
            .map((p, idx) => sanitizeSiteCodePatch(p, idx))
            .filter((x): x is SiteCodePatch => x !== null)
        : [],
      appNameUpdatedAt:
        typeof parsed.appNameUpdatedAt === 'number' && Number.isFinite(parsed.appNameUpdatedAt)
          ? parsed.appNameUpdatedAt
          : 0,
      changeLog,
    };
  } catch {
    return { ...DEFAULT_SITE_OVERRIDES };
  }
}

export function serializeSiteOverrides(overrides: SiteOverrides): string {
  const safe: SiteOverrides = {
    ...overrides,
    quickPrompts: overrides.quickPrompts.slice(0, 8).map((s) => s.slice(0, 120)),
    globalMemoryNotes: overrides.globalMemoryNotes.slice(0, 40).map((s) => s.slice(0, 400)),
    customSections: overrides.customSections.slice(0, 12),
    customButtons: overrides.customButtons.slice(0, 12),
    customCss: sanitizeAdminCss(overrides.customCss),
    customCssEnabled: overrides.customCssEnabled !== false,
    codePatches: overrides.codePatches.slice(0, MAX_CODE_PATCHES),
    changeLog: overrides.changeLog.slice(0, 20),
  };
  const encoded = JSON.stringify(safe);
  if (encoded.length <= 58000) return encoded;
  const trimmedLogs = JSON.stringify({ ...safe, changeLog: safe.changeLog.slice(0, 5) });
  if (trimmedLogs.length <= 58000) return trimmedLogs;
  const trimmedPatches = { ...safe, changeLog: safe.changeLog.slice(0, 5), codePatches: safe.codePatches.slice(0, 6) };
  const encodedTrimmed = JSON.stringify(trimmedPatches);
  if (encodedTrimmed.length <= 58000) return encodedTrimmed;
  return JSON.stringify({
    ...trimmedPatches,
    codePatches: trimmedPatches.codePatches.map((p) => ({ ...p, code: p.code.slice(0, 3000) })),
  }).slice(0, 58000);
}

/**
 * Authoritative robot/app name resolver:
 * Admin-set appName always takes precedence across UI, talk button, voice, and memory prompt.
 */
export function resolveEffectiveRobotName(
  globalAppName?: string | null,
  localRobotName?: string | null
): string {
  const adminName = typeof globalAppName === 'string' ? globalAppName.trim().slice(0, 40) : '';
  const localName = typeof localRobotName === 'string' ? localRobotName.trim().slice(0, 40) : '';
  if (adminName && adminName !== 'سعدون') return adminName;
  if (localName && localName !== 'سعدون') return localName;
  return adminName || localName || 'سعدون';
}

export function combineGlobalAndUserMemory(
  globalMemoryNotes: string[],
  userMemorySummary: string
): string {
  const parts: string[] = [];
  if (globalMemoryNotes.length > 0) {
    parts.push(
      `[ذاكرة عامة ثابتة يحددها مدير النظام — التزم بها دائماً مع الجميع]:\n${globalMemoryNotes
        .slice(0, 40)
        .map((n) => `- ${n}`)
        .join('\n')}`
    );
  }
  if (userMemorySummary.trim()) {
    parts.push(userMemorySummary.trim());
  }
  return parts.join('\n\n');
}

export interface AdminSiteEditPayload {
  appName?: string;
  globalSystemPrompt?: string;
  appendGlobalSystemPrompt?: string;
  addGlobalMemoryNote?: string;
  removeGlobalMemoryNote?: string;
  clearGlobalMemoryNotes?: boolean;
  announcement?: string;
  idleStatusText?: string;
  talkButtonLabel?: string;
  heroSubtitle?: string;
  chatWelcomeTitle?: string;
  chatWelcomeSubtitle?: string;
  quickPrompts?: string[];
  primaryAccentHex?: string;
  bgColorHex?: string;
  fontScale?: number;
  buttonRadiusPx?: number;
  cardBlurPx?: number;
  defaultVoice?: string;
  defaultThemeMode?: string;
  defaultFaceTheme?: string;
  defaultCustomFaceColor?: string;
  defaultAccessory?: string;
  searchEnabledByDefault?: boolean;
  maintenanceMode?: boolean;
  defaultDailyCredits?: number;
  vodafoneCashNumber?: string;
  showCameraTab?: boolean;
  showCodeTab?: boolean;
  showHeroSubtitle?: boolean;
  showQuickPrompts?: boolean;
  addCustomButton?: {
    id?: string;
    label: string;
    action: 'tab' | 'url' | 'prompt';
    target: string;
    placement?: 'header' | 'hero' | 'chat' | 'footer';
    style?: 'primary' | 'glass' | 'emerald' | 'amber';
  };
  removeCustomButtonLabel?: string;
  clearCustomButtons?: boolean;
  addCustomSection?: {
    id?: string;
    title: string;
    body: string;
    badge?: string;
    linkLabel?: string;
    linkUrl?: string;
    placement?: 'hero' | 'chat' | 'footer';
  };
  removeCustomSectionTitle?: string;
  clearCustomSections?: boolean;
  addOrUpdatePlan?: Partial<PricingPlan> & { name: string };
  removePlanName?: string;
  setCustomCss?: string;
  appendCustomCss?: string;
  clearCustomCss?: boolean;
  toggleCustomCss?: boolean;
  addOrUpdateCodePatch?: {
    id?: string;
    filePath: string;
    operation?: SiteCodeOperation;
    language?: string;
    title: string;
    description?: string;
    code: string;
  };
  codePatches?: Array<{
    id?: string;
    filePath: string;
    operation?: SiteCodeOperation;
    language?: string;
    title: string;
    description?: string;
    code: string;
  }>;
  removeCodePatchTitle?: string;
  clearCodePatches?: boolean;
  resetVisualOverrides?: boolean;
  summary?: string;
}

export function applyAdminSiteEditPatch(
  currentSettings: GlobalRobotSettings,
  payload: AdminSiteEditPayload,
  now = Date.now()
): {
  nextSettings: GlobalRobotSettings;
  nextOverrides: SiteOverrides;
  appliedChanges: string[];
} {
  const nextSettings: GlobalRobotSettings = {
    ...currentSettings,
    plans: Array.isArray(currentSettings.plans) ? currentSettings.plans.map((p) => ({ ...p })) : [],
  };
  const overrides = parseSiteOverrides(currentSettings.siteConfigJson);
  const nextOverrides: SiteOverrides = {
    ...overrides,
    quickPrompts: [...overrides.quickPrompts],
    globalMemoryNotes: [...overrides.globalMemoryNotes],
    customSections: overrides.customSections.map((s) => ({ ...s })),
    customButtons: overrides.customButtons.map((b) => ({ ...b })),
    codePatches: overrides.codePatches.map((p) => ({ ...p })),
    changeLog: [...overrides.changeLog],
  };
  const appliedChanges: string[] = [];

  if (payload.resetVisualOverrides) {
    nextOverrides.primaryAccentHex = '';
    nextOverrides.bgColorHex = '';
    nextOverrides.fontScale = 1;
    nextOverrides.buttonRadiusPx = null;
    nextOverrides.cardBlurPx = null;
    nextOverrides.defaultCustomFaceColor = '';
    nextOverrides.defaultFaceTheme = '';
    nextOverrides.defaultAccessory = '';
    nextOverrides.idleStatusText = '';
    nextOverrides.talkButtonLabel = '';
    nextOverrides.heroSubtitle = '';
    nextOverrides.chatWelcomeTitle = '';
    nextOverrides.chatWelcomeSubtitle = '';
    appliedChanges.push('إعادة ضبط الألوان والنصوص المخصصة للوضع الافتراضي');
  }

  if (typeof payload.appName === 'string' && payload.appName.trim()) {
    const clean = payload.appName.trim().slice(0, 40);
    nextSettings.appName = clean;
    nextOverrides.appNameUpdatedAt = now;
    appliedChanges.push(`تغيير اسم التطبيق والروبوت إلى «${clean}»`);
  }

  if (typeof payload.globalSystemPrompt === 'string') {
    nextSettings.globalSystemPrompt = payload.globalSystemPrompt.trim().slice(0, 4000);
    appliedChanges.push('تحديث البرومبت العام للذكاء الاصطناعي');
  }

  if (typeof payload.appendGlobalSystemPrompt === 'string' && payload.appendGlobalSystemPrompt.trim()) {
    const addition = payload.appendGlobalSystemPrompt.trim();
    const combined = nextSettings.globalSystemPrompt
      ? `${nextSettings.globalSystemPrompt}\n${addition}`
      : addition;
    nextSettings.globalSystemPrompt = combined.slice(0, 4000);
    appliedChanges.push(`إضافة توجيه جديد للبرومبت العام`);
  }

  if (payload.clearGlobalMemoryNotes) {
    nextOverrides.globalMemoryNotes = [];
    appliedChanges.push('مسح ملاحظات الذاكرة العامة');
  }

  if (typeof payload.addGlobalMemoryNote === 'string' && payload.addGlobalMemoryNote.trim()) {
    const note = payload.addGlobalMemoryNote.trim().slice(0, 400);
    if (!nextOverrides.globalMemoryNotes.includes(note)) {
      nextOverrides.globalMemoryNotes = [note, ...nextOverrides.globalMemoryNotes].slice(0, 40);
    }
    appliedChanges.push(`إضافة للذاكرة الدائمة العامة: «${note.slice(0, 60)}»`);
  }

  if (typeof payload.removeGlobalMemoryNote === 'string' && payload.removeGlobalMemoryNote.trim()) {
    const needle = payload.removeGlobalMemoryNote.trim().toLowerCase();
    const before = nextOverrides.globalMemoryNotes.length;
    nextOverrides.globalMemoryNotes = nextOverrides.globalMemoryNotes.filter(
      (n) => !n.toLowerCase().includes(needle)
    );
    if (nextOverrides.globalMemoryNotes.length < before) {
      appliedChanges.push(`حذف من الذاكرة العامة: «${payload.removeGlobalMemoryNote.trim().slice(0, 40)}»`);
    }
  }

  if (typeof payload.announcement === 'string') {
    nextSettings.announcement = payload.announcement.trim().slice(0, 300);
    appliedChanges.push(
      nextSettings.announcement
        ? `تحديث شريط الإشعارات: «${nextSettings.announcement.slice(0, 50)}»`
        : 'إخفاء شريط الإشعارات العلوي'
    );
  }

  if (typeof payload.idleStatusText === 'string') {
    nextOverrides.idleStatusText = payload.idleStatusText.trim().slice(0, 120);
    appliedChanges.push('تعديل نص الحالة أسفل الوجه');
  }

  if (typeof payload.talkButtonLabel === 'string') {
    nextOverrides.talkButtonLabel = payload.talkButtonLabel.trim().slice(0, 60);
    appliedChanges.push('تعديل نص زر التحدث المباشر');
  }

  if (typeof payload.heroSubtitle === 'string') {
    nextOverrides.heroSubtitle = payload.heroSubtitle.trim().slice(0, 160);
    appliedChanges.push('تعديل النص الفرعي في الرئيسية');
  }

  if (typeof payload.chatWelcomeTitle === 'string') {
    nextOverrides.chatWelcomeTitle = payload.chatWelcomeTitle.trim().slice(0, 100);
    appliedChanges.push('تعديل عنوان الترحيب في الدردشة');
  }

  if (typeof payload.chatWelcomeSubtitle === 'string') {
    nextOverrides.chatWelcomeSubtitle = payload.chatWelcomeSubtitle.trim().slice(0, 240);
    appliedChanges.push('تعديل وصف الترحيب في الدردشة');
  }

  if (Array.isArray(payload.quickPrompts)) {
    nextOverrides.quickPrompts = payload.quickPrompts
      .map((item) => String(item || '').trim().slice(0, 120))
      .filter(Boolean)
      .slice(0, 8);
    appliedChanges.push('تحديث أزرار الاقتراحات السريعة في الدردشة');
  }

  if (payload.primaryAccentHex !== undefined) {
    nextOverrides.primaryAccentHex = sanitizeHex(payload.primaryAccentHex);
    appliedChanges.push(
      nextOverrides.primaryAccentHex
        ? `تغيير اللون الرئيسي للموقع إلى ${nextOverrides.primaryAccentHex}`
        : 'إرجاع اللون الرئيسي للون الافتراضي'
    );
  }

  if (payload.bgColorHex !== undefined) {
    nextOverrides.bgColorHex = sanitizeHex(payload.bgColorHex);
    appliedChanges.push(
      nextOverrides.bgColorHex
        ? `تغيير لون خلفية الموقع إلى ${nextOverrides.bgColorHex}`
        : 'إرجاع لون الخلفية للافتراضي'
    );
  }

  if (typeof payload.fontScale === 'number' && Number.isFinite(payload.fontScale)) {
    nextOverrides.fontScale = Math.max(0.85, Math.min(1.25, Number(payload.fontScale.toFixed(2))));
    appliedChanges.push(`تعديل حجم الخط إلى ${Math.round(nextOverrides.fontScale * 100)}%`);
  }

  if (typeof payload.buttonRadiusPx === 'number' && Number.isFinite(payload.buttonRadiusPx)) {
    nextOverrides.buttonRadiusPx = Math.max(4, Math.min(32, Math.round(payload.buttonRadiusPx)));
    appliedChanges.push(`تعديل استدارة الأزرار إلى ${nextOverrides.buttonRadiusPx}px`);
  }

  if (typeof payload.cardBlurPx === 'number' && Number.isFinite(payload.cardBlurPx)) {
    nextOverrides.cardBlurPx = Math.max(0, Math.min(48, Math.round(payload.cardBlurPx)));
    appliedChanges.push(`تعديل ضبابية الزجاج إلى ${nextOverrides.cardBlurPx}px`);
  }

  if (payload.defaultVoice && VALID_VOICES.has(payload.defaultVoice as VoiceOption)) {
    nextSettings.defaultVoice = payload.defaultVoice as VoiceOption;
    appliedChanges.push(`تغيير الصوت الافتراضي إلى ${nextSettings.defaultVoice}`);
  }

  if (payload.defaultThemeMode === 'dark' || payload.defaultThemeMode === 'light') {
    nextOverrides.defaultThemeMode = payload.defaultThemeMode;
    appliedChanges.push(
      `ضبط المظهر الافتراضي على ${payload.defaultThemeMode === 'dark' ? 'الداكن' : 'الفاتح'}`
    );
  }

  if (payload.defaultFaceTheme && VALID_THEMES.has(payload.defaultFaceTheme as FaceTheme)) {
    nextOverrides.defaultFaceTheme = payload.defaultFaceTheme as FaceTheme;
    appliedChanges.push(`تغيير ثيم الوجه الافتراضي إلى ${payload.defaultFaceTheme}`);
  }

  if (payload.defaultCustomFaceColor !== undefined) {
    nextOverrides.defaultCustomFaceColor = sanitizeHex(payload.defaultCustomFaceColor);
    appliedChanges.push('تعديل لون إضاءة الوجه الافتراضي');
  }

  if (payload.defaultAccessory && VALID_ACCESSORIES.has(payload.defaultAccessory as RobotAccessory)) {
    nextOverrides.defaultAccessory = payload.defaultAccessory as RobotAccessory;
    appliedChanges.push(`تغيير الإكسسوار الافتراضي إلى ${payload.defaultAccessory}`);
  }

  if (typeof payload.searchEnabledByDefault === 'boolean') {
    nextSettings.searchEnabledByDefault = payload.searchEnabledByDefault;
    appliedChanges.push(payload.searchEnabledByDefault ? 'تفعيل البحث الحي افتراضياً' : 'تعطيل البحث الحي افتراضياً');
  }

  if (typeof payload.maintenanceMode === 'boolean') {
    nextSettings.maintenanceMode = payload.maintenanceMode;
    appliedChanges.push(payload.maintenanceMode ? 'تفعيل وضع الصيانة' : 'إلغاء وضع الصيانة');
  }

  if (typeof payload.defaultDailyCredits === 'number' && Number.isFinite(payload.defaultDailyCredits)) {
    nextSettings.defaultDailyCredits = Math.max(0, Math.min(100000, Math.round(payload.defaultDailyCredits)));
    appliedChanges.push(`تحديد الرصيد اليومي الافتراضي على ${nextSettings.defaultDailyCredits} نقطة`);
  }

  if (typeof payload.vodafoneCashNumber === 'string' && payload.vodafoneCashNumber.trim()) {
    nextSettings.vodafoneCashNumber = payload.vodafoneCashNumber.trim().slice(0, 32);
    appliedChanges.push(`تحديث رقم فودافون كاش إلى ${nextSettings.vodafoneCashNumber}`);
  }

  if (typeof payload.showCameraTab === 'boolean') {
    nextOverrides.showCameraTab = payload.showCameraTab;
    appliedChanges.push(payload.showCameraTab ? 'إظهار تبويب الكاميرا' : 'إخفاء تبويب الكاميرا');
  }

  if (typeof payload.showCodeTab === 'boolean') {
    nextOverrides.showCodeTab = payload.showCodeTab;
    appliedChanges.push(payload.showCodeTab ? 'إظهار تبويب الأكواد' : 'إخفاء تبويب الأكواد');
  }

  if (typeof payload.showHeroSubtitle === 'boolean') {
    nextOverrides.showHeroSubtitle = payload.showHeroSubtitle;
    appliedChanges.push(payload.showHeroSubtitle ? 'إظهار الوصف في الرئيسية' : 'إخفاء الوصف في الرئيسية');
  }

  if (typeof payload.showQuickPrompts === 'boolean') {
    nextOverrides.showQuickPrompts = payload.showQuickPrompts;
    appliedChanges.push(payload.showQuickPrompts ? 'إظهار الاقتراحات السريعة' : 'إخفاء الاقتراحات السريعة');
  }

  if (payload.clearCustomSections) {
    nextOverrides.customSections = [];
    appliedChanges.push('حذف جميع الأقسام المخصصة');
  }

  if (payload.addCustomSection && (payload.addCustomSection.title || payload.addCustomSection.body)) {
    const raw = payload.addCustomSection;
    const rawUrl = typeof raw.linkUrl === 'string' ? raw.linkUrl.trim().slice(0, 300) : '';
    const safeUrl = rawUrl && isSafeHttpUrl(rawUrl) ? rawUrl : undefined;
    const placement = VALID_PLACEMENTS.has(raw.placement as SiteCustomSection['placement'])
      ? (raw.placement as SiteCustomSection['placement'])
      : 'hero';
    const section: SiteCustomSection = {
      id: raw.id?.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 48) || `sec_${now}`,
      title: String(raw.title || 'قسم مخصص').trim().slice(0, 80),
      body: String(raw.body || '').trim().slice(0, 600),
      badge: raw.badge ? String(raw.badge).trim().slice(0, 32) : undefined,
      linkLabel: safeUrl ? String(raw.linkLabel || 'فتح الرابط').trim().slice(0, 40) : undefined,
      linkUrl: safeUrl,
      placement,
    };
    const existingIdx = nextOverrides.customSections.findIndex(
      (s) => s.id === section.id || s.title.toLowerCase() === section.title.toLowerCase()
    );
    if (existingIdx >= 0) {
      nextOverrides.customSections[existingIdx] = section;
      appliedChanges.push(`تحديث القسم المخصص «${section.title}»`);
    } else {
      nextOverrides.customSections = [section, ...nextOverrides.customSections].slice(0, 12);
      appliedChanges.push(`إضافة قسم جديد للموقع «${section.title}»`);
    }
  }

  if (typeof payload.removeCustomSectionTitle === 'string' && payload.removeCustomSectionTitle.trim()) {
    const needle = payload.removeCustomSectionTitle.trim().toLowerCase();
    const before = nextOverrides.customSections.length;
    nextOverrides.customSections = nextOverrides.customSections.filter(
      (s) => !s.title.toLowerCase().includes(needle) && s.id.toLowerCase() !== needle
    );
    if (nextOverrides.customSections.length < before) {
      appliedChanges.push(`حذف القسم «${payload.removeCustomSectionTitle.trim()}»`);
    }
  }

  if (payload.addOrUpdatePlan && payload.addOrUpdatePlan.name) {
    const raw = payload.addOrUpdatePlan;
    const planName = String(raw.name).trim().slice(0, 60);
    const existingIdx = nextSettings.plans.findIndex(
      (p) => p.name.toLowerCase() === planName.toLowerCase() || (raw.id && p.id === raw.id)
    );
    if (existingIdx >= 0) {
      const prev = nextSettings.plans[existingIdx];
      nextSettings.plans[existingIdx] = {
        ...prev,
        name: planName,
        priceEgp: typeof raw.priceEgp === 'number' ? Math.max(0, raw.priceEgp) : prev.priceEgp,
        credits: typeof raw.credits === 'number' ? Math.max(0, Math.round(raw.credits)) : prev.credits,
        dailyLimit: typeof raw.dailyLimit === 'number' ? Math.max(0, Math.round(raw.dailyLimit)) : prev.dailyLimit,
        description: typeof raw.description === 'string' ? raw.description.slice(0, 180) : prev.description,
      };
      appliedChanges.push(`تعديل باقة «${planName}»`);
    } else if (nextSettings.plans.length < 12) {
      nextSettings.plans.push({
        id: (raw.id || `plan_${now}`).replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 48),
        name: planName,
        priceEgp: Math.max(0, Number(raw.priceEgp) || 0),
        credits: Math.max(0, Math.round(Number(raw.credits) || 0)),
        dailyLimit: Math.max(0, Math.round(Number(raw.dailyLimit) || 0)),
        description: String(raw.description || '').slice(0, 180),
      });
      appliedChanges.push(`إضافة باقة جديدة «${planName}»`);
    }
  }

  if (typeof payload.removePlanName === 'string' && payload.removePlanName.trim()) {
    const needle = payload.removePlanName.trim().toLowerCase();
    const before = nextSettings.plans.length;
    nextSettings.plans = nextSettings.plans.filter((p) => !p.name.toLowerCase().includes(needle));
    if (nextSettings.plans.length < before) {
      appliedChanges.push(`حذف باقة «${payload.removePlanName.trim()}»`);
    }
  }

  if (payload.clearCustomButtons) {
    nextOverrides.customButtons = [];
    appliedChanges.push('حذف جميع الأزرار المخصصة');
  }

  if (payload.addCustomButton && payload.addCustomButton.label && payload.addCustomButton.target) {
    const raw = payload.addCustomButton;
    const label = String(raw.label).trim().slice(0, 40);
    const rawTarget = String(raw.target).trim().slice(0, 300);
    const action = raw.action === 'url' || raw.action === 'prompt' || raw.action === 'tab' ? raw.action : null;
    const isValid =
      Boolean(label && action && rawTarget) &&
      (action !== 'url' || isSafeHttpUrl(rawTarget)) &&
      (action !== 'tab' || VALID_BUTTON_TABS.has(rawTarget));
    if (isValid && action) {
      const btn: SiteCustomButton = {
        id: raw.id?.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 48) || `btn_${now}`,
        label,
        action,
        target: rawTarget,
        placement: VALID_BUTTON_PLACEMENTS.has(raw.placement as SiteCustomButton['placement'])
          ? (raw.placement as SiteCustomButton['placement'])
          : 'hero',
        style: VALID_BUTTON_STYLES.has(raw.style as SiteCustomButton['style'])
          ? (raw.style as SiteCustomButton['style'])
          : 'glass',
      };
      const existingIdx = nextOverrides.customButtons.findIndex(
        (b) => b.id === btn.id || b.label.toLowerCase() === btn.label.toLowerCase()
      );
      if (existingIdx >= 0) {
        nextOverrides.customButtons[existingIdx] = btn;
        appliedChanges.push(`تحديث الزر المخصص «${btn.label}»`);
      } else {
        nextOverrides.customButtons = [...nextOverrides.customButtons, btn].slice(0, 12);
        appliedChanges.push(`إضافة زر جديد «${btn.label}» في ${btn.placement}`);
      }
    }
  }

  if (typeof payload.removeCustomButtonLabel === 'string' && payload.removeCustomButtonLabel.trim()) {
    const needle = payload.removeCustomButtonLabel.trim().toLowerCase();
    const before = nextOverrides.customButtons.length;
    nextOverrides.customButtons = nextOverrides.customButtons.filter(
      (b) => !b.label.toLowerCase().includes(needle) && b.id.toLowerCase() !== needle
    );
    if (nextOverrides.customButtons.length < before) {
      appliedChanges.push(`حذف الزر «${payload.removeCustomButtonLabel.trim()}»`);
    }
  }

  if (payload.clearCustomCss) {
    nextOverrides.customCss = '';
    appliedChanges.push('حذف جميع قواعد CSS المخصصة الحية');
  }

  if (typeof payload.setCustomCss === 'string') {
    nextOverrides.customCss = sanitizeAdminCss(payload.setCustomCss);
    nextOverrides.customCssEnabled = true;
    appliedChanges.push(
      nextOverrides.customCss ? 'تحديث وتفعيل كود CSS الحي على الموقع' : 'مسح كود CSS الحي'
    );
  }

  if (typeof payload.appendCustomCss === 'string' && payload.appendCustomCss.trim()) {
    const addition = sanitizeAdminCss(payload.appendCustomCss);
    if (addition) {
      nextOverrides.customCss = sanitizeAdminCss(
        nextOverrides.customCss ? `${nextOverrides.customCss}\n\n${addition}` : addition
      );
      nextOverrides.customCssEnabled = true;
      appliedChanges.push('إضافة قواعد CSS جديدة حية إلى الموقع');
    }
  }

  if (typeof payload.toggleCustomCss === 'boolean') {
    nextOverrides.customCssEnabled = payload.toggleCustomCss;
    appliedChanges.push(payload.toggleCustomCss ? 'تفعيل CSS الحي' : 'إيقاف CSS الحي مؤقتاً');
  }

  if (payload.clearCodePatches) {
    nextOverrides.codePatches = [];
    appliedChanges.push('حذف جميع باتشات ملفات الموقع');
  }

  const incomingPatches = [
    ...(payload.addOrUpdateCodePatch ? [payload.addOrUpdateCodePatch] : []),
    ...(Array.isArray(payload.codePatches) ? payload.codePatches.slice(0, MAX_CODE_PATCHES) : []),
  ];

  if (incomingPatches.length > 0) {
    incomingPatches.forEach((rawPatch, batchIdx) => {
      if (!rawPatch || (!rawPatch.title && !rawPatch.code)) return;
      const cleanPatch = sanitizeSiteCodePatch(
        {
          ...rawPatch,
          id: rawPatch.id || `patch_${now}_${batchIdx}`,
          updatedAt: now,
          enabled: true,
        },
        nextOverrides.codePatches.length + batchIdx
      );
      if (!cleanPatch) return;
      const existingIdx = nextOverrides.codePatches.findIndex(
        (p) =>
          p.id === cleanPatch.id ||
          (p.filePath === cleanPatch.filePath && p.title.toLowerCase() === cleanPatch.title.toLowerCase())
      );
      if (existingIdx >= 0) {
        nextOverrides.codePatches[existingIdx] = cleanPatch;
        appliedChanges.push(`تحديث باتش الكود للملف ${cleanPatch.filePath}`);
      } else {
        nextOverrides.codePatches = [cleanPatch, ...nextOverrides.codePatches].slice(0, MAX_CODE_PATCHES);
        appliedChanges.push(`توليد باتش كود للملف ${cleanPatch.filePath}`);
      }
    });
  }

  if (typeof payload.removeCodePatchTitle === 'string' && payload.removeCodePatchTitle.trim()) {
    const needle = payload.removeCodePatchTitle.trim().toLowerCase();
    const before = nextOverrides.codePatches.length;
    nextOverrides.codePatches = nextOverrides.codePatches.filter(
      (p) =>
        !p.title.toLowerCase().includes(needle) &&
        !p.filePath.toLowerCase().includes(needle) &&
        p.id.toLowerCase() !== needle
    );
    if (nextOverrides.codePatches.length < before) {
      appliedChanges.push(`حذف باتش الكود «${payload.removeCodePatchTitle.trim()}»`);
    }
  }

  const summaryText = (payload.summary?.trim() || appliedChanges.join(' • ') || 'تعديل إعدادات الموقع').slice(0, 240);
  if (appliedChanges.length > 0) {
    nextOverrides.changeLog = [
      { id: `log_${now}`, summary: summaryText, at: now },
      ...nextOverrides.changeLog,
    ].slice(0, 20);
  }

  nextSettings.siteConfigJson = serializeSiteOverrides(nextOverrides);
  return { nextSettings, nextOverrides, appliedChanges };
}

/**
 * Validates and repairs corrupted or unsafe GlobalRobotSettings / siteConfigJson fields automatically.
 */
export function diagnoseAndRepairSiteConfig(settings: GlobalRobotSettings): {
  repairedSettings: GlobalRobotSettings;
  issuesFound: string[];
  repairsApplied: string[];
} {
  const issuesFound: string[] = [];
  const repairsApplied: string[] = [];
  const repaired: GlobalRobotSettings = {
    ...settings,
    plans: Array.isArray(settings.plans) ? settings.plans.map((p) => ({ ...p })) : [],
  };

  if (!repaired.appName || !repaired.appName.trim()) {
    issuesFound.push('اسم التطبيق فارغ');
    repaired.appName = 'سعدون';
    repairsApplied.push('إرجاع اسم التطبيق الافتراضي «سعدون»');
  }

  if (!VALID_VOICES.has(repaired.defaultVoice)) {
    issuesFound.push(`صوت افتراضي غير صالح (${String(repaired.defaultVoice)})`);
    repaired.defaultVoice = 'Puck';
    repairsApplied.push('ضبط الصوت الافتراضي على Puck');
  }

  if (!Number.isFinite(repaired.defaultDailyCredits) || repaired.defaultDailyCredits < 0 || repaired.defaultDailyCredits > 100000) {
    issuesFound.push(`الرصيد اليومي خارج النطاق المسموح (${String(repaired.defaultDailyCredits)})`);
    repaired.defaultDailyCredits = 15;
    repairsApplied.push('تصحيح الرصيد اليومي الافتراضي إلى 15');
  }

  // Repair malformed pricing plans (empty names or negative/NaN numbers)
  let plansFixed = false;
  repaired.plans = repaired.plans.map((p, idx) => {
    const cleanName = typeof p.name === 'string' && p.name.trim() ? p.name.trim().slice(0, 60) : `باقة ${idx + 1}`;
    const cleanPrice = Number.isFinite(p.priceEgp) && p.priceEgp >= 0 ? p.priceEgp : 0;
    const cleanCredits = Number.isFinite(p.credits) && p.credits >= 0 ? Math.round(p.credits) : 0;
    const cleanDaily = Number.isFinite(p.dailyLimit) && p.dailyLimit >= 0 ? Math.round(p.dailyLimit) : 15;
    if (cleanName !== p.name || cleanPrice !== p.priceEgp || cleanCredits !== p.credits || cleanDaily !== p.dailyLimit) {
      plansFixed = true;
    }
    return {
      ...p,
      name: cleanName,
      priceEgp: cleanPrice,
      credits: cleanCredits,
      dailyLimit: cleanDaily,
    };
  });
  if (plansFixed) {
    issuesFound.push('قيم غير صالحة في باقات الشحن (أسعار أو نقاط سالبة/فارغة)');
    repairsApplied.push('تصحيح بيانات باقات الشحن تلقائياً');
  }

  if (settings.siteConfigJson && typeof settings.siteConfigJson === 'string') {
    try {
      const raw = JSON.parse(settings.siteConfigJson) as Record<string, unknown>;
      if (!raw || typeof raw !== 'object') throw new Error('not object');

      if (raw.primaryAccentHex && !sanitizeHex(raw.primaryAccentHex)) {
        issuesFound.push('لون رئيسي (primaryAccentHex) غير صالح');
        repairsApplied.push('إزالة اللون الرئيسي التالف');
      }
      if (raw.bgColorHex && !sanitizeHex(raw.bgColorHex)) {
        issuesFound.push('لون خلفية (bgColorHex) غير صالح');
        repairsApplied.push('إزالة لون الخلفية التالف');
      }
      if (Array.isArray(raw.customSections)) {
        const unsafeCount = raw.customSections.filter(
          (s) => s && typeof s === 'object' && typeof (s as Record<string, unknown>).linkUrl === 'string' && !isSafeHttpUrl(String((s as Record<string, unknown>).linkUrl))
        ).length;
        if (unsafeCount > 0) {
          issuesFound.push(`وُجد ${unsafeCount} رابط غير آمن داخل الأقسام المخصصة`);
          repairsApplied.push('حذف الروابط غير الآمنة تلقائياً');
        }
      }
      if (Array.isArray(raw.customButtons)) {
        const unsafeBtns = raw.customButtons.filter((b) => {
          if (!b || typeof b !== 'object') return true;
          const rec = b as Record<string, unknown>;
          return rec.action === 'url' && typeof rec.target === 'string' && !isSafeHttpUrl(rec.target);
        }).length;
        if (unsafeBtns > 0) {
          issuesFound.push(`وُجد ${unsafeBtns} زر مخصص غير صالح أو برابط غير آمن`);
          repairsApplied.push('تصفية الأزرار غير الآمنة تلقائياً');
        }
      }
      if (typeof raw.customCss === 'string' && raw.customCss !== sanitizeAdminCss(raw.customCss)) {
        issuesFound.push('وُجدت قواعد غير آمنة أو زائدة في CSS الحي');
        repairsApplied.push('تنقية كود CSS الحي تلقائياً');
      }
    } catch {
      issuesFound.push('بيانات siteConfigJson تالفة وغير قابلة للقراءة كـ JSON');
      repairsApplied.push('إعادة بناء siteConfigJson بهيكل سليم');
    }
  }

  repaired.siteConfigJson = serializeSiteOverrides(parseSiteOverrides(repaired.siteConfigJson));
  return { repairedSettings: repaired, issuesFound, repairsApplied };
}
