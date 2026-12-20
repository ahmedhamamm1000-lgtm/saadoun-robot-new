import React, { useEffect, useState } from 'react';
import {
  X,
  Save,
  Loader2,
  Ban,
  ShieldCheck,
  Bell,
  Calendar,
  Sliders,
  Sparkles,
  Wallet,
  AlertCircle,
} from 'lucide-react';
import {
  deleteDoc,
  doc,
  getDoc,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { db } from '../../lib/firebase';
import {
  RobotAccessory,
  UserFeatureFlags,
  UserProfileRecord,
  VoiceOption,
} from '../../types';
import { DEFAULT_ACCESSORIES, VOICE_OPTIONS } from '../../lib/persona';
import {
  clearAllAccessories,
  normalizeAccessories,
  primaryAccessoryFromList,
  toggleAccessory,
  wearAllAccessories,
} from '../../lib/accessories';
import { isValidUsername, sanitizeUsernameInput } from '../../lib/accountLinking';
import { DEFAULT_FEATURE_FLAGS, resolveUserFeatureFlags } from './adminUserUtils';
import { writeAuditLog } from './auditLog';

interface AdminUserEditModalProps {
  user: UserProfileRecord | null;
  email?: string;
  defaultDailyCredits: number;
  onClose: () => void;
  onSaved: (updated: UserProfileRecord) => void;
}

const FEATURE_META: Array<{ key: keyof Required<UserFeatureFlags>; label: string; desc: string }> = [
  { key: 'liveVoice', label: 'الصوت الحي', desc: 'المحادثة الصوتية المباشرة' },
  { key: 'imageGen', label: 'توليد الصور', desc: 'إنشاء وتعديل الصور' },
  { key: 'webSearch', label: 'البحث في الويب', desc: 'جلب معلومات وروابط حية' },
  { key: 'guardCamera', label: 'الكاميرا والحراسة', desc: 'تحليل المشهد بالكاميرا' },
  { key: 'codeEditor', label: 'محرر الأكواد', desc: 'صفحة كتابة ومراجعة الكود' },
];

function toDatetimeLocalValue(iso?: string): string {
  if (!iso) return '';
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return '';
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function toDateInputValue(iso?: string): string {
  if (!iso) return '';
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return '';
  return new Date(ms).toISOString().slice(0, 10);
}

export const AdminUserEditModal: React.FC<AdminUserEditModalProps> = ({
  user,
  email,
  defaultDailyCredits,
  onClose,
  onSaved,
}) => {
  const [displayName, setDisplayName] = useState('');
  const [username, setUsername] = useState('');
  const [robotName, setRobotName] = useState('سعدون');
  const [voice, setVoice] = useState<VoiceOption>('Puck');
  const [accessories, setAccessories] = useState<Exclude<RobotAccessory, 'none'>[]>([]);
  const [userSystemPrompt, setUserSystemPrompt] = useState('');
  const [plan, setPlan] = useState<UserProfileRecord['plan']>('free');
  const [planExpiresAt, setPlanExpiresAt] = useState('');
  const [dailyCreditsLimit, setDailyCreditsLimit] = useState('');
  const [bonusCredits, setBonusCredits] = useState('0');
  const [bonusDelta, setBonusDelta] = useState('');
  const [isBanned, setIsBanned] = useState(false);
  const [banReason, setBanReason] = useState('');
  const [banUntil, setBanUntil] = useState('');
  const [adminNotice, setAdminNotice] = useState('');
  const [featureFlags, setFeatureFlags] = useState<Required<UserFeatureFlags>>(DEFAULT_FEATURE_FLAGS);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!user) return;
    setDisplayName(user.displayName || '');
    setUsername(user.username || '');
    setRobotName(user.robotName || 'سعدون');
    setVoice(user.voice || 'Puck');
    setAccessories(normalizeAccessories(user.accessory, user.accessories));
    setUserSystemPrompt(user.userSystemPrompt || '');
    setPlan(user.plan || 'free');
    setPlanExpiresAt(toDateInputValue(user.planExpiresAt));
    setDailyCreditsLimit(
      typeof user.dailyCreditsLimit === 'number'
        ? String(user.dailyCreditsLimit)
        : String(defaultDailyCredits)
    );
    setBonusCredits(String(Math.max(0, Number(user.bonusCredits || 0))));
    setBonusDelta('');
    setIsBanned(Boolean(user.isBanned));
    setBanReason(user.banReason || '');
    setBanUntil(toDatetimeLocalValue(user.banUntil));
    setAdminNotice(user.adminNotice || '');
    setFeatureFlags(resolveUserFeatureFlags(user.featureFlags));
    setError(null);
  }, [user, defaultDailyCredits]);

  if (!user) return null;

  const handleApplyBonusDelta = (sign: 1 | -1) => {
    const delta = Math.abs(Math.round(Number(bonusDelta) || 0));
    if (!delta) return;
    const current = Math.max(0, Math.round(Number(bonusCredits) || 0));
    const next = Math.max(0, Math.min(1000000, current + sign * delta));
    setBonusCredits(String(next));
    setBonusDelta('');
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const cleanUsername = username.trim() ? sanitizeUsernameInput(username) : '';
    if (cleanUsername && !isValidUsername(cleanUsername)) {
      setError('اسم المستخدم يجب أن يكون 3–40 حرفاً إنجليزياً صغيراً أو أرقام أو _ . - بدون مسافات.');
      return;
    }

    setSaving(true);
    try {
      const oldUsername = user.username || '';
      if (cleanUsername && cleanUsername !== oldUsername) {
        const mapRef = doc(db, 'usernames', cleanUsername);
        const existingSnap = await getDoc(mapRef);
        if (existingSnap.exists() && existingSnap.data().uid !== user.uid) {
          setError(`اسم المستخدم @${cleanUsername} محجوز لحساب آخر بالفعل.`);
          setSaving(false);
          return;
        }
        const nextEmail = (email || `${cleanUsername}@user.saadoun.local`).trim().toLowerCase();
        if (!existingSnap.exists()) {
          await setDoc(mapRef, {
            uid: user.uid,
            email: nextEmail,
            createdAt: serverTimestamp(),
          });
        } else if (String(existingSnap.data().email || '').trim().toLowerCase() !== nextEmail) {
          await updateDoc(mapRef, { email: nextEmail });
        }
      }

      if (oldUsername && oldUsername !== cleanUsername) {
        try {
          const oldSnap = await getDoc(doc(db, 'usernames', oldUsername));
          if (oldSnap.exists() && oldSnap.data().uid === user.uid) {
            await deleteDoc(doc(db, 'usernames', oldUsername));
          }
        } catch {
          // non-fatal
        }
      }

      const nextLimit = Math.max(0, Math.min(100000, Math.round(Number(dailyCreditsLimit) || 0)));
      const nextBonus = Math.max(0, Math.min(1000000, Math.round(Number(bonusCredits) || 0)));
      const nextPrimaryAcc = primaryAccessoryFromList(accessories);
      const nextPlanExpiryIso = planExpiresAt ? new Date(`${planExpiresAt}T23:59:59.000Z`).toISOString() : '';
      const nextBanUntilIso = isBanned && banUntil ? new Date(banUntil).toISOString() : '';
      const cleanName = displayName.trim().slice(0, 80) || 'مستخدم';
      const cleanRobotName = robotName.trim().slice(0, 40) || 'سعدون';
      const cleanPrompt = userSystemPrompt.slice(0, 2000);
      const cleanBanReason = isBanned ? banReason.trim().slice(0, 400) : '';
      const cleanNotice = adminNotice.trim().slice(0, 500);

      const patch = {
        displayName: cleanName,
        username: cleanUsername,
        robotName: cleanRobotName,
        voice,
        accessory: nextPrimaryAcc,
        accessories,
        userSystemPrompt: cleanPrompt,
        plan,
        planExpiresAt: nextPlanExpiryIso,
        dailyCreditsLimit: nextLimit,
        bonusCredits: nextBonus,
        isBanned,
        banReason: cleanBanReason,
        banUntil: nextBanUntilIso,
        adminNotice: cleanNotice,
        featureFlags,
      };

      await updateDoc(doc(db, 'users', user.uid), {
        ...patch,
        updatedAt: serverTimestamp(),
      });

      const oldSummary = `باقة=${user.plan} | إضافي=${user.bonusCredits ?? 0} | يومي=${user.dailyCreditsLimit ?? defaultDailyCredits} | حظر=${user.isBanned ? 'نعم' : 'لا'}`;
      const newSummary = `باقة=${plan} | إضافي=${nextBonus} | يومي=${nextLimit} | حظر=${isBanned ? 'نعم' : 'لا'}`;
      const action =
        Boolean(user.isBanned) !== isBanned
          ? isBanned
            ? 'user_ban'
            : 'user_unban'
          : user.plan !== plan
            ? 'plan_change'
            : (user.bonusCredits ?? 0) !== nextBonus || (user.dailyCreditsLimit ?? defaultDailyCredits) !== nextLimit
              ? 'credits_update'
              : 'user_edit';

      await writeAuditLog({
        action,
        targetUid: user.uid,
        targetName: cleanName,
        summary: `تحديث شامل لبيانات المستخدم ${cleanName}${cleanUsername ? ` (@${cleanUsername})` : ''}`,
        oldValue: oldSummary,
        newValue: newSummary,
      });

      onSaved({ ...user, ...patch });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر حفظ تعديلات المستخدم.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[120] bg-slate-950/80 backdrop-blur-md flex items-center justify-center p-3 sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-label={`تعديل بيانات ${user.displayName}`}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <form
        onSubmit={(e) => void handleSave(e)}
        className="glass-panel rounded-3xl w-full max-w-3xl max-h-[92dvh] overflow-y-auto p-5 sm:p-6 space-y-5 shadow-2xl"
      >
        <div className="flex items-start justify-between gap-3 sticky top-0 bg-slate-950/85 backdrop-blur-md -mx-5 sm:-mx-6 px-5 sm:px-6 py-3 -mt-5 sm:-mt-6 border-b border-white/[0.08] z-10">
          <div className="min-w-0">
            <h2 className="text-base sm:text-lg font-extrabold text-slate-100 truncate">
              تحرير شامل للمستخدم: {user.displayName || 'مستخدم'}
            </h2>
            <p className="text-[11px] text-slate-400 font-mono truncate" dir="ltr">
              UID: {user.uid}{email ? ` • ${email}` : ''}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="glass-button p-2 rounded-xl text-slate-300 hover:text-white shrink-0"
            aria-label="إغلاق"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {error && (
          <div className="flex items-start gap-2 rounded-2xl bg-red-500/15 border border-red-400/30 px-4 py-3 text-xs text-red-200">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        {/* Basic Profile */}
        <div className="glass-surface rounded-2xl p-4 space-y-3">
          <div className="flex items-center gap-2 text-xs font-bold text-sky-200">
            <Sparkles className="w-4 h-4" />
            <span>البيانات الأساسية والهوية</span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <label className="space-y-1">
              <span className="text-slate-300">الاسم المعروض</span>
              <input
                type="text"
                maxLength={80}
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                className="w-full bg-white/[0.06] border border-white/[0.12] rounded-xl px-3 py-2 text-slate-100 min-h-[40px]"
              />
            </label>
            <label className="space-y-1">
              <span className="text-slate-300">اسم المستخدم (@username)</span>
              <input
                type="text"
                maxLength={40}
                dir="ltr"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="مثال: ahmed_vip"
                className="w-full bg-white/[0.06] border border-white/[0.12] rounded-xl px-3 py-2 text-slate-100 min-h-[40px]"
              />
            </label>
            <label className="space-y-1">
              <span className="text-slate-300">اسم الروبوت</span>
              <input
                type="text"
                maxLength={40}
                value={robotName}
                onChange={(e) => setRobotName(e.target.value)}
                className="w-full bg-white/[0.06] border border-white/[0.12] rounded-xl px-3 py-2 text-slate-100 min-h-[40px]"
              />
            </label>
            <label className="space-y-1">
              <span className="text-slate-300">الصوت الافتراضي</span>
              <select
                value={voice}
                onChange={(e) => setVoice(e.target.value as VoiceOption)}
                className="w-full bg-white/[0.06] border border-white/[0.12] rounded-xl px-3 py-2 text-slate-100 min-h-[40px]"
              >
                {VOICE_OPTIONS.map((v) => (
                  <option key={v.id} value={v.id} className="bg-slate-900">
                    {v.label}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="space-y-2 pt-1">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="text-slate-300">الإكسسوارات (متعدد أو الكل معاً)</span>
              <div className="flex gap-1.5">
                <button
                  type="button"
                  onClick={() => setAccessories(wearAllAccessories())}
                  className="rounded-lg bg-emerald-500/15 border border-emerald-400/30 text-emerald-200 px-2.5 py-1 text-[11px] font-bold"
                >
                  الكل معاً
                </button>
                <button
                  type="button"
                  onClick={() => setAccessories(clearAllAccessories())}
                  className="glass-button rounded-lg px-2.5 py-1 text-[11px] text-slate-300"
                >
                  بدون
                </button>
              </div>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {DEFAULT_ACCESSORIES.filter((a) => a.id !== 'none').map((acc) => {
                const active = accessories.includes(acc.id as Exclude<RobotAccessory, 'none'>);
                return (
                  <button
                    key={acc.id}
                    type="button"
                    onClick={() => setAccessories((prev) => toggleAccessory(prev, acc.id as RobotAccessory))}
                    className={`rounded-xl px-3 py-1.5 text-[11px] font-semibold transition-colors ${
                      active
                        ? 'bg-sky-400/25 border border-sky-400/45 text-sky-100'
                        : 'glass-button text-slate-300'
                    }`}
                  >
                    {acc.label}
                  </button>
                );
              })}
            </div>
          </div>

          <label className="block space-y-1 text-xs">
            <span className="text-slate-300">البرومبت الشخصي للمستخدم</span>
            <textarea
              rows={3}
              maxLength={2000}
              value={userSystemPrompt}
              onChange={(e) => setUserSystemPrompt(e.target.value)}
              className="w-full bg-white/[0.06] border border-white/[0.12] rounded-xl px-3 py-2 text-slate-100 leading-relaxed"
            />
          </label>
        </div>

        {/* Plan, Expiry & Credits */}
        <div className="glass-surface rounded-2xl p-4 space-y-3">
          <div className="flex items-center gap-2 text-xs font-bold text-emerald-200">
            <Wallet className="w-4 h-4" />
            <span>الباقة، تاريخ الانتهاء، والأرصدة</span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
            <label className="space-y-1">
              <span className="text-slate-300">الباقة</span>
              <select
                value={plan}
                onChange={(e) => setPlan(e.target.value as UserProfileRecord['plan'])}
                className="w-full bg-white/[0.06] border border-white/[0.12] rounded-xl px-3 py-2 text-slate-100 min-h-[40px]"
              >
                <option value="free" className="bg-slate-900">مجاني (Free)</option>
                <option value="pro" className="bg-slate-900">احترافي (Pro)</option>
                <option value="founder" className="bg-slate-900">المؤسس (Founder)</option>
              </select>
            </label>
            <label className="space-y-1">
              <span className="text-slate-300 flex items-center gap-1">
                <Calendar className="w-3 h-3" />
                <span>انتهاء الباقة</span>
              </span>
              <input
                type="date"
                value={planExpiresAt}
                onChange={(e) => setPlanExpiresAt(e.target.value)}
                className="w-full bg-white/[0.06] border border-white/[0.12] rounded-xl px-3 py-2 text-slate-100 min-h-[40px]"
                dir="ltr"
              />
            </label>
            <label className="space-y-1">
              <span className="text-slate-300">الحد اليومي</span>
              <input
                type="number"
                min={0}
                max={100000}
                value={dailyCreditsLimit}
                onChange={(e) => setDailyCreditsLimit(e.target.value)}
                className="w-full bg-white/[0.06] border border-white/[0.12] rounded-xl px-3 py-2 text-slate-100 min-h-[40px] tabular-nums"
              />
            </label>
            <label className="space-y-1">
              <span className="text-slate-300">الرصيد الإضافي الحالي</span>
              <input
                type="number"
                min={0}
                max={1000000}
                value={bonusCredits}
                onChange={(e) => setBonusCredits(e.target.value)}
                className="w-full bg-white/[0.06] border border-white/[0.12] rounded-xl px-3 py-2 text-slate-100 min-h-[40px] tabular-nums"
              />
            </label>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs pt-1">
            <span className="text-slate-400">إضافة أو خصم سريع من الإضافي:</span>
            <input
              type="number"
              min={1}
              max={100000}
              placeholder="مثال: 50"
              value={bonusDelta}
              onChange={(e) => setBonusDelta(e.target.value)}
              className="w-24 bg-white/[0.06] border border-white/[0.12] rounded-xl px-2.5 py-1.5 text-slate-100 tabular-nums"
            />
            <button
              type="button"
              onClick={() => handleApplyBonusDelta(1)}
              className="rounded-xl bg-emerald-500/20 border border-emerald-400/35 text-emerald-200 px-3 py-1.5 font-bold"
            >
              + إضافة
            </button>
            <button
              type="button"
              onClick={() => handleApplyBonusDelta(-1)}
              className="rounded-xl bg-red-500/20 border border-red-400/35 text-red-200 px-3 py-1.5 font-bold"
            >
              - خصم
            </button>
          </div>
        </div>

        {/* Feature Flags */}
        <div className="glass-surface rounded-2xl p-4 space-y-3">
          <div className="flex items-center gap-2 text-xs font-bold text-violet-200">
            <Sliders className="w-4 h-4" />
            <span>صلاحيات المميزات لهذا الحساب (بدون تغيير الباقة)</span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {FEATURE_META.map((f) => {
              const enabled = featureFlags[f.key];
              return (
                <label
                  key={f.key}
                  className={`flex items-start gap-2.5 rounded-xl border p-2.5 cursor-pointer transition-colors ${
                    enabled
                      ? 'bg-emerald-500/10 border-emerald-400/25'
                      : 'bg-red-500/10 border-red-400/25'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={enabled}
                    onChange={(e) =>
                      setFeatureFlags((prev) => ({ ...prev, [f.key]: e.target.checked }))
                    }
                    className="w-4 h-4 mt-0.5 accent-emerald-400 shrink-0"
                  />
                  <div className="text-[11px]">
                    <div className="font-bold text-slate-100">{f.label}</div>
                    <div className="text-slate-400">{f.desc}</div>
                  </div>
                </label>
              );
            })}
          </div>
        </div>

        {/* Personal Notice */}
        <div className="glass-surface rounded-2xl p-4 space-y-2">
          <label className="flex items-center gap-2 text-xs font-bold text-amber-200">
            <Bell className="w-4 h-4" />
            <span>رسالة / تنبيه شخصي يظهر للمستخدم داخل التطبيق</span>
          </label>
          <textarea
            rows={2}
            maxLength={500}
            value={adminNotice}
            onChange={(e) => setAdminNotice(e.target.value)}
            placeholder="مثال: شكراً لاشتراكك معنا! تنتهي باقتك خلال 3 أيام، يمكنك التجديد عبر فودافون كاش."
            className="w-full bg-white/[0.06] border border-white/[0.12] rounded-xl px-3 py-2 text-xs text-slate-100"
          />
        </div>

        {/* Ban / Suspend */}
        <div className={`rounded-2xl p-4 space-y-3 border ${isBanned ? 'bg-red-500/10 border-red-400/35' : 'glass-surface border-white/[0.08]'}`}>
          <label className="flex items-center justify-between gap-3 cursor-pointer">
            <div className="flex items-center gap-2 text-xs font-bold text-red-200">
              {isBanned ? <Ban className="w-4 h-4" /> : <ShieldCheck className="w-4 h-4 text-emerald-300" />}
              <span>{isBanned ? 'الحساب محظور / مجمد حالياً' : 'حظر أو تجميد هذا الحساب'}</span>
            </div>
            <input
              type="checkbox"
              checked={isBanned}
              onChange={(e) => setIsBanned(e.target.checked)}
              className="w-4 h-4 accent-red-400"
            />
          </label>
          {isBanned && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <label className="space-y-1">
                <span className="text-red-200">سبب الحظر (يظهر للمستخدم)</span>
                <input
                  type="text"
                  maxLength={400}
                  value={banReason}
                  onChange={(e) => setBanReason(e.target.value)}
                  placeholder="مثال: مخالفة شروط الاستخدام"
                  className="w-full bg-slate-950/60 border border-red-400/30 rounded-xl px-3 py-2 text-slate-100 min-h-[40px]"
                />
              </label>
              <label className="space-y-1">
                <span className="text-red-200">انتهاء الحظر تلقائياً (اتركه فارغاً لحظر دائم)</span>
                <input
                  type="datetime-local"
                  value={banUntil}
                  onChange={(e) => setBanUntil(e.target.value)}
                  className="w-full bg-slate-950/60 border border-red-400/30 rounded-xl px-3 py-2 text-slate-100 min-h-[40px]"
                  dir="ltr"
                />
              </label>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-white/[0.08]">
          <button
            type="button"
            onClick={onClose}
            className="glass-button rounded-2xl px-5 py-2.5 text-xs font-bold text-slate-300 min-h-[42px]"
          >
            إلغاء
          </button>
          <button
            type="submit"
            disabled={saving}
            className="flex items-center gap-2 rounded-2xl bg-sky-400 text-slate-950 font-bold px-6 py-2.5 text-xs hover:bg-sky-300 min-h-[42px] disabled:opacity-50"
          >
            {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
            <span>{saving ? 'جاري الحفظ...' : 'حفظ جميع التعديلات'}</span>
          </button>
        </div>
      </form>
    </div>
  );
};
