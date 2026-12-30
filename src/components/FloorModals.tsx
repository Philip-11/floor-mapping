import { useEffect, useRef, useState } from 'react';
import { AlertTriangle, Pencil, Trash2, X } from 'lucide-react';
import { type FloorPlan, VALIDATION_LIMITS } from '../types/floorplan';

interface RenameFloorModalProps {
  open: boolean;
  floor: FloorPlan | null;
  existingNames: string[];
  onClose: () => void;
  onConfirm: (floorId: string, newName: string) => Promise<void>;
}

export function RenameFloorModal({
  open,
  floor,
  existingNames,
  onClose,
  onConfirm,
}: RenameFloorModalProps) {
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open && floor) {
      setName(floor.name);
      setError('');
      // Focus and select existing name on next frame
      requestAnimationFrame(() => {
        inputRef.current?.focus();
        inputRef.current?.select();
      });
    }
  }, [open, floor]);

  if (!open || !floor) return null;

  const trimmed = name.trim();
  const isDuplicate = existingNames.some(
    (n) =>
      n.trim().toLowerCase() === trimmed.toLowerCase() &&
      n.trim().toLowerCase() !== floor.name.trim().toLowerCase()
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!trimmed) {
      setError('Floor name cannot be empty.');
      return;
    }
    if (isDuplicate) {
      setError(`A floor named "${trimmed}" already exists.`);
      return;
    }
    if (trimmed === floor.name) {
      onClose();
      return;
    }

    setSaving(true);
    setError('');
    try {
      await onConfirm(floor.id, trimmed);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to rename floor.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div
        className="absolute inset-0 bg-slate-900/30 backdrop-blur-[1px]"
        onClick={onClose}
      />

      <form
        role="dialog"
        aria-label="Rename floor"
        onSubmit={handleSubmit}
        className="relative w-full max-w-md bg-white border border-slate-200 rounded-xl shadow-2xl overflow-hidden"
      >
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Pencil className="w-4 h-4 text-slate-500" />
            <h2 className="text-base font-semibold text-slate-900">Rename Floor</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-3">
          <div>
            <label
              htmlFor="rename-floor-input"
              className="block text-xs font-medium text-slate-700 mb-1.5"
            >
              Display name
            </label>
            <input
              ref={inputRef}
              id="rename-floor-input"
              type="text"
              value={name}
              onChange={(e) => {
                setName(e.target.value.slice(0, VALIDATION_LIMITS.floorNameMaxLength));
                if (error) setError('');
              }}
              placeholder="e.g. 4th Floor West"
              className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:bg-white focus:border-blue-500 focus:ring-2 focus:ring-blue-500/15"
            />
            <div className="mt-1.5 flex items-center justify-between text-[11px] text-slate-400">
              <span>Updates toolbar, drawer, and CSV/Excel exports</span>
              <span className="font-mono tabular-nums">
                {name.length}/{VALIDATION_LIMITS.floorNameMaxLength}
              </span>
            </div>
          </div>

          {error && (
            <p className="text-xs text-red-600 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
              {error}
            </p>
          )}
        </div>

        <div className="px-6 py-3.5 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-2.5">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-xs font-medium text-slate-600 hover:text-slate-900 rounded-lg hover:bg-slate-200/60 transition-colors cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving || !trimmed || isDuplicate}
            className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-50 transition-colors cursor-pointer"
          >
            {saving ? 'Saving...' : 'Save Name'}
          </button>
        </div>
      </form>
    </div>
  );
}

interface DeleteFloorModalProps {
  open: boolean;
  floor: FloorPlan | null;
  onClose: () => void;
  onConfirm: (floorId: string) => Promise<void>;
}

export function DeleteFloorModal({
  open,
  floor,
  onClose,
  onConfirm,
}: DeleteFloorModalProps) {
  const [deleting, setDeleting] = useState(false);

  if (!open || !floor) return null;

  const editedCount = Object.keys(floor.edits).length;

  const handleConfirm = async () => {
    setDeleting(true);
    try {
      await onConfirm(floor.id);
      onClose();
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div
        className="absolute inset-0 bg-slate-900/30 backdrop-blur-[1px]"
        onClick={onClose}
      />

      <div
        role="dialog"
        aria-label="Delete floor confirmation"
        className="relative w-full max-w-md bg-white border border-slate-200 rounded-xl shadow-2xl overflow-hidden"
      >
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 text-red-700">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <h2 className="text-base font-semibold text-slate-900">Delete Floor</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-3">
          <p className="text-sm text-slate-700 leading-relaxed">
            Remove <strong className="text-slate-900">{floor.name}</strong> from your floor switcher? All{' '}
            <span className="font-mono font-semibold tabular-nums text-slate-900">
              {floor.stats.totalWorkstations}
            </span>{' '}
            workstations
            {editedCount > 0 ? (
              <>
                {' '}and{' '}
                <span className="font-mono font-semibold tabular-nums text-slate-900">
                  {editedCount}
                </span>{' '}
                saved asset record{editedCount === 1 ? '' : 's'}
              </>
            ) : null}{' '}
            on this floor will be deleted from this workspace and synced cloud storage.
          </p>
          <p className="text-xs text-slate-500">
            This action cannot be undone. Consider exporting an Excel or CSV backup first.
          </p>
        </div>

        <div className="px-6 py-3.5 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-2.5">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-xs font-medium text-slate-600 hover:text-slate-900 rounded-lg hover:bg-slate-200/60 transition-colors cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleConfirm}
            disabled={deleting}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-red-600 rounded-lg hover:bg-red-700 disabled:opacity-50 transition-colors cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
            {deleting ? 'Deleting...' : 'Delete Floor'}
          </button>
        </div>
      </div>
    </div>
  );
}
