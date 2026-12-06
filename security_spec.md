# Al-Nisab Firestore Security Specification

## 1. Data Invariants
- Every private profile document at `/users/{userId}/private/{docId}` (where `docId == "info"`) can only be read or written by the verified owner (`request.auth.uid == userId` and `request.auth.token.email_verified == true`), and `uid` in the document must equal `request.auth.uid`.
- Every diagnostic summary document at `/users/{userId}/diagnostics/{diagnosticId}` can only be read, created, updated, or deleted by the verified owner (`request.auth.uid == userId` and `request.auth.token.email_verified == true`), and `ownerId` must equal `request.auth.uid` and remain immutable.
- All document IDs (`userId`, `diagnosticId`) must match `^[a-zA-Z0-9_-]+$` and be at most 128 characters.
- Server timestamps (`request.time`) are strictly enforced for `createdAt` on create and `updatedAt` on update.

## 2. Adversarial Payloads ("Dirty Dozen" Scenarios)
1. Unauthenticated read on `/users/u1/private/info` -> `PERMISSION_DENIED`
2. Cross-user read on `/users/u2/private/info` signed in as `u1` -> `PERMISSION_DENIED`
3. Unverified email (`email_verified: false`) creating `/users/u1/private/info` -> `PERMISSION_DENIED`
4. Shadow field injection (`isAdmin: true`) in `/users/u1/private/info` -> `PERMISSION_DENIED`
5. Identity spoofing (`uid: "u2"`) under `/users/u1/private/info` -> `PERMISSION_DENIED`
6. Invalid `docId` (`/users/u1/private/other`) -> `PERMISSION_DENIED`
7. Oversized `storeName` (> 120 chars) -> `PERMISSION_DENIED`
8. Client-forged `createdAt` timestamp (not equal to `request.time`) -> `PERMISSION_DENIED`
9. Mutating immutable `createdAt` or `uid` on update -> `PERMISSION_DENIED`
10. Cross-user list query on `/users/u2/diagnostics` signed in as `u1` -> `PERMISSION_DENIED`
11. Resource ID poisoning (`diagnosticId` > 128 chars or containing `$`/`.`) -> `PERMISSION_DENIED`
12. Deleting another user's diagnostic summary -> `PERMISSION_DENIED`
