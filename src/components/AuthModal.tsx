import React, { useState } from 'react';
import { X, Mail, Lock, User, LogIn, UserPlus, Loader2, AlertCircle, ShieldCheck, Crown } from 'lucide-react';
import {
  createUserWithEmailAndPassword,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  updateProfile,
  type User as FirebaseUser,
} from 'firebase/auth';
import { doc, getDoc, serverTimestamp, setDoc } from 'firebase/firestore';
import { ADMIN_AUTH_EMAIL, ADMIN_USERNAME, auth, db, googleProvider } from '../lib/firebase';
import {
  classifyLoginIdentifier,
  getArabicAccountLinkError,
  getSyntheticEmailForUsername,
  inspectLinkedProviders,
  isValidUsername,
  sanitizeUsernameInput,
} from '../lib/accountLinking';

interface AuthModalProps {
  open: boolean;
  onClose: () => void;
  onSuccess: () => void;
}

type AuthTab = 'google' | 'credentials' | 'username_signup' | 'admin';
type AuthMode = 'login' | 'signup';

async function ensurePrimaryOwnerLock(fbUser: FirebaseUser): Promise<boolean> {
  const pwEmail = (
    inspectLinkedProviders(fbUser.providerData, fbUser.email).passwordEmail ||
    fbUser.email ||
    ''
  )
    .trim()
    .toLowerCase();
  if (pwEmail !== ADMIN_AUTH_EMAIL.toLowerCase()) return false;

  try {
    const unameRef = doc(db, 'usernames', ADMIN_USERNAME);
    const unameSnap = await getDoc(unameRef);
    if (!unameSnap.exists()) {
      await setDoc(unameRef, {
        uid: fbUser.uid,
        email: ADMIN_AUTH_EMAIL,
        createdAt: serverTimestamp(),
      });
    }
  } catch {
    // non-fatal username sync
  }

  try {
    const lockRef = doc(db, 'ownerLock', 'primary');
    const lockSnap = await getDoc(lockRef);
    if (!lockSnap.exists()) {
      await setDoc(lockRef, {
        ownerUid: fbUser.uid,
        username: ADMIN_USERNAME,
        createdAt: serverTimestamp(),
      });
      return true;
    }
    return lockSnap.data().ownerUid === fbUser.uid;
  } catch {
    return false;
  }
}

export const AuthModal: React.FC<AuthModalProps> = ({ open, onClose, onSuccess }) => {
  const [tab, setTab] = useState<AuthTab>('google');
  const [mode, setMode] = useState<AuthMode>('login');
  const [identifier, setIdentifier] = useState('');
  const [email, setEmail] = useState('');
  const [username, setUsername] = useState('');
  const [adminUsername, setAdminUsername] = useState('Ahmed');
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  if (!open) return null;

  const handleGoogle = async () => {
    setError(null);
    setNotice(null);
    setLoading(true);
    try {
      await signInWithPopup(auth, googleProvider);
      onSuccess();
      onClose();
    } catch (err) {
      setError(getArabicAccountLinkError(err));
    } finally {
      setLoading(false);
    }
  };

  const handleAdminSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    const cleanUser = sanitizeUsernameInput(adminUsername);
    if (cleanUser !== ADMIN_USERNAME) {
      setError('اسم مستخدم المالك الأساسي هو Ahmed فقط (بدون بريد إلكتروني).');
      return;
    }
    if (password.length < 6) {
      setError('كلمة المرور يجب ألا تقل عن 6 أحرف.');
      return;
    }

    setLoading(true);
    try {
      let targetEmail = ADMIN_AUTH_EMAIL;
      try {
        const mapSnap = await getDoc(doc(db, 'usernames', ADMIN_USERNAME));
        if (mapSnap.exists() && typeof mapSnap.data().email === 'string' && mapSnap.data().email.trim()) {
          targetEmail = String(mapSnap.data().email).trim().toLowerCase();
        }
      } catch {
        // fallback to ADMIN_AUTH_EMAIL
      }

      let signedInUser: FirebaseUser | null = null;
      try {
        const cred = await signInWithEmailAndPassword(auth, targetEmail, password);
        signedInUser = cred.user;
      } catch (signInErr) {
        const code = (signInErr as { code?: string })?.code || '';
        if (code.includes('user-not-found') || code.includes('invalid-credential')) {
          // First-time setup: create the @ahmed account with the password entered by the owner
          try {
            const created = await createUserWithEmailAndPassword(auth, ADMIN_AUTH_EMAIL, password);
            await updateProfile(created.user, { displayName: 'Ahmed' }).catch(() => undefined);
            signedInUser = created.user;
          } catch (createErr) {
            const createCode = (createErr as { code?: string })?.code || '';
            if (createCode.includes('email-already-in-use')) {
              setError('كلمة المرور غير صحيحة لحساب المدير Ahmed.');
              return;
            }
            throw createErr;
          }
        } else {
          throw signInErr;
        }
      }

      if (signedInUser) {
        await signedInUser.reload().catch(() => undefined);
        await signedInUser.getIdToken(true).catch(() => undefined);
        await ensurePrimaryOwnerLock(signedInUser);
        onSuccess();
        onClose();
      }
    } catch (err) {
      setError(getArabicAccountLinkError(err));
    } finally {
      setLoading(false);
    }
  };

  const handleUnifiedLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    const parsed = classifyLoginIdentifier(identifier);
    if (parsed.kind === 'invalid') {
      setError('أدخل بريداً إلكترونياً صحيحاً أو اسم مستخدم صحيح (3 أحرف إنجليزية فأكثر).');
      return;
    }
    if (password.length < 6) {
      setError('كلمة المرور يجب ألا تقل عن 6 أحرف.');
      return;
    }

    setLoading(true);
    try {
      let targetEmail = parsed.value;
      let foundUsernameDoc = false;
      if (parsed.kind === 'username') {
        const mapSnap = await getDoc(doc(db, 'usernames', parsed.value));
        if (mapSnap.exists() && typeof mapSnap.data().email === 'string' && mapSnap.data().email.trim()) {
          targetEmail = String(mapSnap.data().email).trim().toLowerCase();
          foundUsernameDoc = true;
        } else {
          targetEmail = getSyntheticEmailForUsername(parsed.value);
        }
      }
      const cred = await signInWithEmailAndPassword(auth, targetEmail, password);
      await cred.user.reload().catch(() => undefined);
      await cred.user.getIdToken(true).catch(() => undefined);
      if (parsed.kind === 'username' && parsed.value === ADMIN_USERNAME) {
        await ensurePrimaryOwnerLock(cred.user);
      }
      if (parsed.kind === 'username' && !foundUsernameDoc && parsed.value !== ADMIN_USERNAME) {
        setNotice(`تم الدخول بالحساب باسم @${parsed.value}. يمكنك ربط حساب Google من إعدادات الحساب > الأمان.`);
      }
      onSuccess();
      onClose();
    } catch (err) {
      const code = (err as { code?: string })?.code || '';
      if (code.includes('invalid-credential') || code.includes('wrong-password') || code.includes('user-not-found')) {
        if (parsed.kind === 'username' && parsed.value === ADMIN_USERNAME) {
          setTab('admin');
          setAdminUsername('Ahmed');
          setError('لدخول أو تفعيل حساب المدير لأول مرة بدون بريد إلكتروني، استخدم تبويب «المدير» واكتب كلمة المرور التي اخترتها.');
        } else {
          setError(
            parsed.kind === 'username'
              ? `تعذر الدخول باسم المستخدم (@${parsed.value}). تأكد من كلمة المرور أو اربط اسم المستخدم من «إعدادات الحساب > الأمان والدخول».`
              : 'بيانات الدخول غير صحيحة. لو كنت سجلت بحساب Google لأول مرة ولم تضف كلمة مرور بعد، اضغط «Google» للدخول ثم أضف كلمة مرور من «إعدادات الحساب > الأمان والدخول».'
          );
        }
      } else {
        setError(getArabicAccountLinkError(err));
      }
    } finally {
      setLoading(false);
    }
  };

  const handleEmailSignup = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    const cleanEmail = email.trim().toLowerCase();
    const cleanUser = username.trim() ? sanitizeUsernameInput(username) : '';
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setError('أدخل بريداً إلكترونياً صحيحاً.');
      return;
    }
    if (cleanUser === ADMIN_USERNAME) {
      setTab('admin');
      setError('اسم المستخدم Ahmed محجوز لحساب المدير الأساسي. استخدم تبويب «المدير».');
      return;
    }
    if (cleanUser && !isValidUsername(cleanUser)) {
      setError('اسم المستخدم اختياري، لكن إذا كتبته يجب أن يكون 3 أحرف إنجليزية/أرقام على الأقل بدون مسافات.');
      return;
    }
    if (password.length < 6) {
      setError('كلمة المرور يجب ألا تقل عن 6 أحرف.');
      return;
    }

    setLoading(true);
    try {
      if (cleanUser) {
        const existingMap = await getDoc(doc(db, 'usernames', cleanUser));
        if (existingMap.exists()) {
          setError('اسم المستخدم هذا محجوز بالفعل، اختر اسماً آخر.');
          setLoading(false);
          return;
        }
      }
      const cred = await createUserWithEmailAndPassword(auth, cleanEmail, password);
      const safeDisplay = (displayName.trim() || cleanUser || cleanEmail.split('@')[0] || 'مستخدم').slice(0, 60);
      await updateProfile(cred.user, { displayName: safeDisplay });
      if (cleanUser) {
        await setDoc(doc(db, 'usernames', cleanUser), {
          uid: cred.user.uid,
          email: cleanEmail,
          createdAt: serverTimestamp(),
        });
      }
      onSuccess();
      onClose();
    } catch (err) {
      setError(getArabicAccountLinkError(err));
    } finally {
      setLoading(false);
    }
  };

  const handleUsernameOnlySignup = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    const cleanUser = sanitizeUsernameInput(username);
    if (cleanUser === ADMIN_USERNAME) {
      setTab('admin');
      setError('اسم المستخدم Ahmed محجوز لحساب المدير الأساسي. استخدم تبويب «المدير».');
      return;
    }
    if (!isValidUsername(cleanUser)) {
      setError('اسم المستخدم يجب أن يكون 3 أحرف إنجليزية أو أرقام على الأقل (بدون مسافات).');
      return;
    }
    if (password.length < 6) {
      setError('كلمة المرور يجب ألا تقل عن 6 أحرف.');
      return;
    }
    setLoading(true);
    const syntheticEmail = getSyntheticEmailForUsername(cleanUser);
    try {
      const existingMap = await getDoc(doc(db, 'usernames', cleanUser));
      if (existingMap.exists()) {
        setError('اسم المستخدم هذا محجوز بالفعل، اختر اسماً آخر.');
        setLoading(false);
        return;
      }
      const cred = await createUserWithEmailAndPassword(auth, syntheticEmail, password);
      await updateProfile(cred.user, { displayName: (displayName.trim() || cleanUser).slice(0, 60) });
      await setDoc(doc(db, 'usernames', cleanUser), {
        uid: cred.user.uid,
        email: syntheticEmail,
        createdAt: serverTimestamp(),
      });
      onSuccess();
      onClose();
    } catch (err) {
      setError(getArabicAccountLinkError(err));
    } finally {
      setLoading(false);
    }
  };

  const handleResetPassword = async () => {
    const candidate = identifier.includes('@') ? identifier.trim() : email.trim();
    if (!candidate || !candidate.includes('@')) {
      setError('اكتب بريدك الإلكتروني أولاً (مثل بريد Google) لإرسال رابط تعيين/استعادة كلمة المرور.');
      return;
    }
    setError(null);
    setNotice(null);
    try {
      await sendPasswordResetEmail(auth, candidate);
      setNotice('تم إرسال رابط تعيين أو إعادة تعيين كلمة المرور إلى بريدك الإلكتروني.');
    } catch (err) {
      setError(getArabicAccountLinkError(err));
    }
  };

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-black/70 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-label="تسجيل الدخول"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="glass-panel w-full max-w-md rounded-3xl p-6 shadow-2xl space-y-5">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-lg font-extrabold text-slate-100">تسجيل الدخول / إنشاء حساب</h2>
            <p className="text-xs text-slate-400 mt-0.5">حساب واحد يجمع Google والبريد واسم المستخدم</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="glass-button p-2 rounded-xl text-slate-300 min-h-[40px] min-w-[40px] flex items-center justify-center"
            aria-label="إغلاق"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Auth method tabs */}
        <div className="grid grid-cols-4 gap-1 glass-surface rounded-2xl p-1 text-[11px] font-bold">
          <button
            type="button"
            onClick={() => {
              setTab('google');
              setError(null);
              setNotice(null);
            }}
            className={`rounded-xl py-2 transition-colors min-h-[38px] ${
              tab === 'google' ? 'bg-sky-400 text-slate-950' : 'text-slate-300'
            }`}
          >
            Google
          </button>
          <button
            type="button"
            onClick={() => {
              setTab('credentials');
              setError(null);
              setNotice(null);
            }}
            className={`rounded-xl py-2 transition-colors min-h-[38px] ${
              tab === 'credentials' ? 'bg-sky-400 text-slate-950' : 'text-slate-300'
            }`}
          >
            دخول
          </button>
          <button
            type="button"
            onClick={() => {
              setTab('username_signup');
              setError(null);
              setNotice(null);
            }}
            className={`rounded-xl py-2 transition-colors min-h-[38px] ${
              tab === 'username_signup' ? 'bg-sky-400 text-slate-950' : 'text-slate-300'
            }`}
          >
            حساب جديد
          </button>
          <button
            type="button"
            onClick={() => {
              setTab('admin');
              setAdminUsername('Ahmed');
              setError(null);
              setNotice(null);
            }}
            className={`rounded-xl py-2 transition-colors min-h-[38px] flex items-center justify-center gap-1 ${
              tab === 'admin' ? 'bg-amber-400 text-slate-950' : 'text-amber-300'
            }`}
          >
            <Crown className="w-3 h-3 shrink-0" />
            <span>المدير</span>
          </button>
        </div>

        {error && (
          <div className="flex items-start gap-2 rounded-2xl bg-red-500/15 border border-red-400/30 px-3.5 py-2.5 text-xs text-red-200 leading-relaxed">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}
        {notice && (
          <div className="rounded-2xl bg-emerald-500/15 border border-emerald-400/30 px-3.5 py-2.5 text-xs text-emerald-200 leading-relaxed">
            {notice}
          </div>
        )}

        {tab === 'google' && (
          <div className="space-y-4 py-2 text-center">
            <p className="text-xs text-slate-300 leading-relaxed">
              سجّل دخولك بسرعة وأمان باستخدام حساب Google. بعد الدخول يمكنك من{' '}
              <strong className="text-sky-300">إعدادات حسابك &gt; الأمان</strong> إضافة اسم مستخدم وكلمة مرور للدخول بهما لنفس الحساب بكل بياناته!
            </p>
            <button
              type="button"
              disabled={loading}
              onClick={() => void handleGoogle()}
              className="w-full flex items-center justify-center gap-2 rounded-2xl bg-sky-400 text-slate-950 font-bold py-3 text-sm hover:bg-sky-300 transition-colors min-h-[48px] disabled:opacity-50"
            >
              {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <LogIn className="w-4 h-4" />}
              <span>المتابعة بحساب Google</span>
            </button>
            <div className="flex items-center justify-center gap-1.5 text-[11px] text-slate-400">
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-300 shrink-0" />
              <span>كل طرق الدخول مرتبطة بنفس الرصيد والمحادثات والذاكرة.</span>
            </div>
          </div>
        )}

        {tab === 'credentials' && (
          <div className="space-y-3">
            <div className="flex items-center justify-center gap-4 text-xs pb-1">
              <button
                type="button"
                onClick={() => {
                  setMode('login');
                  setError(null);
                  setNotice(null);
                }}
                className={`font-bold ${mode === 'login' ? 'text-sky-300 underline underline-offset-4' : 'text-slate-400'}`}
              >
                دخول لحساب حالي
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('signup');
                  setError(null);
                  setNotice(null);
                }}
                className={`font-bold ${mode === 'signup' ? 'text-sky-300 underline underline-offset-4' : 'text-slate-400'}`}
              >
                إنشاء حساب جديد
              </button>
            </div>

            {mode === 'login' ? (
              <form onSubmit={(e) => void handleUnifiedLogin(e)} className="space-y-3">
                <div className="relative">
                  <Mail className="w-4 h-4 text-slate-400 absolute right-3.5 top-3.5" />
                  <input
                    type="text"
                    required
                    value={identifier}
                    onChange={(e) => setIdentifier(e.target.value)}
                    placeholder="بريد Google أو اسم المستخدم (@username)"
                    className="w-full bg-white/[0.06] border border-white/[0.12] rounded-2xl pr-10 pl-4 py-3 text-sm text-slate-100 min-h-[46px]"
                    dir="ltr"
                  />
                </div>
                <div className="relative">
                  <Lock className="w-4 h-4 text-slate-400 absolute right-3.5 top-3.5" />
                  <input
                    type="password"
                    required
                    minLength={6}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="كلمة المرور (6 أحرف فأكثر)"
                    className="w-full bg-white/[0.06] border border-white/[0.12] rounded-2xl pr-10 pl-4 py-3 text-sm text-slate-100 min-h-[46px]"
                    dir="ltr"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => void handleResetPassword()}
                  className="text-[11px] text-sky-300 hover:underline"
                >
                  نسيت كلمة المرور؟ (أرسل رابطاً لبريد Google)
                </button>
                <button
                  type="submit"
                  disabled={loading}
                  className="w-full flex items-center justify-center gap-2 rounded-2xl bg-sky-400 text-slate-950 font-bold py-3 text-sm hover:bg-sky-300 min-h-[48px] disabled:opacity-50"
                >
                  {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <LogIn className="w-4 h-4" />}
                  <span>دخول بنفس الحساب</span>
                </button>
              </form>
            ) : (
              <form onSubmit={(e) => void handleEmailSignup(e)} className="space-y-3">
                <div className="relative">
                  <User className="w-4 h-4 text-slate-400 absolute right-3.5 top-3.5" />
                  <input
                    type="text"
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder="اسمك المعروض"
                    className="w-full bg-white/[0.06] border border-white/[0.12] rounded-2xl pr-10 pl-4 py-3 text-sm text-slate-100 min-h-[46px]"
                  />
                </div>
                <div className="relative">
                  <Mail className="w-4 h-4 text-slate-400 absolute right-3.5 top-3.5" />
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="البريد الإلكتروني"
                    className="w-full bg-white/[0.06] border border-white/[0.12] rounded-2xl pr-10 pl-4 py-3 text-sm text-slate-100 min-h-[46px]"
                    dir="ltr"
                  />
                </div>
                <div className="relative">
                  <User className="w-4 h-4 text-slate-400 absolute right-3.5 top-3.5" />
                  <input
                    type="text"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="اسم مستخدم إنجليزي (اختياري)"
                    className="w-full bg-white/[0.06] border border-white/[0.12] rounded-2xl pr-10 pl-4 py-3 text-sm text-slate-100 min-h-[46px]"
                    dir="ltr"
                  />
                </div>
                <div className="relative">
                  <Lock className="w-4 h-4 text-slate-400 absolute right-3.5 top-3.5" />
                  <input
                    type="password"
                    required
                    minLength={6}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="كلمة المرور (6 أحرف فأكثر)"
                    className="w-full bg-white/[0.06] border border-white/[0.12] rounded-2xl pr-10 pl-4 py-3 text-sm text-slate-100 min-h-[46px]"
                    dir="ltr"
                  />
                </div>
                <button
                  type="submit"
                  disabled={loading}
                  className="w-full flex items-center justify-center gap-2 rounded-2xl bg-sky-400 text-slate-950 font-bold py-3 text-sm hover:bg-sky-300 min-h-[48px] disabled:opacity-50"
                >
                  {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <UserPlus className="w-4 h-4" />}
                  <span>إنشاء الحساب الآن</span>
                </button>
              </form>
            )}
          </div>
        )}

        {tab === 'username_signup' && (
          <form onSubmit={(e) => void handleUsernameOnlySignup(e)} className="space-y-3">
            <div className="rounded-2xl bg-amber-500/10 border border-amber-400/25 px-3 py-2 text-[11px] text-amber-200 leading-relaxed text-center">
              تنبيه: هذا التبويب لإنشاء <strong>حساب جديد منفصل</strong> فقط. لو عندك حساب Google (أو حساب مدير) وعايز تربط له اسم مستخدم وكلمة مرور بنفس صلاحياته، ادخل بـ Google أولاً ثم افتح <strong>إعدادات الحساب &gt; الأمان</strong>.
            </div>
            <div className="relative">
              <User className="w-4 h-4 text-slate-400 absolute right-3.5 top-3.5" />
              <input
                type="text"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="الاسم الكامل (اختياري)"
                className="w-full bg-white/[0.06] border border-white/[0.12] rounded-2xl pr-10 pl-4 py-3 text-sm text-slate-100 min-h-[46px]"
              />
            </div>
            <div className="relative">
              <User className="w-4 h-4 text-slate-400 absolute right-3.5 top-3.5" />
              <input
                type="text"
                required
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="username (إنجليزي وأرقام فقط)"
                className="w-full bg-white/[0.06] border border-white/[0.12] rounded-2xl pr-10 pl-4 py-3 text-sm text-slate-100 min-h-[46px]"
                dir="ltr"
              />
            </div>
            <div className="relative">
              <Lock className="w-4 h-4 text-slate-400 absolute right-3.5 top-3.5" />
              <input
                type="password"
                required
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="كلمة المرور (6 أحرف فأكثر)"
                className="w-full bg-white/[0.06] border border-white/[0.12] rounded-2xl pr-10 pl-4 py-3 text-sm text-slate-100 min-h-[46px]"
                dir="ltr"
              />
            </div>
            <p className="text-[11px] text-slate-400 leading-relaxed">
              تُدار كلمات المرور بأمان داخل Firebase Authentication ولا تُحفظ كنص صريح أبداً.
            </p>
            <button
              type="submit"
              disabled={loading}
              className="w-full flex items-center justify-center gap-2 rounded-2xl bg-sky-400 text-slate-950 font-bold py-3 text-sm hover:bg-sky-300 min-h-[48px] disabled:opacity-50"
            >
              {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <UserPlus className="w-4 h-4" />}
              <span>تسجيل حساب جديد</span>
            </button>
          </form>
        )}
        {tab === 'admin' && (
          <form onSubmit={(e) => void handleAdminSubmit(e)} className="space-y-3">
            <div className="rounded-2xl bg-amber-500/15 border border-amber-400/30 px-3.5 py-2.5 text-[11px] text-amber-100 leading-relaxed space-y-1">
              <div className="flex items-center gap-1.5 font-extrabold text-amber-200">
                <Crown className="w-3.5 h-3.5 shrink-0" />
                <span>دخول / تفعيل المالك باسم المستخدم فقط</span>
              </div>
              <p>
                غير مربوط بأي إيميل Gmail. لحماية حسابك لم نضع أي كلمة سر داخل الكود — اكتب كلمة السر التي تختارها (يفضّل اختيار كلمة سر قوية مختلفة عن أي كلمة سر شاركتها سابقاً). عند أول دخول سيُنشأ الحساب ويُقفل بمعرّفك الدائم، وبعدها يمكنك ربط أي حساب Google من <strong>إعدادات الحساب &gt; الأمان</strong> وتغيير كلمة السر بأمان.
              </p>
            </div>
            <div className="relative">
              <User className="w-4 h-4 text-amber-300 absolute right-3.5 top-3.5" />
              <input
                type="text"
                required
                value={adminUsername}
                onChange={(e) => setAdminUsername(e.target.value)}
                placeholder="Ahmed"
                className="w-full bg-white/[0.06] border border-amber-400/30 rounded-2xl pr-10 pl-4 py-3 text-sm text-slate-100 min-h-[46px]"
                dir="ltr"
              />
            </div>
            <div className="relative">
              <Lock className="w-4 h-4 text-amber-300 absolute right-3.5 top-3.5" />
              <input
                type="password"
                required
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="كلمة مرور المدير (6 أحرف فأكثر)"
                className="w-full bg-white/[0.06] border border-amber-400/30 rounded-2xl pr-10 pl-4 py-3 text-sm text-slate-100 min-h-[46px]"
                dir="ltr"
              />
            </div>
            <button
              type="submit"
              disabled={loading}
              className="w-full flex items-center justify-center gap-2 rounded-2xl bg-amber-400 text-slate-950 font-extrabold py-3 text-sm hover:bg-amber-300 min-h-[48px] disabled:opacity-50"
            >
              {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Crown className="w-4 h-4" />}
              <span>دخول / تفعيل حساب المدير</span>
            </button>
          </form>
        )}
      </div>
    </div>
  );
};
