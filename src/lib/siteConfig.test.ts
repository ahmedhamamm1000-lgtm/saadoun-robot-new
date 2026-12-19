import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyAdminSiteEditPatch,
  combineGlobalAndUserMemory,
  parseSiteOverrides,
  resolveEffectiveRobotName,
} from './siteConfig';
import type { GlobalRobotSettings } from '../types';

const BASE_SETTINGS: GlobalRobotSettings = {
  appName: 'سعدون',
  defaultVoice: 'Puck',
  searchEnabledByDefault: true,
  guardSensitivity: 28,
  announcement: '',
  maintenanceMode: false,
  globalSystemPrompt: '',
  defaultDailyCredits: 15,
  vodafoneCashNumber: '01000000000',
  plans: [],
};

test('resolveEffectiveRobotName prioritizes non-default admin appName globally', () => {
  assert.equal(resolveEffectiveRobotName('بولت', 'سعدون'), 'بولت');
  assert.equal(resolveEffectiveRobotName('سعدون', 'سعدون'), 'سعدون');
  assert.equal(resolveEffectiveRobotName('سعدون', 'نوفا'), 'نوفا');
  assert.equal(resolveEffectiveRobotName('', ''), 'سعدون');
});

test('applyAdminSiteEditPatch renames robot, adds global memory, custom section, and accent color safely', () => {
  const res = applyAdminSiteEditPatch(
    BASE_SETTINGS,
    {
      appName: 'بولت',
      addGlobalMemoryNote: 'نحن نعمل على مشروع روبوت تعليمي جديد',
      primaryAccentHex: '#22c55e',
      addCustomSection: {
        title: 'عرض خاص',
        body: 'جرب باقة المطورين الجديدة',
        linkUrl: 'javascript:alert(1)',
        placement: 'hero',
      },
    },
    123456
  );

  assert.equal(res.nextSettings.appName, 'بولت');
  assert.equal(res.nextOverrides.appNameUpdatedAt, 123456);
  assert.equal(res.nextOverrides.primaryAccentHex, '#22C55E');
  assert.deepEqual(res.nextOverrides.globalMemoryNotes, ['نحن نعمل على مشروع روبوت تعليمي جديد']);
  assert.equal(res.nextOverrides.customSections.length, 1);
  // Unsafe javascript: URL must be stripped
  assert.equal(res.nextOverrides.customSections[0].linkUrl, undefined);
  assert.ok(res.appliedChanges.length >= 4);
});

test('parseSiteOverrides recovers cleanly from invalid JSON and drops unsafe URLs', () => {
  const fallback = parseSiteOverrides('{invalid-json');
  assert.deepEqual(fallback.customSections, []);
  assert.equal(fallback.fontScale, 1);

  const parsed = parseSiteOverrides(
    JSON.stringify({
      primaryAccentHex: 'not-a-color',
      fontScale: 4,
      customSections: [{ title: 'آمن', body: 'تجربة', linkUrl: 'https://example.com' }],
    })
  );
  assert.equal(parsed.primaryAccentHex, '');
  assert.equal(parsed.fontScale, 1.25);
  assert.equal(parsed.customSections[0].linkUrl, 'https://example.com');
});

test('combineGlobalAndUserMemory prepends global admin memory ahead of user memory', () => {
  const combined = combineGlobalAndUserMemory(['اسم المشروع الجديد إلكترونكس'], '- أحب القهوة');
  assert.ok(combined.includes('ذاكرة عامة ثابتة'));
  assert.ok(combined.includes('اسم المشروع الجديد إلكترونكس'));
  assert.ok(combined.includes('- أحب القهوة'));
});
