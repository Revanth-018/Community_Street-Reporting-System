import {
  type User,
  signInWithPopup,
  signOut,
} from 'firebase/auth';
import {
  collection,
  doc,
  getCountFromServer,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  writeBatch,
} from 'firebase/firestore';
import {
  auth,
  db,
  googleProvider,
  handleFirestoreError,
  OperationType,
} from '../firebase.ts';
import type { SyncPayload } from '../types.ts';
import { exportAdminSyncPayload, importAdminSyncPayload } from './api.ts';

function clip(val: unknown, maxLen: number): string {
  return typeof val === 'string' ? val.trim().slice(0, maxLen) : '';
}

function deterministicId(prefix: string, input: string): string {
  // Fast non-cryptographic FNV-1a double hash for stable Firestore doc IDs matching ^[a-zA-Z0-9_-]+$
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < input.length; i += 1) {
    const c = input.charCodeAt(i);
    h1 ^= c;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= c + i;
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  const part1 = (h1 >>> 0).toString(36);
  const part2 = (h2 >>> 0).toString(36);
  return `${prefix}_${part1}_${part2}`.slice(0, 120);
}

export async function connectCloudSync(): Promise<User> {
  const result = await signInWithPopup(auth, googleProvider);
  return result.user;
}

export async function disconnectCloudSync(): Promise<void> {
  await signOut(auth);
}

export async function getCloudCounts(): Promise<{
  complaints: number;
  citizens: number;
}> {
  try {
    const [complaintsSnap, citizensSnap] = await Promise.all([
      getCountFromServer(collection(db, 'smart_complaints')),
      getCountFromServer(collection(db, 'smart_citizens')),
    ]);
    return {
      complaints: complaintsSnap.data().count,
      citizens: citizensSnap.data().count,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'smart_complaints');
  }
}

export async function pushSqliteToCloud(token?: string | null): Promise<{
  complaints: number;
  history: number;
  citizens: number;
}> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Sign in with Google Cloud Sync first.');
  }
  const payload = await exportAdminSyncPayload(token);

  let syncedComplaints = 0;
  let syncedHistory = 0;
  let syncedCitizens = 0;

  // 1. Push citizens metadata (no password hashes)
  for (const citizen of payload.citizens) {
    const email = clip(citizen.email, 160).toLowerCase();
    const name = clip(citizen.name, 80);
    if (!email || !name) continue;
    const citizenKey = deterministicId('ctz', email);
    try {
      await setDoc(doc(db, 'smart_citizens', citizenKey), {
        citizen_key: citizenKey,
        name,
        email,
        mobile_number: clip(citizen.mobile_number, 24),
        created_at: clip(citizen.created_at, 40) || new Date().toISOString().replace('T', ' ').slice(0, 19),
        synced_by_uid: user.uid,
        synced_at: serverTimestamp(),
      });
      syncedCitizens += 1;
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `smart_citizens/${citizenKey}`);
    }
  }

  // 2. Push complaints (non-PII doc + admin-only PII sidecar) in batches
  const validIds = new Set<string>();
  const batchSize = 150;
  for (let i = 0; i < payload.complaints.length; i += batchSize) {
    const chunk = payload.complaints.slice(i, i + batchSize);
    const batch = writeBatch(db);
    for (const r of chunk) {
      const id = clip(r.complaint_id, 32).toUpperCase();
      if (!/^CMP-\d{4}-\d{1,8}$/.test(id)) continue;
      validIds.add(id);

      const lat = typeof r.latitude === 'number' && Number.isFinite(r.latitude)
        ? Math.max(-90, Math.min(90, r.latitude))
        : null;
      const lng = typeof r.longitude === 'number' && Number.isFinite(r.longitude)
        ? Math.max(-180, Math.min(180, r.longitude))
        : null;

      batch.set(doc(db, 'smart_complaints', id), {
        complaint_id: id,
        fault_category: r.fault_category,
        description: clip(r.description, 2000) || 'Street fault report',
        location: clip(r.location, 200) || 'Unspecified location',
        latitude: lat,
        longitude: lng,
        image_path: clip(r.image_path, 160),
        resolution_image_path: clip(r.resolution_image_path, 160),
        reported_date: clip(r.reported_date, 40) || new Date().toISOString().replace('T', ' ').slice(0, 19),
        status: r.status,
        priority: r.priority,
        assigned_worker: clip(r.assigned_worker, 80),
        visibility: 'municipal',
        synced_by_uid: user.uid,
        synced_at: serverTimestamp(),
      });

      batch.set(doc(db, 'smart_complaint_private', id), {
        complaint_id: id,
        citizen_name: clip(r.citizen_name, 80) || 'Citizen',
        citizen_email: clip(r.citizen_email, 160).toLowerCase(),
        mobile_number: clip(r.mobile_number, 24),
        synced_by_uid: user.uid,
        synced_at: serverTimestamp(),
      });

      syncedComplaints += 1;
    }
    try {
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, 'smart_complaints');
    }
  }

  // 3. Push immutable status history entries (create-only; skip if key already exists)
  for (const h of payload.history) {
    const complaintId = clip(h.complaint_id, 32).toUpperCase();
    if (!validIds.has(complaintId)) continue;
    const oldStatus = clip(h.old_status, 30) || 'None';
    const newStatus = clip(h.new_status, 30);
    const updatedAt = clip(h.updated_at, 40) || new Date().toISOString().replace('T', ' ').slice(0, 19);
    const historyKey = deterministicId('hst', `${complaintId}|${oldStatus}|${newStatus}|${updatedAt}`);
    const ref = doc(db, 'smart_complaints', complaintId, 'history', historyKey);
    try {
      const existing = await getDoc(ref);
      if (existing.exists()) continue;
      await setDoc(ref, {
        history_key: historyKey,
        complaint_id: complaintId,
        old_status: oldStatus,
        new_status: newStatus,
        updated_by: clip(h.updated_by, 80) || 'System',
        remarks: clip(h.remarks, 500) || 'Status recorded.',
        updated_at: updatedAt,
        synced_by_uid: user.uid,
        synced_at: serverTimestamp(),
      });
      syncedHistory += 1;
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, `smart_complaints/${complaintId}/history/${historyKey}`);
    }
  }

  return { complaints: syncedComplaints, history: syncedHistory, citizens: syncedCitizens };
}

export async function pullCloudToSqlite(token?: string | null): Promise<{
  importedComplaints: number;
  importedHistory: number;
  importedCitizens: number;
}> {
  if (!auth.currentUser) {
    throw new Error('Sign in with Google Cloud Sync first.');
  }

  try {
    const [complaintsSnap, privateSnap, citizensSnap] = await Promise.all([
      getDocs(query(collection(db, 'smart_complaints'), limit(1000))),
      getDocs(query(collection(db, 'smart_complaint_private'), limit(1000))),
      getDocs(query(collection(db, 'smart_citizens'), limit(1000))),
    ]);

    const privateMap = new Map<string, Record<string, unknown>>();
    for (const d of privateSnap.docs) {
      privateMap.set(d.id, d.data());
    }

    const complaints: SyncPayload['complaints'] = [];
    const history: SyncPayload['history'] = [];

    for (const d of complaintsSnap.docs) {
      const pub = d.data();
      const priv = privateMap.get(d.id) || {};
      complaints.push({
        complaint_id: String(pub.complaint_id || d.id),
        citizen_name: typeof priv.citizen_name === 'string' ? priv.citizen_name : 'Citizen',
        citizen_email: typeof priv.citizen_email === 'string' ? priv.citizen_email : '',
        mobile_number: typeof priv.mobile_number === 'string' ? priv.mobile_number : '',
        fault_category: pub.fault_category,
        description: String(pub.description || ''),
        location: String(pub.location || ''),
        latitude: typeof pub.latitude === 'number' ? pub.latitude : null,
        longitude: typeof pub.longitude === 'number' ? pub.longitude : null,
        image_path: typeof pub.image_path === 'string' && pub.image_path.length > 0 ? pub.image_path : null,
        resolution_image_path:
          typeof pub.resolution_image_path === 'string' && pub.resolution_image_path.length > 0
            ? pub.resolution_image_path
            : null,
        reported_date: String(pub.reported_date || ''),
        status: pub.status,
        priority: pub.priority,
        assigned_worker: String(pub.assigned_worker || ''),
      });

      const histSnap = await getDocs(
        query(collection(db, 'smart_complaints', d.id, 'history'), limit(100))
      );
      for (const hDoc of histSnap.docs) {
        const h = hDoc.data();
        history.push({
          complaint_id: String(h.complaint_id || d.id),
          old_status: String(h.old_status || 'None'),
          new_status: String(h.new_status || 'Pending'),
          updated_by: String(h.updated_by || 'System'),
          remarks: String(h.remarks || ''),
          updated_at: String(h.updated_at || ''),
        });
      }
    }

    const citizens: SyncPayload['citizens'] = citizensSnap.docs.map((d) => {
      const c = d.data();
      return {
        name: String(c.name || ''),
        email: String(c.email || ''),
        mobile_number: String(c.mobile_number || ''),
        created_at: String(c.created_at || ''),
      };
    });

    return await importAdminSyncPayload(token, {
      exportedAt: new Date().toISOString(),
      citizens,
      complaints,
      history,
    });
  } catch (error) {
    if (error instanceof Error && error.message.startsWith('{')) {
      throw error;
    }
    handleFirestoreError(error, OperationType.LIST, 'smart_complaints');
  }
}
