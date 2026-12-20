import { AuditLogRecord, UserFeatureFlags, UserProfileRecord } from '../../types';

export type UserStatusFilter = 'all' | 'active' | 'banned' | 'out_of_credits' | 'expiring';
export type UserPlanFilter = 'all' | 'free' | 'pro' | 'founder';
export type UserSortKey = 'remaining_desc' | 'remaining_asc' | 'created_desc' | 'created_asc' | 'name_asc';

export const DEFAULT_FEATURE_FLAGS: Required<UserFeatureFlags> = {
  liveVoice: true,
  imageGen: true,
  webSearch: true,
  guardCamera: true,
  codeEditor: true,
};

export function todayIsoDate(): string {
  return new Date().toISOString().slice(0, 10);
}

export function timestampToMs(val: unknown): number {
  if (!val) return 0;
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (typeof val === 'string') {
    const parsed = Date.parse(val);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  if (typeof val === 'object' && val !== null) {
    const maybe = val as { toMillis?: () => number; toDate?: () => Date; seconds?: number };
    if (typeof maybe.toMillis === 'function') return maybe.toMillis();
    if (typeof maybe.toDate === 'function') return maybe.toDate().getTime();
    if (typeof maybe.seconds === 'number') return maybe.seconds * 1000;
  }
  return 0;
}

export function formatDateAr(val: unknown): string {
  const ms = timestampToMs(val);
  if (!ms) return '—';
  return new Date(ms).toLocaleString('ar-EG', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function isUserBanActive(u: Pick<UserProfileRecord, 'isBanned' | 'banUntil'>, nowMs = Date.now()): boolean {
  if (!u.isBanned) return false;
  if (!u.banUntil || !u.banUntil.trim()) return true;
  const expiry = Date.parse(u.banUntil);
  if (!Number.isFinite(expiry)) return true;
  return expiry > nowMs;
}

export function isPlanExpiringSoon(
  u: Pick<UserProfileRecord, 'plan' | 'planExpiresAt'>,
  withinDays = 7,
  nowMs = Date.now()
): boolean {
  if (!u.plan || u.plan === 'free' || !u.planExpiresAt) return false;
  const expiry = Date.parse(u.planExpiresAt);
  if (!Number.isFinite(expiry)) return false;
  const diff = expiry - nowMs;
  return diff <= withinDays * 24 * 60 * 60 * 1000;
}

export function isPlanExpired(
  u: Pick<UserProfileRecord, 'plan' | 'planExpiresAt'>,
  nowMs = Date.now()
): boolean {
  if (!u.plan || u.plan === 'free' || !u.planExpiresAt) return false;
  const expiry = Date.parse(u.planExpiresAt);
  if (!Number.isFinite(expiry)) return false;
  return expiry <= nowMs;
}

export function getEffectiveCredits(
  u: UserProfileRecord,
  defaultDailyCredits: number,
  today = todayIsoDate()
): { limit: number; used: number; bonus: number; remaining: number } {
  const limit =
    typeof u.dailyCreditsLimit === 'number' ? Math.max(0, u.dailyCreditsLimit) : Math.max(0, defaultDailyCredits);
  const used = u.lastCreditDate === today ? Math.max(0, Number(u.dailyCreditsUsed || 0)) : 0;
  const bonus = Math.max(0, Number(u.bonusCredits || 0));
  const remaining = Math.max(0, limit - used) + bonus;
  return { limit, used, bonus, remaining };
}

export function resolveUserFeatureFlags(flags?: UserFeatureFlags | null): Required<UserFeatureFlags> {
  return {
    liveVoice: flags?.liveVoice !== false,
    imageGen: flags?.imageGen !== false,
    webSearch: flags?.webSearch !== false,
    guardCamera: flags?.guardCamera !== false,
    codeEditor: flags?.codeEditor !== false,
  };
}

export function filterAndSortUsers(
  users: UserProfileRecord[],
  opts: {
    search: string;
    planFilter: UserPlanFilter;
    statusFilter: UserStatusFilter;
    sortKey: UserSortKey;
    defaultDailyCredits: number;
    emailsByUid?: Record<string, string>;
    nowMs?: number;
  }
): UserProfileRecord[] {
  const nowMs = opts.nowMs ?? Date.now();
  const q = opts.search.trim().toLowerCase().replace(/^@/, '');
  const filtered = users.filter((u) => {
    if (opts.planFilter !== 'all' && (u.plan || 'free') !== opts.planFilter) {
      return false;
    }
    const banned = isUserBanActive(u, nowMs);
    const credits = getEffectiveCredits(u, opts.defaultDailyCredits);
    const outOfCredits = u.role !== 'admin' && credits.remaining <= 0;
    const expiring = isPlanExpiringSoon(u, 7, nowMs);

    if (opts.statusFilter === 'banned' && !banned) return false;
    if (opts.statusFilter === 'active' && (banned || outOfCredits)) return false;
    if (opts.statusFilter === 'out_of_credits' && !outOfCredits) return false;
    if (opts.statusFilter === 'expiring' && !expiring) return false;

    if (q) {
      const email = (opts.emailsByUid?.[u.uid] || '').toLowerCase();
      const hay = [
        u.displayName || '',
        u.username || '',
        u.uid || '',
        u.robotName || '',
        email,
      ]
        .join(' ')
        .toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  const sorted = [...filtered].sort((a, b) => {
    switch (opts.sortKey) {
      case 'remaining_desc':
        return (
          getEffectiveCredits(b, opts.defaultDailyCredits).remaining -
          getEffectiveCredits(a, opts.defaultDailyCredits).remaining
        );
      case 'remaining_asc':
        return (
          getEffectiveCredits(a, opts.defaultDailyCredits).remaining -
          getEffectiveCredits(b, opts.defaultDailyCredits).remaining
        );
      case 'created_asc':
        return timestampToMs(a.createdAt) - timestampToMs(b.createdAt);
      case 'name_asc':
        return (a.displayName || '').localeCompare(b.displayName || '', 'ar');
      case 'created_desc':
      default:
        return timestampToMs(b.createdAt) - timestampToMs(a.createdAt);
    }
  });
  return sorted;
}

/**
 * Prevents spreadsheet formula injection (CWE-1236) when exporting CSV.
 */
export function escapeCsvCell(value: unknown): string {
  const raw = value === null || value === undefined ? '' : String(value);
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  const escaped = safe.replace(/"/g, '""');
  return `"${escaped}"`;
}

export function buildUsersCsv(
  users: UserProfileRecord[],
  defaultDailyCredits: number,
  emailsByUid: Record<string, string> = {}
): string {
  const headers = [
    'UID',
    'الاسم',
    'اسم المستخدم',
    'البريد الإلكتروني',
    'الدور',
    'الباقة',
    'انتهاء الباقة',
    'الحالة',
    'سبب الحظر',
    'انتهاء الحظر',
    'الحد اليومي',
    'مستخدم اليوم',
    'رصيد إضافي',
    'المتبقي',
    'اسم الروبوت',
    'الصوت',
    'الإكسسوارات',
    'تاريخ التسجيل',
  ];
  const rows = users.map((u) => {
    const c = getEffectiveCredits(u, defaultDailyCredits);
    const banned = isUserBanActive(u);
    const acc = Array.isArray(u.accessories) && u.accessories.length > 0 ? u.accessories.join('|') : u.accessory || 'none';
    return [
      u.uid,
      u.displayName || '',
      u.username ? `@${u.username}` : '',
      emailsByUid[u.uid] || '',
      u.role || 'user',
      u.plan || 'free',
      u.planExpiresAt || '',
      banned ? 'محظور' : 'نشط',
      u.banReason || '',
      u.banUntil || '',
      c.limit,
      c.used,
      c.bonus,
      u.role === 'admin' ? 'غير محدود' : c.remaining,
      u.robotName || '',
      u.voice || '',
      acc,
      timestampToMs(u.createdAt) ? new Date(timestampToMs(u.createdAt)).toISOString() : '',
    ]
      .map(escapeCsvCell)
      .join(',');
  });
  return '\uFEFF' + [headers.map(escapeCsvCell).join(','), ...rows].join('\n');
}

export function buildUsersJson(
  users: UserProfileRecord[],
  defaultDailyCredits: number,
  emailsByUid: Record<string, string> = {}
): string {
  const payload = users.map((u) => {
    const c = getEffectiveCredits(u, defaultDailyCredits);
    return {
      uid: u.uid,
      displayName: u.displayName,
      username: u.username || '',
      email: emailsByUid[u.uid] || '',
      role: u.role || 'user',
      plan: u.plan || 'free',
      planExpiresAt: u.planExpiresAt || '',
      isBanned: isUserBanActive(u),
      banReason: u.banReason || '',
      banUntil: u.banUntil || '',
      robotName: u.robotName,
      voice: u.voice,
      accessory: u.accessory,
      accessories: u.accessories || [],
      credits: c,
      featureFlags: resolveUserFeatureFlags(u.featureFlags),
      adminNotice: u.adminNotice || '',
      createdAt: timestampToMs(u.createdAt) ? new Date(timestampToMs(u.createdAt)).toISOString() : null,
      updatedAt: timestampToMs(u.updatedAt) ? new Date(timestampToMs(u.updatedAt)).toISOString() : null,
    };
  });
  return JSON.stringify(payload, null, 2);
}

export function triggerFileDownload(filename: string, content: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function formatAuditActionArabic(action: AuditLogRecord['action']): string {
  const map: Record<AuditLogRecord['action'], string> = {
    user_edit: 'تعديل بيانات مستخدم',
    user_ban: 'حظر مستخدم',
    user_unban: 'فك حظر مستخدم',
    user_delete: 'حذف مستخدم نهائياً',
    credits_update: 'تعديل رصيد',
    plan_change: 'تغيير الباقة',
    feature_flags: 'تعديل صلاحيات المميزات',
    bulk_action: 'إجراء جماعي',
    role_change: 'منح / سحب صلاحية الأدمن',
    recharge_approved: 'قبول طلب شحن',
    recharge_rejected: 'رفض طلب شحن',
    explorer_delete: 'حذف عنصر من المستكشف',
  };
  return map[action] || action;
}
