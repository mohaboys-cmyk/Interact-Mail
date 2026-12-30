# Interact Mail — Security Specification & Threat Model

## 1. Core Data Invariants
1. **Strict PII Isolation**: A user's private Google email, contacts, calendar events, domains, team roster, API keys, backups, support tickets, and mailbox contents live exclusively under `/users/{userId}/...` and are readable/modifiable only by `request.auth.uid == userId`.
2. **Non-PII Directory**: `/directory/{handleKey}` exposes only the public Interact Mail handle (`name@interact.mail`), display name, UID, and RSA-OAEP public key (`publicKeySpki` + SHA-256 `keyFingerprint`). Blanket `list` is disallowed; lookup occurs by explicit `handleKey` via `get`.
3. **Cross-User Mail Delivery**: An authenticated, email-verified user may `create` a message in another user's `/users/{recipientId}/messages/{messageId}` **strictly** when `folder == 'inbox'`, `isRead == false`, `isStarred == false`, `ownerId == recipientId`, `senderUid == request.auth.uid`, and `labels.size() == 0`. Cross-user `read`, `list`, `update`, and `delete` are denied.
4. **Immutable Ownership & Timestamps**: `ownerId`, `senderUid`, `uid`, and `createdAt` cannot be modified after creation. `createdAt == request.time` on create; `updatedAt == request.time` on create and update.
5. **Zero Shadow Fields**: Every collection validator enforces `data.keys().hasAll(...)` and `data.keys().hasOnly(...)` on create, and every `allow update` branch enforces `affectedKeys().hasOnly(...)` paired with the entity validation helper.
6. **Bounded Payloads**: Every string enforces `.size()` limits matching `firebase-blueprint.json`, every array enforces a strict maximum length (`labels <= 6`, `attachments <= 5`, `attendees <= 10`) and element type check on index 0 when non-empty.
7. **Terminal State Locking**: Revoked API keys (`status == 'revoked'`) and resolved support tickets (`status == 'resolved'`) cannot be re-opened or mutated further.
8. **No Raw API Secrets**: `ApiKeyRecord` stores only `keyPrefix` and `keyHash` (SHA-256 hex digest).

## 2. The "Dirty Dozen" Attack Payloads (All Must Return `PERMISSION_DENIED`)
1. **Identity Spoofing on Message Send**: Sender sets `senderUid: "victim_uid"` while authenticated as `attacker_uid`.
2. **Cross-User Mailbox Read**: `attacker_uid` calls `get` or `list` on `/users/victim_uid/messages`.
3. **Cross-User Folder Injection**: `attacker_uid` creates a message in `/users/victim_uid/messages` with `folder: "sent"` instead of `"inbox"`.
4. **Shadow Field Injection on Profile**: User adds `{ isAdmin: true }` to `/users/{uid}` update or create.
5. **Value Poisoning on Message Update**: User updates `subject` to a boolean or a 5,000-char string.
6. **ID Poisoning**: Creating `/users/{uid}/contacts/{1500_char_junk_id}`.
7. **Client Timestamp Forgery**: Creating a message with `createdAt: Timestamp(2020-01-01)` instead of `request.time`.
8. **Unverified Email Write**: Authenticated user with `email_verified: false` attempts to write a profile or send mail.
9. **Directory Takeover**: Attacker overwrites `/directory/alice` owned by `alice_uid`.
10. **Terminal State Bypass**: Reactivating a `revoked` API key back to `status: "active"`.
11. **Array Exhaustion Attack**: Uploading a message with 50 labels or 25 attachments.
12. **Blanket Directory Scrape**: Authenticated user queries `collection(db, "directory")` without document ID.

## 3. Master Source of Truth & Relationship Map
- **User Root (`/users/{userId}`)**: Owns all subcollections (`messages`, `contacts`, `events`, `filters`, `domains`, `teamMembers`, `apiKeys`, `backups`, `supportTickets`).
- **Directory (`/directory/{handleKey}`)**: Maps `handleKey` -> `{ uid, publicKeySpki, address }`; owned and updatable solely by `existing().uid == request.auth.uid`.
