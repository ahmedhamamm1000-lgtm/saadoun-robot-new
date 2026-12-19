import React, { useCallback, useEffect, useState } from 'react';
import {
  Shield,
  Users,
  Save,
  CheckCircle2,
  Loader2,
  CreditCard,
  Sparkles,
  Receipt,
  Plus,
  Trash2,
  X,
  RefreshCw,
  RotateCcw,
  Eye,
  Check,
  Ban,
  Wand2,
} from 'lucide-react';
import {
  GlobalRobotSettings,
  PricingPlan,
  RechargeRequestRecord,
  UserProfileRecord,
  VoiceOption,
} from '../types';
import { VOICE_OPTIONS } from '../lib/persona';
import { parseSiteOverrides, serializeSiteOverrides } from '../lib/siteConfig';
import { AdminAIVoiceEditor } from './AdminAIVoiceEditor';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { db } from '../lib/firebase';

interface AdminPanelProps {
  isAdmin: boolean;
  isSignedIn: boolean;
  serverReady: boolean | null;
  globalSettings: GlobalRobotSettings;
  onSignIn: () => void;
  onSettingsSaved: (next: GlobalRobotSettings) => void;
  onSaveGlobalSettings?: (next: GlobalRobotSettings) => Promise<void>;
}

type AdminSection = 'ai' | 'general' | 'plans' | 'users' | 'requests';

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

function getEffectiveRemaining(u: UserProfileRecord, defaultDailyCredits: number): {
  limit: number;
  used: number;
  bonus: number;
  remaining: number;
} {
  const limitVal =
    typeof u.dailyCreditsLimit === 'number' ? u.dailyCreditsLimit : defaultDailyCredits;
  const usedVal = u.lastCreditDate === todayIso() ? Number(u.dailyCreditsUsed || 0) : 0;
  const bonusVal = Number(u.bonusCredits || 0);
  const remaining = Math.max(0, limitVal - usedVal) + Math.max(0, bonusVal);
  return { limit: limitVal, used: usedVal, bonus: bonusVal, remaining };
}

function formatCreatedAt(val: unknown): string {
  if (!val) return '';
  if (typeof val === 'object' && val !== null && 'toDate' in val && typeof (val as { toDate: () => Date }).toDate === 'function') {
    return (val as { toDate: () => Date }).toDate().toLocaleString('ar-EG');
  }
  return '';
}

export const AdminPanel: React.FC<AdminPanelProps> = ({
  isAdmin,
  isSignedIn,
  serverReady,
  globalSettings,
  onSignIn,
  onSettingsSaved,
  onSaveGlobalSettings,
}) => {
  const [section, setSection] = useState<AdminSection>('ai');
  const [draft, setDraft] = useState<GlobalRobotSettings>(globalSettings);
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  const [users, setUsers] = useState<UserProfileRecord[]>([]);
  const [loadingUsers, setLoadingUsers] = useState(false);
  const [updatingUid, setUpdatingUid] = useState<string | null>(null);
  const [limitDrafts, setLimitDrafts] = useState<Record<string, string>>({});
  const [bonusDrafts, setBonusDrafts] = useState<Record<string, string>>({});

  const [requests, setRequests] = useState<RechargeRequestRecord[]>([]);
  const [loadingRequests, setLoadingRequests] = useState(false);
  const [reviewingId, setReviewingId] = useState<string | null>(null);
  const [adminNotes, setAdminNotes] = useState<Record<string, string>>({});
  const [previewScreenshot, setPreviewScreenshot] = useState<{ url: string; title: string } | null>(null);

  useEffect(() => {
    setDraft(globalSettings);
  }, [globalSettings]);

  const loadUsers = useCallback(async () => {
    if (!isAdmin) return;
    setLoadingUsers(true);
    try {
      const q = query(collection(db, 'users'), limit(100));
      const snap = await getDocs(q);
      const rows: UserProfileRecord[] = [];
      const limits: Record<string, string> = {};
      snap.forEach((d) => {
        const u = d.data() as UserProfileRecord;
        rows.push(u);
        if (typeof u.dailyCreditsLimit === 'number') {
          limits[u.uid] = String(u.dailyCreditsLimit);
        }
      });
      setUsers(rows);
      setLimitDrafts(limits);
    } catch (err) {
      setSaveError(err instanceof Error ? `تعذر تحميل المستخدمين: ${err.message}` : 'تعذر تحميل قائمة المستخدمين.');
    } finally {
      setLoadingUsers(false);
    }
  }, [isAdmin]);

  const loadRequests = useCallback(async () => {
    if (!isAdmin) return;
    setLoadingRequests(true);
    try {
      const q = query(collection(db, 'rechargeRequests'), orderBy('createdAt', 'desc'), limit(60));
      const snap = await getDocs(q);
      const rows: RechargeRequestRecord[] = [];
      snap.forEach((d) => {
        rows.push(d.data() as RechargeRequestRecord);
      });
      setRequests(rows);
    } catch (err) {
      setSaveError(err instanceof Error ? `تعذر تحميل طلبات الشحن: ${err.message}` : 'تعذر تحميل طلبات الشحن.');
    } finally {
      setLoadingRequests(false);
    }
  }, [isAdmin]);

  useEffect(() => {
    if (!isAdmin) return;
    void loadUsers();
    void loadRequests();
  }, [isAdmin, loadRequests, loadUsers]);

  const pendingCount = requests.filter((r) => r.status === 'pending').length;

  const handleSaveGlobal = async () => {
    if (!isAdmin) return;
    setSaving(true);
    setSavedNotice(false);
    setSaveError(null);
    const sanitizedPlans: PricingPlan[] = (draft.plans || []).slice(0, 12).map((p, idx) => ({
      id: (p.id || `plan_${idx + 1}`).replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 48),
      name: String(p.name || 'خطة').slice(0, 60),
      priceEgp: Math.max(0, Number(p.priceEgp) || 0),
      credits: Math.max(0, Math.round(Number(p.credits) || 0)),
      dailyLimit: Math.max(0, Math.round(Number(p.dailyLimit) || 0)),
      description: String(p.description || '').slice(0, 180),
    }));
    const currentOverrides = parseSiteOverrides(draft.siteConfigJson);
    const nextAppName = String(draft.appName || 'سعدون').trim().slice(0, 40) || 'سعدون';
    const nextSiteConfigJson = serializeSiteOverrides({
      ...currentOverrides,
      ...(nextAppName !== (globalSettings.appName || 'سعدون')
        ? { appNameUpdatedAt: Date.now() }
        : {}),
    });

    const payload: GlobalRobotSettings = {
      appName: nextAppName,
      defaultVoice: draft.defaultVoice,
      searchEnabledByDefault: Boolean(draft.searchEnabledByDefault),
      guardSensitivity: Math.max(5, Math.min(100, Number(draft.guardSensitivity) || 28)),
      announcement: String(draft.announcement || '').slice(0, 300),
      maintenanceMode: Boolean(draft.maintenanceMode),
      globalSystemPrompt: String(draft.globalSystemPrompt || '').slice(0, 4000),
      defaultDailyCredits: Math.max(0, Math.min(100000, Math.round(Number(draft.defaultDailyCredits) || 0))),
      vodafoneCashNumber: String(draft.vodafoneCashNumber || '').slice(0, 32),
      plans: sanitizedPlans,
      siteConfigJson: nextSiteConfigJson,
    };
    try {
      if (onSaveGlobalSettings) {
        await onSaveGlobalSettings(payload);
      } else {
        await setDoc(doc(db, 'settings', 'globalConfig'), {
          ...payload,
          updatedAt: serverTimestamp(),
        });
        onSettingsSaved(payload);
      }
      setSavedNotice(true);
      setTimeout(() => setSavedNotice(false), 2600);
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'تعذر حفظ الإعدادات.');
    } finally {
      setSaving(false);
    }
  };

  const handleAiSave = useCallback(
    async (next: GlobalRobotSettings) => {
      if (onSaveGlobalSettings) {
        await onSaveGlobalSettings(next);
      } else {
        await setDoc(doc(db, 'settings', 'globalConfig'), {
          ...next,
          updatedAt: serverTimestamp(),
        });
        onSettingsSaved(next);
      }
      setDraft(next);
    },
    [onSaveGlobalSettings, onSettingsSaved]
  );

  const handleUpdateUser = async (
    uid: string,
    patch: Partial<Pick<UserProfileRecord, 'plan' | 'dailyCreditsLimit' | 'dailyCreditsUsed' | 'bonusCredits' | 'lastCreditDate'>>
  ) => {
    if (!isAdmin) return;
    setUpdatingUid(uid);
    try {
      await updateDoc(doc(db, 'users', uid), {
        ...patch,
        updatedAt: serverTimestamp(),
      });
      setUsers((prev) => prev.map((u) => (u.uid === uid ? { ...u, ...patch } : u)));
    } catch (err) {
      setSaveError(err instanceof Error ? `تعذر تحديث بيانات المستخدم: ${err.message}` : 'تعذر تحديث بيانات المستخدم.');
    } finally {
      setUpdatingUid(null);
    }
  };

  const handleAddBonus = async (u: UserProfileRecord, amount: number) => {
    if (!amount || amount <= 0) return;
    const nextBonus = Math.min(1000000, Math.round(Number(u.bonusCredits || 0) + amount));
    await handleUpdateUser(u.uid, { bonusCredits: nextBonus });
    setBonusDrafts((prev) => ({ ...prev, [u.uid]: '' }));
  };

  const handleSaveCustomLimit = async (u: UserProfileRecord) => {
    const raw = limitDrafts[u.uid];
    if (raw === undefined || raw.trim() === '') return;
    const parsed = Math.max(0, Math.min(100000, Math.round(Number(raw) || 0)));
    await handleUpdateUser(u.uid, { dailyCreditsLimit: parsed });
  };

  const handleResetTodayUsage = async (u: UserProfileRecord) => {
    await handleUpdateUser(u.uid, { dailyCreditsUsed: 0, lastCreditDate: todayIso() });
  };

  const handleApproveRequest = async (req: RechargeRequestRecord) => {
    if (!isAdmin || req.status !== 'pending') return;
    setReviewingId(req.id);
    try {
      const userRef = doc(db, 'users', req.ownerId);
      const userSnap = await getDoc(userRef);
      if (userSnap.exists()) {
        const uData = userSnap.data() as UserProfileRecord;
        const nextBonus = Math.min(
          1000000,
          Math.round(Number(uData.bonusCredits || 0) + Number(req.creditsToAdd || 0))
        );
        const targetPlan: UserProfileRecord['plan'] = req.planId.toLowerCase().includes('founder')
          ? 'founder'
          : req.planId.toLowerCase().includes('free')
            ? uData.plan || 'free'
            : 'pro';
        const userPatch: Record<string, unknown> = {
          bonusCredits: nextBonus,
          plan: targetPlan,
          updatedAt: serverTimestamp(),
        };
        if (typeof req.newDailyLimit === 'number' && req.newDailyLimit > 0) {
          userPatch.dailyCreditsLimit = Math.max(
            Number(uData.dailyCreditsLimit || 0),
            Math.round(req.newDailyLimit)
          );
        }
        await updateDoc(userRef, userPatch);
        setUsers((prev) =>
          prev.map((u) =>
            u.uid === req.ownerId
              ? {
                  ...u,
                  bonusCredits: nextBonus,
                  plan: targetPlan,
                  dailyCreditsLimit:
                    typeof userPatch.dailyCreditsLimit === 'number'
                      ? (userPatch.dailyCreditsLimit as number)
                      : u.dailyCreditsLimit,
                }
              : u
          )
        );
      }

      const noteText = (adminNotes[req.id] || 'تم تأكيد التحويل وتفعيل الباقة بنجاح').slice(0, 400);
      await updateDoc(doc(db, 'rechargeRequests', req.id), {
        status: 'approved',
        adminNote: noteText,
        updatedAt: serverTimestamp(),
      });
      setRequests((prev) =>
        prev.map((r) => (r.id === req.id ? { ...r, status: 'approved', adminNote: noteText } : r))
      );
    } catch (err) {
      setSaveError(err instanceof Error ? `تعذر قبول الطلب: ${err.message}` : 'تعذر قبول طلب الشحن.');
    } finally {
      setReviewingId(null);
    }
  };

  const handleRejectRequest = async (req: RechargeRequestRecord) => {
    if (!isAdmin || req.status !== 'pending') return;
    setReviewingId(req.id);
    try {
      const noteText = (adminNotes[req.id] || 'لم يتم تأكيد وصول التحويل، برجاء التواصل أو إعادة الإرسال').slice(0, 400);
      await updateDoc(doc(db, 'rechargeRequests', req.id), {
        status: 'rejected',
        adminNote: noteText,
        updatedAt: serverTimestamp(),
      });
      setRequests((prev) =>
        prev.map((r) => (r.id === req.id ? { ...r, status: 'rejected', adminNote: noteText } : r))
      );
    } catch (err) {
      setSaveError(err instanceof Error ? `تعذر رفض الطلب: ${err.message}` : 'تعذر رفض طلب الشحن.');
    } finally {
      setReviewingId(null);
    }
  };

  const addPlan = () => {
    const idx = draft.plans.length + 1;
    setDraft((prev) => ({
      ...prev,
      plans: [
        ...prev.plans,
        {
          id: `plan_${Date.now()}`,
          name: `خطة جديدة ${idx}`,
          priceEgp: 100,
          credits: 200,
          dailyLimit: 50,
          description: 'وصف مختصر لمميزات الباقة',
        },
      ],
    }));
  };

  const updatePlan = (idx: number, patch: Partial<PricingPlan>) => {
    setDraft((prev) => ({
      ...prev,
      plans: prev.plans.map((p, i) => (i === idx ? { ...p, ...patch } : p)),
    }));
  };

  const removePlan = (idx: number) => {
    setDraft((prev) => ({
      ...prev,
      plans: prev.plans.filter((_, i) => i !== idx),
    }));
  };

  if (!isSignedIn || !isAdmin) {
    return (
      <div className="glass-panel rounded-3xl p-8 text-center max-w-lg mx-auto my-8">
        <Shield className="w-10 h-10 text-sky-300 mx-auto mb-3" />
        <h2 className="text-lg font-bold text-slate-100 mb-2">لوحة التحكم والإدارة</h2>
        <p className="text-sm text-slate-300 leading-relaxed mb-6">
          هذه اللوحة مخصصة لمدير النظام (المهندس أحمد رمضان همام) فقط لإدارة البرومبت العام والخطط والأرصدة وطلبات شحن فودافون كاش.
        </p>
        {!isSignedIn ? (
          <button
            type="button"
            onClick={onSignIn}
            className="rounded-2xl bg-sky-400 text-slate-950 font-bold px-6 py-3 text-sm hover:bg-sky-300 transition-colors min-h-[46px]"
          >
            تسجيل الدخول
          </button>
        ) : (
          <p className="text-xs text-amber-300">حسابك الحالي ليس لديه صلاحيات إدارة النظام.</p>
        )}
      </div>
    );
  }

  const tabs: Array<{ id: AdminSection; label: string; icon: typeof Sparkles; badge?: number }> = [
    { id: 'ai', label: 'المساعد الصوتي للتعديلات', icon: Wand2 },
    { id: 'general', label: 'البرومبت والإعدادات', icon: Sparkles },
    { id: 'plans', label: 'الخطط وفودافون كاش', icon: CreditCard },
    { id: 'users', label: 'المستخدمون والأرصدة', icon: Users, badge: users.length || undefined },
    { id: 'requests', label: 'طلبات الشحن', icon: Receipt, badge: pendingCount || undefined },
  ];

  return (
    <div className="space-y-4">
      {/* Prominent Admin-Only AI Voice Launcher */}
      <div className="glass-panel rounded-3xl p-4 sm:p-5 border border-sky-400/25 bg-gradient-to-l from-sky-500/15 via-slate-900/40 to-emerald-500/10 flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1 min-w-0">
          <div className="flex items-center gap-2 text-sm sm:text-base font-extrabold text-slate-100">
            <Wand2 className="w-5 h-5 text-sky-300 shrink-0" />
            <span>الذكاء الاصطناعي الصوتي لإدارة الموقع (للمدير فقط)</span>
          </div>
          <p className="text-xs text-slate-300 leading-relaxed">
            اشرح التعديل أو الخطأ بالصوت أو الكتابة، وتابع شاشة التفكير والفحص وما تم إنجازه أو ما يتطلب تعديل كود مصدري.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setSection('ai')}
          className={`flex items-center gap-2 rounded-2xl px-5 py-3 text-xs sm:text-sm font-extrabold transition-colors min-h-[46px] shrink-0 ${
            section === 'ai'
              ? 'bg-emerald-400 text-slate-950'
              : 'bg-sky-400 text-slate-950 hover:bg-sky-300'
          }`}
        >
          <Wand2 className="w-4 h-4" />
          <span>{section === 'ai' ? 'شاشة المدير الذكي مفتوحة' : 'فتح المساعد الصوتي الآن'}</span>
        </button>
      </div>

      {/* Sub-navigation */}
      <div className="glass-panel rounded-2xl p-2 flex flex-wrap gap-2">
        {tabs.map((t) => {
          const Icon = t.icon;
          const active = section === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setSection(t.id)}
              className={`flex items-center gap-2 rounded-xl px-4 py-2.5 text-xs font-bold transition-colors min-h-[40px] ${
                active
                  ? 'bg-sky-400 text-slate-950'
                  : 'text-slate-300 hover:bg-white/[0.06] hover:text-white'
              }`}
            >
              <Icon className="w-4 h-4 shrink-0" />
              <span>{t.label}</span>
              {typeof t.badge === 'number' && t.badge > 0 && (
                <span
                  className={`px-1.5 py-0.5 rounded-full text-[10px] font-extrabold tabular-nums ${
                    t.id === 'requests' && pendingCount > 0
                      ? active
                        ? 'bg-slate-950 text-amber-300'
                        : 'bg-amber-400 text-slate-950'
                      : active
                        ? 'bg-slate-950/20 text-slate-950'
                        : 'bg-white/10 text-slate-200'
                  }`}
                >
                  {t.badge}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {saveError && (
        <div className="flex items-center justify-between gap-3 text-xs text-red-200 bg-red-500/15 border border-red-400/30 rounded-2xl px-4 py-3">
          <span>{saveError}</span>
          <button
            type="button"
            onClick={() => setSaveError(null)}
            className="text-red-300 hover:text-white p-1"
            aria-label="إخفاء رسالة الخطأ"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* SECTION 0: Admin-Only AI Voice Site Editor */}
      {section === 'ai' && (
        <AdminAIVoiceEditor
          isAdmin={isAdmin}
          globalSettings={globalSettings}
          onSaveGlobalSettings={handleAiSave}
        />
      )}

      {/* SECTION 1: Global Prompt & System Settings */}
      {section === 'general' && (
        <div className="glass-panel rounded-3xl p-5 sm:p-6 space-y-5 max-w-4xl">
          <div>
            <h2 className="text-base font-bold text-slate-100">تخصيص الذكاء الاصطناعي العام وإعدادات النظام</h2>
            <p className="text-xs text-slate-400 mt-0.5">
              البرومبت العام يُطبّق تلقائياً على جميع المستخدمين (مثال: جعل الذكاء الاصطناعي متخصصاً في الإلكترونيات للجميع).
            </p>
          </div>

          <div className="glass-surface rounded-2xl p-4 flex items-center justify-between text-xs">
            <span className="text-slate-300">محرك Gemini السحابي المدمج</span>
            <span className={serverReady ? 'text-emerald-300 font-bold' : 'text-amber-300 font-bold'}>
              {serverReady === null ? 'جاري الفحص...' : serverReady ? 'مربوط تلقائياً بالبيئة' : 'غير مهيأ'}
            </span>
          </div>

          <div>
            <label className="block text-xs font-bold text-sky-200 mb-2">
              اسم الروبوت والتطبيق الرسمي (يُحدّث الهيدر وزر التحدث وذاكرة الذكاء الاصطناعي للجميع)
            </label>
            <input
              type="text"
              maxLength={40}
              value={draft.appName ?? 'سعدون'}
              onChange={(e) => setDraft({ ...draft, appName: e.target.value })}
              placeholder="مثال: سعدون أو بولت"
              className="w-full bg-white/[0.06] border border-white/[0.12] rounded-2xl px-4 py-2.5 text-sm text-slate-100 min-h-[44px]"
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-sky-200 mb-2">
              البرومبت العام لجميع المستخدمين (Global System Prompt)
            </label>
            <textarea
              rows={5}
              maxLength={4000}
              value={draft.globalSystemPrompt}
              onChange={(e) => setDraft({ ...draft, globalSystemPrompt: e.target.value })}
              placeholder="مثال: أنت الآن خبير متخصص في الإلكترونيات والدوائر الكهربائية والمتحكمات ESP32 و Arduino. ركّز إجاباتك على الحلول الهندسية العملية الدقيقة مع القيم والمكونات..."
              className="w-full bg-white/[0.05] border border-white/[0.12] rounded-2xl px-4 py-3 text-sm text-slate-100 placeholder:text-slate-500 leading-relaxed focus:outline-none focus:border-sky-400/50"
            />
            <div className="flex justify-between text-[11px] text-slate-400 mt-1">
              <span>يُدمج مع شخصية {draft.appName || 'سعدون'} وتخصيص كل مستخدم.</span>
              <span className="tabular-nums">{draft.globalSystemPrompt.length} / 4000</span>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-2">
                الرصيد اليومي الافتراضي لكل مستخدم (نقطة / يوم)
              </label>
              <input
                type="number"
                min={0}
                max={100000}
                value={draft.defaultDailyCredits}
                onChange={(e) => setDraft({ ...draft, defaultDailyCredits: Number(e.target.value) })}
                className="w-full bg-white/[0.06] border border-white/[0.12] rounded-2xl px-4 py-2.5 text-sm text-slate-100 min-h-[44px] tabular-nums"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-2">الصوت الافتراضي للروبوت</label>
              <select
                value={draft.defaultVoice}
                onChange={(e) => setDraft({ ...draft, defaultVoice: e.target.value as VoiceOption })}
                className="w-full bg-white/[0.06] border border-white/[0.12] rounded-2xl px-4 py-2.5 text-sm text-slate-100 min-h-[44px]"
              >
                {VOICE_OPTIONS.map((v) => (
                  <option key={v.id} value={v.id} className="bg-slate-900">
                    {v.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-300 mb-2">إشعار عام أعلى التطبيق</label>
            <input
              type="text"
              value={draft.announcement}
              onChange={(e) => setDraft({ ...draft, announcement: e.target.value })}
              placeholder="مثال: أهلاً بكم في التحديث الجديد من سعدون!"
              maxLength={300}
              className="w-full bg-white/[0.05] border border-white/[0.12] rounded-2xl px-4 py-2.5 text-sm text-slate-100 min-h-[44px]"
            />
          </div>

          <label className="flex items-center justify-between glass-surface rounded-2xl px-4 py-3 cursor-pointer">
            <span className="text-xs font-semibold text-slate-200">تفعيل البحث الحي افتراضياً</span>
            <input
              type="checkbox"
              checked={draft.searchEnabledByDefault}
              onChange={(e) => setDraft({ ...draft, searchEnabledByDefault: e.target.checked })}
              className="w-4 h-4 accent-sky-400"
            />
          </label>

          <button
            type="button"
            disabled={saving}
            onClick={() => void handleSaveGlobal()}
            className="w-full sm:w-auto flex items-center justify-center gap-2 rounded-2xl bg-sky-400 text-slate-950 font-bold px-8 py-3 text-sm hover:bg-sky-300 transition-colors min-h-[46px] disabled:opacity-50"
          >
            {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : savedNotice ? <CheckCircle2 className="w-4 h-4" /> : <Save className="w-4 h-4" />}
            <span>{savedNotice ? 'تم حفظ الإعدادات والبرومبت بنجاح' : 'حفظ الإعدادات العامة'}</span>
          </button>
        </div>
      )}

      {/* SECTION 2: Pricing Plans & Vodafone Cash */}
      {section === 'plans' && (
        <div className="glass-panel rounded-3xl p-5 sm:p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-slate-100">الخطط والأسعار ورقم فودافون كاش</h2>
              <p className="text-xs text-slate-400 mt-0.5">تظهر هذه الخطط ورقم التحويل للمستخدمين عند نفاد الرصيد اليومي.</p>
            </div>
            <button
              type="button"
              onClick={addPlan}
              className="glass-button flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold text-sky-200 min-h-[40px]"
            >
              <Plus className="w-4 h-4" />
              <span>إضافة باقة جديدة</span>
            </button>
          </div>

          <div className="glass-surface rounded-2xl p-4 max-w-md">
            <label className="block text-xs font-bold text-amber-200 mb-2">رقم فودافون كاش للتحويل</label>
            <input
              type="text"
              dir="ltr"
              value={draft.vodafoneCashNumber}
              onChange={(e) => setDraft({ ...draft, vodafoneCashNumber: e.target.value })}
              placeholder="01000000000"
              maxLength={32}
              className="w-full bg-white/[0.06] border border-white/[0.12] rounded-xl px-4 py-2.5 text-sm font-mono text-slate-100 min-h-[42px]"
            />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3.5">
            {draft.plans.map((plan, idx) => (
              <div key={plan.id || idx} className="glass-surface rounded-2xl p-4 space-y-3 border border-white/[0.08]">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-sky-300">باقة #{idx + 1}</span>
                  <button
                    type="button"
                    onClick={() => removePlan(idx)}
                    className="p-1.5 rounded-lg text-slate-400 hover:text-red-300 hover:bg-red-500/15 transition-colors"
                    aria-label="حذف الباقة"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>

                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">اسم الباقة</label>
                  <input
                    type="text"
                    value={plan.name}
                    onChange={(e) => updatePlan(idx, { name: e.target.value })}
                    className="w-full bg-white/[0.05] border border-white/[0.1] rounded-xl px-3 py-2 text-xs text-slate-100"
                  />
                </div>

                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1">السعر (ج.م)</label>
                    <input
                      type="number"
                      min={0}
                      value={plan.priceEgp}
                      onChange={(e) => updatePlan(idx, { priceEgp: Number(e.target.value) })}
                      className="w-full bg-white/[0.05] border border-white/[0.1] rounded-xl px-2.5 py-2 text-xs text-slate-100 tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1">رصيد إضافي</label>
                    <input
                      type="number"
                      min={0}
                      value={plan.credits}
                      onChange={(e) => updatePlan(idx, { credits: Number(e.target.value) })}
                      className="w-full bg-white/[0.05] border border-white/[0.1] rounded-xl px-2.5 py-2 text-xs text-slate-100 tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1">الحد اليومي</label>
                    <input
                      type="number"
                      min={0}
                      value={plan.dailyLimit}
                      onChange={(e) => updatePlan(idx, { dailyLimit: Number(e.target.value) })}
                      className="w-full bg-white/[0.05] border border-white/[0.1] rounded-xl px-2.5 py-2 text-xs text-slate-100 tabular-nums"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">الوصف</label>
                  <textarea
                    rows={2}
                    value={plan.description}
                    onChange={(e) => updatePlan(idx, { description: e.target.value })}
                    className="w-full bg-white/[0.05] border border-white/[0.1] rounded-xl px-3 py-2 text-xs text-slate-100"
                  />
                </div>
              </div>
            ))}
          </div>

          <button
            type="button"
            disabled={saving}
            onClick={() => void handleSaveGlobal()}
            className="flex items-center justify-center gap-2 rounded-2xl bg-sky-400 text-slate-950 font-bold px-8 py-3 text-sm hover:bg-sky-300 transition-colors min-h-[46px] disabled:opacity-50"
          >
            {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : savedNotice ? <CheckCircle2 className="w-4 h-4" /> : <Save className="w-4 h-4" />}
            <span>{savedNotice ? 'تم حفظ الخطط والرقم' : 'حفظ الخطط ورقم فودافون كاش'}</span>
          </button>
        </div>
      )}

      {/* SECTION 3: Users & Credits */}
      {section === 'users' && (
        <div className="glass-panel rounded-3xl p-5 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-bold text-slate-100">إدارة المستخدمين والأرصدة اليومية</h2>
              <p className="text-xs text-slate-400 mt-0.5">عدّل الحد اليومي لكل مستخدم، أضف نقاطاً إضافية، أو صفّر استخدام اليوم.</p>
            </div>
            <button
              type="button"
              onClick={() => void loadUsers()}
              className="glass-button flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold text-slate-200 min-h-[38px]"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingUsers ? 'animate-spin' : ''}`} />
              <span>تحديث</span>
            </button>
          </div>

          {loadingUsers ? (
            <div className="flex items-center justify-center py-12 text-xs text-slate-400 gap-2">
              <Loader2 className="w-4 h-4 animate-spin text-sky-300" />
              <span>جاري تحميل المستخدمين...</span>
            </div>
          ) : users.length === 0 ? (
            <p className="text-xs text-slate-400 text-center py-12">لا يوجد مستخدمون مسجلون بعد.</p>
          ) : (
            <div className="space-y-3">
              {users.map((u) => {
                const stats = getEffectiveRemaining(u, globalSettings.defaultDailyCredits);
                const busy = updatingUid === u.uid;
                return (
                  <div key={u.uid} className="glass-surface rounded-2xl p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-10 h-10 rounded-xl overflow-hidden bg-slate-900 shrink-0 flex items-center justify-center text-xs font-bold text-sky-300">
                          {u.photoURL ? (
                            <img src={u.photoURL} alt={u.displayName} className="w-full h-full object-cover" />
                          ) : (
                            <span>{(u.displayName || 'م').slice(0, 1)}</span>
                          )}
                        </div>
                        <div className="min-w-0">
                          <div className="text-sm font-bold text-slate-100 truncate">
                            {u.displayName || 'مستخدم'}
                            {u.username ? <span className="text-xs font-normal text-slate-400 mr-1.5">@{u.username}</span> : null}
                          </div>
                          <div className="text-[11px] text-slate-400 mt-0.5 tabular-nums">
                            المتبقي الآن: <strong className="text-emerald-300">{u.role === 'admin' ? 'غير محدود' : stats.remaining}</strong>
                            {' · '}الحد اليومي: {stats.limit} · مستخدم اليوم: {stats.used} · إضافي: {stats.bonus}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-2">
                        <select
                          value={u.plan || 'free'}
                          disabled={busy}
                          onChange={(e) => void handleUpdateUser(u.uid, { plan: e.target.value as UserProfileRecord['plan'] })}
                          className="bg-white/[0.06] border border-white/[0.12] rounded-xl px-3 py-1.5 text-xs text-slate-100 min-h-[36px]"
                        >
                          <option value="free" className="bg-slate-900">مجاني (Free)</option>
                          <option value="pro" className="bg-slate-900">احترافي (Pro)</option>
                          <option value="founder" className="bg-slate-900">المؤسس (Founder)</option>
                        </select>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleResetTodayUsage(u)}
                          title="تصفير استخدام اليوم"
                          className="glass-button rounded-xl px-2.5 py-1.5 text-xs text-slate-200 hover:text-sky-200 min-h-[36px] flex items-center gap-1"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          <span className="hidden sm:inline">تصفير اليوم</span>
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-2 border-t border-white/[0.06]">
                      {/* Custom daily limit */}
                      <div className="flex items-center gap-2">
                        <span className="text-[11px] text-slate-400 whitespace-nowrap">حد يومي مخصص:</span>
                        <input
                          type="number"
                          min={0}
                          max={100000}
                          placeholder={String(globalSettings.defaultDailyCredits)}
                          value={limitDrafts[u.uid] ?? ''}
                          onChange={(e) => setLimitDrafts((prev) => ({ ...prev, [u.uid]: e.target.value }))}
                          className="w-24 bg-white/[0.05] border border-white/[0.1] rounded-xl px-2.5 py-1.5 text-xs text-slate-100 tabular-nums"
                        />
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleSaveCustomLimit(u)}
                          className="glass-button rounded-xl px-3 py-1.5 text-xs font-semibold text-sky-200 min-h-[32px]"
                        >
                          حفظ الحد
                        </button>
                      </div>
// تضاف دالة الحذف وزر الحذف في قسم عرض المستخدمين داخل AdminPanel.tsx
const handleDeleteUser = async (userId: string) => {
  if (!confirm('هل أنت متأكد من حذف هذا المستخدم نهائياً؟')) return;
  try {
    await deleteDoc(doc(db, 'users', userId));
    setUsers(users.filter(u => u.uid !== userId));
    alert('تم حذف المستخدم بنجاح');
  } catch (err) {
    console.error(err);
    alert('فشل حذف المستخدم');
  }
};

                      {/* Add bonus credits */}
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-[11px] text-slate-400">إضافة رصيد:</span>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleAddBonus(u, 15)}
                          className="glass-button rounded-lg px-2.5 py-1 text-[11px] font-bold text-emerald-300"
                        >
                          +15
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleAddBonus(u, 50)}
                          className="glass-button rounded-lg px-2.5 py-1 text-[11px] font-bold text-emerald-300"
                        >
                          +50
                        </button>
                        <input
                          type="number"
                          min={1}
                          max={100000}
                          placeholder="عدد"
                          value={bonusDrafts[u.uid] ?? ''}
                          onChange={(e) => setBonusDrafts((prev) => ({ ...prev, [u.uid]: e.target.value }))}
                          className="w-20 bg-white/[0.05] border border-white/[0.1] rounded-lg px-2 py-1 text-xs text-slate-100 tabular-nums"
                        />
                        <button
                          type="button"
                          disabled={busy || !(Number(bonusDrafts[u.uid]) > 0)}
                          onClick={() => void handleAddBonus(u, Number(bonusDrafts[u.uid] || 0))}
                          className="rounded-lg bg-emerald-400/20 border border-emerald-400/35 px-2.5 py-1 text-[11px] font-bold text-emerald-200 disabled:opacity-40"
                        >
                          إضافة
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* SECTION 4: Recharge Requests Review */}
      {section === 'requests' && (
        <div className="glass-panel rounded-3xl p-5 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-bold text-slate-100">طلبات شحن الرصيد (فودافون كاش)</h2>
              <p className="text-xs text-slate-400 mt-0.5">راجع صورة التحويل (السكرين شوت) واقبل التفعيل لإضافة الرصيد وتحديث الباقة فوراً.</p>
            </div>
            <button
              type="button"
              onClick={() => void loadRequests()}
              className="glass-button flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold text-slate-200 min-h-[38px]"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingRequests ? 'animate-spin' : ''}`} />
              <span>تحديث الطلبات</span>
            </button>
          </div>

          {loadingRequests ? (
            <div className="flex items-center justify-center py-12 text-xs text-slate-400 gap-2">
              <Loader2 className="w-4 h-4 animate-spin text-sky-300" />
              <span>جاري تحميل طلبات الشحن...</span>
            </div>
          ) : requests.length === 0 ? (
            <p className="text-xs text-slate-400 text-center py-12">لا توجد طلبات شحن حتى الآن.</p>
          ) : (
            <div className="space-y-3.5">
              {requests.map((req) => {
                const isPending = req.status === 'pending';
                const busy = reviewingId === req.id;
                return (
                  <div key={req.id} className="glass-surface rounded-2xl p-4 flex flex-col md:flex-row gap-4">
                    {/* Screenshot thumbnail */}
                    <button
                      type="button"
                      onClick={() => setPreviewScreenshot({ url: req.screenshotDataUrl, title: `إيصال ${req.userDisplayName} — ${req.planName}` })}
                      className="relative group w-full md:w-40 h-32 rounded-xl overflow-hidden bg-slate-950 border border-white/10 shrink-0"
                    >
                      <img
                        src={req.screenshotDataUrl}
                        alt={`إيصال تحويل ${req.userDisplayName}`}
                        className="w-full h-full object-cover"
                      />
                      <span className="absolute inset-0 bg-slate-950/50 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center gap-1 text-xs font-bold text-white">
                        <Eye className="w-4 h-4" />
                        <span>معاينة</span>
                      </span>
                    </button>

                    {/* Request details & actions */}
                    <div className="flex-1 min-w-0 space-y-2.5">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <div className="text-sm font-bold text-slate-100">
                            {req.userDisplayName} — <span className="text-sky-300">{req.planName}</span>
                          </div>
                          <div className="text-xs text-slate-300 mt-0.5 tabular-nums">
                            المبلغ: <strong>{req.amountEgp} ج.م</strong> · نقاط: <strong>+{req.creditsToAdd}</strong>
                            {typeof req.newDailyLimit === 'number' && req.newDailyLimit > 0 ? ` · حد يومي: ${req.newDailyLimit}` : ''}
                          </div>
                          <div className="text-[11px] text-slate-400 mt-0.5" dir="ltr">
                            من رقم: <span className="font-mono text-slate-200">{req.senderPhone}</span>
                            {formatCreatedAt(req.createdAt) ? ` · ${formatCreatedAt(req.createdAt)}` : ''}
                          </div>
                        </div>

                        <span
                          className={`rounded-full px-3 py-1 text-[11px] font-bold shrink-0 ${
                            req.status === 'approved'
                              ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/30'
                              : req.status === 'rejected'
                                ? 'bg-red-500/20 text-red-300 border border-red-400/30'
                                : 'bg-amber-500/20 text-amber-200 border border-amber-400/30'
                          }`}
                        >
                          {req.status === 'approved' ? 'مقبول ومفعّل' : req.status === 'rejected' ? 'مرفوض' : 'بانتظار المراجعة'}
                        </span>
                      </div>

                      {req.note && (
                        <p className="text-xs text-slate-300 bg-white/[0.04] rounded-xl px-3 py-2">
                          ملاحظة المستخدم: {req.note}
                        </p>
                      )}

                      {isPending ? (
                        <div className="flex flex-col sm:flex-row gap-2 pt-1">
                          <input
                            type="text"
                            placeholder="ملاحظة الإدارة للمستخدم (اختياري)"
                            value={adminNotes[req.id] || ''}
                            onChange={(e) => setAdminNotes((prev) => ({ ...prev, [req.id]: e.target.value }))}
                            className="flex-1 bg-white/[0.05] border border-white/[0.1] rounded-xl px-3 py-2 text-xs text-slate-100 min-h-[38px]"
                          />
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleApproveRequest(req)}
                            className="flex items-center justify-center gap-1.5 rounded-xl bg-emerald-400 text-slate-950 font-bold px-4 py-2 text-xs hover:bg-emerald-300 min-h-[38px] disabled:opacity-50"
                          >
                            {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
                            <span>قبول وتفعيل</span>
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleRejectRequest(req)}
                            className="flex items-center justify-center gap-1.5 rounded-xl bg-red-500/20 border border-red-400/35 text-red-200 font-bold px-4 py-2 text-xs hover:bg-red-500/30 min-h-[38px] disabled:opacity-50"
                          >
                            <Ban className="w-3.5 h-3.5" />
                            <span>رفض</span>
                          </button>
                        </div>
                      ) : req.adminNote ? (
                        <p className="text-[11px] text-slate-400">ملاحظة المراجعة: {req.adminNote}</p>
                      ) : null}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Full-size Screenshot Preview Modal */}
      {previewScreenshot && (
        <div
          className="fixed inset-0 z-[120] bg-slate-950/85 backdrop-blur-md flex items-center justify-center p-4"
          onClick={() => setPreviewScreenshot(null)}
        >
          <div
            className="glass-panel rounded-3xl max-w-3xl w-full p-4 space-y-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-slate-100 truncate">{previewScreenshot.title}</h3>
              <button
                type="button"
                onClick={() => setPreviewScreenshot(null)}
                className="glass-button rounded-xl p-2 text-slate-300 hover:text-white"
                aria-label="إغلاق المعاينة"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <img
              src={previewScreenshot.url}
              alt={previewScreenshot.title}
              className="w-full max-h-[75vh] object-contain rounded-2xl bg-slate-950"
            />
          </div>
        </div>
      )}
    </div>
  );
};
