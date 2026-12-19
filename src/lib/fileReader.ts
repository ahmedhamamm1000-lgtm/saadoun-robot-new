import JSZip from 'jszip';
import { ChatAttachment } from '../types';

export const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
export const MAX_PDF_BYTES = 4 * 1024 * 1024;
export const MAX_AUDIO_BYTES = 5 * 1024 * 1024;
export const MAX_VIDEO_BYTES = 6 * 1024 * 1024;
export const MAX_TEXT_CHARS = 28_000;

export const ALL_FILES_ACCEPT = [
  'image/*',
  'audio/*',
  'video/mp4',
  'video/webm',
  'video/quicktime',
  'application/pdf',
  'text/*',
  '.pdf',
  '.doc',
  '.docx',
  '.xls',
  '.xlsx',
  '.ppt',
  '.pptx',
  '.odt',
  '.ods',
  '.odp',
  '.epub',
  '.rtf',
  '.txt',
  '.md',
  '.json',
  '.csv',
  '.tsv',
  '.xml',
  '.yaml',
  '.yml',
  '.html',
  '.htm',
  '.css',
  '.scss',
  '.js',
  '.jsx',
  '.ts',
  '.tsx',
  '.py',
  '.java',
  '.c',
  '.cpp',
  '.h',
  '.ino',
  '.cs',
  '.go',
  '.rs',
  '.php',
  '.rb',
  '.sql',
  '.sh',
  '.bat',
  '.ps1',
  '.log',
  '.ini',
  '.cfg',
  '.conf',
  '.env',
  '.srt',
  '.vtt',
  '.svg',
  '.tex',
  '.quran',
].join(',');

export function compressImageToDataUrl(file: File, maxDim = 1280): Promise<{ dataUrl: string; mimeType: string }> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        try {
          const encode = (dim: number, asPng: boolean, quality: number): { dataUrl: string; mimeType: string } => {
            const canvas = document.createElement('canvas');
            const scale = Math.min(1, dim / Math.max(img.width, img.height));
            canvas.width = Math.max(1, Math.round(img.width * scale));
            canvas.height = Math.max(1, Math.round(img.height * scale));
            const ctx = canvas.getContext('2d');
            if (!ctx) throw new Error('Canvas context unavailable');
            if (!asPng) {
              // White backdrop prevents transparent PNG screenshots from turning black when converted to JPEG
              ctx.fillStyle = '#FFFFFF';
              ctx.fillRect(0, 0, canvas.width, canvas.height);
            }
            ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
            return asPng
              ? { dataUrl: canvas.toDataURL('image/png'), mimeType: 'image/png' }
              : { dataUrl: canvas.toDataURL('image/jpeg', quality), mimeType: 'image/jpeg' };
          };

          const preferPng = file.type === 'image/png' && file.size <= 900 * 1024;
          let result = encode(maxDim, preferPng, 0.85);
          // Stay safely under Vercel's 4.5MB serverless body limit (Base64 inflates size)
          if (result.dataUrl.length > 1_800_000) {
            result = encode(maxDim, false, 0.8);
          }
          if (result.dataUrl.length > 2_200_000) {
            result = encode(1024, false, 0.74);
          }
          resolve(result);
        } catch {
          reject(new Error('تعذر تجهيز الصورة للقراءة. جرّب صورة بصيغة JPG أو PNG.'));
        }
      };
      img.onerror = () => reject(new Error('تعذر تحميل الصورة. تأكد أنها بصيغة JPG أو PNG أو WebP مدعومة.'));
      img.src = String(reader.result || '');
    };
    reader.onerror = () => reject(new Error('تعذر قراءة ملف الصورة'));
    reader.readAsDataURL(file);
  });
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('تعذر قراءة الملف'));
    reader.readAsDataURL(file);
  });
}

/** Smart text decoder supporting UTF-8 and Windows-1256 (Arabic legacy files) */
async function readTextWithArabicFallback(file: File): Promise<string> {
  const buf = await file.arrayBuffer();
  const utf8 = new TextDecoder('utf-8', { fatal: false }).decode(buf);
  const replacementCount = (utf8.match(/\uFFFD/g) || []).length;
  if (replacementCount > 2) {
    try {
      const win1256 = new TextDecoder('windows-1256', { fatal: false }).decode(buf);
      const winReplacementCount = (win1256.match(/\uFFFD/g) || []).length;
      if (winReplacementCount < replacementCount) {
        return win1256;
      }
    } catch {
      // Fallback to UTF-8
    }
  }
  return utf8;
}

function stripXmlTags(xml: string): string {
  return xml
    .replace(/<w:br\s*\/?>/gi, '\n')
    .replace(/<\/w:p>/gi, '\n')
    .replace(/<\/w:tr>/gi, '\n')
    .replace(/<w:tab\s*\/?>/gi, '\t')
    .replace(/<\/a:p>/gi, '\n')
    .replace(/<\/text:p>/gi, '\n')
    .replace(/<\/p>/gi, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/li>/gi, '\n')
    .replace(/<\/h[1-6]>/gi, '\n')
    .replace(/<\/tr>/gi, '\n')
    .replace(/<\/td>/gi, ' | ')
    .replace(/<\/th>/gi, ' | ')
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_m, n) => String.fromCharCode(Number(n)))
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function stripRtf(rtf: string): string {
  // Handle basic Unicode escapes \uNNNN? commonly found in Arabic RTF files
  const withUnicode = rtf
    .replace(/\\u(-?\d+)\??/g, (_m, code) => {
      let n = Number(code);
      if (n < 0) n += 65536;
      return String.fromCharCode(n);
    })
    .replace(/\\par[d]?\b/g, '\n')
    .replace(/\\line\b/g, '\n')
    .replace(/\\tab\b/g, '\t')
    .replace(/\\'([0-9a-fA-F]{2})/g, (_m, hex) => {
      try {
        return new TextDecoder('windows-1256').decode(new Uint8Array([parseInt(hex, 16)]));
      } catch {
        return '';
      }
    });
  return withUnicode
    .replace(/\{\\[^{}]*\}/g, '')
    .replace(/\\[a-zA-Z]+-?\d* ?/g, '')
    .replace(/[{}]/g, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

async function extractDocxText(zip: JSZip): Promise<string> {
  const parts: string[] = [];
  const docFile = zip.file('word/document.xml');
  if (docFile) {
    parts.push(stripXmlTags(await docFile.async('text')));
  }
  const extraFiles = Object.keys(zip.files)
    .filter((k) => /^word\/(header|footer|footnotes)\d*\.xml$/i.test(k))
    .sort();
  for (const name of extraFiles.slice(0, 4)) {
    const content = stripXmlTags(await zip.files[name].async('text'));
    if (content) parts.push(content);
  }
  return parts.filter(Boolean).join('\n\n');
}

async function extractPptxText(zip: JSZip): Promise<string> {
  const slideNames = Object.keys(zip.files)
    .filter((k) => /^ppt\/slides\/slide\d+\.xml$/i.test(k))
    .sort((a, b) => {
      const na = Number(a.match(/\d+/)?.[0] || 0);
      const nb = Number(b.match(/\d+/)?.[0] || 0);
      return na - nb;
    });
  const slides: string[] = [];
  for (const name of slideNames.slice(0, 40)) {
    const idx = name.match(/\d+/)?.[0] || '';
    const txt = stripXmlTags(await zip.files[name].async('text'));
    if (txt) slides.push(`[شريحة ${idx}]\n${txt}`);
  }
  return slides.join('\n\n');
}

async function extractXlsxText(zip: JSZip): Promise<string> {
  const sharedStrings: string[] = [];
  const sharedFile = zip.file('xl/sharedStrings.xml');
  if (sharedFile) {
    const xml = await sharedFile.async('text');
    const siMatches = xml.match(/<si\b[^>]*>[\s\S]*?<\/si>/gi) || [];
    for (const si of siMatches) {
      sharedStrings.push(stripXmlTags(si).replace(/\n/g, ' '));
    }
  }

  const sheetNames = Object.keys(zip.files)
    .filter((k) => /^xl\/worksheets\/sheet\d+\.xml$/i.test(k))
    .sort((a, b) => {
      const na = Number(a.match(/\d+/)?.[0] || 0);
      const nb = Number(b.match(/\d+/)?.[0] || 0);
      return na - nb;
    });

  const sheets: string[] = [];
  for (const name of sheetNames.slice(0, 10)) {
    const idx = name.match(/\d+/)?.[0] || '';
    const xml = await zip.files[name].async('text');
    const rows = xml.match(/<row\b[^>]*>[\s\S]*?<\/row>/gi) || [];
    const lines: string[] = [];
    for (const row of rows.slice(0, 180)) {
      const cells = row.match(/<c\b[^>]*?(?:\/>|>[\s\S]*?<\/c>)/gi) || [];
      const values: string[] = [];
      for (const cell of cells) {
        const typeMatch = cell.match(/\bt="([^"]+)"/);
        const cellType = typeMatch ? typeMatch[1] : '';
        const valMatch = cell.match(/<v>([\s\S]*?)<\/v>/);
        const inlineMatch = cell.match(/<is>([\s\S]*?)<\/is>/);
        if (cellType === 's' && valMatch) {
          values.push(sharedStrings[Number(valMatch[1])] ?? valMatch[1]);
        } else if (cellType === 'inlineStr' && inlineMatch) {
          values.push(stripXmlTags(inlineMatch[1]).replace(/\n/g, ' '));
        } else if (valMatch) {
          values.push(valMatch[1]);
        }
      }
      if (values.some((v) => v.trim().length > 0)) {
        lines.push(values.join(' | '));
      }
    }
    if (lines.length > 0) {
      sheets.push(`[ورقة ${idx}]\n${lines.join('\n')}`);
    }
  }
  return sheets.join('\n\n');
}

async function extractOpenDocText(zip: JSZip): Promise<string> {
  const contentFile = zip.file('content.xml');
  if (!contentFile) return '';
  return stripXmlTags(await contentFile.async('text'));
}

async function extractEpubText(zip: JSZip): Promise<string> {
  const chapters = Object.keys(zip.files)
    .filter((k) => /\.(xhtml|html|htm)$/i.test(k) && !zip.files[k].dir)
    .sort();
  const out: string[] = [];
  for (const name of chapters.slice(0, 20)) {
    const txt = stripXmlTags(await zip.files[name].async('text'));
    if (txt) out.push(txt);
    if (out.join('\n\n').length > MAX_TEXT_CHARS) break;
  }
  return out.join('\n\n');
}

export async function readAnyFileAsAttachment(file: File): Promise<ChatAttachment> {
  const ext = (file.name.split('.').pop() || '').toLowerCase();
  const mime = (file.type || '').toLowerCase();
  const id = `att_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;

  // 1. SVG stays readable as XML text so AI can inspect & edit vector code
  if (ext === 'svg' || mime === 'image/svg+xml') {
    const textContent = (await readTextWithArabicFallback(file)).slice(0, MAX_TEXT_CHARS);
    return {
      id,
      kind: 'file',
      name: file.name,
      mimeType: 'image/svg+xml',
      textContent,
      sizeBytes: file.size,
    };
  }

  // 2. Raster images (JPEG, PNG, WebP, GIF, BMP, HEIC...)
  if (mime.startsWith('image/') || ['jpg', 'jpeg', 'png', 'webp', 'gif', 'bmp'].includes(ext)) {
    if (file.size > MAX_IMAGE_BYTES) {
      throw new Error(`الصورة (${file.name}) كبيرة جداً (الحد الأقصى 8 ميجا).`);
    }
    const { dataUrl, mimeType } = await compressImageToDataUrl(file, 1280);
    return {
      id,
      kind: 'image',
      name: file.name,
      mimeType,
      dataUrl,
      sizeBytes: file.size,
    };
  }

  // 3. PDF documents
  if (mime === 'application/pdf' || ext === 'pdf') {
    if (file.size > MAX_PDF_BYTES) {
      throw new Error(`ملف PDF (${file.name}) أكبر من 4 ميجا.`);
    }
    const dataUrl = await readFileAsDataUrl(file);
    return {
      id,
      kind: 'file',
      name: file.name,
      mimeType: 'application/pdf',
      dataUrl,
      sizeBytes: file.size,
    };
  }

  // 4. Audio files (MP3, WAV, M4A, OGG, WebM, AAC)
  if (mime.startsWith('audio/') || ['mp3', 'wav', 'm4a', 'ogg', 'aac', 'flac'].includes(ext)) {
    if (file.size > MAX_AUDIO_BYTES) {
      throw new Error(`ملف الصوت (${file.name}) أكبر من 5 ميجا.`);
    }
    const dataUrl = await readFileAsDataUrl(file);
    const fallbackMime =
      ext === 'mp3'
        ? 'audio/mpeg'
        : ext === 'wav'
          ? 'audio/wav'
          : ext === 'm4a'
            ? 'audio/mp4'
            : ext === 'ogg'
              ? 'audio/ogg'
              : ext === 'aac'
                ? 'audio/aac'
                : mime || 'audio/mpeg';
    return {
      id,
      kind: 'audio',
      name: file.name,
      mimeType: mime || fallbackMime,
      dataUrl,
      sizeBytes: file.size,
    };
  }

  // 5. Short video clips (MP4, WebM, MOV)
  if (mime.startsWith('video/') || ['mp4', 'webm', 'mov'].includes(ext)) {
    if (file.size > MAX_VIDEO_BYTES) {
      throw new Error(`ملف الفيديو (${file.name}) أكبر من 6 ميجا.`);
    }
    const dataUrl = await readFileAsDataUrl(file);
    const fallbackMime =
      ext === 'webm' ? 'video/webm' : ext === 'mov' ? 'video/quicktime' : 'video/mp4';
    return {
      id,
      kind: 'video',
      name: file.name,
      mimeType: mime || fallbackMime,
      dataUrl,
      sizeBytes: file.size,
    };
  }

  // 6. Office / OpenDocument / eBook ZIP formats (.docx, .pptx, .xlsx, .odt, .ods, .odp, .epub)
  if (['docx', 'pptx', 'xlsx', 'odt', 'ods', 'odp', 'epub'].includes(ext)) {
    const zip = await JSZip.loadAsync(await file.arrayBuffer());
    let extracted = '';
    if (ext === 'docx') extracted = await extractDocxText(zip);
    else if (ext === 'pptx') extracted = await extractPptxText(zip);
    else if (ext === 'xlsx') extracted = await extractXlsxText(zip);
    else if (ext === 'epub') extracted = await extractEpubText(zip);
    else extracted = await extractOpenDocText(zip);

    if (!extracted.trim()) {
      throw new Error(`لم يُعثر على نص قابل للقراءة داخل الملف (${file.name}).`);
    }
    return {
      id,
      kind: 'file',
      name: file.name,
      mimeType: mime || `application/${ext}`,
      textContent: extracted.slice(0, MAX_TEXT_CHARS),
      sizeBytes: file.size,
    };
  }

  // 7. RTF documents
  if (ext === 'rtf' || mime === 'application/rtf' || mime === 'text/rtf') {
    const raw = await readTextWithArabicFallback(file);
    const cleaned = stripRtf(raw);
    return {
      id,
      kind: 'file',
      name: file.name,
      mimeType: 'text/rtf',
      textContent: cleaned.slice(0, MAX_TEXT_CHARS),
      sizeBytes: file.size,
    };
  }

  // 8. Legacy binary .doc/.xls/.ppt hint
  if (['doc', 'xls', 'ppt'].includes(ext)) {
    const fallbackText = await readTextWithArabicFallback(file);
    const printableRatio =
      (fallbackText.match(/[\u0600-\u06FFa-zA-Z0-9\s.,:;?!()-]/g) || []).length /
      Math.max(1, fallbackText.length);
    if (printableRatio < 0.55) {
      throw new Error(
        `الملف (${file.name}) بصيغة أوفيس قديمة (.${ext}). احفظه بصيغة .${ext}x أو PDF أو TXT لقراءة كل محتواه بدقة.`
      );
    }
    return {
      id,
      kind: 'file',
      name: file.name,
      mimeType: mime || 'text/plain',
      textContent: fallbackText.slice(0, MAX_TEXT_CHARS),
      sizeBytes: file.size,
    };
  }

  // 9. Any text / code / JSON / CSV / XML / SRT / VTT / Quran / config file
  const textContent = (await readTextWithArabicFallback(file)).slice(0, MAX_TEXT_CHARS);
  return {
    id,
    kind: 'file',
    name: file.name,
    mimeType: mime || 'text/plain',
    textContent,
    sizeBytes: file.size,
  };
}
