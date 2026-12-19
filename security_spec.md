# StreetLedger Security Specification

## Data Invariants

1. **Verified Identity Gate**: Every write and authenticated read requires `request.auth != null` and `request.auth.token.email_verified == true`.
2. **PII Isolation**: User email addresses live solely inside `/users/{userId}`, readable only by `userId == request.auth.uid` or `isAdmin()`. Public operational documents (`/zones`, `/assets`, `/faults`, `/faults/{faultId}/events`) never store email addresses or phone numbers.
3. **No Self-Assigned Admin Privileges**: Users creating `/users/{userId}` can only assign `role: "reporter"`. Admin status is verified solely via verified email (`krevanthdattaha@gmail.com`) or existence in `/admins/{uid}`.
4. **Relational Integrity (Foreign Keys)**:
   - Every `/assets/{assetId}` must reference an existing `/zones/{zoneId}` via `exists(...)`.
   - Every `/faults/{faultId}` with `zoneId != "unassigned"` must reference an existing `/zones/{zoneId}`.
   - Every `/faults/{faultId}` with `assetId != "unregistered"` must reference an existing `/assets/{assetId}`.
   - Every `/faults/{faultId}/events/{eventId}` must reference an existing parent `/faults/{faultId}` via `exists(...)` / `get(...)`.
5. **Immutability & Server Timestamps**: `createdAt`, `reporterUid`, `faultId`, `zoneId` (on asset), and `ticketNumber` cannot be altered after creation. `createdAt` and `updatedAt` must equal `request.time`.
6. **Terminal State Locking**: Once a fault reaches `status == "closed"`, non-admin updates are blocked.
7. **Immutable Audit Log**: `/faults/{faultId}/events/{eventId}` documents cannot be updated or deleted from client SDKs.
8. **Secure List Queries**: Every `allow list` explicitly evaluates `resource.data` (e.g., `visibility == 'municipal'`, `reporterUid == request.auth.uid`, or `isAdmin()`).

## The Dirty Dozen Adversarial Payloads

1. **Privilege Escalation (Profile Role Spoof)**: User creates `/users/u1` with `{ role: "admin" }`. Must fail.
2. **Email Spoofing Attack**: Unverified token (`email_verified: false`) claims `email: "krevanthdattaha@gmail.com"`. Must fail.
3. **Cross-User PII Read**: User `u2` calls `get /users/u1`. Must fail.
4. **Identity Spoofing on Fault Create**: User `u1` creates `/faults/f1` with `reporterUid: "u2"`. Must fail.
5. **Shadow Field Injection**: User `u1` creates `/faults/f1` adding ghost key `isApproved: true`. Must fail.
6. **Orphan Asset Reference**: Admin creates `/assets/a1` with `zoneId: "non-existent-zone"`. Must fail.
7. **Orphan Fault Asset Reference**: User creates `/faults/f1` with `assetId: "missing-pole-999"`. Must fail.
8. **ID Poisoning Attack**: User creates `/faults/<200-char-invalid-id!>`. Must fail `isValidId`.
9. **Value Poisoning / Size Overflow**: User creates `/faults/f1` with 2,500-char `description`. Must fail `size() <= 1500`.
10. **Forged Timestamp**: User creates `/faults/f1` with `createdAt: 2020-01-01T00:00:00Z` instead of `request.time`. Must fail.
11. **Non-Admin Status Jump**: Reporter attempts to update `/faults/f1` changing `status: "resolved"` and `estimatedCost: 0`. Must fail.
12. **Audit Log Tampering**: User attempts to `update` or `delete` `/faults/f1/events/e1`. Must fail.
