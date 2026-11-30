# Handshake Scout Security Specification (Phase 0 TDD)

## 1. Data Invariants
1. Every document across all operational collections (`missions`, `businesses`, `leads`, `outreachMessages`, `campaigns`, `contentAssets`, `brandAccounts`, `aiProviders`, `agentConfigs`, `discoveredTools`, `memoryEntries`, `orgSettings`, `executionLogs`, `integrationRegistry`, `selfConfigReports`) MUST belong to the authenticated, email-verified user (`ownerId == request.auth.uid && request.auth.token.email_verified == true`), or an explicitly verified admin (`yungstunna150@gmail.com` or verified `/admins/{uid}` member with `email_verified == true`).
2. `admins` collection management is strictly limited to verified admins; non-admin users cannot grant themselves or others admin access.
3. `ownerId` and `createdAt` are immutable after document creation. `createdAt` and `updatedAt` MUST match `request.time`.
4. `missions` reaching a terminal state (`COMPLETED` or `CANCELLED`) are locked against further non-admin mutations.
5. No secret API keys or credentials are permitted in Firestore documents (`aiProviders` only stores endpoint metadata, cost tier, model selection, rate-limit/usage metadata, and connection test results).
6. `list` queries MUST enforce `resource.data.ownerId == request.auth.uid` at the rule level without relying on client filtering.
7. Every string and array field (including `outreachMessages.conversationHistory` turn objects) enforces strict `.size()` upper bounds, and document IDs are validated via `isValidId()`.

## 2. The "Dirty Dozen" Payloads (All Must Return PERMISSION_DENIED)
1. **Unauthenticated Write**: Creating a mission without `request.auth`.
2. **Unverified Email Write**: Creating a lead when `request.auth.token.email_verified == false`.
3. **Spoofed Owner ID**: Creating a lead with `ownerId: "victim-uid"` when signed in as `"attacker-uid"`.
4. **Shadow Field Injection**: Creating a mission with an extra ghost key `isApprovedBySystem: true`.
5. **Immutable Timestamp Tampering**: Creating a campaign with a backdated `createdAt` not equal to `request.time`.
6. **Owner Reassignment Update**: Updating a lead's `ownerId` to another user's UID.
7. **Terminal State Bypass**: Updating a `COMPLETED` mission back to `RUNNING` as a non-admin user.
8. **ID Poisoning**: Writing to `/missions/../../etc/passwd` or a 500-character document ID.
9. **Resource Exhaustion Array**: Creating a `memoryEntries` doc with 50 tags (`tags.size() > 10`).
10. **Cross-Tenant List**: Listing `/leads` without filtering to `ownerId == request.auth.uid`.
11. **Execution Log Tampering**: Updating or deleting an immutable `executionLogs` audit entry.
12. **OrgSettings Path Mismatch**: Writing `/orgSettings/victimUid` while authenticated as `attackerUid`.
