import React, { useState } from 'react';
import { X, Mail, Lock, User, LogIn, UserPlus, Loader2, AlertCircle } from 'lucide-react';
import {
  createUserWithEmailAndPassword,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  updateProfile,
} from 'firebase/auth';
import { doc, getDoc, serverTimestamp, setDoc } from 'firebase/firestore';
import { auth, db, googleProvider } from '../lib/firebase';

interface AuthModalProps {
  open: boolean;
  onClose: () => void;
  onSuccess: () => void;
}

type AuthTab = 'google' | 'email' | 'username';
type AuthMode = 'login' | 'signup';

function sanitizeUsername(raw: string): string {
  return raw.trim().toLowerCase().replace(/[^a-z0-9_.-]/g, '');
}

function getArabicAuthError(err: unknown): string {
  const code = (err as { code?: string })?.code || '';
  if (code.includes('invalid-credential') || code.includes('wrong-password')) return 'البريد أو اسم المستخدم أو كلمة المرور غير صحيحة.';
  if (code.includes('user-not-found')) return 'الحساب غير موجود. يمكنك إنشاء حساب جديد.';
  if (code.includes('email-already-in-use')) return 'هذا البريد أو اسم المستخدم مستخدم بالفعل.';
  if (code.includes('weak-password')) return 'كلمة المرور ضعيفة، يجب ألا تقل عن 6 أحرف.';
  if (code.includes('invalid-email')) return 'صيغة البريد الإلكتروني غير صحيحة.';
  if (code.includes('operation-not-allowed')) return 'طريقة تسجيل الدخول هذه غير مفعّلة بعد في إعدادات Firebase Auth (فعّل Email/Password من Firebase Console).';
  if (code.includes('popup-closed-by-user')) return 'تم إغلاق نافذة تسجيل الدخول.';
  if (code.includes('popup-blocked')) return 'المتصفح حظر نافذة تسجيل الدخول. اسمح بالنوافذ المنبثقة لهذا الموقع وحاول مرة أخرى.';
  if (code.includes('network-request-failed')) return 'تعذر الاتصال بخادم تسجيل الدخول، تحقق من اتصالك بالإنترنت.';
  if (code.includes('too-many-requests')) return 'محاولات كثيرة متتالية، انتظر قليلاً ثم أعد المحاولة.';
  return err instanceof Error ? err.message : 'تعذر إتمام تسجيل الدخول حالياً.';
}

export const AuthModal: React.FC<AuthModalProps> = ({ open, onClose, onSuccess }) => {
  const [tab, setTab] = useState<AuthTab>('google');
  const [mode, setMode] = useState<AuthMode>('login');
  const [email, setEmail] = useState('');
  const [username, setUsername] = useState('');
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
      setError(getArabicAuthError(err));
    } finally {
      setLoading(false);
    }
  };

  const handleEmailSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    const cleanEmail = email.trim();
    if (!cleanEmail || password.length < 6) {
      setError('أدخل بريداً إلكترونياً صحيحاً وكلمة مرور من 6 أحرف على الأقل.');
      return;
    }
    setLoading(true);
    try {
      if (mode === 'login') {
        await signInWithEmailAndPassword(auth, cleanEmail, password);
      } else {
        const cred = await createUserWithEmailAndPassword(auth, cleanEmail, password);
        if (displayName.trim()) {
          await updateProfile(cred.user, { displayName: displayName.trim().slice(0, 60) });
        }
      }
      onSuccess();
      onClose();
    } catch (err) {
      setError(getArabicAuthError(err));
    } finally {
      setLoading(false);
    }
  };

  const handleUsernameSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    const cleanUser = sanitizeUsername(username);
    if (cleanUser.length < 3) {
      setError('اسم المستخدم يجب أن يكون 3 أحرف إنجليزية أو أرقام على الأقل (بدون مسافات).');
      return;
    }
    if (password.length < 6) {
      setError('كلمة المرور يجب ألا تقل عن 6 أحرف.');
      return;
    }
    setLoading(true);
    const syntheticEmail = `${cleanUser}@user.saadoun.local`;
    try {
      if (mode === 'signup') {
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
      } else {
        let loginEmail = syntheticEmail;
        try {
          const mapSnap = await getDoc(doc(db, 'usernames', cleanUser));
          if (mapSnap.exists() && mapSnap.data().email) {
            loginEmail = String(mapSnap.data().email);
          }
        } catch {
          // Use syntheticEmail fallback
        }
        await signInWithEmailAndPassword(auth, loginEmail, password);
      }
      onSuccess();
      onClose();
    } catch (err) {
      setError(getArabicAuthError(err));
    } finally {
      setLoading(false);
    }
  };

  const handleResetPassword = async () => {
    if (!email.trim()) {
      setError('اكتب بريدك الإلكتروني أولاً لإرسال رابط إعادة تعيين كلمة المرور.');
      return;
    }
    setError(null);
    try {
      await sendPasswordResetEmail(auth, email.trim());
      setNotice('تم إرسال رابط إعادة تعيين كلمة المرور إلى بريدك الإلكتروني.');
    } catch (err) {
      setError(getArabicAuthError(err));
    }
  };

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-black/70 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-label="تسجيل الدخول"
      onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div className="glass-panel w-full max-w-md rounded-3xl p-6 shadow-2xl space-y-5">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-lg font-extrabold text-slate-100">تسجيل الدخول / إنشاء حساب</h2>
            <p className="text-xs text-slate-400 mt-0.5">اختر طريقة الدخول المناسبة لك</p>
          </div>
          <button type="button" onClick={onClose} className="glass-button p-2 rounded-xl text-slate-300 min-h-[40px] min-w-[40px] flex items-center justify-center" aria-label="إغلاق">
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Auth method tabs */}
        <div className="grid grid-cols-3 gap-1.5 glass-surface rounded-2xl p-1 text-xs font-bold">
          <button type="button" onClick={() => { setTab('google'); setError(null); setNotice(null); }} className={`rounded-xl py-2 transition-colors min-h-[38px] ${tab === 'google' ? 'bg-sky-400 text-slate-950' : 'text-slate-300'}`}>
            Google
          </button>
          <button type="button" onClick={() => { setTab('email'); setError(null); setNotice(null); }} className={`rounded-xl py-2 transition-colors min-h-[38px] ${tab === 'email' ? 'bg-sky-400 text-slate-950' : 'text-slate-300'}`}>
            بريد وكلمة سر
          </button>
          <button type="button" onClick={() => { setTab('username'); setError(null); setNotice(null); }} className={`rounded-xl py-2 transition-colors min-h-[38px] ${tab === 'username' ? 'bg-sky-400 text-slate-950' : 'text-slate-300'}`}>
            اسم مستخدم
          </button>
        </div>

        {error && (
          <div className="flex items-start gap-2 rounded-2xl bg-red-500/15 border border-red-400/30 px-3.5 py-2.5 text-xs text-red-200 leading-relaxed">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}
        {notice && (
          <div className="rounded-2xl bg-emerald-500/15 border border-emerald-400/30 px-3.5 py-2.5 text-xs text-emerald-200">
            {notice}
          </div>
        )}

        {tab === 'google' && (
          <div className="space-y-4 py-2 text-center">
            <p className="text-xs text-slate-300 leading-relaxed">
              سجّل دخولك بسرعة وأمان باستخدام حساب Google الخاص بك لمزامنة رصيدك ومحادثاتك وتفضيلاتك.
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
          </div>
        )}

        {tab === 'email' && (
          <form onSubmit={(e) => void handleEmailSubmit(e)} className="space-y-3">
            <div className="flex items-center justify-center gap-4 text-xs pb-1">
              <button type="button" onClick={() => setMode('login')} className={`font-bold ${mode === 'login' ? 'text-sky-300 underline underline-offset-4' : 'text-slate-400'}`}>دخول لحساب حالي</button>
              <button type="button" onClick={() => setMode('signup')} className={`font-bold ${mode === 'signup' ? 'text-sky-300 underline underline-offset-4' : 'text-slate-400'}`}>إنشاء حساب جديد</button>
            </div>

            {mode === 'signup' && (
              <div className="relative">
                <User className="w-4 h-4 text-slate-400 absolute right-3.5 top-3.5" />
                <input type="text" value={displayName} onChange={(e) => setDisplayName(e.target.value)} placeholder="اسمك المعروض" className="w-full bg-white/[0.06] border border-white/[0.12] rounded-2xl pr-10 pl-4 py-3 text-sm text-slate-100 min-h-[46px]" />
              </div>
            )}

            <div className="relative">
              <Mail className="w-4 h-4 text-slate-400 absolute right-3.5 top-3.5" />
              <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="البريد الإلكتروني" className="w-full bg-white/[0.06] border border-white/[0.12] rounded-2xl pr-10 pl-4 py-3 text-sm text-slate-100 min-h-[46px]" dir="ltr" />
            </div>

            <div className="relative">
              <Lock className="w-4 h-4 text-slate-400 absolute right-3.5 top-3.5" />
              <input type="password" required minLength={6} value={password} onChange={(e) => setPassword(e.target.value)} placeholder="كلمة المرور (6 أحرف فأكثر)" className="w-full bg-white/[0.06] border border-white/[0.12] rounded-2xl pr-10 pl-4 py-3 text-sm text-slate-100 min-h-[46px]" dir="ltr" />
            </div>

            {mode === 'login' && (
              <button type="button" onClick={() => void handleResetPassword()} className="text-[11px] text-sky-300 hover:underline">
                نسيت كلمة المرور؟
              </button>
            )}

            <button type="submit" disabled={loading} className="w-full flex items-center justify-center gap-2 rounded-2xl bg-sky-400 text-slate-950 font-bold py-3 text-sm hover:bg-sky-300 min-h-[48px] disabled:opacity-50">
              {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : mode === 'login' ? <LogIn className="w-4 h-4" /> : <UserPlus className="w-4 h-4" />}
              <span>{mode === 'login' ? 'دخول بالبريد الإلكتروني' : 'إنشاء الحساب الآن'}</span>
            </button>
          </form>
        )}

        {tab === 'username' && (
          <form onSubmit={(e) => void handleUsernameSubmit(e)} className="space-y-3">
            <div className="flex items-center justify-center gap-4 text-xs pb-1">
              <button type="button" onClick={() => setMode('login')} className={`font-bold ${mode === 'login' ? 'text-sky-300 underline underline-offset-4' : 'text-slate-400'}`}>دخول باسم المستخدم</button>
              <button type="button" onClick={() => setMode('signup')} className={`font-bold ${mode === 'signup' ? 'text-sky-300 underline underline-offset-4' : 'text-slate-400'}`}>حساب جديد باسم مستخدم</button>
            </div>

            {mode === 'signup' && (
              <div className="relative">
                <User className="w-4 h-4 text-slate-400 absolute right-3.5 top-3.5" />
                <input type="text" value={displayName} onChange={(e) => setDisplayName(e.target.value)} placeholder="الاسم الكامل (اختياري)" className="w-full bg-white/[0.06] border border-white/[0.12] rounded-2xl pr-10 pl-4 py-3 text-sm text-slate-100 min-h-[46px]" />
              </div>
            )}

            <div className="relative">
              <User className="w-4 h-4 text-slate-400 absolute right-3.5 top-3.5" />
              <input type="text" required value={username} onChange={(e) => setUsername(e.target.value)} placeholder="username (إنجليزي وأرقام فقط)" className="w-full bg-white/[0.06] border border-white/[0.12] rounded-2xl pr-10 pl-4 py-3 text-sm text-slate-100 min-h-[46px]" dir="ltr" />
            </div>

            <div className="relative">
              <Lock className="w-4 h-4 text-slate-400 absolute right-3.5 top-3.5" />
              <input type="password" required minLength={6} value={password} onChange={(e) => setPassword(e.target.value)} placeholder="كلمة المرور (6 أحرف فأكثر)" className="w-full bg-white/[0.06] border border-white/[0.12] rounded-2xl pr-10 pl-4 py-3 text-sm text-slate-100 min-h-[46px]" dir="ltr" />
            </div>

            <p className="text-[11px] text-slate-400 leading-relaxed">
              تُدار كلمات المرور بأمان داخل Firebase Authentication ولا تُحفظ كنص صريح أبداً.
            </p>

            <button type="submit" disabled={loading} className="w-full flex items-center justify-center gap-2 rounded-2xl bg-sky-400 text-slate-950 font-bold py-3 text-sm hover:bg-sky-300 min-h-[48px] disabled:opacity-50">
              {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : mode === 'login' ? <LogIn className="w-4 h-4" /> : <UserPlus className="w-4 h-4" />}
              <span>{mode === 'login' ? 'دخول' : 'تسجيل باسم المستخدم'}</span>
            </button>
          </form>
        )}
      </div>
    </div>
  );
};
