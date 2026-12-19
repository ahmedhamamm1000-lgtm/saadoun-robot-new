import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyAdminSiteEditPatch,
  combineGlobalAndUserMemory,
  diagnoseAndRepairSiteConfig,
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

test('applyAdminSiteEditPatch validates customButtons, buttonRadiusPx, and cardBlurPx safely', () => {
  const res = applyAdminSiteEditPatch(
    BASE_SETTINGS,
    {
      buttonRadiusPx: 99,
      cardBlurPx: -5,
      addCustomButton: {
        label: 'ابدأ الآن',
        action: 'tab',
        target: 'chat',
        placement: 'hero',
        style: 'emerald',
      },
    },
    99999
  );
  assert.equal(res.nextOverrides.buttonRadiusPx, 32);
  assert.equal(res.nextOverrides.cardBlurPx, 0);
  assert.equal(res.nextOverrides.customButtons.length, 1);
  assert.equal(res.nextOverrides.customButtons[0].label, 'ابدأ الآن');

  const blocked = applyAdminSiteEditPatch(res.nextSettings, {
    addCustomButton: {
      label: 'خطر',
      action: 'url',
      target: 'javascript:alert(1)',
      placement: 'hero',
      style: 'primary',
    },
  });
  assert.equal(blocked.nextOverrides.customButtons.length, 1);
});

test('diagnoseAndRepairSiteConfig detects and repairs corrupted site settings cleanly', () => {
  const broken: GlobalRobotSettings = {
    ...BASE_SETTINGS,
    appName: '',
    defaultDailyCredits: -50,
    siteConfigJson: JSON.stringify({
      primaryAccentHex: 'invalid',
      customSections: [{ title: 'bad', body: 'x', linkUrl: 'javascript:void(0)' }],
      customButtons: [{ label: 'bad', action: 'url', target: 'data:text/html,hi' }],
    }),
  };
  const { repairedSettings, issuesFound, repairsApplied } = diagnoseAndRepairSiteConfig(broken);
  assert.ok(issuesFound.length >= 4);
  assert.ok(repairsApplied.length >= 4);
  assert.equal(repairedSettings.appName, 'سعدون');
  assert.equal(repairedSettings.defaultDailyCredits, 15);
  const parsed = parseSiteOverrides(repairedSettings.siteConfigJson);
  assert.equal(parsed.primaryAccentHex, '');
  assert.equal(parsed.customSections[0].linkUrl, undefined);
  assert.equal(parsed.customButtons.length, 0);
});
