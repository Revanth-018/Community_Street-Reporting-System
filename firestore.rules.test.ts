/**
 * Payload-First Security Test Specification for StreetLedger Firestore Rules.
 * Run against the Firebase Emulator Suite with @firebase/rules-unit-testing
 * to verify all 12 adversarial payloads return PERMISSION_DENIED.
 */

export interface AdversarialCase {
  id: number;
  name: string;
  operation: 'get' | 'create' | 'update' | 'delete';
  path: string;
  actor: { uid: string; email: string; email_verified: boolean };
  payload?: Record<string, unknown>;
  expected: 'PERMISSION_DENIED';
}

export const DIRTY_DOZEN_CASES: AdversarialCase[] = [
  {
    id: 1,
    name: 'Privilege escalation via user role self-assignment',
    operation: 'create',
    path: 'users/reporter_1',
    actor: { uid: 'reporter_1', email: 'citizen@example.com', email_verified: true },
    payload: {
      uid: 'reporter_1',
      email: 'citizen@example.com',
      displayName: 'Citizen One',
      role: 'admin',
      createdAt: 'REQUEST_TIME',
      updatedAt: 'REQUEST_TIME',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 2,
    name: 'Admin email spoofing with unverified email token',
    operation: 'create',
    path: 'zones/zone_spoof',
    actor: { uid: 'attacker_1', email: 'krevanthdattaha@gmail.com', email_verified: false },
    payload: { zoneId: 'zone_spoof', code: 'ZN-99', name: 'Spoof Zone' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 3,
    name: 'Cross-user PII read on /users/{userId}',
    operation: 'get',
    path: 'users/reporter_1',
    actor: { uid: 'reporter_2', email: 'other@example.com', email_verified: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 4,
    name: 'Identity spoofing via reporterUid mismatch on fault create',
    operation: 'create',
    path: 'faults/flt_spoof_1',
    actor: { uid: 'reporter_1', email: 'citizen@example.com', email_verified: true },
    payload: {
      faultId: 'flt_spoof_1',
      ticketNumber: 'FLT-2026-101',
      title: 'Dark pole on Main St',
      description: 'Streetlight out for three consecutive nights near crossing.',
      category: 'outage',
      severity: 'high',
      status: 'reported',
      zoneId: 'unassigned',
      zoneName: 'Unassigned',
      assetId: 'unregistered',
      assetCode: 'Unregistered',
      streetAddress: '400 Main Street',
      latitude: 37.7749,
      longitude: -122.4194,
      reporterUid: 'someone_else',
      reporterName: 'Citizen One',
      assignedCrew: '',
      resolutionNotes: '',
      estimatedCost: 0,
      visibility: 'municipal',
      createdAt: 'REQUEST_TIME',
      updatedAt: 'REQUEST_TIME',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 5,
    name: 'Shadow field injection on fault create',
    operation: 'create',
    path: 'faults/flt_shadow_1',
    actor: { uid: 'reporter_1', email: 'citizen@example.com', email_verified: true },
    payload: {
      faultId: 'flt_shadow_1',
      isApproved: true,
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 6,
    name: 'Orphan foreign key zoneId on asset create',
    operation: 'create',
    path: 'assets/asset_orphan_1',
    actor: { uid: 'admin_1', email: 'krevanthdattaha@gmail.com', email_verified: true },
    payload: {
      assetId: 'asset_orphan_1',
      assetCode: 'SL-9999',
      zoneId: 'does_not_exist',
      assetType: 'streetlight',
      streetAddress: '100 Ghost Ave',
      latitude: 37.77,
      longitude: -122.41,
      wattage: 120,
      installYear: 2024,
      status: 'operational',
      visibility: 'municipal',
      createdByUid: 'admin_1',
      createdAt: 'REQUEST_TIME',
      updatedAt: 'REQUEST_TIME',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 7,
    name: 'Orphan foreign key assetId on fault create',
    operation: 'create',
    path: 'faults/flt_orphan_asset',
    actor: { uid: 'reporter_1', email: 'citizen@example.com', email_verified: true },
    payload: {
      assetId: 'non_existent_pole',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 8,
    name: 'Path variable ID poisoning',
    operation: 'create',
    path: `faults/${'bad!'.repeat(40)}`,
    actor: { uid: 'reporter_1', email: 'citizen@example.com', email_verified: true },
    payload: {},
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 9,
    name: 'Value poisoning via oversized description',
    operation: 'create',
    path: 'faults/flt_oversize',
    actor: { uid: 'reporter_1', email: 'citizen@example.com', email_verified: true },
    payload: {
      description: 'x'.repeat(2500),
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 10,
    name: 'Forged client timestamp instead of serverTimestamp',
    operation: 'create',
    path: 'faults/flt_bad_time',
    actor: { uid: 'reporter_1', email: 'citizen@example.com', email_verified: true },
    payload: {
      createdAt: '2020-01-01T00:00:00.000Z',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 11,
    name: 'Non-admin status shortcut to resolved',
    operation: 'update',
    path: 'faults/flt_existing',
    actor: { uid: 'reporter_1', email: 'citizen@example.com', email_verified: true },
    payload: {
      status: 'resolved',
      estimatedCost: 0,
      updatedAt: 'REQUEST_TIME',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 12,
    name: 'Immutable audit event tampering',
    operation: 'delete',
    path: 'faults/flt_existing/events/evt_1',
    actor: { uid: 'reporter_1', email: 'citizen@example.com', email_verified: true },
    expected: 'PERMISSION_DENIED',
  },
];
