import React, { useState } from 'react';
import { Copy, Check, Download, Play, MessageSquareCode } from 'lucide-react';
import { ESP32_SAADOUN_SKETCH } from '../lib/esp32Sketch';

interface CodeEditorPanelProps {
  robotName?: string;
  code: string;
  language: string;
  onChangeCode: (next: string) => void;
  onChangeLanguage: (lang: string) => void;
  onAskSaadoun: (prompt: string) => void;
}

const LANGUAGES = [
  { id: 'cpp', label: 'Arduino / ESP32 (C++)', ext: 'ino' },
  { id: 'html', label: 'HTML / CSS / JS (معاينة حية)', ext: 'html' },
  { id: 'python', label: 'Python', ext: 'py' },
  { id: 'typescript', label: 'TypeScript', ext: 'ts' },
  { id: 'javascript', label: 'JavaScript', ext: 'js' },
];

const DEFAULT_HTML_PREVIEW = `<!doctype html>
<html lang="ar" dir="rtl"><head><meta charset="utf-8" /><style>body{margin:0;height:100vh;display:flex;align-items:center;justify-content:center;background:#0b1220;color:#e2e8f0;font-family:system-ui,sans-serif}.card{padding:24px 32px;border-radius:20px;background:rgba(255,255,255,.06);border:1px solid rgba(255,255,255,.12);text-align:center}h1{color:#7dd3fc;margin:0 0 8px}</style></head><body><div class="card"><h1>أهلاً من محرر الأكواد</h1><p>عدل الكود واضغط «تشغيل المعاينة» عشان تشوف النتيجة فوراً.</p></div></body></html>`;

export const CodeEditorPanel: React.FC<CodeEditorPanelProps> = ({ robotName = 'سعدون', code, language, onChangeCode, onChangeLanguage, onAskSaadoun }) => {
  const [copied, setCopied] = useState(false);
  const [previewDoc, setPreviewDoc] = useState<string>(DEFAULT_HTML_PREVIEW);
  const [showPreview, setShowPreview] = useState(false);

  const handleCopy = async () => {
    await navigator.clipboard.writeText(code).catch(() => undefined);
    setCopied(true); setTimeout(() => setCopied(false), 1800);
  };

  const handleDownload = () => {
    const ext = LANGUAGES.find((l) => l.id === language)?.ext || 'txt';
    const blob = new Blob([code], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a'); a.href = url; a.download = `robot-code.${ext}`; a.click();
    URL.revokeObjectURL(url);
  };

  const handleLanguageSwitch = (lang: string) => {
    onChangeLanguage(lang);
    if (lang === 'html') {
      if (!code.trim() || code === ESP32_SAADOUN_SKETCH) onChangeCode(DEFAULT_HTML_PREVIEW);
      setShowPreview(true); setPreviewDoc(DEFAULT_HTML_PREVIEW);
    } else setShowPreview(false);
  };

  return (
    <div className="glass-panel rounded-3xl overflow-hidden flex flex-col min-h-[540px] lg:max-h-[calc(100dvh-160px)]">
      <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 border-b border-white/[0.08]">
        <div className="flex items-center gap-3 flex-wrap">
          <h2 className="text-sm font-bold text-slate-100">محرر الأكواد الحي</h2>
          <select value={language} onChange={(e) => handleLanguageSwitch(e.target.value)} className="bg-white/[0.06] border border-white/[0.12] rounded-xl px-3 py-1.5 text-xs text-slate-100 focus:outline-none focus:border-sky-400/50 min-h-[38px]">
            {LANGUAGES.map((l) => <option key={l.id} value={l.id} className="bg-slate-900 text-slate-100">{l.label}</option>)}
          </select>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          {language === 'html' && (
            <button type="button" onClick={() => { setShowPreview(true); setPreviewDoc(code); }} className="flex items-center gap-1.5 rounded-xl bg-sky-400 text-slate-950 font-bold px-3.5 py-2 text-xs hover:bg-sky-300 transition-colors min-h-[38px]">
              <Play className="w-3.5 h-3.5" /><span>تشغيل المعاينة</span>
            </button>
          )}
          <button type="button" onClick={() => onAskSaadoun(`يا ${robotName}، راجع الكود ده (${language}) واشرحهولي أو حسّنه باختصار:\n\`\`\`${language}\n${code.slice(0, 4000)}\n\`\`\``)} className="glass-button flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold text-sky-200 min-h-[38px]">
            <MessageSquareCode className="w-3.5 h-3.5" /><span>اسأل {robotName}</span>
          </button>
          <button type="button" onClick={() => void handleCopy()} className="glass-button flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs text-slate-200 min-h-[38px]">
            {copied ? <Check className="w-3.5 h-3.5 text-emerald-300" /> : <Copy className="w-3.5 h-3.5" />}<span>{copied ? 'تم النسخ' : 'نسخ'}</span>
          </button>
          <button type="button" onClick={handleDownload} className="glass-button flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs text-slate-200 min-h-[38px]">
            <Download className="w-3.5 h-3.5" /><span>تنزيل</span>
          </button>
        </div>
      </div>

      <div className={`flex-1 grid ${showPreview ? 'grid-cols-1 lg:grid-cols-2' : 'grid-cols-1'} min-h-[420px]`}>
        <div className="flex flex-col bg-slate-950/75" dir="ltr">
          <textarea value={code} onChange={(e) => onChangeCode(e.target.value)} spellCheck={false} className="flex-1 w-full bg-transparent p-4 text-[13px] font-mono leading-relaxed text-sky-100/95 focus:outline-none resize-none min-h-[400px]" aria-label="محرر الكود" />
        </div>
        {showPreview && (
          <div className="border-t lg:border-t-0 lg:border-r border-white/[0.08] bg-slate-950 flex flex-col">
            <div className="px-4 py-2 border-b border-white/[0.08] text-[11px] text-slate-400">معاينة آمنة (Sandbox)</div>
            <iframe title="معاينة الكود" sandbox="allow-scripts" srcDoc={previewDoc} className="w-full flex-1 bg-slate-950 min-h-[340px]" />
          </div>
        )}
      </div>
    </div>
  );
};
