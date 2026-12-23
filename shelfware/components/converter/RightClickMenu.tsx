import { useEffect, useLayoutEffect, useRef, type ReactNode, type SyntheticEvent } from 'react';
import { createPortal } from 'react-dom';
import type { LucideIcon } from 'lucide-react';

/** The look of every menu in the editor. */
export const MENU = 'rounded-lg border border-slate-200 bg-white p-1.5 text-xs text-slate-700 shadow-lg';
export const ITEM = 'flex w-full items-center gap-2 whitespace-nowrap rounded-md px-2 py-1.5 text-left hover:bg-slate-100';
export const ICON = 'h-3.5 w-3.5 shrink-0';

export interface MenuItem {
  label: string;
  Icon: LucideIcon;
  /** The keys that do the same. */
  keys?: string;
  isDisabled?: boolean;
  run: () => void;
}

interface RightClickMenuProps {
  /** Where the user clicked, on the screen. */
  at: { x: number; y: number };
  /** With a line between the groups. */
  groups: MenuItem[][];
  /** More items, above the groups. */
  children?: ReactNode;
  onClose: () => void;
}

const separator = <div role="separator" className="my-1 h-px bg-slate-200" />;
const stop = (e: SyntheticEvent) => e.stopPropagation();

/** To React, the slide is around a menu that is opened from it. What happens in the menu must not reach the slide. */
export const KEEP_IN_MENU = {
  onPointerDown: stop,
  onClick: stop,
  onDoubleClick: stop,
  onKeyDown: stop,
  onContextMenu: (e: SyntheticEvent) => {
    e.preventDefault();
    e.stopPropagation();
  },
};

/** The one right-click menu: for objects, tables, the empty slide and the slide list. */
export function RightClickMenu({ at, groups, children, onClose }: RightClickMenuProps) {
  const ref = useRef<HTMLDivElement>(null);

  // Rows and columns of a table come in later, so the place is checked each time
  useLayoutEffect(() => {
    const menu = ref.current;
    if (!menu) return;
    menu.style.left = `${Math.max(8, Math.min(at.x, window.innerWidth - menu.offsetWidth - 8))}px`;
    menu.style.top = `${Math.max(8, Math.min(at.y, window.innerHeight - menu.offsetHeight - 8))}px`;
  });

  // The menu takes the keys, and gives them back to where they were
  useLayoutEffect(() => {
    const before = document.activeElement;
    const menu = ref.current;
    menu?.focus({ preventScroll: true });
    return () => {
      const isInMenu = !document.activeElement || document.activeElement === document.body || menu?.contains(document.activeElement);
      if (isInMenu && before instanceof HTMLElement && before.isConnected) before.focus({ preventScroll: true });
    };
  }, []);

  useEffect(() => {
    const closeOutside = (e: Event) => {
      if (!(e.target instanceof Node && ref.current?.contains(e.target))) onClose();
    };
    window.addEventListener('pointerdown', closeOutside, true);
    window.addEventListener('wheel', closeOutside, true);
    window.addEventListener('blur', onClose);
    window.addEventListener('resize', onClose);
    return () => {
      window.removeEventListener('pointerdown', closeOutside, true);
      window.removeEventListener('wheel', closeOutside, true);
      window.removeEventListener('blur', onClose);
      window.removeEventListener('resize', onClose);
    };
  });

  // Not through React: the rows and columns of a table are drawn by the table, so React would send their keys there
  useEffect(() => {
    const menu = ref.current;
    if (!menu) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Enter' || e.key === ' ') return; // The button does it
      e.preventDefault();
      e.stopPropagation();
      if (e.key === 'Escape' || e.key === 'Tab') return onClose();
      const items = [...menu.querySelectorAll<HTMLElement>('[role=menuitem]:not(:disabled)')];
      const now = items.findIndex((item) => item === document.activeElement);
      const next: Record<string, number> = {
        ArrowDown: (now + 1) % items.length,
        ArrowUp: (Math.max(now, 0) - 1 + items.length) % items.length,
        Home: 0,
        End: items.length - 1,
      };
      items[next[e.key]]?.focus();
    };
    menu.addEventListener('keydown', onKeyDown, true);
    return () => menu.removeEventListener('keydown', onKeyDown, true);
  });

  return createPortal(
    <div
      ref={ref}
      role="menu"
      aria-label="Right-click menu"
      data-right-click-menu
      tabIndex={-1}
      className={`${MENU} studio-scroll focus:outline-none`}
      style={{ position: 'fixed', zIndex: 60, minWidth: 190, maxHeight: 'calc(100vh - 16px)', overflowY: 'auto', overscrollBehavior: 'contain' }}
      {...KEEP_IN_MENU}
    >
      {children && (
        <>
          {children}
          {separator}
        </>
      )}
      {groups.map((group, i) => (
        <div key={group[0]?.label}>
          {i > 0 && separator}
          {group.map(({ label, Icon, keys, isDisabled, run }) => (
            <button
              key={label}
              type="button"
              role="menuitem"
              aria-label={label}
              disabled={isDisabled}
              className={`${ITEM} focus:bg-slate-100 focus:outline-none disabled:pointer-events-none disabled:opacity-40`}
              onClick={() => {
                onClose();
                run();
              }}
            >
              <Icon className={ICON} />
              {label}
              {keys && <span className="ml-auto pl-6 text-[11px] text-slate-400">{keys}</span>}
            </button>
          ))}
        </div>
      ))}
    </div>,
    document.body
  );
}
