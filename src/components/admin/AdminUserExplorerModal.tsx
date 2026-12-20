import React, { useCallback, useEffect, useState } from 'react';
import {
  X,
  Mail,
  Calendar,
  Clock,
  Receipt,
  Brain,
  MessageSquare,
  Camera,
  Trash2,
  Loader2,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
} from 'firebase/firestore';
import { db } from '../../lib/firebase';
import { RechargeRequestRecord, UserProfileRecord } from '../../types';
import { formatDateAr } from './adminUserUtils';
import { writeAuditLog } from './auditLog';

interface AdminUserExplorerModalProps {
  user: UserProfileRecord | null;
  requests: RechargeRequestRecord[];
  onClose: () => void;
  onEmailLoaded?: (uid: string, email: string) => void;
}

type ExplorerTab = 'overview' | 'memories' | 'conversations' | 'guard';

interface MemoryDoc {
  id: string;
  content: string;
  category: string;
  createdAt?: unknown;
}

interface ConvDoc {
  id: string;
  title: string;
  lastMessage: string;
  messageCount: number;
  updatedAt?: unknown;
}

interface MsgDoc {
  id: string;
  role: string;
  text: string;
  createdAt?: unknown;
}

interface GuardDoc {
  id: string;
  alertLevel: string;
  summary: string;
  recognized: boolean;
  createdAt?: unknown;
}

export const AdminUserExplorerModal: React.FC<AdminUserExplorerModalProps> = ({
  user,
  requests,
  onClose,
  onEmailLoaded,
}) => {
  const [tab, setTab] = useState<ExplorerTab>('overview');
  const [email, setEmail] = useState<string>('');
  const [loadingEmail, setLoadingEmail] = useState(false);

  const [memories, setMemories] = useState<MemoryDoc[]>([]);
  const [convs, setConvs] = useState<ConvDoc[]>([]);
  const [msgsByConv, setMsgsByConv] = useState<Record<string, MsgDoc[]>>({});
  const [openConvId, setOpenConvId] = useState<string | null>(null);
  const [guardLogs, setGuardLogs] = useState<GuardDoc[]>([]);
  const [loadingData, setLoadingData] = useState(false);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadAllForUser = useCallback(async (uid: string) => {
    setLoadingEmail(true);
    setLoadingData(true);
    setError(null);
    try {
      const [privSnap, memSnap, convSnap, guardSnap] = await Promise.all([
        getDoc(doc(db, 'users', uid, 'private', 'profile')).catch(() => null),
        getDocs(query(collection(db, 'users', uid, 'memories'), limit(100))).catch(() => null),
        getDocs(query(collection(db, 'users', uid, 'conversations'), limit(60))).catch(() => null),
        getDocs(query(collection(db, 'users', uid, 'guardLogs'), limit(100))).catch(() => null),
      ]);

      if (privSnap && privSnap.exists()) {
        const em = String(privSnap.data().email || '');
        setEmail(em);
        if (em && onEmailLoaded) onEmailLoaded(uid, em);
      } else {
        setEmail('');
      }

      const memRows: MemoryDoc[] = [];
      memSnap?.forEach((d) => memRows.push({ id: d.id, ...(d.data() as Omit<MemoryDoc, 'id'>) }));
      setMemories(memRows);

      const convRows: ConvDoc[] = [];
      convSnap?.forEach((d) => convRows.push({ id: d.id, ...(d.data() as Omit<ConvDoc, 'id'>) }));
      setConvs(convRows);

      const guardRows: GuardDoc[] = [];
      guardSnap?.forEach((d) => guardRows.push({ id: d.id, ...(d.data() as Omit<GuardDoc, 'id'>) }));
      setGuardLogs(guardRows);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحميل تفاصيل الحساب.');
    } finally {
      setLoadingEmail(false);
      setLoadingData(false);
    }
  }, [onEmailLoaded]);

  useEffect(() => {
    if (!user) return;
    setTab('overview');
    setOpenConvId(null);
    setMsgsByConv({});
    void loadAllForUser(user.uid);
  }, [user, loadAllForUser]);

  if (!user) return null;

  const userRequests = requests.filter((r) => r.ownerId === user.uid);

  const toggleConversation = async (convId: string) => {
    if (openConvId === convId) {
      setOpenConvId(null);
      return;
    }
    setOpenConvId(convId);
    if (msgsByConv[convId]) return;
    setBusyKey(`load_${convId}`);
    try {
      const snap = await getDocs(
        query(collection(db, 'users', user.uid, 'conversations', convId, 'messages'), orderBy('createdAt', 'asc'), limit(120))
      );
      const rows: MsgDoc[] = [];
      snap.forEach((d) => rows.push({ id: d.id, ...(d.data() as Omit<MsgDoc, 'id'>) }));
      setMsgsByConv((prev) => ({ ...prev, [convId]: rows }));
    } catch {
      const snap = await getDocs(
        query(collection(db, 'users', user.uid, 'conversations', convId, 'messages'), limit(120))
      );
      const rows: MsgDoc[] = [];
      snap.forEach((d) => rows.push({ id: d.id, ...(d.data() as Omit<MsgDoc, 'id'>) }));
      setMsgsByConv((prev) => ({ ...prev, [convId]: rows }));
    } finally {
      setBusyKey(null);
    }
  };

  const handleDeleteMemory = async (mem: MemoryDoc) => {
    setBusyKey(`mem_${mem.id}`);
    try {
      await deleteDoc(doc(db, 'users', user.uid, 'memories', mem.id));
      setMemories((prev) => prev.filter((m) => m.id !== mem.id));
      await writeAuditLog({
        action: 'explorer_delete',
        targetUid: user.uid,
        targetName: user.displayName,
        summary: `حذف ذكرى من حساب ${user.displayName}`,
        oldValue: mem.content.slice(0, 120),
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر حذف الذكرى.');
    } finally {
      setBusyKey(null);
    }
  };

  const handleDeleteGuard = async (log: GuardDoc) => {
    setBusyKey(`guard_${log.id}`);
    try {
      await deleteDoc(doc(db, 'users', user.uid, 'guardLogs', log.id));
      setGuardLogs((prev) => prev.filter((g) => g.id !== log.id));
      await writeAuditLog({
        action: 'explorer_delete',
        targetUid: user.uid,
        targetName: user.displayName,
        summary: `حذف سجل كاميرا/حراسة من حساب ${user.displayName}`,
        oldValue: log.summary.slice(0, 120),
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر حذف السجل.');
    } finally {
      setBusyKey(null);
    }
  };

  const handleDeleteMessage = async (convId: string, msg: MsgDoc) => {
    setBusyKey(`msg_${msg.id}`);
    try {
      await deleteDoc(doc(db, 'users', user.uid, 'conversations', convId, 'messages', msg.id));
      setMsgsByConv((prev) => ({
        ...prev,
        [convId]: (prev[convId] || []).filter((m) => m.id !== msg.id),
      }));
      await writeAuditLog({
        action: 'explorer_delete',
        targetUid: user.uid,
        targetName: user.displayName,
        summary: `حذف رسالة داخل محادثة للمستخدم ${user.displayName}`,
        oldValue: msg.text.slice(0, 120),
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر حذف الرسالة.');
    } finally {
      setBusyKey(null);
    }
  };

  const handleDeleteConversation = async (conv: ConvDoc) => {
    setBusyKey(`conv_${conv.id}`);
    try {
      const msgSnap = await getDocs(
        collection(db, 'users', user.uid, 'conversations', conv.id, 'messages')
      );
      await Promise.all(msgSnap.docs.map((m) => deleteDoc(m.ref)));
      await deleteDoc(doc(db, 'users', user.uid, 'conversations', conv.id));
      setConvs((prev) => prev.filter((c) => c.id !== conv.id));
      if (openConvId === conv.id) setOpenConvId(null);
      await writeAuditLog({
        action: 'explorer_delete',
        targetUid: user.uid,
        targetName: user.displayName,
        summary: `حذف محادثة كاملة (${conv.title}) للمستخدم ${user.displayName}`,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر حذف المحادثة.');
    } finally {
      setBusyKey(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[120] bg-slate-950/80 backdrop-blur-md flex items-center justify-center p-3 sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-label={`مستكشف حساب ${user.displayName}`}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="glass-panel rounded-3xl w-full max-w-4xl max-h-[92dvh] flex flex-col overflow-hidden shadow-2xl">
        <div className="flex items-start justify-between gap-3 p-5 border-b border-white/[0.08]">
          <div className="min-w-0">
            <h2 className="text-base sm:text-lg font-extrabold text-slate-100 truncate">
              تفاصيل ومستكشف حساب: {user.displayName || 'مستخدم'}
            </h2>
            <p className="text-[11px] text-slate-400 font-mono truncate" dir="ltr">
              {user.uid}{user.username ? ` • @${user.username}` : ''}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="glass-button p-2 rounded-xl text-slate-300 hover:text-white shrink-0"
            aria-label="إغلاق"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Tabs */}
        <div className="flex flex-wrap gap-1.5 px-5 pt-3 pb-2 border-b border-white/[0.06] text-xs font-bold">
          <button
            type="button"
            onClick={() => setTab('overview')}
            className={`rounded-xl px-3.5 py-2 flex items-center gap-1.5 ${tab === 'overview' ? 'bg-sky-400 text-slate-950' : 'glass-button text-slate-300'}`}
          >
            <Mail className="w-3.5 h-3.5" />
            <span>البيانات والشحن ({userRequests.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('memories')}
            className={`rounded-xl px-3.5 py-2 flex items-center gap-1.5 ${tab === 'memories' ? 'bg-sky-400 text-slate-950' : 'glass-button text-slate-300'}`}
          >
            <Brain className="w-3.5 h-3.5" />
            <span>الذاكرة ({memories.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('conversations')}
            className={`rounded-xl px-3.5 py-2 flex items-center gap-1.5 ${tab === 'conversations' ? 'bg-sky-400 text-slate-950' : 'glass-button text-slate-300'}`}
          >
            <MessageSquare className="w-3.5 h-3.5" />
            <span>المحادثات ({convs.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('guard')}
            className={`rounded-xl px-3.5 py-2 flex items-center gap-1.5 ${tab === 'guard' ? 'bg-sky-400 text-slate-950' : 'glass-button text-slate-300'}`}
          >
            <Camera className="w-3.5 h-3.5" />
            <span>الحراسة ({guardLogs.length})</span>
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {error && (
            <div className="rounded-2xl bg-red-500/15 border border-red-400/30 px-4 py-2.5 text-xs text-red-200">
              {error}
            </div>
          )}

          {loadingData && tab !== 'overview' ? (
            <div className="flex items-center justify-center py-12 text-xs text-slate-400 gap-2">
              <Loader2 className="w-4 h-4 animate-spin text-sky-300" />
              <span>جاري التحميل...</span>
            </div>
          ) : tab === 'overview' ? (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div className="glass-surface rounded-2xl p-4 space-y-1">
                  <div className="text-slate-400 flex items-center gap-1.5">
                    <Mail className="w-3.5 h-3.5 text-sky-300" />
                    <span>البريد الإلكتروني (المسار المعزول)</span>
                  </div>
                  <div className="font-mono font-bold text-slate-100 break-all" dir="ltr">
                    {loadingEmail ? 'جاري القراءة...' : email || 'غير محفوظ بعد'}
                  </div>
                </div>
                <div className="glass-surface rounded-2xl p-4 space-y-1">
                  <div className="text-slate-400 flex items-center gap-1.5">
                    <Calendar className="w-3.5 h-3.5 text-emerald-300" />
                    <span>تاريخ التسجيل</span>
                  </div>
                  <div className="font-bold text-slate-100">{formatDateAr(user.createdAt)}</div>
                </div>
                <div className="glass-surface rounded-2xl p-4 space-y-1">
                  <div className="text-slate-400 flex items-center gap-1.5">
                    <Clock className="w-3.5 h-3.5 text-amber-300" />
                    <span>آخر نشاط / تحديث</span>
                  </div>
                  <div className="font-bold text-slate-100">
                    {formatDateAr(user.updatedAt)} {user.lastCreditDate ? `• (${user.lastCreditDate})` : ''}
                  </div>
                </div>
                <div className="glass-surface rounded-2xl p-4 space-y-1">
                  <div className="text-slate-400 flex items-center gap-1.5">
                    <Receipt className="w-3.5 h-3.5 text-violet-300" />
                    <span>الباقة وتاريخ الانتهاء</span>
                  </div>
                  <div className="font-bold text-slate-100">
                    {user.plan?.toUpperCase() || 'FREE'}
                    {user.planExpiresAt ? ` • ينتهي: ${formatDateAr(user.planExpiresAt)}` : ' • بدون تاريخ انتهاء'}
                  </div>
                </div>
              </div>

              <div className="glass-surface rounded-2xl p-4 space-y-3">
                <h3 className="text-xs font-bold text-slate-100">سجل طلبات الشحن الخاصة بهذا المستخدم</h3>
                {userRequests.length === 0 ? (
                  <p className="text-xs text-slate-400">لا توجد طلبات شحن لهذا الحساب.</p>
                ) : (
                  <div className="space-y-2">
                    {userRequests.map((r) => (
                      <div key={r.id} className="rounded-xl bg-white/[0.04] border border-white/[0.06] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                        <div>
                          <div className="font-bold text-slate-100">
                            {r.planName} — {r.amountEgp} ج.م (+{r.creditsToAdd} نقطة)
                          </div>
                          <div className="text-[11px] text-slate-400" dir="ltr">
                            {r.senderPhone} • {formatDateAr(r.createdAt)}
                          </div>
                        </div>
                        <span
                          className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
                            r.status === 'approved'
                              ? 'bg-emerald-500/20 text-emerald-300'
                              : r.status === 'rejected'
                                ? 'bg-red-500/20 text-red-300'
                                : 'bg-amber-500/20 text-amber-200'
                          }`}
                        >
                          {r.status === 'approved' ? 'مقبول' : r.status === 'rejected' ? 'مرفوض' : 'معلق'}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          ) : tab === 'memories' ? (
            memories.length === 0 ? (
              <p className="text-xs text-slate-400 text-center py-10">لا توجد ذكريات محفوظة لهذا المستخدم.</p>
            ) : (
              <div className="space-y-2">
                {memories.map((m) => (
                  <div key={m.id} className="glass-surface rounded-2xl px-4 py-3 flex items-start justify-between gap-3 text-xs">
                    <div className="min-w-0">
                      <p className="text-slate-100 leading-relaxed">{m.content}</p>
                      <p className="text-[11px] text-slate-400 mt-1">
                        التصنيف: {m.category} • {formatDateAr(m.createdAt)}
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={busyKey === `mem_${m.id}`}
                      onClick={() => void handleDeleteMemory(m)}
                      className="p-2 rounded-xl text-red-300 hover:bg-red-500/15 shrink-0 disabled:opacity-40"
                      aria-label="حذف الذكرى"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>
            )
          ) : tab === 'conversations' ? (
            convs.length === 0 ? (
              <p className="text-xs text-slate-400 text-center py-10">لا توجد محادثات لهذا المستخدم.</p>
            ) : (
              <div className="space-y-2.5">
                {convs.map((c) => {
                  const isOpen = openConvId === c.id;
                  const msgs = msgsByConv[c.id] || [];
                  return (
                    <div key={c.id} className="glass-surface rounded-2xl overflow-hidden border border-white/[0.06]">
                      <div className="px-4 py-3 flex items-center justify-between gap-3">
                        <button
                          type="button"
                          onClick={() => void toggleConversation(c.id)}
                          className="flex-1 text-right min-w-0 flex items-center gap-2"
                        >
                          {isOpen ? <ChevronUp className="w-4 h-4 text-sky-300 shrink-0" /> : <ChevronDown className="w-4 h-4 text-slate-400 shrink-0" />}
                          <div className="min-w-0">
                            <div className="text-xs font-bold text-slate-100 truncate">{c.title}</div>
                            <div className="text-[11px] text-slate-400 truncate">
                              {c.lastMessage || '—'} • {c.messageCount} رسالة
                            </div>
                          </div>
                        </button>
                        <button
                          type="button"
                          disabled={busyKey === `conv_${c.id}`}
                          onClick={() => void handleDeleteConversation(c)}
                          className="p-2 rounded-xl text-red-300 hover:bg-red-500/15 shrink-0 disabled:opacity-40"
                          title="حذف المحادثة بالكامل"
                          aria-label="حذف المحادثة"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                      {isOpen && (
                        <div className="border-t border-white/[0.06] p-3 space-y-2 bg-slate-950/40 max-h-72 overflow-y-auto">
                          {busyKey === `load_${c.id}` ? (
                            <div className="text-center text-xs text-slate-400 py-4">جاري تحميل الرسائل...</div>
                          ) : msgs.length === 0 ? (
                            <div className="text-center text-xs text-slate-400 py-4">لا توجد رسائل.</div>
                          ) : (
                            msgs.map((msg) => (
                              <div key={msg.id} className="rounded-xl bg-white/[0.04] px-3 py-2 flex items-start justify-between gap-2 text-xs">
                                <div className="min-w-0">
                                  <span className={`font-bold ${msg.role === 'user' ? 'text-sky-300' : 'text-emerald-300'}`}>
                                    {msg.role === 'user' ? 'المستخدم: ' : 'الروبوت: '}
                                  </span>
                                  <span className="text-slate-200 whitespace-pre-wrap break-words">{msg.text.slice(0, 400)}</span>
                                </div>
                                <button
                                  type="button"
                                  disabled={busyKey === `msg_${msg.id}`}
                                  onClick={() => void handleDeleteMessage(c.id, msg)}
                                  className="p-1.5 rounded-lg text-red-300 hover:bg-red-500/15 shrink-0"
                                  aria-label="حذف الرسالة"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            ))
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )
          ) : guardLogs.length === 0 ? (
            <p className="text-xs text-slate-400 text-center py-10">لا توجد سجلات كاميرا أو حراسة لهذا المستخدم.</p>
          ) : (
            <div className="space-y-2">
              {guardLogs.map((g) => (
                <div key={g.id} className="glass-surface rounded-2xl px-4 py-3 flex items-start justify-between gap-3 text-xs">
                  <div className="min-w-0">
                    <div className="font-bold text-slate-100">{g.summary || 'رصد كاميرا'}</div>
                    <div className="text-[11px] text-slate-400 mt-1">
                      المستوى: {g.alertLevel} • {g.recognized ? 'مُعرّف' : 'غير مُعرّف'} • {formatDateAr(g.createdAt)}
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={busyKey === `guard_${g.id}`}
                    onClick={() => void handleDeleteGuard(g)}
                    className="p-2 rounded-xl text-red-300 hover:bg-red-500/15 shrink-0 disabled:opacity-40"
                    aria-label="حذف السجل"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
