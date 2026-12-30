import { useEffect, useState } from 'react';
import { type User } from 'firebase/auth';
import { LogIn, LogOut, Pencil, Trash2, Upload } from 'lucide-react';
import { type FloorPlan } from '../types/floorplan';

interface TopBarProps {
  floors: FloorPlan[];
  activeFloorId: string;
  onSelectFloor: (id: string) => void;
  onRenameFloor: (floor: FloorPlan) => void;
  onDeleteFloor: (floor: FloorPlan) => void;
  onOpenImport: () => void;
  user: User | null;
  onSignIn: () => void;
  onSignOut: () => void;
  authLoading: boolean;
}

export function TopBar({
  floors,
  activeFloorId,
  onSelectFloor,
  onRenameFloor,
  onDeleteFloor,
  onOpenImport,
  user,
  onSignIn,
  onSignOut,
  authLoading,
}: TopBarProps) {
  const [contextMenu, setContextMenu] = useState<{
    x: number;
    y: number;
    floor: FloorPlan;
  } | null>(null);

  useEffect(() => {
    if (!contextMenu) return;
    const close = () => setContextMenu(null);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
    };
    window.addEventListener('mousedown', close);
    window.addEventListener('scroll', close, true);
    window.addEventListener('resize', close);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('mousedown', close);
      window.removeEventListener('scroll', close, true);
      window.removeEventListener('resize', close);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [contextMenu]);

  const handleTabContextMenu = (e: React.MouseEvent, floor: FloorPlan) => {
    e.preventDefault();
    const menuWidth = 176;
    const x = Math.min(e.clientX, window.innerWidth - menuWidth - 8);
    const y = Math.min(e.clientY, window.innerHeight - 96);
    setContextMenu({ x, y, floor });
  };

  return (
    <>
      <header className="h-14 bg-white border-b border-slate-200 px-5 flex items-center justify-between gap-8 shrink-0">
        {/* Zone 1: Brand wordmark (single element) */}
        <a
          href="#top"
          onClick={(e) => e.preventDefault()}
          className="text-[17px] font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
        >
          FloorGrid IT
        </a>

        {/* Zone 2: Single-line floor switcher navigation with Rename & Delete controls */}
        <nav
          aria-label="Floors"
          className="flex items-center gap-5 overflow-x-auto no-scrollbar min-w-0"
        >
          {floors.length === 0 ? (
            <span className="text-xs text-slate-400 whitespace-nowrap">No floors loaded</span>
          ) : (
            floors.map((floor) => {
              const active = floor.id === activeFloorId;
              return (
                <div
                  key={floor.id}
                  onContextMenu={(e) => handleTabContextMenu(e, floor)}
                  className="group relative h-14 flex items-center gap-1 shrink-0"
                >
                  <button
                    type="button"
                    onClick={() => onSelectFloor(floor.id)}
                    title={`${floor.name} — right-click for options`}
                    className={`h-full px-1 text-sm font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                      active ? 'text-slate-900' : 'text-slate-500 hover:text-slate-800'
                    }`}
                  >
                    {floor.name}
                  </button>

                  {/* Rename / Delete inline controls (visible on active tab and on hover/focus) */}
                  <div
                    className={`flex items-center gap-0.5 transition-opacity shrink-0 ${
                      active
                        ? 'opacity-100'
                        : 'opacity-0 group-hover:opacity-100 focus-within:opacity-100'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onRenameFloor(floor);
                      }}
                      title={`Rename ${floor.name}`}
                      aria-label={`Rename ${floor.name}`}
                      className="p-1 text-slate-400 hover:text-slate-900 hover:bg-slate-100 rounded transition-colors cursor-pointer"
                    >
                      <Pencil className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onDeleteFloor(floor);
                      }}
                      title={`Delete ${floor.name}`}
                      aria-label={`Delete ${floor.name}`}
                      className="p-1 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded transition-colors cursor-pointer"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>

                  {active && (
                    <span className="absolute inset-x-0 bottom-0 h-[2px] bg-blue-600 rounded-t-full pointer-events-none" />
                  )}
                </div>
              );
            })
          )}
        </nav>

        {/* Zone 3: Signed-in user info, Sign Out & primary Import action */}
        <div className="flex items-center gap-3 shrink-0">
          {user ? (
            <div className="flex items-center gap-2.5 shrink-0">
              <div
                className="hidden sm:flex flex-col items-end leading-tight min-w-0 max-w-[190px]"
                title={`${user.displayName || 'Google User'}${user.email ? ` (${user.email})` : ''}`}
              >
                <span className="text-xs font-semibold text-slate-900 truncate max-w-full">
                  {user.displayName || user.email?.split('@')[0] || 'Account'}
                </span>
                {user.email && (
                  <span className="text-[11px] text-slate-500 truncate max-w-full">
                    {user.email}
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={onSignOut}
                disabled={authLoading}
                title={`Sign out${user.email ? ` (${user.email})` : ''}`}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-slate-50 border border-slate-200 hover:bg-slate-100 hover:text-slate-900 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Sign Out</span>
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={onSignIn}
              disabled={authLoading}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 rounded-lg hover:bg-slate-100 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <LogIn className="w-3.5 h-3.5" />
              Sign in
            </button>
          )}

          <button
            type="button"
            onClick={onOpenImport}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5" />
            Import
          </button>
        </div>
      </header>

      {/* Fixed-position context menu so overflow-x-auto never clips it */}
      {contextMenu && (
        <div
          role="menu"
          onMouseDown={(e) => e.stopPropagation()}
          style={{ top: contextMenu.y, left: contextMenu.x }}
          className="fixed z-50 w-44 bg-white border border-slate-200 rounded-lg shadow-lg py-1"
        >
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              const target = contextMenu.floor;
              setContextMenu(null);
              onRenameFloor(target);
            }}
            className="w-full px-3 py-2 text-left text-xs font-medium text-slate-700 hover:bg-slate-50 flex items-center gap-2 cursor-pointer"
          >
            <Pencil className="w-3.5 h-3.5 text-slate-400" />
            Rename floor
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              const target = contextMenu.floor;
              setContextMenu(null);
              onDeleteFloor(target);
            }}
            className="w-full px-3 py-2 text-left text-xs font-medium text-red-600 hover:bg-red-50 flex items-center gap-2 cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5 text-red-500" />
            Delete floor
          </button>
        </div>
      )}
    </>
  );
}
