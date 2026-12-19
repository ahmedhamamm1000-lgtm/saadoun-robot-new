import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildLiveToolDeclarations,
  LIVE_MODEL,
  parseControlAppToolCall,
  resolveLiveConnectionTarget,
  sanitizeVoice,
} from './liveConfig';

test('LIVE_MODEL uses gemini-4-live', () => {
  assert.equal(LIVE_MODEL, 'gemini-4-live');
});

test('sanitizeVoice accepts allowed voices and defaults safely to Puck', () => {
  assert.equal(sanitizeVoice('Kore'), 'Kore');
  assert.equal(sanitizeVoice('Zephyr'), 'Zephyr');
  assert.equal(sanitizeVoice('UnknownVoice'), 'Puck');
  assert.equal(sanitizeVoice(undefined), 'Puck');
  assert.equal(sanitizeVoice(42), 'Puck');
});

test('resolveLiveConnectionTarget selects direct browser mode when VITE_GEMINI_API_KEY is present', () => {
  assert.deepEqual(resolveLiveConnectionTarget('  test-key-123  '), {
    mode: 'direct',
    apiKey: 'test-key-123',
  });
  assert.deepEqual(resolveLiveConnectionTarget(''), { mode: 'proxy' });
  assert.deepEqual(resolveLiveConnectionTarget('   '), { mode: 'proxy' });
  assert.deepEqual(resolveLiveConnectionTarget(undefined), { mode: 'proxy' });
});

test('parseControlAppToolCall parses allowed actions and converts string booleans', () => {
  const res = parseControlAppToolCall({
    action: 'toggle_floating_face',
    value: 'true',
  });
  assert.deepEqual(res.button, {
    label: 'toggle_floating_face',
    action: 'toggle_floating_face',
    target: undefined,
    value: true,
    autoRun: true,
  });

  const nav = parseControlAppToolCall({
    action: 'navigate',
    target: 'chat',
  });
  assert.equal(nav.button?.action, 'navigate');
  assert.equal(nav.button?.target, 'chat');
  assert.equal(nav.button?.autoRun, true);
});

test('parseControlAppToolCall rejects disallowed actions and unsafe URLs', () => {
  const badAction = parseControlAppToolCall({ action: 'exec_shell', value: 'rm -rf' });
  assert.equal(badAction.button, null);

  const badUrl = parseControlAppToolCall({ action: 'open_url', target: 'javascript:alert(1)' });
  assert.equal(badUrl.button, null);

  const goodUrl = parseControlAppToolCall({ action: 'open_url', target: 'https://example.com' });
  assert.equal(goodUrl.button?.autoRun, false);
  assert.equal(goodUrl.button?.target, 'https://example.com');
});

test('parseControlAppToolCall truncates overly long strings', () => {
  const res = parseControlAppToolCall({
    action: 'add_memory',
    target: 'a'.repeat(150),
    value: 'b'.repeat(300),
  });
  assert.equal(res.button?.target?.length, 100);
  assert.equal(typeof res.button?.value === 'string' && res.button.value.length, 200);
});

test('parseControlAppToolCall allows generate_or_edit_image and send_chat_message with longer values', () => {
  const img = parseControlAppToolCall({
    action: 'generate_or_edit_image',
    target: '16:9',
    value: 'p'.repeat(450),
  });
  assert.equal(img.button?.action, 'generate_or_edit_image');
  assert.equal(img.button?.target, '16:9');
  assert.equal(typeof img.button?.value === 'string' && img.button.value.length, 450);

  const chat = parseControlAppToolCall({
    action: 'send_chat_message',
    target: 'post',
    value: 'مرحباً من الصوت',
  });
  assert.equal(chat.button?.action, 'send_chat_message');
  assert.equal(chat.button?.target, 'post');
  assert.equal(chat.button?.value, 'مرحباً من الصوت');
});

test('buildLiveToolDeclarations returns control_app, generate_or_edit_image, send_chat_message, and get_device_info', () => {
  const tools = buildLiveToolDeclarations({ OBJECT: 'OBJECT', STRING: 'STRING' });
  assert.equal(tools.length, 1);
  const names = tools[0].functionDeclarations.map((fn) => fn.name);
  assert.deepEqual(names, ['control_app', 'generate_or_edit_image', 'send_chat_message', 'get_device_info']);
});
