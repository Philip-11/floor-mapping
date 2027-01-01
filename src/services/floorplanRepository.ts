import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import {
  type AlignmentOffset,
  type BulkCellPatch,
  type WorkstationEditRecord,
  clampString,
  createEmptyAssets,
  normalizeHexColor,
  normalizeStationType,
  sanitizeId,
  VALIDATION_LIMITS,
} from '../types/floorplan';
import { auth, db, firebaseStartupError, handleFirestoreError, OperationType } from './firebase';

export const SHARED_WORKSPACE_ID = 'shared';
const SHARED_FLOORS_PATH = `workspaces/${SHARED_WORKSPACE_ID}/floors`;

function sharedFloorPath(floorId: string): string {
  return `${SHARED_FLOORS_PATH}/${sanitizeId(floorId, VALIDATION_LIMITS.floorIdMaxLength)}`;
}

function sharedFloorEditsPath(floorId: string): string {
  return `${sharedFloorPath(floorId)}/edits`;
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

function buildSharedEditPayload(
  userId: string,
  floorId: string,
  edit: WorkstationEditRecord
) {
  return {
    workspaceId: SHARED_WORKSPACE_ID,
    floorId: sanitizeId(floorId, VALIDATION_LIMITS.floorIdMaxLength),
    updatedBy: userId,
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
    headsetSerial: clampString(String(edit.assets.headset.serial ?? ''), VALIDATION_LIMITS.assetFieldMaxLength),
    headsetModel: clampString(edit.headsetModel || '', VALIDATION_LIMITS.headsetModelMaxLength),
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
  const headsetModel = clampString(String(data.headsetModel ?? ''), VALIDATION_LIMITS.headsetModelMaxLength);

  return {
    row: Number(data.row ?? 0),
    col: Number(data.col ?? 0),
    portNumber: String(data.portNumber ?? ''),
    pcName: String(data.pcName ?? ''),
    stationType: normalizeStationType(data.stationType),
    ...(customColor ? { customColor } : {}),
    ...(headsetModel ? { headsetModel } : {}),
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

function docToFloorMeta(id: string, d: Record<string, unknown>): CloudFloorMeta {
  return {
    id,
    name: String(d.name ?? id),
    offset: {
      dr: Number(d.offsetRow ?? 0),
      dc: Number(d.offsetCol ?? 0),
    },
    rowCount: Number(d.rowCount ?? 0),
    colCount: Number(d.colCount ?? 0),
  };
}

// --- Real-time Shared Workspace Listeners (onSnapshot) ---

export function subscribeSharedFloors(
  onData: (floors: CloudFloorMeta[]) => void,
  onError: (error: unknown) => void
): Unsubscribe {
  const { firestore } = requireDbAndUser();
  const q = query(
    collection(firestore, SHARED_FLOORS_PATH),
    where('workspaceId', '==', SHARED_WORKSPACE_ID),
    limit(100)
  );
  return onSnapshot(
    q,
    (snap) => {
      const floors: CloudFloorMeta[] = [];
      snap.forEach((docSnap) => {
        floors.push(docToFloorMeta(docSnap.id, docSnap.data()));
      });
      floors.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
      onData(floors);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, SHARED_FLOORS_PATH);
      } catch (wrapped) {
        onError(wrapped);
      }
    }
  );
}

export function subscribeSharedFloorEdits(
  floorId: string,
  onData: (edits: Record<string, WorkstationEditRecord>) => void,
  onError: (error: unknown) => void
): Unsubscribe {
  const { firestore } = requireDbAndUser();
  const editsPath = sharedFloorEditsPath(floorId);
  const q = query(
    collection(firestore, editsPath),
    where('workspaceId', '==', SHARED_WORKSPACE_ID),
    limit(1000)
  );
  return onSnapshot(
    q,
    (snap) => {
      const edits: Record<string, WorkstationEditRecord> = {};
      snap.forEach((docSnap) => {
        edits[docSnap.id] = docToEditRecord(docSnap.data());
      });
      onData(edits);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, editsPath);
      } catch (wrapped) {
        onError(wrapped);
      }
    }
  );
}

// --- Shared Workspace One-Time Read & Write Operations ---

export async function listSharedFloors(): Promise<CloudFloorMeta[]> {
  const { firestore } = requireDbAndUser();
  try {
    const q = query(
      collection(firestore, SHARED_FLOORS_PATH),
      where('workspaceId', '==', SHARED_WORKSPACE_ID),
      limit(100)
    );
    const snap = await getDocs(q);
    const floors: CloudFloorMeta[] = [];
    snap.forEach((docSnap) => {
      floors.push(docToFloorMeta(docSnap.id, docSnap.data()));
    });
    floors.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
    return floors;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, SHARED_FLOORS_PATH);
  }
}

export async function fetchSharedFloorEdits(
  floorId: string
): Promise<Record<string, WorkstationEditRecord>> {
  const { firestore } = requireDbAndUser();
  const editsPath = sharedFloorEditsPath(floorId);
  try {
    const q = query(
      collection(firestore, editsPath),
      where('workspaceId', '==', SHARED_WORKSPACE_ID),
      limit(1000)
    );
    const snap = await getDocs(q);
    const edits: Record<string, WorkstationEditRecord> = {};
    snap.forEach((docSnap) => {
      edits[docSnap.id] = docToEditRecord(docSnap.data());
    });
    return edits;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, editsPath);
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

  const path = sharedFloorPath(params.floorId);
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
        updatedBy: user.uid,
        name: safeName,
        offsetRow,
        offsetCol,
        rowCount,
        colCount,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        workspaceId: SHARED_WORKSPACE_ID,
        createdBy: user.uid,
        updatedBy: user.uid,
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

  // Ensure parent shared floor doc exists (Master Gate requirement)
  await upsertCloudFloorMeta({
    floorId: params.floorId,
    name: params.floorName,
    offset: params.offset,
    rowCount: params.rowCount,
    colCount: params.colCount,
  });

  const safeFloorId = sanitizeId(params.floorId, VALIDATION_LIMITS.floorIdMaxLength);
  const safeCellKey = sanitizeId(params.cellKey, VALIDATION_LIMITS.idMaxLength);
  const path = `${sharedFloorEditsPath(safeFloorId)}/${safeCellKey}`;
  const ref = doc(firestore, path);
  const payload = buildSharedEditPayload(user.uid, safeFloorId, params.edit);

  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      const { workspaceId: _w, floorId: _f, row: _r, col: _c, ...mutableFields } = payload;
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
  const editsPath = sharedFloorEditsPath(safeFloorId);
  const entries = Object.entries(params.updates);
  if (entries.length === 0) return;

  const CHUNK_SIZE = 400;
  try {
    for (let i = 0; i < entries.length; i += CHUNK_SIZE) {
      const batch = writeBatch(firestore);
      const chunk = entries.slice(i, i + CHUNK_SIZE);
      for (const [cellKey, edit] of chunk) {
        const safeCellKey = sanitizeId(cellKey, VALIDATION_LIMITS.idMaxLength);
        const ref = doc(firestore, `${editsPath}/${safeCellKey}`);
        const payload = buildSharedEditPayload(user.uid, safeFloorId, edit);
        batch.set(ref, payload);
      }
      await batch.commit();
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, editsPath);
  }
}

/**
 * Applies a BulkCellPatch strictly to the fields explicitly present on `patch`,
 * normalizing `null` values to cleared/unset without touching pcName, portNumber,
 * headsetSerial, or any other hardware asset field.
 */
export function applyBulkPatchToEditRecord(
  base: WorkstationEditRecord,
  patch: BulkCellPatch,
  updatedAtIso: string
): WorkstationEditRecord {
  const next: WorkstationEditRecord = {
    ...base,
    assets: {
      cpu: { ...base.assets.cpu },
      monitor1: { ...base.assets.monitor1 },
      monitor2: { ...base.assets.monitor2 },
      headset: { ...base.assets.headset },
      mouse: { ...base.assets.mouse },
      keyboard: { ...base.assets.keyboard },
    },
    updatedAt: updatedAtIso,
  };

  if ('stationType' in patch && patch.stationType !== undefined) {
    next.stationType = normalizeStationType(patch.stationType);
  }
  if ('customColor' in patch && patch.customColor !== undefined) {
    const valid = patch.customColor === null ? undefined : normalizeHexColor(patch.customColor);
    if (valid) next.customColor = valid;
    else delete next.customColor;
  }
  if ('zone' in patch && patch.zone !== undefined) {
    next.zone =
      patch.zone === null ? '' : clampString(patch.zone, VALIDATION_LIMITS.zoneMaxLength);
  }
  if ('headsetModel' in patch && patch.headsetModel !== undefined) {
    const trimmed =
      patch.headsetModel === null
        ? ''
        : clampString(patch.headsetModel, VALIDATION_LIMITS.headsetModelMaxLength);
    if (trimmed) next.headsetModel = trimmed;
    else delete next.headsetModel;
  }
  if ('notes' in patch && patch.notes !== undefined) {
    next.notes =
      patch.notes === null ? '' : clampString(patch.notes, VALIDATION_LIMITS.notesMaxLength);
  }

  return next;
}

function buildPartialFirestorePatch(
  userId: string,
  patch: BulkCellPatch
): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    updatedBy: userId,
    updatedAt: serverTimestamp(),
  };

  if ('stationType' in patch && patch.stationType !== undefined) {
    payload.stationType = normalizeStationType(patch.stationType);
  }
  if ('customColor' in patch && patch.customColor !== undefined) {
    payload.customColor =
      patch.customColor === null ? '' : normalizeHexColor(patch.customColor) || '';
  }
  if ('zone' in patch && patch.zone !== undefined) {
    payload.zone =
      patch.zone === null ? '' : clampString(patch.zone, VALIDATION_LIMITS.zoneMaxLength);
  }
  if ('headsetModel' in patch && patch.headsetModel !== undefined) {
    payload.headsetModel =
      patch.headsetModel === null
        ? ''
        : clampString(patch.headsetModel, VALIDATION_LIMITS.headsetModelMaxLength);
  }
  if ('notes' in patch && patch.notes !== undefined) {
    payload.notes =
      patch.notes === null ? '' : clampString(patch.notes, VALIDATION_LIMITS.notesMaxLength);
  }

  return payload;
}

/**
 * Partially patches selected workstation documents on ONE floor in a single
 * Firestore writeBatch (chunked at 400 ops). Existing docs receive `batch.update`
 * with ONLY the enabled fields so `pcName` and `headsetSerial` are never overwritten.
 */
export async function patchCloudFloorCells(params: {
  floorId: string;
  floorName: string;
  offset: AlignmentOffset;
  rowCount: number;
  colCount: number;
  ensureFloorMeta?: boolean;
  existingDocKeys: Set<string>;
  items: {
    cellKey: string;
    patch: BulkCellPatch;
    fallbackEdit?: WorkstationEditRecord;
  }[];
}): Promise<void> {
  const { firestore, user } = requireDbAndUser();
  if (params.items.length === 0) return;

  if (params.ensureFloorMeta) {
    await upsertCloudFloorMeta({
      floorId: params.floorId,
      name: params.floorName,
      offset: params.offset,
      rowCount: params.rowCount,
      colCount: params.colCount,
    });
  }

  const safeFloorId = sanitizeId(params.floorId, VALIDATION_LIMITS.floorIdMaxLength);
  const editsPath = sharedFloorEditsPath(safeFloorId);
  const nowIso = new Date().toISOString();
  const CHUNK_SIZE = 400;

  try {
    for (let i = 0; i < params.items.length; i += CHUNK_SIZE) {
      const batch = writeBatch(firestore);
      const chunk = params.items.slice(i, i + CHUNK_SIZE);
      for (const item of chunk) {
        const safeCellKey = sanitizeId(item.cellKey, VALIDATION_LIMITS.idMaxLength);
        const ref = doc(firestore, `${editsPath}/${safeCellKey}`);

        if (params.existingDocKeys.has(item.cellKey)) {
          batch.update(ref, buildPartialFirestorePatch(user.uid, item.patch));
        } else if (item.fallbackEdit) {
          const merged = applyBulkPatchToEditRecord(item.fallbackEdit, item.patch, nowIso);
          batch.set(ref, buildSharedEditPayload(user.uid, safeFloorId, merged));
        }
      }
      await batch.commit();
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, editsPath);
  }
}

export async function deleteCloudFloor(floorId: string): Promise<void> {
  const { firestore } = requireDbAndUser();

  const floorPath = sharedFloorPath(floorId);
  const editsPath = sharedFloorEditsPath(floorId);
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
        where('workspaceId', '==', SHARED_WORKSPACE_ID),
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

/**
 * One-time helper: when the shared workspace is genuinely empty, copy any floors
 * previously saved under the current user's legacy users/{uid}/floors path into
 * workspaces/shared/floors so prior uploaded workbooks immediately become shared.
 */
export async function migrateLegacyUserFloorsToShared(userId: string): Promise<number> {
  const { firestore } = requireDbAndUser();
  const legacyFloorsPath = `users/${userId}/floors`;
  try {
    const legacyQ = query(
      collection(firestore, legacyFloorsPath),
      where('ownerId', '==', userId),
      limit(100)
    );
    const legacySnap = await getDocs(legacyQ);
    if (legacySnap.empty) return 0;

    let migratedCount = 0;
    for (const floorDoc of legacySnap.docs) {
      const meta = docToFloorMeta(floorDoc.id, floorDoc.data());
      const legacyEditsPath = `${legacyFloorsPath}/${floorDoc.id}/edits`;
      const editsQ = query(
        collection(firestore, legacyEditsPath),
        where('ownerId', '==', userId),
        limit(1000)
      );
      const editsSnap = await getDocs(editsQ);
      const updates: Record<string, WorkstationEditRecord> = {};
      editsSnap.forEach((editDoc) => {
        updates[editDoc.id] = docToEditRecord(editDoc.data());
      });

      await saveCloudBulkEdits({
        floorId: meta.id,
        floorName: meta.name,
        offset: meta.offset,
        rowCount: meta.rowCount,
        colCount: meta.colCount,
        updates,
      });
      migratedCount++;
    }
    return migratedCount;
  } catch {
    // Non-fatal: if legacy docs don't exist or aren't readable, fall through to default floors
    return 0;
  }
}
