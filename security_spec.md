# Security Specification — FloorGrid IT

## 1. Data Invariants
1. Every floor document under `/users/{userId}/floors/{floorId}` is owned strictly by `userId` (`ownerId == request.auth.uid`).
2. Every workstation edit under `/users/{userId}/floors/{floorId}/edits/{cellKey}` requires the parent floor document to exist (`exists(...)`), and `ownerId == userId == request.auth.uid` and `floorId` matches the path wildcard.
3. No unauthenticated or cross-user read, list, create, update, or delete is permitted.
4. All writes require verified email (`request.auth.token.email_verified == true`).
5. All document IDs (`userId`, `floorId`, `cellKey`) match `^[a-zA-Z0-9_\-]+$` and are `<= 128` characters (floorId `<= 64`).
6. All strings are strictly type-checked and length-bounded according to `firebase-blueprint.json`.
7. `updatedAt` must equal server `request.time`.
8. `ownerId`, `floorId`, `row`, and `col` are immutable after creation.

## 2. The "Dirty Dozen" Attack Payloads (All Must Return PERMISSION_DENIED)
1. **Cross-user read**: User B attempts `get` on `/users/userA/floors/floor-3`.
2. **Cross-user list**: User B attempts `list` on `/users/userA/floors/floor-3/edits`.
3. **Owner spoofing on create**: User A creates `/users/userA/floors/floor-3` with `ownerId: "userB"`.
4. **Unverified email write**: User A with `email_verified: false` attempts to write a workstation edit.
5. **Shadow / ghost field injection**: User A creates/updates a workstation edit with `isAdmin: true`.
6. **Orphaned edit without parent floor**: User A creates `/users/userA/floors/missing/edits/r8_c10` when parent floor doc does not exist.
7. **Immutable field tampering**: User A updates `row` or `col` or `ownerId` on an existing workstation edit.
8. **Forged client timestamp**: User A sends `updatedAt: new Date("2020-01-01")` instead of `serverTimestamp()`.
9. **Resource poisoning (oversized string)**: User A writes a 5,000-character `notes` or `cpuSerial` string.
10. **ID poisoning**: User A writes to `/users/userA/floors/bad$id!space`.
11. **Type poisoning**: User A updates `portNumber` to boolean `true` or `offsetRow` to string `"1"`.
12. **Out-of-bounds offset**: User A sets `offsetRow: 99999` or `rowCount: -5`.
