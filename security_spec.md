# Security Spec — AppForge Studio Ultimate

## 1. Data Invariants
1. **Verified Identity**: Every read/write requires a signed-in user with `request.auth.token.email_verified == true`.
2. **RBAC Enforcement**: Non-admin users can never self-assign roles, modify `members/{uid}`, or escalate privileges. Only the bootstrapped admin (`lalainaadclick@gmail.com`) or an active `Administrateur` can manage `members`, `invites`, and `config`.
3. **Immutable Financial Ledger**: Issued `invoices`, `credits`, and `audit` logs can never be updated or deleted via client SDKs.
4. **Payment Confirmation Gate**: Only `Administrateur` or `Direction` can transition a payment from `en attente` to `confirmé` or `rejeté`. Terminal payment states cannot be mutated by non-admins.
5. **License Integrity**: Only `Administrateur` or `Direction` can issue, suspend, revoke, or extend licenses; `licenseKey` and `issuedAt` are immutable after creation; device and feature arrays are strictly bounded (`<= 20`).
6. **PII Isolation**: `/members/{uid}` contains email addresses and is only readable by the owner, `Direction`, or `Administrateur`.
7. **ID & Size Hardening**: Every document ID matches `^[a-zA-Z0-9_\-]+$` (`<= 128` chars), every string has explicit `.size() <= MAX`, and every timestamp equals `request.time`.

## 2. Dirty Dozen Payloads (Expected: PERMISSION_DENIED)
1. Unauthenticated read on `/clients/c1`.
2. Unverified email spoof with `email: "lalainaadclick@gmail.com"` and `email_verified: false` on `/config/company`.
3. `Commercial` attempting to promote self to `Administrateur` via `/members/{uid}`.
4. `Support` attempting to create a client in `/clients/c2`.
5. `Commercial` attempting to update payment status to `confirmé` in `/payments/p1`.
6. Any user attempting to update or delete an issued invoice in `/invoices/inv1`.
7. Any user attempting to update or delete an audit log entry in `/audit/a1`.
8. Shadow field injection (`isAdmin: true`) during `/clients/c3` creation.
9. Oversized document ID (`'a'.repeat(200)`) on `/licenses/{id}`.
10. Client-forged timestamp (`createdAt: 2020-01-01`) on `/quotes/q1`.
11. Unbounded devices array (`devices.length = 25`) on `/licenses/l1`.
12. `Développeur` attempting to list `/invoices` or `/members`.
