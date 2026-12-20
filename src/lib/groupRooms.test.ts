import assert from 'node:assert/strict';
import {
  buildGroupConversationContext,
  buildRoomInviteUrl,
  extractRoomCodeFromSearch,
  formatRoomCode,
  generateRoomCode8,
  normalizeRoomCodeInput,
  shouldTriggerGroupAi,
} from './groupRooms.ts';

// 1. generateRoomCode8 always produces 8 numeric digits
for (let i = 0; i < 20; i++) {
  const code = generateRoomCode8();
  assert.match(code, /^[0-9]{8}$/);
}

// 2. formatRoomCode formats XXXX-XXXX
assert.equal(formatRoomCode('48291054'), '4829-1054');

// 3. normalizeRoomCodeInput supports dashes, spaces, and Arabic-Indic numerals
assert.equal(normalizeRoomCodeInput('4829-1054'), '48291054');
assert.equal(normalizeRoomCodeInput('٤٨٢٩ ١٠٥٤'), '48291054');
assert.equal(normalizeRoomCodeInput('12345'), null);
assert.equal(normalizeRoomCodeInput('abcdefgh'), null);

// 4. shouldTriggerGroupAi handles mentions and autoAi
assert.equal(shouldTriggerGroupAi('ازيك يا صاحبي', 'سعدون', false), false);
assert.equal(shouldTriggerGroupAi('ازيك يا صاحبي', 'سعدون', true), true);
assert.equal(shouldTriggerGroupAi('@سعدون لخص الكلام', 'سعدون', false), true);
assert.equal(shouldTriggerGroupAi('@bot help us', 'بولت', false), true);
assert.equal(shouldTriggerGroupAi('يا بولت احسبلنا التكلفة', 'بولت', false), true);

// 5. buildGroupConversationContext attributes speakers cleanly
const ctx = buildGroupConversationContext(
  [
    { role: 'user', senderName: 'أحمد', text: 'عايزين نعمل مشروع ESP32' },
    { role: 'user', senderName: 'محمد', text: 'نستخدم حساس مسافة' },
    { role: 'assistant', senderName: 'سعدون', text: 'ممتاز، اختاروا HC-SR04' },
    { role: 'system', senderName: 'النظام', text: 'انضم محمد' },
  ],
  'سعدون'
);
assert.ok(ctx.includes('أحمد: عايزين نعمل مشروع ESP32'));
assert.ok(ctx.includes('سعدون (الذكاء الاصطناعي): ممتاز'));
assert.ok(!ctx.includes('انضم محمد'));

// 6. Invite URL and query extraction
const url = buildRoomInviteUrl('4829-1054', 'https://example.com');
assert.equal(url, 'https://example.com/?room=48291054');
assert.equal(extractRoomCodeFromSearch('?foo=1&room=48291054'), '48291054');
assert.equal(extractRoomCodeFromSearch('?room=invalid'), null);

console.log('groupRooms tests: ALL 6 PASSED');
