export interface LinkedAuthStatus {
  hasGoogle: boolean;
  hasPassword: boolean;
  email: string;
  isSyntheticEmail: boolean;
}

const USERNAME_PATTERN = /^[a-z0-9_.-]{3,40}$/;

export function sanitizeUsernameInput(raw: string): string {
  return String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_.-]/g, '')
    .slice(0, 40);
}

export function isValidUsername(username: string): boolean {
  return USERNAME_PATTERN.test(username);
}

export function isSyntheticLocalEmail(email?: string | null): boolean {
  if (!email) return false;
  return email.trim().toLowerCase().endsWith('@user.saadoun.local');
}

export function getSyntheticEmailForUsername(cleanUsername: string): string {
  return `${cleanUsername}@user.saadoun.local`;
}

/**
 * Determines which Firebase Auth providers are linked to the current user
 * and whether they have a real email (e.g. Gmail) vs synthetic username email.
 */
export function inspectLinkedProviders(
  providerData: Array<{ providerId?: string | null; email?: string | null }> | null | undefined,
  email?: string | null
): LinkedAuthStatus {
  const list = providerData || [];
  const ids = new Set(
    list.map((p) => String(p?.providerId || '').toLowerCase()).filter(Boolean)
  );
  const googleEmail =
    list.find((p) => String(p?.providerId || '').toLowerCase() === 'google.com' && p?.email)?.email || '';
  const anyProviderEmail = list.find((p) => p?.email)?.email || '';
  const rawEmail = (email || '').trim();
  const preferredEmail =
    rawEmail && !isSyntheticLocalEmail(rawEmail)
      ? rawEmail
      : (googleEmail || anyProviderEmail || rawEmail).trim();
  return {
    hasGoogle: ids.has('google.com'),
    hasPassword: ids.has('password'),
    email: preferredEmail,
    isSyntheticEmail: isSyntheticLocalEmail(preferredEmail),
  };
}

/**
 * Detects when a user signed into a separate unverified email/password account
 * that shares the owner/admin email address instead of the verified Google account.
 */
export function isUnverifiedAdminEmailAccount(
  email: string | null | undefined,
  emailVerified: boolean | null | undefined,
  adminEmail: string
): boolean {
  if (!email || !adminEmail) return false;
  return email.trim().toLowerCase() === adminEmail.trim().toLowerCase() && !emailVerified;
}

/**
 * Resolves the sign-in identifier entered by the user:
 * - Leading `@` (e.g. `@ahmed`) is treated as a username.
 * - Otherwise if it contains `@`, treat it as a direct email address (e.g. Google Gmail).
 * - Otherwise, sanitize it as a username to look up in Firestore `usernames/{username}`.
 */
export function classifyLoginIdentifier(raw: string): {
  kind: 'email' | 'username' | 'invalid';
  value: string;
} {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return { kind: 'invalid', value: '' };
  if (trimmed.startsWith('@')) {
    const cleanUser = sanitizeUsernameInput(trimmed.slice(1));
    return isValidUsername(cleanUser)
      ? { kind: 'username', value: cleanUser }
      : { kind: 'invalid', value: cleanUser };
  }
  if (trimmed.includes('@')) {
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)
      ? { kind: 'email', value: trimmed.toLowerCase() }
      : { kind: 'invalid', value: trimmed };
  }
  const cleanUser = sanitizeUsernameInput(trimmed);
  return isValidUsername(cleanUser)
    ? { kind: 'username', value: cleanUser }
    : { kind: 'invalid', value: cleanUser };
}

export function getArabicAccountLinkError(err: unknown): string {
  const code = (err as { code?: string })?.code || '';
  if (code.includes('provider-already-linked')) {
    return 'طريقة الدخول هذه مربوطة بحسابك بالفعل.';
  }
  if (code.includes('credential-already-in-use')) {
    return 'يوجد حساب منفصل آخر مرتبط بهذا البريد أو بحساب Google بالفعل. إذا ظهر لك حساب مكرر، احذف الحساب المكرر غير الموثق من Firebase Console > Authentication > Users ثم أعد الربط هنا ليتم التوحيد على نفس الحساب الأصلي.';
  }
  if (code.includes('email-already-in-use')) {
    return 'هذا البريد مسجل بالفعل بحساب آخر. سجّل دخولك بـ Google الأصلي أولاً ثم افتح إعدادات حسابك > الأمان والدخول لربط كلمة المرور واسم المستخدم على نفس الحساب.';
  }
  if (code.includes('requires-recent-login')) {
    return 'لأمان حسابك، سجّل تأكيد هويتك (بإعادة الدخول بـ Google أو كلمة المرور الحالية) ثم أعد المحاولة.';
  }
  if (code.includes('wrong-password') || code.includes('invalid-credential')) {
    return 'كلمة المرور الحالية أو بيانات الدخول غير صحيحة.';
  }
  if (code.includes('weak-password')) {
    return 'كلمة المرور ضعيفة، اختر كلمة مرور من 6 أحرف على الأقل.';
  }
  if (code.includes('operation-not-allowed')) {
    return 'تفعيل الدخول بالبريد وكلمة المرور غير مفعّل بعد في Firebase Console (Authentication > Sign-in method > Email/Password).';
  }
  if (code.includes('popup-closed-by-user')) {
    return 'تم إغلاق نافذة التأكيد قبل إتمام العملية.';
  }
  if (code.includes('popup-blocked')) {
    return 'المتصفح حظر النافذة المنبثقة. اسمح بالنوافذ المنبثقة لهذا الموقع وحاول مجدداً.';
  }
  if (code.includes('too-many-requests')) {
    return 'محاولات كثيرة متتالية، انتظر قليلاً ثم أعد المحاولة.';
  }
  if (code.includes('network-request-failed')) {
    return 'تعذر الاتصال بخادم المصادقة، تأكد من اتصالك بالإنترنت.';
  }
  return err instanceof Error ? err.message : 'تعذر إتمام عملية الربط حالياً.';
}
