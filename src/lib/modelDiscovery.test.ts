import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildOrderedModelList,
  extractJsonObjectFromText,
  pickHighestPriorityError,
  rankDiscoveredImageModels,
  rankDiscoveredTextModels,
  tryParseDirectAdminCommand,
} from './modelDiscovery';

test('rankDiscoveredTextModels filters deprecated/non-text models and prefers working flash models', () => {
  const ranked = rankDiscoveredTextModels([
    { name: 'models/gemini-1.5-flash', supportedActions: ['generateContent'] },
    { name: 'models/gemini-2.0-flash', supportedActions: ['generateContent'] },
    { name: 'models/gemini-2.5-flash-tts', supportedActions: ['generateContent'] },
    { name: 'models/gemini-4-live', supportedActions: ['bidiGenerateContent'] },
    { name: 'models/text-embedding-004', supportedActions: ['embedContent'] },
    { name: 'models/gemini-2.5-pro', supportedActions: ['generateContent'] },
    { name: 'models/gemini-3.5-flash-lite', supportedActions: ['generateContent'] },
    { name: 'models/gemini-2.5-flash', supportedActions: ['generateContent'] },
    { name: 'models/gemini-helium', supportedActions: ['generateContent'] },
    { name: 'models/gemini-2.5-flash-image', supportedActions: ['generateContent'] },
  ]);

  assert.deepEqual(ranked, [
    'gemini-3.5-flash-lite',
    'gemini-helium',
    'gemini-2.5-flash',
    'gemini-2.5-pro',
  ]);
});

test('rankDiscoveredImageModels keeps only supported image models', () => {
  const ranked = rankDiscoveredImageModels([
    { name: 'models/gemini-2.5-flash' },
    { name: 'models/imagen-3.0-generate-002' },
    { name: 'models/gemini-2.5-flash-image' },
    { name: 'models/gemini-3.1-flash-lite-image' },
  ]);
  assert.deepEqual(ranked, [
    'gemini-2.5-flash-image',
    'gemini-3.1-flash-lite-image',
    'imagen-3.0-generate-002',
  ]);
});

test('pickHighestPriorityError prefers quota/auth/timeout over trailing 404', () => {
  const chosen = pickHighestPriorityError([
    { model: 'gemini-2.5-flash', error: new Error('429 RESOURCE_EXHAUSTED') },
    { model: 'gemini-helium', error: new Error('404 NOT_FOUND') },
  ]);
  assert.equal(chosen?.model, 'gemini-2.5-flash');

  const authChosen = pickHighestPriorityError([
    { model: 'a', error: new Error('TIMEOUT_CHAT') },
    { model: 'b', error: new Error('403 PERMISSION_DENIED') },
  ]);
  assert.equal(authChosen?.model, 'b');
});

test('extractJsonObjectFromText parses fenced and prose-wrapped JSON cleanly', () => {
  assert.equal(extractJsonObjectFromText('```json\n{"a":1}\n```'), '{"a":1}');
  assert.equal(extractJsonObjectFromText('إليك النتيجة:\n{"appName":"محمود"}\nتم!'), '{"appName":"محمود"}');
});

test('buildOrderedModelList deduplicates and excludes deprecated models', () => {
  const list = buildOrderedModelList(
    ['models/gemini-3.5-flash-lite', 'models/gemini-1.5-pro'],
    ['gemini-2.5-flash', 'gemini-3.5-flash-lite'],
    4
  );
  assert.deepEqual(list, ['gemini-3.5-flash-lite', 'gemini-2.5-flash']);
});

test('tryParseDirectAdminCommand handles clear Arabic rename requests safely', () => {
  const res = tryParseDirectAdminCommand('غير اسمك لمحمود');
  assert.deepEqual(res?.patch, { appName: 'محمود', summary: 'تغيير الاسم إلى «محمود»' });

  const res2 = tryParseDirectAdminCommand('غيّر اسم الروبوت إلى بولت');
  assert.deepEqual(res2?.patch, { appName: 'بولت', summary: 'تغيير الاسم إلى «بولت»' });

  assert.equal(tryParseDirectAdminCommand('أضف قسم جديد للموقع'), null);
});
