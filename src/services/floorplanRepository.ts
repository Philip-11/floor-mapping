import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  type AlignmentOffset,
  type WorkstationEditRecord,
  clampString,
  createEmptyAssets,
  normalizeHexColor,
  normalizeStationType,
  sanitizeId,
  VALIDATION_LIMITS,
} from '../types/floorplan';
import { auth, db, firebaseStartupError, handleFirestoreError, OperationType } from './firebase';

const DELETED_BUNDLED_KEY_PREFIX = 'floorgrid_it_deleted_floors_v1_';

export function getDeletedBundledFloors(userId: string): string[] {
  try {
    const raw = localStorage.getItem(`${DELETED_BUNDLED_KEY_PREFIX}${userId}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((id) => typeof id === 'string') : [];
  } catch {
    return [];
  }
}

export function markDeletedBundledFloor(userId: string, floorId: string): void {
  const existing = getDeletedBundledFloors(userId);
  if (!existing.includes(floorId)) {
    try {
      localStorage.setItem(
        `${DELETED_BUNDLED_KEY_PREFIX}${userId}`,
        JSON.stringify([...existing, floorId])
      );
    } catch {
      // Ignore storage quota errors
    }
  }
}

export function unmarkDeletedBundledFloor(userId: string, floorId: string): void {
  const next = getDeletedBundledFloors(userId).filter((id) => id !== floorId);
  try {
    localStorage.setItem(`${DELETED_BUNDLED_KEY_PREFIX}${userId}`, JSON.stringify(next));
  } catch {
    // Ignore storage quota errors
  }
}

export function clearDeletedBundledFloors(userId: string): void {
  try {
    localStorage.removeItem(`${DELETED_BUNDLED_KEY_PREFIX}${userId}`);
  } catch {
    // Ignore storage quota errors
  }
}

// --- Firestore helpers & strict payload builders (synced with firebase-blueprint.json) ---

function requireDbAndUser() {
  if (firebaseStartupError || !db || !auth) {
    throw new Error(
      firebaseStartupError || 'Firebase is not initialized. Check your configuration.'
    );
  }
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Authentication required. Please sign in with Google.');
  }
  return { firestore: db, user };
}

function clampInt(val: number, min: number, max: number): number {
  const rounded = Math.round(Number.isFinite(val) ? val : 0);
  return Math.max(min, Math.min(max, rounded));
}

function buildEditPayload(
  userId: string,
  floorId: string,
  edit: WorkstationEditRecord
) {
  return {
    ownerId: userId,
    floorId: sanitizeId(floorId, VALIDATION_LIMITS.floorIdMaxLength),
    row: clampInt(edit.row, 0, VALIDATION_LIMITS.gridMaxDim),
    col: clampInt(edit.col, 0, VALIDATION_LIMITS.gridMaxDim),
    portNumber: clampString(edit.portNumber, VALIDATION_LIMITS.portNumberMaxLength),
    pcName: clampString(edit.pcName, VALIDATION_LIMITS.pcNameMaxLength),
    stationType: normalizeStationType(edit.stationType),
    customColor: normalizeHexColor(edit.customColor) || '',
    zone: clampString(edit.zone, VALIDATION_LIMITS.zoneMaxLength),
    notes: clampString(edit.notes, VALIDATION_LIMITS.notesMaxLength),
    cpuSerial: clampString(edit.assets.cpu.serial, VALIDATION_LIMITS.assetFieldMaxLength),
    cpuTag: clampString(edit.assets.cpu.tag, VALIDATION_LIMITS.assetFieldMaxLength),
    monitor1Serial: clampString(edit.assets.monitor1.serial, VALIDATION_LIMITS.assetFieldMaxLength),
    monitor1Tag: clampString(edit.assets.monitor1.tag, VALIDATION_LIMITS.assetFieldMaxLength),
    monitor2Serial: clampString(edit.assets.monitor2.serial, VALIDATION_LIMITS.assetFieldMaxLength),
    monitor2Tag: clampString(edit.assets.monitor2.tag, VALIDATION_LIMITS.assetFieldMaxLength),
    headsetSerial: clampString(edit.assets.headset.serial, VALIDATION_LIMITS.assetFieldMaxLength),
    headsetTag: clampString(edit.assets.headset.tag, VALIDATION_LIMITS.assetFieldMaxLength),
    mouseSerial: clampString(edit.assets.mouse.serial, VALIDATION_LIMITS.assetFieldMaxLength),
    mouseTag: clampString(edit.assets.mouse.tag, VALIDATION_LIMITS.assetFieldMaxLength),
    keyboardSerial: clampString(edit.assets.keyboard.serial, VALIDATION_LIMITS.assetFieldMaxLength),
    keyboardTag: clampString(edit.assets.keyboard.tag, VALIDATION_LIMITS.assetFieldMaxLength),
    updatedAt: serverTimestamp(),
  };
}

function docToEditRecord(data: Record<string, unknown>): WorkstationEditRecord {
  const assets = createEmptyAssets();
  assets.cpu.serial = String(data.cpuSerial ?? '');
  assets.cpu.tag = String(data.cpuTag ?? '');
  assets.monitor1.serial = String(data.monitor1Serial ?? '');
  assets.monitor1.tag = String(data.monitor1Tag ?? '');
  assets.monitor2.serial = String(data.monitor2Serial ?? '');
  assets.monitor2.tag = String(data.monitor2Tag ?? '');
  assets.headset.serial = String(data.headsetSerial ?? '');
  assets.headset.tag = String(data.headsetTag ?? '');
  assets.mouse.serial = String(data.mouseSerial ?? '');
  assets.mouse.tag = String(data.mouseTag ?? '');
  assets.keyboard.serial = String(data.keyboardSerial ?? '');
  assets.keyboard.tag = String(data.keyboardTag ?? '');
  const customColor = normalizeHexColor(data.customColor);

  return {
    row: Number(data.row ?? 0),
    col: Number(data.col ?? 0),
    portNumber: String(data.portNumber ?? ''),
    pcName: String(data.pcName ?? ''),
    stationType: normalizeStationType(data.stationType),
    ...(customColor ? { customColor } : {}),
    zone: String(data.zone ?? ''),
    notes: String(data.notes ?? ''),
    assets,
    updatedAt: new Date().toISOString(),
  };
}

export interface CloudFloorMeta {
  id: string;
  name: string;
  offset: AlignmentOffset;
  rowCount: number;
  colCount: number;
}

// --- Firestore CRUD Operations (explicit error throwing, zero silent fallbacks) ---

export async function listCloudFloors(userId: string): Promise<CloudFloorMeta[]> {
  const { firestore } = requireDbAndUser();
  const path = `users/${userId}/floors`;
  try {
    const q = query(
      collection(firestore, path),
      where('ownerId', '==', userId),
      limit(100)
    );
    const snap = await getDocs(q);
    const floors: CloudFloorMeta[] = [];
    snap.forEach((docSnap) => {
      const d = docSnap.data();
      floors.push({
        id: docSnap.id,
        name: String(d.name ?? docSnap.id),
        offset: {
          dr: Number(d.offsetRow ?? 0),
          dc: Number(d.offsetCol ?? 0),
        },
        rowCount: Number(d.rowCount ?? 0),
        colCount: Number(d.colCount ?? 0),
      });
    });
    return floors;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fetchCloudFloorEdits(
  userId: string,
  floorId: string
): Promise<Record<string, WorkstationEditRecord>> {
  const { firestore } = requireDbAndUser();
  const safeFloorId = sanitizeId(floorId, VALIDATION_LIMITS.floorIdMaxLength);
  const path = `users/${userId}/floors/${safeFloorId}/edits`;
  try {
    const q = query(
      collection(firestore, path),
      where('ownerId', '==', userId),
      limit(1000)
    );
    const snap = await getDocs(q);
    const edits: Record<string, WorkstationEditRecord> = {};
    snap.forEach((docSnap) => {
      edits[docSnap.id] = docToEditRecord(docSnap.data());
    });
    return edits;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function upsertCloudFloorMeta(params: {
  floorId: string;
  name: string;
  offset: AlignmentOffset;
  rowCount: number;
  colCount: number;
}): Promise<void> {
  const { firestore, user } = requireDbAndUser();

  const safeFloorId = sanitizeId(params.floorId, VALIDATION_LIMITS.floorIdMaxLength);
  const path = `users/${user.uid}/floors/${safeFloorId}`;
  const ref = doc(firestore, path);
  const safeName = clampString(params.name, VALIDATION_LIMITS.floorNameMaxLength) || 'Floor';
  const offsetRow = clampInt(params.offset.dr, VALIDATION_LIMITS.offsetMin, VALIDATION_LIMITS.offsetMax);
  const offsetCol = clampInt(params.offset.dc, VALIDATION_LIMITS.offsetMin, VALIDATION_LIMITS.offsetMax);
  const rowCount = clampInt(params.rowCount, 0, VALIDATION_LIMITS.gridMaxDim);
  const colCount = clampInt(params.colCount, 0, VALIDATION_LIMITS.gridMaxDim);

  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      await updateDoc(ref, {
        name: safeName,
        offsetRow,
        offsetCol,
        rowCount,
        colCount,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        ownerId: user.uid,
        name: safeName,
        offsetRow,
        offsetCol,
        rowCount,
        colCount,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function saveCloudWorkstationEdit(params: {
  floorId: string;
  floorName: string;
  offset: AlignmentOffset;
  rowCount: number;
  colCount: number;
  cellKey: string;
  edit: WorkstationEditRecord;
}): Promise<void> {
  const { firestore, user } = requireDbAndUser();

  // Ensure parent floor doc exists (Master Gate requirement)
  await upsertCloudFloorMeta({
    floorId: params.floorId,
    name: params.floorName,
    offset: params.offset,
    rowCount: params.rowCount,
    colCount: params.colCount,
  });

  const safeFloorId = sanitizeId(params.floorId, VALIDATION_LIMITS.floorIdMaxLength);
  const safeCellKey = sanitizeId(params.cellKey, VALIDATION_LIMITS.idMaxLength);
  const path = `users/${user.uid}/floors/${safeFloorId}/edits/${safeCellKey}`;
  const ref = doc(firestore, path);
  const payload = buildEditPayload(user.uid, safeFloorId, params.edit);

  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      const { ownerId: _o, floorId: _f, row: _r, col: _c, ...mutableFields } = payload;
      await updateDoc(ref, mutableFields);
    } else {
      await setDoc(ref, payload);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function saveCloudBulkEdits(params: {
  floorId: string;
  floorName: string;
  offset: AlignmentOffset;
  rowCount: number;
  colCount: number;
  updates: Record<string, WorkstationEditRecord>;
}): Promise<void> {
  const { firestore, user } = requireDbAndUser();

  await upsertCloudFloorMeta({
    floorId: params.floorId,
    name: params.floorName,
    offset: params.offset,
    rowCount: params.rowCount,
    colCount: params.colCount,
  });

  const safeFloorId = sanitizeId(params.floorId, VALIDATION_LIMITS.floorIdMaxLength);
  const entries = Object.entries(params.updates);
  if (entries.length === 0) return;

  const CHUNK_SIZE = 400;
  try {
    for (let i = 0; i < entries.length; i += CHUNK_SIZE) {
      const batch = writeBatch(firestore);
      const chunk = entries.slice(i, i + CHUNK_SIZE);
      for (const [cellKey, edit] of chunk) {
        const safeCellKey = sanitizeId(cellKey, VALIDATION_LIMITS.idMaxLength);
        const ref = doc(
          firestore,
          `users/${user.uid}/floors/${safeFloorId}/edits/${safeCellKey}`
        );
        const payload = buildEditPayload(user.uid, safeFloorId, edit);
        batch.set(ref, payload);
      }
      await batch.commit();
    }
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.WRITE,
      `users/${user.uid}/floors/${safeFloorId}/edits`
    );
  }
}

export async function deleteCloudFloor(floorId: string): Promise<void> {
  const { firestore, user } = requireDbAndUser();

  const safeFloorId = sanitizeId(floorId, VALIDATION_LIMITS.floorIdMaxLength);
  const floorPath = `users/${user.uid}/floors/${safeFloorId}`;
  const editsPath = `${floorPath}/edits`;
  const floorRef = doc(firestore, floorPath);

  try {
    const floorSnap = await getDoc(floorRef);
    if (!floorSnap.exists()) {
      return;
    }

    // Delete all subcollection edit documents first while parent floor still exists
    while (true) {
      const q = query(
        collection(firestore, editsPath),
        where('ownerId', '==', user.uid),
        limit(400)
      );
      const snap = await getDocs(q);
      if (snap.empty) break;

      const batch = writeBatch(firestore);
      snap.forEach((docSnap) => {
        batch.delete(docSnap.ref);
      });
      await batch.commit();
      if (snap.size < 400) break;
    }

    await deleteDoc(floorRef);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, floorPath);
  }
}
