"use client";

import { useRef, type KeyboardEvent, type ReactNode } from "react";

/**
 * A row of option buttons that behaves like a radio group for every user.
 *
 * Mouse: click an option. Keyboard: Tab lands on the chosen option only, then
 * the arrow keys move and select (wrapping at the ends), and Home/End jump to
 * the first and last. That is the pattern a screen reader announces as a radio
 * group, so the role has to come with the keys or it is a promise not kept.
 */
export interface Option<T> {
  value: T;
  label: ReactNode;
  /** Accessible name, when the visible label is not plain text. */
  name?: string;
}

export default function OptionGroup<T extends string | number>({
  label,
  value,
  onChange,
  options,
  columns,
  className = "",
}: {
  label: string;
  value: T;
  onChange: (value: T) => void;
  options: Option<T>[];
  /** Grid columns; defaults to one per option. */
  columns?: number;
  className?: string;
}) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const current = Math.max(
    0,
    options.findIndex((o) => o.value === value),
  );

  function select(index: number) {
    const n = options.length;
    const i = ((index % n) + n) % n;
    onChange(options[i].value);
    refs.current[i]?.focus();
  }

  function onKeyDown(e: KeyboardEvent<HTMLButtonElement>, index: number) {
    switch (e.key) {
      case "ArrowRight":
      case "ArrowDown":
        e.preventDefault();
        select(index + 1);
        break;
      case "ArrowLeft":
      case "ArrowUp":
        e.preventDefault();
        select(index - 1);
        break;
      case "Home":
        e.preventDefault();
        select(0);
        break;
      case "End":
        e.preventDefault();
        select(options.length - 1);
        break;
    }
  }

  return (
    <div
      role="radiogroup"
      aria-label={label}
      className={`grid gap-2 ${className}`}
      style={{ gridTemplateColumns: `repeat(${columns ?? options.length}, minmax(0, 1fr))` }}
    >
      {options.map((o, i) => {
        const active = i === current;
        return (
          <button
            key={String(o.value)}
            ref={(el) => {
              refs.current[i] = el;
            }}
            type="button"
            role="radio"
            aria-checked={active}
            aria-label={o.name}
            tabIndex={active ? 0 : -1}
            onClick={() => onChange(o.value)}
            onKeyDown={(e) => onKeyDown(e, i)}
            className={`tabular rounded-xl border px-3 py-2.5 font-mono text-sm transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${
              active
                ? "border-accent bg-accent-soft text-accent"
                : "border-border text-muted hover:border-accent hover:text-fg"
            }`}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}
