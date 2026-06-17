export type AnnotationType = "text" | "signature";

/**
 * IMPORTANT — coordinate convention:
 * Annotations are stored in **PDF points** (1 pt = 1/72"), NOT screen pixels,
 * with a **top-left origin** (y grows downward, like CSS).
 *
 * - The DraggableOverlay converts points -> pixels for display (`pt * scale`)
 *   and pixels -> points on drag/resize stop (`px / scale`).
 * - At export time only the y-axis needs flipping to pdf-lib's bottom-left
 *   origin (see lib/coords.ts -> annotationToPdfRect).
 *
 * Storing in points means zoom changes never corrupt positions.
 */
export interface Annotation {
  id: string;
  type: AnnotationType;
  /** 0-based page index in the *current* document */
  pageIndex: number;
  /** Top-left x, in PDF points */
  x: number;
  /** Top-left y, in PDF points (from the TOP of the page) */
  y: number;
  /** Width in PDF points */
  width: number;
  /** Height in PDF points */
  height: number;
  // --- text ---
  text?: string;
  /** Font size in PDF points */
  fontSize?: number;
  color?: string; // hex, e.g. "#111827"
  // --- signature ---
  /** PNG data URL from react-signature-canvas */
  dataUrl?: string;
}

/** Intrinsic page size in PDF points (react-pdf's originalWidth/Height at scale 1). */
export interface PageDimensions {
  width: number;
  height: number;
}

// ---------------------------------------------------------------------------
// Freehand drawing (ink)
// ---------------------------------------------------------------------------

export type DrawTool = "pen" | "highlighter" | "eraser";

export interface InkPoint {
  x: number;
  y: number;
}

/**
 * A freehand stroke. Same convention as Annotation: points live in
 * **PDF points with a top-left origin**, captured as `px / scale` while
 * drawing, so they're zoom-independent and export needs no rescaling.
 */
export interface InkStroke {
  id: string;
  pageIndex: number;
  points: InkPoint[];
  color: string; // hex
  /** Stroke width in PDF points */
  width: number;
  /** 0..1 — highlighter is translucent */
  opacity: number;
  /** "multiply" keeps text readable under highlighter ink in the final PDF */
  blend: "normal" | "multiply";
}

// ---------------------------------------------------------------------------
// AcroForm fields (interactive PDF forms)
// ---------------------------------------------------------------------------

export type FormFieldType =
  | "text"
  | "checkbox"
  | "radio"
  | "dropdown"
  | "optionlist";

/**
 * One *widget* of an interactive AcroForm field, ready to render as an HTML
 * input overlay. Geometry follows the same convention as Annotation:
 * **PDF points, top-left origin** — so `FormFieldLayer` multiplies by `scale`
 * to position inputs and never has to think about pdf-lib's bottom-left y.
 *
 * A single logical field can produce several widgets (e.g. a radio group has
 * one widget per option, a field can repeat on many pages). They all share
 * the same `name`, which is the key into `FormValues` and the identifier used
 * to write the value back at export time.
 */
export interface FormField {
  /** Stable React key: `${name}#${widgetIndex}`. */
  id: string;
  /** Fully-qualified AcroForm field name (the FormValues key). */
  name: string;
  type: FormFieldType;
  /** 0-based page index in the current document. */
  pageIndex: number;
  /** Top-left x, PDF points. */
  x: number;
  /** Top-left y (from the TOP of the page), PDF points. */
  y: number;
  width: number;
  height: number;
  /** radio only — the option this particular widget toggles. */
  option?: string;
  /** dropdown / optionlist — the selectable options. */
  options?: string[];
  /** text only — render a <textarea> instead of an <input>. */
  multiline?: boolean;
  /** text only — maxlength, if the field declares one. */
  maxLength?: number;
  /** Render disabled; never written on export. */
  readOnly?: boolean;
}

/**
 * Current value of every form field, keyed by FormField.name:
 *   - text / dropdown → string
 *   - checkbox        → boolean
 *   - radio           → string (the selected option, "" = none)
 *   - optionlist      → string[] (multi-select)
 */
export type FormValues = Record<string, string | boolean | string[]>;
