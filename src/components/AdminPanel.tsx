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
  AdminAuditAction,
  AdminAuditLog,
  GlobalRobotSettings,
  PricingPlan,
  RechargeRequestRecord,
  RobotAccessory,
  UserFeatureFlags,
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
  writeBatch,
} from 'firebase/firestore';
import { auth, db } from '../lib/firebase';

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
type UserStatusFilter = 'all' | 'active' | 'banned' | 'depleted' | 'expiring';
type UserPlanFilter = 'all' | 'free' | 'pro' | 'founder';
type UserSortKey = 'remaining_desc' | 'remaining_asc' | 'created_desc' | 'name_asc' | 'active_desc';
type InspectorTab = 'info' | 'memories' | 'conversations' | 'guardLogs' | 'requests';

interface InspectorMemoryItem {
  id: string;
  content: string;
  category: string;
  createdAt?: unknown;
}

interface InspectorConvItem {
  id: string;
  title: string;
  lastMessage: string;
  messageCount: number;
  updatedAt?: unknown;
}

interface InspectorMsgItem {
  id: string;
  role: string;
  text: string;
  createdAt?: unknown;
}

interface InspectorGuardItem {
  id: string;
  alertLevel: string;
  summary: string;
  recognized: boolean;
  createdAt?: unknown;
}

const ACCESSORY_OPTIONS: Array<{ id: RobotAccessory; label: string }> = [
  { id: 'none', label: 'ط¨ط¯ظˆظ† ط¥ظƒط³ط³ظˆط§ط±' },
  { id: 'glasses', label: 'ظ†ط¸ط§ط±ط© ط°ظƒظٹط©' },
  { id: 'headset', label: 'ط³ظ…ط§ط¹ط© ط±ط£ط³' },
  { id: 'halo', label: 'ظ‡ط§ظ„ط© ط¶ظˆط¦ظٹط©' },
  { id: 'helmet', label: 'ط®ظˆط°ط© ط±ظˆط¨ظˆطھ' },
  { id: 'bowtie', label: 'ط¨ط§ط¨ظٹظˆظ† ط£ظ†ظٹظ‚' },
];

const FEATURE_FLAG_META: Array<{
  key: keyof UserFeatureFlags;
  label: string;
  icon: typeof Mic;
}> = [
  { key: 'voice', label: 'ط§ظ„طµظˆطھ ط§ظ„ط­ظٹ', icon: Mic },
  { key: 'imageGen', label: 'طھظˆظ„ظٹط¯ ط§ظ„طµظˆط±', icon: ImageIcon },
  { key: 'webSearch', label: 'ط§ظ„ط¨ط­ط« ظپظٹ ط§ظ„ظˆظٹط¨', icon: Globe },
  { key: 'guardMode', label: 'ط§ظ„ظƒط§ظ…ظٹط±ط§ ظˆط§ظ„ط­ط±ط§ط³ط©', icon: Camera },
  { key: 'codeStudio', label: 'ظ…ط­ط±ط± ط§ظ„ط£ظƒظˆط§ط¯', icon: Code2 },
];

const AUDIT_ACTION_LABELS: Record<AdminAuditAction, { label: string; cls: string }> = {
  edit_user: { label: 'طھط¹ط¯ظٹظ„ ظ…ط³طھط®ط¯ظ…', cls: 'bg-sky-500/20 text-sky-200 border-sky-400/30' },
  delete_user: { label: 'ط­ط°ظپ ظ…ط³طھط®ط¯ظ…', cls: 'bg-red-500/25 text-red-200 border-red-400/40' },
  ban_user: { label: 'ط­ط¸ط± ظ…ط³طھط®ط¯ظ…', cls: 'bg-rose-500/25 text-rose-200 border-rose-400/40' },
  unban_user: { label: 'ظپظƒ ط§ظ„ط­ط¸ط±', cls: 'bg-emerald-500/20 text-emerald-200 border-emerald-400/35' },
  credits_update: { label: 'طھط¹ط¯ظٹظ„ ط±طµظٹط¯', cls: 'bg-amber-500/20 text-amber-200 border-amber-400/35' },
  plan_update: { label: 'طھط؛ظٹظٹط± ط¨ط§ظ‚ط©', cls: 'bg-violet-500/20 text-violet-200 border-violet-400/35' },
  flags_update: { label: 'طµظ„ط§ط­ظٹط§طھ ط§ظ„ظ…ظ…ظٹط²ط§طھ', cls: 'bg-cyan-500/20 text-cyan-200 border-cyan-400/35' },
  message_user: { label: 'ط±ط³ط§ظ„ط© طھظ†ط¨ظٹظ‡', cls: 'bg-indigo-500/20 text-indigo-200 border-indigo-400/35' },
  bulk_action: { label: 'ط¥ط¬ط±ط§ط، ط¬ظ…ط§ط¹ظٹ', cls: 'bg-fuchsia-500/20 text-fuchsia-200 border-fuchsia-400/35' },
  data_cleanup: { label: 'طھظ†ط¸ظٹظپ ط¨ظٹط§ظ†ط§طھ', cls: 'bg-orange-500/20 text-orange-200 border-orange-400/35' },
};

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

function addDaysIso(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
}

function getEffectiveRemaining(
  u: UserProfileRecord,
  defaultDailyCredits: number
): { limit: number; used: number; bonus: number; remaining: number } {
  const limitVal =
    typeof u.dailyCreditsLimit === 'number' ? u.dailyCreditsLimit : defaultDailyCredits;
  const usedVal = u.lastCreditDate === todayIso() ? Number(u.dailyCreditsUsed || 0) : 0;
  const bonusVal = Number(u.bonusCredits || 0);
  const remaining = Math.max(0, limitVal - usedVal) + Math.max(0, bonusVal);
  return { limit: limitVal, used: usedVal, bonus: bonusVal, remaining };
}

function isUserCurrentlyBanned(u: UserProfileRecord): boolean {
  if (!u.isBanned) return false;
  if (u.bannedUntil && /^\d{4}-\d{2}-\d{2}$/.test(u.bannedUntil)) {
    return u.bannedUntil >= todayIso();
  }
  return true;
}

function isPlanExpired(u: UserProfileRecord): boolean {
  if (!u.planExpiresAt || !/^\d{4}-\d{2}-\d{2}$/.test(u.planExpiresAt)) return false;
  return u.planExpiresAt < todayIso();
}

function isPlanExpiringSoon(u: UserProfileRecord): boolean {
  if (!u.planExpiresAt || !/^\d{4}-\d{2}-\d{2}$/.test(u.planExpiresAt)) return false;
  const now = new Date(todayIso()).getTime();
  const exp = new Date(u.planExpiresAt).getTime();
  const diffDays = (exp - now) / (1000 * 60 * 60 * 24);
  return diffDays <= 7;
}

function getTimestampMs(val: unknown): number {
  if (!val) return 0;
  if (typeof val === 'string') {
    const parsed = Date.parse(val);
    return Number.isNaN(parsed) ? 0 : parsed;
  }
  if (typeof val === 'number') return val;
  if (
    typeof val === 'object' &&
    val !== null &&
    'toMillis' in val &&
    typeof (val as { toMillis: () => number }).toMillis === 'function'
  ) {
    return (val as { toMillis: () => number }).toMillis();
  }
  if (
    typeof val === 'object' &&
    val !== null &&
    'toDate' in val &&
    typeof (val as { toDate: () => Date }).toDate === 'function'
  ) {
    return (val as { toDate: () => Date }).toDate().getTime();
  }
  return 0;
}

function formatCreatedAt(val: unknown): string {
  const ms = getTimestampMs(val);
  if (!ms) return '';
  return new Date(ms).toLocaleString('ar-EG');
}

function formatFlagsCount(flags?: UserFeatureFlags): number {
  if (!flags) return FEATURE_FLAG_META.length;
  return FEATURE_FLAG_META.filter((f) => flags[f.key] !== false).length;
}

function csvSafeCell(value: unknown): string {
  const raw = String(value ?? '');
  const neutralized = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return `"${neutralized.replace(/"/g, '""')}"`;
}

function downloadTextFile(filename: string, content: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function makeEditDraft(u: UserProfileRecord, defaultDailyCredits: number) {
  return {
    displayName: u.displayName || '',
    username: u.username || '',
    robotName: u.robotName || 'ط³ط¹ط¯ظˆظ†',
    voice: (u.voice || 'Puck') as VoiceOption,
    accessory: (u.accessory || 'none') as RobotAccessory,
    userSystemPrompt: u.userSystemPrompt || '',
    plan: (u.plan || 'free') as UserProfileRecord['plan'],
    planExpiresAt: u.planExpiresAt || '',
    dailyCreditsLimit:
      typeof u.dailyCreditsLimit === 'number'
        ? String(u.dailyCreditsLimit)
        : String(defaultDailyCredits),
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
    } as Required<UserFeatureFlags>,
  };
}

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
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  // Users state
  const [users, setUsers] = useState<UserProfileRecord[]>([]);
  const [userEmails, setUserEmails] = useState<Record<string, string>>({});
  const [loadingUsers, setLoadingUsers] = useState(false);
  const [updatingUid, setUpdatingUid] = useState<string | null>(null);
  const [limitDrafts, setLimitDrafts] = useState<Record<string, string>>({});
  const [bonusDrafts, setBonusDrafts] = useState<Record<string, string>>({});

  // Search / Filter / Sort / Bulk state
  const [userSearch, setUserSearch] = useState('');
  const [planFilter, setPlanFilter] = useState<UserPlanFilter>('all');
  const [statusFilter, setStatusFilter] = useState<UserStatusFilter>('all');
  const [sortKey, setSortKey] = useState<UserSortKey>('created_desc');
  const [selectedUids, setSelectedUids] = useState<string[]>([]);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [bulkBonusAmount, setBulkBonusAmount] = useState('20');
  const [bulkPlan, setBulkPlan] = useState<UserProfileRecord['plan']>('pro');
  const [bulkBanReason, setBulkBanReason] = useState('');

  // Full Edit Modal
  const [editingUser, setEditingUser] = useState<UserProfileRecord | null>(null);
  const [editDraft, setEditDraft] = useState<ReturnType<typeof makeEditDraft> | null>(null);
  const [savingEdit, setSavingEdit] = useState(false);

  // Quick Ban Modal
  const [banTarget, setBanTarget] = useState<UserProfileRecord | null>(null);
  const [banReasonDraft, setBanReasonDraft] = useState('');
  const [banUntilDraft, setBanUntilDraft] = useState('');

  // Quick Message Modal
  const [messageTarget, setMessageTarget] = useState<UserProfileRecord | null>(null);
  const [messageDraft, setMessageDraft] = useState('');

  // Delete Confirmation Modal
  const [deleteTarget, setDeleteTarget] = useState<UserProfileRecord | null>(null);
  const [deleteConfirmText, setDeleteConfirmText] = useState('');
  const [deletingUid, setDeletingUid] = useState<string | null>(null);
  const [deleteProgress, setDeleteProgress] = useState('');

  // User Data Inspector Modal
  const [inspectTarget, setInspectTarget] = useState<UserProfileRecord | null>(null);
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>('info');
  const [inspectorLoading, setInspectorLoading] = useState(false);
  const [inspectorMemories, setInspectorMemories] = useState<InspectorMemoryItem[]>([]);
  const [inspectorConvs, setInspectorConvs] = useState<InspectorConvItem[]>([]);
  const [inspectorMsgs, setInspectorMsgs] = useState<InspectorMsgItem[]>([]);
  const [selectedConvId, setSelectedConvId] = useState<string | null>(null);
  const [inspectorGuard, setInspectorGuard] = useState<InspectorGuardItem[]>([]);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Audit Logs state
  const [auditLogs, setAuditLogs] = useState<AdminAuditLog[]>([]);
  const [loadingLogs, setLoadingLogs] = useState(false);
  const [auditSearch, setAuditSearch] = useState('');
  const [auditActionFilter, setAuditActionFilter] = useState<'all' | AdminAuditAction>('all');

  // Recharge requests state
  const [requests, setRequests] = useState<RechargeRequestRecord[]>([]);
  const [loadingRequests, setLoadingRequests] = useState(false);
  const [reviewingId, setReviewingId] = useState<string | null>(null);
  const [adminNotes, setAdminNotes] = useState<Record<string, string>>({});
  const [previewScreenshot, setPreviewScreenshot] = useState<{ url: string; title: string } | null>(null);

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    setTimeout(() => {
      setToastMsg((prev) => (prev === msg ? null : prev));
    }, 3200);
  }, []);

  const copyText = useCallback(
    async (text: string, key: string) => {
      try {
        await navigator.clipboard.writeText(text);
        setCopiedKey(key);
        showToast('طھظ… ط§ظ„ظ†ط³ط® ط¥ظ„ظ‰ ط§ظ„ط­ط§ظپط¸ط©.');
        setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 1800);
      } catch {
        setSaveError('طھط¹ط°ط± ط§ظ„ظ†ط³ط® ط§ظ„طھظ„ظ‚ط§ط¦ظٹ.');
      }
    },
    [showToast]
  );

  useEffect(() => {
    setDraft(globalSettings);
  }, [globalSettings]);

  const writeAuditLog = useCallback(
    async (entry: {
      action: AdminAuditAction;
      targetUid: string;
      targetName: string;
      summary: string;
      beforeSummary?: string;
      afterSummary?: string;
    }) => {
      if (!isAdmin || !auth.currentUser) return;
      try {
        const logId = `log_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
        const payload: Record<string, unknown> = {
          id: logId,
          actorUid: auth.currentUser.uid,
          actorEmail: (auth.currentUser.email || 'admin').slice(0, 160),
          action: entry.action,
          targetUid: entry.targetUid.slice(0, 128),
          targetName: (entry.targetName || 'ظ…ط³طھط®ط¯ظ…').slice(0, 80),
          summary: entry.summary.slice(0, 400),
          createdAt: serverTimestamp(),
        };
        if (entry.beforeSummary) payload.beforeSummary = entry.beforeSummary.slice(0, 600);
        if (entry.afterSummary) payload.afterSummary = entry.afterSummary.slice(0, 600);
        await setDoc(doc(db, 'adminLogs', logId), payload);
        setAuditLogs((prev) => [
          {
            id: logId,
            actorUid: auth.currentUser!.uid,
            actorEmail: (auth.currentUser!.email || 'admin').slice(0, 160),
            action: entry.action,
            targetUid: entry.targetUid,
            targetName: entry.targetName || 'ظ…ط³طھط®ط¯ظ…',
            summary: entry.summary,
            beforeSummary: entry.beforeSummary,
            afterSummary: entry.afterSummary,
            createdAt: Date.now(),
          },
          ...prev,
        ]);
      } catch {
        // Audit log failure must not block the primary admin operation
      }
    },
    [isAdmin]
  );

  const loadUsers = useCallback(async () => {
    if (!isAdmin) return;
    setLoadingUsers(true);
    try {
      const q = query(collection(db, 'users'), limit(100));
      const snap = await getDocs(q);
      const rows: UserProfileRecord[] = [];
      const limits: Record<string, string> = {};
      snap.forEach((d) => {
        const u = d.data() as UserProfileRecord;
        rows.push(u);
        if (typeof u.dailyCreditsLimit === 'number') {
          limits[u.uid] = String(u.dailyCreditsLimit);
        }
      });
      setUsers(rows);
      setLimitDrafts(limits);
      setSelectedUids((prev) => prev.filter((id) => rows.some((r) => r.uid === id)));
    } catch (err) {
      setSaveError(
        err instanceof Error ? `طھط¹ط°ط± طھط­ظ…ظٹظ„ ط§ظ„ظ…ط³طھط®ط¯ظ…ظٹظ†: ${err.message}` : 'طھط¹ط°ط± طھط­ظ…ظٹظ„ ظ‚ط§ط¦ظ…ط© ط§ظ„ظ…ط³طھط®ط¯ظ…ظٹظ†.'
      );
    } finally {
      setLoadingUsers(false);
    }
  }, [isAdmin]);

  const loadRequests = useCallback(async () => {
    if (!isAdmin) return;
    setLoadingRequests(true);
    try {
      const q = query(collection(db, 'rechargeRequests'), orderBy('createdAt', 'desc'), limit(60));
      const snap = await getDocs(q);
      const rows: RechargeRequestRecord[] = [];
      snap.forEach((d) => {
        rows.push(d.data() as RechargeRequestRecord);
      });
      setRequests(rows);
    } catch (err) {
      setSaveError(
        err instanceof Error ? `طھط¹ط°ط± طھط­ظ…ظٹظ„ ط·ظ„ط¨ط§طھ ط§ظ„ط´ط­ظ†: ${err.message}` : 'طھط¹ط°ط± طھط­ظ…ظٹظ„ ط·ظ„ط¨ط§طھ ط§ظ„ط´ط­ظ†.'
      );
    } finally {
      setLoadingRequests(false);
    }
  }, [isAdmin]);

  const loadAuditLogs = useCallback(async () => {
    if (!isAdmin) return;
    setLoadingLogs(true);
    try {
      const q = query(collection(db, 'adminLogs'), orderBy('createdAt', 'desc'), limit(80));
      const snap = await getDocs(q);
      const rows: AdminAuditLog[] = [];
      snap.forEach((d) => {
        rows.push(d.data() as AdminAuditLog);
      });
      setAuditLogs(rows);
    } catch (err) {
      setSaveError(
        err instanceof Error ? `طھط¹ط°ط± طھط­ظ…ظٹظ„ ط³ط¬ظ„ ط§ظ„ط±ظ‚ط§ط¨ط©: ${err.message}` : 'طھط¹ط°ط± طھط­ظ…ظٹظ„ ط³ط¬ظ„ ط§ظ„ط±ظ‚ط§ط¨ط©.'
      );
    } finally {
      setLoadingLogs(false);
    }
  }, [isAdmin]);

  const fetchPrivateEmail = useCallback(async (uid: string): Promise<string> => {
    try {
      const snap = await getDoc(doc(db, 'users', uid, 'private', 'profile'));
      if (snap.exists()) {
        const email = String(snap.data().email || '');
        setUserEmails((prev) => ({ ...prev, [uid]: email }));
        return email;
      }
    } catch {
      // Ignore missing or denied private doc
    }
    return '';
  }, []);

  useEffect(() => {
    if (!isAdmin) return;
    void loadUsers();
    void loadRequests();
  }, [isAdmin, loadRequests, loadUsers]);

  useEffect(() => {
    if (!isAdmin || section !== 'audit') return;
    void loadAuditLogs();
  }, [isAdmin, section, loadAuditLogs]);

  const pendingCount = requests.filter((r) => r.status === 'pending').length;

  const userStats = useMemo(() => {
    const total = users.length;
    const banned = users.filter(isUserCurrentlyBanned).length;
    const paid = users.filter((u) => u.plan === 'pro' || u.plan === 'founder').length;
    const depleted = users.filter(
      (u) =>
        u.role !== 'admin' &&
        getEffectiveRemaining(u, globalSettings.defaultDailyCredits).remaining <= 0
    ).length;
    return { total, active: total - banned, banned, paid, depleted };
  }, [users, globalSettings.defaultDailyCredits]);

  const filteredUsers = useMemo(() => {
    const term = userSearch.trim().toLowerCase();
    const list = users.filter((u) => {
      if (planFilter !== 'all' && (u.plan || 'free') !== planFilter) return false;
      const banned = isUserCurrentlyBanned(u);
      const rem = getEffectiveRemaining(u, globalSettings.defaultDailyCredits).remaining;
      if (statusFilter === 'banned' && !banned) return false;
      if (statusFilter === 'active' && banned) return false;
      if (statusFilter === 'depleted' && (u.role === 'admin' || rem > 0)) return false;
      if (statusFilter === 'expiring' && !isPlanExpiringSoon(u)) return false;
      if (!term) return true;
      const email = (userEmails[u.uid] || '').toLowerCase();
      return (
        (u.displayName || '').toLowerCase().includes(term) ||
        (u.username || '').toLowerCase().includes(term) ||
        (u.uid || '').toLowerCase().includes(term) ||
        (u.robotName || '').toLowerCase().includes(term) ||
        email.includes(term)
      );
    });

    return list.sort((a, b) => {
      if (sortKey === 'remaining_desc') {
        return (
          getEffectiveRemaining(b, globalSettings.defaultDailyCredits).remaining -
          getEffectiveRemaining(a, globalSettings.defaultDailyCredits).remaining
        );
      }
      if (sortKey === 'remaining_asc') {
        return (
          getEffectiveRemaining(a, globalSettings.defaultDailyCredits).remaining -
          getEffectiveRemaining(b, globalSettings.defaultDailyCredits).remaining
        );
      }
      if (sortKey === 'name_asc') {
        return (a.displayName || '').localeCompare(b.displayName || '', 'ar');
      }
      if (sortKey === 'active_desc') {
        return (
          (getTimestampMs(b.lastActiveAt) || getTimestampMs(b.updatedAt)) -
          (getTimestampMs(a.lastActiveAt) || getTimestampMs(a.updatedAt))
        );
      }
      return getTimestampMs(b.createdAt) - getTimestampMs(a.createdAt);
    });
  }, [users, userEmails, userSearch, planFilter, statusFilter, sortKey, globalSettings.defaultDailyCredits]);

  const filteredAuditLogs = useMemo(() => {
    const term = auditSearch.trim().toLowerCase();
    return auditLogs.filter((l) => {
      if (auditActionFilter !== 'all' && l.action !== auditActionFilter) return false;
      if (!term) return true;
      return (
        (l.targetName || '').toLowerCase().includes(term) ||
        (l.targetUid || '').toLowerCase().includes(term) ||
        (l.summary || '').toLowerCase().includes(term) ||
        (l.actorEmail || '').toLowerCase().includes(term)
      );
    });
  }, [auditLogs, auditSearch, auditActionFilter]);

  const handleSaveGlobal = async () => {
    if (!isAdmin) return;
    setSaving(true);
    setSavedNotice(false);
    setSaveError(null);
    const sanitizedPlans: PricingPlan[] = (draft.plans || []).slice(0, 12).map((p, idx) => ({
      id: (p.id || `plan_${idx + 1}`).replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 48),
      name: String(p.name || 'ط®ط·ط©').slice(0, 60),
      priceEgp: Math.max(0, Number(p.priceEgp) || 0),
      credits: Math.max(0, Math.round(Number(p.credits) || 0)),
      dailyLimit: Math.max(0, Math.round(Number(p.dailyLimit) || 0)),
      description: String(p.description || '').slice(0, 180),
    }));
    const currentOverrides = parseSiteOverrides(draft.siteConfigJson);
    const nextAppName = String(draft.appName || 'ط³ط¹ط¯ظˆظ†').trim().slice(0, 40) || 'ط³ط¹ط¯ظˆظ†';
    const nextSiteConfigJson = serializeSiteOverrides({
      ...currentOverrides,
      ...(nextAppName !== (globalSettings.appName || 'ط³ط¹ط¯ظˆظ†')
        ? { appNameUpdatedAt: Date.now() }
        : {}),
    });

    const payload: GlobalRobotSettings = {
      appName: nextAppName,
      defaultVoice: draft.defaultVoice,
      searchEnabledByDefault: Boolean(draft.searchEnabledByDefault),
      guardSensitivity: Math.max(5, Math.min(100, Number(draft.guardSensitivity) || 28)),
      announcement: String(draft.announcement || '').slice(0, 300),
      maintenanceMode: Boolean(draft.maintenanceMode),
      globalSystemPrompt: String(draft.globalSystemPrompt || '').slice(0, 4000),
      defaultDailyCredits: Math.max(
        0,
        Math.min(100000, Math.round(Number(draft.defaultDailyCredits) || 0))
      ),
      vodafoneCashNumber: String(draft.vodafoneCashNumber || '').slice(0, 32),
      plans: sanitizedPlans,
      siteConfigJson: nextSiteConfigJson,
    };
    try {
      if (onSaveGlobalSettings) {
        await onSaveGlobalSettings(payload);
      } else {
        await setDoc(doc(db, 'settings', 'globalConfig'), {
          ...payload,
          updatedAt: serverTimestamp(),
        });
        onSettingsSaved(payload);
      }
      setSavedNotice(true);
      setTimeout(() => setSavedNotice(false), 2600);
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'طھط¹ط°ط± ط­ظپط¸ ط§ظ„ط¥ط¹ط¯ط§ط¯ط§طھ.');
    } finally {
      setSaving(false);
    }
  };

  const handleAiSave = useCallback(
    async (next: GlobalRobotSettings) => {
      if (onSaveGlobalSettings) {
        await onSaveGlobalSettings(next);
      } else {
        await setDoc(doc(db, 'settings', 'globalConfig'), {
          ...next,
          updatedAt: serverTimestamp(),
        });
        onSettingsSaved(next);
      }
      setDraft(next);
    },
    [onSaveGlobalSettings, onSettingsSaved]
  );

  const handleUpdateUser = async (
    uid: string,
    patch: Partial<UserProfileRecord>,
    audit?: {
      action: AdminAuditAction;
      summary: string;
      beforeSummary?: string;
      afterSummary?: string;
    }
  ) => {
    if (!isAdmin) return false;
    setUpdatingUid(uid);
    try {
      await updateDoc(doc(db, 'users', uid), {
        ...patch,
        updatedAt: serverTimestamp(),
      });
      const target = users.find((u) => u.uid === uid);
      setUsers((prev) => prev.map((u) => (u.uid === uid ? { ...u, ...patch } : u)));
      if (audit) {
        await writeAuditLog({
          action: audit.action,
          targetUid: uid,
          targetName: target?.displayName || 'ظ…ط³طھط®ط¯ظ…',
          summary: audit.summary,
          beforeSummary: audit.beforeSummary,
          afterSummary: audit.afterSummary,
        });
      }
      return true;
    } catch (err) {
      setSaveError(
        err instanceof Error
          ? `طھط¹ط°ط± طھط­ط¯ظٹط« ط¨ظٹط§ظ†ط§طھ ط§ظ„ظ…ط³طھط®ط¯ظ…: ${err.message}`
          : 'طھط¹ط°ط± طھط­ط¯ظٹط« ط¨ظٹط§ظ†ط§طھ ط§ظ„ظ…ط³طھط®ط¯ظ….'
      );
      return false;
    } finally {
      setUpdatingUid(null);
    }
  };

  const handleAddBonus = async (u: UserProfileRecord, amount: number) => {
    if (!amount || amount <= 0) return;
    const prevBonus = Number(u.bonusCredits || 0);
    const nextBonus = Math.min(1000000, Math.round(prevBonus + amount));
    const ok = await handleUpdateUser(
      u.uid,
      { bonusCredits: nextBonus },
      {
        action: 'credits_update',
        summary: `ط¥ط¶ط§ظپط© +${amount} ظ†ظ‚ط·ط© ط¥ط¶ط§ظپظٹط© ظ„ظ„ظ…ط³طھط®ط¯ظ…`,
        beforeSummary: `ط±طµظٹط¯ ط¥ط¶ط§ظپظٹ: ${prevBonus}`,
        afterSummary: `ط±طµظٹط¯ ط¥ط¶ط§ظپظٹ: ${nextBonus}`,
      }
    );
    if (ok) {
      setBonusDrafts((prev) => ({ ...prev, [u.uid]: '' }));
      showToast(`طھظ…طھ ط¥ط¶ط§ظپط© +${amount} ظ†ظ‚ط·ط© ظ„ظ€ ${u.displayName}.`);
    }
  };

  const handleSaveCustomLimit = async (u: UserProfileRecord) => {
    const raw = limitDrafts[u.uid];
    if (raw === undefined || raw.trim() === '') return;
    const parsed = Math.max(0, Math.min(100000, Math.round(Number(raw) || 0)));
    const ok = await handleUpdateUser(
      u.uid,
      { dailyCreditsLimit: parsed },
      {
        action: 'credits_update',
        summary: `طھط¹ط¯ظٹظ„ ط§ظ„ط­ط¯ ط§ظ„ظٹظˆظ…ظٹ ط¥ظ„ظ‰ ${parsed} ظ†ظ‚ط·ط©`,
        beforeSummary: `ط§ظ„ط­ط¯ ط§ظ„ط³ط§ط¨ظ‚: ${u.dailyCreditsLimit ?? globalSettings.defaultDailyCredits}`,
        afterSummary: `ط§ظ„ط­ط¯ ط§ظ„ط¬ط¯ظٹط¯: ${parsed}`,
      }
    );
    if (ok) showToast(`طھظ… ط­ظپط¸ ط§ظ„ط­ط¯ ط§ظ„ظٹظˆظ…ظٹ (${parsed}) ظ„ظ€ ${u.displayName}.`);
  };

  const handleResetTodayUsage = async (u: UserProfileRecord) => {
    const ok = await handleUpdateUser(
      u.uid,
      { dailyCreditsUsed: 0, lastCreditDate: todayIso() },
      {
        action: 'credits_update',
        summary: 'طھطµظپظٹط± ط§ط³طھط®ط¯ط§ظ… ط§ظ„ظٹظˆظ… ط¨ط§ظ„ظƒط§ظ…ظ„',
        beforeSummary: `ظ…ط³طھط®ط¯ظ… ط§ظ„ظٹظˆظ…: ${u.dailyCreditsUsed || 0}`,
        afterSummary: 'ظ…ط³طھط®ط¯ظ… ط§ظ„ظٹظˆظ…: 0',
      }
    );
    if (ok) showToast(`طھظ… طھطµظپظٹط± ط§ط³طھط®ط¯ط§ظ… ط§ظ„ظٹظˆظ… ظ„ظ€ ${u.displayName}.`);
  };

  // Feature 1: Open & Save Full Edit Modal
  const openEditModal = (u: UserProfileRecord) => {
    setEditingUser(u);
    setEditDraft(makeEditDraft(u, globalSettings.defaultDailyCredits));
    if (!userEmails[u.uid]) {
      void fetchPrivateEmail(u.uid);
    }
  };

  const handleSaveFullEdit = async () => {
    if (!editingUser || !editDraft || !isAdmin) return;
    const cleanedUsername = editDraft.username.trim().toLowerCase();
    if (cleanedUsername && !/^[a-z0-9_.-]{3,40}$/.test(cleanedUsername)) {
      setSaveError('ط§ط³ظ… ط§ظ„ظ…ط³طھط®ط¯ظ… ظٹط¬ط¨ ط£ظ† ظٹظƒظˆظ† 3â€“40 ط­ط±ظپط§ظ‹ ط¥ظ†ط¬ظ„ظٹط²ظٹط§ظ‹ طµط؛ظٹط±ط§ظ‹ ط£ظˆ ط£ط±ظ‚ط§ظ…ط§ظ‹ ط£ظˆ (_ . -).');
      return;
    }

    setSavingEdit(true);
    setSaveError(null);
    try {
      const prevUsername = (editingUser.username || '').trim().toLowerCase();
      if (cleanedUsername !== prevUsername) {
        if (cleanedUsername) {
          const unameRef = doc(db, 'usernames', cleanedUsername);
          const unameSnap = await getDoc(unameRef);
          if (unameSnap.exists() && unameSnap.data().uid !== editingUser.uid) {
            setSaveError(`ط§ط³ظ… ط§ظ„ظ…ط³طھط®ط¯ظ… @${cleanedUsername} ظ…ط­ط¬ظˆط² ط¨ط§ظ„ظپط¹ظ„ ظ„ظ…ط³طھط®ط¯ظ… ط¢ط®ط±.`);
            setSavingEdit(false);
            return;
          }
          const email = userEmails[editingUser.uid] || (await fetchPrivateEmail(editingUser.uid));
          if (email) {
            await setDoc(unameRef, {
              uid: editingUser.uid,
              email: email.slice(0, 160),
              createdAt: serverTimestamp(),
            });
          }
        }
        if (prevUsername && prevUsername.length >= 3) {
          await deleteDoc(doc(db, 'usernames', prevUsername)).catch(() => undefined);
        }
      }

      const patch: Partial<UserProfileRecord> = {
        displayName: editDraft.displayName.trim().slice(0, 80) || 'ظ…ط³طھط®ط¯ظ…',
        username: cleanedUsername,
        robotName: editDraft.robotName.trim().slice(0, 40) || 'ط³ط¹ط¯ظˆظ†',
        voice: editDraft.voice,
        accessory: editDraft.accessory,
        userSystemPrompt: editDraft.userSystemPrompt.slice(0, 2000),
        plan: editDraft.plan,
        planExpiresAt: editDraft.planExpiresAt.trim().slice(0, 32),
        dailyCreditsLimit: Math.max(
          0,
          Math.min(100000, Math.round(Number(editDraft.dailyCreditsLimit) || 0))
        ),
        dailyCreditsUsed: Math.max(
          0,
          Math.min(100000, Math.round(Number(editDraft.dailyCreditsUsed) || 0))
        ),
        bonusCredits: Math.max(
          0,
          Math.min(1000000, Math.round(Number(editDraft.bonusCredits) || 0))
        ),
        isBanned: editDraft.isBanned,
        banReason: editDraft.banReason.trim().slice(0, 300),
        bannedUntil: editDraft.bannedUntil.trim().slice(0, 32),
        adminMessage: editDraft.adminMessage.trim().slice(0, 500),
        adminNote: editDraft.adminNote.trim().slice(0, 500),
        featureFlags: { ...editDraft.featureFlags },
      };

      const ok = await handleUpdateUser(editingUser.uid, patch, {
        action: 'edit_user',
        summary: `طھط¹ط¯ظٹظ„ ط´ط§ظ…ظ„ ظ„ط¨ظٹط§ظ†ط§طھ ط§ظ„ط­ط³ط§ط¨ (${patch.displayName})`,
        beforeSummary: `ط§ظ„ط¨ط§ظ‚ط©: ${editingUser.plan} | ط­ط¯ ظٹظˆظ…ظٹ: ${editingUser.dailyCreditsLimit ?? globalSettings.defaultDailyCredits} | ط¥ط¶ط§ظپظٹ: ${editingUser.bonusCredits || 0} | ط­ط¸ط±: ${editingUser.isBanned ? 'ظ†ط¹ظ…' : 'ظ„ط§'}`,
        afterSummary: `ط§ظ„ط¨ط§ظ‚ط©: ${patch.plan}${patch.planExpiresAt ? ` (ط­طھظ‰ ${patch.planExpiresAt})` : ''} | ط­ط¯ ظٹظˆظ…ظٹ: ${patch.dailyCreditsLimit} | ط¥ط¶ط§ظپظٹ: ${patch.bonusCredits} | ط­ط¸ط±: ${patch.isBanned ? 'ظ†ط¹ظ…' : 'ظ„ط§'}`,
      });
      if (ok) {
        setLimitDrafts((prev) => ({
          ...prev,
          [editingUser.uid]: String(patch.dailyCreditsLimit),
        }));
        setEditingUser(null);
        setEditDraft(null);
        showToast('طھظ… ط­ظپط¸ ط¬ظ…ظٹط¹ طھط¹ط¯ظٹظ„ط§طھ ط§ظ„ظ…ط³طھط®ط¯ظ… ط¨ظ†ط¬ط§ط­.');
      }
    } catch (err) {
      setSaveError(
        err instanceof Error ? `طھط¹ط°ط± ط­ظپط¸ ط§ظ„طھط¹ط¯ظٹظ„ط§طھ: ${err.message}` : 'طھط¹ط°ط± ط­ظپط¸ طھط¹ط¯ظٹظ„ط§طھ ط§ظ„ظ…ط³طھط®ط¯ظ….'
      );
    } finally {
      setSavingEdit(false);
    }
  };

  // Feature 3: Quick Ban / Unban
  const handleConfirmBan = async () => {
    if (!banTarget || !isAdmin) return;
    const ok = await handleUpdateUser(
      banTarget.uid,
      {
        isBanned: true,
        banReason: banReasonDraft.trim().slice(0, 300) || 'طھظ… ط¥ظٹظ‚ط§ظپ ط§ظ„ط­ط³ط§ط¨ ط¨ظˆط§ط³ط·ط© ط§ظ„ط¥ط¯ط§ط±ط©.',
        bannedUntil: banUntilDraft.trim().slice(0, 32),
      },
      {
        action: 'ban_user',
        summary: banUntilDraft
          ? `ط­ط¸ط± ظ…ط¤ظ‚طھ ط­طھظ‰ ${banUntilDraft}: ${banReasonDraft || 'ط¨ط¯ظˆظ† ط³ط¨ط¨'}`
          : `ط­ط¸ط± ط¯ط§ط¦ظ…: ${banReasonDraft || 'ط¨ط¯ظˆظ† ط³ط¨ط¨'}`,
      }
    );
    if (ok) {
      showToast(`طھظ… ط­ط¸ط± ط­ط³ط§ط¨ ${banTarget.displayName}.`);
      setBanTarget(null);
      setBanReasonDraft('');
      setBanUntilDraft('');
    }
  };

  const handleUnban = async (u: UserProfileRecord) => {
    const ok = await handleUpdateUser(
      u.uid,
      { isBanned: false, banReason: '', bannedUntil: '' },
      { action: 'unban_user', summary: 'ظپظƒ ط§ظ„ط­ط¸ط± ظˆطھظپط¹ظٹظ„ ط§ظ„ط­ط³ط§ط¨ ظ…ط¬ط¯ط¯ط§ظ‹' }
    );
    if (ok) showToast(`طھظ… ظپظƒ ط§ظ„ط­ط¸ط± ط¹ظ† ${u.displayName}.`);
  };

  // Feature 9: Quick Personal Admin Message
  const handleSendAdminMessage = async (clear = false) => {
    if (!messageTarget || !isAdmin) return;
    const nextMsg = clear ? '' : messageDraft.trim().slice(0, 500);
    const ok = await handleUpdateUser(
      messageTarget.uid,
      { adminMessage: nextMsg },
      {
        action: 'message_user',
        summary: clear ? 'ظ…ط³ط­ ط±ط³ط§ظ„ط© ط§ظ„طھظ†ط¨ظٹظ‡ ط§ظ„ط´ط®طµظٹط©' : `ط¥ط±ط³ط§ظ„ طھظ†ط¨ظٹظ‡ ط´ط®طµظٹ: ${nextMsg}`,
      }
    );
    if (ok) {
      showToast(clear ? 'طھظ… ظ…ط³ط­ ط§ظ„طھظ†ط¨ظٹظ‡.' : `طھظ… ط¥ط±ط³ط§ظ„ ط§ظ„ط±ط³ط§ظ„ط© ط¥ظ„ظ‰ ${messageTarget.displayName}.`);
      setMessageTarget(null);
      setMessageDraft('');
    }
  };

  // Feature 2: Cascade Delete User from Firestore
  const handleCascadeDeleteUser = async () => {
    if (!deleteTarget || !isAdmin) return;
    if (deleteTarget.role === 'admin' || deleteTarget.uid === auth.currentUser?.uid) {
      setSaveError('ظ„ط§ ظٹظ…ظƒظ† ط­ط°ظپ ط­ط³ط§ط¨ ط§ظ„ظ…ط¯ظٹط± ط§ظ„ط±ط¦ظٹط³ظٹ.');
      return;
    }
    const uid = deleteTarget.uid;
    setDeletingUid(uid);
    setDeleteProgress('ط¬ط§ط±ظٹ ط­ط°ظپ ط§ظ„ظ…ط­ط§ط¯ط«ط§طھ ظˆط§ظ„ط±ط³ط§ط¦ظ„...');
    let deletedCount = 0;

    const deleteDocsBatched = async (refs: Array<ReturnType<typeof doc>>) => {
      for (let i = 0; i < refs.length; i += 400) {
        const batch = writeBatch(db);
        for (const r of refs.slice(i, i + 400)) {
          batch.delete(r);
        }
        await batch.commit();
        deletedCount += Math.min(400, refs.length - i);
      }
    };

    try {
      // 1. Delete conversations and nested messages
      const convSnap = await getDocs(collection(db, 'users', uid, 'conversations'));
      const convRefs: Array<ReturnType<typeof doc>> = [];
      for (const convDoc of convSnap.docs) {
        const msgSnap = await getDocs(
          collection(db, 'users', uid, 'conversations', convDoc.id, 'messages')
        );
        const msgRefs = msgSnap.docs.map((m) =>
          doc(db, 'users', uid, 'conversations', convDoc.id, 'messages', m.id)
        );
        await deleteDocsBatched(msgRefs);
        convRefs.push(doc(db, 'users', uid, 'conversations', convDoc.id));
      }
      await deleteDocsBatched(convRefs);

      // 2. Delete memories
      setDeleteProgress('ط¬ط§ط±ظٹ ط­ط°ظپ ط§ظ„ط°ط§ظƒط±ط© ظˆط³ط¬ظ„ط§طھ ط§ظ„ط­ط±ط§ط³ط©...');
      const memSnap = await getDocs(collection(db, 'users', uid, 'memories'));
      await deleteDocsBatched(memSnap.docs.map((m) => doc(db, 'users', uid, 'memories', m.id)));

      // 3. Delete guardLogs
      const guardSnap = await getDocs(collection(db, 'users', uid, 'guardLogs'));
      await deleteDocsBatched(guardSnap.docs.map((g) => doc(db, 'users', uid, 'guardLogs', g.id)));

      // 4. Delete private docs
      const privSnap = await getDocs(collection(db, 'users', uid, 'private'));
      await deleteDocsBatched(privSnap.docs.map((p) => doc(db, 'users', uid, 'private', p.id)));

      // 5. Delete username reservation
      if (deleteTarget.username && deleteTarget.username.length >= 3) {
        await deleteDoc(doc(db, 'usernames', deleteTarget.username.toLowerCase())).catch(
          () => undefined
        );
      }

      // 6. Delete main user doc
      setDeleteProgress('ط¬ط§ط±ظٹ ط­ط°ظپ ظ…ظ„ظپ ط§ظ„ظ…ط³طھط®ط¯ظ… ط§ظ„ط±ط¦ظٹط³ظٹ...');
      await deleteDoc(doc(db, 'users', uid));

      await writeAuditLog({
        action: 'delete_user',
        targetUid: uid,
        targetName: deleteTarget.displayName || 'ظ…ط³طھط®ط¯ظ…',
        summary: `ط­ط°ظپ ط§ظ„ظ…ط³طھط®ط¯ظ… ظˆظ…ط³ط­ ${deletedCount} ظ…ط³طھظ†ط¯ ظ…ط±طھط¨ط· ظ…ظ† Firestore`,
      });

      setUsers((prev) => prev.filter((u) => u.uid !== uid));
      setSelectedUids((prev) => prev.filter((id) => id !== uid));
      setDeleteTarget(null);
      setDeleteConfirmText('');
      showToast(`طھظ… ط­ط°ظپ ${deleteTarget.displayName} ظˆظƒظ„ ط¨ظٹط§ظ†ط§طھظ‡ ظ…ظ† ظ‚ط§ط¹ط¯ط© ط§ظ„ط¨ظٹط§ظ†ط§طھ.`);
    } catch (err) {
      setSaveError(
        err instanceof Error ? `طھط¹ط°ط± ط­ط°ظپ ط§ظ„ظ…ط³طھط®ط¯ظ…: ${err.message}` : 'طھط¹ط°ط± ط­ط°ظپ ط§ظ„ظ…ط³طھط®ط¯ظ….'
      );
    } finally {
      setDeletingUid(null);
      setDeleteProgress('');
    }
  };

  // Feature 4 & 5: User Data Inspector
  const openInspector = async (u: UserProfileRecord, tab: InspectorTab = 'info') => {
    setInspectTarget(u);
    setInspectorTab(tab);
    setSelectedConvId(null);
    setInspectorMsgs([]);
    setInspectorLoading(true);
    try {
      const [, memSnap, convSnap, guardSnap] = await Promise.all([
        fetchPrivateEmail(u.uid),
        getDocs(query(collection(db, 'users', u.uid, 'memories'), limit(60))),
        getDocs(query(collection(db, 'users', u.uid, 'conversations'), limit(40))),
        getDocs(query(collection(db, 'users', u.uid, 'guardLogs'), limit(40))),
      ]);
      setInspectorMemories(
        memSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<InspectorMemoryItem, 'id'>) }))
      );
      setInspectorConvs(
        convSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<InspectorConvItem, 'id'>) }))
      );
      setInspectorGuard(
        guardSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<InspectorGuardItem, 'id'>) }))
      );
    } catch (err) {
      setSaveError(
        err instanceof Error ? `طھط¹ط°ط± ط¬ظ„ط¨ ط¨ظٹط§ظ†ط§طھ ط§ظ„ظ…ط³طھط®ط¯ظ…: ${err.message}` : 'طھط¹ط°ط± ط¬ظ„ط¨ ط¨ظٹط§ظ†ط§طھ ط§ظ„ظ…ط³طھط®ط¯ظ….'
      );
    } finally {
      setInspectorLoading(false);
    }
  };

  const loadConvMessages = async (uid: string, convId: string) => {
    setSelectedConvId(convId);
    setInspectorLoading(true);
    try {
      const msgSnap = await getDocs(
        query(collection(db, 'users', uid, 'conversations', convId, 'messages'), limit(80))
      );
      const list = msgSnap.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<InspectorMsgItem, 'id'>),
      }));
      list.sort((a, b) => getTimestampMs(a.createdAt) - getTimestampMs(b.createdAt));
      setInspectorMsgs(list);
    } catch (err) {
      setSaveError(
        err instanceof Error ? `طھط¹ط°ط± طھط­ظ…ظٹظ„ ط±ط³ط§ط¦ظ„ ط§ظ„ظ…ط­ط§ط¯ط«ط©: ${err.message}` : 'طھط¹ط°ط± طھط­ظ…ظٹظ„ ط§ظ„ط±ط³ط§ط¦ظ„.'
      );
    } finally {
      setInspectorLoading(false);
    }
  };

  const handleDeleteInspectorItem = async (
    kind: 'memory' | 'conv' | 'msg' | 'guard' | 'all_memories' | 'all_guard',
    itemId?: string
  ) => {
    if (!inspectTarget || !isAdmin) return;
    const uid = inspectTarget.uid;
    try {
      if (kind === 'memory' && itemId) {
        await deleteDoc(doc(db, 'users', uid, 'memories', itemId));
        setInspectorMemories((prev) => prev.filter((m) => m.id !== itemId));
      } else if (kind === 'all_memories') {
        for (let i = 0; i < inspectorMemories.length; i += 400) {
          const batch = writeBatch(db);
          inspectorMemories.slice(i, i + 400).forEach((m) => {
            batch.delete(doc(db, 'users', uid, 'memories', m.id));
          });
          await batch.commit();
        }
        setInspectorMemories([]);
      } else if (kind === 'conv' && itemId) {
        const msgSnap = await getDocs(
          collection(db, 'users', uid, 'conversations', itemId, 'messages')
        );
        for (let i = 0; i < msgSnap.docs.length; i += 400) {
          const batch = writeBatch(db);
          msgSnap.docs.slice(i, i + 400).forEach((m) => {
            batch.delete(doc(db, 'users', uid, 'conversations', itemId, 'messages', m.id));
          });
          await batch.commit();
        }
        await deleteDoc(doc(db, 'users', uid, 'conversations', itemId));
        setInspectorConvs((prev) => prev.filter((c) => c.id !== itemId));
        if (selectedConvId === itemId) {
          setSelectedConvId(null);
          setInspectorMsgs([]);
        }
      } else if (kind === 'msg' && itemId && selectedConvId) {
        await deleteDoc(doc(db, 'users', uid, 'conversations', selectedConvId, 'messages', itemId));
        setInspectorMsgs((prev) => prev.filter((m) => m.id !== itemId));
      } else if (kind === 'guard' && itemId) {
        await deleteDoc(doc(db, 'users', uid, 'guardLogs', itemId));
        setInspectorGuard((prev) => prev.filter((g) => g.id !== itemId));
      } else if (kind === 'all_guard') {
        for (let i = 0; i < inspectorGuard.length; i += 400) {
          const batch = writeBatch(db);
          inspectorGuard.slice(i, i + 400).forEach((g) => {
            batch.delete(doc(db, 'users', uid, 'guardLogs', g.id));
          });
          await batch.commit();
        }
        setInspectorGuard([]);
      }
      await writeAuditLog({
        action: 'data_cleanup',
        targetUid: uid,
        targetName: inspectTarget.displayName || 'ظ…ط³طھط®ط¯ظ…',
        summary: `طھظ†ط¸ظٹظپ ط¨ظٹط§ظ†ط§طھ (${kind}${itemId ? `: ${itemId.slice(0, 12)}` : ''})`,
      });
      showToast('طھظ… ط§ظ„ط­ط°ظپ ط¨ظ†ط¬ط§ط­.');
    } catch (err) {
      setSaveError(err instanceof Error ? `طھط¹ط°ط± ط§ظ„ط­ط°ظپ: ${err.message}` : 'طھط¹ط°ط± طھظ†ظپظٹط° ط§ظ„ط­ط°ظپ.');
    }
  };

  // Feature 6: Export CSV / JSON
  const handleExportUsers = (format: 'csv' | 'json') => {
    const rows = filteredUsers.map((u) => {
      const s = getEffectiveRemaining(u, globalSettings.defaultDailyCredits);
      return {
        uid: u.uid,
        displayName: u.displayName || '',
        username: u.username || '',
        email: userEmails[u.uid] || '',
        role: u.role,
        plan: u.plan || 'free',
        planExpiresAt: u.planExpiresAt || '',
        isBanned: isUserCurrentlyBanned(u),
        banReason: u.banReason || '',
        bannedUntil: u.bannedUntil || '',
        dailyLimit: s.limit,
        dailyUsed: s.used,
        bonusCredits: s.bonus,
        remainingCredits: u.role === 'admin' ? 'unlimited' : s.remaining,
        robotName: u.robotName || '',
        voice: u.voice || '',
        accessory: u.accessory || '',
        adminNote: u.adminNote || '',
        createdAt: formatCreatedAt(u.createdAt),
      };
    });
    if (format === 'json') {
      downloadTextFile(
        `saadoun-users-${todayIso()}.json`,
        JSON.stringify(rows, null, 2),
        'application/json;charset=utf-8'
      );
      showToast(`طھظ… طھطµط¯ظٹط± ${rows.length} ظ…ط³طھط®ط¯ظ… ط¨طµظٹط؛ط© JSON.`);
      return;
    }
    const headers = Object.keys(rows[0] || { uid: '', displayName: '' });
    const csvLines = [
      headers.map(csvSafeCell).join(','),
      ...rows.map((r) => headers.map((h) => csvSafeCell((r as Record<string, unknown>)[h])).join(',')),
    ];
    downloadTextFile(
      `saadoun-users-${todayIso()}.csv`,
      '\uFEFF' + csvLines.join('\n'),
      'text/csv;charset=utf-8'
    );
    showToast(`طھظ… طھطµط¯ظٹط± ${rows.length} ظ…ط³طھط®ط¯ظ… ط¨طµظٹط؛ط© CSV.`);
  };

  // Feature 7: Bulk Actions
  const toggleSelectUid = (uid: string) => {
    setSelectedUids((prev) =>
      prev.includes(uid) ? prev.filter((id) => id !== uid) : [...prev, uid]
    );
  };

  const toggleSelectAllVisible = () => {
    const visibleIds = filteredUsers.map((u) => u.uid);
    const allSelected = visibleIds.length > 0 && visibleIds.every((id) => selectedUids.includes(id));
    if (allSelected) {
      setSelectedUids((prev) => prev.filter((id) => !visibleIds.includes(id)));
    } else {
      setSelectedUids(Array.from(new Set([...selectedUids, ...visibleIds])));
    }
  };

  const runBulkAction = async (
    kind: 'bonus' | 'reset' | 'plan' | 'ban' | 'unban'
  ) => {
    if (!isAdmin || selectedUids.length === 0) return;
    setBulkBusy(true);
    setSaveError(null);
    let okCount = 0;
    const bonusNum = Math.max(1, Math.min(100000, Math.round(Number(bulkBonusAmount) || 0)));
    try {
      for (const uid of selectedUids) {
        const u = users.find((x) => x.uid === uid);
        if (!u) continue;
        if (kind === 'ban' && (u.role === 'admin' || u.uid === auth.currentUser?.uid)) continue;

        let patch: Partial<UserProfileRecord> = {};
        if (kind === 'bonus') {
          patch = {
            bonusCredits: Math.min(1000000, Math.round(Number(u.bonusCredits || 0) + bonusNum)),
          };
        } else if (kind === 'reset') {
          patch = { dailyCreditsUsed: 0, lastCreditDate: todayIso() };
        } else if (kind === 'plan') {
          patch = { plan: bulkPlan };
        } else if (kind === 'ban') {
          patch = {
            isBanned: true,
            banReason: bulkBanReason.trim().slice(0, 300) || 'ط¥ظٹظ‚ط§ظپ ط¬ظ…ط§ط¹ظٹ ط¨ظˆط§ط³ط·ط© ط§ظ„ط¥ط¯ط§ط±ط©.',
          };
        } else if (kind === 'unban') {
          patch = { isBanned: false, banReason: '', bannedUntil: '' };
        }
        await updateDoc(doc(db, 'users', uid), {
          ...patch,
          updatedAt: serverTimestamp(),
        });
        setUsers((prev) => prev.map((x) => (x.uid === uid ? { ...x, ...patch } : x)));
        okCount += 1;
      }

      const labelMap: Record<typeof kind, string> = {
        bonus: `ظ…ظ†ط­ +${bonusNum} ظ†ظ‚ط·ط©`,
        reset: 'طھطµظپظٹط± ط§ط³طھط®ط¯ط§ظ… ط§ظ„ظٹظˆظ…',
        plan: `طھط؛ظٹظٹط± ط§ظ„ط¨ط§ظ‚ط© ط¥ظ„ظ‰ ${bulkPlan}`,
        ban: 'ط­ط¸ط± ط¬ظ…ط§ط¹ظٹ',
        unban: 'ظپظƒ ط§ظ„ط­ط¸ط± ط§ظ„ط¬ظ…ط§ط¹ظٹ',
      };
      await writeAuditLog({
        action: 'bulk_action',
        targetUid: 'bulk',
        targetName: `${okCount} ظ…ط³طھط®ط¯ظ…`,
        summary: `${labelMap[kind]} ظ„ط¹ط¯ط¯ ${okCount} ظ…ط³طھط®ط¯ظ…`,
      });
      showToast(`طھظ… طھظ†ظپظٹط° (${labelMap[kind]}) ط¹ظ„ظ‰ ${okCount} ظ…ط³طھط®ط¯ظ….`);
      setSelectedUids([]);
      setBulkBanReason('');
    } catch (err) {
      setSaveError(
        err instanceof Error ? `ظپط´ظ„ ط§ظ„ط¥ط¬ط±ط§ط، ط§ظ„ط¬ظ…ط§ط¹ظٹ: ${err.message}` : 'طھط¹ط°ط± طھظ†ظپظٹط° ط§ظ„ط¥ط¬ط±ط§ط، ط§ظ„ط¬ظ…ط§ط¹ظٹ.'
      );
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
        const uData = userSnap.data() as UserProfileRecord;
        const nextBonus = Math.min(
          1000000,
          Math.round(Number(uData.bonusCredits || 0) + Number(req.creditsToAdd || 0))
        );
        const targetPlan: UserProfileRecord['plan'] = req.planId.toLowerCase().includes('founder')
          ? 'founder'
          : req.planId.toLowerCase().includes('free')
            ? uData.plan || 'free'
            : 'pro';
        const userPatch: Record<string, unknown> = {
          bonusCredits: nextBonus,
          plan: targetPlan,
          updatedAt: serverTimestamp(),
        };
        if (typeof req.newDailyLimit === 'number' && req.newDailyLimit > 0) {
          userPatch.dailyCreditsLimit = Math.max(
            Number(uData.dailyCreditsLimit || 0),
            Math.round(req.newDailyLimit)
          );
        }
        await updateDoc(userRef, userPatch);
        setUsers((prev) =>
          prev.map((u) =>
            u.uid === req.ownerId
              ? {
                  ...u,
                  bonusCredits: nextBonus,
                  plan: targetPlan,
                  dailyCreditsLimit:
                    typeof userPatch.dailyCreditsLimit === 'number'
                      ? (userPatch.dailyCreditsLimit as number)
                      : u.dailyCreditsLimit,
                }
              : u
          )
        );
        await writeAuditLog({
          action: 'credits_update',
          targetUid: req.ownerId,
          targetName: req.userDisplayName,
          summary: `ظ‚ط¨ظˆظ„ ط·ظ„ط¨ ط´ط­ظ† ${req.planName} (+${req.creditsToAdd} ظ†ظ‚ط·ط©)`,
        });
      }

      const noteText = (adminNotes[req.id] || 'طھظ… طھط£ظƒظٹط¯ ط§ظ„طھط­ظˆظٹظ„ ظˆطھظپط¹ظٹظ„ ط§ظ„ط¨ط§ظ‚ط© ط¨ظ†ط¬ط§ط­').slice(0, 400);
      await updateDoc(doc(db, 'rechargeRequests', req.id), {
        status: 'approved',
        adminNote: noteText,
        updatedAt: serverTimestamp(),
      });
      setRequests((prev) =>
        prev.map((r) => (r.id === req.id ? { ...r, status: 'approved', adminNote: noteText } : r))
      );
      showToast('طھظ… ظ‚ط¨ظˆظ„ ط§ظ„ط·ظ„ط¨ ظˆطھظپط¹ظٹظ„ ط§ظ„ط±طµظٹط¯ ظˆط§ظ„ط¨ط§ظ‚ط©.');
    } catch (err) {
      setSaveError(err instanceof Error ? `طھط¹ط°ط± ظ‚ط¨ظˆظ„ ط§ظ„ط·ظ„ط¨: ${err.message}` : 'طھط¹ط°ط± ظ‚ط¨ظˆظ„ ط·ظ„ط¨ ط§ظ„ط´ط­ظ†.');
    } finally {
      setReviewingId(null);
    }
  };

  const handleRejectRequest = async (req: RechargeRequestRecord) => {
    if (!isAdmin || req.status !== 'pending') return;
    setReviewingId(req.id);
    try {
      const noteText = (
        adminNotes[req.id] || 'ظ„ظ… ظٹطھظ… طھط£ظƒظٹط¯ ظˆطµظˆظ„ ط§ظ„طھط­ظˆظٹظ„طŒ ط¨ط±ط¬ط§ط، ط§ظ„طھظˆط§طµظ„ ط£ظˆ ط¥ط¹ط§ط¯ط© ط§ظ„ط¥ط±ط³ط§ظ„'
      ).slice(0, 400);
      await updateDoc(doc(db, 'rechargeRequests', req.id), {
        status: 'rejected',
        adminNote: noteText,
        updatedAt: serverTimestamp(),
      });
      setRequests((prev) =>
        prev.map((r) => (r.id === req.id ? { ...r, status: 'rejected', adminNote: noteText } : r))
      );
      showToast('طھظ… ط±ظپط¶ ط§ظ„ط·ظ„ط¨.');
    } catch (err) {
      setSaveError(err instanceof Error ? `طھط¹ط°ط± ط±ظپط¶ ط§ظ„ط·ظ„ط¨: ${err.message}` : 'طھط¹ط°ط± ط±ظپط¶ ط·ظ„ط¨ ط§ظ„ط´ط­ظ†.');
    } finally {
      setReviewingId(null);
    }
  };

  const addPlan = () => {
    const idx = draft.plans.length + 1;
    setDraft((prev) => ({
      ...prev,
      plans: [
        ...prev.plans,
        {
          id: `plan_${Date.now()}`,
          name: `ط®ط·ط© ط¬ط¯ظٹط¯ط© ${idx}`,
          priceEgp: 100,
          credits: 200,
          dailyLimit: 50,
          description: 'ظˆطµظپ ظ…ط®طھطµط± ظ„ظ…ظ…ظٹط²ط§طھ ط§ظ„ط¨ط§ظ‚ط©',
        },
      ],
    }));
  };

  const updatePlan = (idx: number, patch: Partial<PricingPlan>) => {
    setDraft((prev) => ({
      ...prev,
      plans: prev.plans.map((p, i) => (i === idx ? { ...p, ...patch } : p)),
    }));
  };

  const removePlan = (idx: number) => {
    setDraft((prev) => ({
      ...prev,
      plans: prev.plans.filter((_, i) => i !== idx),
    }));
  };

  if (!isSignedIn || !isAdmin) {
    return (
      <div className="glass-panel rounded-3xl p-8 text-center max-w-lg mx-auto my-8">
        <Shield className="w-10 h-10 text-sky-300 mx-auto mb-3" />
        <h2 className="text-lg font-bold text-slate-100 mb-2">ظ„ظˆط­ط© ط§ظ„طھط­ظƒظ… ظˆط§ظ„ط¥ط¯ط§ط±ط©</h2>
        <p className="text-sm text-slate-300 leading-relaxed mb-6">
          ظ‡ط°ظ‡ ط§ظ„ظ„ظˆط­ط© ظ…ط®طµطµط© ظ„ظ…ط¯ظٹط± ط§ظ„ظ†ط¸ط§ظ… (ط§ظ„ظ…ظ‡ظ†ط¯ط³ ط£ط­ظ…ط¯ ط±ظ…ط¶ط§ظ† ظ‡ظ…ط§ظ…) ظپظ‚ط· ظ„ط¥ط¯ط§ط±ط© ط§ظ„ط¨ط±ظˆظ…ط¨طھ ط§ظ„ط¹ط§ظ… ظˆط§ظ„ط®ط·ط· ظˆط§ظ„ط£ط±طµط¯ط© ظˆط·ظ„ط¨ط§طھ ط´ط­ظ† ظپظˆط¯ط§ظپظˆظ† ظƒط§ط´.
        </p>
        {!isSignedIn ? (
          <button
            type="button"
            onClick={onSignIn}
            className="rounded-2xl bg-sky-400 text-slate-950 font-bold px-6 py-3 text-sm hover:bg-sky-300 transition-colors min-h-[46px]"
          >
            طھط³ط¬ظٹظ„ ط§ظ„ط¯ط®ظˆظ„
          </button>
        ) : (
          <p className="text-xs text-amber-300">ط­ط³ط§ط¨ظƒ ط§ظ„ط­ط§ظ„ظٹ ظ„ظٹط³ ظ„ط¯ظٹظ‡ طµظ„ط§ط­ظٹط§طھ ط¥ط¯ط§ط±ط© ط§ظ„ظ†ط¸ط§ظ….</p>
        )}
      </div>
    );
  }

  const tabs: Array<{ id: AdminSection; label: string; icon: typeof Sparkles; badge?: number }> = [
    { id: 'ai', label: 'ط§ظ„ظ…ط³ط§ط¹ط¯ ط§ظ„طµظˆطھظٹ ظ„ظ„طھط¹ط¯ظٹظ„ط§طھ', icon: Wand2 },
    { id: 'general', label: 'ط§ظ„ط¨ط±ظˆظ…ط¨طھ ظˆط§ظ„ط¥ط¹ط¯ط§ط¯ط§طھ', icon: Sparkles },
    { id: 'plans', label: 'ط§ظ„ط®ط·ط· ظˆظپظˆط¯ط§ظپظˆظ† ظƒط§ط´', icon: CreditCard },
    { id: 'users', label: 'ط§ظ„ظ…ط³طھط®ط¯ظ…ظˆظ† ظˆط§ظ„طھط­ظƒظ… ط§ظ„ظƒط§ظ…ظ„', icon: Users, badge: users.length || undefined },
    { id: 'requests', label: 'ط·ظ„ط¨ط§طھ ط§ظ„ط´ط­ظ†', icon: Receipt, badge: pendingCount || undefined },
    { id: 'audit', label: 'ط³ط¬ظ„ ط§ظ„ط±ظ‚ط§ط¨ط©', icon: ScrollText, badge: auditLogs.length || undefined },
  ];

  const visibleIds = filteredUsers.map((u) => u.uid);
  const allVisibleSelected =
    visibleIds.length > 0 && visibleIds.every((id) => selectedUids.includes(id));

  return (
    <div className="space-y-4">
      {/* Toast Notification */}
      {toastMsg && (
        <div className="fixed bottom-20 left-1/2 -translate-x-1/2 z-[150] rounded-2xl bg-emerald-500 text-slate-950 font-bold text-xs px-5 py-3 shadow-2xl flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{toastMsg}</span>
        </div>
      )}

      {/* Prominent Admin-Only AI Voice Launcher */}
      <div className="glass-panel rounded-3xl p-4 sm:p-5 border border-sky-400/25 bg-gradient-to-l from-sky-500/15 via-slate-900/40 to-emerald-500/10 flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1 min-w-0">
          <div className="flex items-center gap-2 text-sm sm:text-base font-extrabold text-slate-100">
            <Wand2 className="w-5 h-5 text-sky-300 shrink-0" />
            <span>ط§ظ„ط°ظƒط§ط، ط§ظ„ط§طµط·ظ†ط§ط¹ظٹ ط§ظ„طµظˆطھظٹ ظ„ط¥ط¯ط§ط±ط© ط§ظ„ظ…ظˆظ‚ط¹ (ظ„ظ„ظ…ط¯ظٹط± ظپظ‚ط·)</span>
          </div>
          <p className="text-xs text-slate-300 leading-relaxed">
            ط§ط´ط±ط­ ط§ظ„طھط¹ط¯ظٹظ„ ط£ظˆ ط§ظ„ط®ط·ط£ ط¨ط§ظ„طµظˆطھ ط£ظˆ ط§ظ„ظƒطھط§ط¨ط©طŒ ظˆطھط§ط¨ط¹ ط´ط§ط´ط© ط§ظ„طھظپظƒظٹط± ظˆط§ظ„ظپط­طµ ظˆظ…ط§ طھظ… ط¥ظ†ط¬ط§ط²ظ‡ ط£ظˆ ظ…ط§ ظٹطھط·ظ„ط¨ طھط¹ط¯ظٹظ„ ظƒظˆط¯ ظ…طµط¯ط±ظٹ.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setSection('ai')}
          className={`flex items-center gap-2 rounded-2xl px-5 py-3 text-xs sm:text-sm font-extrabold transition-colors min-h-[46px] shrink-0 ${
            section === 'ai'
              ? 'bg-emerald-400 text-slate-950'
              : 'bg-sky-400 text-slate-950 hover:bg-sky-300'
          }`}
        >
          <Wand2 className="w-4 h-4" />
          <span>{section === 'ai' ? 'ط´ط§ط´ط© ط§ظ„ظ…ط¯ظٹط± ط§ظ„ط°ظƒظٹ ظ…ظپطھظˆط­ط©' : 'ظپطھط­ ط§ظ„ظ…ط³ط§ط¹ط¯ ط§ظ„طµظˆطھظٹ ط§ظ„ط¢ظ†'}</span>
        </button>
      </div>

      {/* Sub-navigation */}
      <div className="glass-panel rounded-2xl p-2 flex flex-wrap gap-2">
        {tabs.map((t) => {
          const Icon = t.icon;
          const active = section === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setSection(t.id)}
              className={`flex items-center gap-2 rounded-xl px-4 py-2.5 text-xs font-bold transition-colors min-h-[40px] ${
                active
                  ? 'bg-sky-400 text-slate-950'
                  : 'text-slate-300 hover:bg-white/[0.06] hover:text-white'
              }`}
            >
              <Icon className="w-4 h-4 shrink-0" />
              <span>{t.label}</span>
              {typeof t.badge === 'number' && t.badge > 0 && (
                <span
                  className={`px-1.5 py-0.5 rounded-full text-[10px] font-extrabold tabular-nums ${
                    t.id === 'requests' && pendingCount > 0
                      ? active
                        ? 'bg-slate-950 text-amber-300'
                        : 'bg-amber-400 text-slate-950'
                      : active
                        ? 'bg-slate-950/20 text-slate-950'
                        : 'bg-white/10 text-slate-200'
                  }`}
                >
                  {t.badge}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {saveError && (
        <div className="flex items-center justify-between gap-3 text-xs text-red-200 bg-red-500/15 border border-red-400/30 rounded-2xl px-4 py-3">
          <span>{saveError}</span>
          <button
            type="button"
            onClick={() => setSaveError(null)}
            className="text-red-300 hover:text-white p-1"
            aria-label="ط¥ط®ظپط§ط، ط±ط³ط§ظ„ط© ط§ظ„ط®ط·ط£"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* SECTION 0: Admin-Only AI Voice Site Editor */}
      {section === 'ai' && (
        <AdminAIVoiceEditor
          isAdmin={isAdmin}
          globalSettings={globalSettings}
          onSaveGlobalSettings={handleAiSave}
        />
      )}

      {/* SECTION 1: Global Prompt & System Settings */}
      {section === 'general' && (
        <div className="glass-panel rounded-3xl p-5 sm:p-6 space-y-5 max-w-4xl">
          <div>
            <h2 className="text-base font-bold text-slate-100">طھط®طµظٹطµ ط§ظ„ط°ظƒط§ط، ط§ظ„ط§طµط·ظ†ط§ط¹ظٹ ط§ظ„ط¹ط§ظ… ظˆط¥ط¹ط¯ط§ط¯ط§طھ ط§ظ„ظ†ط¸ط§ظ…</h2>
            <p className="text-xs text-slate-400 mt-0.5">
              ط§ظ„ط¨ط±ظˆظ…ط¨طھ ط§ظ„ط¹ط§ظ… ظٹظڈط·ط¨ظ‘ظ‚ طھظ„ظ‚ط§ط¦ظٹط§ظ‹ ط¹ظ„ظ‰ ط¬ظ…ظٹط¹ ط§ظ„ظ…ط³طھط®ط¯ظ…ظٹظ† (ظ…ط«ط§ظ„: ط¬ط¹ظ„ ط§ظ„ط°ظƒط§ط، ط§ظ„ط§طµط·ظ†ط§ط¹ظٹ ظ…طھط®طµطµط§ظ‹ ظپظٹ ط§ظ„ط¥ظ„ظƒطھط±ظˆظ†ظٹط§طھ ظ„ظ„ط¬ظ…ظٹط¹).
            </p>
          </div>

          <div className="glass-surface rounded-2xl p-4 flex items-center justify-between text-xs">
            <span className="text-slate-300">ظ…ط­ط±ظƒ Gemini ط§ظ„ط³ط­ط§ط¨ظٹ ط§ظ„ظ…ط¯ظ…ط¬</span>
            <span className={serverReady ? 'text-emerald-300 font-bold' : 'text-amber-300 font-bold'}>
              {serverReady === null ? 'ط¬ط§ط±ظٹ ط§ظ„ظپط­طµ...' : serverReady ? 'ظ…ط±ط¨ظˆط· طھظ„ظ‚ط§ط¦ظٹط§ظ‹ ط¨ط§ظ„ط¨ظٹط¦ط©' : 'ط؛ظٹط± ظ…ظ‡ظٹط£'}
            </span>
          </div>

          <div>
            <label className="block text-xs font-bold text-sky-200 mb-2">
              ط§ط³ظ… ط§ظ„ط±ظˆط¨ظˆطھ ظˆط§ظ„طھط·ط¨ظٹظ‚ ط§ظ„ط±ط³ظ…ظٹ (ظٹظڈط­ط¯ظ‘ط« ط§ظ„ظ‡ظٹط¯ط± ظˆط²ط± ط§ظ„طھط­ط¯ط« ظˆط°ط§ظƒط±ط© ط§ظ„ط°ظƒط§ط، ط§ظ„ط§طµط·ظ†ط§ط¹ظٹ ظ„ظ„ط¬ظ…ظٹط¹)
            </label>
            <input
              type="text"
              maxLength={40}
              value={draft.appName ?? 'ط³ط¹ط¯ظˆظ†'}
              onChange={(e) => setDraft({ ...draft, appName: e.target.value })}
              placeholder="ظ…ط«ط§ظ„: ط³ط¹ط¯ظˆظ† ط£ظˆ ط¨ظˆظ„طھ"
              className="w-full bg-white/[0.06] border border-white/[0.12] rounded-2xl px-4 py-2.5 text-sm text-slate-100 min-h-[44px]"
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-sky-200 mb-2">
              ط§ظ„ط¨ط±ظˆظ…ط¨طھ ط§ظ„ط¹ط§ظ… ظ„ط¬ظ…ظٹط¹ ط§ظ„ظ…ط³طھط®ط¯ظ…ظٹظ† (Global System Prompt)
            </label>
            <textarea
              rows={5}
              maxLength={4000}
              value={draft.globalSystemPrompt}
              onChange={(e) => setDraft({ ...draft, globalSystemPrompt: e.target.value })}
              placeholder="ظ…ط«ط§ظ„: ط£ظ†طھ ط§ظ„ط¢ظ† ط®ط¨ظٹط± ظ…طھط®طµطµ ظپظٹ ط§ظ„ط¥ظ„ظƒطھط±ظˆظ†ظٹط§طھ ظˆط§ظ„ط¯ظˆط§ط¦ط± ط§ظ„ظƒظ‡ط±ط¨ط§ط¦ظٹط© ظˆط§ظ„ظ…طھط­ظƒظ…ط§طھ ESP32 ظˆ Arduino. ط±ظƒظ‘ط² ط¥ط¬ط§ط¨ط§طھظƒ ط¹ظ„ظ‰ ط§ظ„ط­ظ„ظˆظ„ ط§ظ„ظ‡ظ†ط¯ط³ظٹط© ط§ظ„ط¹ظ…ظ„ظٹط© ط§ظ„ط¯ظ‚ظٹظ‚ط© ظ…ط¹ ط§ظ„ظ‚ظٹظ… ظˆط§ظ„ظ…ظƒظˆظ†ط§طھ..."
              className="w-full bg-white/[0.05] border border-white/[0.12] rounded-2xl px-4 py-3 text-sm text-slate-100 placeholder:text-slate-500 leading-relaxed focus:outline-none focus:border-sky-400/50"
            />
            <div className="flex justify-between text-[11px] text-slate-400 mt-1">
              <span>ظٹظڈط¯ظ…ط¬ ظ…ط¹ ط´ط®طµظٹط© {draft.appName || 'ط³ط¹ط¯ظˆظ†'} ظˆطھط®طµظٹطµ ظƒظ„ ظ…ط³طھط®ط¯ظ….</span>
              <span className="tabular-nums">{draft.globalSystemPrompt.length} / 4000</span>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-2">
                ط§ظ„ط±طµظٹط¯ ط§ظ„ظٹظˆظ…ظٹ ط§ظ„ط§ظپطھط±ط§ط¶ظٹ ظ„ظƒظ„ ظ…ط³طھط®ط¯ظ… (ظ†ظ‚ط·ط© / ظٹظˆظ…)
              </label>
              <input
                type="number"
                min={0}
                max={100000}
                value={draft.defaultDailyCredits}
                onChange={(e) => setDraft({ ...draft, defaultDailyCredits: Number(e.target.value) })}
                className="w-full bg-white/[0.06] border border-white/[0.12] rounded-2xl px-4 py-2.5 text-sm text-slate-100 min-h-[44px] tabular-nums"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-2">ط§ظ„طµظˆطھ ط§ظ„ط§ظپطھط±ط§ط¶ظٹ ظ„ظ„ط±ظˆط¨ظˆطھ</label>
              <select
                value={draft.defaultVoice}
                onChange={(e) => setDraft({ ...draft, defaultVoice: e.target.value as VoiceOption })}
                className="w-full bg-white/[0.06] border border-white/[0.12] rounded-2xl px-4 py-2.5 text-sm text-slate-100 min-h-[44px]"
              >
                {VOICE_OPTIONS.map((v) => (
                  <option key={v.id} value={v.id} className="bg-slate-900">
                    {v.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-300 mb-2">ط¥ط´ط¹ط§ط± ط¹ط§ظ… ط£ط¹ظ„ظ‰ ط§ظ„طھط·ط¨ظٹظ‚</label>
            <input
              type="text"
              value={draft.announcement}
              onChange={(e) => setDraft({ ...draft, announcement: e.target.value })}
              placeholder="ظ…ط«ط§ظ„: ط£ظ‡ظ„ط§ظ‹ ط¨ظƒظ… ظپظٹ ط§ظ„طھط­ط¯ظٹط« ط§ظ„ط¬ط¯ظٹط¯ ظ…ظ† ط³ط¹ط¯ظˆظ†!"
              maxLength={300}
              className="w-full bg-white/[0.05] border border-white/[0.12] rounded-2xl px-4 py-2.5 text-sm text-slate-100 min-h-[44px]"
            />
          </div>

          <label className="flex items-center justify-between glass-surface rounded-2xl px-4 py-3 cursor-pointer">
            <span className="text-xs font-semibold text-slate-200">طھظپط¹ظٹظ„ ط§ظ„ط¨ط­ط« ط§ظ„ط­ظٹ ط§ظپطھط±ط§ط¶ظٹط§ظ‹</span>
            <input
              type="checkbox"
              checked={draft.searchEnabledByDefault}
              onChange={(e) => setDraft({ ...draft, searchEnabledByDefault: e.target.checked })}
              className="w-4 h-4 accent-sky-400"
            />
          </label>

          <button
            type="button"
            disabled={saving}
            onClick={() => void handleSaveGlobal()}
            className="w-full sm:w-auto flex items-center justify-center gap-2 rounded-2xl bg-sky-400 text-slate-950 font-bold px-8 py-3 text-sm hover:bg-sky-300 transition-colors min-h-[46px] disabled:opacity-50"
          >
            {saving ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : savedNotice ? (
              <CheckCircle2 className="w-4 h-4" />
            ) : (
              <Save className="w-4 h-4" />
            )}
            <span>{savedNotice ? 'طھظ… ط­ظپط¸ ط§ظ„ط¥ط¹ط¯ط§ط¯ط§طھ ظˆط§ظ„ط¨ط±ظˆظ…ط¨طھ ط¨ظ†ط¬ط§ط­' : 'ط­ظپط¸ ط§ظ„ط¥ط¹ط¯ط§ط¯ط§طھ ط§ظ„ط¹ط§ظ…ط©'}</span>
          </button>
        </div>
      )}

      {/* SECTION 2: Pricing Plans & Vodafone Cash */}
      {section === 'plans' && (
        <div className="glass-panel rounded-3xl p-5 sm:p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-slate-100">ط§ظ„ط®ط·ط· ظˆط§ظ„ط£ط³ط¹ط§ط± ظˆط±ظ‚ظ… ظپظˆط¯ط§ظپظˆظ† ظƒط§ط´</h2>
              <p className="text-xs text-slate-400 mt-0.5">طھط¸ظ‡ط± ظ‡ط°ظ‡ ط§ظ„ط®ط·ط· ظˆط±ظ‚ظ… ط§ظ„طھط­ظˆظٹظ„ ظ„ظ„ظ…ط³طھط®ط¯ظ…ظٹظ† ط¹ظ†ط¯ ظ†ظپط§ط¯ ط§ظ„ط±طµظٹط¯ ط§ظ„ظٹظˆظ…ظٹ.</p>
            </div>
            <button
              type="button"
              onClick={addPlan}
              className="glass-button flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold text-sky-200 min-h-[40px]"
            >
              <Plus className="w-4 h-4" />
              <span>ط¥ط¶ط§ظپط© ط¨ط§ظ‚ط© ط¬ط¯ظٹط¯ط©</span>
            </button>
          </div>

          <div className="glass-surface rounded-2xl p-4 max-w-md">
            <label className="block text-xs font-bold text-amber-200 mb-2">ط±ظ‚ظ… ظپظˆط¯ط§ظپظˆظ† ظƒط§ط´ ظ„ظ„طھط­ظˆظٹظ„</label>
            <input
              type="text"
              dir="ltr"
              value={draft.vodafoneCashNumber}
              onChange={(e) => setDraft({ ...draft, vodafoneCashNumber: e.target.value })}
              placeholder="01000000000"
              maxLength={32}
              className="w-full bg-white/[0.06] border border-white/[0.12] rounded-xl px-4 py-2.5 text-sm font-mono text-slate-100 min-h-[42px]"
            />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3.5">
            {draft.plans.map((plan, idx) => (
              <div
                key={plan.id || idx}
                className="glass-surface rounded-2xl p-4 space-y-3 border border-white/[0.08]"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-sky-300">ط¨ط§ظ‚ط© #{idx + 1}</span>
                  <button
                    type="button"
                    onClick={() => removePlan(idx)}
                    className="p-1.5 rounded-lg text-slate-400 hover:text-red-300 hover:bg-red-500/15 transition-colors"
                    aria-label="ط­ط°ظپ ط§ظ„ط¨ط§ظ‚ط©"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>

                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">ط§ط³ظ… ط§ظ„ط¨ط§ظ‚ط©</label>
                  <input
                    type="text"
                    value={plan.name}
                    onChange={(e) => updatePlan(idx, { name: e.target.value })}
                    className="w-full bg-white/[0.05] border border-white/[0.1] rounded-xl px-3 py-2 text-xs text-slate-100"
                  />
                </div>

                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1">ط§ظ„ط³ط¹ط± (ط¬.ظ…)</label>
                    <input
                      type="number"
                      min={0}
                      value={plan.priceEgp}
                      onChange={(e) => updatePlan(idx, { priceEgp: Number(e.target.value) })}
                      className="w-full bg-white/[0.05] border border-white/[0.1] rounded-xl px-2.5 py-2 text-xs text-slate-100 tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1">ط±طµظٹط¯ ط¥ط¶ط§ظپظٹ</label>
                    <input
                      type="number"
                      min={0}
                      value={plan.credits}
                      onChange={(e) => updatePlan(idx, { credits: Number(e.target.value) })}
                      className="w-full bg-white/[0.05] border border-white/[0.1] rounded-xl px-2.5 py-2 text-xs text-slate-100 tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1">ط§ظ„ط­ط¯ ط§ظ„ظٹظˆظ…ظٹ</label>
                    <input
                      type="number"
                      min={0}
                      value={plan.dailyLimit}
                      onChange={(e) => updatePlan(idx, { dailyLimit: Number(e.target.value) })}
                      className="w-full bg-white/[0.05] border border-white/[0.1] rounded-xl px-2.5 py-2 text-xs text-slate-100 tabular-nums"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">ط§ظ„ظˆطµظپ</label>
                  <textarea
                    rows={2}
                    value={plan.description}
                    onChange={(e) => updatePlan(idx, { description: e.target.value })}
                    className="w-full bg-white/[0.05] border border-white/[0.1] rounded-xl px-3 py-2 text-xs text-slate-100"
                  />
                </div>
              </div>
            ))}
          </div>

          <button
            type="button"
            disabled={saving}
            onClick={() => void handleSaveGlobal()}
            className="flex items-center justify-center gap-2 rounded-2xl bg-sky-400 text-slate-950 font-bold px-8 py-3 text-sm hover:bg-sky-300 transition-colors min-h-[46px] disabled:opacity-50"
          >
            {saving ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : savedNotice ? (
              <CheckCircle2 className="w-4 h-4" />
            ) : (
              <Save className="w-4 h-4" />
            )}
            <span>{savedNotice ? 'طھظ… ط­ظپط¸ ط§ظ„ط®ط·ط· ظˆط§ظ„ط±ظ‚ظ…' : 'ط­ظپط¸ ط§ظ„ط®ط·ط· ظˆط±ظ‚ظ… ظپظˆط¯ط§ظپظˆظ† ظƒط§ط´'}</span>
          </button>
        </div>
      )}

      {/* SECTION 3: Full Users Control Center (All 10 Features + Edit & Delete) */}
      {section === 'users' && (
        <div className="glass-panel rounded-3xl p-5 sm:p-6 space-y-4">
          {/* Header + Export + Refresh */}
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div>
              <h2 className="text-base font-bold text-slate-100">ظ…ط±ظƒط² ط§ظ„طھط­ظƒظ… ط§ظ„ظƒط§ظ…ظ„ ظپظٹ ط§ظ„ظ…ط³طھط®ط¯ظ…ظٹظ†</h2>
              <p className="text-xs text-slate-400 mt-0.5">
                طھط¹ط¯ظٹظ„ ط´ط§ظ…ظ„طŒ ط­ط°ظپ ظ…ط¹ ظ…ط³ط­ ط§ظ„ط¨ظٹط§ظ†ط§طھطŒ ط­ط¸ط±طŒ ظ…ط¹ط§ظٹظ†ط© ط§ظ„ظ…ط­ط§ط¯ط«ط§طھ ظˆط§ظ„ط°ط§ظƒط±ط©طŒ طµظ„ط§ط­ظٹط§طھ ط§ظ„ظ…ظ…ظٹط²ط§طھطŒ ط¥ط¬ط±ط§ط،ط§طھ ط¬ظ…ط§ط¹ظٹط©طŒ ظˆطھطµط¯ظٹط±.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => handleExportUsers('csv')}
                className="glass-button flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold text-emerald-200 min-h-[38px]"
              >
                <FileSpreadsheet className="w-3.5 h-3.5" />
                <span>طھطµط¯ظٹط± CSV</span>
              </button>
              <button
                type="button"
                onClick={() => handleExportUsers('json')}
                className="glass-button flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold text-sky-200 min-h-[38px]"
              >
                <FileJson className="w-3.5 h-3.5" />
                <span>JSON</span>
              </button>
              <button
                type="button"
                onClick={() => void loadUsers()}
                className="glass-button flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold text-slate-200 min-h-[38px]"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loadingUsers ? 'animate-spin' : ''}`} />
                <span>طھط­ط¯ظٹط«</span>
              </button>
            </div>
          </div>

          {/* KPI Summary Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
            {[
              { label: 'ط¥ط¬ظ…ط§ظ„ظٹ ط§ظ„ظ…ط³طھط®ط¯ظ…ظٹظ†', value: userStats.total, cls: 'text-slate-100' },
              { label: 'ظ†ط´ط·ظˆظ†', value: userStats.active, cls: 'text-emerald-300' },
              { label: 'ظ…ط­ط¸ظˆط±ظˆظ†', value: userStats.banned, cls: 'text-rose-300' },
              { label: 'ط¨ط§ظ‚ط§طھ ظ…ط¯ظپظˆط¹ط©', value: userStats.paid, cls: 'text-sky-300' },
              { label: 'ظ†ظپط¯ ط±طµظٹط¯ظ‡ظ…', value: userStats.depleted, cls: 'text-amber-300' },
            ].map((k) => (
              <div key={k.label} className="glass-surface rounded-2xl px-3.5 py-2.5">
                <div className="text-[11px] text-slate-400">{k.label}</div>
                <div className={`text-lg font-extrabold tabular-nums mt-0.5 ${k.cls}`}>
                  {k.value}
                </div>
              </div>
            ))}
          </div>

          {/* Search, Filter & Sort Bar */}
          <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5">
            <div className="md:col-span-5 relative">
              <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={userSearch}
                onChange={(e) => setUserSearch(e.target.value)}
                placeholder="ط¨ط­ط« ط¨ط§ظ„ط§ط³ظ…طŒ @usernameطŒ ط§ظ„ط¥ظٹظ…ظٹظ„طŒ ط£ظˆ UID..."
                className="w-full bg-white/[0.05] border border-white/[0.12] rounded-xl pr-9 pl-3 py-2 text-xs text-slate-100 min-h-[40px]"
              />
            </div>
            <div className="md:col-span-2">
              <select
                value={planFilter}
                onChange={(e) => setPlanFilter(e.target.value as UserPlanFilter)}
                className="w-full bg-white/[0.05] border border-white/[0.12] rounded-xl px-3 py-2 text-xs text-slate-100 min-h-[40px]"
                aria-label="ظپظ„طھط±ط© ط­ط³ط¨ ط§ظ„ط¨ط§ظ‚ط©"
              >
                <option value="all" className="bg-slate-900">ظƒظ„ ط§ظ„ط¨ط§ظ‚ط§طھ</option>
                <option value="free" className="bg-slate-900">ظ…ط¬ط§ظ†ظٹ (Free)</option>
                <option value="pro" className="bg-slate-900">ط§ط­طھط±ط§ظپظٹ (Pro)</option>
                <option value="founder" className="bg-slate-900">ط§ظ„ظ…ط¤ط³ط³ (Founder)</option>
              </select>
            </div>
            <div className="md:col-span-2">
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as UserStatusFilter)}
                className="w-full bg-white/[0.05] border border-white/[0.12] rounded-xl px-3 py-2 text-xs text-slate-100 min-h-[40px]"
                aria-label="ظپظ„طھط±ط© ط­ط³ط¨ ط§ظ„ط­ط§ظ„ط©"
              >
                <option value="all" className="bg-slate-900">ظƒظ„ ط§ظ„ط­ط§ظ„ط§طھ</option>
                <option value="active" className="bg-slate-900">ظ†ط´ط·ظˆظ† ظپظ‚ط·</option>
                <option value="banned" className="bg-slate-900">ظ…ط­ط¸ظˆط±ظˆظ† ظپظ‚ط·</option>
                <option value="depleted" className="bg-slate-900">ظ†ظپط¯ ط±طµظٹط¯ظ‡ظ…</option>
                <option value="expiring" className="bg-slate-900">طھظ†طھظ‡ظٹ ظ‚ط±ظٹط¨ط§ظ‹/ظ…ظ†طھظ‡ظٹط©</option>
              </select>
            </div>
            <div className="md:col-span-3">
              <select
                value={sortKey}
                onChange={(e) => setSortKey(e.target.value as UserSortKey)}
                className="w-full bg-white/[0.05] border border-white/[0.12] rounded-xl px-3 py-2 text-xs text-slate-100 min-h-[40px]"
                aria-label="طھط±طھظٹط¨ ط§ظ„ظ…ط³طھط®ط¯ظ…ظٹظ†"
              >
                <option value="created_desc" className="bg-slate-900">ط§ظ„ط£ط­ط¯ط« طھط³ط¬ظٹظ„ط§ظ‹</option>
                <option value="active_desc" className="bg-slate-900">ط§ظ„ط£ط­ط¯ط« ظ†ط´ط§ط·ط§ظ‹</option>
                <option value="remaining_desc" className="bg-slate-900">ط§ظ„ط£ط¹ظ„ظ‰ ط±طµظٹط¯ط§ظ‹</option>
                <option value="remaining_asc" className="bg-slate-900">ط§ظ„ط£ظ‚ظ„ ط±طµظٹط¯ط§ظ‹</option>
                <option value="name_asc" className="bg-slate-900">ط§ظ„ط§ط³ظ… (ط£â€“ظٹ)</option>
              </select>
            </div>
          </div>

          {/* Select-all & Bulk Actions Toolbar */}
          {filteredUsers.length > 0 && (
            <div className="glass-surface rounded-2xl p-3 space-y-2.5 border border-white/[0.08]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={toggleSelectAllVisible}
                  className="flex items-center gap-2 text-xs font-bold text-slate-200 hover:text-sky-300"
                >
                  {allVisibleSelected ? (
                    <CheckSquare className="w-4 h-4 text-sky-300" />
                  ) : (
                    <Square className="w-4 h-4 text-slate-400" />
                  )}
                  <span>
                    طھط­ط¯ظٹط¯ ط§ظ„ظƒظ„ ط§ظ„ظ…ط¹ط±ظˆط¶ ({filteredUsers.length})
                    {selectedUids.length > 0 ? ` â€” ط§ظ„ظ…ط­ط¯ط¯: ${selectedUids.length}` : ''}
                  </span>
                </button>
                {selectedUids.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setSelectedUids([])}
                    className="text-[11px] text-slate-400 hover:text-white"
                  >
                    ط¥ظ„ط؛ط§ط، ط§ظ„طھط­ط¯ظٹط¯
                  </button>
                )}
              </div>

              {selectedUids.length > 0 && (
                <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-white/[0.06]">
                  <div className="flex items-center gap-1.5">
                    <input
                      type="number"
                      min={1}
                      max={100000}
                      value={bulkBonusAmount}
                      onChange={(e) => setBulkBonusAmount(e.target.value)}
                      className="w-16 bg-white/[0.06] border border-white/[0.12] rounded-lg px-2 py-1 text-xs text-slate-100 tabular-nums"
                    />
                    <button
                      type="button"
                      disabled={bulkBusy}
                      onClick={() => void runBulkAction('bonus')}
                      className="rounded-lg bg-emerald-500/20 border border-emerald-400/35 px-3 py-1.5 text-[11px] font-bold text-emerald-200 hover:bg-emerald-500/30 disabled:opacity-40"
                    >
                      ظ…ظ†ط­ ظ†ظ‚ط§ط· ظ„ظ„ظƒظ„
                    </button>
                  </div>
                  <button
                    type="button"
                    disabled={bulkBusy}
                    onClick={() => void runBulkAction('reset')}
                    className="glass-button rounded-lg px-3 py-1.5 text-[11px] font-bold text-sky-200 disabled:opacity-40"
                  >
                    طھطµظپظٹط± ط§ظ„ظٹظˆظ… ظ„ظ„ظƒظ„
                  </button>
                  <div className="flex items-center gap-1.5">
                    <select
                      value={bulkPlan}
                      onChange={(e) => setBulkPlan(e.target.value as UserProfileRecord['plan'])}
                      className="bg-white/[0.06] border border-white/[0.12] rounded-lg px-2 py-1 text-[11px] text-slate-100"
                    >
                      <option value="free" className="bg-slate-900">Free</option>
                      <option value="pro" className="bg-slate-900">Pro</option>
                      <option value="founder" className="bg-slate-900">Founder</option>
                    </select>
                    <button
                      type="button"
                      disabled={bulkBusy}
                      onClick={() => void runBulkAction('plan')}
                      className="rounded-lg bg-violet-500/20 border border-violet-400/35 px-3 py-1.5 text-[11px] font-bold text-violet-200 disabled:opacity-40"
                    >
                      طھط·ط¨ظٹظ‚ ط§ظ„ط¨ط§ظ‚ط©
                    </button>
                  </div>
                  <input
                    type="text"
                    value={bulkBanReason}
                    onChange={(e) => setBulkBanReason(e.target.value)}
                    placeholder="ط³ط¨ط¨ ط§ظ„ط­ط¸ط± ط§ظ„ط¬ظ…ط§ط¹ظٹ..."
                    className="bg-white/[0.05] border border-white/[0.1] rounded-lg px-2.5 py-1 text-[11px] text-slate-100 w-36"
                  />
                  <button
                    type="button"
                    disabled={bulkBusy}
                    onClick={() => void runBulkAction('ban')}
                    className="rounded-lg bg-rose-500/20 border border-rose-400/35 px-3 py-1.5 text-[11px] font-bold text-rose-200 disabled:opacity-40"
                  >
                    ط­ط¸ط± ط§ظ„ظ…ط­ط¯ط¯
                  </button>
                  <button
                    type="button"
                    disabled={bulkBusy}
                    onClick={() => void runBulkAction('unban')}
                    className="rounded-lg bg-emerald-500/15 border border-emerald-400/30 px-3 py-1.5 text-[11px] font-bold text-emerald-200 disabled:opacity-40"
                  >
                    ظپظƒ ط§ظ„ط­ط¸ط±
                  </button>
                  {bulkBusy && <Loader2 className="w-4 h-4 animate-spin text-sky-300" />}
                </div>
              )}
            </div>
          )}

          {/* Users List */}
          {loadingUsers ? (
            <div className="flex items-center justify-center py-12 text-xs text-slate-400 gap-2">
              <Loader2 className="w-4 h-4 animate-spin text-sky-300" />
              <span>ط¬ط§ط±ظٹ طھط­ظ…ظٹظ„ ط§ظ„ظ…ط³طھط®ط¯ظ…ظٹظ†...</span>
            </div>
          ) : filteredUsers.length === 0 ? (
            <p className="text-xs text-slate-400 text-center py-12">ظ„ط§ ظٹظˆط¬ط¯ ظ…ط³طھط®ط¯ظ…ظˆظ† ظ…ط·ط§ط¨ظ‚ظˆظ† ظ„ظ„ط¨ط­ط« ط£ظˆ ط§ظ„ظپظ„طھط± ط§ظ„ط­ط§ظ„ظٹ.</p>
          ) : (
            <div className="space-y-3">
              {filteredUsers.map((u) => {
                const stats = getEffectiveRemaining(u, globalSettings.defaultDailyCredits);
                const busy = updatingUid === u.uid;
                const banned = isUserCurrentlyBanned(u);
                const expired = isPlanExpired(u);
                const isSelfOrAdmin = u.role === 'admin' || u.uid === auth.currentUser?.uid;
                const selected = selectedUids.includes(u.uid);
                const enabledFlagsCount = formatFlagsCount(u.featureFlags);

                return (
                  <div
                    key={u.uid}
                    className={`glass-surface rounded-2xl p-4 space-y-3 border transition-colors ${
                      banned
                        ? 'border-rose-400/35 bg-rose-500/[0.04]'
                        : selected
                          ? 'border-sky-400/45 bg-sky-500/[0.05]'
                          : 'border-white/[0.06]'
                    }`}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="flex items-start gap-3 min-w-0">
                        <button
                          type="button"
                          onClick={() => toggleSelectUid(u.uid)}
                          className="mt-2 text-slate-400 hover:text-sky-300 shrink-0"
                          aria-label={`طھط­ط¯ظٹط¯ ${u.displayName}`}
                        >
                          {selected ? (
                            <CheckSquare className="w-4 h-4 text-sky-300" />
                          ) : (
                            <Square className="w-4 h-4" />
                          )}
                        </button>
                        <div className="w-11 h-11 rounded-xl overflow-hidden bg-slate-900 shrink-0 flex items-center justify-center text-xs font-bold text-sky-300 border border-white/10">
                          {u.photoURL ? (
                            <img src={u.photoURL} alt={u.displayName} className="w-full h-full object-cover" />
                          ) : (
                            <span>{(u.displayName || 'ظ…').slice(0, 1)}</span>
                          )}
                        </div>
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-1.5 text-sm font-bold text-slate-100">
                            <span className="truncate">{u.displayName || 'ظ…ط³طھط®ط¯ظ…'}</span>
                            {u.username ? (
                              <span className="text-xs font-normal text-slate-400">@{u.username}</span>
                            ) : null}
                            {u.role === 'admin' && (
                              <span className="rounded-full bg-sky-500/20 border border-sky-400/35 px-2 py-0.5 text-[10px] font-bold text-sky-200">
                                ظ…ط¯ظٹط±
                              </span>
                            )}
                            {banned && (
                              <span className="rounded-full bg-rose-500/25 border border-rose-400/40 px-2 py-0.5 text-[10px] font-bold text-rose-200">
                                ظ…ط­ط¸ظˆط±{u.bannedUntil ? ` ط­طھظ‰ ${u.bannedUntil}` : ' ط¯ط§ط¦ظ…ط§ظ‹'}
                              </span>
                            )}
                            {expired && (
                              <span className="rounded-full bg-amber-500/20 border border-amber-400/35 px-2 py-0.5 text-[10px] font-bold text-amber-200">
                                ط¨ط§ظ‚ط© ظ…ظ†طھظ‡ظٹط©
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-slate-400 tabular-nums">
                            ط§ظ„ظ…طھط¨ظ‚ظٹ:{' '}
                            <strong className="text-emerald-300">
                              {u.role === 'admin' ? 'ط؛ظٹط± ظ…ط­ط¯ظˆط¯' : stats.remaining}
                            </strong>
                            {' آ· '}ط§ظ„ط­ط¯ ط§ظ„ظٹظˆظ…ظٹ: {stats.limit} آ· ظ…ط³طھط®ط¯ظ… ط§ظ„ظٹظˆظ…: {stats.used} آ· ط¥ط¶ط§ظپظٹ: {stats.bonus}
                            {' آ· '}ط§ظ„طµظ„ط§ط­ظٹط§طھ: {enabledFlagsCount}/5
                          </div>
                          {(u.planExpiresAt || u.adminMessage || u.adminNote || userEmails[u.uid]) && (
                            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px] text-slate-400">
                              {userEmails[u.uid] && (
                                <span dir="ltr" className="text-slate-300">
                                  {userEmails[u.uid]}
                                </span>
                              )}
                              {u.planExpiresAt && (
                                <span className={expired ? 'text-amber-300' : 'text-sky-300'}>
                                  ط§ظ†طھظ‡ط§ط، ط§ظ„ط¨ط§ظ‚ط©: {u.planExpiresAt}
                                </span>
                              )}
                              {u.adminMessage && (
                                <span className="text-indigo-300 truncate max-w-[220px]">
                                  طھظ†ط¨ظٹظ‡ ظ†ط´ط·: {u.adminMessage}
                                </span>
                              )}
                              {u.adminNote && (
                                <span className="text-slate-300 truncate max-w-[220px]">
                                  ظ…ظ„ط§ط­ط¸ط©: {u.adminNote}
                                </span>
                              )}
                            </div>
                          )}
                        </div>
                      </div>

                      {/* Primary Action Buttons Row */}
                      <div className="flex flex-wrap items-center gap-1.5">
                        <select
                          value={u.plan || 'free'}
                          disabled={busy}
                          onChange={(e) => {
                            const nextPlan = e.target.value as UserProfileRecord['plan'];
                            void handleUpdateUser(
                              u.uid,
                              { plan: nextPlan },
                              {
                                action: 'plan_update',
                                summary: `طھط؛ظٹظٹط± ط§ظ„ط¨ط§ظ‚ط© ظ…ظ† ${u.plan || 'free'} ط¥ظ„ظ‰ ${nextPlan}`,
                              }
                            );
                          }}
                          className="bg-white/[0.06] border border-white/[0.12] rounded-xl px-2.5 py-1.5 text-xs text-slate-100 min-h-[34px]"
                          aria-label="طھط؛ظٹظٹط± ط§ظ„ط¨ط§ظ‚ط©"
                        >
                          <option value="free" className="bg-slate-900">ظ…ط¬ط§ظ†ظٹ (Free)</option>
                          <option value="pro" className="bg-slate-900">ط§ط­طھط±ط§ظپظٹ (Pro)</option>
                          <option value="founder" className="bg-slate-900">ط§ظ„ظ…ط¤ط³ط³ (Founder)</option>
                        </select>

                        <button
                          type="button"
                          onClick={() => openEditModal(u)}
                          className="flex items-center gap-1 rounded-xl bg-sky-400/20 border border-sky-400/35 px-2.5 py-1.5 text-xs font-bold text-sky-200 hover:bg-sky-400/30 min-h-[34px]"
                          title="طھط¹ط¯ظٹظ„ ط´ط§ظ…ظ„ ظ„ط¨ظٹط§ظ†ط§طھ ط§ظ„ظ…ط³طھط®ط¯ظ…"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                          <span>طھط¹ط¯ظٹظ„</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => void openInspector(u, 'info')}
                          className="glass-button rounded-xl px-2.5 py-1.5 text-xs text-slate-200 hover:text-cyan-200 min-h-[34px] flex items-center gap-1"
                          title="ط¹ط±ط¶ ط§ظ„ط¥ظٹظ…ظٹظ„ ظˆط§ظ„ظ…ط­ط§ط¯ط«ط§طھ ظˆط§ظ„ط°ط§ظƒط±ط© ظˆط³ط¬ظ„ط§طھ ط§ظ„ط­ط±ط§ط³ط©"
                        >
                          <FolderOpen className="w-3.5 h-3.5" />
                          <span className="hidden sm:inline">طھظپط§طµظٹظ„</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            setMessageTarget(u);
                            setMessageDraft(u.adminMessage || '');
                          }}
                          className="glass-button rounded-xl px-2.5 py-1.5 text-xs text-indigo-200 hover:bg-indigo-500/20 min-h-[34px] flex items-center gap-1"
                          title="ط¥ط±ط³ط§ظ„ ط±ط³ط§ظ„ط© طھظ†ط¨ظٹظ‡ ط¯ط§ط®ظ„ ط§ظ„طھط·ط¨ظٹظ‚"
                        >
                          <Send className="w-3.5 h-3.5" />
                        </button>

                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleResetTodayUsage(u)}
                          title="طھطµظپظٹط± ط§ط³طھط®ط¯ط§ظ… ط§ظ„ظٹظˆظ…"
                          className="glass-button rounded-xl px-2.5 py-1.5 text-xs text-slate-200 hover:text-sky-200 min-h-[34px] flex items-center gap-1"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                        </button>

                        {banned ? (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleUnban(u)}
                            className="flex items-center gap-1 rounded-xl bg-emerald-500/20 border border-emerald-400/35 px-2.5 py-1.5 text-xs font-bold text-emerald-200 hover:bg-emerald-500/30 min-h-[34px]"
                            title="ظپظƒ ط§ظ„ط­ط¸ط±"
                          >
                            <Unlock className="w-3.5 h-3.5" />
                            <span className="hidden sm:inline">ظپظƒ ط§ظ„ط­ط¸ط±</span>
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={busy || isSelfOrAdmin}
                            onClick={() => {
                              setBanTarget(u);
                              setBanReasonDraft(u.banReason || '');
                              setBanUntilDraft(u.bannedUntil || '');
                            }}
                            className="flex items-center gap-1 rounded-xl bg-amber-500/15 border border-amber-400/30 px-2.5 py-1.5 text-xs font-bold text-amber-200 hover:bg-amber-500/25 min-h-[34px] disabled:opacity-35"
                            title="ط­ط¸ط± ط£ظˆ طھط¬ظ…ظٹط¯ ط§ظ„ط­ط³ط§ط¨"
                          >
                            <Ban className="w-3.5 h-3.5" />
                          </button>
                        )}

                        <button
                          type="button"
                          disabled={busy || isSelfOrAdmin}
                          onClick={() => {
                            setDeleteTarget(u);
                            setDeleteConfirmText('');
                          }}
                          className="flex items-center gap-1 rounded-xl bg-red-500/15 border border-red-400/35 px-2.5 py-1.5 text-xs font-bold text-red-200 hover:bg-red-500/25 min-h-[34px] disabled:opacity-35"
                          title="ط­ط°ظپ ط§ظ„ظ…ط³طھط®ط¯ظ… ظˆظƒظ„ ط¨ظٹط§ظ†ط§طھظ‡"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    {/* Credits Quick Controls Row */}
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-2 border-t border-white/[0.06]">
                      <div className="flex items-center gap-2">
                        <span className="text-[11px] text-slate-400 whitespace-nowrap">ط­ط¯ ظٹظˆظ…ظٹ ظ…ط®طµطµ:</span>
                        <input
                          type="number"
                          min={0}
                          max={100000}
                          placeholder={String(globalSettings.defaultDailyCredits)}
                          value={limitDrafts[u.uid] ?? ''}
                          onChange={(e) =>
                            setLimitDrafts((prev) => ({ ...prev, [u.uid]: e.target.value }))
                          }
                          className="w-24 bg-white/[0.05] border border-white/[0.1] rounded-xl px-2.5 py-1.5 text-xs text-slate-100 tabular-nums"
                        />
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleSaveCustomLimit(u)}
                          className="glass-button rounded-xl px-3 py-1.5 text-xs font-semibold text-sky-200 min-h-[32px]"
                        >
                          ط­ظپط¸ ط§ظ„ط­ط¯
                        </button>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-[11px] text-slate-400">ط¥ط¶ط§ظپط© ط±طµظٹط¯:</span>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleAddBonus(u, 15)}
                          className="glass-button rounded-lg px-2.5 py-1 text-[11px] font-bold text-emerald-300"
                        >
                          +15
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleAddBonus(u, 50)}
                          className="glass-button rounded-lg px-2.5 py-1 text-[11px] font-bold text-emerald-300"
                        >
                          +50
                        </button>
                        <input
                          type="number"
                          min={1}
                          max={100000}
                          placeholder="ط¹ط¯ط¯"
                          value={bonusDrafts[u.uid] ?? ''}
                          onChange={(e) =>
                            setBonusDrafts((prev) => ({ ...prev, [u.uid]: e.target.value }))
                          }
                          className="w-20 bg-white/[0.05] border border-white/[0.1] rounded-lg px-2 py-1 text-xs text-slate-100 tabular-nums"
                        />
                        <button
                          type="button"
                          disabled={busy || !(Number(bonusDrafts[u.uid]) > 0)}
                          onClick={() => void handleAddBonus(u, Number(bonusDrafts[u.uid] || 0))}
                          className="rounded-lg bg-emerald-400/20 border border-emerald-400/35 px-2.5 py-1 text-[11px] font-bold text-emerald-200 disabled:opacity-40"
                        >
                          ط¥ط¶ط§ظپط©
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* SECTION 4: Recharge Requests Review */}
      {section === 'requests' && (
        <div className="glass-panel rounded-3xl p-5 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-bold text-slate-100">ط·ظ„ط¨ط§طھ ط´ط­ظ† ط§ظ„ط±طµظٹط¯ (ظپظˆط¯ط§ظپظˆظ† ظƒط§ط´)</h2>
              <p className="text-xs text-slate-400 mt-0.5">
                ط±ط§ط¬ط¹ طµظˆط±ط© ط§ظ„طھط­ظˆظٹظ„ (ط§ظ„ط³ظƒط±ظٹظ† ط´ظˆطھ) ظˆط§ظ‚ط¨ظ„ ط§ظ„طھظپط¹ظٹظ„ ظ„ط¥ط¶ط§ظپط© ط§ظ„ط±طµظٹط¯ ظˆطھط­ط¯ظٹط« ط§ظ„ط¨ط§ظ‚ط© ظپظˆط±ط§ظ‹.
              </p>
            </div>
            <button
              type="button"
              onClick={() => void loadRequests()}
              className="glass-button flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold text-slate-200 min-h-[38px]"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingRequests ? 'animate-spin' : ''}`} />
              <span>طھط­ط¯ظٹط« ط§ظ„ط·ظ„ط¨ط§طھ</span>
            </button>
          </div>

          {loadingRequests ? (
            <div className="flex items-center justify-center py-12 text-xs text-slate-400 gap-2">
              <Loader2 className="w-4 h-4 animate-spin text-sky-300" />
              <span>ط¬ط§ط±ظٹ طھط­ظ…ظٹظ„ ط·ظ„ط¨ط§طھ ط§ظ„ط´ط­ظ†...</span>
            </div>
          ) : requests.length === 0 ? (
            <p className="text-xs text-slate-400 text-center py-12">ظ„ط§ طھظˆط¬ط¯ ط·ظ„ط¨ط§طھ ط´ط­ظ† ط­طھظ‰ ط§ظ„ط¢ظ†.</p>
          ) : (
            <div className="space-y-3.5">
              {requests.map((req) => {
                const isPending = req.status === 'pending';
                const busy = reviewingId === req.id;
                return (
                  <div
                    key={req.id}
                    className="glass-surface rounded-2xl p-4 flex flex-col md:flex-row gap-4"
                  >
                    <button
                      type="button"
                      onClick={() =>
                        setPreviewScreenshot({
                          url: req.screenshotDataUrl,
                          title: `ط¥ظٹطµط§ظ„ ${req.userDisplayName} â€” ${req.planName}`,
                        })
                      }
                      className="relative group w-full md:w-40 h-32 rounded-xl overflow-hidden bg-slate-950 border border-white/10 shrink-0"
                    >
                      <img
                        src={req.screenshotDataUrl}
                        alt={`ط¥ظٹطµط§ظ„ طھط­ظˆظٹظ„ ${req.userDisplayName}`}
                        className="w-full h-full object-cover"
                      />
                      <span className="absolute inset-0 bg-slate-950/50 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center gap-1 text-xs font-bold text-white">
                        <Eye className="w-4 h-4" />
                        <span>ظ…ط¹ط§ظٹظ†ط©</span>
                      </span>
                    </button>

                    <div className="flex-1 min-w-0 space-y-2.5">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <div className="text-sm font-bold text-slate-100">
                            {req.userDisplayName} â€” <span className="text-sky-300">{req.planName}</span>
                          </div>
                          <div className="text-xs text-slate-300 mt-0.5 tabular-nums">
                            ط§ظ„ظ…ط¨ظ„ط؛: <strong>{req.amountEgp} ط¬.ظ…</strong> آ· ظ†ظ‚ط§ط·:{' '}
                            <strong>+{req.creditsToAdd}</strong>
                            {typeof req.newDailyLimit === 'number' && req.newDailyLimit > 0
                              ? ` آ· ط­ط¯ ظٹظˆظ…ظٹ: ${req.newDailyLimit}`
                              : ''}
                          </div>
                          <div className="text-[11px] text-slate-400 mt-0.5" dir="ltr">
                            ظ…ظ† ط±ظ‚ظ…: <span className="font-mono text-slate-200">{req.senderPhone}</span>
                            {formatCreatedAt(req.createdAt) ? ` آ· ${formatCreatedAt(req.createdAt)}` : ''}
                          </div>
                        </div>

                        <span
                          className={`rounded-full px-3 py-1 text-[11px] font-bold shrink-0 ${
                            req.status === 'approved'
                              ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/30'
                              : req.status === 'rejected'
                                ? 'bg-red-500/20 text-red-300 border border-red-400/30'
                                : 'bg-amber-500/20 text-amber-200 border border-amber-400/30'
                          }`}
                        >
                          {req.status === 'approved'
                            ? 'ظ…ظ‚ط¨ظˆظ„ ظˆظ…ظپط¹ظ‘ظ„'
                            : req.status === 'rejected'
                              ? 'ظ…ط±ظپظˆط¶'
                              : 'ط¨ط§ظ†طھط¸ط§ط± ط§ظ„ظ…ط±ط§ط¬ط¹ط©'}
                        </span>
                      </div>

                      {req.note && (
                        <p className="text-xs text-slate-300 bg-white/[0.04] rounded-xl px-3 py-2">
                          ظ…ظ„ط§ط­ط¸ط© ط§ظ„ظ…ط³طھط®ط¯ظ…: {req.note}
                        </p>
                      )}

                      {isPending ? (
                        <div className="flex flex-col sm:flex-row gap-2 pt-1">
                          <input
                            type="text"
                            placeholder="ظ…ظ„ط§ط­ط¸ط© ط§ظ„ط¥ط¯ط§ط±ط© ظ„ظ„ظ…ط³طھط®ط¯ظ… (ط§ط®طھظٹط§ط±ظٹ)"
                            value={adminNotes[req.id] || ''}
                            onChange={(e) =>
                              setAdminNotes((prev) => ({ ...prev, [req.id]: e.target.value }))
                            }
                            className="flex-1 bg-white/[0.05] border border-white/[0.1] rounded-xl px-3 py-2 text-xs text-slate-100 min-h-[38px]"
                          />
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleApproveRequest(req)}
                            className="flex items-center justify-center gap-1.5 rounded-xl bg-emerald-400 text-slate-950 font-bold px-4 py-2 text-xs hover:bg-emerald-300 min-h-[38px] disabled:opacity-50"
                          >
                            {busy ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <Check className="w-3.5 h-3.5" />
                            )}
                            <span>ظ‚ط¨ظˆظ„ ظˆطھظپط¹ظٹظ„</span>
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleRejectRequest(req)}
                            className="flex items-center justify-center gap-1.5 rounded-xl bg-red-500/20 border border-red-400/35 text-red-200 font-bold px-4 py-2 text-xs hover:bg-red-500/30 min-h-[38px] disabled:opacity-50"
                          >
                            <Ban className="w-3.5 h-3.5" />
                            <span>ط±ظپط¶</span>
                          </button>
                        </div>
                      ) : req.adminNote ? (
                        <p className="text-[11px] text-slate-400">ظ…ظ„ط§ط­ط¸ط© ط§ظ„ظ…ط±ط§ط¬ط¹ط©: {req.adminNote}</p>
                      ) : null}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* SECTION 5: Immutable Admin Audit Log (Feature 10) */}
      {section === 'audit' && (
        <div className="glass-panel rounded-3xl p-5 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-bold text-slate-100">ط³ط¬ظ„ ظ…ط±ط§ظ‚ط¨ط© طھط¹ط¯ظٹظ„ط§طھ ط§ظ„ط£ط¯ظ…ظ† (Audit Log)</h2>
              <p className="text-xs text-slate-400 mt-0.5">
                ط³ط¬ظ„ ط؛ظٹط± ظ‚ط§ط¨ظ„ ظ„ظ„طھط¹ط¯ظٹظ„ ط£ظˆ ط§ظ„ط­ط°ظپ ظٹظˆط«ظ‘ظ‚ ظƒظ„ طھط؛ظٹظٹط± ط¹ظ„ظ‰ ط­ط³ط§ط¨ط§طھ ط§ظ„ظ…ط³طھط®ط¯ظ…ظٹظ† ظˆط§ظ„ط£ط±طµط¯ط© ظˆط§ظ„ط­ط¸ط± ظˆط§ظ„ط­ط°ظپ.
              </p>
            </div>
            <button
              type="button"
              onClick={() => void loadAuditLogs()}
              className="glass-button flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold text-slate-200 min-h-[38px]"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingLogs ? 'animate-spin' : ''}`} />
              <span>طھط­ط¯ظٹط« ط§ظ„ط³ط¬ظ„</span>
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <div className="sm:col-span-2 relative">
              <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={auditSearch}
                onChange={(e) => setAuditSearch(e.target.value)}
                placeholder="ط¨ط­ط« ظپظٹ ط§ظ„ط³ط¬ظ„ ط¨ط§ط³ظ… ط§ظ„ظ…ط³طھط®ط¯ظ… ط£ظˆ ط§ظ„ظ…ظ„ط®طµ..."
                className="w-full bg-white/[0.05] border border-white/[0.12] rounded-xl pr-9 pl-3 py-2 text-xs text-slate-100 min-h-[40px]"
              />
            </div>
            <select
              value={auditActionFilter}
              onChange={(e) => setAuditActionFilter(e.target.value as 'all' | AdminAuditAction)}
              className="bg-white/[0.05] border border-white/[0.12] rounded-xl px-3 py-2 text-xs text-slate-100 min-h-[40px]"
            >
              <option value="all" className="bg-slate-900">ظƒظ„ ط§ظ„ط¹ظ…ظ„ظٹط§طھ</option>
              {(Object.keys(AUDIT_ACTION_LABELS) as AdminAuditAction[]).map((k) => (
                <option key={k} value={k} className="bg-slate-900">
                  {AUDIT_ACTION_LABELS[k].label}
                </option>
              ))}
            </select>
          </div>

          {loadingLogs ? (
            <div className="flex items-center justify-center py-12 text-xs text-slate-400 gap-2">
              <Loader2 className="w-4 h-4 animate-spin text-sky-300" />
              <span>ط¬ط§ط±ظٹ طھط­ظ…ظٹظ„ ط³ط¬ظ„ ط§ظ„ط±ظ‚ط§ط¨ط©...</span>
            </div>
          ) : filteredAuditLogs.length === 0 ? (
            <p className="text-xs text-slate-400 text-center py-12">ظ„ط§ طھظˆط¬ط¯ ط³ط¬ظ„ط§طھ ظ…ط·ط§ط¨ظ‚ط© ط¨ط¹ط¯.</p>
          ) : (
            <div className="space-y-2.5 max-h-[60vh] overflow-y-auto pl-1">
              {filteredAuditLogs.map((log) => {
                const meta = AUDIT_ACTION_LABELS[log.action] || {
                  label: log.action,
                  cls: 'bg-white/10 text-slate-200 border-white/15',
                };
                return (
                  <div
                    key={log.id}
                    className="glass-surface rounded-2xl p-3.5 space-y-1.5 border border-white/[0.06]"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`rounded-full border px-2.5 py-0.5 text-[10px] font-bold ${meta.cls}`}
                        >
                          {meta.label}
                        </span>
                        <span className="text-xs font-bold text-slate-100">{log.targetName}</span>
                        <span className="text-[10px] font-mono text-slate-500" dir="ltr">
                          {log.targetUid}
                        </span>
                      </div>
                      <span className="text-[11px] text-slate-400 tabular-nums">
                        {formatCreatedAt(log.createdAt)}
                      </span>
                    </div>
                    <p className="text-xs text-slate-200 leading-relaxed">{log.summary}</p>
                    {(log.beforeSummary || log.afterSummary) && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1 text-[11px]">
                        {log.beforeSummary && (
                          <div className="rounded-xl bg-white/[0.03] px-2.5 py-1.5 text-slate-400">
                            ظ‚ط¨ظ„: {log.beforeSummary}
                          </div>
                        )}
                        {log.afterSummary && (
                          <div className="rounded-xl bg-sky-500/[0.08] px-2.5 py-1.5 text-sky-200">
                            ط¨ط¹ط¯: {log.afterSummary}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* MODAL 1: Full User Edit Modal (Features 1, 3, 8, 9) */}
      {editingUser && editDraft && (
        <div
          className="fixed inset-0 z-[130] bg-slate-950/85 backdrop-blur-md flex items-center justify-center p-3 sm:p-5"
          onClick={() => !savingEdit && setEditingUser(null)}
        >
          <div
            className="glass-panel rounded-3xl w-full max-w-3xl max-h-[90vh] flex flex-col overflow-hidden border border-sky-400/25"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2 px-5 py-4 border-b border-white/[0.08]">
              <div>
                <h3 className="text-sm sm:text-base font-extrabold text-slate-100">
                  طھط¹ط¯ظٹظ„ ط´ط§ظ…ظ„: {editingUser.displayName}
                </h3>
                <p className="text-[11px] text-slate-400 font-mono" dir="ltr">
                  {editingUser.uid}
                  {userEmails[editingUser.uid] ? ` آ· ${userEmails[editingUser.uid]}` : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingUser(null)}
                className="glass-button rounded-xl p-2 text-slate-300 hover:text-white"
                aria-label="ط¥ط؛ظ„ط§ظ‚ ظ†ط§ظپط°ط© ط§ظ„طھط¹ط¯ظٹظ„"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-5">
              {/* Profile fields */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-[11px] font-bold text-slate-300 mb-1">ط§ظ„ط§ط³ظ… ط§ظ„ظ…ط¹ط±ظˆط¶</label>
                  <input
                    type="text"
                    maxLength={80}
                    value={editDraft.displayName}
                    onChange={(e) => setEditDraft({ ...editDraft, displayName: e.target.value })}
                    className="w-full bg-white/[0.06] border border-white/[0.12] rounded-xl px-3 py-2 text-xs text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-300 mb-1">ط§ط³ظ… ط§ظ„ظ…ط³طھط®ط¯ظ… (@username)</label>
                  <input
                    type="text"
                    dir="ltr"
                    maxLength={40}
                    value={editDraft.username}
                    onChange={(e) => setEditDraft({ ...editDraft, username: e.target.value })}
                    placeholder="ahmed_dev"
                    className="w-full bg-white/[0.06] border border-white/[0.12] rounded-xl px-3 py-2 text-xs font-mono text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-300 mb-1">ط§ط³ظ… ط§ظ„ط±ظˆط¨ظˆطھ ظ„ط¯ظ‰ ط§ظ„ظ…ط³طھط®ط¯ظ…</label>
                  <input
                    type="text"
                    maxLength={40}
                    value={editDraft.robotName}
                    onChange={(e) => setEditDraft({ ...editDraft, robotName: e.target.value })}
                    className="w-full bg-white/[0.06] border border-white/[0.12] rounded-xl px-3 py-2 text-xs text-slate-100"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-300 mb-1">ط§ظ„طµظˆطھ</label>
                    <select
                      value={editDraft.voice}
                      onChange={(e) =>
                        setEditDraft({ ...editDraft, voice: e.target.value as VoiceOption })
                      }
                      className="w-full bg-white/[0.06] border border-white/[0.12] rounded-xl px-2.5 py-2 text-xs text-slate-100"
                    >
                      {VOICE_OPTIONS.map((v) => (
                        <option key={v.id} value={v.id} className="bg-slate-900">
                          {v.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-300 mb-1">ط§ظ„ط¥ظƒط³ط³ظˆط§ط±</label>
                    <select
                      value={editDraft.accessory}
                      onChange={(e) =>
                        setEditDraft({ ...editDraft, accessory: e.target.value as RobotAccessory })
                      }
                      className="w-full bg-white/[0.06] border border-white/[0.12] rounded-xl px-2.5 py-2 text-xs text-slate-100"
                    >
                      {ACCESSORY_OPTIONS.map((a) => (
                        <option key={a.id} value={a.id} className="bg-slate-900">
                          {a.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              </div>

              {/* Plan, Expiry & Credits */}
              <div className="glass-surface rounded-2xl p-4 space-y-3">
                <div className="text-xs font-bold text-sky-200 flex items-center gap-1.5">
                  <Calendar className="w-4 h-4" />
                  <span>ط§ظ„ط¨ط§ظ‚ط© ظˆطھط§ط±ظٹط® ط§ظ„ط§ظ†طھظ‡ط§ط، ظˆط§ظ„ط£ط±طµط¯ط©</span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1">ط§ظ„ط¨ط§ظ‚ط©</label>
                    <select
                      value={editDraft.plan}
                      onChange={(e) =>
                        setEditDraft({
                          ...editDraft,
                          plan: e.target.value as UserProfileRecord['plan'],
                        })
                      }
                      className="w-full bg-white/[0.06] border border-white/[0.12] rounded-xl px-2.5 py-2 text-xs text-slate-100"
                    >
                      <option value="free" className="bg-slate-900">ظ…ط¬ط§ظ†ظٹ (Free)</option>
                      <option value="pro" className="bg-slate-900">ط§ط­طھط±ط§ظپظٹ (Pro)</option>
                      <option value="founder" className="bg-slate-900">ط§ظ„ظ…ط¤ط³ط³ (Founder)</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1">ط§ظ„ط­ط¯ ط§ظ„ظٹظˆظ…ظٹ</label>
                    <input
                      type="number"
                      min={0}
                      max={100000}
                      value={editDraft.dailyCreditsLimit}
                      onChange={(e) =>
                        setEditDraft({ ...editDraft, dailyCreditsLimit: e.target.value })
                      }
                      className="w-full bg-white/[0.06] border border-white/[0.12] rounded-xl px-2.5 py-2 text-xs text-slate-100 tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1">ظ…ط³طھط®ط¯ظ… ط§ظ„ظٹظˆظ…</label>
                    <input
                      type="number"
                      min={0}
                      max={100000}
                      value={editDraft.dailyCreditsUsed}
                      onChange={(e) =>
                        setEditDraft({ ...editDraft, dailyCreditsUsed: e.target.value })
                      }
                      className="w-full bg-white/[0.06] border border-white/[0.12] rounded-xl px-2.5 py-2 text-xs text-slate-100 tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1">ط±طµظٹط¯ ط¥ط¶ط§ظپظٹ</label>
                    <input
                      type="number"
                      min={0}
                      max={1000000}
                      value={editDraft.bonusCredits}
                      onChange={(e) => setEditDraft({ ...editDraft, bonusCredits: e.target.value })}
                      className="w-full bg-white/[0.06] border border-white/[0.12] rounded-xl px-2.5 py-2 text-xs text-slate-100 tabular-nums"
                    />
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <label className="text-[11px] text-slate-400">طھط§ط±ظٹط® ط§ظ†طھظ‡ط§ط، ط§ظ„ط¨ط§ظ‚ط©:</label>
                  <input
                    type="date"
                    dir="ltr"
                    value={editDraft.planExpiresAt}
                    onChange={(e) => setEditDraft({ ...editDraft, planExpiresAt: e.target.value })}
                    className="bg-white/[0.06] border border-white/[0.12] rounded-xl px-2.5 py-1.5 text-xs text-slate-100"
                  />
                  <button
                    type="button"
                    onClick={() => setEditDraft({ ...editDraft, planExpiresAt: addDaysIso(30) })}
                    className="glass-button rounded-lg px-2.5 py-1 text-[11px] text-sky-200"
                  >
                    +30 ظٹظˆظ…
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditDraft({ ...editDraft, planExpiresAt: addDaysIso(90) })}
                    className="glass-button rounded-lg px-2.5 py-1 text-[11px] text-sky-200"
                  >
                    +90 ظٹظˆظ…
                  </button>
                  {editDraft.planExpiresAt && (
                    <button
                      type="button"
                      onClick={() => setEditDraft({ ...editDraft, planExpiresAt: '' })}
                      className="text-[11px] text-slate-400 hover:text-white"
                    >
                      ط¥ط²ط§ظ„ط© ط§ظ„طھط§ط±ظٹط®
                    </button>
                  )}
                </div>
              </div>

              {/* Feature Flags (Feature 8) */}
              <div className="glass-surface rounded-2xl p-4 space-y-2.5">
                <div className="text-xs font-bold text-cyan-200">طµظ„ط§ط­ظٹط§طھ ط§ظ„ظ…ظ…ظٹط²ط§طھ ظ„ظ‡ط°ط§ ط§ظ„ط­ط³ط§ط¨</div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {FEATURE_FLAG_META.map((f) => {
                    const Icon = f.icon;
                    const enabled = editDraft.featureFlags[f.key];
                    return (
                      <button
                        key={f.key}
                        type="button"
                        onClick={() =>
                          setEditDraft({
                            ...editDraft,
                            featureFlags: {
                              ...editDraft.featureFlags,
                              [f.key]: !enabled,
                            },
                          })
                        }
                        className={`flex items-center justify-between gap-2 rounded-xl px-3 py-2 text-xs font-semibold border transition-colors ${
                          enabled
                            ? 'bg-emerald-500/15 border-emerald-400/35 text-emerald-200'
                            : 'bg-red-500/15 border-red-400/35 text-red-200'
                        }`}
                      >
                        <span className="flex items-center gap-1.5">
                          <Icon className="w-3.5 h-3.5" />
                          <span>{f.label}</span>
                        </span>
                        <span className="text-[10px]">{enabled ? 'ظ…ظپط¹ظ‘ظ„' : 'ظ…ظˆظ‚ظˆظپ'}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Personal Prompt */}
              <div>
                <label className="block text-[11px] font-bold text-slate-300 mb-1">
                  ط§ظ„ط¨ط±ظˆظ…ط¨طھ ط§ظ„ط´ط®طµظٹ ظ„ظ„ظ…ط³طھط®ط¯ظ…
                </label>
                <textarea
                  rows={2}
                  maxLength={2000}
                  value={editDraft.userSystemPrompt}
                  onChange={(e) =>
                    setEditDraft({ ...editDraft, userSystemPrompt: e.target.value })
                  }
                  className="w-full bg-white/[0.05] border border-white/[0.12] rounded-xl px-3 py-2 text-xs text-slate-100"
                />
              </div>

              {/* Admin Message & Internal Note */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-[11px] font-bold text-indigo-200 mb-1">
                    ط±ط³ط§ظ„ط© طھظ†ط¨ظٹظ‡ ط´ط®طµظٹط© (طھط¸ظ‡ط± ظ„ظ„ظ…ط³طھط®ط¯ظ… ط¯ط§ط®ظ„ ط§ظ„طھط·ط¨ظٹظ‚)
                  </label>
                  <textarea
                    rows={2}
                    maxLength={500}
                    value={editDraft.adminMessage}
                    onChange={(e) => setEditDraft({ ...editDraft, adminMessage: e.target.value })}
                    placeholder="ظ…ط«ط§ظ„: ط£ظ‡ظ„ط§ظ‹ ط¨ظٹظƒ ظٹط§ ط¨ط·ظ„طŒ طھظ… طھط¬ط¯ظٹط¯ ط¨ط§ظ‚طھظƒ ط¨ظ†ط¬ط§ط­!"
                    className="w-full bg-white/[0.05] border border-white/[0.12] rounded-xl px-3 py-2 text-xs text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-300 mb-1">
                    ظ…ظ„ط§ط­ط¸ط© ط¥ط¯ط§ط±ظٹط© ط¯ط§ط®ظ„ظٹط© (ط®ط§طµط© ط¨ط§ظ„ط£ط¯ظ…ظ† ظپظ‚ط·)
                  </label>
                  <textarea
                    rows={2}
                    maxLength={500}
                    value={editDraft.adminNote}
                    onChange={(e) => setEditDraft({ ...editDraft, adminNote: e.target.value })}
                    placeholder="ظ…ظ„ط§ط­ط¸ط© ط³ط±ظٹط© ظ„طھط°ظƒظ‘ط± ط­ط§ظ„ط© ط§ظ„ط­ط³ط§ط¨ ط£ظˆ ط§ظ„طھط­ظˆظٹظ„ط§طھ..."
                    className="w-full bg-white/[0.05] border border-white/[0.12] rounded-xl px-3 py-2 text-xs text-slate-100"
                  />
                </div>
              </div>

              {/* Ban controls inside Edit modal */}
              {editingUser.role !== 'admin' && editingUser.uid !== auth.currentUser?.uid && (
                <div className="rounded-2xl border border-rose-400/25 bg-rose-500/[0.06] p-4 space-y-2.5">
                  <label className="flex items-center justify-between cursor-pointer">
                    <span className="text-xs font-bold text-rose-200">طھط¬ظ…ظٹط¯ / ط­ط¸ط± ط§ظ„ط­ط³ط§ط¨</span>
                    <input
                      type="checkbox"
                      checked={editDraft.isBanned}
                      onChange={(e) => setEditDraft({ ...editDraft, isBanned: e.target.checked })}
                      className="w-4 h-4 accent-rose-400"
                    />
                  </label>
                  {editDraft.isBanned && (
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      <input
                        type="text"
                        maxLength={300}
                        value={editDraft.banReason}
                        onChange={(e) => setEditDraft({ ...editDraft, banReason: e.target.value })}
                        placeholder="ط³ط¨ط¨ ط§ظ„ط­ط¸ط±..."
                        className="sm:col-span-2 bg-white/[0.06] border border-white/[0.12] rounded-xl px-3 py-2 text-xs text-slate-100"
                      />
                      <input
                        type="date"
                        dir="ltr"
                        value={editDraft.bannedUntil}
                        onChange={(e) => setEditDraft({ ...editDraft, bannedUntil: e.target.value })}
                        className="bg-white/[0.06] border border-white/[0.12] rounded-xl px-3 py-2 text-xs text-slate-100"
                        title="ط§طھط±ظƒظ‡ ظپط§ط±ط؛ط§ظ‹ ظ„ط­ط¸ط± ط¯ط§ط¦ظ…"
                      />
                    </div>
                  )}
                </div>
              )}
            </div>

            <div className="flex items-center justify-end gap-2 px-5 py-4 border-t border-white/[0.08]">
              <button
                type="button"
                onClick={() => setEditingUser(null)}
                className="glass-button rounded-xl px-4 py-2 text-xs font-semibold text-slate-200 min-h-[40px]"
              >
                ط¥ظ„ط؛ط§ط،
              </button>
              <button
                type="button"
                disabled={savingEdit}
                onClick={() => void handleSaveFullEdit()}
                className="flex items-center gap-2 rounded-xl bg-sky-400 hover:bg-sky-300 text-slate-950 font-bold px-6 py-2 text-xs min-h-[40px] disabled:opacity-50"
              >
                {savingEdit ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                <span>ط­ظپط¸ ط¬ظ…ظٹط¹ ط§ظ„طھط¹ط¯ظٹظ„ط§طھ</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL 2: Quick Ban Modal */}
      {banTarget && (
        <div
          className="fixed inset-0 z-[130] bg-slate-950/85 backdrop-blur-md flex items-center justify-center p-4"
          onClick={() => setBanTarget(null)}
        >
          <div
            className="glass-panel rounded-3xl w-full max-w-md p-5 space-y-4 border border-rose-400/30"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-rose-200 flex items-center gap-2">
                <Ban className="w-4 h-4" />
                <span>ط­ط¸ط± ط­ط³ط§ط¨: {banTarget.displayName}</span>
              </h3>
              <button type="button" onClick={() => setBanTarget(null)} className="text-slate-400 hover:text-white">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div>
              <label className="block text-[11px] text-slate-300 mb-1">ط³ط¨ط¨ ط§ظ„ط­ط¸ط± (ظٹط¸ظ‡ط± ظ„ظ„ظ…ط³طھط®ط¯ظ…)</label>
              <textarea
                rows={3}
                maxLength={300}
                value={banReasonDraft}
                onChange={(e) => setBanReasonDraft(e.target.value)}
                placeholder="ظ…ط«ط§ظ„: ظ…ط®ط§ظ„ظپط© ط³ظٹط§ط³ط© ط§ظ„ط§ط³طھط®ط¯ط§ظ…..."
                className="w-full bg-white/[0.06] border border-white/[0.12] rounded-xl px-3 py-2 text-xs text-slate-100"
              />
            </div>
            <div className="space-y-1.5">
              <label className="block text-[11px] text-slate-300">
                طھط§ط±ظٹط® ط§ظ†طھظ‡ط§ط، ط§ظ„ط­ط¸ط± (ط§طھط±ظƒظ‡ ظپط§ط±ط؛ط§ظ‹ ظ„ظ„ط­ط¸ط± ط§ظ„ط¯ط§ط¦ظ…)
              </label>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="date"
                  dir="ltr"
                  value={banUntilDraft}
                  onChange={(e) => setBanUntilDraft(e.target.value)}
                  className="bg-white/[0.06] border border-white/[0.12] rounded-xl px-3 py-1.5 text-xs text-slate-100"
                />
                <button
                  type="button"
                  onClick={() => setBanUntilDraft(addDaysIso(3))}
                  className="glass-button rounded-lg px-2 py-1 text-[11px] text-slate-200"
                >
                  3 ط£ظٹط§ظ…
                </button>
                <button
                  type="button"
                  onClick={() => setBanUntilDraft(addDaysIso(7))}
                  className="glass-button rounded-lg px-2 py-1 text-[11px] text-slate-200"
                >
                  7 ط£ظٹط§ظ…
                </button>
                <button
                  type="button"
                  onClick={() => setBanUntilDraft('')}
                  className="text-[11px] text-rose-300"
                >
                  ط¯ط§ط¦ظ…
                </button>
              </div>
            </div>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setBanTarget(null)}
                className="glass-button rounded-xl px-4 py-2 text-xs text-slate-200"
              >
                ط¥ظ„ط؛ط§ط،
              </button>
              <button
                type="button"
                disabled={updatingUid === banTarget.uid}
                onClick={() => void handleConfirmBan()}
                className="rounded-xl bg-rose-500 hover:bg-rose-400 text-white font-bold px-5 py-2 text-xs disabled:opacity-50"
              >
                طھط£ظƒظٹط¯ ط§ظ„ط­ط¸ط±
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL 3: Personal Admin Message Modal */}
      {messageTarget && (
        <div
          className="fixed inset-0 z-[130] bg-slate-950/85 backdrop-blur-md flex items-center justify-center p-4"
          onClick={() => setMessageTarget(null)}
        >
          <div
            className="glass-panel rounded-3xl w-full max-w-md p-5 space-y-4 border border-indigo-400/30"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-indigo-200 flex items-center gap-2">
                <Send className="w-4 h-4" />
                <span>ط±ط³ط§ظ„ط© طھظ†ط¨ظٹظ‡ ط¥ظ„ظ‰ {messageTarget.displayName}</span>
              </h3>
              <button type="button" onClick={() => setMessageTarget(null)} className="text-slate-400 hover:text-white">
                <X className="w-4 h-4" />
              </button>
            </div>
            <textarea
              rows={3}
              maxLength={500}
              value={messageDraft}
              onChange={(e) => setMessageDraft(e.target.value)}
              placeholder="ط§ظƒطھط¨ ط±ط³ط§ظ„ط© ط³طھط¸ظ‡ط± ظƒط´ط±ظٹط· طھظ†ط¨ظٹظ‡ ط´ط®طµظٹ ط£ط¹ظ„ظ‰ ط§ظ„طھط·ط¨ظٹظ‚ ظ„ظ‡ط°ط§ ط§ظ„ظ…ط³طھط®ط¯ظ… ظپظ‚ط·..."
              className="w-full bg-white/[0.06] border border-white/[0.12] rounded-xl px-3 py-2 text-xs text-slate-100"
            />
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                disabled={updatingUid === messageTarget.uid}
                onClick={() => void handleSendAdminMessage(true)}
                className="text-xs text-rose-300 hover:text-rose-200"
              >
                ظ…ط³ط­ ط§ظ„طھظ†ط¨ظٹظ‡ ط§ظ„ط­ط§ظ„ظٹ
              </button>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setMessageTarget(null)}
                  className="glass-button rounded-xl px-4 py-2 text-xs text-slate-200"
                >
                  ط¥ظ„ط؛ط§ط،
                </button>
                <button
                  type="button"
                  disabled={updatingUid === messageTarget.uid || !messageDraft.trim()}
                  onClick={() => void handleSendAdminMessage(false)}
                  className="rounded-xl bg-indigo-400 hover:bg-indigo-300 text-slate-950 font-bold px-5 py-2 text-xs disabled:opacity-50"
                >
                  ط¥ط±ط³ط§ظ„ ط§ظ„طھظ†ط¨ظٹظ‡
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MODAL 4: Cascade Delete Confirmation Modal */}
      {deleteTarget && (
        <div
          className="fixed inset-0 z-[135] bg-slate-950/90 backdrop-blur-md flex items-center justify-center p-4"
          onClick={() => !deletingUid && setDeleteTarget(null)}
        >
          <div
            className="glass-panel rounded-3xl w-full max-w-md p-5 space-y-4 border border-red-400/40"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start gap-3">
              <AlertTriangle className="w-6 h-6 text-red-400 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <h3 className="text-sm font-extrabold text-red-200">
                  ط­ط°ظپ ظ†ظ‡ط§ط¦ظٹ: {deleteTarget.displayName}
                </h3>
                <p className="text-xs text-slate-300 leading-relaxed">
                  ط³ظٹطھظ… ظ…ط³ط­ ظ…ظ„ظپ ط§ظ„ظ…ط³طھط®ط¯ظ… ظˆظƒظ„ ظ…ط­ط§ط¯ط«ط§طھظ‡ ظˆط±ط³ط§ط¦ظ„ظ‡ ظˆط°ط§ظƒط±طھظ‡ ظˆط³ط¬ظ„ط§طھ ط§ظ„ط­ط±ط§ط³ط© ظˆط­ط¬ط² ط§ط³ظ… ط§ظ„ظ…ط³طھط®ط¯ظ… ظ…ظ† ظ‚ط§ط¹ط¯ط© ط¨ظٹط§ظ†ط§طھ Firestore ظ†ظ‡ط§ط¦ظٹط§ظ‹.
                </p>
                <p className="text-[11px] text-amber-300/90 leading-relaxed">
                  ظ…ظ„ط§ط­ط¸ط©: ط­ط°ظپ ط¨ظٹط§ظ†ط§طھ ط§ظ„ط¯ط®ظˆظ„ ظ†ظپط³ظ‡ط§ ظ…ظ† Firebase Auth ظٹطھط·ظ„ط¨ ظ„ظˆط­ط© Firebase Console ط¹ظ„ظ‰ ط§ظ„ط®ط·ط· ط§ظ„ظ…ط¬ط§ظ†ظٹط©.
                </p>
              </div>
            </div>

            <div>
              <label className="block text-[11px] text-slate-300 mb-1">
                ظ„ظ„طھط£ظƒظٹط¯ ط§ظƒطھط¨ ظƒظ„ظ…ط© <strong className="text-red-300">ط­ط°ظپ</strong> ط¨ط§ظ„ط£ط³ظپظ„:
              </label>
              <input
                type="text"
                value={deleteConfirmText}
                onChange={(e) => setDeleteConfirmText(e.target.value)}
                placeholder="ط­ط°ظپ"
                disabled={Boolean(deletingUid)}
                className="w-full bg-white/[0.06] border border-red-400/35 rounded-xl px-3 py-2 text-xs text-slate-100"
              />
            </div>

            {deleteProgress && (
              <div className="flex items-center gap-2 text-xs text-amber-200">
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>{deleteProgress}</span>
              </div>
            )}

            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={Boolean(deletingUid)}
                onClick={() => setDeleteTarget(null)}
                className="glass-button rounded-xl px-4 py-2 text-xs text-slate-200"
              >
                ط¥ظ„ط؛ط§ط،
              </button>
              <button
                type="button"
                disabled={deleteConfirmText.trim() !== 'ط­ط°ظپ' || Boolean(deletingUid)}
                onClick={() => void handleCascadeDeleteUser()}
                className="flex items-center gap-1.5 rounded-xl bg-red-500 hover:bg-red-400 text-white font-bold px-5 py-2 text-xs disabled:opacity-40"
              >
                {deletingUid ? <Loader2 className="w-4 h-4 animate-spin" /> : <Trash2 className="w-4 h-4" />}
                <span>طھط£ظƒظٹط¯ ط§ظ„ط­ط°ظپ ط§ظ„ظƒط§ظ…ظ„</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL 5: User Details & Data Inspector Modal (Features 4 & 5) */}
      {inspectTarget && (
        <div
          className="fixed inset-0 z-[130] bg-slate-950/85 backdrop-blur-md flex items-center justify-center p-3 sm:p-5"
          onClick={() => setInspectTarget(null)}
        >
          <div
            className="glass-panel rounded-3xl w-full max-w-3xl max-h-[90vh] flex flex-col overflow-hidden border border-cyan-400/25"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2 px-5 py-4 border-b border-white/[0.08]">
              <div>
                <h3 className="text-sm sm:text-base font-extrabold text-slate-100">
                  ظ…ظ„ظپ ظˆط¨ظٹط§ظ†ط§طھ: {inspectTarget.displayName}
                </h3>
                <p className="text-[11px] text-slate-400">
                  {userEmails[inspectTarget.uid] || 'ط¨ط¯ظˆظ† ط¨ط±ظٹط¯ ط¥ظ„ظƒطھط±ظˆظ†ظٹ ظ…ط­ظپظˆط¸'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setInspectTarget(null)}
                className="glass-button rounded-xl p-2 text-slate-300 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex flex-wrap gap-1.5 px-5 py-3 border-b border-white/[0.06]">
              {[
                { id: 'info' as InspectorTab, label: 'ط¨ظٹط§ظ†ط§طھ ط§ظ„ط­ط³ط§ط¨', icon: Mail },
                {
                  id: 'memories' as InspectorTab,
                  label: `ط§ظ„ط°ط§ظƒط±ط© (${inspectorMemories.length})`,
                  icon: Brain,
                },
                {
                  id: 'conversations' as InspectorTab,
                  label: `ط§ظ„ظ…ط­ط§ط¯ط«ط§طھ (${inspectorConvs.length})`,
                  icon: MessageSquare,
                },
                {
                  id: 'guardLogs' as InspectorTab,
                  label: `ط§ظ„ط­ط±ط§ط³ط© (${inspectorGuard.length})`,
                  icon: Camera,
                },
                {
                  id: 'requests' as InspectorTab,
                  label: `ط·ظ„ط¨ط§طھ ط§ظ„ط´ط­ظ† (${requests.filter((r) => r.ownerId === inspectTarget.uid).length})`,
                  icon: Receipt,
                },
              ].map((t) => {
                const Icon = t.icon;
                const act = inspectorTab === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setInspectorTab(t.id)}
                    className={`flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold ${
                      act ? 'bg-cyan-400 text-slate-950' : 'text-slate-300 hover:bg-white/[0.06]'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    <span>{t.label}</span>
                  </button>
                );
              })}
            </div>

            <div className="p-5 overflow-y-auto space-y-3 flex-1">
              {inspectorLoading && (
                <div className="flex items-center justify-center py-8 text-xs text-slate-400 gap-2">
                  <Loader2 className="w-4 h-4 animate-spin text-cyan-300" />
                  <span>ط¬ط§ط±ظٹ طھط­ظ…ظٹظ„ ط§ظ„ط¨ظٹط§ظ†ط§طھ...</span>
                </div>
              )}

              {!inspectorLoading && inspectorTab === 'info' && (
                <div className="space-y-3 text-xs">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div className="glass-surface rounded-2xl p-3 space-y-1">
                      <div className="text-[11px] text-slate-400">ظ…ط¹ط±ظ‘ظپ ط§ظ„ظ…ط³طھط®ط¯ظ… (UID)</div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-[11px] text-slate-100 truncate" dir="ltr">
                          {inspectTarget.uid}
                        </span>
                        <button
                          type="button"
                          onClick={() => void copyText(inspectTarget.uid, 'uid')}
                          className="text-sky-300 hover:text-sky-200 shrink-0"
                          aria-label="ظ†ط³ط® UID"
                        >
                          {copiedKey === 'uid' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                        </button>
                      </div>
                    </div>
                    <div className="glass-surface rounded-2xl p-3 space-y-1">
                      <div className="text-[11px] text-slate-400">ط§ظ„ط¨ط±ظٹط¯ ط§ظ„ط¥ظ„ظƒطھط±ظˆظ†ظٹ ط§ظ„ظ…ط¹ط²ظˆظ„</div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-[11px] text-slate-100 truncate" dir="ltr">
                          {userEmails[inspectTarget.uid] || 'â€”'}
                        </span>
                        {userEmails[inspectTarget.uid] && (
                          <button
                            type="button"
                            onClick={() => void copyText(userEmails[inspectTarget.uid], 'email')}
                            className="text-sky-300 hover:text-sky-200 shrink-0"
                            aria-label="ظ†ط³ط® ط§ظ„ط¥ظٹظ…ظٹظ„"
                          >
                            {copiedKey === 'email' ? (
                              <Check className="w-3.5 h-3.5" />
                            ) : (
                              <Copy className="w-3.5 h-3.5" />
                            )}
                          </button>
                        )}
                      </div>
                    </div>
                    <div className="glass-surface rounded-2xl p-3">
                      <div className="text-[11px] text-slate-400">طھط§ط±ظٹط® ط§ظ„طھط³ط¬ظٹظ„</div>
                      <div className="text-slate-100 mt-0.5 tabular-nums">
                        {formatCreatedAt(inspectTarget.createdAt) || 'â€”'}
                      </div>
                    </div>
                    <div className="glass-surface rounded-2xl p-3">
                      <div className="text-[11px] text-slate-400">ط¢ط®ط± ظ†ط´ط§ط· / طھط­ط¯ظٹط«</div>
                      <div className="text-slate-100 mt-0.5 tabular-nums">
                        {formatCreatedAt(inspectTarget.lastActiveAt || inspectTarget.updatedAt) || 'â€”'}
                      </div>
                    </div>
                  </div>
                  <div className="glass-surface rounded-2xl p-3.5 space-y-1.5">
                    <div className="text-[11px] font-bold text-slate-300">ط­ط§ظ„ط© ط§ظ„ظ…ظ…ظٹط²ط§طھ</div>
                    <div className="flex flex-wrap gap-2">
                      {FEATURE_FLAG_META.map((f) => {
                        const on = inspectTarget.featureFlags?.[f.key] !== false;
                        return (
                          <span
                            key={f.key}
                            className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold border ${
                              on
                                ? 'bg-emerald-500/15 border-emerald-400/35 text-emerald-200'
                                : 'bg-red-500/15 border-red-400/35 text-red-200'
                            }`}
                          >
                            {f.label}: {on ? 'ظ…ظپط¹ظ‘ظ„' : 'ظ…ظˆظ‚ظˆظپ'}
                          </span>
                        );
                      })}
                    </div>
                  </div>
                  {inspectTarget.userSystemPrompt && (
                    <div className="glass-surface rounded-2xl p-3.5">
                      <div className="text-[11px] text-slate-400 mb-1">ط§ظ„ط¨ط±ظˆظ…ط¨طھ ط§ظ„ط´ط®طµظٹ</div>
                      <p className="text-slate-200 leading-relaxed">{inspectTarget.userSystemPrompt}</p>
                    </div>
                  )}
                </div>
              )}

              {!inspectorLoading && inspectorTab === 'memories' && (
                <div className="space-y-2.5">
                  {inspectorMemories.length > 0 && (
                    <div className="flex justify-end">
                      <button
                        type="button"
                        onClick={() => void handleDeleteInspectorItem('all_memories')}
                        className="text-xs text-red-300 hover:text-red-200 flex items-center gap-1"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>ظ…ط³ط­ ظƒظ„ ط§ظ„ط°ط§ظƒط±ط©</span>
                      </button>
                    </div>
                  )}
                  {inspectorMemories.length === 0 ? (
                    <p className="text-xs text-slate-400 text-center py-8">ظ„ط§ طھظˆط¬ط¯ ط­ظ‚ط§ط¦ظ‚ ط°ط§ظƒط±ط© ظ…ط­ظپظˆط¸ط©.</p>
                  ) : (
                    inspectorMemories.map((m) => (
                      <div
                        key={m.id}
                        className="glass-surface rounded-xl p-3 flex items-start justify-between gap-3"
                      >
                        <div className="space-y-1">
                          <span className="text-[10px] text-sky-300 font-bold">{m.category}</span>
                          <p className="text-xs text-slate-100 leading-relaxed">{m.content}</p>
                        </div>
                        <button
                          type="button"
                          onClick={() => void handleDeleteInspectorItem('memory', m.id)}
                          className="text-slate-400 hover:text-red-300 p-1 shrink-0"
                          aria-label="ط­ط°ظپ ظ‡ط°ظ‡ ط§ظ„ط­ظ‚ظٹظ‚ط©"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))
                  )}
                </div>
              )}

              {!inspectorLoading && inspectorTab === 'conversations' && (
                <div className="space-y-3">
                  {selectedConvId ? (
                    <div className="space-y-2.5">
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedConvId(null);
                          setInspectorMsgs([]);
                        }}
                        className="text-xs text-sky-300 hover:text-sky-200"
                      >
                        â†’ ط§ظ„ط¹ظˆط¯ط© ظ„ظ‚ط§ط¦ظ…ط© ط§ظ„ظ…ط­ط§ط¯ط«ط§طھ
                      </button>
                      {inspectorMsgs.length === 0 ? (
                        <p className="text-xs text-slate-400 text-center py-6">ظ„ط§ طھظˆط¬ط¯ ط±ط³ط§ط¦ظ„.</p>
                      ) : (
                        inspectorMsgs.map((msg) => (
                          <div
                            key={msg.id}
                            className={`rounded-xl p-3 flex items-start justify-between gap-3 ${
                              msg.role === 'user'
                                ? 'bg-sky-500/15 border border-sky-400/25'
                                : 'glass-surface'
                            }`}
                          >
                            <div className="space-y-1 min-w-0">
                              <div className="text-[10px] font-bold text-slate-300">
                                {msg.role === 'user' ? 'ط§ظ„ظ…ط³طھط®ط¯ظ…' : 'ط³ط¹ط¯ظˆظ†'}
                                {formatCreatedAt(msg.createdAt)
                                  ? ` آ· ${formatCreatedAt(msg.createdAt)}`
                                  : ''}
                              </div>
                              <p className="text-xs text-slate-100 whitespace-pre-wrap break-words leading-relaxed">
                                {msg.text}
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={() => void handleDeleteInspectorItem('msg', msg.id)}
                              className="text-slate-400 hover:text-red-300 p-1 shrink-0"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ))
                      )}
                    </div>
                  ) : inspectorConvs.length === 0 ? (
                    <p className="text-xs text-slate-400 text-center py-8">ظ„ط§ طھظˆط¬ط¯ ظ…ط­ط§ط¯ط«ط§طھ ط³ط­ط§ط¨ظٹط©.</p>
                  ) : (
                    inspectorConvs.map((c) => (
                      <div
                        key={c.id}
                        className="glass-surface rounded-xl p-3 flex items-center justify-between gap-3"
                      >
                        <button
                          type="button"
                          onClick={() => void loadConvMessages(inspectTarget.uid, c.id)}
                          className="text-right flex-1 min-w-0"
                        >
                          <div className="text-xs font-bold text-slate-100 truncate">{c.title}</div>
                          <div className="text-[11px] text-slate-400 truncate mt-0.5">
                            {c.lastMessage} آ· {c.messageCount} ط±ط³ط§ظ„ط©
                          </div>
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDeleteInspectorItem('conv', c.id)}
                          className="text-slate-400 hover:text-red-300 p-1.5 shrink-0"
                          aria-label="ط­ط°ظپ ط§ظ„ظ…ط­ط§ط¯ط«ط©"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    ))
                  )}
                </div>
              )}

              {!inspectorLoading && inspectorTab === 'guardLogs' && (
                <div className="space-y-2.5">
                  {inspectorGuard.length > 0 && (
                    <div className="flex justify-end">
                      <button
                        type="button"
                        onClick={() => void handleDeleteInspectorItem('all_guard')}
                        className="text-xs text-red-300 hover:text-red-200 flex items-center gap-1"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>ظ…ط³ط­ ظƒظ„ ط³ط¬ظ„ط§طھ ط§ظ„ط­ط±ط§ط³ط©</span>
                      </button>
                    </div>
                  )}
                  {inspectorGuard.length === 0 ? (
                    <p className="text-xs text-slate-400 text-center py-8">ظ„ط§ طھظˆط¬ط¯ ط³ط¬ظ„ط§طھ ط­ط±ط§ط³ط©.</p>
                  ) : (
                    inspectorGuard.map((g) => (
                      <div
                        key={g.id}
                        className="glass-surface rounded-xl p-3 flex items-start justify-between gap-3"
                      >
                        <div className="space-y-1">
                          <div className="text-[10px] font-bold text-amber-300">
                            {g.alertLevel}
                            {formatCreatedAt(g.createdAt) ? ` آ· ${formatCreatedAt(g.createdAt)}` : ''}
                          </div>
                          <p className="text-xs text-slate-100">{g.summary}</p>
                        </div>
                        <button
                          type="button"
                          onClick={() => void handleDeleteInspectorItem('guard', g.id)}
                          className="text-slate-400 hover:text-red-300 p-1 shrink-0"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))
                  )}
                </div>
              )}

              {!inspectorLoading && inspectorTab === 'requests' && (
                <div className="space-y-2.5">
                  {requests.filter((r) => r.ownerId === inspectTarget.uid).length === 0 ? (
                    <p className="text-xs text-slate-400 text-center py-8">
                      ظ„ط§ طھظˆط¬ط¯ ط·ظ„ط¨ط§طھ ط´ط­ظ† ظ„ظ‡ط°ط§ ط§ظ„ظ…ط³طھط®ط¯ظ….
                    </p>
                  ) : (
                    requests
                      .filter((r) => r.ownerId === inspectTarget.uid)
                      .map((r) => (
                        <div key={r.id} className="glass-surface rounded-xl p-3 text-xs space-y-1">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-bold text-slate-100">
                              {r.planName} â€” {r.amountEgp} ط¬.ظ… (+{r.creditsToAdd} ظ†ظ‚ط·ط©)
                            </span>
                            <span className="text-[11px] text-sky-300">{r.status}</span>
                          </div>
                          <div className="text-[11px] text-slate-400" dir="ltr">
                            {r.senderPhone} آ· {formatCreatedAt(r.createdAt)}
                          </div>
                        </div>
                      ))
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Full-size Screenshot Preview Modal */}
      {previewScreenshot && (
        <div
          className="fixed inset-0 z-[140] bg-slate-950/85 backdrop-blur-md flex items-center justify-center p-4"
          onClick={() => setPreviewScreenshot(null)}
        >
          <div
            className="glass-panel rounded-3xl max-w-3xl w-full p-4 space-y-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-slate-100 truncate">{previewScreenshot.title}</h3>
              <button
                type="button"
                onClick={() => setPreviewScreenshot(null)}
                className="glass-button rounded-xl p-2 text-slate-300 hover:text-white"
                aria-label="ط¥ط؛ظ„ط§ظ‚ ط§ظ„ظ…ط¹ط§ظٹظ†ط©"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <img
              src={previewScreenshot.url}
              alt={previewScreenshot.title}
              className="w-full max-h-[75vh] object-contain rounded-2xl bg-slate-950"
            />
          </div>
        </div>
      )}
    </div>
  );
};
