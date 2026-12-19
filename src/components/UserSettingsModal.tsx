import React, { useEffect, useState } from 'react';
import { X, Upload, Save, LogOut, Wallet, Sparkles, User as UserIcon, Sliders } from 'lucide-react';
import { RobotCustomization } from '../types';

interface UserSettingsModalProps {
  open: boolean;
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
  onSaveProfile: (patch: { displayName: string; photoURL: string | null; robotName: string; userSystemPrompt: string }) => Promise<void>;
  onOpenFullCustomization: () => void;
  onOpenRecharge: () => void;
  onSignOut: () => Promise<void>;
  onClose: () => void;
}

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
  onOpenFullCustomization,
  onOpenRecharge,
  onSignOut,
  onClose,
}) => {
  const [name, setName] = useState(userDisplayName);
  const [robotName, setRobotName] = useState(customization.robotName);
  const [avatar, setAvatar] = useState<string | null>(userAvatarUrl);
  const [userPrompt, setUserPrompt] = useState(customization.userSystemPrompt || '');
  const [saving, setSaving] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setName(userDisplayName);
    setRobotName(customization.robotName);
    setAvatar(userAvatarUrl);
    setUserPrompt(customization.userSystemPrompt || '');
    setUploadError(null);
  }, [open, userDisplayName, userAvatarUrl, customization.robotName, customization.userSystemPrompt]);

  if (!open) return null;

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

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-black/70 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-label="إعدادات الحساب والمستخدم"
      onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div className="glass-panel w-full max-w-lg rounded-3xl p-6 shadow-2xl space-y-5 max-h-[90dvh] overflow-y-auto">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-lg font-extrabold text-slate-100">إعدادات حسابك والذكاء الاصطناعي</h2>
            <p className="text-xs text-slate-400 mt-0.5 truncate">{userEmail || 'حساب مستخدم'}</p>
          </div>
          <button type="button" onClick={onClose} className="glass-button p-2 rounded-xl text-slate-300 min-h-[40px] min-w-[40px] flex items-center justify-center" aria-label="إغلاق">
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Credits card */}
        <div className="glass-surface rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <Wallet className="w-5 h-5 text-sky-300 shrink-0" />
            <div>
              <div className="text-xs font-bold text-slate-100">
                {isAdmin ? 'رصيد غير محدود (حساب المطور)' : `الرصيد المتبقي اليوم: ${remainingCredits} نقطة`}
              </div>
              {!isAdmin && (
                <div className="text-[11px] text-slate-400 tabular-nums mt-0.5">
                  الحد اليومي: {dailyLimit} (مستخدم: {dailyUsed}) · رصيد إضافي: {bonusCredits} · خطة: {planName}
                </div>
              )}
            </div>
          </div>
          {!isAdmin && (
            <button
              type="button"
              onClick={() => { onClose(); onOpenRecharge(); }}
              className="rounded-xl bg-sky-400 text-slate-950 font-bold px-3.5 py-2 text-xs hover:bg-sky-300 min-h-[38px]"
            >
              شحن الرصيد والخطط
            </button>
          )}
        </div>

        <form onSubmit={(e) => void handleSave(e)} className="space-y-4">
          {/* Avatar Upload */}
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
              <input type="text" maxLength={60} value={name} onChange={(e) => setName(e.target.value)} className="w-full bg-white/[0.06] border border-white/[0.12] rounded-2xl px-4 py-2.5 text-sm text-slate-100 min-h-[44px]" />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1.5">اسم المساعد (الروبوت)</label>
              <input type="text" maxLength={32} value={robotName} onChange={(e) => setRobotName(e.target.value)} className="w-full bg-white/[0.06] border border-white/[0.12] rounded-2xl px-4 py-2.5 text-sm text-slate-100 min-h-[44px]" />
            </div>
          </div>

          {/* Personal AI System Prompt */}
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
            <button type="submit" disabled={saving} className="flex-1 flex items-center justify-center gap-2 rounded-2xl bg-sky-400 text-slate-950 font-bold py-3 text-sm hover:bg-sky-300 min-h-[46px] disabled:opacity-50">
              <Save className="w-4 h-4" />
              <span>{saving ? 'جاري الحفظ...' : 'حفظ الإعدادات'}</span>
            </button>
            <button type="button" onClick={() => { onClose(); onOpenFullCustomization(); }} className="glass-button rounded-2xl px-4 py-3 text-xs font-semibold text-slate-200 flex items-center gap-1.5 min-h-[46px]">
              <Sliders className="w-4 h-4" />
              <span>مزيد من الإعدادات</span>
            </button>
          </div>
        </form>

        <div className="pt-3 border-t border-white/[0.08] flex justify-end">
          <button
            type="button"
            onClick={() => { onClose(); void onSignOut(); }}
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
