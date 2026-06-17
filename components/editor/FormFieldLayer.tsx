"use client";

import type { FormField, FormValues } from "@/lib/types";

interface FormFieldLayerProps {
  pageIndex: number;
  /** CSS pixels per PDF point for this page. */
  scale: number;
  /** All form widgets — the layer filters to this page itself. */
  fields: FormField[];
  values: FormValues;
  /** When true the inputs are editable and highlighted; otherwise read-only. */
  active: boolean;
  onChange: (name: string, value: string | boolean | string[]) => void;
}

/**
 * Per-page overlay of HTML inputs mirroring the PDF's AcroForm widgets.
 *
 * Geometry comes straight from FormField (top-left PDF points) × scale, so it
 * lines up with the rendered page at any zoom. The layer sits just above the
 * page bitmap (z-[6]) but below active drawing (z-30); when `active` is false
 * it ignores pointer input so annotation/draw tools keep working, while still
 * showing the user's entered values.
 */
export default function FormFieldLayer({
  pageIndex,
  scale,
  fields,
  values,
  active,
  onChange,
}: FormFieldLayerProps) {
  const pageFields = fields.filter((f) => f.pageIndex === pageIndex);
  if (pageFields.length === 0) return null;

  return (
    <div
      className={`absolute inset-0 z-[6] ${active ? "" : "pointer-events-none"}`}
      aria-hidden={!active}
    >
      {pageFields.map((f) => {
        const px = {
          left: f.x * scale,
          top: f.y * scale,
          width: f.width * scale,
          height: f.height * scale,
        };
        const fontSize = Math.min(Math.max(f.height * scale * 0.55, 9), 16);
        const disabled = !active || f.readOnly;

        const box =
          "absolute box-border rounded-[2px] transition-colors " +
          (active && !f.readOnly
            ? "outline outline-1 outline-blue-400/70 bg-blue-50/40 focus-within:outline-2 focus-within:outline-blue-500"
            : "outline outline-1 outline-transparent");

        if (f.type === "checkbox") {
          return (
            <span
              key={f.id}
              className={box}
              style={px}
              title={f.name}
            >
              <input
                type="checkbox"
                aria-label={f.name}
                disabled={disabled}
                checked={values[f.name] === true}
                onChange={(e) => onChange(f.name, e.target.checked)}
                className="absolute inset-0 m-auto h-3/4 w-3/4 cursor-pointer accent-blue-600 disabled:cursor-default"
              />
            </span>
          );
        }

        if (f.type === "radio") {
          const checked = values[f.name] === f.option;
          return (
            <span key={f.id} className={box} style={px} title={f.name}>
              <input
                type="radio"
                name={`radio-${f.name}`}
                aria-label={`${f.name}: ${f.option ?? ""}`}
                disabled={disabled}
                checked={checked}
                onChange={() => onChange(f.name, f.option ?? "")}
                className="absolute inset-0 m-auto h-3/4 w-3/4 cursor-pointer accent-blue-600 disabled:cursor-default"
              />
            </span>
          );
        }

        if (f.type === "dropdown") {
          const v = typeof values[f.name] === "string" ? (values[f.name] as string) : "";
          return (
            <select
              key={f.id}
              aria-label={f.name}
              title={f.name}
              disabled={disabled}
              value={v}
              onChange={(e) => onChange(f.name, e.target.value)}
              style={{ ...px, fontSize }}
              className={`${box} cursor-pointer bg-transparent px-1 text-gray-900 disabled:cursor-default`}
            >
              <option value="" />
              {f.options?.map((o) => (
                <option key={o} value={o}>
                  {o}
                </option>
              ))}
            </select>
          );
        }

        if (f.type === "optionlist") {
          const arr = Array.isArray(values[f.name]) ? (values[f.name] as string[]) : [];
          return (
            <select
              key={f.id}
              multiple
              aria-label={f.name}
              title={f.name}
              disabled={disabled}
              value={arr}
              onChange={(e) =>
                onChange(
                  f.name,
                  Array.from(e.target.selectedOptions).map((o) => o.value)
                )
              }
              style={{ ...px, fontSize }}
              className={`${box} cursor-pointer bg-transparent px-1 text-gray-900 disabled:cursor-default`}
            >
              {f.options?.map((o) => (
                <option key={o} value={o}>
                  {o}
                </option>
              ))}
            </select>
          );
        }

        // text
        const text = typeof values[f.name] === "string" ? (values[f.name] as string) : "";
        const common = {
          "aria-label": f.name,
          title: f.name,
          disabled,
          value: text,
          style: { ...px, fontSize, lineHeight: 1.2 },
          className: `${box} bg-transparent px-1 text-gray-900 placeholder:text-blue-300 disabled:cursor-default`,
        } as const;

        return f.multiline ? (
          <textarea
            key={f.id}
            {...common}
            maxLength={f.maxLength}
            onChange={(e) => onChange(f.name, e.target.value)}
            className={`${common.className} resize-none py-0.5 leading-tight`}
          />
        ) : (
          <input
            key={f.id}
            type="text"
            {...common}
            maxLength={f.maxLength}
            onChange={(e) => onChange(f.name, e.target.value)}
          />
        );
      })}
    </div>
  );
}
