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
  { path: 'src/types.ts', category: 'logic', role: 'جميع أنواع TypeScript للحسابات والرسائل والغرف الجماعية والصلاحيات' },
  { path: 'src/index.css', category: 'styles', role: 'الألوان، المتغيرات العامة (--btn-radius, --card-blur)، والأنيميشن' },
  { path: 'src/components/ChatPanel.tsx', category: 'ui', role: 'واجهة المحادثة النصية، المرفقات، البحث، وأزرار الإجراءات' },
  { path: 'src/components/SaadounFace.tsx', category: 'ui', role: 'وجه الروبوت SVG وتعبيراته وحركاته وتعدد الإكسسوارات' },
  { path: 'src/components/FloatingFaceOverlay.tsx', category: 'ui', role: 'الوجه العائم فوق الشاشة والتحريك السريع' },
  { path: 'src/components/AdminPanel.tsx', category: 'ui', role: 'لوحة إدارة الموقع والمستخدمين والباقات وطلبات الشحن' },
  { path: 'src/components/AdminAIVoiceEditor.tsx', category: 'ui', role: 'استوديو مساعد المدير الذكي، التشخيص العميق، وإدارة أكواد وملفات الموقع' },
  { path: 'src/components/admin/AdminUsersSection.tsx', category: 'ui', role: 'إدارة المستخدمين المتقدمة، البحث، الفلترة، التصدير، والإجراءات الجماعية' },
  { path: 'src/components/admin/AdminUserEditModal.tsx', category: 'ui', role: 'نافذة تحرير بيانات المستخدم والباقة والرصيد والحظر وصلاحيات المميزات' },
  { path: 'src/components/admin/AdminUserExplorerModal.tsx', category: 'ui', role: 'مستكشف محادثات وذاكرة وسجلات حراسة كل مستخدم مع الحذف المباشر' },
  { path: 'src/components/admin/AdminAuditLogSection.tsx', category: 'ui', role: 'سجل مراقبة جميع تعديلات الإدارة غير القابل للتلاعب' },
  { path: 'src/components/admin/adminUserUtils.ts', category: 'logic', role: 'أدوات الفلترة والترتيب والتصدير CSV/JSON وحالة الحظر والصلاحيات' },
  { path: 'src/components/admin/auditLog.ts', category: 'logic', role: 'كتابة سجل مراقبة تعديلات الأدمن داخل Firestore' },
  { path: 'src/components/group/GroupRoomsPanel.tsx', category: 'ui', role: 'نظام المحادثات والمكالمات الجماعية بكود من 8 أرقام مع مشاركة الذكاء الاصطناعي' },
  { path: 'src/components/group/useGroupVoiceCall.ts', category: 'logic', role: 'مكالمات الصوت الجماعية الفورية WebRTC P2P Mesh عبر إشارات Firestore' },
  { path: 'src/components/GuardModePanel.tsx', category: 'ui', role: 'وضع الكاميرا وتحليل المشاهد بالذكاء الاصطناعي' },
  { path: 'src/components/CustomizationPanel.tsx', category: 'ui', role: 'تخصيص مظهر الروبوت والألوان والأصوات ولبس كل الإكسسوارات' },
  { path: 'src/components/CodeEditorPanel.tsx', category: 'ui', role: 'محرر الأكواد والمشاريع المدمج' },
  { path: 'src/components/SearchResultsCard.tsx', category: 'ui', role: 'بطاقات نتائج البحث ومعاينة الروابط والأسعار' },
  { path: 'src/components/ImageGenerationCard.tsx', category: 'ui', role: 'بطاقة عرض وتحميل وتعديل الصور المولدة' },
  { path: 'src/components/RechargeModal.tsx', category: 'ui', role: 'نافذة شحن الرصيد عبر فودافون كاش' },
  { path: 'src/components/AuthModal.tsx', category: 'ui', role: 'تسجيل الدخول وإنشاء الحسابات' },
  { path: 'src/components/UserSettingsModal.tsx', category: 'ui', role: 'إعدادات الحساب وربط اسم المستخدم وكلمة المرور بحساب جوجل' },
  { path: 'src/lib/geminiClient.ts', category: 'logic', role: 'الاتصال المباشر مع Gemini API من المتصفح (الدردشة، الصور، الكاميرا، المدير، الغرف)' },
  { path: 'src/lib/modelDiscovery.ts', category: 'logic', role: 'اكتشاف وترتيب الموديلات المتاحة فعلياً على مفتاح API' },
  { path: 'src/lib/geminiHelpers.ts', category: 'logic', role: 'بناء المحادثات والمرفقات واستخراج الروابط ومعالجة الأخطاء' },
  { path: 'src/lib/siteConfig.ts', category: 'logic', role: 'إعدادات الموقع الحية، الأزرار والأقسام المخصصة، الأكواد، والتشخيص' },
  { path: 'src/lib/siteCodeStudio.ts', category: 'logic', role: 'خريطة ملفات الموقع، تنقية CSS الحي، وبناء فروقات diff وباتشات الكود' },
  { path: 'src/lib/accessories.ts', category: 'logic', role: 'إدارة لبس عدة إكسسوارات معاً أو كل إكسسوار بمفرده' },
  { path: 'src/lib/accountLinking.ts', category: 'logic', role: 'ربط البريد الإلكتروني واسم المستخدم وكلمة المرور بأمان' },
  { path: 'src/lib/groupRooms.ts', category: 'logic', role: 'توليد وتنسيق أكواد الغرف (8 أرقام) وتوجيه مناداة الذكاء الاصطناعي الجماعي' },
  { path: 'src/lib/persona.ts', category: 'logic', role: 'شخصية الروبوت، الذاكرة، والتعليمات العامة' },
  { path: 'src/lib/liveConfig.ts', category: 'logic', role: 'أدوات المساعد الصوتي المباشر (Gemini Live)' },
  { path: 'src/lib/webSearch.ts', category: 'logic', role: 'كشف نية البحث واستخراج الروابط ومعاينات الصفحات' },
  { path: 'src/hooks/useLiveAudio.ts', category: 'logic', role: 'قناة الصوت المباشر والميكروفون والـ WebSocket' },
  { path: 'src/hooks/usePiP.ts', category: 'logic', role: 'وضع صورة داخل صورة (PiP) للوجه مع الإكسسوارات' },
  { path: 'server.ts', category: 'server', role: 'خادم Express وواجهات /api/* ومعاينة الروابط على الخادم' },
  { path: 'firestore.rules', category: 'server', role: 'قواعد أمان قاعدة البيانات والصلاحيات والغرف الجماعية في Firebase' },
  { path: 'firebase-blueprint.json', category: 'server', role: 'مخطط بيانات Firestore لجميع المجموعات والوثائق' },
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

export function buildUnifiedDiff(patch: SiteCodePatch, previousCode?: string): string {
  const safePath = sanitizeSiteFilePath(patch.filePath);
  const oldLines = previousCode !== undefined ? previousCode.split(/\r?\n/) : [];
  const newLines = patch.code.split(/\r?\n/);

  if (patch.operation === 'add') {
    const header = [
      `diff --git a/${safePath} b/${safePath}`,
      `new file mode 100644`,
      `--- /dev/null`,
      `+++ b/${safePath}`,
      `@@ -0,0 +1,${newLines.length} @@ ${patch.title}`,
    ];
    return [...header, ...newLines.map((l) => `+${l}`)].join('\n');
  }

  if (patch.operation === 'remove') {
    const header = [
      `diff --git a/${safePath} b/${safePath}`,
      `deleted file mode 100644`,
      `--- a/${safePath}`,
      `+++ /dev/null`,
      `@@ -1,${newLines.length} +0,0 @@ ${patch.title}`,
    ];
    return [...header, ...newLines.map((l) => `-${l}`)].join('\n');
  }

  // Modify: compact line-by-line diff against previous snapshot if available, otherwise show target snippet hunk
  if (previousCode !== undefined && previousCode !== patch.code) {
    const header = [
      `diff --git a/${safePath} b/${safePath}`,
      `--- a/${safePath}`,
      `+++ b/${safePath}`,
      `@@ -1,${oldLines.length} +1,${newLines.length} @@ ${patch.title}`,
    ];
    const body: string[] = [];
    const maxLen = Math.max(oldLines.length, newLines.length);
    for (let i = 0; i < maxLen; i++) {
      const o = oldLines[i];
      const n = newLines[i];
      if (o === n) {
        if (o !== undefined) body.push(` ${o}`);
      } else {
        if (o !== undefined) body.push(`-${o}`);
        if (n !== undefined) body.push(`+${n}`);
      }
    }
    return [...header, ...body].join('\n');
  }

  const header = [
    `diff --git a/${safePath} b/${safePath}`,
    `--- a/${safePath}`,
    `+++ b/${safePath}`,
    `@@ -1,0 +1,${newLines.length} @@ ${patch.title}`,
  ];
  return [...header, ...newLines.map((l) => `+${l}`)].join('\n');
}

export function buildGitPatchBundle(patches: SiteCodePatch[], customCss: string): string {
  const sections: string[] = [
    `# Saadoun Site Code Studio — Unified Patch Bundle`,
    `# Generated: ${new Date().toISOString()}`,
    '',
  ];

  if (customCss.trim()) {
    const cssPatch: SiteCodePatch = {
      id: 'live_css',
      filePath: 'src/styles/admin-live-overrides.css',
      operation: 'add',
      language: 'css',
      title: 'Live Admin CSS Overrides',
      description: 'Active live CSS injected from Admin Studio',
      code: customCss.trim(),
      enabled: true,
      updatedAt: Date.now(),
    };
    sections.push(buildUnifiedDiff(cssPatch));
    sections.push('');
  }

  for (const p of patches) {
    sections.push(buildUnifiedDiff(p));
    sections.push('');
  }

  return sections.join('\n').trim() + '\n';
}

export function buildSiteFileMapPromptText(): string {
  return SITE_FILE_MAP.map((f) => `- ${f.path} (${f.category}): ${f.role}`).join('\n');
}
