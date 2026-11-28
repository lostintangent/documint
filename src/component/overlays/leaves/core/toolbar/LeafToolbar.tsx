// Shared compact toolbar for leaf chrome. Houses icon buttons, vertical
// dividers, and dropdown menus with optional separators. Stays in one
// file because the compound parts are small, tightly coupled, and easier
// to read together than split apart.
//
// Callers write declarative JSX:
//
//   <LeafToolbar>
//     <LeafToolbar.Button icon={Foo} label="..." onClick={...} />
//     <LeafToolbar.Divider />
//     <LeafToolbar.Menu icon={Bar} label="..." onSelect={...}>
//       <LeafToolbar.MenuItem icon={Baz} text="..." value="..." />
//       <LeafToolbar.MenuDivider />
//       <LeafToolbar.MenuItem icon={Qux} text="..." value="..." />
//     </LeafToolbar.Menu>
//   </LeafToolbar>
//
// Each `LeafToolbar.*` part renders itself, so callers can group parts in
// fragments. A menu hands its select-and-close callback to its items
// through `MenuSelectContext`.

import { ChevronDown, type LucideIcon } from "lucide-react";
import {
  createContext,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { LeafDivider } from "../LeafDivider";
import {
  getVisualViewportMetrics,
  resolveHorizontalOffset,
  resolveVerticalPlacement,
} from "../../../anchors/placement";
import { LeafButton } from "../LeafButton";
import { clx } from "../lib/clx";
import { equalShallowObject } from "../../../../store/core/equality";

/* === Public compound API === */

type LeafToolbarProps = {
  children: ReactNode;
};

type LeafToolbarButtonProps = {
  active?: boolean;
  className?: string;
  disabled?: boolean;
  icon: LucideIcon;
  label: string;
  onClick: () => void;
};

type LeafToolbarMenuProps = {
  active?: boolean;
  children: ReactNode;
  className?: string;
  disabled?: boolean;
  icon: LucideIcon;
  label: string;
  onSelect: (value: string) => void;
};

type LeafToolbarMenuItemProps = {
  active?: boolean;
  disabled?: boolean;
  icon: LucideIcon;
  text: string;
  value: string;
};

const MenuSelectContext = createContext((_value: string) => {});

function LeafToolbarRoot({ children }: LeafToolbarProps) {
  return <div className="py-1.5 px-2.5 flex items-center gap-2">{children}</div>;
}

function LeafToolbarButton({
  active = false,
  className,
  disabled = false,
  icon,
  label,
  onClick,
}: LeafToolbarButtonProps) {
  return (
    <LeafButton
      active={active}
      className={className}
      disabled={disabled}
      icon={icon}
      iconSize={15}
      title={label}
      {...toolbarPressHandlers(disabled, onClick)}
    />
  );
}

function LeafToolbarDivider() {
  return <LeafDivider orientation="vertical" />;
}

function LeafToolbarMenu({
  active = false,
  children,
  className,
  disabled = false,
  icon,
  label,
  onSelect,
}: LeafToolbarMenuProps) {
  const menuShellRef = useRef<HTMLDivElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const [isOpen, setIsOpen] = useState(false);
  const [menuPlacement, setMenuPlacement] = useState<MenuPlacement | null>(null);

  if (!isOpen && menuPlacement !== null) {
    setMenuPlacement(null);
  }

  if (disabled && isOpen) {
    setIsOpen(false);
  }

  // Placement. The popover renders twice on open: first
  // `position: fixed; visibility: hidden` so we can read its rendered
  // size (see `resolveMenuPlacementStyle(null)`), then re-rendered at
  // the computed `left` offset, below the trigger or flipped above it
  // when it doesn't fit. `useLayoutEffect` runs the measurement before
  // paint so the user never sees the off-screen first pass.
  useLayoutEffect(() => {
    if (!isOpen) return;

    const updateMenuPlacement = () => {
      const menuShell = menuShellRef.current;
      const menu = menuRef.current;
      if (!menuShell || !menu) return;
      const next = resolveMenuPlacement(menuShell, menu);
      setMenuPlacement((current) =>
        current && equalShallowObject(current, next) ? current : next,
      );
    };

    const menu = menuRef.current;
    if (!menu) return;

    const resizeObserver = new ResizeObserver(updateMenuPlacement);
    resizeObserver.observe(menu);
    updateMenuPlacement();
    window.visualViewport?.addEventListener("resize", updateMenuPlacement);
    window.addEventListener("resize", updateMenuPlacement);

    return () => {
      resizeObserver.disconnect();
      window.visualViewport?.removeEventListener("resize", updateMenuPlacement);
      window.removeEventListener("resize", updateMenuPlacement);
    };
  }, [isOpen]);

  // Outside-click dismissal. `composedPath()` walks across shadow-DOM
  // boundaries so portaled overlays don't fool the "is this in the menu?"
  // check; `capture: true` runs before any descendant handler.
  useEffect(() => {
    if (!isOpen) return;

    const handlePointerDown = (event: globalThis.PointerEvent) => {
      const menuShell = menuShellRef.current;
      const path = event.composedPath();
      if (menuShell && !path.includes(menuShell)) {
        setIsOpen(false);
      }
    };

    window.addEventListener("pointerdown", handlePointerDown, { capture: true });
    return () => {
      window.removeEventListener("pointerdown", handlePointerDown, { capture: true });
    };
  }, [isOpen]);

  return (
    <div className="relative inline-flex items-center" ref={menuShellRef}>
      <LeafButton
        aria-expanded={isOpen}
        aria-haspopup="menu"
        aria-pressed={active}
        // Show active state whenever the menu is open OR the action it
        // represents is currently active (e.g. a formatting mark applied).
        active={isOpen || active}
        className={clx("gap-1", className)}
        disabled={disabled}
        icon={icon}
        iconSize={15}
        title={label}
        {...toolbarPressHandlers(disabled, () => setIsOpen((open) => !open))}
      >
        <ChevronDown
          className={clx(
            "transition-transform duration-150 ease-in-out will-change-transform",
            isOpen && "rotate-180",
          )}
          size={13}
          strokeWidth={2.2}
        />
      </LeafButton>
      {isOpen && (
        <div
          className={MENU_SURFACE_CLASS}
          ref={menuRef}
          role="menu"
          style={resolveMenuPlacementStyle(menuPlacement)}
        >
          <MenuSelectContext.Provider
            value={(value) => {
              setIsOpen(false);
              onSelect(value);
            }}
          >
            {children}
          </MenuSelectContext.Provider>
        </div>
      )}
    </div>
  );
}

function LeafToolbarMenuItem({
  active = false,
  disabled = false,
  icon,
  text,
  value,
}: LeafToolbarMenuItemProps) {
  const onSelect = useContext(MenuSelectContext);

  return (
    <LeafButton
      active={active}
      disabled={disabled}
      icon={icon}
      iconSize={15}
      label={text}
      onClick={(event) => {
        suppressToolbarEvent(event);
        onSelect(value);
      }}
      onPointerDown={suppressToolbarEvent}
      role="menuitem"
    />
  );
}

function LeafToolbarMenuDivider() {
  return <LeafDivider />;
}

export const LeafToolbar = Object.assign(LeafToolbarRoot, {
  Button: LeafToolbarButton,
  Divider: LeafToolbarDivider,
  Menu: LeafToolbarMenu,
  MenuDivider: LeafToolbarMenuDivider,
  MenuItem: LeafToolbarMenuItem,
});

/* === Utilities === */

// Pixel gap between the trigger and the menu, on whichever side it opens.
const MENU_GAP = 10;

const MENU_SURFACE_CLASS =
  "absolute left-0 grid gap-1 w-max p-1.5 border border-leaf-border rounded-xl bg-leaf-bg [box-shadow:var(--documint-leaf-shadow)] text-sm";

// Suppresses the browser's default click handling so the toolbar's own
// pointerdown logic owns the interaction (avoids stealing focus from
// the editor surface, double-firing, etc.).
const suppressToolbarEvent = (event: {
  preventDefault: () => void;
  stopPropagation: () => void;
}) => {
  event.preventDefault();
  event.stopPropagation();
};

// Buttons act on pointerdown and swallow the click. Only the primary
// tap/click counts, never secondary buttons or extra touch pointers.
function toolbarPressHandlers(disabled: boolean, onPress: () => void) {
  return {
    onClick: suppressToolbarEvent,
    onPointerDown: (event: ReactPointerEvent<HTMLButtonElement>) => {
      suppressToolbarEvent(event);

      if (!disabled && event.isPrimary && event.button === 0) {
        onPress();
      }
    },
  };
}

type MenuPlacement = {
  horizontalOffset: number;
  verticalPlacement: "above" | "below";
};

function resolveMenuPlacement(menuShell: HTMLElement, menu: HTMLElement): MenuPlacement {
  const viewport = getVisualViewportMetrics();
  const triggerRect = menuShell.getBoundingClientRect();
  const menuRect = menu.getBoundingClientRect();

  return {
    horizontalOffset: resolveHorizontalOffset({
      anchorViewportLeft: triggerRect.left - viewport.offsetLeft,
      floatingWidth: menuRect.width,
    }),
    verticalPlacement: resolveVerticalPlacement({
      anchorViewportTop: triggerRect.bottom - viewport.offsetTop,
      floatingHeight: menuRect.height + MENU_GAP,
    }),
  };
}

// During the first measurement pass `placement` is null; position the
// menu off-screen-but-rendered so its size is readable without flashing.
function resolveMenuPlacementStyle(placement: MenuPlacement | null): CSSProperties {
  if (placement === null) {
    return {
      left: 0,
      position: "fixed",
      top: 0,
      visibility: "hidden",
    };
  }

  const offset = `calc(100% + ${MENU_GAP}px)`;
  return {
    left: `${placement.horizontalOffset}px`,
    ...(placement.verticalPlacement === "above" ? { bottom: offset } : { top: offset }),
  };
}
