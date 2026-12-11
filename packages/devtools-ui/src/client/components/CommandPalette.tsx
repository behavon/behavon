import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactElement } from "react";

export interface CommandPaletteItem {
  readonly id: string;
  readonly group: string;
  readonly label: string;
  readonly detail?: string;
  readonly keywords?: string;
  readonly run: () => void;
}

export interface CommandPaletteProps {
  readonly open: boolean;
  readonly items: readonly CommandPaletteItem[];
  readonly onClose: () => void;
}

export function CommandPalette({ open, items, onClose }: CommandPaletteProps): ReactElement | null {
  const [query, setQuery] = useState("");
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);
  // The element that had focus just before the palette opened; focus goes back to it on close.
  const openerRef = useRef<HTMLElement | null>(null);
  const wasOpenRef = useRef(false);

  useEffect(() => {
    if (open) {
      wasOpenRef.current = true;
      return;
    }
    if (!wasOpenRef.current) return;
    wasOpenRef.current = false;
    const opener = openerRef.current;
    openerRef.current = null;
    // Restore only when focus was lost with the palette; leave it alone if a run item moved it elsewhere.
    const active = document.activeElement;
    const focusLost = active === null || active === document.body || !active.isConnected;
    if (focusLost && opener !== null && opener.isConnected) opener.focus();
  }, [open]);

  useLayoutEffect(() => {
    if (open) {
      const active = document.activeElement;
      openerRef.current = active instanceof HTMLElement && active !== document.body ? active : null;
      setQuery("");
      setSelectedIndex(0);
      inputRef.current?.focus();
    }
  }, [open]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (q.length === 0) return items.slice(0, 40);
    return items
      .filter((item) => {
        const hay = `${item.group} ${item.label} ${item.detail ?? ""} ${item.keywords ?? ""}`.toLowerCase();
        return hay.includes(q);
      })
      .slice(0, 40);
  }, [items, query]);

  useEffect(() => {
    setSelectedIndex(0);
  }, [query]);

  const listRef = useRef<HTMLDivElement | null>(null);
  const clampedIndex = Math.min(selectedIndex, Math.max(0, filtered.length - 1));

  useEffect(() => {
    if (!open) return;
    const option = listRef.current?.children[clampedIndex] as HTMLElement | undefined;
    option?.scrollIntoView?.({ block: "nearest" });
  }, [open, clampedIndex]);

  if (!open) return null;

  const executeItem = (item: CommandPaletteItem | undefined) => {
    if (item === undefined) return;
    onClose();
    item.run();
  };

  return (
    <div
      className="cmd-palette-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Command Palette"
      data-testid="command-palette"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.preventDefault();
          e.stopPropagation();
          onClose();
        }
      }}
    >
      <div className="cmd-palette-dialog">
        <input
          ref={inputRef}
          type="text"
          className="cmd-palette-input"
          placeholder="Type a command, tab, or Model name…"
          aria-label="Command Palette search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.preventDefault();
              e.stopPropagation();
              onClose();
              return;
            }
            if (e.key === "ArrowDown") {
              e.preventDefault();
              e.stopPropagation();
              if (filtered.length > 0) {
                setSelectedIndex((prev) => (prev + 1) % filtered.length);
              }
              return;
            }
            if (e.key === "ArrowUp") {
              e.preventDefault();
              e.stopPropagation();
              if (filtered.length > 0) {
                setSelectedIndex((prev) => (prev - 1 + filtered.length) % filtered.length);
              }
              return;
            }
            if (e.key === "Enter") {
              e.preventDefault();
              e.stopPropagation();
              executeItem(filtered[clampedIndex]);
            }
          }}
        />
        <div ref={listRef} className="cmd-palette-list" role="listbox">
          {filtered.length === 0 ? (
            <div className="empty-hint">No matching commands.</div>
          ) : (
            filtered.map((item, idx) => (
              <button
                key={item.id}
                type="button"
                role="option"
                aria-selected={idx === clampedIndex}
                className={`cmd-palette-item ${idx === clampedIndex ? "selected" : ""}`}
                onMouseEnter={() => setSelectedIndex(idx)}
                onClick={() => executeItem(item)}
              >
                <span className="cmd-palette-group">{item.group}</span>
                <span className="cmd-palette-label">{item.label}</span>
                {item.detail !== undefined && (
                  <span className="cmd-palette-detail">{item.detail}</span>
                )}
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
