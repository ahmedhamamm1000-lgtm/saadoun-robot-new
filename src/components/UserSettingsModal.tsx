import React, { useEffect, useState } from 'react';
import {
  X,
  Upload,
  Save,
  LogOut,
  Wallet,
  Sparkles,
  User as UserIcon,
  Sliders,
  ShieldCheck,
  KeyRound,
  AtSign,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Link2,
  Mail,
} from 'lucide-react';
import {
  EmailAuthProvider,
  linkWithCredential,
  linkWithPopup,
  reauthenticateWithCredential,
  reauthenticateWithPopup,
  sendPasswordResetEmail,
  updatePassword,
  type User,
} from 'firebase/auth';
import { deleteDoc, doc, getDoc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import { RobotCustomization } from '../types';
import { ADMIN_EMAIL, auth, db, googleProvider } from '../lib/firebase';
import {
  getArabicAccountLinkError,
  getSyntheticEmailForUsername,
  inspectLinkedProviders,
  isSyntheticLocalEmail,
  isUnverifiedAdminEmailAccount,
  isValidUsername,
  sanitizeUsernameInput,
} from '../lib/accountLinking';

interface UserSettingsModalProps {
  open: boolean;
  user: User | null;
  currentUsername: string;
  isAdmin: boolean;
  userDisplayName: string;
  userEmail: string;
  userAvatarUrl: string | null;
  planName: string;
  dailyLimit: number;
  dailyUsed: number;
  bonusCredits: number;
  remainingCredits: number;
  customization: RobotCustomization;
  onSaveProfile: (patch: {
    displayName: string;
    photoURL: string | null;
    robotName: string;
    userSystemPrompt: string;
  }) => Promise<void>;
  onUsernameUpdated: (username: string) => void;
  onAuthRefreshed?: () => Promise<void>;
  planExpiresAt?: string;
  onOpenFullCustomization: () => void;
  onOpenRecharge: () => void;
  onSignOut: () => Promise<void>;
  onClose: () => void;
}

type SettingsTab = 'profile' | 'security' | 'plan';

function resizeAvatar(file: File, max = 260): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const c = document.createElement('canvas');
        const scale = Math.min(1, max / Math.max(img.width, img.height));
        c.width = Math.round(img.width * scale);
        c.height = Math.round(img.height * scale);
        c.getContext('2d')?.drawImage(img, 0, 0, c.width, c.height);
        resolve(c.toDataURL('image/jpeg', 0.82));
      };
      img.onerror = reject;
      img.src = String(reader.result);
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

export const UserSettingsModal: React.FC<UserSettingsModalProps> = ({
  open,
  user,
  currentUsername,
  isAdmin,
  userDisplayName,
  userEmail,
  userAvatarUrl,
  planName,
  dailyLimit,
  dailyUsed,
  bonusCredits,
  remainingCredits,
  customization,
  onSaveProfile,
  onUsernameUpdated,
  onAuthRefreshed,
  planExpiresAt,
  onOpenFullCustomization,
  onOpenRecharge,
  onSignOut,
  onClose,
}) => {
  const [tab, setTab] = useState<SettingsTab>('profile');
  const [name, setName] = useState(userDisplayName);
  const [robotName, setRobotName] = useState(customization.robotName);
  const [avatar, setAvatar] = useState<string | null>(userAvatarUrl);
  const [userPrompt, setUserPrompt] = useState(customization.userSystemPrompt || '');
  const [saving, setSaving] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);

  // Account & Security Linking state
  const [usernameInput, setUsernameInput] = useState(currentUsername);
  const [currentPasswordInput, setCurrentPasswordInput] = useState('');
  const [newPasswordInput, setNewPasswordInput] = useState('');
  const [confirmPasswordInput, setConfirmPasswordInput] = useState('');
  const [authBusy, setAuthBusy] = useState<string | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const [authSuccess, setAuthSuccess] = useState<string | null>(null);
  const [, setProviderTick] = useState(0);

  useEffect(() => {
    if (!open) return;
    setName(userDisplayName);
    setRobotName(customization.robotName);
    setAvatar(userAvatarUrl);
    setUserPrompt(customization.userSystemPrompt || '');
    setUsernameInput(currentUsername);
    setCurrentPasswordInput('');
    setNewPasswordInput('');
    setConfirmPasswordInput('');
    setUploadError(null);
    setAuthError(null);
    setAuthSuccess(null);
  }, [open, userDisplayName, userAvatarUrl, customization.robotName, customization.userSystemPrompt, currentUsername]);

  if (!open) return null;

  const activeAuthUser = auth.currentUser && user && auth.currentUser.uid === user.uid ? auth.currentUser : user;
  const providerStatus = inspectLinkedProviders(activeAuthUser?.providerData, activeAuthUser?.email || userEmail);
  const canLinkPassword = Boolean(activeAuthUser && providerStatus.email && !providerStatus.hasPassword);
  const isDuplicateAdminWarning = isUnverifiedAdminEmailAccount(
    activeAuthUser?.email || providerStatus.email,
    activeAuthUser?.emailVerified,
    ADMIN_EMAIL
  );

  const syncUsernameAndPrivateProfile = async (freshUser: User, explicitUsername?: string) => {
    const cleanRealEmail = (
      inspectLinkedProviders(freshUser.providerData, freshUser.email || userEmail).email || ''
    )
      .trim()
      .toLowerCase();
    if (cleanRealEmail && !isSyntheticLocalEmail(cleanRealEmail)) {
      await setDoc(
        doc(db, 'users', freshUser.uid, 'private', 'profile'),
        { ownerId: freshUser.uid, email: cleanRealEmail, updatedAt: serverTimestamp() },
        { merge: true }
      ).catch(() => undefined);
    }
    const targetUsername = (explicitUsername ?? currentUsername ?? '').trim().toLowerCase();
    if (targetUsername && isValidUsername(targetUsername) && cleanRealEmail) {
      try {
        const uRef = doc(db, 'usernames', targetUsername);
        const uSnap = await getDoc(uRef);
        if (!uSnap.exists()) {
          await setDoc(uRef, {
            uid: freshUser.uid,
            email: cleanRealEmail,
            createdAt: serverTimestamp(),
          });
        } else if (uSnap.data().uid === freshUser.uid && String(uSnap.data().email || '').trim().toLowerCase() !== cleanRealEmail) {
          await updateDoc(uRef, { email: cleanRealEmail });
        }
      } catch {
        // non-fatal sync error
      }
    }
  };

  const handleFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadError(null);
    try {
      const resized = await resizeAvatar(file, 240);
      setAvatar(resized);
    } catch {
      setUploadError('تعذر قراءة الصورة المختارة، جرّب صورة أخرى (JPG أو PNG).');
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await onSaveProfile({
        displayName: name.trim() || userDisplayName,
        photoURL: avatar,
        robotName: robotName.trim() || 'سعدون',
        userSystemPrompt: userPrompt.slice(0, 2000),
      });
      onClose();
    } finally {
      setSaving(false);
    }
  };

  const handleSaveUsername = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setAuthError(null);
    setAuthSuccess(null);

    const cleanUser = sanitizeUsernameInput(usernameInput);
    if (!isValidUsername(cleanUser)) {
      setAuthError('اسم المستخدم يجب أن يتكون من 3 إلى 40 حرفاً (إنجليزي صغير، أرقام، _ أو . أو - بدون مسافات).');
      return;
    }

    if (cleanUser === currentUsername) {
      setAuthSuccess(`اسم المستخدم @${cleanUser} مربوط بحسابك بالفعل.`);
      return;
    }

    setAuthBusy('username');
    try {
      const targetUser = activeAuthUser || user;
      // Preserve real verified email (critical for admin role retention and unified login!)
      const realEmail = (providerStatus.email || targetUser.email || userEmail || '').trim().toLowerCase();
      const targetEmail = realEmail || getSyntheticEmailForUsername(cleanUser);
      const targetRef = doc(db, 'usernames', cleanUser);
      const existingSnap = await getDoc(targetRef);
      if (existingSnap.exists() && existingSnap.data().uid !== targetUser.uid) {
        setAuthError(`اسم المستخدم @${cleanUser} محجوز لحساب آخر، اختر اسماً مختلفاً.`);
        return;
      }

      if (!existingSnap.exists()) {
        await setDoc(targetRef, {
          uid: targetUser.uid,
          email: targetEmail,
          createdAt: serverTimestamp(),
        });
      } else if (String(existingSnap.data().email || '').trim().toLowerCase() !== targetEmail) {
        await updateDoc(targetRef, { email: targetEmail });
      }

      // Clean up previous username owned by this user so no stale mappings remain
      if (currentUsername && currentUsername !== cleanUser) {
        try {
          const oldSnap = await getDoc(doc(db, 'usernames', currentUsername));
          if (oldSnap.exists() && oldSnap.data().uid === targetUser.uid) {
            await deleteDoc(doc(db, 'usernames', currentUsername));
          }
        } catch {
          // Non-fatal cleanup error
        }
      }

      await updateDoc(doc(db, 'users', targetUser.uid), {
        username: cleanUser,
        updatedAt: serverTimestamp(),
      });

      await syncUsernameAndPrivateProfile(targetUser, cleanUser);
      if (onAuthRefreshed) await onAuthRefreshed();
      onUsernameUpdated(cleanUser);
      setUsernameInput(cleanUser);
      setAuthSuccess(
        providerStatus.hasPassword
          ? `تم ربط اسم المستخدم @${cleanUser} بنفس حسابك (#${targetUser.uid.slice(0, 8)})! يمكنك الآن الدخول باسم المستخدم أو بالبريد (${targetEmail}) وكلمة المرور أو بـ Google.`
          : `تم حفظ اسم المستخدم @${cleanUser} على نفس حسابك (#${targetUser.uid.slice(0, 8)})! أضف كلمة مرور في الأسفل لتتمكن من الدخول باسم المستخدم أو بريد Google.`
      );
    } catch (err) {
      setAuthError(getArabicAccountLinkError(err));
    } finally {
      setAuthBusy(null);
    }
  };

  const handleLinkOrUpdatePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetUser = activeAuthUser || user;
    if (!targetUser || !providerStatus.email) {
      setAuthError('لا يوجد بريد مرتبط بهذا الحساب.');
      return;
    }
    setAuthError(null);
    setAuthSuccess(null);

    if (newPasswordInput.length < 6) {
      setAuthError('كلمة المرور الجديدة يجب ألا تقل عن 6 أحرف.');
      return;
    }
    if (newPasswordInput !== confirmPasswordInput) {
      setAuthError('كلمتا المرور غير متطابقتين.');
      return;
    }

    setAuthBusy('password');
    try {
      const targetEmail = providerStatus.email.trim().toLowerCase();
      let freshUser: User = targetUser;
      if (!providerStatus.hasPassword) {
        // Link Email+Password strictly to the exact same Google Firebase UID
        const cred = EmailAuthProvider.credential(targetEmail, newPasswordInput);
        try {
          const linked = await linkWithCredential(targetUser, cred);
          freshUser = linked.user;
        } catch (linkErr) {
          const code = (linkErr as { code?: string })?.code || '';
          if (code.includes('requires-recent-login') && providerStatus.hasGoogle) {
            await reauthenticateWithPopup(targetUser, googleProvider);
            const linked = await linkWithCredential(auth.currentUser || targetUser, cred);
            freshUser = linked.user;
          } else {
            throw linkErr;
          }
        }
        await freshUser.reload().catch(() => undefined);
        await freshUser.getIdToken(true).catch(() => undefined);
        await syncUsernameAndPrivateProfile(freshUser);
        if (onAuthRefreshed) await onAuthRefreshed();
        setProviderTick((t) => t + 1);
        setNewPasswordInput('');
        setConfirmPasswordInput('');
        const shortUid = freshUser.uid.slice(0, 8);
        setAuthSuccess(
          currentUsername
            ? `تم ربط كلمة المرور بنجاح على نفس الحساب (#${shortUid}) مع الحفاظ على كافة صلاحياتك${isAdmin ? ' (بما فيها صلاحية الإدارة)' : ''}! يمكنك الآن الدخول بـ Google أو (${targetEmail}) أو (@${currentUsername}).`
            : `تم ربط كلمة المرور بنجاح على نفس الحساب (#${shortUid}) مع الحفاظ على كافة صلاحياتك${isAdmin ? ' (بما فيها صلاحية الإدارة)' : ''}! يمكنك الآن الدخول بـ Google أو (${targetEmail}).`
        );
      } else {
        // Already has password -> update it cleanly on the exact same UID
        try {
          if (currentPasswordInput.length >= 6) {
            const currentCred = EmailAuthProvider.credential(targetEmail, currentPasswordInput);
            await reauthenticateWithCredential(targetUser, currentCred);
          }
          await updatePassword(auth.currentUser || targetUser, newPasswordInput);
        } catch (updErr) {
          const code = (updErr as { code?: string })?.code || '';
          if (code.includes('requires-recent-login') && providerStatus.hasGoogle) {
            await reauthenticateWithPopup(targetUser, googleProvider);
            await updatePassword(auth.currentUser || targetUser, newPasswordInput);
          } else {
            throw updErr;
          }
        }
        freshUser = auth.currentUser || targetUser;
        await freshUser.reload().catch(() => undefined);
        await freshUser.getIdToken(true).catch(() => undefined);
        await syncUsernameAndPrivateProfile(freshUser);
        if (onAuthRefreshed) await onAuthRefreshed();
        setProviderTick((t) => t + 1);
        setCurrentPasswordInput('');
        setNewPasswordInput('');
        setConfirmPasswordInput('');
        setAuthSuccess(`تم تحديث كلمة المرور بنجاح لنفس الحساب (#${freshUser.uid.slice(0, 8)}) مع الاحتفاظ بكافة الصلاحيات.`);
      }
    } catch (err) {
      setAuthError(getArabicAccountLinkError(err));
    } finally {
      setAuthBusy(null);
    }
  };

  const handleLinkGoogle = async () => {
    const targetUser = activeAuthUser || user;
    if (!targetUser) return;
    setAuthError(null);
    setAuthSuccess(null);
    setAuthBusy('google');
    try {
      const linked = await linkWithPopup(targetUser, googleProvider);
      const freshUser = linked.user;
      await freshUser.reload().catch(() => undefined);
      await freshUser.getIdToken(true).catch(() => undefined);
      await syncUsernameAndPrivateProfile(freshUser);
      if (onAuthRefreshed) await onAuthRefreshed();
      setProviderTick((t) => t + 1);
      setAuthSuccess(
        `تم ربط حساب Google بنفس حسابك (#${freshUser.uid.slice(0, 8)}) بنجاح! كل محادثاتك ورصيدك واسم المستخدم وكلمة المرور وصلاحياتك موحدة ومتزامنة.`
      );
    } catch (err) {
      setAuthError(getArabicAccountLinkError(err));
    } finally {
      setAuthBusy(null);
    }
  };

  const handleSendResetEmail = async () => {
    if (!providerStatus.email || providerStatus.isSyntheticEmail) return;
    setAuthError(null);
    setAuthSuccess(null);
    setAuthBusy('reset');
    try {
      await sendPasswordResetEmail(auth, providerStatus.email);
      setAuthSuccess(`تم إرسال رابط إعادة تعيين كلمة المرور إلى ${providerStatus.email}.`);
    } catch (err) {
      setAuthError(getArabicAccountLinkError(err));
    } finally {
      setAuthBusy(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-black/70 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-label="إعدادات الحساب والمستخدم"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="glass-panel w-full max-w-xl rounded-3xl p-5 sm:p-6 shadow-2xl space-y-4 max-h-[90dvh] overflow-y-auto">
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-lg font-extrabold text-slate-100">إعدادات حسابك الكاملة</h2>
            <p className="text-xs text-slate-400 mt-0.5 truncate" dir="ltr">
              {providerStatus.isSyntheticEmail && currentUsername
                ? `@${currentUsername}`
                : providerStatus.email || 'حساب مستخدم'}
              {currentUsername && !providerStatus.isSyntheticEmail ? ` • @${currentUsername}` : ''}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="glass-button p-2 rounded-xl text-slate-300 min-h-[40px] min-w-[40px] flex items-center justify-center shrink-0"
            aria-label="إغلاق"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Navigation Tabs */}
        <div className="grid grid-cols-3 gap-1.5 glass-surface rounded-2xl p-1 text-xs font-bold">
          <button
            type="button"
            onClick={() => setTab('profile')}
            className={`rounded-xl py-2 px-2 transition-colors min-h-[38px] flex items-center justify-center gap-1.5 ${
              tab === 'profile' ? 'bg-sky-400 text-slate-950' : 'text-slate-300 hover:text-white'
            }`}
          >
            <UserIcon className="w-3.5 h-3.5 shrink-0" />
            <span>الملف الشخصي</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('security')}
            className={`rounded-xl py-2 px-2 transition-colors min-h-[38px] flex items-center justify-center gap-1.5 ${
              tab === 'security' ? 'bg-sky-400 text-slate-950' : 'text-slate-300 hover:text-white'
            }`}
          >
            <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
            <span>الأمان والدخول</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('plan')}
            className={`rounded-xl py-2 px-2 transition-colors min-h-[38px] flex items-center justify-center gap-1.5 ${
              tab === 'plan' ? 'bg-sky-400 text-slate-950' : 'text-slate-300 hover:text-white'
            }`}
          >
            <Wallet className="w-3.5 h-3.5 shrink-0" />
            <span>الرصيد والخطة</span>
          </button>
        </div>

        {tab === 'profile' && (
          <form onSubmit={(e) => void handleSave(e)} className="space-y-4">
            <div className="flex items-center gap-4">
              <div className="w-16 h-16 rounded-2xl overflow-hidden glass-surface shrink-0 flex items-center justify-center text-slate-400">
                {avatar ? (
                  <img src={avatar} alt="صورتك الشخصية" referrerPolicy="no-referrer" className="w-full h-full object-cover" />
                ) : (
                  <UserIcon className="w-7 h-7" />
                )}
              </div>
              <div className="flex-1 space-y-1.5">
                <label className="glass-button inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold text-slate-100 cursor-pointer min-h-[40px]">
                  <Upload className="w-3.5 h-3.5" />
                  <span>تغيير الصورة الشخصية</span>
                  <input type="file" accept="image/*" onChange={(e) => void handleFile(e)} className="hidden" />
                </label>
                <p className="text-[11px] text-slate-400">تظهر بجانب رسائلك وفي الشريط العلوي.</p>
                {uploadError && <p className="text-[11px] text-red-300">{uploadError}</p>}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1.5">اسمك</label>
                <input
                  type="text"
                  maxLength={60}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full bg-white/[0.06] border border-white/[0.12] rounded-2xl px-4 py-2.5 text-sm text-slate-100 min-h-[44px]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1.5">اسم المساعد (الروبوت)</label>
                <input
                  type="text"
                  maxLength={32}
                  value={robotName}
                  onChange={(e) => setRobotName(e.target.value)}
                  className="w-full bg-white/[0.06] border border-white/[0.12] rounded-2xl px-4 py-2.5 text-sm text-slate-100 min-h-[44px]"
                />
              </div>
            </div>

            <div>
              <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-300 mb-1.5">
                <Sparkles className="w-3.5 h-3.5 text-sky-300" />
                <span>تخصيص الذكاء الاصطناعي الخاص بك (برومبت شخصي)</span>
              </label>
              <textarea
                rows={3}
                maxLength={2000}
                value={userPrompt}
                onChange={(e) => setUserPrompt(e.target.value)}
                placeholder="مثال: كلمني بإيجاز، وركز على شرح Python وتطبيقات الأتمتة..."
                className="w-full bg-white/[0.06] border border-white/[0.12] rounded-2xl px-4 py-3 text-xs text-slate-100 leading-relaxed"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button
                type="submit"
                disabled={saving}
                className="flex-1 flex items-center justify-center gap-2 rounded-2xl bg-sky-400 text-slate-950 font-bold py-3 text-sm hover:bg-sky-300 min-h-[46px] disabled:opacity-50"
              >
                <Save className="w-4 h-4" />
                <span>{saving ? 'جاري الحفظ...' : 'حفظ الإعدادات'}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenFullCustomization();
                }}
                className="glass-button rounded-2xl px-4 py-3 text-xs font-semibold text-slate-200 flex items-center gap-1.5 min-h-[46px]"
              >
                <Sliders className="w-4 h-4" />
                <span>مظهر الروبوت</span>
              </button>
            </div>
          </form>
        )}

        {tab === 'security' && (
          <div className="space-y-4">
            {/* Connected Sign-in Methods Summary */}
            <div className="glass-surface rounded-2xl p-4 space-y-2.5">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-1.5 text-xs font-bold text-slate-100">
                  <Link2 className="w-4 h-4 text-sky-300" />
                  <span>طرق الدخول المربوطة بهذا الحساب الواحد</span>
                </div>
                {activeAuthUser && (
                  <span className="text-[10px] font-mono text-slate-400" dir="ltr">
                    UID: #{activeAuthUser.uid.slice(0, 8)} · {activeAuthUser.emailVerified ? 'بريد موثّق ✓' : 'غير موثّق'}
                  </span>
                )}
              </div>
              {isDuplicateAdminWarning && (
                <div className="rounded-xl bg-amber-500/15 border border-amber-400/35 px-3 py-2 text-[11px] text-amber-100 leading-relaxed">
                  تنبيه مهم: هذا الحساب هو حساب بريد/كلمة مرور <strong>منفصل وغير موثّق</strong> بنفس بريد المدير ({ADMIN_EMAIL}). لاستعادة حساب المدير بالكامل سجّل خروجاً ثم ادخل عبر <strong>Google</strong> الأصلي، وبعدها اربط كلمة المرور واسم المستخدم من هنا.
                </div>
              )}
              {isAdmin && (
                <div className="rounded-xl bg-emerald-500/15 border border-emerald-400/30 px-3 py-2 text-[11px] text-emerald-200 leading-relaxed">
                  حساب مدير نظام نشط: ربط اسم المستخدم وكلمة المرور من هنا يربطهما بنفس حسابك وبنفس UID وبنفس بريد Google الموثّق، فتبقى صلاحية لوحة الإدارة كاملة عند الدخول بأي طريقة.
                </div>
              )}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-[11px]">
                <div className={`rounded-xl px-3 py-2 border flex items-center justify-between ${providerStatus.hasGoogle ? 'bg-emerald-500/10 border-emerald-400/25 text-emerald-200' : 'bg-white/[0.03] border-white/[0.08] text-slate-400'}`}>
                  <span>Google</span>
                  <span className="font-bold">{providerStatus.hasGoogle ? 'متصل' : 'غير متصل'}</span>
                </div>
                <div className={`rounded-xl px-3 py-2 border flex items-center justify-between ${providerStatus.hasPassword ? 'bg-emerald-500/10 border-emerald-400/25 text-emerald-200' : 'bg-white/[0.03] border-white/[0.08] text-slate-400'}`}>
                  <span>كلمة المرور</span>
                  <span className="font-bold">{providerStatus.hasPassword ? 'مفعّلة' : 'غير مفعّلة'}</span>
                </div>
                <div className={`rounded-xl px-3 py-2 border flex items-center justify-between ${currentUsername ? 'bg-emerald-500/10 border-emerald-400/25 text-emerald-200' : 'bg-white/[0.03] border-white/[0.08] text-slate-400'}`}>
                  <span>اسم المستخدم</span>
                  <span className="font-bold truncate" dir="ltr">
                    {currentUsername ? `@${currentUsername}` : 'غير محدد'}
                  </span>
                </div>
              </div>
              {!providerStatus.hasGoogle && user && (
                <button
                  type="button"
                  disabled={authBusy !== null}
                  onClick={() => void handleLinkGoogle()}
                  className="w-full glass-button rounded-xl py-2 text-xs font-bold text-sky-200 hover:text-white flex items-center justify-center gap-2 disabled:opacity-50"
                >
                  {authBusy === 'google' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Link2 className="w-3.5 h-3.5" />}
                  <span>ربط حساب Google بنفس هذا الحساب</span>
                </button>
              )}
            </div>

            {authError && (
              <div className="flex items-start gap-2 rounded-2xl bg-red-500/15 border border-red-400/30 px-3.5 py-2.5 text-xs text-red-200 leading-relaxed">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{authError}</span>
              </div>
            )}
            {authSuccess && (
              <div className="flex items-start gap-2 rounded-2xl bg-emerald-500/15 border border-emerald-400/30 px-3.5 py-2.5 text-xs text-emerald-200 leading-relaxed">
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{authSuccess}</span>
              </div>
            )}

            {/* Username Linking Form */}
            <form onSubmit={(e) => void handleSaveUsername(e)} className="glass-surface rounded-2xl p-4 space-y-2.5">
              <label className="flex items-center gap-1.5 text-xs font-bold text-slate-100">
                <AtSign className="w-4 h-4 text-sky-300" />
                <span>اسم المستخدم للدخول السريع</span>
              </label>
              <p className="text-[11px] text-slate-400 leading-relaxed">
                اربط اسم مستخدم فريد بحسابك لتتمكن من تسجيل الدخول به مع كلمة المرور بدلاً من كتابة الإيميل، وسيفتح نفس حسابك بكل بياناته.
              </p>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={usernameInput}
                  onChange={(e) => setUsernameInput(e.target.value)}
                  placeholder="مثال: ahmed_2026"
                  dir="ltr"
                  className="flex-1 bg-white/[0.06] border border-white/[0.12] rounded-2xl px-3.5 py-2.5 text-sm text-slate-100 min-h-[44px]"
                />
                <button
                  type="submit"
                  disabled={authBusy !== null}
                  className="shrink-0 rounded-2xl bg-sky-400 text-slate-950 font-bold px-4 py-2.5 text-xs hover:bg-sky-300 min-h-[44px] disabled:opacity-50 flex items-center gap-1.5"
                >
                  {authBusy === 'username' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                  <span>حفظ الاسم</span>
                </button>
              </div>
            </form>

            {/* Password Linking / Update Form */}
            <form onSubmit={(e) => void handleLinkOrUpdatePassword(e)} className="glass-surface rounded-2xl p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <label className="flex items-center gap-1.5 text-xs font-bold text-slate-100">
                  <KeyRound className="w-4 h-4 text-emerald-300" />
                  <span>
                    {canLinkPassword
                      ? 'إضافة كلمة مرور لحساب Google'
                      : 'تغيير كلمة المرور'}
                  </span>
                </label>
                {!providerStatus.isSyntheticEmail && providerStatus.email && (
                  <button
                    type="button"
                    disabled={authBusy !== null}
                    onClick={() => void handleSendResetEmail()}
                    className="text-[11px] text-sky-300 hover:underline flex items-center gap-1 disabled:opacity-50"
                  >
                    <Mail className="w-3 h-3" />
                    <span>إرسال رابط بالبريد</span>
                  </button>
                )}
              </div>

              <p className="text-[11px] text-slate-400 leading-relaxed">
                {canLinkPassword
                  ? `ستُربط كلمة المرور مباشرة ببريدك (${providerStatus.email}) في Firebase Auth لتسجّل الدخول بنفس الحساب سواء بـ Google أو بالبريد/اسم المستخدم وكلمة المرور.`
                  : 'تُحفظ كلمة المرور بأمان ومشفرة داخل Firebase Authentication ولا تُخزن في قاعدة البيانات أبداً.'}
              </p>

              {providerStatus.hasPassword && !providerStatus.hasGoogle && (
                <input
                  type="password"
                  value={currentPasswordInput}
                  onChange={(e) => setCurrentPasswordInput(e.target.value)}
                  placeholder="كلمة المرور الحالية"
                  dir="ltr"
                  className="w-full bg-white/[0.06] border border-white/[0.12] rounded-2xl px-3.5 py-2.5 text-sm text-slate-100 min-h-[44px]"
                />
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <input
                  type="password"
                  required
                  minLength={6}
                  value={newPasswordInput}
                  onChange={(e) => setNewPasswordInput(e.target.value)}
                  placeholder="كلمة المرور الجديدة (6 أحرف+)"
                  dir="ltr"
                  className="w-full bg-white/[0.06] border border-white/[0.12] rounded-2xl px-3.5 py-2.5 text-sm text-slate-100 min-h-[44px]"
                />
                <input
                  type="password"
                  required
                  minLength={6}
                  value={confirmPasswordInput}
                  onChange={(e) => setConfirmPasswordInput(e.target.value)}
                  placeholder="تأكيد كلمة المرور"
                  dir="ltr"
                  className="w-full bg-white/[0.06] border border-white/[0.12] rounded-2xl px-3.5 py-2.5 text-sm text-slate-100 min-h-[44px]"
                />
              </div>

              <button
                type="submit"
                disabled={authBusy !== null}
                className="w-full rounded-2xl bg-emerald-400 text-slate-950 font-bold py-2.5 text-xs hover:bg-emerald-300 min-h-[44px] disabled:opacity-50 flex items-center justify-center gap-2"
              >
                {authBusy === 'password' ? <Loader2 className="w-4 h-4 animate-spin" /> : <KeyRound className="w-4 h-4" />}
                <span>{canLinkPassword ? 'ربط كلمة المرور بحساب Google الآن' : 'تحديث كلمة المرور'}</span>
              </button>
            </form>
          </div>
        )}

        {tab === 'plan' && (
          <div className="space-y-4">
            <div className="glass-surface rounded-2xl p-5 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <Wallet className="w-6 h-6 text-sky-300 shrink-0" />
                <div>
                  <div className="text-sm font-bold text-slate-100">
                    {isAdmin ? 'رصيد غير محدود (حساب المطور)' : `الرصيد المتبقي اليوم: ${remainingCredits} نقطة`}
                  </div>
                  {!isAdmin && (
                    <div className="text-xs text-slate-400 tabular-nums mt-1">
                      الحد اليومي: {dailyLimit} (مستخدم: {dailyUsed}) · رصيد إضافي: {bonusCredits} · خطة: {planName}
                    </div>
                  )}
                </div>
              </div>
              {!isAdmin && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenRecharge();
                  }}
                  className="rounded-xl bg-sky-400 text-slate-950 font-bold px-4 py-2.5 text-xs hover:bg-sky-300 min-h-[40px]"
                >
                  شحن الرصيد والخطط
                </button>
              )}
            </div>

            <div className="glass-surface rounded-2xl p-4 space-y-1.5 text-xs text-slate-300">
              <p className="font-bold text-slate-100">معلومات الحساب</p>
              <p>نوع الخطة الحالية: <strong className="text-sky-300">{planName}</strong></p>
              {planExpiresAt && (
                <p>تاريخ انتهاء الباقة: <strong className="text-amber-200">{new Date(planExpiresAt).toLocaleDateString('ar-EG')}</strong></p>
              )}
              {currentUsername && <p>اسم المستخدم المربوط: <strong className="text-emerald-300" dir="ltr">@{currentUsername}</strong></p>}
              {providerStatus.email && !providerStatus.isSyntheticEmail && (
                <p>البريد الأساسي: <strong className="text-slate-100" dir="ltr">{providerStatus.email}</strong></p>
              )}
            </div>
          </div>
        )}

        <div className="pt-3 border-t border-white/[0.08] flex justify-end">
          <button
            type="button"
            onClick={() => {
              onClose();
              void onSignOut();
            }}
            className="flex items-center gap-2 rounded-xl bg-red-500/15 border border-red-400/30 text-red-300 font-bold px-4 py-2.5 text-xs hover:bg-red-500/25 min-h-[42px]"
          >
            <LogOut className="w-4 h-4" />
            <span>تسجيل الخروج</span>
          </button>
        </div>
      </div>
    </div>
  );
};
