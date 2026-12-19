import test from 'node:test';
import assert from 'node:assert/strict';
import {
  detectWebSearchIntent,
  enrichAndDedupeSources,
  extractPageMetadataFromHtml,
  extractUrlsFromText,
  isBlockedHostOrIp,
  normalizeSafeHttpUrl,
  serializeSourcesForFirestore,
} from './webSearch';

test('normalizeSafeHttpUrl accepts http/https and blocks dangerous schemes', () => {
  assert.equal(normalizeSafeHttpUrl('https://amazon.eg/dp/B0123?ref=1.'), 'https://amazon.eg/dp/B0123?ref=1');
  assert.equal(normalizeSafeHttpUrl('javascript:alert(1)'), null);
  assert.equal(normalizeSafeHttpUrl('file:///etc/passwd'), null);
  assert.equal(normalizeSafeHttpUrl('data:text/html,<script>1</script>'), null);
});

test('isBlockedHostOrIp blocks localhost, private ranges, cloud metadata, and IPv6 local', () => {
  assert.equal(isBlockedHostOrIp('localhost'), true);
  assert.equal(isBlockedHostOrIp('127.0.0.1'), true);
  assert.equal(isBlockedHostOrIp('10.0.0.5'), true);
  assert.equal(isBlockedHostOrIp('172.16.4.2'), true);
  assert.equal(isBlockedHostOrIp('192.168.1.1'), true);
  assert.equal(isBlockedHostOrIp('169.254.169.254'), true);
  assert.equal(isBlockedHostOrIp('100.64.0.1'), true);
  assert.equal(isBlockedHostOrIp('::1'), true);
  assert.equal(isBlockedHostOrIp('::ffff:127.0.0.1'), true);
  assert.equal(isBlockedHostOrIp('fe80::1'), true);
  assert.equal(isBlockedHostOrIp('metadata.google.internal'), true);
  assert.equal(isBlockedHostOrIp('amazon.eg'), false);
  assert.equal(isBlockedHostOrIp('93.184.216.34'), false);
});

test('extractUrlsFromText finds full URLs and bare domains while ignoring code filenames', () => {
  const urls = extractUrlsFromText('ادخل على موقع amazon.eg/dp/B123 وشوف https://www.wikipedia.org/wiki/Egypt وقارن مع main.py و config.json');
  assert.deepEqual(urls, ['https://www.wikipedia.org/wiki/Egypt', 'https://amazon.eg/dp/B123']);
});

test('detectWebSearchIntent detects prices, site visits, URLs, and Arabic search requests', () => {
  const priceRes = detectWebSearchIntent('سعر آيفون 16 في مصر كام دلوقتي؟');
  assert.equal(priceRes.shouldSearch, true);
  assert.equal(priceRes.isPriceQuery, true);

  const siteRes = detectWebSearchIntent('ادخل على موقع jumia.com.eg وهاتلي عروض اللابتوبات');
  assert.equal(siteRes.shouldSearch, true);
  assert.equal(siteRes.hasUrl, true);
  assert.deepEqual(siteRes.urls, ['https://jumia.com.eg/']);

  const plainChat = detectWebSearchIntent('صباح الخير يا سعدون عامل ايه');
  assert.equal(plainChat.shouldSearch, false);
  assert.equal(plainChat.hasUrl, false);
});

test('extractPageMetadataFromHtml extracts OpenGraph, JSON-LD price, and safe relative image', () => {
  const html = `
    <html>
      <head>
        <title>موبايل آيفون 16 برو - متجر</title>
        <meta property="og:title" content="iPhone 16 Pro 256GB" />
        <meta property="og:description" content="أحدث هاتف من آبل بكاميرا متطورة." />
        <meta property="og:image" content="/images/iphone16.jpg" />
        <meta property="og:site_name" content="EgyptStore" />
        <script type="application/ld+json">
          {
            "@context": "https://schema.org",
            "@type": "Product",
            "name": "iPhone 16 Pro",
            "offers": { "@type": "Offer", "price": "59999", "priceCurrency": "EGP" }
          }
        </script>
      </head>
      <body><script>evil()</script><p>متوفر للشحن الفوري</p></body>
    </html>
  `;
  const meta = extractPageMetadataFromHtml(html, 'https://example.com/product/iphone-16');
  assert.equal(meta.title, 'iPhone 16 Pro 256GB');
  assert.equal(meta.description, 'أحدث هاتف من آبل بكاميرا متطورة.');
  assert.equal(meta.imageUrl, 'https://example.com/images/iphone16.jpg');
  assert.equal(meta.siteName, 'EgyptStore');
  assert.equal(meta.price, '59999 EGP');
  assert.ok(meta.faviconUrl?.includes('example.com'));
});

test('enrichAndDedupeSources deduplicates URLs, drops unsafe links, and fits Firestore limit', () => {
  const enriched = enrichAndDedupeSources([
    { url: 'https://example.com/a', title: 'صفحة أ', snippet: 'ملخص مفيد' },
    { url: 'https://example.com/a', title: 'مكررة' },
    { url: 'javascript:alert(1)', title: 'خطر' },
    { url: 'https://amazon.eg/b', title: 'منتج ب', price: '1200 EGP', visited: true },
  ]);
  assert.equal(enriched.length, 2);
  assert.equal(enriched[0].domain, 'example.com');
  assert.equal(enriched[1].price, '1200 EGP');
  assert.equal(enriched[1].visited, true);
  const serialized = serializeSourcesForFirestore(enriched);
  assert.ok(serialized && serialized.length < 7800);
});
