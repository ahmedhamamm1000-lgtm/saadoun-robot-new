import type {
  FaceTheme,
  GlobalRobotSettings,
  PricingPlan,
  RobotAccessory,
  ThemeMode,
  VoiceOption,
} from '../types';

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
  appNameUpdatedAt: 0,
  changeLog: [],
};

const VALID_HEX = /^#[0-9a-fA-F]{6}$/;
const VALID_VOICES = new Set<VoiceOption>(['Puck', 'Kore', 'Charon', 'Zephyr', 'Fenrir']);
const VALID_THEMES = new Set<FaceTheme>(['ice', 'emerald', 'amber', 'violet']);
const VALID_ACCESSORIES = new Set<RobotAccessory>(['none', 'glasses', 'headset', 'halo', 'helmet', 'bowtie']);
const VALID_PLACEMENTS = new Set<SiteCustomSection['placement']>(['hero', 'chat', 'footer']);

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

    const rawFontScale = Number(parsed.fontScale);
    const fontScale = Number.isFinite(rawFontScale)
      ? Math.max(0.85, Math.min(1.25, Number(rawFontScale.toFixed(2))))
      : 1;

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
    changeLog: overrides.changeLog.slice(0, 20),
  };
  const encoded = JSON.stringify(safe);
  if (encoded.length <= 58000) return encoded;
  // Trim changelog first if ever close to Firestore bound
  return JSON.stringify({ ...safe, changeLog: safe.changeLog.slice(0, 5) }).slice(0, 58000);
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
    changeLog: [...overrides.changeLog],
  };
  const appliedChanges: string[] = [];

  if (payload.resetVisualOverrides) {
    nextOverrides.primaryAccentHex = '';
    nextOverrides.bgColorHex = '';
    nextOverrides.fontScale = 1;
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
