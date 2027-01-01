import { useState } from 'react';
import {
  AlertTriangle,
  Check,
  Headphones,
  Pencil,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import {
  VALIDATION_LIMITS,
  clampString,
  looksLikeSerialNumber,
} from '../types/floorplan';

export interface HeadsetModelEntry {
  model: string;
  count: number;
  floorCount: number;
  isPreset: boolean;
}

interface ManageModelsModalProps {
  open: boolean;
  models: HeadsetModelEntry[];
  onClose: () => void;
  onAddModel: (newModel: string) => void | Promise<void>;
  onRenameModel: (oldModel: string, newModel: string) => Promise<void>;
  onDeleteModel: (model: string) => Promise<void>;
}

export function ManageModelsModal({
  open,
  models,
  onClose,
  onAddModel,
  onRenameModel,
  onDeleteModel,
}: ManageModelsModalProps) {
  const [newModelName, setNewModelName] = useState('');
  const [addConfirmedSerial, setAddConfirmedSerial] = useState(false);
  const [editingModel, setEditingModel] = useState<string | null>(null);
  const [draftName, setDraftName] = useState('');
  const [confirmDeleteModel, setConfirmDeleteModel] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  if (!open) return null;

  const resetState = () => {
    setNewModelName('');
    setAddConfirmedSerial(false);
    setEditingModel(null);
    setDraftName('');
    setConfirmDeleteModel(null);
    setError('');
  };

  const handleClose = () => {
    if (busy) return;
    resetState();
    onClose();
  };

  const startEdit = (model: string) => {
    setConfirmDeleteModel(null);
    setError('');
    setEditingModel(model);
    setDraftName(model);
  };

  const submitRename = async (entry: HeadsetModelEntry) => {
    const trimmed = clampString(draftName, VALIDATION_LIMITS.headsetModelMaxLength);
    if (!trimmed) {
      setError('Model name cannot be empty.');
      return;
    }
    if (trimmed === entry.model) {
      setEditingModel(null);
      setError('');
      return;
    }
    setBusy(true);
    setError('');
    try {
      await onRenameModel(entry.model, trimmed);
      setEditingModel(null);
      setDraftName('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to rename headset model.');
    } finally {
      setBusy(false);
    }
  };

  const submitDelete = async (entry: HeadsetModelEntry) => {
    setBusy(true);
    setError('');
    try {
      await onDeleteModel(entry.model);
      setConfirmDeleteModel(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete headset model.');
    } finally {
      setBusy(false);
    }
  };

  const submitAddModel = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = clampString(newModelName, VALIDATION_LIMITS.headsetModelMaxLength);
    if (!trimmed) {
      setError('Enter a headset model name to add.');
      return;
    }
    const existing = models.find((m) => m.model.toLowerCase() === trimmed.toLowerCase());
    if (existing) {
      setError(`"${existing.model}" already exists in the headset model list.`);
      return;
    }
    if (looksLikeSerialNumber(trimmed) && !addConfirmedSerial) {
      setAddConfirmedSerial(true);
      setError('');
      return;
    }
    setBusy(true);
    setError('');
    try {
      await onAddModel(trimmed);
      setNewModelName('');
      setAddConfirmedSerial(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to add headset model.');
    } finally {
      setBusy(false);
    }
  };

  const trimmedNewModel = clampString(newModelName, VALIDATION_LIMITS.headsetModelMaxLength);
  const newModelDuplicate = trimmedNewModel
    ? models.find((m) => m.model.toLowerCase() === trimmedNewModel.toLowerCase())
    : undefined;
  const newModelLooksLikeSerial = Boolean(trimmedNewModel && looksLikeSerialNumber(trimmedNewModel));

  const flaggedCount = models.filter((m) => looksLikeSerialNumber(m.model)).length;

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center p-4">
      <div
        className="absolute inset-0 bg-slate-900/35 backdrop-blur-[1px]"
        onClick={handleClose}
      />

      <div
        role="dialog"
        aria-label="Manage headset models"
        className="relative w-full max-w-lg bg-white border border-slate-200 rounded-xl shadow-2xl overflow-hidden max-h-[85vh] flex flex-col"
      >
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-slate-100 border border-slate-200 flex items-center justify-center text-slate-700 shrink-0">
              <Headphones className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base font-semibold text-slate-900">Manage Headset Models</h2>
              <p className="text-xs text-slate-500">
                Rename, merge duplicates, or delete models across all shared floors
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={handleClose}
            aria-label="Close manage models modal"
            className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg cursor-pointer disabled:opacity-50"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Add Model form */}
        <form
          onSubmit={submitAddModel}
          className="px-6 pt-4 pb-3 border-b border-slate-100 bg-slate-50/70 space-y-2 shrink-0"
        >
          <label
            htmlFor="add-headset-model-input"
            className="block text-[11px] font-semibold text-slate-600 uppercase tracking-wide"
          >
            Add Model
          </label>
          <div className="flex items-center gap-2">
            <input
              id="add-headset-model-input"
              type="text"
              disabled={busy}
              value={newModelName}
              onChange={(e) => {
                setNewModelName(
                  e.target.value.slice(0, VALIDATION_LIMITS.headsetModelMaxLength)
                );
                setAddConfirmedSerial(false);
                setError('');
              }}
              placeholder="e.g. Blackwire 3220, Jabra Evolve2"
              className="flex-1 min-w-0 px-3 py-1.5 text-xs bg-white border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-500/15"
            />
            <button
              type="submit"
              disabled={busy || !trimmedNewModel || Boolean(newModelDuplicate)}
              className={`inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors shrink-0 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                newModelLooksLikeSerial && addConfirmedSerial
                  ? 'bg-amber-600 hover:bg-amber-700 text-white'
                  : 'bg-slate-900 hover:bg-slate-800 text-white'
              }`}
            >
              <Plus className="w-3.5 h-3.5" />
              {newModelLooksLikeSerial && addConfirmedSerial ? 'Add Anyway' : 'Add Model'}
            </button>
          </div>
          {newModelDuplicate && (
            <p className="text-[11px] text-rose-600">
              Duplicate: <strong>{newModelDuplicate.model}</strong> is already in the list.
            </p>
          )}
          {!newModelDuplicate && newModelLooksLikeSerial && (
            <p className="flex items-start gap-1.5 text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-md px-2.5 py-1.5">
              <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0 mt-0.5" />
              <span>
                This looks like a numeric serial number (8+ digits), not a headset model name.
                {addConfirmedSerial
                  ? ' Click "Add Anyway" to save it anyway.'
                  : ' Double-check before adding.'}
              </span>
            </p>
          )}
        </form>

        {/* Warning banner when pure numeric serial-like models are detected */}
        {flaggedCount > 0 && (
          <div className="mx-6 mt-4 flex items-start gap-2 bg-amber-50 border border-amber-200 rounded-lg px-3.5 py-2.5 text-xs text-amber-900 shrink-0">
            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
            <span>
              {flaggedCount} model{flaggedCount === 1 ? ' looks' : 's look'} like a numeric serial
              number (8+ digits). You can delete {flaggedCount === 1 ? 'it' : 'them'} below to clear
              affected stations.
            </span>
          </div>
        )}

        {/* Models list */}
        <div className="p-6 space-y-2 overflow-y-auto flex-1">
          {models.length === 0 ? (
            <div className="text-center py-8 text-sm text-slate-500">
              No headset models saved or detected yet.
            </div>
          ) : (
            <div className="border border-slate-200 rounded-xl divide-y divide-slate-100 overflow-hidden">
              {models.map((entry) => {
                const isEditing = editingModel === entry.model;
                const isConfirmingDelete = confirmDeleteModel === entry.model;
                const isSuspiciousSerial = looksLikeSerialNumber(entry.model);
                const draftTrimmed = draftName.trim();
                const mergeTarget =
                  isEditing &&
                  draftTrimmed &&
                  draftTrimmed.toLowerCase() !== entry.model.toLowerCase()
                    ? models.find(
                        (m) => m.model.toLowerCase() === draftTrimmed.toLowerCase()
                      )
                    : undefined;

                return (
                  <div key={entry.model} className="px-4 py-3 bg-white">
                    {isEditing ? (
                      <div className="space-y-2">
                        <div className="flex items-center gap-2">
                          <input
                            type="text"
                            autoFocus
                            disabled={busy}
                            value={draftName}
                            onChange={(e) =>
                              setDraftName(
                                e.target.value.slice(0, VALIDATION_LIMITS.headsetModelMaxLength)
                              )
                            }
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                submitRename(entry);
                              } else if (e.key === 'Escape') {
                                setEditingModel(null);
                                setError('');
                              }
                            }}
                            className="flex-1 min-w-0 px-2.5 py-1.5 text-xs font-medium bg-slate-50 border border-slate-300 rounded-md text-slate-900 focus:outline-none focus:bg-white focus:border-blue-600"
                          />
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => submitRename(entry)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-md disabled:opacity-50 cursor-pointer"
                          >
                            <Check className="w-3.5 h-3.5" />
                            {busy ? 'Saving...' : mergeTarget ? 'Merge' : 'Save'}
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => {
                              setEditingModel(null);
                              setError('');
                            }}
                            className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-md cursor-pointer"
                            aria-label="Cancel rename"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                        <p className="text-[11px] text-slate-500">
                          {mergeTarget ? (
                            <>
                              Will merge <strong>{entry.count}</strong> station
                              {entry.count === 1 ? '' : 's'} into existing model{' '}
                              <strong>{mergeTarget.model}</strong>.
                            </>
                          ) : entry.count > 0 ? (
                            <>
                              Will update <strong>{entry.count}</strong> station
                              {entry.count === 1 ? '' : 's'} across{' '}
                              <strong>{entry.floorCount}</strong> floor
                              {entry.floorCount === 1 ? '' : 's'} in one batch per floor.
                            </>
                          ) : (
                            'No stations currently assigned — updates dropdown list only.'
                          )}
                        </p>
                      </div>
                    ) : isConfirmingDelete ? (
                      <div className="space-y-2.5">
                        <div className="flex items-start gap-2 text-xs text-rose-800">
                          <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                          <span>
                            Delete <strong>{entry.model}</strong>
                            {entry.count > 0 ? (
                              <>
                                {' '}
                                and clear it from <strong>{entry.count}</strong> station
                                {entry.count === 1 ? '' : 's'} across{' '}
                                <strong>{entry.floorCount}</strong> floor
                                {entry.floorCount === 1 ? '' : 's'}?
                              </>
                            ) : (
                              ' from the model dropdown list?'
                            )}{' '}
                            <span className="text-rose-700/80">
                              Headset serial numbers are never removed.
                            </span>
                          </span>
                        </div>
                        <div className="flex items-center justify-end gap-2">
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => setConfirmDeleteModel(null)}
                            className="px-2.5 py-1 text-xs font-medium text-slate-600 hover:bg-slate-100 rounded-md cursor-pointer"
                          >
                            Cancel
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => submitDelete(entry)}
                            className="inline-flex items-center gap-1 px-3 py-1 text-xs font-semibold text-white bg-rose-600 hover:bg-rose-700 rounded-md disabled:opacity-50 cursor-pointer"
                          >
                            <Trash2 className="w-3 h-3" />
                            {busy
                              ? 'Deleting...'
                              : entry.count > 0
                                ? `Clear ${entry.count} & Delete`
                                : 'Delete Model'}
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="flex items-center justify-between gap-3">
                        <div className="min-w-0 flex items-center gap-2 flex-wrap">
                          <span
                            className={`text-xs font-semibold truncate ${
                              isSuspiciousSerial ? 'font-mono text-amber-800' : 'text-slate-900'
                            }`}
                          >
                            {entry.model}
                          </span>
                          {entry.isPreset && (
                            <span className="text-[10px] font-medium text-slate-500 bg-slate-100 border border-slate-200 rounded px-1.5 py-0.5">
                              Default
                            </span>
                          )}
                          {isSuspiciousSerial && (
                            <span className="inline-flex items-center gap-1 text-[10px] font-medium text-amber-800 bg-amber-100 border border-amber-200 rounded px-1.5 py-0.5">
                              <AlertTriangle className="w-2.5 h-2.5" />
                              Looks like serial
                            </span>
                          )}
                          <span className="text-[11px] font-mono tabular-nums text-slate-500">
                            {entry.count} station{entry.count === 1 ? '' : 's'}
                          </span>
                        </div>

                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => startEdit(entry.model)}
                            title={`Rename or merge "${entry.model}"`}
                            className="p-1.5 text-slate-400 hover:text-slate-900 hover:bg-slate-100 rounded-md transition-colors cursor-pointer disabled:opacity-50"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => {
                              setEditingModel(null);
                              setError('');
                              setConfirmDeleteModel(entry.model);
                            }}
                            title={`Delete "${entry.model}"`}
                            className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-md transition-colors cursor-pointer disabled:opacity-50"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {error && (
            <p className="text-xs text-rose-600 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2 mt-2">
              {error}
            </p>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-3 bg-slate-50 border-t border-slate-200 flex items-center justify-end shrink-0">
          <button
            type="button"
            disabled={busy}
            onClick={handleClose}
            className="px-4 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-100 cursor-pointer disabled:opacity-50"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
