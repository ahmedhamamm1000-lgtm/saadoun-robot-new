import React, { useState } from 'react';
import { X, Mail, Lock, User, LogIn, UserPlus, Loader2, AlertCircle, ShieldCheck, Eye, EyeOff } from 'lucide-react';
import {
  createUserWithEmailAndPassword,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  updateProfile,
  type User as FirebaseUser,
} from 'firebase/auth';
import { doc, getDoc, serverTimestamp, setDoc } from 'firebase/firestore';
import { ADMIN_AUTH_EMAIL, ADMIN_USERNAME, auth, db, googleProvider, OWNER_LOCK_DOC_ID } from '../lib/firebase';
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

type AuthTab = 'google' | 'credentials' | 'username_signup';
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

  let locked = false;
  try {
    const lockRef = doc(db, 'ownerLock', OWNER_LOCK_DOC_ID);
    const lockSnap = await getDoc(lockRef);
    if (!lockSnap.exists()) {
      await setDoc(lockRef, {
        ownerUid: fbUser.uid,
        username: ADMIN_USERNAME,
        createdAt: serverTimestamp(),
      });
      locked = true;
    } else {
      locked = lockSnap.data().ownerUid === fbUser.uid;
    }
  } catch {
    return false;
  }

  // Only AFTER /ownerLock/ahmed1 is bound to this UID (so isAdmin() is true in Firestore rules),
  // repair /usernames/ahmed1 if it was missing or pointed to a stale legacy email.
  if (locked) {
    try {
      const unameRef = doc(db, 'usernames', ADMIN_USERNAME);
      const unameSnap = await getDoc(unameRef);
      if (
        !unameSnap.exists() ||
        unameSnap.data().uid !== fbUser.uid ||
        String(unameSnap.data().email || '').trim().toLowerCase() !== ADMIN_AUTH_EMAIL.toLowerCase()
      ) {
        await setDoc(unameRef, {
          uid: fbUser.uid,
          email: ADMIN_AUTH_EMAIL,
          createdAt: serverTimestamp(),
        });
      }
    } catch {
      // non-fatal username sync
    }
  }

  return locked;
}

export const AuthModal: React.FC<AuthModalProps> = ({ open, onClose, onSuccess }) => {
  const [tab, setTab] = useState<AuthTab>('google');
  const [mode, setMode] = useState<AuthMode>('login');
  const [identifier, setIdentifier] = useState('');
  const [email, setEmail] = useState('');
  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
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

    const isPrimaryOwnerLogin = parsed.kind === 'username' && parsed.value === ADMIN_USERNAME;

    setLoading(true);
    try {
      let targetEmail = parsed.value;
      let foundUsernameDoc = false;
      if (parsed.kind === 'username') {
        if (isPrimaryOwnerLogin) {
          targetEmail = ADMIN_AUTH_EMAIL;
          foundUsernameDoc = true;
        } else {
          try {
            const mapSnap = await getDoc(doc(db, 'usernames', parsed.value));
            if (mapSnap.exists() && typeof mapSnap.data().email === 'string' && mapSnap.data().email.trim()) {
              targetEmail = String(mapSnap.data().email).trim().toLowerCase();
              foundUsernameDoc = true;
            } else {
              targetEmail = getSyntheticEmailForUsername(parsed.value);
            }
          } catch {
            targetEmail = getSyntheticEmailForUsername(parsed.value);
          }
        }
      }

      const cred = await signInWithEmailAndPassword(auth, targetEmail, password);
      const signedInUser = cred.user;
      await signedInUser.reload().catch(() => undefined);
      await signedInUser.getIdToken(true).catch(() => undefined);
      if (isPrimaryOwnerLogin) {
        await ensurePrimaryOwnerLock(signedInUser);
      }
      if (parsed.kind === 'username' && !foundUsernameDoc && !isPrimaryOwnerLogin) {
        setNotice(`تم الدخول بالحساب باسم @${parsed.value}. يمكنك ربط حساب Google من إعدادات الحساب > الأمان.`);
      }
      onSuccess();
      onClose();
    } catch (err) {
      const code = (err as { code?: string })?.code || '';
      if (code.includes('user-not-found') && isPrimaryOwnerLogin) {
        setError(`حساب ${ADMIN_USERNAME} غير موجود بعد. افتح تبويب «حساب جديد» واكتب اسم المستخدم ${ADMIN_USERNAME} وكلمة مرورك لإنشائه لأول مرة.`);
      } else if (code.includes('invalid-credential') || code.includes('wrong-password') || code.includes('user-not-found')) {
        setError(
          isPrimaryOwnerLogin
            ? `كلمة المرور غير صحيحة لحساب ${ADMIN_USERNAME}، أو الحساب غير موجود بعد. لو دي أول مرة افتح تبويب «حساب جديد» واكتب ${ADMIN_USERNAME} وكلمة مرورك. ولو الحساب اتسجّل قبل كده بكلمة مرور تانية، احذفه من Firebase Console > Authentication > Users ثم أعد إنشاؤه.`
            : parsed.kind === 'username'
              ? `تعذر الدخول باسم المستخدم (@${parsed.value}). تأكد من كلمة المرور أو أنشئ الحساب من تبويب «حساب جديد».`
              : 'بيانات الدخول غير صحيحة. لو كنت سجلت بحساب Google لأول مرة ولم تضف كلمة مرور بعد، اضغط «Google» للدخول ثم أضف كلمة مرور من «إعدادات الحساب > الأمان والدخول».'
        );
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
      setError(`لإنشاء حساب ${ADMIN_USERNAME} لأول مرة، استخدم تبويب «حساب جديد» بالأعلى واكتب اسم المستخدم ${ADMIN_USERNAME} وكلمة المرور (بدون بريد)، أو استخدم تبويب «دخول» إن كان الحساب موجوداً بالفعل.`);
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
    if (!isValidUsername(cleanUser)) {
      setError('اسم المستخدم يجب أن يكون 3 أحرف إنجليزية أو أرقام على الأقل (بدون مسافات).');
      return;
    }
    if (password.length < 6) {
      setError('كلمة المرور يجب ألا تقل عن 6 أحرف.');
      return;
    }
    const isPrimaryOwnerSignup = cleanUser === ADMIN_USERNAME;
    setLoading(true);
    const syntheticEmail = isPrimaryOwnerSignup ? ADMIN_AUTH_EMAIL : getSyntheticEmailForUsername(cleanUser);
    try {
      const existingMap = await getDoc(doc(db, 'usernames', cleanUser));
      const existingEmail = existingMap.exists() ? String(existingMap.data().email || '').trim().toLowerCase() : '';
      const isStaleLegacyPrimaryMapping = isPrimaryOwnerSignup && existingEmail !== ADMIN_AUTH_EMAIL.toLowerCase();
      if (existingMap.exists() && !isStaleLegacyPrimaryMapping) {
        setError(
          isPrimaryOwnerSignup
            ? `اسم المستخدم @${ADMIN_USERNAME} مسجّل بالفعل في قاعدة البيانات. استخدم تبويب «دخول»، أو لو نسيت كلمة مروره احذفه من Firebase Console > Authentication > Users ثم أعد إنشاء الحساب هنا.`
            : 'اسم المستخدم هذا محجوز بالفعل، اختر اسماً آخر.'
        );
        setLoading(false);
        return;
      }
      const cred = await createUserWithEmailAndPassword(auth, syntheticEmail, password);
      const safeDisplay = (displayName.trim() || (isPrimaryOwnerSignup ? 'Ahmed' : cleanUser)).slice(0, 60);
      await updateProfile(cred.user, { displayName: safeDisplay });
      await cred.user.reload().catch(() => undefined);
      await cred.user.getIdToken(true).catch(() => undefined);
      if (isPrimaryOwnerSignup) {
        await ensurePrimaryOwnerLock(cred.user);
      } else {
        await setDoc(doc(db, 'usernames', cleanUser), {
          uid: cred.user.uid,
          email: syntheticEmail,
          createdAt: serverTimestamp(),
        });
      }
      onSuccess();
      onClose();
    } catch (err) {
      const code = (err as { code?: string })?.code || '';
      if (isPrimaryOwnerSignup && code.includes('email-already-in-use')) {
        setError(`حساب @${ADMIN_USERNAME} مسجّل بالفعل في Firebase Authentication. استخدم تبويب «دخول» بكلمة مرورك، أو احذفه من Firebase Console > Authentication > Users ثم أعد إنشاؤه.`);
      } else {
        setError(getArabicAccountLinkError(err));
      }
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
        <div className="grid grid-cols-3 gap-1 glass-surface rounded-2xl p-1 text-xs font-bold">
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
                    type={showPassword ? 'text' : 'password'}
                    required
                    minLength={6}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="كلمة المرور (6 أحرف فأكثر)"
                    className="w-full bg-white/[0.06] border border-white/[0.12] rounded-2xl pr-10 pl-10 py-3 text-sm text-slate-100 min-h-[46px]"
                    dir="ltr"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    className="absolute left-3 top-3 text-slate-400 hover:text-slate-200 p-0.5"
                    aria-label={showPassword ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'}
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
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
                    type={showPassword ? 'text' : 'password'}
                    required
                    minLength={6}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="كلمة المرور (6 أحرف فأكثر)"
                    className="w-full bg-white/[0.06] border border-white/[0.12] rounded-2xl pr-10 pl-10 py-3 text-sm text-slate-100 min-h-[46px]"
                    dir="ltr"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    className="absolute left-3 top-3 text-slate-400 hover:text-slate-200 p-0.5"
                    aria-label={showPassword ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'}
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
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
            <div className="rounded-2xl bg-sky-500/10 border border-sky-400/25 px-3 py-2 text-[11px] text-sky-100 leading-relaxed text-center">
              أنشئ حسابك باسم مستخدم وكلمة مرور مباشرة؛ وبعد الدخول يمكنك ربط أي حساب Google من <strong>إعدادات الحساب &gt; الأمان</strong>.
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
                type={showPassword ? 'text' : 'password'}
                required
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="كلمة المرور (6 أحرف فأكثر)"
                className="w-full bg-white/[0.06] border border-white/[0.12] rounded-2xl pr-10 pl-10 py-3 text-sm text-slate-100 min-h-[46px]"
                dir="ltr"
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                className="absolute left-3 top-3 text-slate-400 hover:text-slate-200 p-0.5"
                aria-label={showPassword ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'}
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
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
      </div>
    </div>
  );
};
