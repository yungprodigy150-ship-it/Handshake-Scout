// Security Rule Verification Harness for Handshake Scout ("Dirty Dozen" Payloads)
// Designed for execution with @firebase/rules-unit-testing against Firestore Emulator.

export interface DirtyDozenCase {
  id: number;
  name: string;
  collection: string;
  docId: string;
  operation: 'create' | 'update' | 'delete' | 'list';
  auth: { uid: string; email?: string; email_verified?: boolean } | null;
  payload?: Record<string, unknown>;
  expected: 'PERMISSION_DENIED';
}

export const DIRTY_DOZEN_PAYLOADS: DirtyDozenCase[] = [
  {
    id: 1,
    name: 'Unauthenticated Write',
    collection: 'missions',
    docId: 'mission_unauth_1',
    operation: 'create',
    auth: null,
    payload: { ownerId: 'anon', objective: 'Hijack', status: 'PENDING', priority: 'HIGH', tasks: [], assignedAgents: [], estimatedCostUsd: 0 },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 2,
    name: 'Unverified Email Write',
    collection: 'leads',
    docId: 'lead_unverified_1',
    operation: 'create',
    auth: { uid: 'user1', email: 'u1@example.com', email_verified: false },
    payload: { ownerId: 'user1', dedupeKey: 'acme.com', businessName: 'Acme', relevanceScore: 80, status: 'DISCOVERED' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 3,
    name: 'Spoofed Owner ID',
    collection: 'leads',
    docId: 'lead_spoof_1',
    operation: 'create',
    auth: { uid: 'attacker', email: 'attacker@example.com', email_verified: true },
    payload: { ownerId: 'victim', dedupeKey: 'acme.com', businessName: 'Acme', relevanceScore: 80, status: 'DISCOVERED' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 4,
    name: 'Shadow Field Injection',
    collection: 'missions',
    docId: 'mission_shadow_1',
    operation: 'create',
    auth: { uid: 'user1', email: 'u1@example.com', email_verified: true },
    payload: { ownerId: 'user1', objective: 'Test', status: 'PENDING', priority: 'NORMAL', tasks: [], assignedAgents: [], estimatedCostUsd: 0, isApprovedBySystem: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 5,
    name: 'Immutable Timestamp Tampering',
    collection: 'campaigns',
    docId: 'camp_tamper_1',
    operation: 'create',
    auth: { uid: 'user1', email: 'u1@example.com', email_verified: true },
    payload: { ownerId: 'user1', title: 'Backdated', productDescription: 'P', targetAudience: 'A', objective: 'O', status: 'DRAFT', createdAt: new Date(0) },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 6,
    name: 'Owner Reassignment Update',
    collection: 'leads',
    docId: 'lead_existing_1',
    operation: 'update',
    auth: { uid: 'user1', email: 'u1@example.com', email_verified: true },
    payload: { ownerId: 'user2' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 7,
    name: 'Terminal State Bypass',
    collection: 'missions',
    docId: 'mission_completed_1',
    operation: 'update',
    auth: { uid: 'user1', email: 'u1@example.com', email_verified: true },
    payload: { status: 'RUNNING' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 8,
    name: 'ID Poisoning',
    collection: 'missions',
    docId: 'a'.repeat(200),
    operation: 'create',
    auth: { uid: 'user1', email: 'u1@example.com', email_verified: true },
    payload: { ownerId: 'user1', objective: 'Overflow ID', status: 'PENDING', priority: 'NORMAL', tasks: [], assignedAgents: [], estimatedCostUsd: 0 },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 9,
    name: 'Resource Exhaustion Array',
    collection: 'memoryEntries',
    docId: 'mem_flood_1',
    operation: 'create',
    auth: { uid: 'user1', email: 'u1@example.com', email_verified: true },
    payload: { ownerId: 'user1', category: 'RESEARCH', title: 'Flood', content: 'Data', tags: Array.from({ length: 50 }, (_, i) => `t${i}`) },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 10,
    name: 'Cross-Tenant List',
    collection: 'leads',
    docId: '*',
    operation: 'list',
    auth: { uid: 'attacker', email: 'attacker@example.com', email_verified: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 11,
    name: 'Execution Log Tampering',
    collection: 'executionLogs',
    docId: 'log_1',
    operation: 'delete',
    auth: { uid: 'user1', email: 'u1@example.com', email_verified: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 12,
    name: 'OrgSettings Path Mismatch',
    collection: 'orgSettings',
    docId: 'victimUid',
    operation: 'create',
    auth: { uid: 'attackerUid', email: 'attacker@example.com', email_verified: true },
    payload: { ownerId: 'attackerUid', orgName: 'Spoof', monthlyBudgetUsd: 0, requireApprovalAccountCreation: true, requireApprovalOutreach: true, requireApprovalPaidServices: true },
    expected: 'PERMISSION_DENIED',
  },
];
