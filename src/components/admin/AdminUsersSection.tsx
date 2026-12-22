import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Search,
  Download,
  RefreshCw,
  Loader2,
  Pencil,
  Trash2,
  FolderSearch,
  Ban,
  ShieldCheck,
  RotateCcw,
  Gift,
  CheckSquare,
  Square,
  Mail,
  Bell,
  Calendar,
  Sliders,
  Crown,
} from 'lucide-react';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { ADMIN_USERNAME, auth, db, OWNER_LOCK_DOC_ID } from '../../lib/firebase';
import { RechargeRequestRecord, UserProfileRecord } from '../../types';
import { ConfirmDialog } from '../ConfirmDialog';
import {
  buildUsersCsv,
  buildUsersJson,
  filterAndSortUsers,
  formatDateAr,
  getEffectiveCredits,
  isPlanExpiringSoon,
  isUserBanActive,
  resolveUserFeatureFlags,
  todayIsoDate,
  triggerFileDownload,
  UserPlanFilter,
  UserSortKey,
  UserStatusFilter,
} from './adminUserUtils';
import { AdminUserEditModal } from './AdminUserEditModal';
import { AdminUserExplorerModal } from './AdminUserExplorerModal';
import { writeAuditLog } from './auditLog';

interface AdminUsersSectionProps {
  users: UserProfileRecord[];
  requests: RechargeRequestRecord[];
  loading: boolean;
  defaultDailyCredits: number;
  onRefresh: () => void;
  onUsersChange: React.Dispatch<React.SetStateAction<UserProfileRecord[]>>;
  onError: (msg: string) => void;
}

export const AdminUsersSection: React.FC<AdminUsersSectionProps> = ({
  users,
  requests,
  loading,
  defaultDailyCredits,
  onRefresh,
  onUsersChange,
  onError,
}) => {
  const [search, setSearch] = useState('');
  const [planFilter, setPlanFilter] = useState<UserPlanFilter>('all');
  const [statusFilter, setStatusFilter] = useState<UserStatusFilter>('all');
  const [sortKey, setSortKey] = useState<UserSortKey>('created_desc');
  const [emailsByUid, setEmailsByUid] = useState<Record<string, string>>({});
  const [loadingEmails, setLoadingEmails] = useState(false);

  const [selectedUids, setSelectedUids] = useState<Set<string>>(new Set());
  const [bulkBonus, setBulkBonus] = useState('25');
  const [bulkPlan, setBulkPlan] = useState<UserProfileRecord['plan']>('pro');
  const [bulkBusy, setBulkBusy] = useState(false);

  const [busyUid, setBusyUid] = useState<string | null>(null);
  const [editingUser, setEditingUser] = useState<UserProfileRecord | null>(null);
  const [exploringUser, setExploringUser] = useState<UserProfileRecord | null>(null);
  const [deletingUser, setDeletingUser] = useState<UserProfileRecord | null>(null);
  const [deletingBusy, setDeletingBusy] = useState(false);
  const [roleTarget, setRoleTarget] = useState<{ user: UserProfileRecord; makeAdmin: boolean } | null>(null);
  const [roleBusy, setRoleBusy] = useState(false);
  const [adminUids, setAdminUids] = useState<Set<string>>(new Set());
  const [primaryOwnerUid, setPrimaryOwnerUid] = useState<string>('');
  const [bonusDrafts, setBonusDrafts] = useState<Record<string, string>>({});
  const [toast, setToast] = useState<string | null>(null);

  const loadAdminList = useCallback(async () => {
    try {
      const [snap, lockSnap] = await Promise.all([
        getDocs(collection(db, 'admins')),
        getDoc(doc(db, 'ownerLock', OWNER_LOCK_DOC_ID)),
      ]);
      const set = new Set<string>();
      snap.forEach((d) => set.add(d.id));
      setAdminUids(set);
      if (lockSnap.exists() && typeof lockSnap.data().ownerUid === 'string') {
        setPrimaryOwnerUid(String(lockSnap.data().ownerUid));
      }
    } catch {
      // non-fatal
    }
  }, []);

  useEffect(() => {
    void loadAdminList();
  }, [loadAdminList, users.length]);

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 3200);
  };

  // Load isolated emails for visible users lazily on request or mount
  const loadEmails = useCallback(async (targetUsers: UserProfileRecord[]) => {
    if (targetUsers.length === 0) return;
    setLoadingEmails(true);
    try {
      const entries = await Promise.all(
        targetUsers.slice(0, 60).map(async (u) => {
          try {
            const snap = await getDoc(doc(db, 'users', u.uid, 'private', 'profile'));
            return snap.exists() ? ([u.uid, String(snap.data().email || '')] as const) : null;
          } catch {
            return null;
          }
        })
      );
      setEmailsByUid((prev) => {
        const next = { ...prev };
        for (const u of targetUsers.slice(0, 60)) {
          if (!(u.uid in next)) next[u.uid] = '';
        }
        for (const e of entries) {
          if (e && e[1]) next[e[0]] = e[1];
        }
        return next;
      });
    } finally {
      setLoadingEmails(false);
    }
  }, []);

  useEffect(() => {
    const missing = users.filter((u) => !(u.uid in emailsByUid));
    if (missing.length > 0 && !loadingEmails) {
      void loadEmails(missing);
    }
  }, [users, emailsByUid, loadingEmails, loadEmails]);

  const filteredUsers = useMemo(
    () =>
      filterAndSortUsers(users, {
        search,
        planFilter,
        statusFilter,
        sortKey,
        defaultDailyCredits,
        emailsByUid,
      }),
    [users, search, planFilter, statusFilter, sortKey, defaultDailyCredits, emailsByUid]
  );

  const allFilteredSelected =
    filteredUsers.length > 0 && filteredUsers.every((u) => selectedUids.has(u.uid));

  const toggleSelect = (uid: string) => {
    setSelectedUids((prev) => {
      const next = new Set(prev);
      if (next.has(uid)) next.delete(uid);
      else next.add(uid);
      return next;
    });
  };

  const toggleSelectAll = () => {
    if (allFilteredSelected) {
      setSelectedUids(new Set());
    } else {
      setSelectedUids(new Set(filteredUsers.map((u) => u.uid)));
    }
  };

  const handleQuickUpdate = async (
    u: UserProfileRecord,
    patch: Partial<UserProfileRecord>,
    audit: {
      action: 'credits_update' | 'plan_change' | 'user_ban' | 'user_unban';
      summary: string;
      oldValue?: string;
      newValue?: string;
    }
  ) => {
    setBusyUid(u.uid);
    try {
      await updateDoc(doc(db, 'users', u.uid), {
        ...patch,
        updatedAt: serverTimestamp(),
      });
      onUsersChange((prev) => prev.map((row) => (row.uid === u.uid ? { ...row, ...patch } : row)));
      await writeAuditLog({
        action: audit.action,
        targetUid: u.uid,
        targetName: u.displayName || 'مستخدم',
        summary: audit.summary,
        oldValue: audit.oldValue,
        newValue: audit.newValue,
      });
      showToast('تم التحديث وتسجيل العملية في سجل المراقبة.');
    } catch (err) {
      onError(err instanceof Error ? `تعذر تحديث المستخدم: ${err.message}` : 'تعذر تحديث المستخدم.');
    } finally {
      setBusyUid(null);
    }
  };

  const handleCascadeDelete = async (target: UserProfileRecord) => {
    setDeletingBusy(true);
    try {
      const uid = target.uid;
      // 1. Delete conversations and their nested messages
      const convSnap = await getDocs(collection(db, 'users', uid, 'conversations')).catch(() => null);
      if (convSnap) {
        for (const cDoc of convSnap.docs) {
          const msgSnap = await getDocs(collection(db, 'users', uid, 'conversations', cDoc.id, 'messages')).catch(() => null);
          if (msgSnap) {
            await Promise.all(msgSnap.docs.map((m) => deleteDoc(m.ref).catch(() => undefined)));
          }
          await deleteDoc(cDoc.ref).catch(() => undefined);
        }
      }
      // 2. Delete memories, guardLogs, private docs
      for (const sub of ['memories', 'guardLogs', 'private'] as const) {
        const subSnap = await getDocs(collection(db, 'users', uid, sub)).catch(() => null);
        if (subSnap) {
          await Promise.all(subSnap.docs.map((d) => deleteDoc(d.ref).catch(() => undefined)));
        }
      }
      // 3. Delete username reservation if owned by this user
      if (target.username) {
        const uSnap = await getDoc(doc(db, 'usernames', target.username)).catch(() => null);
        if (uSnap && uSnap.exists() && uSnap.data().uid === uid) {
          await deleteDoc(doc(db, 'usernames', target.username)).catch(() => undefined);
        }
      }
      // 3b. Remove delegated admin grant if present
      await deleteDoc(doc(db, 'admins', uid)).catch(() => undefined);
      setAdminUids((prev) => {
        const next = new Set(prev);
        next.delete(uid);
        return next;
      });
      // 4. Delete root user document
      await deleteDoc(doc(db, 'users', uid));

      await writeAuditLog({
        action: 'user_delete',
        targetUid: uid,
        targetName: target.displayName || 'مستخدم',
        summary: `حذف شامل لبيانات المستخدم ${target.displayName || uid} (محادثات، ذكريات، حراسة، ملف خاص، وحجز اسم المستخدم).`,
        oldValue: `plan=${target.plan} | username=${target.username || '-'}`,
        newValue: 'deleted_from_firestore',
      });

      onUsersChange((prev) => prev.filter((u) => u.uid !== uid));
      setSelectedUids((prev) => {
        const next = new Set(prev);
        next.delete(uid);
        return next;
      });
      setDeletingUser(null);
      showToast('تم مسح جميع بيانات المستخدم من Firestore بنجاح.');
    } catch (err) {
      onError(err instanceof Error ? `تعذر حذف المستخدم: ${err.message}` : 'تعذر حذف المستخدم.');
    } finally {
      setDeletingBusy(false);
    }
  };

  const handleToggleAdminRole = async (target: UserProfileRecord, makeAdmin: boolean) => {
    const actor = auth.currentUser;
    if (!actor) return;
    const targetEmail = (emailsByUid[target.uid] || '').trim().toLowerCase();
    if (!makeAdmin && (target.uid === actor.uid || (primaryOwnerUid && target.uid === primaryOwnerUid))) {
      onError('لا يمكن سحب صلاحية الأدمن من حساب المالك الأساسي أو من نفسك.');
      setRoleTarget(null);
      return;
    }
    setRoleBusy(true);
    try {
      if (makeAdmin) {
        const adminRef = doc(db, 'admins', target.uid);
        const existingAdmin = await getDoc(adminRef);
        if (!existingAdmin.exists()) {
          await setDoc(adminRef, {
            uid: target.uid,
            displayName: (target.displayName || 'مستخدم').slice(0, 80),
            email: targetEmail.slice(0, 160),
            grantedByUid: actor.uid,
            grantedByEmail: (actor.email || ADMIN_USERNAME).slice(0, 160),
            createdAt: serverTimestamp(),
          });
        }
      } else {
        await deleteDoc(doc(db, 'admins', target.uid));
      }
      await updateDoc(doc(db, 'users', target.uid), {
        role: makeAdmin ? 'admin' : 'user',
        updatedAt: serverTimestamp(),
      });
      setAdminUids((prev) => {
        const next = new Set(prev);
        if (makeAdmin) next.add(target.uid);
        else next.delete(target.uid);
        return next;
      });
      onUsersChange((prev) =>
        prev.map((row) =>
          row.uid === target.uid ? { ...row, role: makeAdmin ? 'admin' : 'user' } : row
        )
      );
      await writeAuditLog({
        action: 'role_change',
        targetUid: target.uid,
        targetName: target.displayName || 'مستخدم',
        summary: makeAdmin
          ? `منح صلاحية الأدمن الكاملة للمستخدم ${target.displayName || target.uid}`
          : `سحب صلاحية الأدمن من المستخدم ${target.displayName || target.uid}`,
        oldValue: makeAdmin ? 'user' : 'admin',
        newValue: makeAdmin ? 'admin' : 'user',
      });
      setRoleTarget(null);
      showToast(
        makeAdmin
          ? `تم منح صلاحية الأدمن لـ ${target.displayName || 'المستخدم'} بنجاح وتفعيله فوراً!`
          : `تم سحب صلاحية الأدمن من ${target.displayName || 'المستخدم'} بنجاح.`
      );
    } catch (err) {
      onError(err instanceof Error ? `تعذر تحديث صلاحية الأدمن: ${err.message}` : 'تعذر تحديث صلاحية الأدمن.');
    } finally {
      setRoleBusy(false);
    }
  };

  const runBulkAction = async (kind: 'gift' | 'reset_usage' | 'set_plan' | 'ban' | 'unban') => {
    const targets = users.filter((u) => selectedUids.has(u.uid));
    if (targets.length === 0) return;
    setBulkBusy(true);
    try {
      const today = todayIsoDate();
      const bonusNum = Math.max(1, Math.min(100000, Math.round(Number(bulkBonus) || 25)));
      const nextMap = new Map<string, Partial<UserProfileRecord>>();

      await Promise.all(
        targets.map(async (u) => {
          let patch: Partial<UserProfileRecord> = {};
          if (kind === 'gift') {
            patch = { bonusCredits: Math.min(1000000, Math.round(Number(u.bonusCredits || 0) + bonusNum)) };
          } else if (kind === 'reset_usage') {
            patch = { dailyCreditsUsed: 0, lastCreditDate: today };
          } else if (kind === 'set_plan') {
            patch = { plan: bulkPlan };
          } else if (kind === 'ban') {
            patch = { isBanned: true, banReason: 'إجراء جماعي من إدارة النظام', banUntil: '' };
          } else if (kind === 'unban') {
            patch = { isBanned: false, banReason: '', banUntil: '' };
          }
          nextMap.set(u.uid, patch);
          await updateDoc(doc(db, 'users', u.uid), {
            ...patch,
            updatedAt: serverTimestamp(),
          });
        })
      );

      onUsersChange((prev) =>
        prev.map((u) => (nextMap.has(u.uid) ? { ...u, ...nextMap.get(u.uid)! } : u))
      );

      const summaryMap: Record<typeof kind, string> = {
        gift: `منح هدية +${bonusNum} نقطة إضافية لـ ${targets.length} مستخدم`,
        reset_usage: `تصفير استخدام اليوم لـ ${targets.length} مستخدم`,
        set_plan: `تغيير الباقة إلى (${bulkPlan}) لـ ${targets.length} مستخدم`,
        ban: `حظر جماعي لـ ${targets.length} مستخدم`,
        unban: `فك حظر جماعي لـ ${targets.length} مستخدم`,
      };
      await writeAuditLog({
        action: 'bulk_action',
        targetUid: `bulk_${targets.length}`,
        targetName: `${targets.length} مستخدم`,
        summary: summaryMap[kind],
      });
      setSelectedUids(new Set());
      showToast(`تم تنفيذ الإجراء الجماعي على ${targets.length} مستخدم بنجاح.`);
    } catch (err) {
      onError(err instanceof Error ? `فشل الإجراء الجماعي: ${err.message}` : 'تعذر تنفيذ الإجراء الجماعي.');
    } finally {
      setBulkBusy(false);
    }
  };

  const handleExportCsv = () => {
    const csv = buildUsersCsv(filteredUsers, defaultDailyCredits, emailsByUid);
    triggerFileDownload(`saadoun-users-${todayIsoDate()}.csv`, csv, 'text/csv;charset=utf-8');
    showToast(`تم تصدير ${filteredUsers.length} مستخدم بصيغة CSV.`);
  };

  const handleExportJson = () => {
    const json = buildUsersJson(filteredUsers, defaultDailyCredits, emailsByUid);
    triggerFileDownload(`saadoun-users-${todayIsoDate()}.json`, json, 'application/json;charset=utf-8');
    showToast(`تم تصدير ${filteredUsers.length} مستخدم بصيغة JSON.`);
  };

  return (
    <div className="glass-panel rounded-3xl p-5 sm:p-6 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-base font-bold text-slate-100">
            إدارة المستخدمين الكاملة ({filteredUsers.length} / {users.length})
          </h2>
          <p className="text-xs text-slate-400 mt-0.5">
            تعديل شامل، حظر، حذف متسلسل، مستكشف المحادثات والذاكرة، صلاحيات مميزات، إجراءات جماعية، وتصدير البيانات.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={loadingEmails}
            onClick={() => void loadEmails(users)}
            className="glass-button flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold text-sky-200 min-h-[38px]"
          >
            <Mail className={`w-3.5 h-3.5 ${loadingEmails ? 'animate-pulse' : ''}`} />
            <span>جلب الإيميلات</span>
          </button>
          <button
            type="button"
            onClick={handleExportCsv}
            disabled={filteredUsers.length === 0}
            className="glass-button flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold text-emerald-200 min-h-[38px] disabled:opacity-40"
          >
            <Download className="w-3.5 h-3.5" />
            <span>CSV</span>
          </button>
          <button
            type="button"
            onClick={handleExportJson}
            disabled={filteredUsers.length === 0}
            className="glass-button flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold text-amber-200 min-h-[38px] disabled:opacity-40"
          >
            <Download className="w-3.5 h-3.5" />
            <span>JSON</span>
          </button>
          <button
            type="button"
            onClick={onRefresh}
            className="glass-button flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold text-slate-200 min-h-[38px]"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>تحديث</span>
          </button>
        </div>
      </div>

      {toast && (
        <div className="rounded-2xl bg-emerald-500/15 border border-emerald-400/30 px-4 py-2.5 text-xs font-semibold text-emerald-200">
          {toast}
        </div>
      )}

      {/* Search / Filter / Sort Bar */}
      <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5 text-xs">
        <div className="relative md:col-span-5">
          <Search className="w-4 h-4 text-slate-400 absolute right-3 top-3" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="بحث بالاسم، @username، الإيميل، أو UID..."
            className="w-full bg-white/[0.06] border border-white/[0.12] rounded-xl pr-9 pl-3 py-2 text-slate-100 min-h-[40px]"
          />
        </div>
        <select
          value={planFilter}
          onChange={(e) => setPlanFilter(e.target.value as UserPlanFilter)}
          className="md:col-span-2 bg-white/[0.06] border border-white/[0.12] rounded-xl px-3 py-2 text-slate-100 min-h-[40px]"
        >
          <option value="all" className="bg-slate-900">كل الباقات</option>
          <option value="free" className="bg-slate-900">Free</option>
          <option value="pro" className="bg-slate-900">Pro</option>
          <option value="founder" className="bg-slate-900">Founder</option>
        </select>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as UserStatusFilter)}
          className="md:col-span-2 bg-white/[0.06] border border-white/[0.12] rounded-xl px-3 py-2 text-slate-100 min-h-[40px]"
        >
          <option value="all" className="bg-slate-900">كل الحالات</option>
          <option value="active" className="bg-slate-900">نشط</option>
          <option value="banned" className="bg-slate-900">محظور</option>
          <option value="out_of_credits" className="bg-slate-900">نفد رصيده</option>
          <option value="expiring" className="bg-slate-900">باقة تنتهي قريباً</option>
        </select>
        <select
          value={sortKey}
          onChange={(e) => setSortKey(e.target.value as UserSortKey)}
          className="md:col-span-3 bg-white/[0.06] border border-white/[0.12] rounded-xl px-3 py-2 text-slate-100 min-h-[40px]"
        >
          <option value="created_desc" className="bg-slate-900">الأحدث تسجيلاً</option>
          <option value="created_asc" className="bg-slate-900">الأقدم تسجيلاً</option>
          <option value="remaining_desc" className="bg-slate-900">الأعلى رصيداً</option>
          <option value="remaining_asc" className="bg-slate-900">الأقل رصيداً</option>
          <option value="name_asc" className="bg-slate-900">الاسم (أ–ي)</option>
        </select>
      </div>

      {/* Bulk selection bar */}
      <div className="glass-surface rounded-2xl p-3 flex flex-wrap items-center gap-2 text-xs">
        <button
          type="button"
          onClick={toggleSelectAll}
          className="flex items-center gap-1.5 font-bold text-slate-200 hover:text-white px-2 py-1"
        >
          {allFilteredSelected ? (
            <CheckSquare className="w-4 h-4 text-sky-300" />
          ) : (
            <Square className="w-4 h-4 text-slate-400" />
          )}
          <span>{allFilteredSelected ? 'إلغاء تحديد الكل' : 'تحديد الكل المعروض'}</span>
        </button>

        {selectedUids.size > 0 && (
          <>
            <span className="text-sky-300 font-bold">({selectedUids.size} محدد)</span>
            <div className="flex flex-wrap items-center gap-1.5 mr-auto">
              <input
                type="number"
                min={1}
                max={100000}
                value={bulkBonus}
                onChange={(e) => setBulkBonus(e.target.value)}
                className="w-16 bg-white/[0.06] border border-white/[0.12] rounded-lg px-2 py-1 text-slate-100 tabular-nums"
              />
              <button
                type="button"
                disabled={bulkBusy}
                onClick={() => void runBulkAction('gift')}
                className="rounded-lg bg-emerald-500/20 border border-emerald-400/35 text-emerald-200 px-2.5 py-1.5 font-bold flex items-center gap-1 disabled:opacity-40"
              >
                <Gift className="w-3.5 h-3.5" />
                <span>هدية رصيد</span>
              </button>
              <button
                type="button"
                disabled={bulkBusy}
                onClick={() => void runBulkAction('reset_usage')}
                className="glass-button rounded-lg px-2.5 py-1.5 text-slate-200 font-semibold flex items-center gap-1 disabled:opacity-40"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>تصفير اليوم</span>
              </button>
              <select
                value={bulkPlan}
                onChange={(e) => setBulkPlan(e.target.value as UserProfileRecord['plan'])}
                className="bg-white/[0.06] border border-white/[0.12] rounded-lg px-2 py-1 text-slate-100"
              >
                <option value="free" className="bg-slate-900">Free</option>
                <option value="pro" className="bg-slate-900">Pro</option>
                <option value="founder" className="bg-slate-900">Founder</option>
              </select>
              <button
                type="button"
                disabled={bulkBusy}
                onClick={() => void runBulkAction('set_plan')}
                className="rounded-lg bg-sky-500/20 border border-sky-400/35 text-sky-200 px-2.5 py-1.5 font-bold disabled:opacity-40"
              >
                تطبيق الباقة
              </button>
              <button
                type="button"
                disabled={bulkBusy}
                onClick={() => void runBulkAction('ban')}
                className="rounded-lg bg-red-500/20 border border-red-400/35 text-red-200 px-2.5 py-1.5 font-bold disabled:opacity-40"
              >
                حظر المحدد
              </button>
              <button
                type="button"
                disabled={bulkBusy}
                onClick={() => void runBulkAction('unban')}
                className="rounded-lg bg-emerald-500/15 border border-emerald-400/25 text-emerald-200 px-2.5 py-1.5 font-bold disabled:opacity-40"
              >
                فك الحظر
              </button>
            </div>
          </>
        )}
      </div>

      {/* User Cards */}
      {loading ? (
        <div className="flex items-center justify-center py-12 text-xs text-slate-400 gap-2">
          <Loader2 className="w-4 h-4 animate-spin text-sky-300" />
          <span>جاري تحميل المستخدمين...</span>
        </div>
      ) : filteredUsers.length === 0 ? (
        <p className="text-xs text-slate-400 text-center py-12">لا يوجد مستخدمون مطابقون لخيارات البحث.</p>
      ) : (
        <div className="space-y-3">
          {filteredUsers.map((u) => {
            const stats = getEffectiveCredits(u, defaultDailyCredits);
            const banned = isUserBanActive(u);
            const expiring = isPlanExpiringSoon(u, 7);
            const flags = resolveUserFeatureFlags(u.featureFlags);
            const disabledFlagsCount = Object.values(flags).filter((v) => !v).length;
            const busy = busyUid === u.uid;
            const isSelected = selectedUids.has(u.uid);
            const email = emailsByUid[u.uid] || '';
            const isOwnerAccount = Boolean(primaryOwnerUid && u.uid === primaryOwnerUid);
            const isDelegatedAdmin = adminUids.has(u.uid);
            const hasUnactivatedAdminRole = !isOwnerAccount && !isDelegatedAdmin && u.role === 'admin';
            const isSelf = auth.currentUser?.uid === u.uid;

            return (
              <div
                key={u.uid}
                className={`glass-surface rounded-2xl p-4 space-y-3 border transition-colors ${
                  banned
                    ? 'border-red-400/35 bg-red-500/[0.04]'
                    : isSelected
                      ? 'border-sky-400/45 bg-sky-500/[0.04]'
                      : 'border-white/[0.06]'
                }`}
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="flex items-start gap-3 min-w-0 flex-1">
                    <button
                      type="button"
                      onClick={() => toggleSelect(u.uid)}
                      className="mt-2 shrink-0 text-slate-300 hover:text-white"
                      aria-label={`تحديد ${u.displayName}`}
                    >
                      {isSelected ? (
                        <CheckSquare className="w-4 h-4 text-sky-300" />
                      ) : (
                        <Square className="w-4 h-4 text-slate-500" />
                      )}
                    </button>
                    <div className="w-11 h-11 rounded-xl overflow-hidden bg-slate-900 shrink-0 flex items-center justify-center text-sm font-bold text-sky-300">
                      {u.photoURL ? (
                        <img src={u.photoURL} alt={u.displayName} className="w-full h-full object-cover" />
                      ) : (
                        <span>{(u.displayName || 'م').slice(0, 1)}</span>
                      )}
                    </div>
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-sm font-bold text-slate-100 truncate">
                          {u.displayName || 'مستخدم'}
                        </span>
                        {u.username && (
                          <span className="text-xs text-sky-300 font-mono" dir="ltr">
                            @{u.username}
                          </span>
                        )}
                        {isOwnerAccount ? (
                          <span className="rounded-md bg-amber-500/25 border border-amber-400/40 px-2 py-0.5 text-[10px] font-extrabold text-amber-200 flex items-center gap-1">
                            <Crown className="w-3 h-3" />
                            <span>المالك</span>
                          </span>
                        ) : isDelegatedAdmin ? (
                          <span className="rounded-md bg-emerald-500/25 border border-emerald-400/40 px-2 py-0.5 text-[10px] font-extrabold text-emerald-200 flex items-center gap-1">
                            <Crown className="w-3 h-3" />
                            <span>أدمن مفعّل</span>
                          </span>
                        ) : hasUnactivatedAdminRole ? (
                          <span className="rounded-md bg-orange-500/25 border border-orange-400/40 px-2 py-0.5 text-[10px] font-extrabold text-orange-200 flex items-center gap-1">
                            <Crown className="w-3 h-3" />
                            <span>أدمن غير مفعّل</span>
                          </span>
                        ) : null}
                        <span className="rounded-md bg-white/10 px-2 py-0.5 text-[10px] font-bold text-slate-200 uppercase">
                          {u.plan || 'free'}
                        </span>
                        {banned && (
                          <span className="rounded-md bg-red-500/25 border border-red-400/35 px-2 py-0.5 text-[10px] font-bold text-red-200">
                            محظور
                          </span>
                        )}
                        {expiring && (
                          <span className="rounded-md bg-amber-500/20 border border-amber-400/30 px-2 py-0.5 text-[10px] font-bold text-amber-200 flex items-center gap-1">
                            <Calendar className="w-3 h-3" />
                            <span>تنتهي قريباً</span>
                          </span>
                        )}
                        {u.adminNotice && (
                          <span className="rounded-md bg-violet-500/20 px-2 py-0.5 text-[10px] font-bold text-violet-200 flex items-center gap-1" title={u.adminNotice}>
                            <Bell className="w-3 h-3" />
                            <span>تنبيه مرسل</span>
                          </span>
                        )}
                        {disabledFlagsCount > 0 && (
                          <span className="rounded-md bg-slate-700/80 px-2 py-0.5 text-[10px] font-bold text-slate-200 flex items-center gap-1">
                            <Sliders className="w-3 h-3" />
                            <span>{disabledFlagsCount} ميزة متوقفة</span>
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-slate-400 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                        {email && <span className="font-mono text-slate-300" dir="ltr">{email}</span>}
                        <span className="tabular-nums">
                          المتبقي: <strong className={stats.remaining > 0 || u.role === 'admin' ? 'text-emerald-300' : 'text-red-300'}>{u.role === 'admin' ? 'غير محدود' : stats.remaining}</strong>
                          {' · '}يومي {stats.used}/{stats.limit} · إضافي {stats.bonus}
                        </span>
                        <span>· سجل: {formatDateAr(u.createdAt)}</span>
                      </div>
                      {banned && u.banReason && (
                        <p className="text-[11px] text-red-200">سبب الحظر: {u.banReason}</p>
                      )}
                    </div>
                  </div>

                  {/* Primary Action Buttons */}
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setEditingUser(u)}
                      className="rounded-xl bg-sky-400/20 border border-sky-400/35 text-sky-100 hover:bg-sky-400/30 px-3 py-1.5 text-xs font-bold flex items-center gap-1 min-h-[34px]"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                      <span>تعديل شامل</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setExploringUser(u)}
                      className="glass-button rounded-xl px-3 py-1.5 text-xs font-semibold text-violet-200 hover:text-white flex items-center gap-1 min-h-[34px]"
                    >
                      <FolderSearch className="w-3.5 h-3.5" />
                      <span>المستكشف</span>
                    </button>
                    {!isOwnerAccount && !isSelf && (
                      <button
                        type="button"
                        disabled={busy || roleBusy}
                        onClick={() =>
                          setRoleTarget({
                            user: u,
                            makeAdmin: !isDelegatedAdmin,
                          })
                        }
                        className={`rounded-xl px-3 py-1.5 text-xs font-bold flex items-center gap-1 min-h-[34px] border ${
                          isDelegatedAdmin
                            ? 'bg-emerald-500/20 border-emerald-400/40 text-emerald-100 hover:bg-red-500/20 hover:border-red-400/40 hover:text-red-100'
                            : 'bg-amber-500/15 border-amber-400/35 text-amber-200 hover:bg-amber-500/25'
                        }`}
                      >
                        <Crown className="w-3.5 h-3.5" />
                        <span>
                          {isDelegatedAdmin
                            ? 'سحب الأدمن'
                            : hasUnactivatedAdminRole
                              ? 'تفعيل الأدمن'
                              : 'منح أدمن'}
                        </span>
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        void handleQuickUpdate(
                          u,
                          banned
                            ? { isBanned: false, banReason: '', banUntil: '' }
                            : { isBanned: true, banReason: 'تم تجميد الحساب من لوحة الإدارة', banUntil: '' },
                          {
                            action: banned ? 'user_unban' : 'user_ban',
                            summary: banned
                              ? `فك حظر الحساب ${u.displayName}`
                              : `حظر سريع للحساب ${u.displayName}`,
                            oldValue: banned ? 'محظور' : 'نشط',
                            newValue: banned ? 'نشط' : 'محظور',
                          }
                        )
                      }
                      className={`rounded-xl px-3 py-1.5 text-xs font-bold flex items-center gap-1 min-h-[34px] border ${
                        banned
                          ? 'bg-emerald-500/20 border-emerald-400/35 text-emerald-200'
                          : 'bg-amber-500/15 border-amber-400/30 text-amber-200'
                      }`}
                    >
                      {banned ? <ShieldCheck className="w-3.5 h-3.5" /> : <Ban className="w-3.5 h-3.5" />}
                      <span>{banned ? 'فك الحظر' : 'حظر'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeletingUser(u)}
                      className="rounded-xl bg-red-500/15 border border-red-400/30 text-red-200 hover:bg-red-500/25 px-3 py-1.5 text-xs font-bold flex items-center gap-1 min-h-[34px]"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>حذف</span>
                    </button>
                  </div>
                </div>

                {/* Quick Credit Controls Row */}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-white/[0.06] text-xs">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[11px] text-slate-400">شحن سريع:</span>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        void handleQuickUpdate(
                          u,
                          { bonusCredits: Math.min(1000000, stats.bonus + 15) },
                          {
                            action: 'credits_update',
                            summary: `إضافة +15 نقطة إضافية لـ ${u.displayName}`,
                            oldValue: String(stats.bonus),
                            newValue: String(stats.bonus + 15),
                          }
                        )
                      }
                      className="glass-button rounded-lg px-2 py-1 text-[11px] font-bold text-emerald-300"
                    >
                      +15
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        void handleQuickUpdate(
                          u,
                          { bonusCredits: Math.min(1000000, stats.bonus + 50) },
                          {
                            action: 'credits_update',
                            summary: `إضافة +50 نقطة إضافية لـ ${u.displayName}`,
                            oldValue: String(stats.bonus),
                            newValue: String(stats.bonus + 50),
                          }
                        )
                      }
                      className="glass-button rounded-lg px-2 py-1 text-[11px] font-bold text-emerald-300"
                    >
                      +50
                    </button>
                    <input
                      type="number"
                      placeholder="±عدد"
                      value={bonusDrafts[u.uid] ?? ''}
                      onChange={(e) => setBonusDrafts((prev) => ({ ...prev, [u.uid]: e.target.value }))}
                      className="w-20 bg-white/[0.05] border border-white/[0.1] rounded-lg px-2 py-1 text-xs text-slate-100 tabular-nums"
                    />
                    <button
                      type="button"
                      disabled={busy || !bonusDrafts[u.uid]}
                      onClick={() => {
                        const delta = Math.round(Number(bonusDrafts[u.uid]) || 0);
                        if (!delta) return;
                        const next = Math.max(0, Math.min(1000000, stats.bonus + delta));
                        void handleQuickUpdate(
                          u,
                          { bonusCredits: next },
                          {
                            action: 'credits_update',
                            summary: `تعديل الرصيد الإضافي لـ ${u.displayName} بمقدار ${delta > 0 ? `+${delta}` : delta}`,
                            oldValue: String(stats.bonus),
                            newValue: String(next),
                          }
                        );
                        setBonusDrafts((prev) => ({ ...prev, [u.uid]: '' }));
                      }}
                      className="rounded-lg bg-emerald-400/20 border border-emerald-400/35 px-2.5 py-1 text-[11px] font-bold text-emerald-200 disabled:opacity-40"
                    >
                      تطبيق
                    </button>
                  </div>

                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      void handleQuickUpdate(
                        u,
                        { dailyCreditsUsed: 0, lastCreditDate: todayIsoDate() },
                        {
                          action: 'credits_update',
                          summary: `تصفير استخدام اليوم للمستخدم ${u.displayName}`,
                          oldValue: String(stats.used),
                          newValue: '0',
                        }
                      )
                    }
                    className="glass-button rounded-lg px-2.5 py-1 text-[11px] text-slate-200 hover:text-sky-200 flex items-center gap-1"
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span>تصفير اليوم</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Modals */}
      <AdminUserEditModal
        user={editingUser}
        email={editingUser ? emailsByUid[editingUser.uid] : undefined}
        defaultDailyCredits={defaultDailyCredits}
        onClose={() => setEditingUser(null)}
        onSaved={(updated) => {
          onUsersChange((prev) => prev.map((u) => (u.uid === updated.uid ? updated : u)));
          showToast(`تم حفظ تعديلات ${updated.displayName} بنجاح.`);
        }}
      />

      <AdminUserExplorerModal
        user={exploringUser}
        requests={requests}
        onClose={() => setExploringUser(null)}
        onEmailLoaded={(uid, email) =>
          setEmailsByUid((prev) => ({ ...prev, [uid]: email }))
        }
      />

      <ConfirmDialog
        open={Boolean(deletingUser)}
        title={`حذف بيانات المستخدم نهائياً: ${deletingUser?.displayName || ''}`}
        description="سيتم حذف ملف المستخدم وكل محادثاته ورسائله وذاكرته وسجلات الحراسة والملف الخاص وحجز اسم المستخدم من Firestore نهائياً (لا يمكن التراجع). ملاحظة: حذف حساب الدخول نفسه من Firebase Authentication يتم يدوياً من لوحة Firebase Console على الخطط المجانية."
        confirmLabel={deletingBusy ? 'جاري المسح...' : 'نعم، احذف كل البيانات'}
        variant="danger"
        onConfirm={() => {
          if (deletingUser && !deletingBusy) void handleCascadeDelete(deletingUser);
        }}
        onCancel={() => {
          if (!deletingBusy) setDeletingUser(null);
        }}
      />

      <ConfirmDialog
        open={Boolean(roleTarget)}
        title={
          roleTarget?.makeAdmin
            ? `منح صلاحية الأدمن للمستخدم: ${roleTarget?.user.displayName || ''}`
            : `سحب صلاحية الأدمن من: ${roleTarget?.user.displayName || ''}`
        }
        description={
          roleTarget?.makeAdmin
            ? 'سيحصل هذا المستخدم فوراً على صلاحيات لوحة الإدارة الكاملة (إدارة المستخدمين، الخطط، الإعدادات العامة، وطلبات الشحن). يمكنك سحب الصلاحية منه في أي وقت.'
            : 'سيتم إرجاع هذا المستخدم إلى حساب عادي فوراً وسحب وصوله للوحة الإدارة.'
        }
        confirmLabel={
          roleBusy
            ? 'جاري التنفيذ...'
            : roleTarget?.makeAdmin
              ? 'نعم، امنح صلاحية الأدمن'
              : 'نعم، اسحب الصلاحية'
        }
        variant={roleTarget?.makeAdmin ? 'warning' : 'danger'}
        onConfirm={() => {
          if (roleTarget && !roleBusy) {
            void handleToggleAdminRole(roleTarget.user, roleTarget.makeAdmin);
          }
        }}
        onCancel={() => {
          if (!roleBusy) setRoleTarget(null);
        }}
      />
    </div>
  );
};
