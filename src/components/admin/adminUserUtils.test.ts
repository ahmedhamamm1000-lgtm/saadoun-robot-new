import assert from 'node:assert/strict';
import {
  buildUsersCsv,
  escapeCsvCell,
  filterAndSortUsers,
  getEffectiveCredits,
  isPlanExpiringSoon,
  isUserBanActive,
  resolveUserFeatureFlags,
} from './adminUserUtils';
import type { UserProfileRecord } from '../../types';

let passed = 0;
function test(name: string, fn: () => void) {
  fn();
  passed += 1;
  console.log(`PASS: ${name}`);
}

const sampleUsers: UserProfileRecord[] = [
  {
    uid: 'u1',
    displayName: 'أحمد علي',
    username: 'ahmed_ali',
    photoURL: '',
    role: 'user',
    plan: 'pro',
    robotName: 'سعدون',
    voice: 'Puck',
    accessory: 'glasses',
    dailyCreditsLimit: 50,
    dailyCreditsUsed: 10,
    bonusCredits: 20,
    lastCreditDate: new Date().toISOString().slice(0, 10),
    planExpiresAt: new Date(Date.now() + 2 * 24 * 60 * 60 * 1000).toISOString(),
    createdAt: 1000,
  },
  {
    uid: 'u2',
    displayName: 'سارة محمد',
    username: 'sara_m',
    photoURL: '',
    role: 'user',
    plan: 'free',
    robotName: 'بولت',
    voice: 'Kore',
    accessory: 'none',
    dailyCreditsLimit: 15,
    dailyCreditsUsed: 15,
    bonusCredits: 0,
    lastCreditDate: new Date().toISOString().slice(0, 10),
    isBanned: true,
    banReason: 'مخالفة',
    banUntil: new Date(Date.now() + 86400_000).toISOString(),
    createdAt: 2000,
  },
  {
    uid: 'u3',
    displayName: 'محمود',
    username: 'mahmoud',
    photoURL: '',
    role: 'user',
    plan: 'founder',
    robotName: 'سعدون',
    voice: 'Charon',
    accessory: 'halo',
    accessories: ['glasses', 'halo'],
    dailyCreditsLimit: 100,
    dailyCreditsUsed: 0,
    bonusCredits: 5,
    lastCreditDate: '2020-01-01',
    createdAt: 3000,
  },
];

test('escapeCsvCell neutralizes spreadsheet formula prefixes', () => {
  assert.equal(escapeCsvCell('=SUM(A1:A2)'), `"'=SUM(A1:A2)"`);
  assert.equal(escapeCsvCell('+123'), `"'+123"`);
  assert.equal(escapeCsvCell('@cmd'), `"'@cmd"`);
  assert.equal(escapeCsvCell('-10'), `"'-10"`);
  assert.equal(escapeCsvCell('hello "world"'), `"hello ""world"""`);
});

test('isUserBanActive respects permanent and expiring bans', () => {
  const now = 1_700_000_000_000;
  assert.equal(isUserBanActive({ isBanned: false }, now), false);
  assert.equal(isUserBanActive({ isBanned: true, banUntil: '' }, now), true);
  assert.equal(isUserBanActive({ isBanned: true, banUntil: new Date(now + 10_000).toISOString() }, now), true);
  assert.equal(isUserBanActive({ isBanned: true, banUntil: new Date(now - 10_000).toISOString() }, now), false);
});

test('isPlanExpiringSoon detects Pro/Founder plans within 7 days', () => {
  const now = Date.now();
  assert.equal(isPlanExpiringSoon({ plan: 'free', planExpiresAt: new Date(now + 86400_000).toISOString() }, 7, now), false);
  assert.equal(isPlanExpiringSoon({ plan: 'pro', planExpiresAt: new Date(now + 3 * 86400_000).toISOString() }, 7, now), true);
  assert.equal(isPlanExpiringSoon({ plan: 'pro', planExpiresAt: new Date(now + 30 * 86400_000).toISOString() }, 7, now), false);
});

test('getEffectiveCredits resets daily usage when lastCreditDate is stale', () => {
  const c = getEffectiveCredits(sampleUsers[2], 15, '2026-12-20');
  assert.equal(c.used, 0);
  assert.equal(c.remaining, 105);
});

test('filterAndSortUsers filters by status, search, email, and sorts properly', () => {
  const banned = filterAndSortUsers(sampleUsers, {
    search: '',
    planFilter: 'all',
    statusFilter: 'banned',
    sortKey: 'created_desc',
    defaultDailyCredits: 15,
  });
  assert.equal(banned.length, 1);
  assert.equal(banned[0].uid, 'u2');

  const byEmail = filterAndSortUsers(sampleUsers, {
    search: 'vip@example.com',
    planFilter: 'all',
    statusFilter: 'all',
    sortKey: 'created_desc',
    defaultDailyCredits: 15,
    emailsByUid: { u3: 'vip@example.com' },
  });
  assert.equal(byEmail.length, 1);
  assert.equal(byEmail[0].uid, 'u3');

  const expiring = filterAndSortUsers(sampleUsers, {
    search: '',
    planFilter: 'all',
    statusFilter: 'expiring',
    sortKey: 'created_desc',
    defaultDailyCredits: 15,
  });
  assert.equal(expiring.length, 1);
  assert.equal(expiring[0].uid, 'u1');

  const sortedByCredits = filterAndSortUsers(sampleUsers, {
    search: '',
    planFilter: 'all',
    statusFilter: 'all',
    sortKey: 'remaining_desc',
    defaultDailyCredits: 15,
  });
  assert.equal(sortedByCredits[0].uid, 'u3');
  assert.equal(sortedByCredits[2].uid, 'u2');
});

test('resolveUserFeatureFlags defaults all flags to true', () => {
  assert.deepEqual(resolveUserFeatureFlags(undefined), {
    liveVoice: true,
    imageGen: true,
    webSearch: true,
    guardCamera: true,
    codeEditor: true,
  });
  assert.equal(resolveUserFeatureFlags({ imageGen: false }).imageGen, false);
});

test('buildUsersCsv includes BOM and formula-escapes @username', () => {
  const csv = buildUsersCsv(sampleUsers, 15, { u1: 'a@b.com' });
  assert.equal(csv.startsWith('\uFEFF'), true);
  assert.equal(csv.includes(`"'@ahmed_ali"`), true);
  assert.equal(csv.includes('a@b.com'), true);
});

console.log(`\nALL ${passed} ADMIN USER UTILS TESTS PASSED`);
