import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Shield,
  Users,
  Save,
  CheckCircle2,
  Loader2,
  CreditCard,
  Sparkles,
  Receipt,
  Plus,
  Trash2,
  X,
  RefreshCw,
  RotateCcw,
  Eye,
  Check,
  Ban,
  Wand2,
  Pencil,
  Search,
  Mail,
  MessageSquare,
  Brain,
  Camera,
  Code2,
  Mic,
  Globe,
  Image as ImageIcon,
  Calendar,
  ScrollText,
  AlertTriangle,
  Copy,
  CheckSquare,
  Square,
  Unlock,
  Send,
  FileJson,
  FileSpreadsheet,
  FolderOpen,
} from 'lucide-react';
import {
  GlobalRobotSettings,
  PricingPlan,
  RechargeRequestRecord,
  RobotAccessory,
  UserProfileRecord,
  VoiceOption,
} from '../types';
import { VOICE_OPTIONS } from '../lib/persona';
import { parseSiteOverrides, serializeSiteOverrides } from '../lib/siteConfig';
import { AdminAIVoiceEditor } from './AdminAIVoiceEditor';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { auth, db } from '../lib/firebase';

// Self-contained types so AdminPanel.tsx stays drop-in compatible with any version of ../types
interface FeatureFlags {
  voice?: boolean;
  imageGen?: boolean;
  webSearch?: boolean;
  guardMode?: boolean;
  codeStudio?: boolean;
}

type AuditAction =
  | 'edit_user'
  | 'delete_user'
  | 'ban_user'
  | 'unban_user'
  | 'credits_update'
  | 'plan_update'
  | 'flags_update'
  | 'message_user'
  | 'bulk_action'
  | 'data_cleanup';

interface AuditLogRecord {
  id: string;
  actorUid: string;
  actorEmail: string;
  action: AuditAction;
  targetUid: string;
  targetName: string;
  summary: string;
  beforeSummary?: string;
  afterSummary?: string;
  createdAt?: unknown;
}

type ManagedUser = UserProfileRecord & {
  planExpiresAt?: string;
  isBanned?: boolean;
  banReason?: string;
  bannedUntil?: string;
  featureFlags?: FeatureFlags;
  adminMessage?: string;
  adminNote?: string;
  lastActiveAt?: string;
};

interface AdminPanelProps {
  isAdmin: boolean;
  isSignedIn: boolean;
  serverReady: boolean | null;
  globalSettings: GlobalRobotSettings;
  onSignIn: () => void;
  onSettingsSaved: (next: GlobalRobotSettings) => void;
  onSaveGlobalSettings?: (next: GlobalRobotSettings) => Promise<void>;
}

type AdminSection = 'ai' | 'general' | 'plans' | 'users' | 'requests' | 'audit';
type StatusFilter = 'all' | 'active' | 'banned' | 'depleted' | 'expiring';
type PlanFilter = 'all' | 'free' | 'pro' | 'founder';
type SortKey = 'created_desc' | 'active_desc' | 'remaining_desc' | 'remaining_asc' | 'name_asc';
type InspectorTab = 'info' | 'memories' | 'conversations' | 'guardLogs' | 'requests';

interface MemoryRow { id: string; content: string; category: string; createdAt?: unknown }
interface ConvRow { id: string; title: string; lastMessage: string; messageCount: number; updatedAt?: unknown }
interface MsgRow { id: string; role: string; text: string; createdAt?: unknown }
interface GuardRow { id: string; alertLevel: string; summary: string; createdAt?: unknown }

interface EditDraft {
  displayName: string;
  username: string;
  robotName: string;
  voice: VoiceOption;
  accessory: RobotAccessory;
  userSystemPrompt: string;
  plan: UserProfileRecord['plan'];
  planExpiresAt: string;
  dailyCreditsLimit: string;
  dailyCreditsUsed: string;
  bonusCredits: string;
  isBanned: boolean;
  banReason: string;
  bannedUntil: string;
  adminMessage: string;
  adminNote: string;
  featureFlags: Required<FeatureFlags>;
}

const ACCESSORIES: Array<{ id: RobotAccessory; label: string }> = [
  { id: 'none', label: 'بدون إكسسوار' },
  { id: 'glasses', label: 'نظارة ذكية' },
  { id: 'headset', label: 'سماعة رأس' },
  { id: 'halo', label: 'هالة ضوئية' },
  { id: 'helmet', label: 'خوذة روبوت' },
  { id: 'bowtie', label: 'بابيون أنيق' },
];

const FEATURE_META: Array<{ key: keyof FeatureFlags; label: string; icon: typeof Mic }> = [
  { key: 'voice', label: 'الصوت الحي', icon: Mic },
  { key: 'imageGen', label: 'توليد الصور', icon: ImageIcon },
  { key: 'webSearch', label: 'البحث الحي', icon: Globe },
  { key: 'guardMode', label: 'الكاميرا والحراسة', icon: Camera },
  { key: 'codeStudio', label: 'محرر الأكواد', icon: Code2 },
];

const AUDIT_LABELS: Record<AuditAction, { label: string; cls: string }> = {
  edit_user: { label: 'تعديل مستخدم', cls: 'bg-sky-500/20 text-sky-200 border-sky-400/30' },
  delete_user: { label: 'حذف مستخدم', cls: 'bg-red-500/25 text-red-200 border-red-400/40' },
  ban_user: { label: 'حظر', cls: 'bg-rose-500/25 text-rose-200 border-rose-400/40' },
  unban_user: { label: 'فك الحظر', cls: 'bg-emerald-500/20 text-emerald-200 border-emerald-400/35' },
  credits_update: { label: 'رصيد', cls: 'bg-amber-500/20 text-amber-200 border-amber-400/35' },
  plan_update: { label: 'باقة', cls: 'bg-violet-500/20 text-violet-200 border-violet-400/35' },
  flags_update: { label: 'صلاحيات', cls: 'bg-cyan-500/20 text-cyan-200 border-cyan-400/35' },
  message_user: { label: 'تنبيه شخصي', cls: 'bg-indigo-500/20 text-indigo-200 border-indigo-400/35' },
  bulk_action: { label: 'إجراء جماعي', cls: 'bg-fuchsia-500/20 text-fuchsia-200 border-fuchsia-400/35' },
  data_cleanup: { label: 'تنظيف بيانات', cls: 'bg-orange-500/20 text-orange-200 border-orange-400/35' },
};

const todayIso = () => new Date().toISOString().slice(0, 10);
const addDaysIso = (days: number) => {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
};

function toMs(val: unknown): number {
  if (!val) return 0;
  if (typeof val === 'number') return val;
  if (typeof val === 'string') {
    const parsed = Date.parse(val);
    return Number.isNaN(parsed) ? 0 : parsed;
  }
  if (typeof val === 'object' && val !== null) {
    if ('toMillis' in val && typeof (val as { toMillis: () => number }).toMillis === 'function') {
      return (val as { toMillis: () => number }).toMillis();
    }
    if ('toDate' in val && typeof (val as { toDate: () => Date }).toDate === 'function') {
      return (val as { toDate: () => Date }).toDate().getTime();
    }
  }
  return 0;
}

const formatDate = (val: unknown) => {
  const ms = toMs(val);
  return ms ? new Date(ms).toLocaleString('ar-EG') : '';
};

function getRemaining(u: ManagedUser, defaultDaily: number) {
  const limitVal = typeof u.dailyCreditsLimit === 'number' ? u.dailyCreditsLimit : defaultDaily;
  const usedVal = u.lastCreditDate === todayIso() ? Number(u.dailyCreditsUsed || 0) : 0;
  const bonusVal = Number(u.bonusCredits || 0);
  return { limit: limitVal, used: usedVal, bonus: bonusVal, remaining: Math.max(0, limitVal - usedVal) + Math.max(0, bonusVal) };
}

function isBannedNow(u: ManagedUser): boolean {
  if (!u.isBanned) return false;
  if (u.bannedUntil && /^\d{4}-\d{2}-\d{2}$/.test(u.bannedUntil)) return u.bannedUntil >= todayIso();
  return true;
}

const isPlanExpired = (u: ManagedUser) => Boolean(u.planExpiresAt && /^\d{4}-\d{2}-\d{2}$/.test(u.planExpiresAt) && u.planExpiresAt < todayIso());
const isPlanExpiring = (u: ManagedUser) => {
  if (!u.planExpiresAt || !/^\d{4}-\d{2}-\d{2}$/.test(u.planExpiresAt)) return false;
  return (new Date(u.planExpiresAt).getTime() - new Date(todayIso()).getTime()) / 86400000 <= 7;
};

const csvCell = (val: unknown) => {
  const raw = String(val ?? '');
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return `"${safe.replace(/"/g, '""')}"`;
};

function downloadFile(name: string, content: string, mime: string) {
  const url = URL.createObjectURL(new Blob([content], { type: mime }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function deleteRefsInBatches(refs: Array<ReturnType<typeof doc>>): Promise<number> {
  let count = 0;
  for (let i = 0; i < refs.length; i += 400) {
    const batch = writeBatch(db);
    const slice = refs.slice(i, i + 400);
    slice.forEach((r) => batch.delete(r));
    await batch.commit();
    count += slice.length;
  }
  return count;
}

const makeEditDraft = (u: ManagedUser, defaultDaily: number): EditDraft => ({
  displayName: u.displayName || '',
  username: u.username || '',
  robotName: u.robotName || 'سعدون',
  voice: (u.voice || 'Puck') as VoiceOption,
  accessory: (u.accessory || 'none') as RobotAccessory,
  userSystemPrompt: u.userSystemPrompt || '',
  plan: (u.plan || 'free') as UserProfileRecord['plan'],
  planExpiresAt: u.planExpiresAt || '',
  dailyCreditsLimit: String(typeof u.dailyCreditsLimit === 'number' ? u.dailyCreditsLimit : defaultDaily),
  dailyCreditsUsed: String(Number(u.dailyCreditsUsed || 0)),
  bonusCredits: String(Number(u.bonusCredits || 0)),
  isBanned: Boolean(u.isBanned),
  banReason: u.banReason || '',
  bannedUntil: u.bannedUntil || '',
  adminMessage: u.adminMessage || '',
  adminNote: u.adminNote || '',
  featureFlags: {
    voice: u.featureFlags?.voice !== false,
    imageGen: u.featureFlags?.imageGen !== false,
    webSearch: u.featureFlags?.webSearch !== false,
    guardMode: u.featureFlags?.guardMode !== false,
    codeStudio: u.featureFlags?.codeStudio !== false,
  },
});

export const AdminPanel: React.FC<AdminPanelProps> = ({
  isAdmin,
  isSignedIn,
  serverReady,
  globalSettings,
  onSignIn,
  onSettingsSaved,
  onSaveGlobalSettings,
}) => {
  const [section, setSection] = useState<AdminSection>('ai');
  const [draft, setDraft] = useState<GlobalRobotSettings>(globalSettings);
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const [users, setUsers] = useState<ManagedUser[]>([]);
  const [emails, setEmails] = useState<Record<string, string>>({});
  const [loadingUsers, setLoadingUsers] = useState(false);
  const [updatingUid, setUpdatingUid] = useState<string | null>(null);
  const [limitDrafts, setLimitDrafts] = useState<Record<string, string>>({});
  const [bonusDrafts, setBonusDrafts] = useState<Record<string, string>>({});

  // Search, Filter, Sort, Bulk
  const [searchTerm, setSearchTerm] = useState('');
  const [planFilter, setPlanFilter] = useState<PlanFilter>('all');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [sortKey, setSortKey] = useState<SortKey>('created_desc');
  const [selectedUids, setSelectedUids] = useState<string[]>([]);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [bulkBonus, setBulkBonus] = useState('20');
  const [bulkPlan, setBulkPlan] = useState<UserProfileRecord['plan']>('pro');
  const [bulkBanReason, setBulkBanReason] = useState('');

  // Modals
  const [editingUser, setEditingUser] = useState<ManagedUser | null>(null);
  const [editDraft, setEditDraft] = useState<EditDraft | null>(null);
  const [savingEdit, setSavingEdit] = useState(false);
  const [banTarget, setBanTarget] = useState<ManagedUser | null>(null);
  const [banReason, setBanReason] = useState('');
  const [banUntil, setBanUntil] = useState('');
  const [msgTarget, setMsgTarget] = useState<ManagedUser | null>(null);
  const [msgDraft, setMsgDraft] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<ManagedUser | null>(null);
  const [deleteWord, setDeleteWord] = useState('');
  const [deletingUid, setDeletingUid] = useState<string | null>(null);
  const [deleteStep, setDeleteStep] = useState('');

  // Inspector
  const [inspectUser, setInspectUser] = useState<ManagedUser | null>(null);
  const [inspectTab, setInspectTab] = useState<InspectorTab>('info');
  const [inspectLoading, setInspectLoading] = useState(false);
  const [memories, setMemories] = useState<MemoryRow[]>([]);
  const [convs, setConvs] = useState<ConvRow[]>([]);
  const [msgs, setMsgs] = useState<MsgRow[]>([]);
  const [openConvId, setOpenConvId] = useState<string | null>(null);
  const [guardLogs, setGuardLogs] = useState<GuardRow[]>([]);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Audit & Requests
  const [auditLogs, setAuditLogs] = useState<AuditLogRecord[]>([]);
  const [loadingAudit, setLoadingAudit] = useState(false);
  const [auditSearch, setAuditSearch] = useState('');
  const [auditFilter, setAuditFilter] = useState<'all' | AuditAction>('all');
  const [requests, setRequests] = useState<RechargeRequestRecord[]>([]);
  const [loadingRequests, setLoadingRequests] = useState(false);
  const [reviewingId, setReviewingId] = useState<string | null>(null);
  const [adminNotes, setAdminNotes] = useState<Record<string, string>>({});
  const [previewScreenshot, setPreviewScreenshot] = useState<{ url: string; title: string } | null>(null);

  useEffect(() => { setDraft(globalSettings); }, [globalSettings]);

  const notify = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => setToast((prev) => (prev === msg ? null : prev)), 2800);
  }, []);

  const copy = useCallback(async (text: string, key: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      notify('تم النسخ.');
      setTimeout(() => setCopiedKey((p) => (p === key ? null : p)), 1500);
    } catch {
      setSaveError('تعذر النسخ إلى الحافظة.');
    }
  }, [notify]);

  const logAction = useCallback(async (entry: {
    action: AuditAction;
    targetUid: string;
    targetName: string;
    summary: string;
    beforeSummary?: string;
    afterSummary?: string;
  }) => {
    if (!isAdmin || !auth.currentUser) return;
    try {
      const id = `log_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      const payload: Record<string, unknown> = {
        id,
        actorUid: auth.currentUser.uid,
        actorEmail: (auth.currentUser.email || 'admin').slice(0, 160),
        action: entry.action,
        targetUid: entry.targetUid.slice(0, 128),
        targetName: (entry.targetName || 'مستخدم').slice(0, 80),
        summary: entry.summary.slice(0, 400),
        createdAt: serverTimestamp(),
      };
      if (entry.beforeSummary) payload.beforeSummary = entry.beforeSummary.slice(0, 600);
      if (entry.afterSummary) payload.afterSummary = entry.afterSummary.slice(0, 600);
      await setDoc(doc(db, 'adminLogs', id), payload);
      setAuditLogs((prev) => [{
        id,
        actorUid: auth.currentUser!.uid,
        actorEmail: (auth.currentUser!.email || 'admin').slice(0, 160),
        action: entry.action,
        targetUid: entry.targetUid,
        targetName: entry.targetName || 'مستخدم',
        summary: entry.summary,
        beforeSummary: entry.beforeSummary,
        afterSummary: entry.afterSummary,
        createdAt: Date.now(),
      }, ...prev]);
    } catch {
      // Non-blocking: audit trail failure must never break the main admin action
    }
  }, [isAdmin]);

  const loadUsers = useCallback(async () => {
    if (!isAdmin) return;
    setLoadingUsers(true);
    try {
      const snap = await getDocs(query(collection(db, 'users'), limit(100)));
      const rows: ManagedUser[] = [];
      const limits: Record<string, string> = {};
      snap.forEach((d) => {
        const u = d.data() as ManagedUser;
        rows.push(u);
        if (typeof u.dailyCreditsLimit === 'number') limits[u.uid] = String(u.dailyCreditsLimit);
      });
      setUsers(rows);
      setLimitDrafts(limits);
      setSelectedUids((prev) => prev.filter((id) => rows.some((r) => r.uid === id)));
    } catch (err) {
      setSaveError(err instanceof Error ? `تعذر تحميل المستخدمين: ${err.message}` : 'تعذر تحميل قائمة المستخدمين.');
    } finally {
      setLoadingUsers(false);
    }
  }, [isAdmin]);

  const loadRequests = useCallback(async () => {
    if (!isAdmin) return;
    setLoadingRequests(true);
    try {
      const snap = await getDocs(query(collection(db, 'rechargeRequests'), orderBy('createdAt', 'desc'), limit(60)));
      const rows: RechargeRequestRecord[] = [];
      snap.forEach((d) => rows.push(d.data() as RechargeRequestRecord));
      setRequests(rows);
    } catch (err) {
      setSaveError(err instanceof Error ? `تعذر تحميل طلبات الشحن: ${err.message}` : 'تعذر تحميل طلبات الشحن.');
    } finally {
      setLoadingRequests(false);
    }
  }, [isAdmin]);

  const loadAudit = useCallback(async () => {
    if (!isAdmin) return;
    setLoadingAudit(true);
    try {
      const snap = await getDocs(query(collection(db, 'adminLogs'), orderBy('createdAt', 'desc'), limit(80)));
      setAuditLogs(snap.docs.map((d) => d.data() as AuditLogRecord));
    } catch (err) {
      setSaveError(err instanceof Error ? `تعذر تحميل سجل الرقابة: ${err.message}` : 'تعذر تحميل سجل الرقابة.');
    } finally {
      setLoadingAudit(false);
    }
  }, [isAdmin]);

  const fetchEmail = useCallback(async (uid: string): Promise<string> => {
    try {
      const snap = await getDoc(doc(db, 'users', uid, 'private', 'profile'));
      if (snap.exists()) {
        const email = String(snap.data().email || '');
        setEmails((prev) => ({ ...prev, [uid]: email }));
        return email;
      }
    } catch {
      // Ignore if private doc does not exist
    }
    return '';
  }, []);

  useEffect(() => {
    if (!isAdmin) return;
    void loadUsers();
    void loadRequests();
  }, [isAdmin, loadRequests, loadUsers]);

  useEffect(() => {
    if (isAdmin && section === 'audit') void loadAudit();
  }, [isAdmin, section, loadAudit]);

  const pendingCount = requests.filter((r) => r.status === 'pending').length;

  const kpis = useMemo(() => {
    const banned = users.filter(isBannedNow).length;
    return {
      total: users.length,
      active: users.length - banned,
      banned,
      paid: users.filter((u) => u.plan === 'pro' || u.plan === 'founder').length,
      depleted: users.filter((u) => u.role !== 'admin' && getRemaining(u, globalSettings.defaultDailyCredits).remaining <= 0).length,
    };
  }, [users, globalSettings.defaultDailyCredits]);

  const filteredUsers = useMemo(() => {
    const term = searchTerm.trim().toLowerCase();
    return users
      .filter((u) => {
        if (planFilter !== 'all' && (u.plan || 'free') !== planFilter) return false;
        const banned = isBannedNow(u);
        const rem = getRemaining(u, globalSettings.defaultDailyCredits).remaining;
        if (statusFilter === 'banned' && !banned) return false;
        if (statusFilter === 'active' && banned) return false;
        if (statusFilter === 'depleted' && (u.role === 'admin' || rem > 0)) return false;
        if (statusFilter === 'expiring' && !isPlanExpiring(u)) return false;
        if (!term) return true;
        return [u.displayName, u.username, u.uid, u.robotName, emails[u.uid]]
          .some((v) => String(v || '').toLowerCase().includes(term));
      })
      .sort((a, b) => {
        if (sortKey === 'remaining_desc') return getRemaining(b, globalSettings.defaultDailyCredits).remaining - getRemaining(a, globalSettings.defaultDailyCredits).remaining;
        if (sortKey === 'remaining_asc') return getRemaining(a, globalSettings.defaultDailyCredits).remaining - getRemaining(b, globalSettings.defaultDailyCredits).remaining;
        if (sortKey === 'name_asc') return (a.displayName || '').localeCompare(b.displayName || '', 'ar');
        if (sortKey === 'active_desc') return (toMs(b.lastActiveAt) || toMs(b.updatedAt)) - (toMs(a.lastActiveAt) || toMs(a.updatedAt));
        return toMs(b.createdAt) - toMs(a.createdAt);
      });
  }, [users, emails, searchTerm, planFilter, statusFilter, sortKey, globalSettings.defaultDailyCredits]);

  const filteredAudit = useMemo(() => {
    const term = auditSearch.trim().toLowerCase();
    return auditLogs.filter((l) => {
      if (auditFilter !== 'all' && l.action !== auditFilter) return false;
      if (!term) return true;
      return [l.targetName, l.targetUid, l.summary, l.actorEmail].some((v) => String(v || '').toLowerCase().includes(term));
    });
  }, [auditLogs, auditSearch, auditFilter]);

  const handleSaveGlobal = async () => {
    if (!isAdmin) return;
    setSaving(true);
    setSavedNotice(false);
    setSaveError(null);
    const sanitizedPlans: PricingPlan[] = (draft.plans || []).slice(0, 12).map((p, idx) => ({
      id: (p.id || `plan_${idx + 1}`).replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 48),
      name: String(p.name || 'خطة').slice(0, 60),
      priceEgp: Math.max(0, Number(p.priceEgp) || 0),
      credits: Math.max(0, Math.round(Number(p.credits) || 0)),
      dailyLimit: Math.max(0, Math.round(Number(p.dailyLimit) || 0)),
      description: String(p.description || '').slice(0, 180),
    }));
    const currentOverrides = parseSiteOverrides(draft.siteConfigJson);
    const nextAppName = String(draft.appName || 'سعدون').trim().slice(0, 40) || 'سعدون';
    const nextSiteConfigJson = serializeSiteOverrides({
      ...currentOverrides,
      ...(nextAppName !== (globalSettings.appName || 'سعدون') ? { appNameUpdatedAt: Date.now() } : {}),
    });
    const payload: GlobalRobotSettings = {
      appName: nextAppName,
      defaultVoice: draft.defaultVoice,
      searchEnabledByDefault: Boolean(draft.searchEnabledByDefault),
      guardSensitivity: Math.max(5, Math.min(100, Number(draft.guardSensitivity) || 28)),
      announcement: String(draft.announcement || '').slice(0, 300),
      maintenanceMode: Boolean(draft.maintenanceMode),
      globalSystemPrompt: String(draft.globalSystemPrompt || '').slice(0, 4000),
      defaultDailyCredits: Math.max(0, Math.min(100000, Math.round(Number(draft.defaultDailyCredits) || 0))),
      vodafoneCashNumber: String(draft.vodafoneCashNumber || '').slice(0, 32),
      plans: sanitizedPlans,
      siteConfigJson: nextSiteConfigJson,
    };
    try {
      if (onSaveGlobalSettings) await onSaveGlobalSettings(payload);
      else {
        await setDoc(doc(db, 'settings', 'globalConfig'), { ...payload, updatedAt: serverTimestamp() });
        onSettingsSaved(payload);
      }
      setSavedNotice(true);
      setTimeout(() => setSavedNotice(false), 2600);
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'تعذر حفظ الإعدادات.');
    } finally {
      setSaving(false);
    }
  };

  const handleAiSave = useCallback(async (next: GlobalRobotSettings) => {
    if (onSaveGlobalSettings) await onSaveGlobalSettings(next);
    else {
      await setDoc(doc(db, 'settings', 'globalConfig'), { ...next, updatedAt: serverTimestamp() });
      onSettingsSaved(next);
    }
    setDraft(next);
  }, [onSaveGlobalSettings, onSettingsSaved]);

  const patchUser = async (
    uid: string,
    patch: Partial<ManagedUser>,
    audit?: { action: AuditAction; summary: string; beforeSummary?: string; afterSummary?: string }
  ): Promise<boolean> => {
    if (!isAdmin) return false;
    setUpdatingUid(uid);
    try {
      await updateDoc(doc(db, 'users', uid), { ...patch, updatedAt: serverTimestamp() });
      const target = users.find((u) => u.uid === uid);
      setUsers((prev) => prev.map((u) => (u.uid === uid ? { ...u, ...patch } : u)));
      if (audit) {
        void logAction({
          action: audit.action,
          targetUid: uid,
          targetName: target?.displayName || 'مستخدم',
          summary: audit.summary,
          beforeSummary: audit.beforeSummary,
          afterSummary: audit.afterSummary,
        });
      }
      return true;
    } catch (err) {
      setSaveError(err instanceof Error ? `تعذر تحديث بيانات المستخدم: ${err.message}` : 'تعذر تحديث بيانات المستخدم.');
      return false;
    } finally {
      setUpdatingUid(null);
    }
  };

  const handleAddBonus = async (u: ManagedUser, amount: number) => {
    if (!amount || amount <= 0) return;
    const prev = Number(u.bonusCredits || 0);
    const next = Math.min(1000000, Math.round(prev + amount));
    if (await patchUser(u.uid, { bonusCredits: next }, { action: 'credits_update', summary: `إضافة +${amount} نقطة إضافية`, beforeSummary: `إضافي: ${prev}`, afterSummary: `إضافي: ${next}` })) {
      setBonusDrafts((p) => ({ ...p, [u.uid]: '' }));
      notify(`تمت إضافة +${amount} نقطة.`);
    }
  };

  const handleSaveLimit = async (u: ManagedUser) => {
    const raw = limitDrafts[u.uid];
    if (raw === undefined || raw.trim() === '') return;
    const parsed = Math.max(0, Math.min(100000, Math.round(Number(raw) || 0)));
    if (await patchUser(u.uid, { dailyCreditsLimit: parsed }, { action: 'credits_update', summary: `تعديل الحد اليومي إلى ${parsed}` })) {
      notify('تم حفظ الحد اليومي.');
    }
  };

  const handleResetToday = async (u: ManagedUser) => {
    if (await patchUser(u.uid, { dailyCreditsUsed: 0, lastCreditDate: todayIso() }, { action: 'credits_update', summary: 'تصفير استخدام اليوم' })) {
      notify('تم تصفير استخدام اليوم.');
    }
  };

  const openEdit = (u: ManagedUser) => {
    setEditingUser(u);
    setEditDraft(makeEditDraft(u, globalSettings.defaultDailyCredits));
    if (!emails[u.uid]) void fetchEmail(u.uid);
  };

  const saveFullEdit = async () => {
    if (!editingUser || !editDraft || !isAdmin) return;
    const uname = editDraft.username.trim().toLowerCase();
    if (uname && !/^[a-z0-9_.-]{3,40}$/.test(uname)) {
      setSaveError('اسم المستخدم يجب أن يكون 3–40 حرفاً إنجليزياً صغيراً أو أرقاماً أو (_ . -).');
      return;
    }
    setSavingEdit(true);
    setSaveError(null);
    try {
      const prevUname = (editingUser.username || '').trim().toLowerCase();
      if (uname !== prevUname) {
        if (uname) {
          const uRef = doc(db, 'usernames', uname);
          const uSnap = await getDoc(uRef);
          if (uSnap.exists() && uSnap.data().uid !== editingUser.uid) {
            setSaveError(`اسم المستخدم @${uname} محجوز لمستخدم آخر.`);
            setSavingEdit(false);
            return;
          }
          const email = emails[editingUser.uid] || (await fetchEmail(editingUser.uid));
          if (email) {
            await setDoc(uRef, { uid: editingUser.uid, email: email.slice(0, 160), createdAt: serverTimestamp() });
          }
        }
        if (prevUname.length >= 3) await deleteDoc(doc(db, 'usernames', prevUname)).catch(() => undefined);
      }

      const patch: Partial<ManagedUser> = {
        displayName: editDraft.displayName.trim().slice(0, 80) || 'مستخدم',
        username: uname,
        robotName: editDraft.robotName.trim().slice(0, 40) || 'سعدون',
        voice: editDraft.voice,
        accessory: editDraft.accessory,
        userSystemPrompt: editDraft.userSystemPrompt.slice(0, 2000),
        plan: editDraft.plan,
        planExpiresAt: editDraft.planExpiresAt.trim().slice(0, 32),
        dailyCreditsLimit: Math.max(0, Math.min(100000, Math.round(Number(editDraft.dailyCreditsLimit) || 0))),
        dailyCreditsUsed: Math.max(0, Math.min(100000, Math.round(Number(editDraft.dailyCreditsUsed) || 0))),
        bonusCredits: Math.max(0, Math.min(1000000, Math.round(Number(editDraft.bonusCredits) || 0))),
        isBanned: editDraft.isBanned,
        banReason: editDraft.banReason.trim().slice(0, 300),
        bannedUntil: editDraft.bannedUntil.trim().slice(0, 32),
        adminMessage: editDraft.adminMessage.trim().slice(0, 500),
        adminNote: editDraft.adminNote.trim().slice(0, 500),
        featureFlags: { ...editDraft.featureFlags },
      };

      const ok = await patchUser(editingUser.uid, patch, {
        action: 'edit_user',
        summary: `تعديل شامل لبيانات ${patch.displayName}`,
        beforeSummary: `باقة: ${editingUser.plan} | حد: ${editingUser.dailyCreditsLimit ?? globalSettings.defaultDailyCredits} | إضافي: ${editingUser.bonusCredits || 0}`,
        afterSummary: `باقة: ${patch.plan}${patch.planExpiresAt ? ` (${patch.planExpiresAt})` : ''} | حد: ${patch.dailyCreditsLimit} | إضافي: ${patch.bonusCredits}`,
      });
      if (ok) {
        setLimitDrafts((p) => ({ ...p, [editingUser.uid]: String(patch.dailyCreditsLimit) }));
        setEditingUser(null);
        setEditDraft(null);
        notify('تم حفظ التعديلات بنجاح.');
      }
    } catch (err) {
      setSaveError(err instanceof Error ? `تعذر حفظ التعديلات: ${err.message}` : 'تعذر حفظ التعديلات.');
    } finally {
      setSavingEdit(false);
    }
  };

  const confirmBan = async () => {
    if (!banTarget) return;
    const reason = banReason.trim().slice(0, 300) || 'تم إيقاف الحساب بواسطة الإدارة.';
    const until = banUntil.trim().slice(0, 32);
    if (await patchUser(banTarget.uid, { isBanned: true, banReason: reason, bannedUntil: until }, { action: 'ban_user', summary: until ? `حظر مؤقت حتى ${until}: ${reason}` : `حظر دائم: ${reason}` })) {
      notify(`تم حظر ${banTarget.displayName}.`);
      setBanTarget(null);
      setBanReason('');
      setBanUntil('');
    }
  };

  const unbanUser = async (u: ManagedUser) => {
    if (await patchUser(u.uid, { isBanned: false, banReason: '', bannedUntil: '' }, { action: 'unban_user', summary: 'فك الحظر وتفعيل الحساب' })) {
      notify(`تم فك الحظر عن ${u.displayName}.`);
    }
  };

  const saveAdminMessage = async (clear = false) => {
    if (!msgTarget) return;
    const text = clear ? '' : msgDraft.trim().slice(0, 500);
    if (await patchUser(msgTarget.uid, { adminMessage: text }, { action: 'message_user', summary: clear ? 'مسح رسالة التنبيه' : `إرسال تنبيه: ${text}` })) {
      notify(clear ? 'تم مسح التنبيه.' : 'تم إرسال الرسالة.');
      setMsgTarget(null);
      setMsgDraft('');
    }
  };

  // Cascade delete with mandatory where('ownerId', '==', uid) matching firestore.rules
  const cascadeDeleteUser = async () => {
    if (!deleteTarget || !isAdmin) return;
    if (deleteTarget.role === 'admin' || deleteTarget.uid === auth.currentUser?.uid) {
      setSaveError('لا يمكن حذف حساب المدير الرئيسي.');
      return;
    }
    const uid = deleteTarget.uid;
    setDeletingUid(uid);
    let totalDeleted = 0;
    try {
      setDeleteStep('جاري حذف المحادثات والرسائل...');
      const convSnap = await getDocs(query(collection(db, 'users', uid, 'conversations'), where('ownerId', '==', uid)));
      for (const convDoc of convSnap.docs) {
        const msgSnap = await getDocs(query(collection(db, 'users', uid, 'conversations', convDoc.id, 'messages'), where('ownerId', '==', uid)));
        totalDeleted += await deleteRefsInBatches(msgSnap.docs.map((m) => doc(db, 'users', uid, 'conversations', convDoc.id, 'messages', m.id)));
      }
      totalDeleted += await deleteRefsInBatches(convSnap.docs.map((c) => doc(db, 'users', uid, 'conversations', c.id)));

      setDeleteStep('جاري حذف الذاكرة وسجلات الحراسة...');
      const memSnap = await getDocs(query(collection(db, 'users', uid, 'memories'), where('ownerId', '==', uid)));
      totalDeleted += await deleteRefsInBatches(memSnap.docs.map((m) => doc(db, 'users', uid, 'memories', m.id)));

      const guardSnap = await getDocs(query(collection(db, 'users', uid, 'guardLogs'), where('ownerId', '==', uid)));
      totalDeleted += await deleteRefsInBatches(guardSnap.docs.map((g) => doc(db, 'users', uid, 'guardLogs', g.id)));

      const privSnap = await getDocs(collection(db, 'users', uid, 'private'));
      totalDeleted += await deleteRefsInBatches(privSnap.docs.map((p) => doc(db, 'users', uid, 'private', p.id)));

      if (deleteTarget.username && deleteTarget.username.length >= 3) {
        await deleteDoc(doc(db, 'usernames', deleteTarget.username.toLowerCase())).catch(() => undefined);
      }

      setDeleteStep('جاري حذف ملف المستخدم الرئيسي...');
      await deleteDoc(doc(db, 'users', uid));

      void logAction({
        action: 'delete_user',
        targetUid: uid,
        targetName: deleteTarget.displayName || 'مستخدم',
        summary: `حذف المستخدم ومسح ${totalDeleted} مستند مرتبط`,
      });
      setUsers((prev) => prev.filter((u) => u.uid !== uid));
      setSelectedUids((prev) => prev.filter((id) => id !== uid));
      notify(`تم حذف ${deleteTarget.displayName} وكل بياناته.`);
      setDeleteTarget(null);
      setDeleteWord('');
    } catch (err) {
      setSaveError(err instanceof Error ? `تعذر حذف المستخدم: ${err.message}` : 'تعذر حذف المستخدم.');
    } finally {
      setDeletingUid(null);
      setDeleteStep('');
    }
  };

  // Inspector queries strictly include where('ownerId', '==', uid) to satisfy firestore.rules
  const openInspector = async (u: ManagedUser, tab: InspectorTab = 'info') => {
    setInspectUser(u);
    setInspectTab(tab);
    setOpenConvId(null);
    setMsgs([]);
    setInspectLoading(true);
    try {
      const [, memSnap, convSnap, guardSnap] = await Promise.all([
        fetchEmail(u.uid),
        getDocs(query(collection(db, 'users', u.uid, 'memories'), where('ownerId', '==', u.uid), limit(60))),
        getDocs(query(collection(db, 'users', u.uid, 'conversations'), where('ownerId', '==', u.uid), limit(40))),
        getDocs(query(collection(db, 'users', u.uid, 'guardLogs'), where('ownerId', '==', u.uid), limit(40))),
      ]);
      setMemories(memSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<MemoryRow, 'id'>) })));
      setConvs(convSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ConvRow, 'id'>) })));
      setGuardLogs(guardSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<GuardRow, 'id'>) })));
    } catch (err) {
      setSaveError(err instanceof Error ? `تعذر جلب بيانات المستخدم: ${err.message}` : 'تعذر جلب البيانات.');
    } finally {
      setInspectLoading(false);
    }
  };

  const openConvMessages = async (uid: string, convId: string) => {
    setOpenConvId(convId);
    setInspectLoading(true);
    try {
      const snap = await getDocs(
        query(collection(db, 'users', uid, 'conversations', convId, 'messages'), where('ownerId', '==', uid), limit(80))
      );
      const list = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<MsgRow, 'id'>) }));
      list.sort((a, b) => toMs(a.createdAt) - toMs(b.createdAt));
      setMsgs(list);
    } catch (err) {
      setSaveError(err instanceof Error ? `تعذر تحميل الرسائل: ${err.message}` : 'تعذر تحميل الرسائل.');
    } finally {
      setInspectLoading(false);
    }
  };

  const deleteInspectorItem = async (kind: 'memory' | 'conv' | 'msg' | 'guard' | 'all_memories' | 'all_guard', id?: string) => {
    if (!inspectUser) return;
    const uid = inspectUser.uid;
    try {
      if (kind === 'memory' && id) {
        await deleteDoc(doc(db, 'users', uid, 'memories', id));
        setMemories((p) => p.filter((x) => x.id !== id));
      } else if (kind === 'all_memories') {
        await deleteRefsInBatches(memories.map((m) => doc(db, 'users', uid, 'memories', m.id)));
        setMemories([]);
      } else if (kind === 'conv' && id) {
        const msgSnap = await getDocs(query(collection(db, 'users', uid, 'conversations', id, 'messages'), where('ownerId', '==', uid)));
        await deleteRefsInBatches(msgSnap.docs.map((m) => doc(db, 'users', uid, 'conversations', id, 'messages', m.id)));
        await deleteDoc(doc(db, 'users', uid, 'conversations', id));
        setConvs((p) => p.filter((x) => x.id !== id));
        if (openConvId === id) { setOpenConvId(null); setMsgs([]); }
      } else if (kind === 'msg' && id && openConvId) {
        await deleteDoc(doc(db, 'users', uid, 'conversations', openConvId, 'messages', id));
        setMsgs((p) => p.filter((x) => x.id !== id));
      } else if (kind === 'guard' && id) {
        await deleteDoc(doc(db, 'users', uid, 'guardLogs', id));
        setGuardLogs((p) => p.filter((x) => x.id !== id));
      } else if (kind === 'all_guard') {
        await deleteRefsInBatches(guardLogs.map((g) => doc(db, 'users', uid, 'guardLogs', g.id)));
        setGuardLogs([]);
      }
      void logAction({ action: 'data_cleanup', targetUid: uid, targetName: inspectUser.displayName, summary: `حذف عنصر (${kind})` });
      notify('تم الحذف.');
    } catch (err) {
      setSaveError(err instanceof Error ? `تعذر الحذف: ${err.message}` : 'تعذر الحذف.');
    }
  };

  const exportUsers = (format: 'csv' | 'json') => {
    const rows = filteredUsers.map((u) => {
      const s = getRemaining(u, globalSettings.defaultDailyCredits);
      return {
        uid: u.uid,
        displayName: u.displayName || '',
        username: u.username || '',
        email: emails[u.uid] || '',
        plan: u.plan || 'free',
        planExpiresAt: u.planExpiresAt || '',
        isBanned: isBannedNow(u),
        banReason: u.banReason || '',
        dailyLimit: s.limit,
        dailyUsed: s.used,
        bonusCredits: s.bonus,
        remaining: u.role === 'admin' ? 'unlimited' : s.remaining,
        robotName: u.robotName || '',
        voice: u.voice || '',
        accessory: u.accessory || '',
        adminNote: u.adminNote || '',
        createdAt: formatDate(u.createdAt),
      };
    });
    if (format === 'json') {
      downloadFile(`saadoun-users-${todayIso()}.json`, JSON.stringify(rows, null, 2), 'application/json;charset=utf-8');
    } else {
      const headers = Object.keys(rows[0] || { uid: '', displayName: '' });
      const csv = [headers.map(csvCell).join(','), ...rows.map((r) => headers.map((h) => csvCell((r as Record<string, unknown>)[h])).join(','))].join('\n');
      downloadFile(`saadoun-users-${todayIso()}.csv`, '\uFEFF' + csv, 'text/csv;charset=utf-8');
    }
    notify(`تم تصدير ${rows.length} مستخدم.`);
  };

  const toggleSelect = (uid: string) => setSelectedUids((p) => (p.includes(uid) ? p.filter((x) => x !== uid) : [...p, uid]));
  const toggleSelectAll = () => {
    const ids = filteredUsers.map((u) => u.uid);
    const allOn = ids.length > 0 && ids.every((id) => selectedUids.includes(id));
    setSelectedUids(allOn ? selectedUids.filter((id) => !ids.includes(id)) : Array.from(new Set([...selectedUids, ...ids])));
  };

  const runBulk = async (kind: 'bonus' | 'reset' | 'plan' | 'ban' | 'unban') => {
    if (!selectedUids.length) return;
    setBulkBusy(true);
    let count = 0;
    const bonusNum = Math.max(1, Math.min(100000, Math.round(Number(bulkBonus) || 0)));
    try {
      for (const uid of selectedUids) {
        const u = users.find((x) => x.uid === uid);
        if (!u) continue;
        if (kind === 'ban' && (u.role === 'admin' || u.uid === auth.currentUser?.uid)) continue;
        const patch: Partial<ManagedUser> =
          kind === 'bonus' ? { bonusCredits: Math.min(1000000, Math.round(Number(u.bonusCredits || 0) + bonusNum)) }
            : kind === 'reset' ? { dailyCreditsUsed: 0, lastCreditDate: todayIso() }
              : kind === 'plan' ? { plan: bulkPlan }
                : kind === 'ban' ? { isBanned: true, banReason: bulkBanReason.trim().slice(0, 300) || 'إيقاف جماعي.' }
                  : { isBanned: false, banReason: '', bannedUntil: '' };
        await updateDoc(doc(db, 'users', uid), { ...patch, updatedAt: serverTimestamp() });
        setUsers((prev) => prev.map((x) => (x.uid === uid ? { ...x, ...patch } : x)));
        count += 1;
      }
      void logAction({ action: 'bulk_action', targetUid: 'bulk', targetName: `${count} مستخدم`, summary: `إجراء جماعي (${kind}) لعدد ${count} مستخدم` });
      notify(`تم تنفيذ الإجراء على ${count} مستخدم.`);
      setSelectedUids([]);
      setBulkBanReason('');
    } catch (err) {
      setSaveError(err instanceof Error ? `فشل الإجراء الجماعي: ${err.message}` : 'تعذر تنفيذ الإجراء الجماعي.');
    } finally {
      setBulkBusy(false);
    }
  };

  const handleApproveRequest = async (req: RechargeRequestRecord) => {
    if (!isAdmin || req.status !== 'pending') return;
    setReviewingId(req.id);
    try {
      const userRef = doc(db, 'users', req.ownerId);
      const userSnap = await getDoc(userRef);
      if (userSnap.exists()) {
        const uData = userSnap.data() as ManagedUser;
        const nextBonus = Math.min(1000000, Math.round(Number(uData.bonusCredits || 0) + Number(req.creditsToAdd || 0)));
        const targetPlan: UserProfileRecord['plan'] = req.planId.toLowerCase().includes('founder') ? 'founder' : req.planId.toLowerCase().includes('free') ? uData.plan || 'free' : 'pro';
        const userPatch: Record<string, unknown> = { bonusCredits: nextBonus, plan: targetPlan, updatedAt: serverTimestamp() };
        if (typeof req.newDailyLimit === 'number' && req.newDailyLimit > 0) {
          userPatch.dailyCreditsLimit = Math.max(Number(uData.dailyCreditsLimit || 0), Math.round(req.newDailyLimit));
        }
        await updateDoc(userRef, userPatch);
        setUsers((prev) => prev.map((u) => u.uid === req.ownerId ? { ...u, bonusCredits: nextBonus, plan: targetPlan, dailyCreditsLimit: typeof userPatch.dailyCreditsLimit === 'number' ? (userPatch.dailyCreditsLimit as number) : u.dailyCreditsLimit } : u));
        void logAction({ action: 'credits_update', targetUid: req.ownerId, targetName: req.userDisplayName, summary: `قبول شحن ${req.planName} (+${req.creditsToAdd})` });
      }
      const noteText = (adminNotes[req.id] || 'تم تأكيد التحويل وتفعيل الباقة بنجاح').slice(0, 400);
      await updateDoc(doc(db, 'rechargeRequests', req.id), { status: 'approved', adminNote: noteText, updatedAt: serverTimestamp() });
      setRequests((prev) => prev.map((r) => (r.id === req.id ? { ...r, status: 'approved', adminNote: noteText } : r)));
    } catch (err) {
      setSaveError(err instanceof Error ? `تعذر قبول الطلب: ${err.message}` : 'تعذر قبول طلب الشحن.');
    } finally {
      setReviewingId(null);
    }
  };

  const handleRejectRequest = async (req: RechargeRequestRecord) => {
    if (!isAdmin || req.status !== 'pending') return;
    setReviewingId(req.id);
    try {
      const noteText = (adminNotes[req.id] || 'لم يتم تأكيد وصول التحويل، برجاء التواصل أو إعادة الإرسال').slice(0, 400);
      await updateDoc(doc(db, 'rechargeRequests', req.id), { status: 'rejected', adminNote: noteText, updatedAt: serverTimestamp() });
      setRequests((prev) => prev.map((r) => (r.id === req.id ? { ...r, status: 'rejected', adminNote: noteText } : r)));
    } catch (err) {
      setSaveError(err instanceof Error ? `تعذر رفض الطلب: ${err.message}` : 'تعذر رفض طلب الشحن.');
    } finally {
      setReviewingId(null);
    }
  };

  const addPlan = () => setDraft((p) => ({ ...p, plans: [...p.plans, { id: `plan_${Date.now()}`, name: `خطة جديدة ${p.plans.length + 1}`, priceEgp: 100, credits: 200, dailyLimit: 50, description: 'وصف مختصر لمميزات الباقة' }] }));
  const updatePlan = (idx: number, patch: Partial<PricingPlan>) => setDraft((p) => ({ ...p, plans: p.plans.map((x, i) => (i === idx ? { ...x, ...patch } : x)) }));
  const removePlan = (idx: number) => setDraft((p) => ({ ...p, plans: p.plans.filter((_, i) => i !== idx) }));

  if (!isSignedIn || !isAdmin) {
    return (
      <div className="glass-panel rounded-3xl p-8 text-center max-w-lg mx-auto my-8">
        <Shield className="w-10 h-10 text-sky-300 mx-auto mb-3" />
        <h2 className="text-lg font-bold text-slate-100 mb-2">لوحة التحكم والإدارة</h2>
        <p className="text-sm text-slate-300 leading-relaxed mb-6">
          هذه اللوحة مخصصة لمدير النظام (المهندس أحمد رمضان همام) فقط لإدارة البرومبت العام والخطط والأرصدة وطلبات شحن فودافون كاش.
        </p>
        {!isSignedIn ? (
          <button type="button" onClick={onSignIn} className="rounded-2xl bg-sky-400 text-slate-950 font-bold px-6 py-3 text-sm hover:bg-sky-300 min-h-[46px]">تسجيل الدخول</button>
        ) : (
          <p className="text-xs text-amber-300">حسابك الحالي ليس لديه صلاحيات إدارة النظام.</p>
        )}
      </div>
    );
  }

  const tabs: Array<{ id: AdminSection; label: string; icon: typeof Sparkles; badge?: number }> = [
    { id: 'ai', label: 'المساعد الصوتي للتعديلات', icon: Wand2 },
    { id: 'general', label: 'البرومبت والإعدادات', icon: Sparkles },
    { id: 'plans', label: 'الخطط وفودافون كاش', icon: CreditCard },
    { id: 'users', label: 'المستخدمون والتحكم الكامل', icon: Users, badge: users.length || undefined },
    { id: 'requests', label: 'طلبات الشحن', icon: Receipt, badge: pendingCount || undefined },
    { id: 'audit', label: 'سجل الرقابة', icon: ScrollText, badge: auditLogs.length || undefined },
  ];

  const allSelected = filteredUsers.length > 0 && filteredUsers.every((u) => selectedUids.includes(u.uid));

  return (
    <div className="space-y-4">
      {toast && (
        <div className="fixed bottom-20 left-1/2 -translate-x-1/2 z-[150] rounded-2xl bg-emerald-500 text-slate-950 font-bold text-xs px-5 py-3 shadow-2xl flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" /><span>{toast}</span>
        </div>
      )}

      {/* Admin AI Voice Launcher */}
      <div className="glass-panel rounded-3xl p-4 sm:p-5 border border-sky-400/25 bg-gradient-to-l from-sky-500/15 via-slate-900/40 to-emerald-500/10 flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1 min-w-0">
          <div className="flex items-center gap-2 text-sm sm:text-base font-extrabold text-slate-100">
            <Wand2 className="w-5 h-5 text-sky-300 shrink-0" />
            <span>الذكاء الاصطناعي الصوتي لإدارة الموقع (للمدير فقط)</span>
          </div>
          <p className="text-xs text-slate-300">اشرح التعديل أو الخطأ بالصوت أو الكتابة، وتابع ما تم إنجازه فوراً.</p>
        </div>
        <button type="button" onClick={() => setSection('ai')} className={`flex items-center gap-2 rounded-2xl px-5 py-3 text-xs sm:text-sm font-extrabold min-h-[46px] shrink-0 ${section === 'ai' ? 'bg-emerald-400 text-slate-950' : 'bg-sky-400 text-slate-950 hover:bg-sky-300'}`}>
          <Wand2 className="w-4 h-4" />
          <span>{section === 'ai' ? 'شاشة المدير الذكي مفتوحة' : 'فتح المساعد الصوتي الآن'}</span>
        </button>
      </div>

      {/* Sub-navigation */}
      <div className="glass-panel rounded-2xl p-2 flex flex-wrap gap-2">
        {tabs.map((t) => {
          const Icon = t.icon;
          const active = section === t.id;
          return (
            <button key={t.id} type="button" onClick={() => setSection(t.id)} className={`flex items-center gap-2 rounded-xl px-4 py-2.5 text-xs font-bold min-h-[40px] ${active ? 'bg-sky-400 text-slate-950' : 'text-slate-300 hover:bg-white/[0.06] hover:text-white'}`}>
              <Icon className="w-4 h-4 shrink-0" /><span>{t.label}</span>
              {typeof t.badge === 'number' && t.badge > 0 && (
                <span className={`px-1.5 py-0.5 rounded-full text-[10px] font-extrabold tabular-nums ${t.id === 'requests' && pendingCount > 0 ? (active ? 'bg-slate-950 text-amber-300' : 'bg-amber-400 text-slate-950') : active ? 'bg-slate-950/20 text-slate-950' : 'bg-white/10 text-slate-200'}`}>{t.badge}</span>
              )}
            </button>
          );
        })}
      </div>

      {saveError && (
        <div className="flex items-center justify-between gap-3 text-xs text-red-200 bg-red-500/15 border border-red-400/30 rounded-2xl px-4 py-3">
          <span>{saveError}</span>
          <button type="button" onClick={() => setSaveError(null)} className="text-red-300 hover:text-white p-1" aria-label="إغلاق"><X className="w-4 h-4" /></button>
        </div>
      )}

      {section === 'ai' && <AdminAIVoiceEditor isAdmin={isAdmin} globalSettings={globalSettings} onSaveGlobalSettings={handleAiSave} />}

      {section === 'general' && (
        <div className="glass-panel rounded-3xl p-5 sm:p-6 space-y-5 max-w-4xl">
          <div>
            <h2 className="text-base font-bold text-slate-100">تخصيص الذكاء الاصطناعي العام وإعدادات النظام</h2>
            <p className="text-xs text-slate-400 mt-0.5">البرومبت العام يُطبّق تلقائياً على جميع المستخدمين.</p>
          </div>
          <div className="glass-surface rounded-2xl p-4 flex items-center justify-between text-xs">
            <span className="text-slate-300">محرك Gemini السحابي المدمج</span>
            <span className={serverReady ? 'text-emerald-300 font-bold' : 'text-amber-300 font-bold'}>
              {serverReady === null ? 'جاري الفحص...' : serverReady ? 'مربوط تلقائياً بالبيئة' : 'غير مهيأ'}
            </span>
          </div>
          <div>
            <label className="block text-xs font-bold text-sky-200 mb-2">اسم الروبوت والتطبيق الرسمي</label>
            <input type="text" maxLength={40} value={draft.appName ?? 'سعدون'} onChange={(e) => setDraft({ ...draft, appName: e.target.value })} className="w-full bg-white/[0.06] border border-white/[0.12] rounded-2xl px-4 py-2.5 text-sm text-slate-100 min-h-[44px]" />
          </div>
          <div>
            <label className="block text-xs font-bold text-sky-200 mb-2">البرومبت العام لجميع المستخدمين</label>
            <textarea rows={5} maxLength={4000} value={draft.globalSystemPrompt} onChange={(e) => setDraft({ ...draft, globalSystemPrompt: e.target.value })} className="w-full bg-white/[0.05] border border-white/[0.12] rounded-2xl px-4 py-3 text-sm text-slate-100 leading-relaxed" />
            <div className="flex justify-between text-[11px] text-slate-400 mt-1">
              <span>يُدمج مع شخصية {draft.appName || 'سعدون'}.</span>
              <span className="tabular-nums">{draft.globalSystemPrompt.length} / 4000</span>
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-2">الرصيد اليومي الافتراضي</label>
              <input type="number" min={0} max={100000} value={draft.defaultDailyCredits} onChange={(e) => setDraft({ ...draft, defaultDailyCredits: Number(e.target.value) })} className="w-full bg-white/[0.06] border border-white/[0.12] rounded-2xl px-4 py-2.5 text-sm text-slate-100 min-h-[44px] tabular-nums" />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-2">الصوت الافتراضي</label>
              <select value={draft.defaultVoice} onChange={(e) => setDraft({ ...draft, defaultVoice: e.target.value as VoiceOption })} className="w-full bg-white/[0.06] border border-white/[0.12] rounded-2xl px-4 py-2.5 text-sm text-slate-100 min-h-[44px]">
                {VOICE_OPTIONS.map((v) => <option key={v.id} value={v.id} className="bg-slate-900">{v.label}</option>)}
              </select>
            </div>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-300 mb-2">إشعار عام أعلى التطبيق</label>
            <input type="text" maxLength={300} value={draft.announcement} onChange={(e) => setDraft({ ...draft, announcement: e.target.value })} className="w-full bg-white/[0.05] border border-white/[0.12] rounded-2xl px-4 py-2.5 text-sm text-slate-100 min-h-[44px]" />
          </div>
          <label className="flex items-center justify-between glass-surface rounded-2xl px-4 py-3 cursor-pointer">
            <span className="text-xs font-semibold text-slate-200">تفعيل البحث الحي افتراضياً</span>
            <input type="checkbox" checked={draft.searchEnabledByDefault} onChange={(e) => setDraft({ ...draft, searchEnabledByDefault: e.target.checked })} className="w-4 h-4 accent-sky-400" />
          </label>
          <button type="button" disabled={saving} onClick={() => void handleSaveGlobal()} className="w-full sm:w-auto flex items-center justify-center gap-2 rounded-2xl bg-sky-400 text-slate-950 font-bold px-8 py-3 text-sm hover:bg-sky-300 min-h-[46px] disabled:opacity-50">
            {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : savedNotice ? <CheckCircle2 className="w-4 h-4" /> : <Save className="w-4 h-4" />}
            <span>{savedNotice ? 'تم حفظ الإعدادات بنجاح' : 'حفظ الإعدادات العامة'}</span>
          </button>
        </div>
      )}

      {section === 'plans' && (
        <div className="glass-panel rounded-3xl p-5 sm:p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-slate-100">الخطط والأسعار ورقم فودافون كاش</h2>
              <p className="text-xs text-slate-400 mt-0.5">تظهر هذه الخطط ورقم التحويل للمستخدمين عند نفاد الرصيد اليومي.</p>
            </div>
            <button type="button" onClick={addPlan} className="glass-button flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold text-sky-200 min-h-[40px]"><Plus className="w-4 h-4" /><span>إضافة باقة جديدة</span></button>
          </div>
          <div className="glass-surface rounded-2xl p-4 max-w-md">
            <label className="block text-xs font-bold text-amber-200 mb-2">رقم فودافون كاش للتحويل</label>
            <input type="text" dir="ltr" maxLength={32} value={draft.vodafoneCashNumber} onChange={(e) => setDraft({ ...draft, vodafoneCashNumber: e.target.value })} placeholder="01000000000" className="w-full bg-white/[0.06] border border-white/[0.12] rounded-xl px-4 py-2.5 text-sm font-mono text-slate-100 min-h-[42px]" />
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3.5">
            {draft.plans.map((plan, idx) => (
              <div key={plan.id || idx} className="glass-surface rounded-2xl p-4 space-y-3 border border-white/[0.08]">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-sky-300">باقة #{idx + 1}</span>
                  <button type="button" onClick={() => removePlan(idx)} className="p-1.5 rounded-lg text-slate-400 hover:text-red-300" aria-label="حذف الباقة"><Trash2 className="w-4 h-4" /></button>
                </div>
                <input type="text" value={plan.name} onChange={(e) => updatePlan(idx, { name: e.target.value })} className="w-full bg-white/[0.05] border border-white/[0.1] rounded-xl px-3 py-2 text-xs text-slate-100" placeholder="اسم الباقة" />
                <div className="grid grid-cols-3 gap-2">
                  <input type="number" min={0} value={plan.priceEgp} onChange={(e) => updatePlan(idx, { priceEgp: Number(e.target.value) })} className="bg-white/[0.05] border border-white/[0.1] rounded-xl px-2.5 py-2 text-xs text-slate-100 tabular-nums" title="السعر ج.م" />
                  <input type="number" min={0} value={plan.credits} onChange={(e) => updatePlan(idx, { credits: Number(e.target.value) })} className="bg-white/[0.05] border border-white/[0.1] rounded-xl px-2.5 py-2 text-xs text-slate-100 tabular-nums" title="رصيد إضافي" />
                  <input type="number" min={0} value={plan.dailyLimit} onChange={(e) => updatePlan(idx, { dailyLimit: Number(e.target.value) })} className="bg-white/[0.05] border border-white/[0.1] rounded-xl px-2.5 py-2 text-xs text-slate-100 tabular-nums" title="الحد اليومي" />
                </div>
                <textarea rows={2} value={plan.description} onChange={(e) => updatePlan(idx, { description: e.target.value })} className="w-full bg-white/[0.05] border border-white/[0.1] rounded-xl px-3 py-2 text-xs text-slate-100" placeholder="الوصف" />
              </div>
            ))}
          </div>
          <button type="button" disabled={saving} onClick={() => void handleSaveGlobal()} className="flex items-center gap-2 rounded-2xl bg-sky-400 text-slate-950 font-bold px-8 py-3 text-sm hover:bg-sky-300 min-h-[46px] disabled:opacity-50">
            {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : savedNotice ? <CheckCircle2 className="w-4 h-4" /> : <Save className="w-4 h-4" />}
            <span>{savedNotice ? 'تم حفظ الخطط والرقم' : 'حفظ الخطط ورقم فودافون كاش'}</span>
          </button>
        </div>
      )}

      {section === 'users' && (
        <div className="glass-panel rounded-3xl p-5 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-bold text-slate-100">مركز التحكم الكامل في المستخدمين</h2>
              <p className="text-xs text-slate-400 mt-0.5">تعديل، حذف، حظر، مستكشف المحادثات والذاكرة، صلاحيات، إجراءات جماعية، وتصدير.</p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" onClick={() => exportUsers('csv')} className="glass-button flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold text-emerald-200 min-h-[38px]"><FileSpreadsheet className="w-3.5 h-3.5" /><span>CSV</span></button>
              <button type="button" onClick={() => exportUsers('json')} className="glass-button flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold text-sky-200 min-h-[38px]"><FileJson className="w-3.5 h-3.5" /><span>JSON</span></button>
              <button type="button" onClick={() => void loadUsers()} className="glass-button flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold text-slate-200 min-h-[38px]"><RefreshCw className={`w-3.5 h-3.5 ${loadingUsers ? 'animate-spin' : ''}`} /><span>تحديث</span></button>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
            {[
              { label: 'الإجمالي', value: kpis.total, cls: 'text-slate-100' },
              { label: 'نشطون', value: kpis.active, cls: 'text-emerald-300' },
              { label: 'محظورون', value: kpis.banned, cls: 'text-rose-300' },
              { label: 'باقات مدفوعة', value: kpis.paid, cls: 'text-sky-300' },
              { label: 'نفد رصيدهم', value: kpis.depleted, cls: 'text-amber-300' },
            ].map((k) => (
              <div key={k.label} className="glass-surface rounded-2xl px-3 py-2">
                <div className="text-[11px] text-slate-400">{k.label}</div>
                <div className={`text-lg font-extrabold tabular-nums ${k.cls}`}>{k.value}</div>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-12 gap-2">
            <div className="md:col-span-5 relative">
              <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input type="text" value={searchTerm} onChange={(e) => setSearchTerm(e.target.value)} placeholder="بحث بالاسم، @username، الإيميل، أو UID..." className="w-full bg-white/[0.05] border border-white/[0.12] rounded-xl pr-9 pl-3 py-2 text-xs text-slate-100 min-h-[40px]" />
            </div>
            <select value={planFilter} onChange={(e) => setPlanFilter(e.target.value as PlanFilter)} className="md:col-span-2 bg-white/[0.05] border border-white/[0.12] rounded-xl px-3 py-2 text-xs text-slate-100 min-h-[40px]">
              <option value="all" className="bg-slate-900">كل الباقات</option>
              <option value="free" className="bg-slate-900">Free</option>
              <option value="pro" className="bg-slate-900">Pro</option>
              <option value="founder" className="bg-slate-900">Founder</option>
            </select>
            <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value as StatusFilter)} className="md:col-span-2 bg-white/[0.05] border border-white/[0.12] rounded-xl px-3 py-2 text-xs text-slate-100 min-h-[40px]">
              <option value="all" className="bg-slate-900">كل الحالات</option>
              <option value="active" className="bg-slate-900">نشطون</option>
              <option value="banned" className="bg-slate-900">محظورون</option>
              <option value="depleted" className="bg-slate-900">نفد رصيدهم</option>
              <option value="expiring" className="bg-slate-900">تنتهي قريباً</option>
            </select>
            <select value={sortKey} onChange={(e) => setSortKey(e.target.value as SortKey)} className="md:col-span-3 bg-white/[0.05] border border-white/[0.12] rounded-xl px-3 py-2 text-xs text-slate-100 min-h-[40px]">
              <option value="created_desc" className="bg-slate-900">الأحدث تسجيلاً</option>
              <option value="active_desc" className="bg-slate-900">الأحدث نشاطاً</option>
              <option value="remaining_desc" className="bg-slate-900">الأعلى رصيداً</option>
              <option value="remaining_asc" className="bg-slate-900">الأقل رصيداً</option>
              <option value="name_asc" className="bg-slate-900">الاسم (أ–ي)</option>
            </select>
          </div>

          {filteredUsers.length > 0 && (
            <div className="glass-surface rounded-2xl p-3 space-y-2 border border-white/[0.08]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <button type="button" onClick={toggleSelectAll} className="flex items-center gap-2 text-xs font-bold text-slate-200 hover:text-sky-300">
                  {allSelected ? <CheckSquare className="w-4 h-4 text-sky-300" /> : <Square className="w-4 h-4 text-slate-400" />}
                  <span>تحديد المعروض ({filteredUsers.length}){selectedUids.length ? ` — المحدد: ${selectedUids.length}` : ''}</span>
                </button>
                {selectedUids.length > 0 && <button type="button" onClick={() => setSelectedUids([])} className="text-[11px] text-slate-400 hover:text-white">إلغاء</button>}
              </div>
              {selectedUids.length > 0 && (
                <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-white/[0.06]">
                  <input type="number" min={1} max={100000} value={bulkBonus} onChange={(e) => setBulkBonus(e.target.value)} className="w-16 bg-white/[0.06] border border-white/[0.12] rounded-lg px-2 py-1 text-xs text-slate-100 tabular-nums" />
                  <button type="button" disabled={bulkBusy} onClick={() => void runBulk('bonus')} className="rounded-lg bg-emerald-500/20 border border-emerald-400/35 px-3 py-1.5 text-[11px] font-bold text-emerald-200">منح نقاط</button>
                  <button type="button" disabled={bulkBusy} onClick={() => void runBulk('reset')} className="glass-button rounded-lg px-3 py-1.5 text-[11px] font-bold text-sky-200">تصفير اليوم</button>
                  <select value={bulkPlan} onChange={(e) => setBulkPlan(e.target.value as UserProfileRecord['plan'])} className="bg-white/[0.06] border border-white/[0.12] rounded-lg px-2 py-1 text-[11px] text-slate-100">
                    <option value="free" className="bg-slate-900">Free</option>
                    <option value="pro" className="bg-slate-900">Pro</option>
                    <option value="founder" className="bg-slate-900">Founder</option>
                  </select>
                  <button type="button" disabled={bulkBusy} onClick={() => void runBulk('plan')} className="rounded-lg bg-violet-500/20 border border-violet-400/35 px-3 py-1.5 text-[11px] font-bold text-violet-200">تطبيق الباقة</button>
                  <input type="text" value={bulkBanReason} onChange={(e) => setBulkBanReason(e.target.value)} placeholder="سبب الحظر..." className="w-32 bg-white/[0.05] border border-white/[0.1] rounded-lg px-2 py-1 text-[11px] text-slate-100" />
                  <button type="button" disabled={bulkBusy} onClick={() => void runBulk('ban')} className="rounded-lg bg-rose-500/20 border border-rose-400/35 px-3 py-1.5 text-[11px] font-bold text-rose-200">حظر</button>
                  <button type="button" disabled={bulkBusy} onClick={() => void runBulk('unban')} className="rounded-lg bg-emerald-500/15 border border-emerald-400/30 px-3 py-1.5 text-[11px] font-bold text-emerald-200">فك الحظر</button>
                  {bulkBusy && <Loader2 className="w-4 h-4 animate-spin text-sky-300" />}
                </div>
              )}
            </div>
          )}

          {loadingUsers ? (
            <div className="flex items-center justify-center py-12 text-xs text-slate-400 gap-2"><Loader2 className="w-4 h-4 animate-spin text-sky-300" /><span>جاري تحميل المستخدمين...</span></div>
          ) : filteredUsers.length === 0 ? (
            <p className="text-xs text-slate-400 text-center py-12">لا يوجد مستخدمون مطابقون.</p>
          ) : (
            <div className="space-y-3">
              {filteredUsers.map((u) => {
                const s = getRemaining(u, globalSettings.defaultDailyCredits);
                const busy = updatingUid === u.uid;
                const banned = isBannedNow(u);
                const expired = isPlanExpired(u);
                const protectedRow = u.role === 'admin' || u.uid === auth.currentUser?.uid;
                const selected = selectedUids.includes(u.uid);
                const flagsOn = FEATURE_META.filter((f) => u.featureFlags?.[f.key] !== false).length;
                return (
                  <div key={u.uid} className={`glass-surface rounded-2xl p-4 space-y-3 border ${banned ? 'border-rose-400/35 bg-rose-500/[0.04]' : selected ? 'border-sky-400/45 bg-sky-500/[0.05]' : 'border-white/[0.06]'}`}>
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="flex items-start gap-3 min-w-0">
                        <button type="button" onClick={() => toggleSelect(u.uid)} className="mt-2 text-slate-400 hover:text-sky-300 shrink-0" aria-label="تحديد">
                          {selected ? <CheckSquare className="w-4 h-4 text-sky-300" /> : <Square className="w-4 h-4" />}
                        </button>
                        <div className="w-10 h-10 rounded-xl overflow-hidden bg-slate-900 shrink-0 flex items-center justify-center text-xs font-bold text-sky-300 border border-white/10">
                          {u.photoURL ? <img src={u.photoURL} alt={u.displayName} className="w-full h-full object-cover" /> : <span>{(u.displayName || 'م').slice(0, 1)}</span>}
                        </div>
                        <div className="min-w-0 space-y-0.5">
                          <div className="flex flex-wrap items-center gap-1.5 text-sm font-bold text-slate-100">
                            <span className="truncate">{u.displayName || 'مستخدم'}</span>
                            {u.username && <span className="text-xs font-normal text-slate-400">@{u.username}</span>}
                            {u.role === 'admin' && <span className="rounded-full bg-sky-500/20 border border-sky-400/35 px-2 py-0.5 text-[10px] text-sky-200">مدير</span>}
                            {banned && <span className="rounded-full bg-rose-500/25 border border-rose-400/40 px-2 py-0.5 text-[10px] text-rose-200">محظور{u.bannedUntil ? ` حتى ${u.bannedUntil}` : ''}</span>}
                            {expired && <span className="rounded-full bg-amber-500/20 border border-amber-400/35 px-2 py-0.5 text-[10px] text-amber-200">منتهية</span>}
                          </div>
                          <div className="text-[11px] text-slate-400 tabular-nums">
                            المتبقي: <strong className="text-emerald-300">{u.role === 'admin' ? 'غير محدود' : s.remaining}</strong> · الحد: {s.limit} · مستخدم: {s.used} · إضافي: {s.bonus} · صلاحيات: {flagsOn}/5
                          </div>
                          {(emails[u.uid] || u.planExpiresAt || u.adminMessage || u.adminNote) && (
                            <div className="flex flex-wrap gap-x-3 text-[10px] text-slate-400">
                              {emails[u.uid] && <span dir="ltr" className="text-slate-300">{emails[u.uid]}</span>}
                              {u.planExpiresAt && <span className={expired ? 'text-amber-300' : 'text-sky-300'}>ينتهي: {u.planExpiresAt}</span>}
                              {u.adminMessage && <span className="text-indigo-300 truncate max-w-[200px]">تنبيه: {u.adminMessage}</span>}
                              {u.adminNote && <span className="text-slate-300 truncate max-w-[200px]">ملاحظة: {u.adminNote}</span>}
                            </div>
                          )}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        <select value={u.plan || 'free'} disabled={busy} onChange={(e) => void patchUser(u.uid, { plan: e.target.value as UserProfileRecord['plan'] }, { action: 'plan_update', summary: `تغيير الباقة إلى ${e.target.value}` })} className="bg-white/[0.06] border border-white/[0.12] rounded-xl px-2.5 py-1.5 text-xs text-slate-100 min-h-[34px]">
                          <option value="free" className="bg-slate-900">Free</option>
                          <option value="pro" className="bg-slate-900">Pro</option>
                          <option value="founder" className="bg-slate-900">Founder</option>
                        </select>
                        <button type="button" onClick={() => openEdit(u)} className="flex items-center gap-1 rounded-xl bg-sky-400/20 border border-sky-400/35 px-2.5 py-1.5 text-xs font-bold text-sky-200 hover:bg-sky-400/30 min-h-[34px]" title="تعديل شامل"><Pencil className="w-3.5 h-3.5" /><span>تعديل</span></button>
                        <button type="button" onClick={() => void openInspector(u)} className="glass-button rounded-xl px-2.5 py-1.5 text-xs text-slate-200 hover:text-cyan-200 min-h-[34px] flex items-center gap-1" title="التفاصيل والمحادثات والذاكرة"><FolderOpen className="w-3.5 h-3.5" /><span className="hidden sm:inline">تفاصيل</span></button>
                        <button type="button" onClick={() => { setMsgTarget(u); setMsgDraft(u.adminMessage || ''); }} className="glass-button rounded-xl px-2.5 py-1.5 text-xs text-indigo-200 min-h-[34px]" title="رسالة تنبيه"><Send className="w-3.5 h-3.5" /></button>
                        <button type="button" disabled={busy} onClick={() => void handleResetToday(u)} className="glass-button rounded-xl px-2.5 py-1.5 text-xs text-slate-200 min-h-[34px]" title="تصفير اليوم"><RotateCcw className="w-3.5 h-3.5" /></button>
                        {banned ? (
                          <button type="button" disabled={busy} onClick={() => void unbanUser(u)} className="rounded-xl bg-emerald-500/20 border border-emerald-400/35 px-2.5 py-1.5 text-xs font-bold text-emerald-200 min-h-[34px]" title="فك الحظر"><Unlock className="w-3.5 h-3.5" /></button>
                        ) : (
                          <button type="button" disabled={busy || protectedRow} onClick={() => { setBanTarget(u); setBanReason(u.banReason || ''); setBanUntil(u.bannedUntil || ''); }} className="rounded-xl bg-amber-500/15 border border-amber-400/30 px-2.5 py-1.5 text-xs font-bold text-amber-200 min-h-[34px] disabled:opacity-35" title="حظر"><Ban className="w-3.5 h-3.5" /></button>
                        )}
                        <button type="button" disabled={busy || protectedRow} onClick={() => { setDeleteTarget(u); setDeleteWord(''); }} className="rounded-xl bg-red-500/15 border border-red-400/35 px-2.5 py-1.5 text-xs font-bold text-red-200 min-h-[34px] disabled:opacity-35" title="حذف نهائي"><Trash2 className="w-3.5 h-3.5" /></button>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-2 border-t border-white/[0.06]">
                      <div className="flex items-center gap-2">
                        <span className="text-[11px] text-slate-400 whitespace-nowrap">حد يومي مخصص:</span>
                        <input type="number" min={0} max={100000} placeholder={String(globalSettings.defaultDailyCredits)} value={limitDrafts[u.uid] ?? ''} onChange={(e) => setLimitDrafts((p) => ({ ...p, [u.uid]: e.target.value }))} className="w-24 bg-white/[0.05] border border-white/[0.1] rounded-xl px-2.5 py-1.5 text-xs text-slate-100 tabular-nums" />
                        <button type="button" disabled={busy} onClick={() => void handleSaveLimit(u)} className="glass-button rounded-xl px-3 py-1.5 text-xs font-semibold text-sky-200 min-h-[32px]">حفظ</button>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-[11px] text-slate-400">رصيد:</span>
                        <button type="button" disabled={busy} onClick={() => void handleAddBonus(u, 15)} className="glass-button rounded-lg px-2.5 py-1 text-[11px] font-bold text-emerald-300">+15</button>
                        <button type="button" disabled={busy} onClick={() => void handleAddBonus(u, 50)} className="glass-button rounded-lg px-2.5 py-1 text-[11px] font-bold text-emerald-300">+50</button>
                        <input type="number" min={1} max={100000} placeholder="عدد" value={bonusDrafts[u.uid] ?? ''} onChange={(e) => setBonusDrafts((p) => ({ ...p, [u.uid]: e.target.value }))} className="w-20 bg-white/[0.05] border border-white/[0.1] rounded-lg px-2 py-1 text-xs text-slate-100 tabular-nums" />
                        <button type="button" disabled={busy || !(Number(bonusDrafts[u.uid]) > 0)} onClick={() => void handleAddBonus(u, Number(bonusDrafts[u.uid] || 0))} className="rounded-lg bg-emerald-400/20 border border-emerald-400/35 px-2.5 py-1 text-[11px] font-bold text-emerald-200 disabled:opacity-40">إضافة</button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {section === 'requests' && (
        <div className="glass-panel rounded-3xl p-5 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-bold text-slate-100">طلبات شحن الرصيد (فودافون كاش)</h2>
              <p className="text-xs text-slate-400 mt-0.5">راجع صورة التحويل واقبل التفعيل لإضافة الرصيد وتحديث الباقة فوراً.</p>
            </div>
            <button type="button" onClick={() => void loadRequests()} className="glass-button flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold text-slate-200 min-h-[38px]"><RefreshCw className={`w-3.5 h-3.5 ${loadingRequests ? 'animate-spin' : ''}`} /><span>تحديث الطلبات</span></button>
          </div>
          {loadingRequests ? (
            <div className="flex items-center justify-center py-12 text-xs text-slate-400 gap-2"><Loader2 className="w-4 h-4 animate-spin text-sky-300" /><span>جاري تحميل الطلبات...</span></div>
          ) : requests.length === 0 ? (
            <p className="text-xs text-slate-400 text-center py-12">لا توجد طلبات شحن حتى الآن.</p>
          ) : (
            <div className="space-y-3">
              {requests.map((req) => {
                const busy = reviewingId === req.id;
                return (
                  <div key={req.id} className="glass-surface rounded-2xl p-4 flex flex-col md:flex-row gap-4">
                    <button type="button" onClick={() => setPreviewScreenshot({ url: req.screenshotDataUrl, title: `إيصال ${req.userDisplayName} — ${req.planName}` })} className="relative group w-full md:w-40 h-32 rounded-xl overflow-hidden bg-slate-950 border border-white/10 shrink-0">
                      <img src={req.screenshotDataUrl} alt={req.userDisplayName} className="w-full h-full object-cover" />
                      <span className="absolute inset-0 bg-slate-950/50 opacity-0 group-hover:opacity-100 flex items-center justify-center gap-1 text-xs font-bold text-white"><Eye className="w-4 h-4" /><span>معاينة</span></span>
                    </button>
                    <div className="flex-1 min-w-0 space-y-2">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <div className="text-sm font-bold text-slate-100">{req.userDisplayName} — <span className="text-sky-300">{req.planName}</span></div>
                          <div className="text-xs text-slate-300 tabular-nums">المبلغ: <strong>{req.amountEgp} ج.م</strong> · نقاط: <strong>+{req.creditsToAdd}</strong></div>
                          <div className="text-[11px] text-slate-400" dir="ltr">{req.senderPhone}{formatDate(req.createdAt) ? ` · ${formatDate(req.createdAt)}` : ''}</div>
                        </div>
                        <span className={`rounded-full px-3 py-1 text-[11px] font-bold border ${req.status === 'approved' ? 'bg-emerald-500/20 text-emerald-300 border-emerald-400/30' : req.status === 'rejected' ? 'bg-red-500/20 text-red-300 border-red-400/30' : 'bg-amber-500/20 text-amber-200 border-amber-400/30'}`}>
                          {req.status === 'approved' ? 'مقبول' : req.status === 'rejected' ? 'مرفوض' : 'بانتظار المراجعة'}
                        </span>
                      </div>
                      {req.status === 'pending' ? (
                        <div className="flex flex-col sm:flex-row gap-2">
                          <input type="text" placeholder="ملاحظة الإدارة (اختياري)" value={adminNotes[req.id] || ''} onChange={(e) => setAdminNotes((p) => ({ ...p, [req.id]: e.target.value }))} className="flex-1 bg-white/[0.05] border border-white/[0.1] rounded-xl px-3 py-2 text-xs text-slate-100" />
                          <button type="button" disabled={busy} onClick={() => void handleApproveRequest(req)} className="flex items-center justify-center gap-1 rounded-xl bg-emerald-400 text-slate-950 font-bold px-4 py-2 text-xs disabled:opacity-50">{busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}<span>قبول</span></button>
                          <button type="button" disabled={busy} onClick={() => void handleRejectRequest(req)} className="flex items-center justify-center gap-1 rounded-xl bg-red-500/20 border border-red-400/35 text-red-200 font-bold px-4 py-2 text-xs disabled:opacity-50"><Ban className="w-3.5 h-3.5" /><span>رفض</span></button>
                        </div>
                      ) : req.adminNote ? <p className="text-[11px] text-slate-400">{req.adminNote}</p> : null}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {section === 'audit' && (
        <div className="glass-panel rounded-3xl p-5 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-bold text-slate-100">سجل مراقبة تعديلات الأدمن (Audit Log)</h2>
              <p className="text-xs text-slate-400 mt-0.5">سجل غير قابل للتعديل يوثّق عمليات الإدارة على المستخدمين.</p>
            </div>
            <button type="button" onClick={() => void loadAudit()} className="glass-button flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold text-slate-200 min-h-[38px]"><RefreshCw className={`w-3.5 h-3.5 ${loadingAudit ? 'animate-spin' : ''}`} /><span>تحديث</span></button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <input type="text" value={auditSearch} onChange={(e) => setAuditSearch(e.target.value)} placeholder="بحث بالاسم أو الملخص..." className="sm:col-span-2 bg-white/[0.05] border border-white/[0.12] rounded-xl px-3 py-2 text-xs text-slate-100 min-h-[40px]" />
            <select value={auditFilter} onChange={(e) => setAuditFilter(e.target.value as 'all' | AuditAction)} className="bg-white/[0.05] border border-white/[0.12] rounded-xl px-3 py-2 text-xs text-slate-100 min-h-[40px]">
              <option value="all" className="bg-slate-900">كل العمليات</option>
              {(Object.keys(AUDIT_LABELS) as AuditAction[]).map((k) => <option key={k} value={k} className="bg-slate-900">{AUDIT_LABELS[k].label}</option>)}
            </select>
          </div>
          {loadingAudit ? (
            <div className="flex items-center justify-center py-12 text-xs text-slate-400 gap-2"><Loader2 className="w-4 h-4 animate-spin text-sky-300" /><span>جاري تحميل السجل...</span></div>
          ) : filteredAudit.length === 0 ? (
            <p className="text-xs text-slate-400 text-center py-12">لا توجد سجلات مطابقة.</p>
          ) : (
            <div className="space-y-2 max-h-[60vh] overflow-y-auto pl-1">
              {filteredAudit.map((l) => {
                const m = AUDIT_LABELS[l.action] || { label: l.action, cls: 'bg-white/10 text-slate-200 border-white/15' };
                return (
                  <div key={l.id} className="glass-surface rounded-2xl p-3 space-y-1 border border-white/[0.06]">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${m.cls}`}>{m.label}</span>
                        <span className="text-xs font-bold text-slate-100">{l.targetName}</span>
                      </div>
                      <span className="text-[11px] text-slate-400 tabular-nums">{formatDate(l.createdAt)}</span>
                    </div>
                    <p className="text-xs text-slate-200">{l.summary}</p>
                    {(l.beforeSummary || l.afterSummary) && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-[11px]">
                        {l.beforeSummary && <div className="rounded-lg bg-white/[0.03] px-2 py-1 text-slate-400">قبل: {l.beforeSummary}</div>}
                        {l.afterSummary && <div className="rounded-lg bg-sky-500/[0.08] px-2 py-1 text-sky-200">بعد: {l.afterSummary}</div>}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Modal: Full Edit */}
      {editingUser && editDraft && (
        <div className="fixed inset-0 z-[130] bg-slate-950/85 backdrop-blur-md flex items-center justify-center p-3" onClick={() => !savingEdit && setEditingUser(null)}>
          <div className="glass-panel rounded-3xl w-full max-w-3xl max-h-[90vh] flex flex-col overflow-hidden border border-sky-400/25" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between px-5 py-4 border-b border-white/[0.08]">
              <div>
                <h3 className="text-sm font-extrabold text-slate-100">تعديل شامل: {editingUser.displayName}</h3>
                <p className="text-[11px] text-slate-400 font-mono" dir="ltr">{editingUser.uid}{emails[editingUser.uid] ? ` · ${emails[editingUser.uid]}` : ''}</p>
              </div>
              <button type="button" onClick={() => setEditingUser(null)} className="glass-button rounded-xl p-2 text-slate-300"><X className="w-4 h-4" /></button>
            </div>
            <div className="p-5 overflow-y-auto space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="space-y-1"><span className="text-[11px] font-bold text-slate-300">الاسم</span><input type="text" maxLength={80} value={editDraft.displayName} onChange={(e) => setEditDraft({ ...editDraft, displayName: e.target.value })} className="w-full bg-white/[0.06] border border-white/[0.12] rounded-xl px-3 py-2 text-xs text-slate-100" /></label>
                <label className="space-y-1"><span className="text-[11px] font-bold text-slate-300">@username</span><input type="text" dir="ltr" maxLength={40} value={editDraft.username} onChange={(e) => setEditDraft({ ...editDraft, username: e.target.value })} className="w-full bg-white/[0.06] border border-white/[0.12] rounded-xl px-3 py-2 text-xs font-mono text-slate-100" /></label>
                <label className="space-y-1"><span className="text-[11px] font-bold text-slate-300">اسم الروبوت</span><input type="text" maxLength={40} value={editDraft.robotName} onChange={(e) => setEditDraft({ ...editDraft, robotName: e.target.value })} className="w-full bg-white/[0.06] border border-white/[0.12] rounded-xl px-3 py-2 text-xs text-slate-100" /></label>
                <div className="grid grid-cols-2 gap-2">
                  <label className="space-y-1"><span className="text-[11px] font-bold text-slate-300">الصوت</span><select value={editDraft.voice} onChange={(e) => setEditDraft({ ...editDraft, voice: e.target.value as VoiceOption })} className="w-full bg-white/[0.06] border border-white/[0.12] rounded-xl px-2 py-2 text-xs text-slate-100">{VOICE_OPTIONS.map((v) => <option key={v.id} value={v.id} className="bg-slate-900">{v.label}</option>)}</select></label>
                  <label className="space-y-1"><span className="text-[11px] font-bold text-slate-300">الإكسسوار</span><select value={editDraft.accessory} onChange={(e) => setEditDraft({ ...editDraft, accessory: e.target.value as RobotAccessory })} className="w-full bg-white/[0.06] border border-white/[0.12] rounded-xl px-2 py-2 text-xs text-slate-100">{ACCESSORIES.map((a) => <option key={a.id} value={a.id} className="bg-slate-900">{a.label}</option>)}</select></label>
                </div>
              </div>

              <div className="glass-surface rounded-2xl p-4 space-y-3">
                <div className="text-xs font-bold text-sky-200 flex items-center gap-1.5"><Calendar className="w-4 h-4" /><span>الباقة والأرصدة وتاريخ الانتهاء</span></div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  <select value={editDraft.plan} onChange={(e) => setEditDraft({ ...editDraft, plan: e.target.value as UserProfileRecord['plan'] })} className="bg-white/[0.06] border border-white/[0.12] rounded-xl px-2.5 py-2 text-xs text-slate-100">
                    <option value="free" className="bg-slate-900">Free</option>
                    <option value="pro" className="bg-slate-900">Pro</option>
                    <option value="founder" className="bg-slate-900">Founder</option>
                  </select>
                  <input type="number" min={0} max={100000} value={editDraft.dailyCreditsLimit} onChange={(e) => setEditDraft({ ...editDraft, dailyCreditsLimit: e.target.value })} placeholder="الحد اليومي" className="bg-white/[0.06] border border-white/[0.12] rounded-xl px-2.5 py-2 text-xs text-slate-100 tabular-nums" title="الحد اليومي" />
                  <input type="number" min={0} max={100000} value={editDraft.dailyCreditsUsed} onChange={(e) => setEditDraft({ ...editDraft, dailyCreditsUsed: e.target.value })} placeholder="المستخدم اليوم" className="bg-white/[0.06] border border-white/[0.12] rounded-xl px-2.5 py-2 text-xs text-slate-100 tabular-nums" title="المستخدم اليوم" />
                  <input type="number" min={0} max={1000000} value={editDraft.bonusCredits} onChange={(e) => setEditDraft({ ...editDraft, bonusCredits: e.target.value })} placeholder="إضافي" className="bg-white/[0.06] border border-white/[0.12] rounded-xl px-2.5 py-2 text-xs text-slate-100 tabular-nums" title="رصيد إضافي" />
                </div>
                <div className="flex flex-wrap items-center gap-2 text-[11px]">
                  <span className="text-slate-400">تاريخ الانتهاء:</span>
                  <input type="date" dir="ltr" value={editDraft.planExpiresAt} onChange={(e) => setEditDraft({ ...editDraft, planExpiresAt: e.target.value })} className="bg-white/[0.06] border border-white/[0.12] rounded-xl px-2.5 py-1.5 text-xs text-slate-100" />
                  <button type="button" onClick={() => setEditDraft({ ...editDraft, planExpiresAt: addDaysIso(30) })} className="glass-button rounded-lg px-2 py-1 text-sky-200">+30 يوم</button>
                  <button type="button" onClick={() => setEditDraft({ ...editDraft, planExpiresAt: addDaysIso(90) })} className="glass-button rounded-lg px-2 py-1 text-sky-200">+90 يوم</button>
                  {editDraft.planExpiresAt && <button type="button" onClick={() => setEditDraft({ ...editDraft, planExpiresAt: '' })} className="text-slate-400 hover:text-white">إزالة</button>}
                </div>
              </div>

              <div className="glass-surface rounded-2xl p-4 space-y-2">
                <div className="text-xs font-bold text-cyan-200">صلاحيات المميزات</div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {FEATURE_META.map((f) => {
                    const Icon = f.icon;
                    const on = editDraft.featureFlags[f.key];
                    return (
                      <button key={f.key} type="button" onClick={() => setEditDraft({ ...editDraft, featureFlags: { ...editDraft.featureFlags, [f.key]: !on } })} className={`flex items-center justify-between gap-2 rounded-xl px-3 py-2 text-xs font-semibold border ${on ? 'bg-emerald-500/15 border-emerald-400/35 text-emerald-200' : 'bg-red-500/15 border-red-400/35 text-red-200'}`}>
                        <span className="flex items-center gap-1.5"><Icon className="w-3.5 h-3.5" /><span>{f.label}</span></span>
                        <span className="text-[10px]">{on ? 'مفعّل' : 'موقوف'}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <label className="block space-y-1"><span className="text-[11px] font-bold text-slate-300">البرومبت الشخصي</span><textarea rows={2} maxLength={2000} value={editDraft.userSystemPrompt} onChange={(e) => setEditDraft({ ...editDraft, userSystemPrompt: e.target.value })} className="w-full bg-white/[0.05] border border-white/[0.12] rounded-xl px-3 py-2 text-xs text-slate-100" /></label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="space-y-1"><span className="text-[11px] font-bold text-indigo-200">رسالة تنبيه للمستخدم</span><textarea rows={2} maxLength={500} value={editDraft.adminMessage} onChange={(e) => setEditDraft({ ...editDraft, adminMessage: e.target.value })} className="w-full bg-white/[0.05] border border-white/[0.12] rounded-xl px-3 py-2 text-xs text-slate-100" /></label>
                <label className="space-y-1"><span className="text-[11px] font-bold text-slate-300">ملاحظة إدارية سرية</span><textarea rows={2} maxLength={500} value={editDraft.adminNote} onChange={(e) => setEditDraft({ ...editDraft, adminNote: e.target.value })} className="w-full bg-white/[0.05] border border-white/[0.12] rounded-xl px-3 py-2 text-xs text-slate-100" /></label>
              </div>

              {editingUser.role !== 'admin' && editingUser.uid !== auth.currentUser?.uid && (
                <div className="rounded-2xl border border-rose-400/25 bg-rose-500/[0.06] p-4 space-y-2">
                  <label className="flex items-center justify-between cursor-pointer"><span className="text-xs font-bold text-rose-200">تجميد / حظر الحساب</span><input type="checkbox" checked={editDraft.isBanned} onChange={(e) => setEditDraft({ ...editDraft, isBanned: e.target.checked })} className="w-4 h-4 accent-rose-400" /></label>
                  {editDraft.isBanned && (
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      <input type="text" maxLength={300} value={editDraft.banReason} onChange={(e) => setEditDraft({ ...editDraft, banReason: e.target.value })} placeholder="سبب الحظر..." className="sm:col-span-2 bg-white/[0.06] border border-white/[0.12] rounded-xl px-3 py-2 text-xs text-slate-100" />
                      <input type="date" dir="ltr" value={editDraft.bannedUntil} onChange={(e) => setEditDraft({ ...editDraft, bannedUntil: e.target.value })} className="bg-white/[0.06] border border-white/[0.12] rounded-xl px-3 py-2 text-xs text-slate-100" />
                    </div>
                  )}
                </div>
              )}
            </div>
            <div className="flex justify-end gap-2 px-5 py-4 border-t border-white/[0.08]">
              <button type="button" onClick={() => setEditingUser(null)} className="glass-button rounded-xl px-4 py-2 text-xs text-slate-200">إلغاء</button>
              <button type="button" disabled={savingEdit} onClick={() => void saveFullEdit()} className="flex items-center gap-2 rounded-xl bg-sky-400 hover:bg-sky-300 text-slate-950 font-bold px-6 py-2 text-xs disabled:opacity-50">
                {savingEdit ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}<span>حفظ التعديلات</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Quick Ban */}
      {banTarget && (
        <div className="fixed inset-0 z-[130] bg-slate-950/85 backdrop-blur-md flex items-center justify-center p-4" onClick={() => setBanTarget(null)}>
          <div className="glass-panel rounded-3xl w-full max-w-md p-5 space-y-3 border border-rose-400/30" onClick={(e) => e.stopPropagation()}>
            <h3 className="text-sm font-bold text-rose-200 flex items-center gap-2"><Ban className="w-4 h-4" /><span>حظر: {banTarget.displayName}</span></h3>
            <textarea rows={3} maxLength={300} value={banReason} onChange={(e) => setBanReason(e.target.value)} placeholder="سبب الحظر..." className="w-full bg-white/[0.06] border border-white/[0.12] rounded-xl px-3 py-2 text-xs text-slate-100" />
            <div className="flex flex-wrap items-center gap-2 text-[11px]">
              <input type="date" dir="ltr" value={banUntil} onChange={(e) => setBanUntil(e.target.value)} className="bg-white/[0.06] border border-white/[0.12] rounded-xl px-3 py-1.5 text-xs text-slate-100" />
              <button type="button" onClick={() => setBanUntil(addDaysIso(3))} className="glass-button rounded-lg px-2 py-1 text-slate-200">3 أيام</button>
              <button type="button" onClick={() => setBanUntil(addDaysIso(7))} className="glass-button rounded-lg px-2 py-1 text-slate-200">7 أيام</button>
              <button type="button" onClick={() => setBanUntil('')} className="text-rose-300">دائم</button>
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setBanTarget(null)} className="glass-button rounded-xl px-4 py-2 text-xs text-slate-200">إلغاء</button>
              <button type="button" onClick={() => void confirmBan()} className="rounded-xl bg-rose-500 text-white font-bold px-5 py-2 text-xs">تأكيد الحظر</button>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Personal Message */}
      {msgTarget && (
        <div className="fixed inset-0 z-[130] bg-slate-950/85 backdrop-blur-md flex items-center justify-center p-4" onClick={() => setMsgTarget(null)}>
          <div className="glass-panel rounded-3xl w-full max-w-md p-5 space-y-3 border border-indigo-400/30" onClick={(e) => e.stopPropagation()}>
            <h3 className="text-sm font-bold text-indigo-200 flex items-center gap-2"><Send className="w-4 h-4" /><span>رسالة تنبيه إلى {msgTarget.displayName}</span></h3>
            <textarea rows={3} maxLength={500} value={msgDraft} onChange={(e) => setMsgDraft(e.target.value)} placeholder="اكتب رسالة شخصية..." className="w-full bg-white/[0.06] border border-white/[0.12] rounded-xl px-3 py-2 text-xs text-slate-100" />
            <div className="flex items-center justify-between">
              <button type="button" onClick={() => void saveAdminMessage(true)} className="text-xs text-rose-300">مسح الحالي</button>
              <div className="flex gap-2">
                <button type="button" onClick={() => setMsgTarget(null)} className="glass-button rounded-xl px-4 py-2 text-xs text-slate-200">إلغاء</button>
                <button type="button" disabled={!msgDraft.trim()} onClick={() => void saveAdminMessage(false)} className="rounded-xl bg-indigo-400 text-slate-950 font-bold px-5 py-2 text-xs disabled:opacity-40">إرسال</button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Cascade Delete */}
      {deleteTarget && (
        <div className="fixed inset-0 z-[135] bg-slate-950/90 backdrop-blur-md flex items-center justify-center p-4" onClick={() => !deletingUid && setDeleteTarget(null)}>
          <div className="glass-panel rounded-3xl w-full max-w-md p-5 space-y-4 border border-red-400/40" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-start gap-3">
              <AlertTriangle className="w-6 h-6 text-red-400 shrink-0 mt-0.5" />
              <div className="space-y-1 text-xs">
                <h3 className="text-sm font-extrabold text-red-200">حذف نهائي: {deleteTarget.displayName}</h3>
                <p className="text-slate-300">سيتم حذف الحساب وكل محادثاته وذاكرته وسجلاته من Firestore نهائياً.</p>
                <p className="text-[11px] text-amber-300">ملاحظة: حذف بيانات الدخول من Firebase Auth يتم من Firebase Console.</p>
              </div>
            </div>
            <input type="text" value={deleteWord} onChange={(e) => setDeleteWord(e.target.value)} placeholder='اكتب كلمة "حذف" للتأكيد' disabled={Boolean(deletingUid)} className="w-full bg-white/[0.06] border border-red-400/35 rounded-xl px-3 py-2 text-xs text-slate-100" />
            {deleteStep && <div className="flex items-center gap-2 text-xs text-amber-200"><Loader2 className="w-4 h-4 animate-spin" /><span>{deleteStep}</span></div>}
            <div className="flex justify-end gap-2">
              <button type="button" disabled={Boolean(deletingUid)} onClick={() => setDeleteTarget(null)} className="glass-button rounded-xl px-4 py-2 text-xs text-slate-200">إلغاء</button>
              <button type="button" disabled={deleteWord.trim() !== 'حذف' || Boolean(deletingUid)} onClick={() => void cascadeDeleteUser()} className="flex items-center gap-1.5 rounded-xl bg-red-500 text-white font-bold px-5 py-2 text-xs disabled:opacity-40">{deletingUid ? <Loader2 className="w-4 h-4 animate-spin" /> : <Trash2 className="w-4 h-4" />}<span>تأكيد الحذف</span></button>
            </div>
          </div>
        </div>
      )}

      {/* Modal: User Details & Data Inspector */}
      {inspectUser && (
        <div className="fixed inset-0 z-[130] bg-slate-950/85 backdrop-blur-md flex items-center justify-center p-3" onClick={() => setInspectUser(null)}>
          <div className="glass-panel rounded-3xl w-full max-w-3xl max-h-[90vh] flex flex-col overflow-hidden border border-cyan-400/25" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between px-5 py-4 border-b border-white/[0.08]">
              <div>
                <h3 className="text-sm font-extrabold text-slate-100">ملف وبيانات: {inspectUser.displayName}</h3>
                <p className="text-[11px] text-slate-400">{emails[inspectUser.uid] || 'بدون بريد إلكتروني محفوظ'}</p>
              </div>
              <button type="button" onClick={() => setInspectUser(null)} className="glass-button rounded-xl p-2 text-slate-300"><X className="w-4 h-4" /></button>
            </div>
            <div className="flex flex-wrap gap-1.5 px-5 py-3 border-b border-white/[0.06]">
              {[
                { id: 'info' as InspectorTab, label: 'الحساب', icon: Mail },
                { id: 'memories' as InspectorTab, label: `الذاكرة (${memories.length})`, icon: Brain },
                { id: 'conversations' as InspectorTab, label: `المحادثات (${convs.length})`, icon: MessageSquare },
                { id: 'guardLogs' as InspectorTab, label: `الحراسة (${guardLogs.length})`, icon: Camera },
                { id: 'requests' as InspectorTab, label: `الشحن (${requests.filter((r) => r.ownerId === inspectUser.uid).length})`, icon: Receipt },
              ].map((t) => {
                const Icon = t.icon;
                return (
                  <button key={t.id} type="button" onClick={() => setInspectTab(t.id)} className={`flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold ${inspectTab === t.id ? 'bg-cyan-400 text-slate-950' : 'text-slate-300 hover:bg-white/[0.06]'}`}>
                    <Icon className="w-3.5 h-3.5" /><span>{t.label}</span>
                  </button>
                );
              })}
            </div>
            <div className="p-5 overflow-y-auto space-y-2.5 flex-1">
              {inspectLoading && <div className="flex items-center justify-center py-8 text-xs text-slate-400 gap-2"><Loader2 className="w-4 h-4 animate-spin text-cyan-300" /><span>جاري التحميل...</span></div>}

              {!inspectLoading && inspectTab === 'info' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                  <div className="glass-surface rounded-2xl p-3 flex items-center justify-between gap-2"><span className="font-mono truncate" dir="ltr">{inspectUser.uid}</span><button type="button" onClick={() => void copy(inspectUser.uid, 'uid')} className="text-sky-300">{copiedKey === 'uid' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}</button></div>
                  <div className="glass-surface rounded-2xl p-3 flex items-center justify-between gap-2"><span className="font-mono truncate" dir="ltr">{emails[inspectUser.uid] || '—'}</span>{emails[inspectUser.uid] && <button type="button" onClick={() => void copy(emails[inspectUser.uid], 'mail')} className="text-sky-300">{copiedKey === 'mail' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}</button>}</div>
                  <div className="glass-surface rounded-2xl p-3"><div className="text-[11px] text-slate-400">التسجيل</div><div>{formatDate(inspectUser.createdAt) || '—'}</div></div>
                  <div className="glass-surface rounded-2xl p-3"><div className="text-[11px] text-slate-400">آخر نشاط</div><div>{formatDate(inspectUser.lastActiveAt || inspectUser.updatedAt) || '—'}</div></div>
                </div>
              )}

              {!inspectLoading && inspectTab === 'memories' && (
                <>
                  {memories.length > 0 && <div className="flex justify-end"><button type="button" onClick={() => void deleteInspectorItem('all_memories')} className="text-xs text-red-300 flex items-center gap-1"><Trash2 className="w-3.5 h-3.5" /><span>مسح الكل</span></button></div>}
                  {memories.length === 0 ? <p className="text-xs text-slate-400 text-center py-6">لا توجد ذاكرة محفوظة.</p> : memories.map((m) => (
                    <div key={m.id} className="glass-surface rounded-xl p-3 flex items-start justify-between gap-2"><div className="text-xs"><span className="text-[10px] text-sky-300 font-bold block">{m.category}</span>{m.content}</div><button type="button" onClick={() => void deleteInspectorItem('memory', m.id)} className="text-slate-400 hover:text-red-300"><Trash2 className="w-3.5 h-3.5" /></button></div>
                  ))}
                </>
              )}

              {!inspectLoading && inspectTab === 'conversations' && (
                openConvId ? (
                  <div className="space-y-2">
                    <button type="button" onClick={() => { setOpenConvId(null); setMsgs([]); }} className="text-xs text-sky-300">→ العودة للمحادثات</button>
                    {msgs.length === 0 ? <p className="text-xs text-slate-400 text-center py-6">لا توجد رسائل.</p> : msgs.map((m) => (
                      <div key={m.id} className={`rounded-xl p-3 flex items-start justify-between gap-2 ${m.role === 'user' ? 'bg-sky-500/15 border border-sky-400/25' : 'glass-surface'}`}>
                        <div className="text-xs whitespace-pre-wrap break-words min-w-0"><strong className="block text-[10px] text-slate-300">{m.role === 'user' ? 'المستخدم' : 'سعدون'}</strong>{m.text}</div>
                        <button type="button" onClick={() => void deleteInspectorItem('msg', m.id)} className="text-slate-400 hover:text-red-300 shrink-0"><Trash2 className="w-3.5 h-3.5" /></button>
                      </div>
                    ))}
                  </div>
                ) : convs.length === 0 ? <p className="text-xs text-slate-400 text-center py-6">لا توجد محادثات.</p> : convs.map((c) => (
                  <div key={c.id} className="glass-surface rounded-xl p-3 flex items-center justify-between gap-2">
                    <button type="button" onClick={() => void openConvMessages(inspectUser.uid, c.id)} className="text-right flex-1 min-w-0"><div className="text-xs font-bold text-slate-100 truncate">{c.title}</div><div className="text-[11px] text-slate-400 truncate">{c.lastMessage} · {c.messageCount} رسالة</div></button>
                    <button type="button" onClick={() => void deleteInspectorItem('conv', c.id)} className="text-slate-400 hover:text-red-300"><Trash2 className="w-4 h-4" /></button>
                  </div>
                ))
              )}

              {!inspectLoading && inspectTab === 'guardLogs' && (
                <>
                  {guardLogs.length > 0 && <div className="flex justify-end"><button type="button" onClick={() => void deleteInspectorItem('all_guard')} className="text-xs text-red-300 flex items-center gap-1"><Trash2 className="w-3.5 h-3.5" /><span>مسح الكل</span></button></div>}
                  {guardLogs.length === 0 ? <p className="text-xs text-slate-400 text-center py-6">لا توجد سجلات.</p> : guardLogs.map((g) => (
                    <div key={g.id} className="glass-surface rounded-xl p-3 flex items-start justify-between gap-2 text-xs"><div><strong className="text-[10px] text-amber-300 block">{g.alertLevel} · {formatDate(g.createdAt)}</strong>{g.summary}</div><button type="button" onClick={() => void deleteInspectorItem('guard', g.id)} className="text-slate-400 hover:text-red-300"><Trash2 className="w-3.5 h-3.5" /></button></div>
                  ))}
                </>
              )}

              {!inspectLoading && inspectTab === 'requests' && (
                requests.filter((r) => r.ownerId === inspectUser.uid).length === 0 ? <p className="text-xs text-slate-400 text-center py-6">لا توجد طلبات شحن.</p> : requests.filter((r) => r.ownerId === inspectUser.uid).map((r) => (
                  <div key={r.id} className="glass-surface rounded-xl p-3 text-xs flex items-center justify-between"><span><strong>{r.planName}</strong> — {r.amountEgp} ج.م (+{r.creditsToAdd})</span><span className="text-sky-300">{r.status}</span></div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Modal: Screenshot Preview */}
      {previewScreenshot && (
        <div className="fixed inset-0 z-[140] bg-slate-950/85 backdrop-blur-md flex items-center justify-center p-4" onClick={() => setPreviewScreenshot(null)}>
          <div className="glass-panel rounded-3xl max-w-3xl w-full p-4 space-y-3" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-slate-100 truncate">{previewScreenshot.title}</h3>
              <button type="button" onClick={() => setPreviewScreenshot(null)} className="glass-button rounded-xl p-2 text-slate-300"><X className="w-4 h-4" /></button>
            </div>
            <img src={previewScreenshot.url} alt={previewScreenshot.title} className="w-full max-h-[75vh] object-contain rounded-2xl bg-slate-950" />
          </div>
        </div>
      )}
    </div>
  );
};
