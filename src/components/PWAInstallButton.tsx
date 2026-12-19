import React, { useState } from 'react';
import { Download, X } from 'lucide-react';
import { usePWAInstall, useOnlineStatus } from '../hooks/usePWAInstall';

export const PWAInstallButton: React.FC = () => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) return null;

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={install}
        className="glass-button flex items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-semibold text-sky-200 border-sky-400/30 hover:bg-sky-400/15 whitespace-nowrap shrink-0 min-h-[40px]"
      >
        <Download className="w-4 h-4 shrink-0" />
        <span>تثبيت التطبيق</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className="glass-button flex items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-semibold text-slate-200 whitespace-nowrap shrink-0 min-h-[40px]"
        >
          <Download className="w-4 h-4 shrink-0" />
          <span>تثبيت على iOS</span>
        </button>

        {showIOSGuide && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
            <div className="glass-panel w-full max-w-sm rounded-3xl p-6 text-right shadow-2xl">
              <div className="flex items-center justify-between mb-4">
                <h3 className="text-base font-bold text-slate-100">تثبيت سعدون على iPhone / iPad</h3>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  className="p-2 rounded-xl text-slate-400 hover:text-white hover:bg-white/10 min-h-[40px] min-w-[40px] flex items-center justify-center"
                  aria-label="إغلاق"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <p className="text-sm leading-relaxed text-slate-300">
                1. اضغط على زر <strong className="text-sky-300">المشاركة (Share)</strong> في شريط Safari بالأسفل.
                <br />
                2. مرر للأسفل واختر <strong className="text-sky-300">إضافة إلى الشاشة الرئيسية</strong>.
                <br />
                3. افتح «سعدون» كتطبيق مستقل بملء الشاشة.
              </p>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="mt-5 w-full rounded-xl bg-sky-500/20 border border-sky-400/30 py-2.5 text-sm font-semibold text-sky-200 hover:bg-sky-500/30 transition-colors min-h-[44px]"
              >
                فهمت، تمام
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
};

export const OfflineBanner: React.FC = () => {
  const isOnline = useOnlineStatus();
  if (isOnline) return null;
  return (
    <div className="fixed bottom-20 lg:bottom-4 left-4 z-50 rounded-xl bg-amber-500/90 backdrop-blur-md px-4 py-2 text-xs font-semibold text-slate-950 shadow-lg">
      أنت حالياً بدون إنترنت — يتم عرض البيانات المحفوظة محلياً
    </div>
  );
};
