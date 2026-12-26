# Firestore Security Specification

## Data Invariants
1. User preferences at `/users/{userId}` are strictly private to the authenticated, email-verified owner matching `userId`. No list access is permitted.
2. Episodes at `/episodes/{episodeId}` contain no PII (no email, phone, or credentials). Only the creator's UID (`ownerId`) and public display label (`authorName`) are stored.
3. Episode documents never store binary/base64 audio blobs (staying well within Firestore size and quota limits).
4. Episodes default to `visibility: "private"`. Only the owner can read, update, or delete private episodes. Any visitor may read or list episodes explicitly marked `visibility: "shared"`.
5. `id`, `ownerId`, and `createdAt` are immutable after creation; `createdAt` and `updatedAt` must match `request.time`.
6. Updates are partitioned into two strict actions: editing script/title metadata (`title`, `segments`, `totalDuration`, `audioNeedsRebuild`, `updatedAt`) or toggling sharing (`visibility`, `updatedAt`).

## Adversarial Payloads ("Dirty Dozen")
1. **Identity Spoof (Create)**: User A submits `ownerId: "userB"` on `/episodes/ep1`.
2. **Shadow Field Injection (Create)**: User A adds `"isAdmin": true` to `/episodes/ep1`.
3. **Shadow Field Injection (Update)**: User A adds `"extra": 123` during visibility toggle.
4. **Cross-User Read (Private)**: User B requests `get /episodes/ep1` where `visibility == "private"` and `ownerId == "userA"`.
5. **Cross-User List Scraping**: User B executes unconstrained `list /episodes` without filtering `visibility == "shared"` or `ownerId == "userB"`.
6. **Cross-User Edit**: User B attempts `update /episodes/ep1` owned by User A.
7. **Cross-User Delete**: User B attempts `delete /episodes/ep1` owned by User A.
8. **ID Poisoning**: Attacker creates `/episodes/` with a 200-char or symbol-filled document ID.
9. **Immutable Field Tamper**: User A changes `ownerId` or `createdAt` during an update.
10. **Client Timestamp Forgery**: User A sets `createdAt` to a past timestamp instead of `request.time`.
11. **Array Flood / Poisoning**: User A submits 50 segments or a non-map `segments[0]`.
12. **Unverified Email Write**: Authenticated user with `email_verified: false` attempts to write to `/users/{uid}` or `/episodes/{id}`.
