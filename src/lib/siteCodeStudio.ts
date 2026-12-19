export type SiteCodeOperation = 'add' | 'modify' | 'remove';

export interface SiteCodePatch {
  id: string;
  filePath: string;
  operation: SiteCodeOperation;
  language: string;
  title: string;
  description: string;
  code: string;
  enabled: boolean;
  updatedAt: number;
}

export interface SiteFileMapEntry {
  path: string;
  category: 'ui' | 'logic' | 'styles' | 'server';
  role: string;
}

export const SITE_FILE_MAP: SiteFileMapEntry[] = [
  { path: 'src/App.tsx', category: 'ui', role: 'التخطيط الرئيسي، الهيدر، التبويبات، الدردشة، وإدارة الحالة الكاملة' },
  { path: 'src/index.css', category: 'styles', role: 'الألوان، المتغيرات العامة (--btn-radius, --card-blur)، والأنيميشن' },
  { path: 'src/components/ChatPanel.tsx', category: 'ui', role: 'واجهة المحادثة النصية، المرفقات، البحث، وأزرار الإجراءات' },
  { path: 'src/components/SaadounFace.tsx', category: 'ui', role: 'وجه الروبوت SVG وتعبيراته وحركاته وإكسسواراته' },
  { path: 'src/components/FloatingFaceOverlay.tsx', category: 'ui', role: 'الوجه العائم فوق الشاشة والتحريك السريع' },
  { path: 'src/components/AdminPanel.tsx', category: 'ui', role: 'لوحة إدارة الموقع والمستخدمين والباقات وطلبات الشحن' },
  { path: 'src/components/AdminAIVoiceEditor.tsx', category: 'ui', role: 'مساعد المدير الصوتي، التشخيص، وإدارة أكواد وملفات الموقع' },
  { path: 'src/components/GuardModePanel.tsx', category: 'ui', role: 'وضع الكاميرا وتحليل المشاهد بالذكاء الاصطناعي' },
  { path: 'src/components/CustomizationPanel.tsx', category: 'ui', role: 'تخصيص مظهر الروبوت والألوان والأصوات' },
  { path: 'src/components/CodeEditorPanel.tsx', category: 'ui', role: 'محرر الأكواد والمشاريع المدمج' },
  { path: 'src/components/SearchResultsCard.tsx', category: 'ui', role: 'بطاقات نتائج البحث ومعاينة الروابط والأسعار' },
  { path: 'src/components/ImageGenerationCard.tsx', category: 'ui', role: 'بطاقة عرض وتحميل وتعديل الصور المولدة' },
  { path: 'src/components/RechargeModal.tsx', category: 'ui', role: 'نافذة شحن الرصيد عبر فودافون كاش' },
  { path: 'src/components/AuthModal.tsx', category: 'ui', role: 'تسجيل الدخول وإنشاء الحسابات' },
  { path: 'src/lib/geminiClient.ts', category: 'logic', role: 'الاتصال المباشر مع Gemini API من المتصفح (الدردشة، الصور، الكاميرا، المدير)' },
  { path: 'src/lib/modelDiscovery.ts', category: 'logic', role: 'اكتشاف وترتيب الموديلات المتاحة فعلياً على مفتاح API' },
  { path: 'src/lib/geminiHelpers.ts', category: 'logic', role: 'بناء المحادثات والمرفقات واستخراج الروابط ومعالجة الأخطاء' },
  { path: 'src/lib/siteConfig.ts', category: 'logic', role: 'إعدادات الموقع الحية، الأزرار والأقسام المخصصة، الأكواد، والتشخيص' },
  { path: 'src/lib/siteCodeStudio.ts', category: 'logic', role: 'خريطة ملفات الموقع، تنقية CSS الحي، وإدارة باتشات الكود' },
  { path: 'src/lib/persona.ts', category: 'logic', role: 'شخصية الروبوت، الذاكرة، والتعليمات العامة' },
  { path: 'src/lib/liveConfig.ts', category: 'logic', role: 'أدوات المساعد الصوتي المباشر (Gemini Live)' },
  { path: 'src/lib/webSearch.ts', category: 'logic', role: 'كشف نية البحث واستخراج الروابط ومعاينات الصفحات' },
  { path: 'src/hooks/useLiveAudio.ts', category: 'logic', role: 'قناة الصوت المباشر والميكروفون والـ WebSocket' },
  { path: 'server.ts', category: 'server', role: 'خادم Express وواجهات /api/* ومعاينة الروابط على الخادم' },
  { path: 'firestore.rules', category: 'server', role: 'قواعد أمان قاعدة البيانات والصلاحيات في Firebase' },
  { path: 'vercel.json', category: 'server', role: 'إعدادات التوجيه والنشر على Vercel' },
];

export const ADMIN_CUSTOM_CSS_ELEMENT_ID = 'saadoun-admin-custom-css';
export const MAX_CUSTOM_CSS_LENGTH = 12_000;
export const MAX_CODE_PATCHES = 16;
export const MAX_SINGLE_PATCH_CODE_LENGTH = 8_000;

/**
 * Safely sanitizes admin CSS before placing it in `<style>.textContent`.
 * Blocks style-tag breakouts, external @import exfiltration, and legacy script expressions.
 */
export function sanitizeAdminCss(rawCss: unknown): string {
  if (typeof rawCss !== 'string') return '';
  let css = rawCss.replace(/\0/g, '');
  css = css.replace(/<\/?\s*style[^>]*>/gi, '');
  css = css.replace(/<\/?\s*script[^>]*>/gi, '');
  css = css.replace(/@import\b[^;]*;?/gi, '/* @import removed for safety */');
  css = css.replace(/expression\s*\(/gi, '/* blocked */(');
  css = css.replace(/javascript\s*:/gi, '');
  css = css.replace(/vbscript\s*:/gi, '');
  css = css.replace(/-moz-binding\s*:/gi, '');
  css = css.replace(/behavior\s*:/gi, '');
  css = css.trim();
  if (css.length > MAX_CUSTOM_CSS_LENGTH) {
    css = css.slice(0, MAX_CUSTOM_CSS_LENGTH);
  }
  return css;
}

export function sanitizeSiteFilePath(rawPath: unknown): string {
  if (typeof rawPath !== 'string') return 'custom/snippet.txt';
  const cleaned = rawPath
    .trim()
    .replace(/\\/g, '/')
    .replace(/\.\.+/g, '')
    .replace(/^\/+/, '')
    .replace(/[^a-zA-Z0-9._\-\/]/g, '');
  return cleaned.slice(0, 120) || 'custom/snippet.txt';
}

export function sanitizeSiteCodePatch(raw: unknown, fallbackIndex = 0): SiteCodePatch | null {
  if (!raw || typeof raw !== 'object') return null;
  const rec = raw as Record<string, unknown>;
  const title = typeof rec.title === 'string' ? rec.title.trim().slice(0, 80) : '';
  const code = typeof rec.code === 'string' ? rec.code.replace(/\0/g, '').slice(0, MAX_SINGLE_PATCH_CODE_LENGTH) : '';
  if (!title && !code.trim()) return null;

  const op: SiteCodeOperation =
    rec.operation === 'add' || rec.operation === 'remove' || rec.operation === 'modify'
      ? rec.operation
      : 'modify';
  const language =
    typeof rec.language === 'string' && rec.language.trim()
      ? rec.language.trim().toLowerCase().replace(/[^a-z0-9_+-]/g, '').slice(0, 24)
      : inferLanguageFromPath(String(rec.filePath || ''));

  const id =
    typeof rec.id === 'string' && rec.id.trim()
      ? rec.id.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 48)
      : `patch_${Date.now().toString(36)}_${fallbackIndex}`;

  return {
    id,
    filePath: sanitizeSiteFilePath(rec.filePath),
    operation: op,
    language: language || 'tsx',
    title: title || `تعديل ${sanitizeSiteFilePath(rec.filePath)}`,
    description: typeof rec.description === 'string' ? rec.description.trim().slice(0, 400) : '',
    code,
    enabled: rec.enabled === false ? false : true,
    updatedAt: typeof rec.updatedAt === 'number' && Number.isFinite(rec.updatedAt) ? rec.updatedAt : Date.now(),
  };
}

export function inferLanguageFromPath(filePath: string): string {
  const lower = filePath.toLowerCase();
  if (lower.endsWith('.tsx')) return 'tsx';
  if (lower.endsWith('.ts')) return 'ts';
  if (lower.endsWith('.jsx')) return 'jsx';
  if (lower.endsWith('.js')) return 'js';
  if (lower.endsWith('.css')) return 'css';
  if (lower.endsWith('.json')) return 'json';
  if (lower.endsWith('.rules')) return 'firestore';
  if (lower.endsWith('.html')) return 'html';
  if (lower.endsWith('.md')) return 'markdown';
  return 'text';
}

export function buildPatchExportBundle(patches: SiteCodePatch[], customCss: string): string {
  const sections: string[] = [
    '# حزمة تعديلات وأكواد الموقع (Saadoun Site Code Studio)',
    `# التاريخ: ${new Date().toISOString()}`,
    '',
  ];

  if (customCss.trim()) {
    sections.push('## CSS الحي المطبق حالياً على الموقع');
    sections.push('```css');
    sections.push(customCss.trim());
    sections.push('```');
    sections.push('');
  }

  if (patches.length > 0) {
    sections.push(`## باتشات ملفات المشروع (${patches.length})`);
    sections.push('');
    for (const p of patches) {
      const opLabel = p.operation === 'add' ? 'إضافة' : p.operation === 'remove' ? 'حذف/إزالة' : 'تعديل';
      sections.push(`### [${opLabel}] ${p.filePath} — ${p.title}`);
      if (p.description) sections.push(p.description);
      sections.push(`\`\`\`${p.language}`);
      sections.push(p.code);
      sections.push('```');
      sections.push('');
    }
  } else {
    sections.push('لا توجد باتشات ملفات محفوظة حالياً.');
  }

  return sections.join('\n');
}

export function buildSiteFileMapPromptText(): string {
  return SITE_FILE_MAP.map((f) => `- ${f.path} (${f.category}): ${f.role}`).join('\n');
}
