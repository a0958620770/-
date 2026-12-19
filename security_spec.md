# Firestore Security Specification (Phase 0)

## 1. Data Invariants
1. **Strict Ownership**: A document at `/users/{userId}` can only be read, created, updated, or deleted by the authenticated user whose `request.auth.uid == userId`.
2. **No Enumeration / Query Scraping**: `list` operations on `/users` are strictly denied (`allow list: if false`).
3. **Verified Identity for Writes**: All write operations require `request.auth.token.email_verified == true`.
4. **Schema & Boundary Integrity**: Every string field enforces strict `.size()` caps (`displayName` 1..80, `photoURL` 0..500, `uid` 1..128 matching `^[a-zA-Z0-9_\-]+$`), numeric stats are bounded integers (`0..1000000`, `bestNanjingPct` `0..100`), `lastOrder` is restricted to the 6-value enum, and shadow/ghost keys are rejected via `hasOnly()`.
5. **Temporal & Immutability Integrity**: `createdAt` must equal `request.time` on create and remain immutable on update; `uid` is immutable on update; `updatedAt` must equal `request.time` on create and update.

## 2. The "Dirty Dozen" Adversarial Payloads (All Must Return `PERMISSION_DENIED`)
1. **Unauthenticated Read**: `get /users/alice` with `auth == null`.
2. **Cross-User Read (PII/Profile Leak)**: `get /users/alice` while signed in as `bob`.
3. **Collection Enumeration**: `list /users` while signed in as `alice`.
4. **Unverified Email Write**: `create /users/alice` with `auth.uid == 'alice'` and `auth.token.email_verified == false`.
5. **Identity Spoofing on Create**: `create /users/alice` with `{ uid: 'bob', ... }` while signed in as `alice`.
6. **Shadow / Ghost Field Injection**: `create /users/alice` including `{ isAdmin: true }` or `{ role: 'superadmin' }`.
7. **ID Poisoning**: `create /users/../../admin$bad` (violates `isValidId`).
8. **Resource Exhaustion String**: `update /users/alice` with `displayName` of 5,000 characters.
9. **Out-of-Bounds Value Poisoning**: `update /users/alice` with `bestNanjingPct: 999` or `bestEnemyKills: -5`.
10. **Invalid Enum Injection**: `update /users/alice` with `lastOrder: 'nuke_everything'`.
11. **Immutable Field Tampering**: `update /users/alice` modifying `createdAt` or `uid`.
12. **Client-Forged Timestamp**: `create` or `update /users/alice` with `updatedAt` set to a client-chosen past timestamp instead of `request.time`.
