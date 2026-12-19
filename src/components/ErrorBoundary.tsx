import React from 'react';
import { RefreshCw } from 'lucide-react';

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): State {
    let readable = 'حدث خطأ غير متوقع في الواجهة.';
    if (error?.message) {
      try {
        const parsed = JSON.parse(error.message);
        if (parsed?.error) {
          readable = `تعذر إتمام عملية قاعدة البيانات (${parsed.operationType || 'عملية'}). يرجى التحقق من تسجيل الدخول.`;
        }
      } catch {
        readable = error.message;
      }
    }
    return { hasError: true, message: readable };
  }

  componentDidCatch(error: Error) {
    console.error('ErrorBoundary caught error:', error);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-dvh flex items-center justify-center bg-[#07090F] p-6 text-slate-100" dir="rtl">
          <div className="glass-panel max-w-md w-full rounded-3xl p-8 text-center">
            <h2 className="text-xl font-bold mb-3">عذراً، سعدون محتاج إعادة تشغيل سريعة</h2>
            <p className="text-sm text-slate-300 leading-relaxed mb-6">{this.state.message}</p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="inline-flex items-center gap-2 rounded-xl bg-sky-500/20 border border-sky-400/35 px-5 py-2.5 text-sm font-semibold text-sky-200 hover:bg-sky-500/30 transition-colors min-h-[44px]"
            >
              <RefreshCw className="w-4 h-4" />
              <span>إعادة تحميل التطبيق</span>
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
