import React, { useState } from 'react';
import { Upload, Plus, Trash2, Sparkles, User, Download, Sun, Moon, Mic, ShieldAlert } from 'lucide-react';
import {
  MemoryFact,
  RobotAccessory,
  RobotCustomization,
  FaceTheme,
  VoiceOption,
  SttProvider,
  TtsProvider,
  VoiceInteractionMode,
} from '../types';
import { DEFAULT_ACCESSORIES, FACE_THEMES, PERMANENT_DEVELOPER_NAME, VOICE_OPTIONS } from '../lib/persona';
import {
  clearAllAccessories,
  formatAccessoriesArabic,
  normalizeAccessories,
  primaryAccessoryFromList,
  toggleAccessory,
  wearAllAccessories,
  WEARABLE_ACCESSORIES,
} from '../lib/accessories';
import { exportMemoriesJson } from '../lib/indexedDb';
import { ConfirmDialog } from './ConfirmDialog';

interface CustomizationPanelProps {
  customization: RobotCustomization;
  memories: MemoryFact[];
  isSignedIn: boolean;
  onChangeCustomization: (patch: Partial<RobotCustomization>) => void;
  onAddMemory: (content: string, category: MemoryFact['category']) => void;
  onDeleteMemory: (id: string) => void;
  onDeleteAllMemories: () => void;
}

function resizeImageFile(file: File, maxSize = 360): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        const scale = Math.min(1, maxSize / Math.max(img.width, img.height));
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        const ctx = canvas.getContext('2d');
        ctx?.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL('image/jpeg', 0.82));
      };
      img.onerror = reject;
      img.src = String(reader.result);
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

export const CustomizationPanel: React.FC<CustomizationPanelProps> = ({
  customization,
  memories,
  isSignedIn,
  onChangeCustomization,
  onAddMemory,
  onDeleteMemory,
  onDeleteAllMemories,
}) => {
  const [newMemory, setNewMemory] = useState('');
  const [memoryCategory, setMemoryCategory] = useState<MemoryFact['category']>('preference');
  const [confirmClearAll, setConfirmClearAll] = useState(false);

  const w = typeof window !== 'undefined' ? (window as unknown as { SpeechRecognition?: unknown; webkitSpeechRecognition?: unknown }) : {};
  const webSpeechSttSupported = Boolean(w.SpeechRecognition || w.webkitSpeechRecognition);
  const localTtsSupported = typeof window !== 'undefined' && 'speechSynthesis' in window;

  const handleUploadRobotAvatar = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const dataUrl = await resizeImageFile(file, 420);
    onChangeCustomization({ robotAvatarDataUrl: dataUrl, useCustomRobotAvatar: true });
  };

  const handleUploadUserAvatar = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const dataUrl = await resizeImageFile(file, 300);
    onChangeCustomization({ userAvatarDataUrl: dataUrl });
  };

  const handleAddMemory = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newMemory.trim();
    if (!trimmed || !customization.memoryEnabled) return;
    onAddMemory(trimmed, memoryCategory);
    setNewMemory('');
  };

  const handleExportMemories = () => {
    const blob = new Blob([exportMemoriesJson(memories)], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `robot-memory-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
      {/* Appearance, Face Controls & Voice Providers */}
      <div className="glass-panel rounded-3xl p-5 space-y-6">
        <div>
          <h2 className="text-base font-bold text-slate-100">تخصيص المظهر والوجه ومحركات الصوت</h2>
          <p className="text-xs text-slate-400 mt-0.5">
            الهوية الدائمة: من ابتكار وتطوير <strong className="text-sky-300">{PERMANENT_DEVELOPER_NAME}</strong>
          </p>
        </div>

        {/* Name & Light/Dark Theme */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label htmlFor="robot-name-input" className="block text-xs font-semibold text-slate-300 mb-1.5">اسم المساعد</label>
            <input
              id="robot-name-input"
              type="text"
              maxLength={32}
              value={customization.robotName}
              onChange={(e) => onChangeCustomization({ robotName: e.target.value || 'سعدون' })}
              className="w-full bg-white/[0.06] border border-white/[0.12] rounded-2xl px-4 py-2.5 text-sm text-slate-100 min-h-[44px]"
            />
          </div>
          <div>
            <span className="block text-xs font-semibold text-slate-300 mb-1.5">مظهر الواجهة</span>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => onChangeCustomization({ themeMode: 'dark' })}
                className={`flex items-center justify-center gap-1.5 rounded-2xl py-2.5 text-xs font-bold min-h-[44px] ${
                  customization.themeMode === 'dark' ? 'bg-sky-400/20 border border-sky-400/40 text-sky-200' : 'glass-button text-slate-300'
                }`}
              >
                <Moon className="w-3.5 h-3.5" />
                <span>داكن</span>
              </button>
              <button
                type="button"
                onClick={() => onChangeCustomization({ themeMode: 'light' })}
                className={`flex items-center justify-center gap-1.5 rounded-2xl py-2.5 text-xs font-bold min-h-[44px] ${
                  customization.themeMode === 'light' ? 'bg-sky-400/20 border border-sky-400/40 text-sky-200' : 'glass-button text-slate-300'
                }`}
              >
                <Sun className="w-3.5 h-3.5" />
                <span>فاتح</span>
              </button>
            </div>
          </div>
        </div>

        {/* Personal AI Custom Prompt */}
        <div className="glass-surface rounded-2xl p-4 space-y-2">
          <label htmlFor="user-custom-prompt" className="block text-xs font-bold text-sky-200">
            تخصيص أسلوب ومجال الذكاء الاصطناعي الخاص بك
          </label>
          <textarea
            id="user-custom-prompt"
            rows={3}
            maxLength={2000}
            value={customization.userSystemPrompt || ''}
            onChange={(e) => onChangeCustomization({ userSystemPrompt: e.target.value })}
            placeholder="مثال: كلمني بإيجاز، ركز على هندسة الإلكترونيات والأنظمة المدمجة، وأعطني أمثلة عملية..."
            className="w-full bg-white/[0.05] border border-white/[0.12] rounded-xl px-3.5 py-2.5 text-xs text-slate-100 placeholder:text-slate-500 leading-relaxed focus:outline-none focus:border-sky-400/50"
          />
          <div className="flex justify-between text-[11px] text-slate-400">
            <span>يُضاف بجانب البرومبت العام الذي يحدده المدير.</span>
            <span className="tabular-nums">{(customization.userSystemPrompt || '').length} / 2000</span>
          </div>
        </div>

        {/* Face Movement & Size Controls */}
        <div className="glass-surface rounded-2xl p-4 space-y-3">
          <h3 className="text-xs font-bold text-slate-100">التحكم في حجم وحركة الوجه</h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <label className="space-y-1">
              <span className="flex justify-between text-slate-300">
                <span>الحجم</span>
                <span className="tabular-nums">{Math.round(customization.faceScale * 100)}%</span>
              </span>
              <input type="range" min={0.7} max={1.25} step={0.05} value={customization.faceScale} onChange={(e) => onChangeCustomization({ faceScale: Number(e.target.value) })} className="w-full accent-sky-400" />
            </label>
            <label className="space-y-1">
              <span className="flex justify-between text-slate-300">
                <span>الموضع العمودي</span>
                <span className="tabular-nums">{customization.faceOffsetY}px</span>
              </span>
              <input type="range" min={-36} max={36} step={4} value={customization.faceOffsetY} onChange={(e) => onChangeCustomization({ faceOffsetY: Number(e.target.value) })} className="w-full accent-sky-400" />
            </label>
            <label className="space-y-1">
              <span className="flex justify-between text-slate-300">
                <span>سرعة الحركة</span>
                <span className="tabular-nums">{customization.animationSpeed.toFixed(1)}×</span>
              </span>
              <input type="range" min={0.5} max={2} step={0.1} value={customization.animationSpeed} onChange={(e) => onChangeCustomization({ animationSpeed: Number(e.target.value) })} className="w-full accent-sky-400" />
            </label>
            <label className="space-y-1">
              <span className="flex justify-between text-slate-300">
                <span>شدة التفاعل</span>
                <span className="tabular-nums">{Math.round(customization.motionIntensity * 100)}%</span>
              </span>
              <input type="range" min={0.2} max={1.5} step={0.1} value={customization.motionIntensity} onChange={(e) => onChangeCustomization({ motionIntensity: Number(e.target.value) })} className="w-full accent-sky-400" />
            </label>
          </div>
          <label className="flex items-center justify-between pt-1 cursor-pointer text-xs text-slate-300">
            <span>تحليل تعبير الوجه تلقائياً من النص (قواعد محلية بسيطة)</span>
            <input type="checkbox" checked={customization.enableRuleBasedMood} onChange={(e) => onChangeCustomization({ enableRuleBasedMood: e.target.checked })} className="w-4 h-4 accent-sky-400" />
          </label>
        </div>

        {/* Voice Providers (STT & TTS separated!) */}
        <div className="glass-surface rounded-2xl p-4 space-y-3">
          <div className="flex items-center gap-2">
            <Mic className="w-4 h-4 text-sky-300" />
            <h3 className="text-xs font-bold text-slate-100">محركات الصوت الرسمية (STT / TTS منفصلة)</h3>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <div>
              <label className="block text-slate-300 mb-1">تحويل الكلام لنص (STT)</label>
              <select
                value={customization.sttProvider}
                onChange={(e) => onChangeCustomization({ sttProvider: e.target.value as SttProvider })}
                className="w-full bg-white/[0.06] border border-white/[0.12] rounded-xl px-3 py-2 text-xs text-slate-100 min-h-[40px]"
              >
                <option value="gemini-live" className="bg-slate-900">Google Gemini Live (مباشر)</option>
                <option value="webspeech" className="bg-slate-900">
                  محلي: Web Speech API ({webSpeechSttSupported ? 'مدعوم' : 'غير مدعوم'})
                </option>
                <option value="google-stt" className="bg-slate-900">Google Cloud STT (gemini-3.5-transcribe)</option>
              </select>
            </div>
            <div>
              <label className="block text-slate-300 mb-1">تحويل النص لصوت (TTS)</label>
              <select
                value={customization.ttsProvider}
                onChange={(e) => onChangeCustomization({ ttsProvider: e.target.value as TtsProvider })}
                className="w-full bg-white/[0.06] border border-white/[0.12] rounded-xl px-3 py-2 text-xs text-slate-100 min-h-[40px]"
              >
                <option value="google-tts" className="bg-slate-900">Google TTS (gemini-3.8-flash-lite-tts)</option>
                <option value="local-speech" className="bg-slate-900">
                  صوت الجهاز المحلي ({localTtsSupported ? 'مدعوم' : 'غير مدعوم'})
                </option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <div>
              <label className="block text-slate-300 mb-1">وضع المحادثة</label>
              <select
                value={customization.voiceMode}
                onChange={(e) => onChangeCustomization({ voiceMode: e.target.value as VoiceInteractionMode })}
                className="w-full bg-white/[0.06] border border-white/[0.12] rounded-xl px-3 py-2 text-xs text-slate-100 min-h-[40px]"
              >
                <option value="continuous" className="bg-slate-900">مستمر مع مقاطعة فورية (Barge-in)</option>
                <option value="manual" className="bg-slate-900">يدوي (مراجعة النص قبل الإرسال)</option>
              </select>
            </div>
            <div>
              <label className="block text-slate-300 mb-1">صوت Google المختار</label>
              <select
                value={customization.voice}
                onChange={(e) => onChangeCustomization({ voice: e.target.value as VoiceOption })}
                className="w-full bg-white/[0.06] border border-white/[0.12] rounded-xl px-3 py-2 text-xs text-slate-100 min-h-[40px]"
              >
                {VOICE_OPTIONS.map((v) => (
                  <option key={v.id} value={v.id} className="bg-slate-900">{v.label}</option>
                ))}
              </select>
            </div>
          </div>

          <label className="flex items-center justify-between text-xs text-slate-300 cursor-pointer">
            <span>مراجعة النص المُفرّغ قبل الإرسال</span>
            <input type="checkbox" checked={customization.reviewTranscriptBeforeSend} onChange={(e) => onChangeCustomization({ reviewTranscriptBeforeSend: e.target.checked })} className="w-4 h-4 accent-sky-400" />
          </label>

          <label className="flex items-start justify-between gap-2 text-xs text-slate-300 cursor-pointer">
            <span className="leading-relaxed">موافقة صريحة على إرسال الصوت المسجّل إلى Google STT (عند اختيار Google Cloud STT)</span>
            <input type="checkbox" checked={customization.googleSttConsentAccepted} onChange={(e) => onChangeCustomization({ googleSttConsentAccepted: e.target.checked })} className="w-4 h-4 mt-0.5 accent-sky-400 shrink-0" />
          </label>

          <label className="space-y-1 block text-xs">
            <span className="flex justify-between text-slate-300">
              <span>حساسية المقاطعة الصوتية (Barge-in)</span>
              <span className="tabular-nums">{customization.bargeInSensitivity.toFixed(2)}</span>
            </span>
            <input type="range" min={0.04} max={0.2} step={0.01} value={customization.bargeInSensitivity} onChange={(e) => onChangeCustomization({ bargeInSensitivity: Number(e.target.value) })} className="w-full accent-sky-400" />
          </label>
        </div>

        {/* Accessories & Theme color */}
        {(() => {
          const activeList = normalizeAccessories(customization.accessory, customization.accessories);
          const allWorn = activeList.length === WEARABLE_ACCESSORIES.length;
          return (
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-xs font-semibold text-slate-200">إكسسوارات الوجه (تقدر تلبس أكتر من واحد أو الكل معاً!)</h3>
                  <p className="text-[11px] text-slate-400 mt-0.5">المفعّل الآن: {formatAccessoriesArabic(customization.accessory, activeList)}</p>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      const next = wearAllAccessories();
                      onChangeCustomization({
                        accessories: next,
                        accessory: primaryAccessoryFromList(next),
                      });
                    }}
                    className={`rounded-xl px-3 py-1.5 text-[11px] font-bold transition-colors min-h-[34px] ${
                      allWorn
                        ? 'bg-emerald-400 text-slate-950'
                        : 'bg-emerald-500/15 border border-emerald-400/35 text-emerald-200 hover:bg-emerald-500/25'
                    }`}
                  >
                    لبس الكل معاً
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const next = clearAllAccessories();
                      onChangeCustomization({
                        accessories: next,
                        accessory: 'none',
                      });
                    }}
                    className="glass-button rounded-xl px-3 py-1.5 text-[11px] font-semibold text-slate-300 hover:text-white min-h-[34px]"
                  >
                    خلع الكل
                  </button>
                </div>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {DEFAULT_ACCESSORIES.map((acc) => {
                  const isNone = acc.id === 'none';
                  const active = isNone ? activeList.length === 0 : activeList.includes(acc.id as Exclude<RobotAccessory, 'none'>);
                  return (
                    <button
                      key={acc.id}
                      type="button"
                      onClick={() => {
                        const nextList = isNone
                          ? clearAllAccessories()
                          : toggleAccessory(activeList, acc.id as RobotAccessory);
                        onChangeCustomization({
                          accessories: nextList,
                          accessory: primaryAccessoryFromList(nextList),
                        });
                      }}
                      className={`rounded-2xl px-3 py-2 text-xs font-semibold transition-colors min-h-[40px] flex items-center justify-center gap-1.5 ${
                        active ? 'bg-sky-400/20 border border-sky-400/45 text-sky-100' : 'glass-button text-slate-300'
                      }`}
                    >
                      {!isNone && (
                        <span
                          className={`w-2 h-2 rounded-full shrink-0 ${active ? 'bg-sky-300' : 'bg-white/20'}`}
                        />
                      )}
                      <span>{acc.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })()}

        <div>
          <h3 className="text-xs font-semibold text-slate-300 mb-2">لون إضاءة الوجه (يمكنك اختيار أي لون أو طلبه بالصوت)</h3>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {FACE_THEMES.map((t) => {
              const active = !customization.customFaceColor && customization.theme === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => onChangeCustomization({ theme: t.id as FaceTheme, customFaceColor: null })}
                  className={`flex items-center justify-center gap-2 rounded-2xl px-3 py-2 text-xs font-semibold transition-colors min-h-[40px] ${
                    active ? 'bg-white/15 border border-white/30 text-white' : 'glass-button text-slate-300'
                  }`}
                >
                  <span className="w-3 h-3 rounded-full shrink-0" style={{ backgroundColor: t.primary }} />
                  <span className="truncate">{t.label}</span>
                </button>
              );
            })}
          </div>
          <div className="mt-2.5 flex items-center gap-3 glass-surface rounded-2xl px-3.5 py-2">
            <label htmlFor="custom-face-color-picker" className="text-xs text-slate-300 font-semibold">
              لون مخصص حر:
            </label>
            <input
              id="custom-face-color-picker"
              type="color"
              value={customization.customFaceColor || '#38bdf8'}
              onChange={(e) => onChangeCustomization({ customFaceColor: e.target.value })}
              className="w-9 h-8 rounded-lg bg-transparent border border-white/20 cursor-pointer"
            />
            <span className="text-[11px] font-mono text-slate-400" dir="ltr">
              {customization.customFaceColor || 'تلقائي'}
            </span>
            {customization.customFaceColor && (
              <button
                type="button"
                onClick={() => onChangeCustomization({ customFaceColor: null })}
                className="mr-auto text-[11px] text-sky-300 hover:text-sky-200"
              >
                إرجاع للون القالب
              </button>
            )}
          </div>
        </div>

        {/* Avatars */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-white/[0.08]">
          <div className="glass-surface rounded-2xl p-3.5 flex flex-col gap-3">
            <div className="flex items-center gap-3">
              <div className="w-12 h-12 rounded-2xl overflow-hidden bg-slate-900 shrink-0">
                <img
                  src={customization.robotAvatarDataUrl || '/src/assets/images/saadoun_avatar_1797673509093.jpg'}
                  alt="صورة الروبوت"
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              </div>
              <div className="min-w-0">
                <div className="text-xs font-bold text-slate-100">صورة الروبوت</div>
                <button
                  type="button"
                  onClick={() =>
                    onChangeCustomization({
                      useCustomRobotAvatar: !customization.useCustomRobotAvatar,
                      robotAvatarDataUrl:
                        customization.robotAvatarDataUrl || '/src/assets/images/saadoun_avatar_1797673509093.jpg',
                    })
                  }
                  className="text-[11px] text-sky-300 hover:text-sky-200 mt-0.5"
                >
                  {customization.useCustomRobotAvatar ? 'العودة لوجه SVG' : 'استخدام الصورة بالواجهة'}
                </button>
              </div>
            </div>
            <label className="glass-button rounded-xl px-3 py-2 text-xs font-semibold text-slate-200 flex items-center justify-center gap-1.5 cursor-pointer min-h-[38px]">
              <Upload className="w-3.5 h-3.5" />
              <span>تغيير الصورة</span>
              <input type="file" accept="image/*" onChange={(e) => void handleUploadRobotAvatar(e)} className="hidden" />
            </label>
          </div>

          <div className="glass-surface rounded-2xl p-3.5 flex flex-col gap-3">
            <div className="flex items-center gap-3">
              <div className="w-12 h-12 rounded-2xl overflow-hidden bg-slate-900 flex items-center justify-center shrink-0 text-slate-400">
                {customization.userAvatarDataUrl ? (
                  <img src={customization.userAvatarDataUrl} alt="صورة المستخدم" referrerPolicy="no-referrer" className="w-full h-full object-cover" />
                ) : (
                  <User className="w-5 h-5" />
                )}
              </div>
              <div>
                <div className="text-xs font-bold text-slate-100">صورتك الشخصية</div>
                <div className="text-[11px] text-slate-400 mt-0.5">تظهر داخل الدردشة</div>
              </div>
            </div>
            <label className="glass-button rounded-xl px-3 py-2 text-xs font-semibold text-slate-200 flex items-center justify-center gap-1.5 cursor-pointer min-h-[38px]">
              <Upload className="w-3.5 h-3.5" />
              <span>رفع صورتك</span>
              <input type="file" accept="image/*" onChange={(e) => void handleUploadUserAvatar(e)} className="hidden" />
            </label>
          </div>
        </div>
      </div>

      {/* User-Controlled Persistent Memory Manager */}
      <div className="glass-panel rounded-3xl p-5 flex flex-col gap-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2 className="text-base font-bold text-slate-100">الذاكرة الدائمة (بتحكمك الكامل)</h2>
            <p className="text-xs text-slate-400 mt-0.5">
              موقع التخزين: <strong>{isSignedIn ? 'IndexedDB محلياً + مزامنة Firebase Firestore' : 'IndexedDB محلياً فقط'}</strong>
            </p>
          </div>
          <label className="flex items-center gap-2 text-xs font-semibold text-slate-200 glass-surface rounded-xl px-3 py-2 cursor-pointer">
            <input
              type="checkbox"
              checked={customization.memoryEnabled}
              onChange={(e) => onChangeCustomization({ memoryEnabled: e.target.checked })}
              className="w-4 h-4 accent-sky-400"
            />
            <span>حفظ الذكريات</span>
          </label>
        </div>

        {/* Fixed core memory & Privacy Warning */}
        <div className="rounded-2xl bg-sky-500/10 border border-sky-400/25 p-3.5 flex items-start gap-3">
          <Sparkles className="w-4 h-4 text-sky-300 shrink-0 mt-0.5" />
          <div className="text-xs leading-relaxed text-sky-100">
            <strong>ذاكرة هوية ثابتة:</strong> مطور ومبتكر المساعد هو {PERMANENT_DEVELOPER_NAME}.
          </div>
        </div>

        <div className="rounded-2xl bg-amber-500/10 border border-amber-400/25 p-3 flex items-start gap-2.5 text-[11px] text-amber-200 leading-relaxed">
          <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
          <span>تحذير: لا تحفظ كلمات مرور أو مفاتيح API أو بيانات صحية أو مالية حساسة داخل الذاكرة. تُحفظ البيانات حتى تحذفها بنفسك.</span>
        </div>

        <form onSubmit={handleAddMemory} className="flex flex-col sm:flex-row gap-2">
          <input
            type="text"
            value={newMemory}
            onChange={(e) => setNewMemory(e.target.value)}
            disabled={!customization.memoryEnabled}
            placeholder={customization.memoryEnabled ? 'مثال: أفضّل الشرح المختصر مع أمثلة Arduino...' : 'حفظ الذكريات متوقف حالياً'}
            className="flex-1 bg-white/[0.05] border border-white/[0.1] rounded-2xl px-4 py-2.5 text-sm text-slate-100 placeholder:text-slate-500 disabled:opacity-40 min-h-[44px]"
          />
          <select
            value={memoryCategory}
            onChange={(e) => setMemoryCategory(e.target.value as MemoryFact['category'])}
            className="bg-white/[0.06] border border-white/[0.12] rounded-2xl px-3 py-2.5 text-xs text-slate-100 min-h-[44px]"
          >
            <option value="preference" className="bg-slate-900">تفضيل</option>
            <option value="project" className="bg-slate-900">مشروع</option>
            <option value="identity" className="bg-slate-900">معلومة عني</option>
            <option value="note" className="bg-slate-900">ملاحظة</option>
          </select>
          <button
            type="submit"
            disabled={!newMemory.trim() || !customization.memoryEnabled}
            className="flex items-center justify-center gap-1.5 rounded-2xl bg-sky-400 text-slate-950 font-bold px-4 py-2.5 text-xs hover:bg-sky-300 disabled:opacity-40 min-h-[44px] shrink-0"
          >
            <Plus className="w-4 h-4" />
            <span>حفظ</span>
          </button>
        </form>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={memories.length === 0}
            onClick={handleExportMemories}
            className="glass-button rounded-xl px-3.5 py-2 text-xs font-semibold text-sky-200 flex items-center gap-1.5 min-h-[38px] disabled:opacity-40"
          >
            <Download className="w-3.5 h-3.5" />
            <span>تصدير JSON</span>
          </button>
          <button
            type="button"
            disabled={memories.length === 0}
            onClick={() => setConfirmClearAll(true)}
            className="glass-button rounded-xl px-3.5 py-2 text-xs font-semibold text-red-300 border-red-400/25 flex items-center gap-1.5 min-h-[38px] disabled:opacity-40"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>حذف كل الذكريات نهائياً</span>
          </button>
        </div>

        <div className="flex-1 overflow-y-auto space-y-2 max-h-[360px]">
          {memories.length === 0 ? (
            <p className="text-xs text-slate-400 text-center py-8">لم تضف ذكريات إضافية بعد</p>
          ) : (
            memories.map((m) => (
              <div key={m.id} className="glass-surface rounded-2xl px-4 py-3 flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-xs text-slate-100 leading-relaxed">{m.content}</div>
                  <div className="text-[11px] text-slate-500 mt-1">
                    {m.category === 'preference'
                      ? 'تفضيل'
                      : m.category === 'project'
                        ? 'مشروع'
                        : m.category === 'identity'
                          ? 'هوية'
                          : 'ملاحظة'}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onDeleteMemory(m.id)}
                  className="p-2 rounded-lg text-slate-400 hover:text-red-300 hover:bg-red-500/15 transition-colors shrink-0 min-h-[36px] min-w-[36px] flex items-center justify-center"
                  aria-label="حذف الذكرى"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))
          )}
        </div>
      </div>

      <ConfirmDialog
        open={confirmClearAll}
        title="تأكيد حذف جميع الذكريات نهائياً"
        description="سيتم حذف كل الذكريات الإضافية محلياً ومن قاعدة البيانات السحابية، وتسجيل علامات حذف (Tombstones) لمنع عودتها عند المزامنة."
        confirmLabel="نعم، احذف الكل نهائياً"
        variant="danger"
        onConfirm={() => {
          setConfirmClearAll(false);
          onDeleteAllMemories();
        }}
        onCancel={() => setConfirmClearAll(false)}
      />
    </div>
  );
};
