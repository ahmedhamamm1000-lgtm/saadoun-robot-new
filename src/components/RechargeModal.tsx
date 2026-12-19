import React, { useState } from 'react';
import { X, Wallet, Upload, CheckCircle2, Loader2, Copy, Send } from 'lucide-react';
import { doc, serverTimestamp, setDoc } from 'firebase/firestore';
import { db } from '../lib/firebase';
import { PricingPlan } from '../types';

interface RechargeModalProps {
  open: boolean;
  userUid: string | null;
  userDisplayName: string;
  vodafoneCashNumber: string;
  plans: PricingPlan[];
  remainingCredits: number;
  dailyLimit: number;
  reasonMessage?: string | null;
  onRequireSignIn: () => void;
  onClose: () => void;
}

function compressScreenshot(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const c = document.createElement('canvas');
        const max = 820;
        const scale = Math.min(1, max / Math.max(img.width, img.height));
        c.width = Math.round(img.width * scale);
        c.height = Math.round(img.height * scale);
        c.getContext('2d')?.drawImage(img, 0, 0, c.width, c.height);
        resolve(c.toDataURL('image/jpeg', 0.65));
      };
      img.onerror = reject;
      img.src = String(reader.result);
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

export const RechargeModal: React.FC<RechargeModalProps> = ({
  open,
  userUid,
  userDisplayName,
  vodafoneCashNumber,
  plans,
  remainingCredits,
  dailyLimit,
  reasonMessage,
  onRequireSignIn,
  onClose,
}) => {
  const [selectedPlanId, setSelectedPlanId] = useState<string>(plans[0]?.id || 'pro_monthly');
  const [senderPhone, setSenderPhone] = useState('');
  const [note, setNote] = useState('');
  const [screenshotDataUrl, setScreenshotDataUrl] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  const selectedPlan = plans.find((p) => p.id === selectedPlanId) || plans[0];

  const handleCopyNumber = async () => {
    try {
      await navigator.clipboard.writeText(vodafoneCashNumber);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch { /* ignore */ }
  };

  const handleUploadScreenshot = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    try {
      const compressed = await compressScreenshot(file);
      if (compressed.length > 520000) {
        setError('حجم الصورة لا يزال كبيراً، اختر صورة أصغر أو أوضح للتحويل.');
        return;
      }
      setScreenshotDataUrl(compressed);
    } catch {
      setError('تعذر قراءة الصورة المرفقة.');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!userUid) {
      onClose();
      onRequireSignIn();
      return;
    }
    if (!selectedPlan) return;
    if (!senderPhone.trim()) {
      setError('أدخل رقم فودافون كاش الذي قمت بالتحويل منه.');
      return;
    }
    if (!screenshotDataUrl) {
      setError('يرجى إرفاق صورة (سكرين شوت) لإيصال التحويل.');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const reqId = `req_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      await setDoc(doc(db, 'rechargeRequests', reqId), {
        id: reqId,
        ownerId: userUid,
        userDisplayName: (userDisplayName || 'مستخدم').slice(0, 80),
        planId: selectedPlan.id.slice(0, 64),
        planName: selectedPlan.name.slice(0, 80),
        amountEgp: Number(selectedPlan.priceEgp),
        creditsToAdd: Math.round(selectedPlan.credits),
        newDailyLimit: Math.round(selectedPlan.dailyLimit),
        senderPhone: senderPhone.trim().slice(0, 32),
        note: note.trim().slice(0, 400),
        screenshotDataUrl,
        status: 'pending',
        adminNote: '',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setSubmitted(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر إرسال طلب الشحن، تأكد من الاتصال بالإنترنت.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[110] flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-label="الخطط وشحن الرصيد"
      onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div className="glass-panel w-full max-w-2xl rounded-3xl p-6 shadow-2xl space-y-5 max-h-[92dvh] overflow-y-auto">
        <div className="flex items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <Wallet className="w-5 h-5 text-sky-300" />
              <h2 className="text-lg font-extrabold text-slate-100">شحن الرصيد والخطط المتاحة</h2>
            </div>
            <p className="text-xs text-slate-400 mt-1">
              {reasonMessage || `رصيدك الحالي المتبقي: ${remainingCredits} نقطة (الحد اليومي: ${dailyLimit} نقطة)`}
            </p>
          </div>
          <button type="button" onClick={onClose} className="glass-button p-2 rounded-xl text-slate-300 min-h-[40px] min-w-[40px] flex items-center justify-center" aria-label="إغلاق">
            <X className="w-4 h-4" />
          </button>
        </div>

        {submitted ? (
          <div className="glass-surface rounded-3xl p-8 text-center space-y-3">
            <CheckCircle2 className="w-12 h-12 text-emerald-400 mx-auto" />
            <h3 className="text-base font-bold text-slate-100">تم إرسال طلب الشحن بنجاح!</h3>
            <p className="text-xs text-slate-300 leading-relaxed max-w-md mx-auto">
              وصل طلبك مع صورة التحويل إلى لوحة الإدارة. بمجرد مراجعة وصول المبلغ على فودافون كاش سيتم تفعيل الرصيد لحسابك فوراً.
            </p>
            <button type="button" onClick={() => { setSubmitted(false); onClose(); }} className="rounded-xl bg-sky-400 text-slate-950 font-bold px-6 py-2.5 text-xs min-h-[42px]">
              حسناً
            </button>
          </div>
        ) : (
          <form onSubmit={(e) => void handleSubmit(e)} className="space-y-5">
            {/* Plans Grid */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              {plans.map((p) => {
                const active = p.id === selectedPlan?.id;
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setSelectedPlanId(p.id)}
                    className={`rounded-2xl p-4 text-right transition-all border ${
                      active
                        ? 'bg-sky-400/18 border-sky-400 text-slate-100'
                        : 'glass-surface border-white/10 text-slate-300 hover:border-white/25'
                    }`}
                  >
                    <div className="text-sm font-bold">{p.name}</div>
                    <div className="text-xl font-extrabold text-sky-300 tabular-nums mt-1">{p.priceEgp} ج.م</div>
                    <div className="text-[11px] text-slate-300 mt-1 tabular-nums">+{p.credits} نقطة رصيد</div>
                    <div className="text-[11px] text-slate-400 tabular-nums">حد يومي: {p.dailyLimit}</div>
                    <p className="text-[11px] text-slate-400 mt-1.5 leading-relaxed">{p.description}</p>
                  </button>
                );
              })}
            </div>

            {/* Vodafone Cash Transfer Number */}
            <div className="glass-surface rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="text-xs font-bold text-slate-100">حوّل المبلغ على رقم فودافون كاش التالي:</div>
                <div className="text-lg font-extrabold font-mono text-emerald-300 mt-1 tabular-nums" dir="ltr">
                  {vodafoneCashNumber || 'لم يُحدد الرقم بعد من الإدارة'}
                </div>
              </div>
              {vodafoneCashNumber && (
                <button type="button" onClick={() => void handleCopyNumber()} className="glass-button rounded-xl px-3.5 py-2 text-xs font-semibold text-sky-200 flex items-center gap-1.5 min-h-[40px]">
                  <Copy className="w-3.5 h-3.5" />
                  <span>{copied ? 'تم النسخ!' : 'نسخ الرقم'}</span>
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1.5">رقم الموبايل المحوّل منه</label>
                <input
                  type="tel"
                  required
                  value={senderPhone}
                  onChange={(e) => setSenderPhone(e.target.value)}
                  placeholder="010XXXXXXXX"
                  dir="ltr"
                  className="w-full bg-white/[0.06] border border-white/[0.12] rounded-2xl px-4 py-2.5 text-sm text-slate-100 min-h-[44px]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1.5">ملاحظة (اختياري)</label>
                <input
                  type="text"
                  maxLength={200}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="وقت التحويل أو أي ملاحظة"
                  className="w-full bg-white/[0.06] border border-white/[0.12] rounded-2xl px-4 py-2.5 text-sm text-slate-100 min-h-[44px]"
                />
              </div>
            </div>

            {/* Screenshot Attachment */}
            <div className="glass-surface rounded-2xl p-4 flex flex-wrap items-center gap-4">
              {screenshotDataUrl && (
                <img src={screenshotDataUrl} alt="إيصال التحويل" className="w-20 h-20 rounded-xl object-cover border border-white/15 shrink-0" />
              )}
              <div className="flex-1 min-w-[180px] space-y-1.5">
                <label className="glass-button inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-xs font-bold text-slate-100 cursor-pointer min-h-[42px]">
                  <Upload className="w-4 h-4" />
                  <span>{screenshotDataUrl ? 'تغيير السكرين شوت' : 'إرفاق سكرين شوت التحويل'}</span>
                  <input type="file" accept="image/*" onChange={(e) => void handleUploadScreenshot(e)} className="hidden" />
                </label>
                <p className="text-[11px] text-slate-400">يتم ضغط الصورة تلقائياً وإرسالها بأمان لمراجعة مدير النظام.</p>
              </div>
            </div>

            {error && (
              <div className="rounded-2xl bg-red-500/15 border border-red-400/30 px-4 py-2.5 text-xs text-red-200">{error}</div>
            )}

            <button
              type="submit"
              disabled={submitting || !selectedPlan}
              className="w-full flex items-center justify-center gap-2 rounded-2xl bg-sky-400 text-slate-950 font-bold py-3 text-sm hover:bg-sky-300 min-h-[48px] disabled:opacity-50"
            >
              {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
              <span>إرسال طلب الشحن ({selectedPlan ? `${selectedPlan.priceEgp} ج.م` : ''})</span>
            </button>
          </form>
        )}
      </div>
    </div>
  );
};
