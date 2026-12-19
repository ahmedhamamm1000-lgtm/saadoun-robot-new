import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildPatchExportBundle,
  sanitizeAdminCss,
  sanitizeSiteCodePatch,
  sanitizeSiteFilePath,
  SITE_FILE_MAP,
} from './siteCodeStudio';
import { applyAdminSiteEditPatch, diagnoseAndRepairSiteConfig } from './siteConfig';
import type { GlobalRobotSettings } from '../types';

const BASE_SETTINGS: GlobalRobotSettings = {
  appName: 'سعدون',
  defaultVoice: 'Puck',
  searchEnabledByDefault: true,
  guardSensitivity: 50,
  announcement: '',
  maintenanceMode: false,
  globalSystemPrompt: '',
  defaultDailyCredits: 15,
  vodafoneCashNumber: '01000000000',
  plans: [],
  siteConfigJson: '',
};

test('sanitizeAdminCss keeps valid CSS while stripping unsafe breakouts and imports', () => {
  const dirty = `@import url("https://evil.example/x.css");\nbutton { color: #10B981; }\n</style><script>alert(1)</script>\n.a { width: expression(1); }`;
  const clean = sanitizeAdminCss(dirty);
  assert.ok(clean.includes('button { color: #10B981; }'));
  assert.ok(!clean.includes('</style>'));
  assert.ok(!clean.includes('<script>'));
  assert.ok(!clean.includes('@import url'));
  assert.ok(!clean.includes('expression('));
});

test('sanitizeSiteFilePath prevents traversal and keeps valid repo paths', () => {
  assert.equal(sanitizeSiteFilePath('../../etc/passwd'), 'etc/passwd');
  assert.equal(sanitizeSiteFilePath('src/components/ChatPanel.tsx'), 'src/components/ChatPanel.tsx');
  assert.ok(SITE_FILE_MAP.some((f) => f.path === 'src/App.tsx'));
});

test('applyAdminSiteEditPatch applies live CSS and code patches and repairs unsafe CSS', () => {
  const res = applyAdminSiteEditPatch(BASE_SETTINGS, {
    setCustomCss: '.hero-card { border-color: #10B981; }',
    addOrUpdateCodePatch: {
      filePath: 'src/components/ChatPanel.tsx',
      operation: 'modify',
      title: 'إضافة زر مسح سريع',
      description: 'باتش لإضافة زر مسح المحادثة في الشريط العلوي',
      code: 'export const clearBtn = true;',
    },
  });

  assert.equal(res.nextOverrides.customCssEnabled, true);
  assert.ok(res.nextOverrides.customCss.includes('#10B981'));
  assert.equal(res.nextOverrides.codePatches.length, 1);
  assert.equal(res.nextOverrides.codePatches[0].filePath, 'src/components/ChatPanel.tsx');

  const bundle = buildPatchExportBundle(res.nextOverrides.codePatches, res.nextOverrides.customCss);
  assert.ok(bundle.includes('src/components/ChatPanel.tsx'));
  assert.ok(bundle.includes('.hero-card'));

  const corrupted = {
    ...BASE_SETTINGS,
    siteConfigJson: JSON.stringify({ customCss: '<style>body{color:red}</style>' }),
  };
  const repaired = diagnoseAndRepairSiteConfig(corrupted);
  assert.ok(repaired.issuesFound.length >= 1);
  assert.ok(!repaired.repairedSettings.siteConfigJson!.includes('<style>'));
});

test('sanitizeSiteCodePatch rejects empty entries', () => {
  assert.equal(sanitizeSiteCodePatch({ filePath: 'a.ts', title: '', code: '   ' }), null);
});
