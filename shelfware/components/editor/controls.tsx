"use client";

import type { LucideIcon } from "lucide-react";
import { useId, useState, type ReactNode } from "react";

/** Small form parts shared by the editor panels. */

export function IconButton({
  label, icon: Icon, onClick, disabled, pressed,
}: {
  label: string;
  icon: LucideIcon;
  onClick: () => void;
  disabled?: boolean;
  pressed?: boolean;
}) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      aria-pressed={pressed}
      disabled={disabled}
      onClick={onClick}
      className={`grid size-7 place-items-center rounded-sm disabled:opacity-30 ${pressed ? "bg-ledger text-white" : "text-ink hover:bg-bench disabled:hover:bg-transparent"}`}
    >
      <Icon className="size-4" strokeWidth={1.75} aria-hidden="true" />
    </button>
  );
}

export function Section({ title, children, aside }: { title: string; children: ReactNode; aside?: ReactNode }) {
  return (
    <section className="border-b border-rule px-4 py-4">
      <div className="mb-2.5 flex items-center justify-between">
        <h2 className="text-sm font-semibold">{title}</h2>
        {aside}
      </div>
      {children}
    </section>
  );
}

export function Field({ label, children }: { label: string; children: (id: string) => ReactNode }) {
  const id = useId();
  return (
    <div className="min-w-0">
      <label htmlFor={id} className="mb-1 block text-xs text-muted">
        {label}
      </label>
      {children(id)}
    </div>
  );
}

export const inputClass =
  "h-8 w-full rounded-sm border border-rule bg-paper px-2 text-sm text-ink focus:border-ledger focus:outline-none";

/** A number that applies when the user leaves the field or presses Enter. Empty = values differ. */
export function NumberField({
  label, value, onChange, min, max, step = 1,
}: {
  label: string;
  value: number | null;
  onChange: (value: number) => void;
  min?: number;
  max?: number;
  step?: number;
}) {
  const shown = value === null ? "" : String(Math.round(value * 100) / 100);
  const [typed, setTyped] = useState<string | null>(null);
  const apply = () => {
    const next = Number(typed);
    if (typed !== null && typed.trim() !== "" && Number.isFinite(next) && typed !== shown) {
      onChange(Math.min(max ?? Infinity, Math.max(min ?? -Infinity, next)));
    }
    setTyped(null);
  };
  return (
    <Field label={label}>
      {(id) => (
        <input
          id={id}
          type="number"
          step={step}
          value={typed ?? shown}
          placeholder="Mixed"
          onChange={(event) => setTyped(event.target.value)}
          onBlur={apply}
          onKeyDown={(event) => event.key === "Enter" && apply()}
          className={`${inputClass} tabular-nums`}
        />
      )}
    </Field>
  );
}

export function ColorField({ label, value, onChange }: { label: string; value: string | null; onChange: (color: string) => void }) {
  const [typed, setTyped] = useState<string | null>(null);
  const apply = () => {
    const color = (typed ?? "").trim().replace(/^#/, "").toUpperCase();
    if (/^[0-9A-F]{6}$/.test(color) && color !== value) onChange(color);
    setTyped(null);
  };
  return (
    <Field label={label}>
      {(id) => (
        <div className="flex h-8 items-center rounded-sm border border-rule bg-paper focus-within:border-ledger">
          <input
            type="color"
            aria-label={`${label}, pick`}
            value={`#${value ?? "FFFFFF"}`}
            onChange={(event) => onChange(event.target.value.slice(1).toUpperCase())}
            className="ml-1 size-6 shrink-0 cursor-pointer border-0 bg-transparent p-0"
          />
          <input
            id={id}
            value={typed ?? value ?? ""}
            placeholder={value === null ? "None" : undefined}
            maxLength={7}
            spellCheck={false}
            onChange={(event) => setTyped(event.target.value)}
            onBlur={apply}
            onKeyDown={(event) => event.key === "Enter" && apply()}
            className="h-full w-full min-w-0 bg-transparent px-1.5 text-sm focus:outline-none"
          />
        </div>
      )}
    </Field>
  );
}
