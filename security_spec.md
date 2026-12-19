# Saadoun Security Specification

## Data Invariants
1. User profiles (`/users/{userId}`) cannot contain PII `email`; email is strictly isolated inside `/users/{userId}/private/{docId}`.
2. Users cannot self-assign `role: 'admin'` or upgrade their own `plan` on profile creation or update.
3. Every subcollection document (`memories`, `conversations`, `messages`, `guardLogs`) verifies `ownerId == request.auth.uid` and path wildcard `userId == request.auth.uid`.
4. Messages require the parent conversation document to exist and belong to `request.auth.uid`.
5. Admin privileges require `request.auth.token.email_verified == true` and either the bootstrapped admin email (`ahmedhamamm1001@gmail.com`) or an `/admins/{uid}` document.
6. Global settings (`/settings/{settingId}`) are writable strictly by verified admins.
7. All document IDs match `^[a-zA-Z0-9_-]+$` (max 128 chars), and all strings/numbers are bounded with strict server timestamps (`request.time`).

## Verification Matrix (Dirty Dozen)
1. Self-assigning `role: "admin"` on `/users/{uid}` create -> DENIED.
2. Self-upgrading `plan: "pro"` on `/users/{uid}` update -> DENIED.
3. Shadow ghost field (`isVerified: true`) injected into any document -> DENIED by `hasOnly`.
4. Reading another user's `/users/{otherUid}/private/profile` -> DENIED.
5. Listing `/users` as a non-admin -> DENIED.
6. Email spoofing with `email_verified: false` claiming admin email -> DENIED.
7. Creating a message with spoofed `ownerId` -> DENIED.
8. Creating an orphaned message under a nonexistent conversation -> DENIED by parent `exists()`.
9. Writing `/settings/globalConfig` as a regular user -> DENIED.
10. Overlong string (> maxLength) in `text` or `content` -> DENIED.
11. Client-forged timestamp (`createdAt != request.time`) -> DENIED.
12. Invalid path ID containing special characters or >128 chars -> DENIED by `isValidId()`.
