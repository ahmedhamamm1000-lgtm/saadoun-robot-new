import React, { useCallback, useEffect, useState } from 'react';
import { History, RefreshCw, Loader2, Search } from 'lucide-react';
import { collection, getDocs, limit, orderBy, query } from 'firebase/firestore';
import { db } from '../../lib/firebase';
import { AuditLogRecord } from '../../types';
import { formatAuditActionArabic, formatDateAr } from './adminUserUtils';

export const AdminAuditLogSection: React.FC = () => {
  const [logs, setLogs] = useState<AuditLogRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [actionFilter, setActionFilter] = useState<string>('all');

  const loadLogs = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const snap = await getDocs(
        query(collection(db, 'auditLogs'), orderBy('createdAt', 'desc'), limit(100))
      );
      const rows: AuditLogRecord[] = [];
      snap.forEach((d) => rows.push(d.data() as AuditLogRecord));
      setLogs(rows);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحميل سجل المراقبة.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadLogs();
  }, [loadLogs]);

  const filtered = logs.filter((l) => {
    if (actionFilter !== 'all' && l.action !== actionFilter) return false;
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return [l.targetName, l.targetUid, l.summary, l.oldValue, l.newValue, l.adminEmail]
      .filter(Boolean)
      .join(' ')
      .toLowerCase()
      .includes(q);
  });

  return (
    <div className="glass-panel rounded-3xl p-5 sm:p-6 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-base font-bold text-slate-100 flex items-center gap-2">
            <History className="w-5 h-5 text-sky-300" />
            <span>سجل مراقبة تعديلات الأدمن (Audit Log)</span>
          </h2>
          <p className="text-xs text-slate-400 mt-0.5">
            سجل غير قابل للتعديل أو الحذف لكل عملية تغيير باقة، رصيد، حظر، حذف، أو إجراء جماعي.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadLogs()}
          className="glass-button flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold text-slate-200 min-h-[38px]"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>تحديث</span>
        </button>
      </div>

      <div className="flex flex-col sm:flex-row gap-2">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute right-3 top-3" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="بحث في السجل بالاسم أو UID أو الوصف..."
            className="w-full bg-white/[0.06] border border-white/[0.12] rounded-xl pr-9 pl-3 py-2 text-xs text-slate-100 min-h-[40px]"
          />
        </div>
        <select
          value={actionFilter}
          onChange={(e) => setActionFilter(e.target.value)}
          className="bg-white/[0.06] border border-white/[0.12] rounded-xl px-3 py-2 text-xs text-slate-100 min-h-[40px]"
        >
          <option value="all" className="bg-slate-900">كل العمليات</option>
          <option value="user_edit" className="bg-slate-900">تعديل بيانات</option>
          <option value="credits_update" className="bg-slate-900">تعديل رصيد</option>
          <option value="plan_change" className="bg-slate-900">تغيير باقة</option>
          <option value="user_ban" className="bg-slate-900">حظر</option>
          <option value="user_unban" className="bg-slate-900">فك حظر</option>
          <option value="user_delete" className="bg-slate-900">حذف مستخدم</option>
          <option value="bulk_action" className="bg-slate-900">إجراء جماعي</option>
          <option value="role_change" className="bg-slate-900">صلاحيات الأدمن</option>
          <option value="recharge_approved" className="bg-slate-900">قبول شحن</option>
          <option value="recharge_rejected" className="bg-slate-900">رفض شحن</option>
          <option value="explorer_delete" className="bg-slate-900">حذف من المستكشف</option>
        </select>
      </div>

      {error && (
        <div className="rounded-2xl bg-red-500/15 border border-red-400/30 px-4 py-2.5 text-xs text-red-200">
          {error}
        </div>
      )}

      {loading ? (
        <div className="flex items-center justify-center py-12 text-xs text-slate-400 gap-2">
          <Loader2 className="w-4 h-4 animate-spin text-sky-300" />
          <span>جاري تحميل السجل...</span>
        </div>
      ) : filtered.length === 0 ? (
        <p className="text-xs text-slate-400 text-center py-12">لا توجد عمليات مسجلة بعد.</p>
      ) : (
        <div className="space-y-2.5">
          {filtered.map((l) => (
            <div key={l.id} className="glass-surface rounded-2xl p-3.5 text-xs space-y-1.5 border border-white/[0.06]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="rounded-lg bg-sky-500/20 border border-sky-400/30 text-sky-200 px-2 py-0.5 text-[11px] font-bold shrink-0">
                    {formatAuditActionArabic(l.action)}
                  </span>
                  <span className="font-bold text-slate-100 truncate">{l.targetName}</span>
                </div>
                <span className="text-[11px] text-slate-400">{formatDateAr(l.createdAt)}</span>
              </div>
              <p className="text-slate-200 leading-relaxed">{l.summary}</p>
              {(l.oldValue || l.newValue) && (
                <div className="flex flex-wrap gap-2 text-[11px]">
                  {l.oldValue && (
                    <span className="rounded-lg bg-red-500/10 border border-red-400/20 text-red-200 px-2 py-0.5">
                      قبل: {l.oldValue}
                    </span>
                  )}
                  {l.newValue && (
                    <span className="rounded-lg bg-emerald-500/10 border border-emerald-400/20 text-emerald-200 px-2 py-0.5">
                      بعد: {l.newValue}
                    </span>
                  )}
                </div>
              )}
              <div className="text-[10.5px] text-slate-500 font-mono" dir="ltr">
                Target: {l.targetUid} • Admin: {l.adminEmail}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
