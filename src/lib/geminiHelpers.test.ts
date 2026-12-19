import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildGeminiContents,
  detectImageGenerationIntent,
  extractSafeUiActions,
  mergeConversationMessages,
  parseApiResponseText,
  parseDataUrl,
  stripHeavyMediaForLocalStorage,
} from './geminiHelpers';
import type { ChatMessage } from '../types';

test('parseDataUrl extracts normalized MIME type and stripped Base64 payload', () => {
  const img = parseDataUrl('data:image/jpg;base64, YWJj\nMTIz== ');
  assert.deepEqual(img, { mimeType: 'image/jpeg', data: 'YWJjMTIz==' });

  const pdf = parseDataUrl('data:application/pdf;base64,JVBERi0=');
  assert.deepEqual(pdf, { mimeType: 'application/pdf', data: 'JVBERi0=' });

  assert.equal(parseDataUrl('https://example.com/a.png'), null);
  assert.equal(parseDataUrl(''), null);
});

test('detectImageGenerationIntent matches Arabic and English draw/image prompts', () => {
  assert.deepEqual(detectImageGenerationIntent('ارسم لي قطة في الفضاء'), {
    isImageRequest: true,
    prompt: 'قطة في الفضاء',
  });
  assert.deepEqual(detectImageGenerationIntent('اصنع صورة روبوت مصري ذكي'), {
    isImageRequest: true,
    prompt: 'روبوت مصري ذكي',
  });
  assert.deepEqual(detectImageGenerationIntent('اصنعلي صورة قطة في القاهرة'), {
    isImageRequest: true,
    prompt: 'قطة في القاهرة',
  });
  assert.equal(detectImageGenerationIntent('اقرا الكلام اللي فيها').isImageRequest, false);
  assert.deepEqual(detectImageGenerationIntent('draw a futuristic Cairo skyline'), {
    isImageRequest: true,
    prompt: 'a futuristic Cairo skyline',
  });
  assert.equal(detectImageGenerationIntent('إزاي أرسم دائرة بـ CSS؟').isImageRequest, false);
  assert.equal(detectImageGenerationIntent('صباح الخير يا سعدون').isImageRequest, false);
});

test('buildGeminiContents builds multi-turn history and attaches inlineData for images/PDFs', () => {
  const contents = buildGeminiContents({
    message: 'ايه اللي في الصورة والملف؟',
    history: [
      { role: 'user', text: 'أهلاً' },
      { role: 'assistant', text: 'أهلاً بيك يا هندسة!' },
    ],
    attachments: [
      {
        id: '1',
        kind: 'image',
        name: 'cat.png',
        mimeType: 'image/png',
        dataUrl: 'data:image/png;base64,QUJDRA==',
      },
      {
        id: '2',
        kind: 'file',
        name: 'notes.pdf',
        mimeType: 'application/pdf',
        dataUrl: 'data:application/pdf;base64,JVBERi0=',
      },
      {
        id: '3',
        kind: 'file',
        name: 'main.py',
        mimeType: 'text/plain',
        textContent: 'print("hi")',
      },
    ],
  });

  assert.equal(contents.length, 3);
  assert.equal(contents[0].role, 'user');
  assert.equal(contents[1].role, 'model');
  assert.equal(contents[2].role, 'user');
  assert.deepEqual(contents[2].parts[0], { inlineData: { data: 'QUJDRA==', mimeType: 'image/png' } });
  assert.deepEqual(contents[2].parts[1], { inlineData: { data: 'JVBERi0=', mimeType: 'application/pdf' } });
  assert.ok(contents[2].parts[2].text?.includes('main.py'));
  assert.ok(contents[2].parts[2].text?.includes('print("hi")'));
});

test('extractSafeUiActions keeps allowed actions and neutralizes unsafe URLs', () => {
  const res = extractSafeUiActions(
    'تمام!\n[[UI_ACTIONS:[{"label":"فتح","action":"open_url","target":"javascript:alert(1)","autoRun":true},{"label":"الوضع الفاتح","action":"set_theme_mode","value":"light","autoRun":true},{"label":"موقع","action":"open_url","target":"https://example.com","autoRun":true}]]]'
  );
  assert.equal(res.cleanText, 'تمام!');
  assert.equal(res.actions.length, 2);
  assert.equal(res.actions[0].action, 'set_theme_mode');
  assert.equal(res.actions[1].action, 'open_url');
  assert.equal(res.actions[1].autoRun, false);
});

test('mergeConversationMessages preserves lossless IndexedDB images and attachments on reload', () => {
  const remote: ChatMessage[] = [
    {
      id: 'm1',
      role: 'assistant',
      text: 'صورة جاهزة',
      generatedImageUrl: 'data:image/jpeg;base64,SMALL',
      createdAt: 100,
    },
  ];
  const local: ChatMessage[] = [
    {
      id: 'm1',
      role: 'assistant',
      text: 'صورة جاهزة',
      generatedImageUrl: 'data:image/png;base64,FULL_LOSSLESS_DATA',
      imagePrompt: 'robot',
      createdAt: 100,
    },
    {
      id: 'm2',
      role: 'user',
      text: 'حلل الصورة',
      attachments: [{ id: 'a1', kind: 'image', name: 'x.png', mimeType: 'image/png', dataUrl: 'data:image/png;base64,AAA' }],
      createdAt: 200,
    },
  ];
  const merged = mergeConversationMessages(remote, local);
  assert.equal(merged.length, 2);
  assert.equal(merged[0].generatedImageUrl, 'data:image/png;base64,FULL_LOSSLESS_DATA');
  assert.equal(merged[0].imagePrompt, 'robot');
  assert.equal(merged[1].attachments?.length, 1);
});

test('stripHeavyMediaForLocalStorage drops large base64 strings while preserving metadata', () => {
  const big = 'data:image/png;base64,' + 'A'.repeat(60_000);
  const stripped = stripHeavyMediaForLocalStorage([
    {
      id: 'm1',
      role: 'assistant',
      text: 'hello',
      generatedImageUrl: big,
      attachments: [{ id: 'a1', kind: 'image', name: 'big.png', mimeType: 'image/png', dataUrl: big }],
      createdAt: 1,
    },
  ]);
  assert.equal(stripped[0].generatedImageUrl, null);
  assert.equal(stripped[0].attachments?.[0].dataUrl, undefined);
  assert.equal(stripped[0].attachments?.[0].name, 'big.png');
});

test('parseApiResponseText safely handles Vercel plain-text errors and valid JSON', () => {
  const vercel500 = parseApiResponseText('A server error has occurred\n\nFUNCTION_INVOCATION_FAILED', 500, false, 'fallback');
  assert.equal(vercel500.ok, false);
  assert.ok(vercel500.error?.includes('Vercel'));
  assert.ok(!vercel500.error?.includes('Unexpected token'));

  const payload413 = parseApiResponseText('Request Entity Too Large', 413, false, 'fallback');
  assert.equal(payload413.ok, false);
  assert.ok(payload413.error?.includes('حجم الصورة'));

  const notFound = parseApiResponseText('<html>404</html>', 404, false, 'fallback');
  assert.equal(notFound.ok, false);
  assert.ok(notFound.error?.includes('/api'));

  const timeout = parseApiResponseText('FUNCTION_INVOCATION_TIMEOUT', 504, false, 'fallback');
  assert.equal(timeout.ok, false);
  assert.ok(timeout.error?.includes('Timeout'));

  const jsonErr = parseApiResponseText(JSON.stringify({ error: 'مفتاح غير صالح' }), 403, false, 'fallback');
  assert.equal(jsonErr.ok, false);
  assert.equal(jsonErr.error, 'مفتاح غير صالح');

  const jsonOk = parseApiResponseText<{ text: string }>(JSON.stringify({ text: 'أهلاً' }), 200, true, 'fallback');
  assert.equal(jsonOk.ok, true);
  assert.equal(jsonOk.data?.text, 'أهلاً');
});

test('buildGeminiContents handles Arabic OCR image reading prompt with inlineData', () => {
  const contents = buildGeminiContents({
    message: 'اقرا الكلام اللي فيها',
    history: [],
    attachments: [
      {
        id: 'img1',
        kind: 'image',
        name: 'receipt.jpg',
        mimeType: 'image/jpeg',
        dataUrl: 'data:image/jpeg;base64,/9j/4AAQ',
      },
    ],
  });
  assert.equal(contents.length, 1);
  assert.deepEqual(contents[0].parts[0], { inlineData: { data: '/9j/4AAQ', mimeType: 'image/jpeg' } });
  assert.equal(contents[0].parts[1].text, 'اقرا الكلام اللي فيها');
});
