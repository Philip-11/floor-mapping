import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { FileSpreadsheet, Loader2, RotateCcw, Upload } from 'lucide-react';
import { AlignLayersModal } from './components/AlignLayersModal';
import { AuthGate } from './components/AuthGate';
import { CloudErrorBanner } from './components/CloudErrorBanner';
import { FloorGrid } from './components/FloorGrid';
import { DeleteFloorModal, RenameFloorModal } from './components/FloorModals';
import { ImportModal } from './components/ImportModal';
import { SummaryStrip } from './components/SummaryStrip';
import { Toolbar, type SearchMatchBreakdown } from './components/Toolbar';
import { TopBar } from './components/TopBar';
import { WorkstationDrawer } from './components/WorkstationDrawer';
import {
  ASSET_FIELDS,
  type AlignmentOffset,
  type DisplayMode,
  type FloorCell,
  type FloorPlan,
  type RawFloorLayer,
  type StatusFilter,
  type WorkstationEditRecord,
  getStationTypeLabel,
  isWorkstationStationType,
  makeCellKey,
  normalizeHexColor,
} from './types/floorplan';
import {
  BUNDLED_FLOORS,
  type ImportWorkbookOptions,
  buildFloorPlan,
  cloneAssets,
  exportFloorAsCSV,
  exportFloorAsStyledXLSX,
  importWorkbookFiles,
  loadBundledFloor,
  parseBulkAssetFile,
} from './utils/excelParser';
import {
  auth,
  firebaseStartupError,
  parseCloudError,
  signInWithGoogle,
  signOutUser,
  testConnection,
  type ParsedCloudError,
} from './services/firebase';
import {
  clearDeletedBundledFloors,
  deleteCloudFloor,
  fetchCloudFloorEdits,
  getDeletedBundledFloors,
  listCloudFloors,
  markDeletedBundledFloor,
  saveCloudBulkEdits,
  saveCloudWorkstationEdit,
  unmarkDeletedBundledFloor,
  upsertCloudFloorMeta,
} from './services/floorplanRepository';

const EMPTY_LAYER: RawFloorLayer = { rows: [], rowCount: 0, colCount: 0 };

function extractFloorWorkstationEdits(floor: FloorPlan): Record<string, WorkstationEditRecord> {
  const now = new Date().toISOString();
  const out: Record<string, WorkstationEditRecord> = {};
  floor.cells.forEach((cell) => {
    if (cell.kind !== 'workstation') return;
    const customHex = normalizeHexColor(cell.customColor);
    out[cell.key] = {
      row: cell.row,
      col: cell.col,
      portNumber: cell.portNumber,
      pcName: cell.pcName,
      stationType: cell.stationType,
      ...(customHex ? { customColor: customHex } : {}),
      zone: cell.zone,
      notes: cell.notes,
      assets: cloneAssets(cell.assets),
      updatedAt: now,
    };
  });
  return out;
}

export default function App() {
  const [floors, setFloors] = useState<FloorPlan[]>([]);
  const [activeFloorId, setActiveFloorId] = useState<string>('');
  const [loadingFloors, setLoadingFloors] = useState(false);

  // Auth & cloud sync state
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(Boolean(firebaseStartupError));
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [cloudError, setCloudError] = useState<ParsedCloudError | null>(
    firebaseStartupError ? parseCloudError(firebaseStartupError) : null
  );
  const [syncLabel, setSyncLabel] = useState('Not connected');

  // View controls
  const [displayMode, setDisplayMode] = useState<DisplayMode>('both');
  const [exporting, setExporting] = useState(false);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [zoneFilter, setZoneFilter] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [activeMatchIndex, setActiveMatchIndex] = useState(0);
  const [zoom, setZoom] = useState(0.75);

  // Overlays & selection
  const [drawerTarget, setDrawerTarget] = useState<{
    row: number;
    col: number;
    cell: FloorCell | null;
  } | null>(null);
  const [alignOpen, setAlignOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [renameTarget, setRenameTarget] = useState<FloorPlan | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<FloorPlan | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const showToast = useCallback((message: string) => {
    setToast(message);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 3200);
  }, []);

  // Test Firestore connectivity once on boot
  useEffect(() => {
    if (firebaseStartupError) return;
    testConnection().then((res) => {
      if (!res.ok && res.error) {
        setCloudError(parseCloudError(res.error));
      }
    });
  }, []);

  // Load floors & workstation cells strictly from Cloud Firestore after auth succeeds
  const loadFloorsForUser = useCallback(async (uid: string, emailVerified: boolean) => {
    setLoadingFloors(true);
    setSyncLabel('Syncing with Firestore...');

    if (!emailVerified) {
      setCloudError({
        kind: 'unverified',
        title: 'Google account email not verified',
        message:
          'Firestore security rules require a verified email address to save changes. Sign in with a verified Google account.',
      });
    }

    try {
      const cloudMetas = await listCloudFloors(uid);
      const editsEntries = await Promise.all(
        cloudMetas.map(async (meta) => {
          const edits = await fetchCloudFloorEdits(uid, meta.id);
          return [meta.id, { meta, edits }] as const;
        })
      );
      const cloudMap = new Map(editsEntries);

      const deletedBundled = new Set(getDeletedBundledFloors(uid));
      const bundledIds = new Set(BUNDLED_FLOORS.map((cfg) => cfg.id));

      const bundledPlans = await Promise.all(
        BUNDLED_FLOORS.filter((cfg) => !deletedBundled.has(cfg.id)).map((cfg) => {
          const cloudEntry = cloudMap.get(cfg.id);
          const effectiveCfg = cloudEntry?.meta.name
            ? { ...cfg, name: cloudEntry.meta.name }
            : cfg;
          return loadBundledFloor(
            effectiveCfg,
            cloudEntry?.meta.offset,
            cloudEntry?.edits
          );
        })
      );

      const customCloudPlans: FloorPlan[] = [];
      cloudMap.forEach(({ meta, edits }, floorId) => {
        if (bundledIds.has(floorId)) return;
        const sizedEmptyLayer: RawFloorLayer = {
          rows: [],
          rowCount: Math.max(1, meta.rowCount),
          colCount: Math.max(1, meta.colCount),
        };
        customCloudPlans.push(
          buildFloorPlan({
            id: floorId,
            name: meta.name || floorId,
            source: 'uploaded',
            portLayer: sizedEmptyLayer,
            pcLayer: EMPTY_LAYER,
            offset: meta.offset,
            edits,
          })
        );
      });

      const combined = [...bundledPlans, ...customCloudPlans];
      setFloors(combined);
      setActiveFloorId((prev) =>
        prev && combined.some((f) => f.id === prev) ? prev : combined[0]?.id || ''
      );
      if (emailVerified) {
        setCloudError(null);
      }
      setSyncLabel('Synced to Firestore');
    } catch (err) {
      const parsed = parseCloudError(err);
      setCloudError(parsed);
      setSyncLabel('Firestore sync error');
      setFloors([]);
      setActiveFloorId('');
    } finally {
      setLoadingFloors(false);
    }
  }, []);

  // Subscribe to Firebase Auth state (strictly blocks floor plan access until signed in)
  useEffect(() => {
    if (firebaseStartupError || !auth) {
      setAuthReady(true);
      return;
    }

    const unsubscribe = onAuthStateChanged(auth, (currentUser) => {
      setUser(currentUser);
      setAuthReady(true);
      setAuthError(null);

      if (!currentUser) {
        setFloors([]);
        setActiveFloorId('');
        setDrawerTarget(null);
        setZoneFilter('');
        setSearchQuery('');
        setSyncLabel('Signed out');
        setCloudError(null);
        return;
      }

      loadFloorsForUser(currentUser.uid, currentUser.emailVerified);
    });

    return unsubscribe;
  }, [loadFloorsForUser]);

  // Global keyboard shortcuts (Cmd/Ctrl+K search, Escape close overlays)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        searchInputRef.current?.focus();
      } else if (e.key === 'Escape') {
        if (renameTarget) setRenameTarget(null);
        else if (deleteTarget) setDeleteTarget(null);
        else if (alignOpen) setAlignOpen(false);
        else if (importOpen) setImportOpen(false);
        else if (drawerTarget) setDrawerTarget(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [renameTarget, deleteTarget, alignOpen, importOpen, drawerTarget]);

  const activeFloor = useMemo(
    () => floors.find((f) => f.id === activeFloorId) || floors[0] || null,
    [floors, activeFloorId]
  );

  // Reset zone filter & search match cursor when switching floors
  const handleSelectFloor = useCallback((id: string) => {
    setActiveFloorId(id);
    setZoneFilter('');
    setDrawerTarget(null);
    setActiveMatchIndex(0);
  }, []);

  // Search matches across port number, PC name, zone, station type, notes, and all 6 asset serials/tags
  const { searchMatchKeys, searchBreakdown } = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const emptyBreakdown: SearchMatchBreakdown = {
      total: 0,
      workstations: 0,
      agents: 0,
      support: 0,
      reserved: 0,
      complete: 0,
      missing: 0,
      vacant: 0,
    };
    if (!q || !activeFloor) {
      return { searchMatchKeys: [] as string[], searchBreakdown: emptyBreakdown };
    }

    const matches: { cell: FloorCell }[] = [];
    activeFloor.cells.forEach((cell) => {
      if (cell.kind !== 'workstation') return;

      const isWsType = isWorkstationStationType(cell.stationType);
      const matchesStatus =
        statusFilter === 'all' ||
        (statusFilter === 'agent'
          ? cell.stationType === 'agent'
          : statusFilter === 'support'
            ? cell.stationType === 'support'
            : statusFilter === 'reserved'
              ? !isWsType
              : isWsType && cell.status === statusFilter);
      if (!matchesStatus) return;
      if (zoneFilter && cell.zone !== zoneFilter) return;

      const haystacks: string[] = [
        cell.portNumber,
        cell.pcName,
        cell.zone,
        cell.notes,
        cell.stationType,
        getStationTypeLabel(cell.stationType),
      ];
      for (const f of ASSET_FIELDS) {
        haystacks.push(cell.assets[f.key].serial, cell.assets[f.key].tag);
      }
      if (haystacks.some((val) => val && val.toLowerCase().includes(q))) {
        matches.push({ cell });
      }
    });

    matches.sort((a, b) => a.cell.row - b.cell.row || a.cell.col - b.cell.col);

    const breakdown: SearchMatchBreakdown = { ...emptyBreakdown, total: matches.length };
    for (const { cell } of matches) {
      if (isWorkstationStationType(cell.stationType)) {
        breakdown.workstations++;
        if (cell.stationType === 'agent') breakdown.agents++;
        else breakdown.support++;
        if (cell.status === 'complete') breakdown.complete++;
        else if (cell.status === 'missing') breakdown.missing++;
        else breakdown.vacant++;
      } else {
        breakdown.reserved++;
      }
    }

    return {
      searchMatchKeys: matches.map((m) => m.cell.key),
      searchBreakdown: breakdown,
    };
  }, [activeFloor, searchQuery, statusFilter, zoneFilter]);

  const searchMatchSet = useMemo(() => new Set(searchMatchKeys), [searchMatchKeys]);

  useEffect(() => {
    setActiveMatchIndex(0);
  }, [searchQuery, activeFloorId, statusFilter, zoneFilter]);

  const activeMatchKey =
    searchMatchKeys.length > 0
      ? searchMatchKeys[activeMatchIndex % searchMatchKeys.length]
      : null;

  const handlePrevMatch = useCallback(() => {
    if (searchMatchKeys.length === 0) return;
    setActiveMatchIndex((i) => (i - 1 + searchMatchKeys.length) % searchMatchKeys.length);
  }, [searchMatchKeys.length]);

  const handleNextMatch = useCallback(() => {
    if (searchMatchKeys.length === 0) return;
    setActiveMatchIndex((i) => (i + 1) % searchMatchKeys.length);
  }, [searchMatchKeys.length]);

  const handleSelectCell = useCallback(
    (row: number, col: number, cell: FloorCell | null) => {
      setDrawerTarget({ row, col, cell });
    },
    []
  );

  // Save single workstation edit to Cloud Firestore
  const handleSaveWorkstation = useCallback(
    async (edit: WorkstationEditRecord) => {
      if (!activeFloor || !user) return;
      const key = makeCellKey(edit.row, edit.col);
      const nextEdits = { ...activeFloor.edits, [key]: edit };
      const updatedFloor = buildFloorPlan({
        id: activeFloor.id,
        name: activeFloor.name,
        source: activeFloor.source,
        portLayer: activeFloor.portLayer,
        pcLayer: activeFloor.pcLayer,
        offset: activeFloor.offset,
        colorPriority: activeFloor.colorPriority,
        edits: nextEdits,
      });

      setSyncLabel('Saving...');
      try {
        await saveCloudWorkstationEdit({
          floorId: activeFloor.id,
          floorName: activeFloor.name,
          offset: updatedFloor.offset,
          rowCount: updatedFloor.rowCount,
          colCount: updatedFloor.colCount,
          cellKey: key,
          edit,
        });
        setFloors((prev) => prev.map((f) => (f.id === activeFloor.id ? updatedFloor : f)));
        setDrawerTarget(null);
        setCloudError(null);
        setSyncLabel('Synced to Firestore');
        showToast(`Saved ${edit.portNumber || edit.pcName || key} to Firestore`);
      } catch (err) {
        setCloudError(parseCloudError(err));
        setSyncLabel('Firestore write failed');
        showToast('Failed to save changes to Firestore');
      }
    },
    [activeFloor, user, showToast]
  );

  // Apply layer alignment offset & persist to Cloud Firestore
  const handleApplyAlignment = useCallback(
    async (offset: AlignmentOffset) => {
      if (!activeFloor || !user) return;
      const updatedFloor = buildFloorPlan({
        id: activeFloor.id,
        name: activeFloor.name,
        source: activeFloor.source,
        portLayer: activeFloor.portLayer,
        pcLayer: activeFloor.pcLayer,
        offset,
        colorPriority: activeFloor.colorPriority,
        edits: activeFloor.edits,
      });

      setSyncLabel('Saving...');
      try {
        await upsertCloudFloorMeta({
          floorId: activeFloor.id,
          name: activeFloor.name,
          offset,
          rowCount: updatedFloor.rowCount,
          colCount: updatedFloor.colCount,
        });
        setFloors((prev) => prev.map((f) => (f.id === activeFloor.id ? updatedFloor : f)));
        setCloudError(null);
        setSyncLabel('Synced to Firestore');
        showToast(
          `Alignment (${offset.dr >= 0 ? `+${offset.dr}` : offset.dr}, ${offset.dc >= 0 ? `+${offset.dc}` : offset.dc}) saved to Firestore`
        );
      } catch (err) {
        setCloudError(parseCloudError(err));
        setSyncLabel('Firestore write failed');
        showToast('Failed to save alignment to Firestore');
      }
    },
    [activeFloor, user, showToast]
  );

  // Import .xlsx / .xls workbooks or paired CSVs and persist floors + workstation cells to Cloud Firestore
  const handleImportFloorFiles = useCallback(
    async (files: File[], options?: ImportWorkbookOptions) => {
      if (!user) return;
      const imported = await importWorkbookFiles(files, options);
      if (imported.length === 0) {
        throw new Error('No populated sheets or CSV rows were found.');
      }

      setSyncLabel('Saving imported floors...');
      try {
        for (const plan of imported) {
          const cellUpdates = extractFloorWorkstationEdits(plan);
          await saveCloudBulkEdits({
            floorId: plan.id,
            floorName: plan.name,
            offset: plan.offset,
            rowCount: plan.rowCount,
            colCount: plan.colCount,
            updates: cellUpdates,
          });
          unmarkDeletedBundledFloor(user.uid, plan.id);
        }

        setFloors((prev) => {
          const next = [...prev];
          for (const plan of imported) {
            const existingIdx = next.findIndex((f) => f.id === plan.id);
            if (existingIdx >= 0) next[existingIdx] = plan;
            else next.push(plan);
          }
          return next;
        });

        let coloredCount = 0;
        let pairedCount = 0;
        for (const plan of imported) {
          if (plan.portLayer.rowCount > 0 && plan.pcLayer.rowCount > 0) {
            pairedCount++;
          }
          plan.cells.forEach((cell) => {
            if (cell.customColor) coloredCount++;
          });
        }
        const details: string[] = [];
        if (options?.autoMergePaired === false) {
          details.push('separate sheets');
        } else if (pairedCount > 0) {
          details.push(`${pairedCount} paired PC+Port`);
        }
        if (coloredCount > 0) {
          details.push(`${coloredCount} colored cell${coloredCount === 1 ? '' : 's'}`);
        }
        details.push('synced');

        setActiveFloorId(imported[0].id);
        setZoneFilter('');
        setCloudError(null);
        setSyncLabel('Synced to Firestore');
        showToast(
          `Imported ${imported.length} floor${imported.length === 1 ? '' : 's'} (${details.join(' · ')})`
        );
      } catch (err) {
        const parsed = parseCloudError(err);
        setCloudError(parsed);
        setSyncLabel('Firestore write failed');
        throw new Error(`${parsed.title}: ${parsed.message}`);
      }
    },
    [user, showToast]
  );

  const handleExportStyledXLSX = useCallback(async () => {
    if (!activeFloor) return;
    setExporting(true);
    try {
      await exportFloorAsStyledXLSX(activeFloor, displayMode);
      showToast(`Exported styled ${activeFloor.name} Excel workbook`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to export Excel workbook');
    } finally {
      setExporting(false);
    }
  }, [activeFloor, displayMode, showToast]);

  // Bulk apply or clear custom highlight color across all matched search cells in Firestore
  const handleBulkColorMatches = useCallback(
    async (color: string | null) => {
      if (!activeFloor || !user || searchMatchKeys.length === 0) return;
      const validHex = color ? normalizeHexColor(color) : undefined;
      const now = new Date().toISOString();
      const updates: Record<string, WorkstationEditRecord> = {};

      for (const key of searchMatchKeys) {
        const cell = activeFloor.cells.get(key);
        if (!cell) continue;
        updates[key] = {
          row: cell.row,
          col: cell.col,
          portNumber: cell.portNumber,
          pcName: cell.pcName,
          stationType: cell.stationType,
          ...(validHex ? { customColor: validHex } : {}),
          zone: cell.zone,
          notes: cell.notes,
          assets: cloneAssets(cell.assets),
          updatedAt: now,
        };
      }

      const count = Object.keys(updates).length;
      if (count === 0) return;

      const nextEdits = { ...activeFloor.edits, ...updates };
      const updatedFloor = buildFloorPlan({
        id: activeFloor.id,
        name: activeFloor.name,
        source: activeFloor.source,
        portLayer: activeFloor.portLayer,
        pcLayer: activeFloor.pcLayer,
        offset: activeFloor.offset,
        colorPriority: activeFloor.colorPriority,
        edits: nextEdits,
      });

      const actionLabel = validHex
        ? `Applied ${validHex} to ${count} matched cell${count === 1 ? '' : 's'}`
        : `Cleared custom color on ${count} matched cell${count === 1 ? '' : 's'}`;

      setSyncLabel('Saving...');
      try {
        await saveCloudBulkEdits({
          floorId: activeFloor.id,
          floorName: activeFloor.name,
          offset: updatedFloor.offset,
          rowCount: updatedFloor.rowCount,
          colCount: updatedFloor.colCount,
          updates,
        });
        setFloors((prev) => prev.map((f) => (f.id === activeFloor.id ? updatedFloor : f)));
        setCloudError(null);
        setSyncLabel('Synced to Firestore');
        showToast(`${actionLabel} · Synced`);
      } catch (err) {
        setCloudError(parseCloudError(err));
        setSyncLabel('Firestore write failed');
        showToast('Failed to update colors in Firestore');
      }
    },
    [activeFloor, user, searchMatchKeys, showToast]
  );

  // Rename floor in Cloud Firestore
  const handleConfirmRenameFloor = useCallback(
    async (floorId: string, newName: string) => {
      if (!user) return;
      const target = floors.find((f) => f.id === floorId);
      if (!target) return;

      setSyncLabel('Saving...');
      try {
        await upsertCloudFloorMeta({
          floorId,
          name: newName,
          offset: target.offset,
          rowCount: target.rowCount,
          colCount: target.colCount,
        });
        setFloors((prev) =>
          prev.map((f) => (f.id === floorId ? { ...f, name: newName } : f))
        );
        setCloudError(null);
        setSyncLabel('Synced to Firestore');
        showToast(`Renamed to "${newName}" · Synced to Firestore`);
      } catch (err) {
        setCloudError(parseCloudError(err));
        setSyncLabel('Firestore write failed');
        showToast('Failed to rename floor in Firestore');
      }
    },
    [floors, user, showToast]
  );

  // Delete floor and its edits from Cloud Firestore
  const handleConfirmDeleteFloor = useCallback(
    async (floorId: string) => {
      if (!user) return;
      const idx = floors.findIndex((f) => f.id === floorId);
      if (idx === -1) return;
      const target = floors[idx];
      const remaining = floors.filter((f) => f.id !== floorId);

      setSyncLabel('Deleting...');
      try {
        await deleteCloudFloor(floorId);
        if (BUNDLED_FLOORS.some((b) => b.id === floorId)) {
          markDeletedBundledFloor(user.uid, floorId);
        }
        setFloors(remaining);
        if (activeFloorId === floorId) {
          const nextFloor = remaining[idx] || remaining[idx - 1] || null;
          setActiveFloorId(nextFloor?.id || '');
          setZoneFilter('');
          setSearchQuery('');
          setDrawerTarget(null);
          setActiveMatchIndex(0);
        }
        setCloudError(null);
        setSyncLabel('Synced to Firestore');
        showToast(`Deleted "${target.name}" from Firestore`);
      } catch (err) {
        setCloudError(parseCloudError(err));
        setSyncLabel('Firestore delete failed');
        showToast('Failed to delete floor from Firestore');
      }
    },
    [floors, activeFloorId, user, showToast]
  );

  const handleRestoreDefaultFloors = useCallback(async () => {
    if (!user) return;
    clearDeletedBundledFloors(user.uid);
    await loadFloorsForUser(user.uid, user.emailVerified);
    showToast('Restored default floors (3rd, 4th, 10th)');
  }, [user, loadFloorsForUser, showToast]);

  // Bulk asset update on current floor & persist to Cloud Firestore
  const handleBulkUpdateAssets = useCallback(
    async (file: File) => {
      if (!activeFloor || !user) return;
      const { updates, matched, skipped } = await parseBulkAssetFile(file, activeFloor);
      if (matched === 0) {
        throw new Error(
          'No matching workstations found. Include port_number, pc_name, or row/col columns.'
        );
      }
      const nextEdits = { ...activeFloor.edits, ...updates };
      const updatedFloor = buildFloorPlan({
        id: activeFloor.id,
        name: activeFloor.name,
        source: activeFloor.source,
        portLayer: activeFloor.portLayer,
        pcLayer: activeFloor.pcLayer,
        offset: activeFloor.offset,
        colorPriority: activeFloor.colorPriority,
        edits: nextEdits,
      });

      setSyncLabel('Saving...');
      try {
        await saveCloudBulkEdits({
          floorId: activeFloor.id,
          floorName: activeFloor.name,
          offset: updatedFloor.offset,
          rowCount: updatedFloor.rowCount,
          colCount: updatedFloor.colCount,
          updates,
        });
        setFloors((prev) => prev.map((f) => (f.id === activeFloor.id ? updatedFloor : f)));
        setCloudError(null);
        setSyncLabel('Synced to Firestore');
        showToast(
          `Updated ${matched} workstation${matched === 1 ? '' : 's'}${skipped ? ` (${skipped} skipped)` : ''} · Synced`
        );
      } catch (err) {
        const parsed = parseCloudError(err);
        setCloudError(parsed);
        setSyncLabel('Firestore write failed');
        throw new Error(`${parsed.title}: ${parsed.message}`);
      }
    },
    [activeFloor, user, showToast]
  );

  // Google Sign-In / Sign-Out handlers
  const handleSignIn = useCallback(async () => {
    setAuthLoading(true);
    setAuthError(null);
    try {
      await signInWithGoogle();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Google Sign-In failed.';
      if (msg.includes('popup-closed-by-user')) {
        setAuthError('Sign-in popup was closed before finishing. Please try again.');
      } else if (msg.includes('popup-blocked')) {
        setAuthError('Pop-up was blocked by your browser. Allow pop-ups for this site and try again.');
      } else if (msg.includes('unauthorized-domain')) {
        setAuthError('This domain is not authorized for Google Sign-In in your Firebase project.');
      } else {
        setAuthError(msg);
      }
    } finally {
      setAuthLoading(false);
    }
  }, []);

  const handleSignOut = useCallback(async () => {
    setAuthLoading(true);
    try {
      await signOutUser();
    } finally {
      setAuthLoading(false);
    }
  }, []);

  const handleRetrySync = useCallback(() => {
    if (!user) return;
    loadFloorsForUser(user.uid, user.emailVerified);
  }, [user, loadFloorsForUser]);

  // 1. Checking auth session
  if (!authReady) {
    return (
      <div className="h-[100dvh] w-screen bg-slate-50 flex flex-col items-center justify-center gap-3 text-slate-500">
        <Loader2 className="w-6 h-6 animate-spin text-blue-600" />
        <span className="text-sm font-medium">Checking authentication...</span>
      </div>
    );
  }

  // 2. Auth Gate: block floor plan access until signed in with Google
  if (firebaseStartupError || !user) {
    return (
      <AuthGate
        onSignIn={handleSignIn}
        loading={authLoading}
        error={authError}
        configError={firebaseStartupError}
      />
    );
  }

  const selectedCellKey = drawerTarget
    ? makeCellKey(drawerTarget.row, drawerTarget.col)
    : null;

  return (
    <div className="h-[100dvh] w-screen overflow-hidden overscroll-none flex flex-col bg-slate-50 text-slate-900">
      <TopBar
        floors={floors}
        activeFloorId={activeFloor?.id || ''}
        onSelectFloor={handleSelectFloor}
        onRenameFloor={(floor) => setRenameTarget(floor)}
        onDeleteFloor={(floor) => setDeleteTarget(floor)}
        onOpenImport={() => setImportOpen(true)}
        user={user}
        onSignIn={handleSignIn}
        onSignOut={handleSignOut}
        authLoading={authLoading}
      />

      {cloudError && (
        <CloudErrorBanner
          error={cloudError}
          onRetry={cloudError.kind !== 'config' ? handleRetrySync : undefined}
          onDismiss={() => setCloudError(null)}
          retrying={loadingFloors}
        />
      )}

      {activeFloor && (
        <>
          <Toolbar
            activeFloorName={activeFloor.name}
            searchQuery={searchQuery}
            onSearchChange={setSearchQuery}
            matchCount={searchMatchKeys.length}
            searchBreakdown={searchBreakdown}
            activeMatchIndex={activeMatchIndex}
            onPrevMatch={handlePrevMatch}
            onNextMatch={handleNextMatch}
            onBulkColorMatches={handleBulkColorMatches}
            displayMode={displayMode}
            onDisplayModeChange={setDisplayMode}
            statusFilter={statusFilter}
            onStatusFilterChange={setStatusFilter}
            zoneFilter={zoneFilter}
            zones={activeFloor.zones}
            onZoneFilterChange={setZoneFilter}
            onOpenAlign={() => setAlignOpen(true)}
            onExportXLSX={handleExportStyledXLSX}
            onExportCSV={() => {
              exportFloorAsCSV(activeFloor);
              showToast(`Exported ${activeFloor.name} Raw Data (CSV)`);
            }}
            exporting={exporting}
            searchInputRef={searchInputRef}
          />

          <SummaryStrip floor={activeFloor} syncLabel={syncLabel} />
        </>
      )}

      {loadingFloors ? (
        <div className="flex-1 flex flex-col items-center justify-center gap-3 text-slate-500">
          <Loader2 className="w-6 h-6 animate-spin text-blue-600" />
          <span className="text-sm font-medium">Loading floor plans from Cloud Firestore...</span>
        </div>
      ) : activeFloor ? (
        <FloorGrid
          floor={activeFloor}
          displayMode={displayMode}
          statusFilter={statusFilter}
          zoneFilter={zoneFilter}
          searchMatches={searchMatchSet}
          activeMatchKey={activeMatchKey}
          selectedCellKey={selectedCellKey}
          zoom={zoom}
          onZoomChange={setZoom}
          onSelectCell={handleSelectCell}
        />
      ) : (
        <div className="flex-1 flex items-center justify-center p-6">
          <div className="max-w-md w-full bg-white border border-slate-200 rounded-xl p-8 text-center space-y-4">
            <div className="w-11 h-11 rounded-lg bg-slate-100 border border-slate-200 flex items-center justify-center mx-auto text-slate-500">
              <FileSpreadsheet className="w-5 h-5" />
            </div>
            <div className="space-y-1.5">
              <h2 className="text-base font-semibold text-slate-900">
                {cloudError ? 'Unable to load floor plans' : 'No floors available'}
              </h2>
              <p className="text-sm text-slate-600 leading-relaxed">
                {cloudError
                  ? 'Resolve the Firestore error above and retry syncing your workspace.'
                  : 'Import an Excel workbook (.xlsx/.xls) or paired CSV floor sheets to sync them to Cloud Firestore.'}
              </p>
            </div>
            <div className="flex items-center justify-center gap-2.5 pt-1">
              {cloudError ? (
                <button
                  type="button"
                  onClick={handleRetrySync}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Retry Cloud Sync
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => setImportOpen(true)}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors cursor-pointer"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    Import Floor Workbook
                  </button>
                  <button
                    type="button"
                    onClick={handleRestoreDefaultFloors}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-600 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 hover:text-slate-900 transition-colors cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    Restore Defaults
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {activeFloor && (
        <>
          <WorkstationDrawer
            open={drawerTarget !== null}
            floorName={activeFloor.name}
            row={drawerTarget?.row ?? 0}
            col={drawerTarget?.col ?? 0}
            cell={drawerTarget?.cell ?? null}
            zones={activeFloor.zones}
            onClose={() => setDrawerTarget(null)}
            onSave={handleSaveWorkstation}
          />

          <AlignLayersModal
            open={alignOpen}
            floor={activeFloor}
            onClose={() => setAlignOpen(false)}
            onApply={handleApplyAlignment}
          />
        </>
      )}

      <RenameFloorModal
        open={renameTarget !== null}
        floor={renameTarget}
        existingNames={floors.map((f) => f.name)}
        onClose={() => setRenameTarget(null)}
        onConfirm={handleConfirmRenameFloor}
      />

      <DeleteFloorModal
        open={deleteTarget !== null}
        floor={deleteTarget}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleConfirmDeleteFloor}
      />

      <ImportModal
        open={importOpen}
        activeFloor={activeFloor}
        onClose={() => setImportOpen(false)}
        onImportFloorFiles={handleImportFloorFiles}
        onBulkUpdateAssets={handleBulkUpdateAssets}
      />

      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-5 left-5 z-50 bg-slate-900 text-white text-xs font-medium px-4 py-2.5 rounded-lg shadow-lg pointer-events-none"
        >
          {toast}
        </div>
      )}
    </div>
  );
}
