import type { CitationSource } from '../types';

export interface WebSearchIntent {
  shouldSearch: boolean;
  hasUrl: boolean;
  isPriceQuery: boolean;
  urls: string[];
}

export interface PagePreviewMetadata {
  url: string;
  domain: string;
  siteName: string;
  title: string;
  description: string;
  imageUrl?: string;
  price?: string;
  currency?: string;
  excerpt?: string;
  faviconUrl?: string;
  fetchedAt: number;
}

const KNOWN_TLDS = new Set([
  'com', 'net', 'org', 'eg', 'sa', 'ae', 'io', 'ai', 'app', 'dev', 'me',
  'co', 'info', 'edu', 'gov', 'tv', 'shop', 'store', 'online', 'site',
  'tech', 'news', 'blog', 'pro', 'xyz', 'uk', 'de', 'fr', 'jp', 'ru',
]);

const FILE_EXT_IGNORE = new Set([
  'js', 'ts', 'tsx', 'jsx', 'py', 'css', 'html', 'htm', 'json', 'csv',
  'xml', 'yaml', 'yml', 'md', 'txt', 'pdf', 'png', 'jpg', 'jpeg', 'webp',
  'gif', 'svg', 'mp3', 'mp4', 'wav', 'zip', 'ino', 'cpp', 'java', 'sql',
]);

/**
 * Validates and normalizes an http/https URL. Rejects javascript:, data:, file:, etc.
 */
export function normalizeSafeHttpUrl(raw: string | undefined | null): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim().replace(/[.,;:!?؟،)»"'\]}>]+$/g, '');
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    if (!parsed.hostname || !parsed.hostname.includes('.')) return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

/**
 * Resolves a possibly relative asset URL against a base page URL, keeping only safe http(s).
 */
export function resolveSafeUrl(candidate: string | undefined | null, baseUrl: string): string | undefined {
  if (!candidate || typeof candidate !== 'string') return undefined;
  const clean = candidate.trim();
  if (!clean || /^data:/i.test(clean) || /^javascript:/i.test(clean)) return undefined;
  try {
    const resolved = new URL(clean, baseUrl);
    if (resolved.protocol !== 'http:' && resolved.protocol !== 'https:') return undefined;
    return resolved.toString();
  } catch {
    return undefined;
  }
}

/**
 * Checks whether a hostname or IP literal targets loopback, private, link-local, or cloud metadata networks.
 */
export function isBlockedHostOrIp(hostOrIp: string): boolean {
  const raw = (hostOrIp || '').trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!raw) return true;

  if (
    raw === 'localhost' ||
    raw.endsWith('.localhost') ||
    raw.endsWith('.local') ||
    raw.endsWith('.internal') ||
    raw.endsWith('.home.arpa') ||
    raw === 'metadata.google.internal'
  ) {
    return true;
  }

  // Handle IPv4-mapped IPv6 like ::ffff:127.0.0.1
  const v4Mapped = raw.match(/^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/);
  const target = v4Mapped ? v4Mapped[1] : raw;

  // IPv4 checks
  const v4 = target.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (v4) {
    const [a, b, c, d] = [Number(v4[1]), Number(v4[2]), Number(v4[3]), Number(v4[4])];
    if ([a, b, c, d].some((n) => Number.isNaN(n) || n < 0 || n > 255)) return true;
    if (a === 0 || a === 10 || a === 127) return true; // 0.0.0.0/8, 10.0.0.0/8, 127.0.0.0/8
    if (a === 169 && b === 254) return true; // Link-local & cloud metadata
    if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
    if (a === 192 && b === 168) return true; // 192.168.0.0/16
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT 100.64.0.0/10
    if (a >= 224) return true; // Multicast & reserved
    return false;
  }

  // IPv6 checks
  if (raw.includes(':')) {
    if (raw === '::' || raw === '::1') return true;
    if (/^fe[89ab][0-9a-f]:/i.test(raw)) return true; // Link-local fe80::/10
    if (/^f[cd][0-9a-f]{2}:/i.test(raw)) return true; // Unique local fc00::/7
    if (/^ff[0-9a-f]{2}:/i.test(raw)) return true; // Multicast
  }

  return false;
}

/**
 * Extracts clean http(s) URLs and recognized bare domains (e.g. amazon.eg, wikipedia.org) from text.
 */
export function extractUrlsFromText(text: string): string[] {
  if (!text || typeof text !== 'string') return [];
  const found: string[] = [];
  const seen = new Set<string>();

  const pushUnique = (rawUrl: string) => {
    const norm = normalizeSafeHttpUrl(rawUrl);
    if (!norm || seen.has(norm)) return;
    try {
      const parsed = new URL(norm);
      if (isBlockedHostOrIp(parsed.hostname)) return;
    } catch {
      return;
    }
    seen.add(norm);
    found.push(norm);
  };

  // 1. Explicit http(s) URLs
  const explicitMatches = text.match(/https?:\/\/[^\s<>"'`\u060C\u061B\u061F]+/gi) || [];
  for (const m of explicitMatches) {
    pushUnique(m);
  }

  // 2. Bare domains (e.g. amazon.eg/dp/..., jumia.com.eg, www.noon.com, gsmarena.com)
  const bareMatches = text.match(/\b(?:www\.)?[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9-]{2,63})+\b(?:\/[^\s<>"'`\u060C\u061B\u061F]*)?/gi) || [];
  for (const raw of bareMatches) {
    if (text.includes(`http://${raw}`) || text.includes(`https://${raw}`)) continue;
    const hostPart = raw.split('/')[0].toLowerCase();
    const parts = hostPart.split('.');
    const tld = parts[parts.length - 1];
    if (FILE_EXT_IGNORE.has(tld)) continue;
    if (!KNOWN_TLDS.has(tld)) continue;
    if (/^\d+(?:\.\d+)+$/.test(hostPart)) continue;
    pushUnique(`https://${raw}`);
  }

  return found.slice(0, 6);
}

/**
 * Detects whether the user message warrants live web search and/or URL context fetching.
 */
export function detectWebSearchIntent(rawText: string): WebSearchIntent {
  const text = (rawText || '').trim();
  if (!text) return { shouldSearch: false, hasUrl: false, isPriceQuery: false, urls: [] };

  const urls = extractUrlsFromText(text);
  const hasUrl = urls.length > 0;

  const isPriceQuery =
    /(?:سعر|أسعار|اسعار|بكام|ثمن|تكلفة|عروض|عرض\s+سعر|أرخص|ارخص|متوسط\s+سعر|price|cost|how much|deal|discount)/i.test(text);

  const hasSiteVisitIntent =
    /(?:ادخل\s+(?:على|لـ?)?\s*موقع|افتح\s+(?:لي\s+)?موقع|خش\s+(?:على\s+)?موقع|شوفلي\s+من\s+موقع|من\s+الموقع|من\s+موقع|الرابط|لينك|معاينة|تفاصيل\s+المنتج|visit|open\s+site|fetch\s+url|from\s+website)/i.test(text);

  const hasSearchIntent =
    /(?:ابحث|بحث|دورلي|دوّرلي|دور\s+على|جيبلي|هاتلي|آخر\s+أخبار|اخر\s+اخبار|أحدث|احدث|جديد|النهاردة|النهارده|اليوم|دلوقتي|حالي[اً]|مواصفات|مقارنة|تقييم|مراجعة|أفضل\s+|افضل\s+|فين\s+ألاقي|فين\s+اشتري|اشتري|أمازون|امازون|جوميا|نون|اوليكس|دوبيزل|ويكيبيديا|search|google|latest|today|specs|review|compare|amazon|jumia|noon|wikipedia|2025|2026)/i.test(text);

  return {
    shouldSearch: hasUrl || isPriceQuery || hasSiteVisitIntent || hasSearchIntent,
    hasUrl,
    isPriceQuery,
    urls,
  };
}

export function getHostnameFromUrl(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./i, '');
  } catch {
    return url;
  }
}

export function getFaviconUrl(url: string): string {
  const host = getHostnameFromUrl(url);
  if (!host || !host.includes('.')) return '';
  return `https://www.google.com/s2/favicons?domain=${encodeURIComponent(host)}&sz=64`;
}

export function decodeHtmlEntities(input: string): string {
  return (input || '')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&#(\d+);/g, (_m, n) => {
      const code = Number(n);
      return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : '';
    })
    .replace(/&#x([0-9a-f]+);/gi, (_m, hex) => {
      const code = parseInt(hex, 16);
      return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : '';
    });
}

function extractMetaContent(html: string, attrValue: string): string | undefined {
  const escaped = attrValue.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re1 = new RegExp(
    `<meta[^>]+(?:property|name|itemprop)\\s*=\\s*["']${escaped}["'][^>]*content\\s*=\\s*["']([^"']*)["'][^>]*>`,
    'i'
  );
  const re2 = new RegExp(
    `<meta[^>]+content\\s*=\\s*["']([^"']*)["'][^>]*(?:property|name|itemprop)\\s*=\\s*["']${escaped}["'][^>]*>`,
    'i'
  );
  const match = html.match(re1) || html.match(re2);
  if (!match?.[1]) return undefined;
  const cleaned = decodeHtmlEntities(match[1]).replace(/\s+/g, ' ').trim();
  return cleaned || undefined;
}

function extractJsonLdOffer(html: string): { price?: string; currency?: string; title?: string; image?: string } {
  const blocks = html.match(/<script[^>]+type\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi) || [];
  const walk = (node: unknown): { price?: string; currency?: string; title?: string; image?: string } => {
    if (!node || typeof node !== 'object') return {};
    if (Array.isArray(node)) {
      for (const item of node) {
        const res = walk(item);
        if (res.price) return res;
      }
      return {};
    }
    const rec = node as Record<string, unknown>;
    const offers = rec.offers;
    if (offers) {
      const offerObj = Array.isArray(offers) ? offers[0] : offers;
      if (offerObj && typeof offerObj === 'object') {
        const o = offerObj as Record<string, unknown>;
        const rawPrice = o.price ?? o.lowPrice ?? o.highPrice;
        if (rawPrice !== undefined && rawPrice !== null && String(rawPrice).trim()) {
          const imgRaw = rec.image;
          const imgStr =
            typeof imgRaw === 'string'
              ? imgRaw
              : Array.isArray(imgRaw) && typeof imgRaw[0] === 'string'
                ? imgRaw[0]
                : undefined;
          return {
            price: String(rawPrice).trim().slice(0, 32),
            currency: typeof o.priceCurrency === 'string' ? o.priceCurrency.trim().slice(0, 12) : undefined,
            title: typeof rec.name === 'string' ? rec.name.trim().slice(0, 140) : undefined,
            image: imgStr,
          };
        }
      }
    }
    if (rec['@graph']) return walk(rec['@graph']);
    return {};
  };

  for (const block of blocks.slice(0, 6)) {
    const inner = block.replace(/^<script[^>]*>/i, '').replace(/<\/script>$/i, '').trim();
    if (!inner) continue;
    try {
      const parsed = JSON.parse(inner);
      const found = walk(parsed);
      if (found.price) return found;
    } catch {
      // Ignore malformed JSON-LD blocks
    }
  }
  return {};
}

/**
 * Safely parses OpenGraph, meta description, JSON-LD price, and plain-text excerpt from raw HTML.
 * Zero DOM injection / zero script execution.
 */
export function extractPageMetadataFromHtml(html: string, pageUrl: string): PagePreviewMetadata {
  const safeHtml = (html || '').slice(0, 450_000);
  const domain = getHostnameFromUrl(pageUrl);

  const jsonLd = extractJsonLdOffer(safeHtml);
  const titleMatch = safeHtml.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const rawTitle =
    extractMetaContent(safeHtml, 'og:title') ||
    extractMetaContent(safeHtml, 'twitter:title') ||
    jsonLd.title ||
    (titleMatch ? decodeHtmlEntities(titleMatch[1]) : '') ||
    domain;
  const title = rawTitle.replace(/\s+/g, ' ').trim().slice(0, 160);

  const description = (
    extractMetaContent(safeHtml, 'og:description') ||
    extractMetaContent(safeHtml, 'twitter:description') ||
    extractMetaContent(safeHtml, 'description') ||
    ''
  ).slice(0, 320);

  const siteName = (extractMetaContent(safeHtml, 'og:site_name') || domain).slice(0, 60);

  const rawImg =
    extractMetaContent(safeHtml, 'og:image') ||
    extractMetaContent(safeHtml, 'twitter:image') ||
    jsonLd.image;
  const imageUrl = resolveSafeUrl(rawImg, pageUrl);

  const metaPrice =
    extractMetaContent(safeHtml, 'product:price:amount') ||
    extractMetaContent(safeHtml, 'og:price:amount') ||
    extractMetaContent(safeHtml, 'price') ||
    jsonLd.price;
  const metaCurrency =
    extractMetaContent(safeHtml, 'product:price:currency') ||
    extractMetaContent(safeHtml, 'og:price:currency') ||
    extractMetaContent(safeHtml, 'priceCurrency') ||
    jsonLd.currency;

  const strippedText = decodeHtmlEntities(
    safeHtml
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
      .replace(/<svg[\s\S]*?<\/svg>/gi, ' ')
      .replace(/<!--[\s\S]*?-->/g, ' ')
      .replace(/<[^>]+>/g, ' ')
  )
    .replace(/\s+/g, ' ')
    .trim();

  const excerpt = (description || strippedText).slice(0, 300);

  let price: string | undefined;
  let currency: string | undefined = metaCurrency;
  if (metaPrice) {
    price = metaCurrency ? `${metaPrice} ${metaCurrency}` : metaPrice;
  } else {
    const regexPrice = `${title} ${description}`.match(
      /(\d{1,3}(?:[,\u066C]\d{3})*(?:\.\d{1,2})?)\s*(ج\.?\s*م|جنيه|EGP|USD|\$|SAR|ريال|AED|درهم|EUR|€)/i
    );
    if (regexPrice) {
      price = `${regexPrice[1]} ${regexPrice[2]}`;
      currency = regexPrice[2];
    }
  }

  return {
    url: pageUrl,
    domain,
    siteName,
    title,
    description,
    imageUrl,
    price,
    currency,
    excerpt,
    faviconUrl: getFaviconUrl(pageUrl),
    fetchedAt: Date.now(),
  };
}

/**
 * Normalizes, enriches, deduplicates, and caps citation sources for display & Firestore persistence.
 */
export function enrichAndDedupeSources(
  rawSources: Array<Partial<CitationSource>>,
  maxCount = 8
): CitationSource[] {
  const seen = new Set<string>();
  const out: CitationSource[] = [];

  for (const s of rawSources || []) {
    const url = normalizeSafeHttpUrl(s?.url);
    if (!url || seen.has(url)) continue;
    seen.add(url);
    const domain = (s.domain || getHostnameFromUrl(url)).slice(0, 80);
    const title = (typeof s.title === 'string' && s.title.trim() ? s.title.trim() : domain).slice(0, 140);
    const snippet = typeof s.snippet === 'string' && s.snippet.trim() ? s.snippet.trim().slice(0, 260) : undefined;
    const imageUrl = s.imageUrl ? normalizeSafeHttpUrl(s.imageUrl) || undefined : undefined;
    const price = typeof s.price === 'string' && s.price.trim() ? s.price.trim().slice(0, 48) : undefined;
    out.push({
      url,
      title,
      domain,
      ...(snippet ? { snippet } : {}),
      ...(imageUrl ? { imageUrl } : {}),
      ...(price ? { price } : {}),
      ...(s.visited ? { visited: true } : {}),
    });
    if (out.length >= maxCount) break;
  }

  return out;
}

/**
 * Serializes sources safely within Firestore's 8000-byte sourcesJson rule limit.
 */
export function serializeSourcesForFirestore(sources: CitationSource[]): string | undefined {
  if (!sources || sources.length === 0) return undefined;
  let trimmed = sources.slice(0, 8);
  let json = JSON.stringify(trimmed);
  while (json.length > 7400 && trimmed.length > 1) {
    trimmed = trimmed.slice(0, trimmed.length - 1);
    json = JSON.stringify(trimmed);
  }
  return json.length <= 7800 ? json : undefined;
}
