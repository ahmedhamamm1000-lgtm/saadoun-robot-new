import React, { useState } from 'react';
import {
  ExternalLink,
  Eye,
  Globe,
  Loader2,
  Search,
  Tag,
  ChevronUp,
  AlertCircle,
} from 'lucide-react';
import type { CitationSource } from '../types';
import { safeReadApiJson } from '../lib/geminiHelpers';
import { getFaviconUrl, getHostnameFromUrl, normalizeSafeHttpUrl } from '../lib/webSearch';
import type { PagePreviewMetadata } from '../lib/webSearch';

interface SearchResultsCardProps {
  sources: CitationSource[];
  searchQueries?: string[];
  messageId: string;
}

export const SearchResultsCard: React.FC<SearchResultsCardProps> = ({
  sources,
  searchQueries,
  messageId,
}) => {
  const [previews, setPreviews] = useState<Record<string, PagePreviewMetadata>>({});
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [loadingUrl, setLoadingUrl] = useState<Record<string, boolean>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [brokenImages, setBrokenImages] = useState<Record<string, boolean>>({});

  const validSources = sources
    .map((s) => ({ ...s, safeUrl: normalizeSafeHttpUrl(s.url) }))
    .filter((s): s is CitationSource & { safeUrl: string } => Boolean(s.safeUrl))
    .slice(0, 6);

  if (validSources.length === 0) return null;

  const handleTogglePreview = async (url: string) => {
    const isOpen = Boolean(expanded[url]);
    if (isOpen) {
      setExpanded((prev) => ({ ...prev, [url]: false }));
      return;
    }
    setExpanded((prev) => ({ ...prev, [url]: true }));
    if (previews[url] || loadingUrl[url]) return;

    setLoadingUrl((prev) => ({ ...prev, [url]: true }));
    setErrors((prev) => {
      const next = { ...prev };
      delete next[url];
      return next;
    });
    try {
      const res = await fetch('/api/search/preview', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url }),
      });
      const data = await safeReadApiJson<{ ok?: boolean; preview?: PagePreviewMetadata; error?: string }>(
        res,
        'تعذر تحميل معاينة الصفحة.'
      );
      if (data.preview) {
        setPreviews((prev) => ({ ...prev, [url]: data.preview! }));
      } else {
        throw new Error(data.error || 'تعذر تحميل معاينة الصفحة.');
      }
    } catch (err) {
      setErrors((prev) => ({
        ...prev,
        [url]: err instanceof Error ? err.message : 'الموقع لم يسمح بالمعاينة المباشرة.',
      }));
    } finally {
      setLoadingUrl((prev) => ({ ...prev, [url]: false }));
    }
  };

  return (
    <div className="pt-2.5 border-t border-white/[0.08] space-y-2.5" dir="rtl">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-[11px] font-semibold text-sky-200">
          <Search className="w-3.5 h-3.5" />
          <span>نتائج البحث والمصادر ({validSources.length})</span>
        </div>
        {searchQueries && searchQueries.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5">
            {searchQueries.slice(0, 3).map((q, idx) => (
              <span
                key={`${messageId}_q_${idx}`}
                className="text-[10px] text-slate-300 bg-white/[0.05] border border-white/[0.08] rounded-lg px-2 py-0.5 truncate max-w-[180px]"
                title={q}
              >
                {q}
              </span>
            ))}
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        {validSources.map((src, idx) => {
          const url = src.safeUrl;
          const live = previews[url];
          const domain = live?.domain || src.domain || getHostnameFromUrl(url);
          const title = live?.title || src.title || domain;
          const snippet = live?.description || src.snippet || live?.excerpt;
          const imageUrl = !brokenImages[url] ? live?.imageUrl || src.imageUrl : undefined;
          const price = live?.price || src.price;
          const favicon = live?.faviconUrl || src.faviconUrl || getFaviconUrl(url);
          const isOpen = Boolean(expanded[url]);
          const isLoading = Boolean(loadingUrl[url]);
          const errMsg = errors[url];

          return (
            <div
              key={`${messageId}_src_${idx}`}
              className="rounded-2xl bg-slate-950/55 border border-white/[0.09] hover:border-sky-400/35 transition-colors overflow-hidden flex flex-col"
            >
              {imageUrl && (isOpen || !errMsg) && (
                <a
                  href={url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="block w-full h-24 overflow-hidden bg-slate-900/80 border-b border-white/[0.06]"
                >
                  <img
                    src={imageUrl}
                    alt={title}
                    loading="lazy"
                    referrerPolicy="no-referrer"
                    onError={() => setBrokenImages((prev) => ({ ...prev, [url]: true }))}
                    className="w-full h-full object-cover"
                  />
                </a>
              )}

              <div className="p-2.5 flex-1 flex flex-col gap-1.5 min-w-0">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 min-w-0">
                    {favicon && !brokenImages[`fav_${url}`] ? (
                      <img
                        src={favicon}
                        alt=""
                        width={14}
                        height={14}
                        referrerPolicy="no-referrer"
                        onError={() => setBrokenImages((prev) => ({ ...prev, [`fav_${url}`]: true }))}
                        className="w-3.5 h-3.5 rounded-sm shrink-0"
                      />
                    ) : (
                      <Globe className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    )}
                    <span className="text-[10.5px] text-slate-400 truncate" dir="ltr">
                      {domain}
                    </span>
                    {src.visited && (
                      <span className="text-[9.5px] font-bold text-sky-300 shrink-0">
                        رابط مباشر
                      </span>
                    )}
                  </div>
                  {price && (
                    <span className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-300 bg-emerald-500/15 border border-emerald-400/25 rounded-lg px-1.5 py-0.5 shrink-0 tabular-nums">
                      <Tag className="w-2.5 h-2.5" />
                      <span dir="ltr">{price}</span>
                    </span>
                  )}
                </div>

                <a
                  href={url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-xs font-bold text-sky-200 hover:text-sky-100 line-clamp-2 leading-snug"
                >
                  {title}
                </a>

                {snippet && (
                  <p className={`text-[11px] text-slate-300 leading-relaxed ${isOpen ? '' : 'line-clamp-2'}`}>
                    {snippet}
                  </p>
                )}

                {isOpen && isLoading && (
                  <div className="flex items-center gap-1.5 text-[11px] text-sky-300 pt-1">
                    <Loader2 className="w-3 h-3 animate-spin" />
                    <span>جاري تحميل معاينة الصفحة...</span>
                  </div>
                )}

                {isOpen && errMsg && (
                  <div className="flex items-start gap-1.5 text-[10.5px] text-amber-200/90 pt-1">
                    <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                    <span>{errMsg}</span>
                  </div>
                )}

                {isOpen && live?.excerpt && live.excerpt !== live.description && (
                  <p className="text-[10.5px] text-slate-400 leading-relaxed border-t border-white/[0.06] pt-1.5">
                    {live.excerpt}
                  </p>
                )}

                <div className="mt-auto pt-1.5 flex items-center justify-between gap-2 border-t border-white/[0.06]">
                  <button
                    type="button"
                    onClick={() => void handleTogglePreview(url)}
                    className="inline-flex items-center gap-1 text-[10.5px] font-semibold text-slate-300 hover:text-sky-200 transition-colors"
                  >
                    {isOpen ? <ChevronUp className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
                    <span>{isOpen ? 'إخفاء المعاينة' : 'معاينة الصفحة'}</span>
                  </button>
                  <a
                    href={url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-[10.5px] font-semibold text-sky-300 hover:text-sky-100 transition-colors"
                  >
                    <span>فتح الموقع</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
