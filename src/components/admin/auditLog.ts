import { doc, serverTimestamp, setDoc } from 'firebase/firestore';
import { auth, db } from '../../lib/firebase';
import { AuditLogRecord } from '../../types';

export async function writeAuditLog(entry: {
  action: AuditLogRecord['action'];
  targetUid: string;
  targetName: string;
  summary: string;
  oldValue?: string;
  newValue?: string;
}): Promise<void> {
  const adminUser = auth.currentUser;
  if (!adminUser) return;
  const id = `log_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const payload: Record<string, unknown> = {
    id,
    action: entry.action,
    targetUid: String(entry.targetUid || '').slice(0, 128),
    targetName: String(entry.targetName || 'مستخدم').slice(0, 100),
    adminUid: adminUser.uid,
    adminEmail: String(adminUser.email || '').slice(0, 160),
    summary: String(entry.summary || '').slice(0, 500),
    createdAt: serverTimestamp(),
  };
  if (entry.oldValue !== undefined) {
    payload.oldValue = String(entry.oldValue).slice(0, 400);
  }
  if (entry.newValue !== undefined) {
    payload.newValue = String(entry.newValue).slice(0, 400);
  }
  try {
    await setDoc(doc(db, 'auditLogs', id), payload);
  } catch (err) {
    console.warn('Audit log write skipped:', err);
  }
}
