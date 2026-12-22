import assert from 'node:assert/strict';
import test from 'node:test';
import {
  computeFrameDifference,
  detectVisionQuestionIntent,
  formatLiveVisionForContext,
  normalizeLiveVisionPayload,
} from './faceVision';

test('detectVisionQuestionIntent identifies Arabic and English vision queries', () => {
  assert.equal(detectVisionQuestionIntent('أنا مين؟')?.kind, 'identify_person');
  assert.equal(detectVisionQuestionIntent('مين اللي قدامك في الكاميرا')?.kind, 'identify_person');
  assert.equal(detectVisionQuestionIntent('who am i')?.kind, 'identify_person');

  assert.equal(detectVisionQuestionIntent('إيه اللي أنت شايفه؟')?.kind, 'describe_scene');
  assert.equal(detectVisionQuestionIntent('شايف ايه في المكان')?.kind, 'describe_scene');
  assert.equal(detectVisionQuestionIntent('what do you see')?.kind, 'describe_scene');

  const enroll = detectVisionQuestionIntent('احفظ وجهي باسم أحمد');
  assert.equal(enroll?.kind, 'enroll_face');
  if (enroll?.kind === 'enroll_face') {
    assert.equal(enroll.name, 'أحمد');
  }

  assert.equal(detectVisionQuestionIntent('احكيلي قصة قصيرة عن الفضاء'), null);
});

test('computeFrameDifference detects unchanged vs changed frames', () => {
  const a = new Uint8ClampedArray([100, 100, 100, 255, 120, 120, 120, 255]);
  const b = new Uint8ClampedArray([100, 100, 100, 255, 120, 120, 120, 255]);
  const c = new Uint8ClampedArray([10, 10, 10, 255, 250, 250, 250, 255]);
  assert.equal(computeFrameDifference(a, b), 0);
  assert.ok(computeFrameDifference(a, c) > 0.35);
  assert.equal(computeFrameDifference(null, a), 1);
});

test('normalizeLiveVisionPayload handles malformed/partial responses safely', () => {
  const result = normalizeLiveVisionPayload({
    people: [{ name: 'أحمد', matched: true, confidence: 'high' }],
    objects: ['لابتوب', 'كوب قهوة', ''],
    sceneDescription: 'أحمد قاعد قدام اللابتوب ومعاه كوب قهوة.',
    answer: 'أنت أحمد يا هندسة!',
  });
  assert.equal(result.people.length, 1);
  assert.equal(result.people[0].name, 'أحمد');
  assert.equal(result.people[0].matched, true);
  assert.equal(result.alertLevel, 'welcome');
  assert.deepEqual(result.objects, ['لابتوب', 'كوب قهوة']);
});

test('formatLiveVisionForContext formats active camera state concisely', () => {
  const text = formatLiveVisionForContext(
    {
      people: [{ name: 'أحمد', matched: true, confidence: 'high' }],
      objects: ['مكتب', 'شاشة'],
      sceneDescription: 'أحمد في المكتب',
      answer: 'أنت أحمد',
      greeting: 'أهلاً يا أحمد',
      alertLevel: 'welcome',
      updatedAt: Date.now(),
    },
    [{ id: 'f1', name: 'أحمد', relation: 'المالك', photoDataUrl: 'data:image/jpeg;base64,AA', createdAt: 1 }],
    true
  );
  assert.match(text, /أحمد/);
  assert.match(text, /مكتب/);
  assert.match(text, /مفتوحة/);
});
