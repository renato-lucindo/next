import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Icon } from "./components";
import "./action-menu.css";

export type MenuAction = {
  label: string;
  /** Names the target when the same action repeats in a list. */
  ariaLabel?: string;
  onSelect?: () => void;
  /** Opens this address in a new tab instead of running an action. */
  href?: string;
  disabled?: boolean;
  danger?: boolean;
  /** Draws a divider above this action. */
  separated?: boolean;
};

/** Secondary actions behind one button, following the ARIA menu button pattern. */
export function ActionMenu({
  label,
  actions,
  disabled = false,
  children,
}: {
  label: string;
  actions: MenuAction[];
  disabled?: boolean;
  /** Visible text. Without it the button shows only the "more" icon. */
  children?: ReactNode;
}) {
  const id = useId();
  const [expanded, setExpanded] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);

  function position() {
    const bounds = button.current?.getBoundingClientRect();
    const menu = panel.current;
    if (!bounds || !menu) return;
    const width = document.documentElement.clientWidth;
    menu.style.left =
      Math.max(8, Math.min(bounds.right, width - 8) - menu.offsetWidth) + "px";
    const below = innerHeight - bounds.bottom;
    menu.style.top =
      Math.max(
        8,
        below >= menu.offsetHeight + 12 || bounds.top < below
          ? Math.min(bounds.bottom + 4, innerHeight - menu.offsetHeight - 8)
          : bounds.top - menu.offsetHeight - 4,
      ) + "px";
  }
  useEffect(() => {
    if (!expanded) return;
    window.addEventListener("scroll", position, true);
    window.addEventListener("resize", position);
    return () => {
      window.removeEventListener("scroll", position, true);
      window.removeEventListener("resize", position);
    };
  }, [expanded]);
  function close() {
    panel.current?.hidePopover();
    button.current?.focus({ preventScroll: true });
  }
  return (
    <span className="action-menu">
      <button
        ref={button}
        type="button"
        popoverTarget={id}
        className={`secondary action-menu-trigger${children ? "" : " is-icon"}`}
        aria-label={label}
        title={children ? undefined : "Mais ações"}
        aria-haspopup="menu"
        aria-expanded={expanded}
        disabled={disabled}
      >
        {children}
        <Icon name={children ? "chevronDown" : "more"} />
      </button>
      <div
        ref={panel}
        id={id}
        popover="auto"
        role="menu"
        aria-label={label}
        className="action-menu-items"
        onBeforeToggle={(event) => {
          // Its size is known only once open: hidden until it is in place.
          if (event.newState === "open")
            event.currentTarget.style.visibility = "hidden";
        }}
        onToggle={(event) => {
          const open = event.newState === "open";
          setExpanded(open);
          if (open) {
            position();
            event.currentTarget.style.visibility = "";
            panel.current
              ?.querySelector<HTMLElement>("[role=menuitem]:not(:disabled)")
              ?.focus({ preventScroll: true });
          }
        }}
        onKeyDown={(event) => {
          const items = Array.from(
            event.currentTarget.querySelectorAll<HTMLElement>(
              "[role=menuitem]:not(:disabled)",
            ),
          );
          const index = items.indexOf(document.activeElement as HTMLElement);
          const next = {
            ArrowDown: (index + 1) % items.length,
            ArrowUp: (index - 1 + items.length) % items.length,
            Home: 0,
            End: items.length - 1,
          }[event.key];
          if (next !== undefined) {
            event.preventDefault();
            items[next]?.focus();
          } else if (event.key === "Escape") {
            event.preventDefault();
            close();
          } else if (event.key === "Tab") close();
        }}
      >
        {actions.map((action) => {
          const shared = {
            role: "menuitem",
            tabIndex: -1,
            className:
              [action.danger && "is-danger", action.separated && "is-separated"]
                .filter(Boolean)
                .join(" ") || undefined,
            "aria-label": action.ariaLabel,
          };
          return action.href ? (
            <a
              key={action.label}
              {...shared}
              href={action.href}
              target="_blank"
              rel="noopener noreferrer"
              onClick={close}
            >
              {action.label}
            </a>
          ) : (
            <button
              key={action.label}
              {...shared}
              type="button"
              disabled={action.disabled}
              onClick={() => {
                // Focus goes back first, so a dialog returns it to this button.
                close();
                action.onSelect?.();
              }}
            >
              {action.label}
            </button>
          );
        })}
      </div>
    </span>
  );
}
