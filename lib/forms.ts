/**
 * AcroForm support: detect interactive fields in a PDF and write values back.
 *
 * Detection runs in `PdfEditor` whenever `pdfBytes` changes; the resulting
 * `FormField[]` is rendered as HTML input overlays by `FormFieldLayer`, and the
 * user's edits live in React state as `FormValues`. Nothing is written into the
 * PDF until export, where `applyFormValues` fills the real fields and (by
 * default) flattens them so the values render permanently in any viewer.
 *
 * Coordinate note: pdf-lib widget rectangles use a **bottom-left origin**.
 * We convert to the editor's **top-left origin** here (`y = pageH - y - h`) so
 * the rest of the app shares one convention with annotations and ink.
 */
import {
  PDFDocument,
  PDFTextField,
  PDFCheckBox,
  PDFRadioGroup,
  PDFDropdown,
  PDFOptionList,
  PDFName,
  type PDFField,
  type PDFFont,
  type PDFWidgetAnnotation,
} from "pdf-lib";
import type { FormField, FormValues } from "./types";

export interface DetectedForm {
  fields: FormField[];
  /** Initial values read from the document (forms can ship pre-filled). */
  values: FormValues;
}

/**
 * Read every fillable widget out of `pdfBytes`.
 * Returns an empty result (never throws) for PDFs without a form.
 */
export async function detectFormFields(pdfBytes: Uint8Array): Promise<DetectedForm> {
  const fields: FormField[] = [];
  const values: FormValues = {};

  let doc: PDFDocument;
  try {
    doc = await PDFDocument.load(pdfBytes, { ignoreEncryption: true });
  } catch {
    return { fields, values };
  }

  const form = doc.getForm();
  const pages = doc.getPages();

  // page ref -> index, used to resolve a widget's /P entry.
  const pageRefToIndex = new Map<string, number>();
  pages.forEach((p, i) => pageRefToIndex.set(p.ref.toString(), i));

  // widget ref -> page index, a fallback for widgets that omit /P.
  const widgetRefToPage = new Map<string, number>();
  pages.forEach((p, i) => {
    const annots = p.node.Annots();
    if (!annots) return;
    for (let k = 0; k < annots.size(); k++) {
      widgetRefToPage.set(annots.get(k).toString(), i);
    }
  });

  const pageOf = (w: PDFWidgetAnnotation): number => {
    try {
      const pRef = w.dict.get(PDFName.of("P"));
      if (pRef) {
        const idx = pageRefToIndex.get(pRef.toString());
        if (idx !== undefined) return idx;
      }
    } catch {
      /* fall through */
    }
    try {
      const wref = doc.context.getObjectRef(w.dict);
      const idx = wref ? widgetRefToPage.get(wref.toString()) : undefined;
      if (idx !== undefined) return idx;
    } catch {
      /* fall through */
    }
    return 0;
  };

  /** Push one widget, converting its rect to top-left points. */
  const pushWidget = (
    base: Omit<FormField, "id" | "pageIndex" | "x" | "y" | "width" | "height">,
    w: PDFWidgetAnnotation,
    wi: number
  ) => {
    const pageIndex = pageOf(w);
    const pageHeight = pages[pageIndex]?.getHeight() ?? 0;
    const r = w.getRectangle();
    // Normalise: getRectangle can report negative width/height for flipped rects.
    const x = Math.min(r.x, r.x + r.width);
    const yBottom = Math.min(r.y, r.y + r.height);
    const width = Math.abs(r.width);
    const height = Math.abs(r.height);
    fields.push({
      ...base,
      id: `${base.name}#${wi}`,
      pageIndex,
      x,
      y: pageHeight - yBottom - height,
      width,
      height,
    });
  };

  for (const field of form.getFields() as PDFField[]) {
    const name = field.getName();
    const readOnly = safe(() => field.isReadOnly(), false);
    const widgets = field.acroField.getWidgets();

    if (field instanceof PDFTextField) {
      values[name] = field.getText() ?? "";
      const multiline = safe(() => field.isMultiline(), false);
      const maxLength = safe(() => field.getMaxLength(), undefined);
      widgets.forEach((w, wi) =>
        pushWidget({ name, type: "text", multiline, maxLength, readOnly }, w, wi)
      );
    } else if (field instanceof PDFCheckBox) {
      values[name] = safe(() => field.isChecked(), false);
      widgets.forEach((w, wi) =>
        pushWidget({ name, type: "checkbox", readOnly }, w, wi)
      );
    } else if (field instanceof PDFRadioGroup) {
      values[name] = field.getSelected() ?? "";
      const options = safe(() => field.getOptions(), [] as string[]);
      // getOptions() order matches getWidgets() order, so zip by index.
      widgets.forEach((w, wi) =>
        pushWidget(
          { name, type: "radio", option: options[wi], options, readOnly },
          w,
          wi
        )
      );
    } else if (field instanceof PDFDropdown) {
      values[name] = field.getSelected()[0] ?? "";
      const options = safe(() => field.getOptions(), [] as string[]);
      widgets.forEach((w, wi) =>
        pushWidget({ name, type: "dropdown", options, readOnly }, w, wi)
      );
    } else if (field instanceof PDFOptionList) {
      values[name] = field.getSelected();
      const options = safe(() => field.getOptions(), [] as string[]);
      widgets.forEach((w, wi) =>
        pushWidget({ name, type: "optionlist", options, readOnly }, w, wi)
      );
    }
    // Buttons and signature fields are intentionally skipped.
  }

  return { fields, values };
}

/**
 * Write `values` into the form fields of an already-loaded document, then
 * (optionally) flatten so the values become permanent page content.
 *
 * Best-effort: a single bad field never aborts the whole export, and if
 * flatten throws (e.g. an un-encodable glyph in a field with no usable font)
 * we still return with the values set, just left interactive.
 */
export async function applyFormValues(
  doc: PDFDocument,
  values: FormValues,
  font: PDFFont,
  flatten = true
): Promise<void> {
  const form = doc.getForm();
  if (form.getFields().length === 0) return;

  for (const field of form.getFields() as PDFField[]) {
    const name = field.getName();
    if (!(name in values)) continue;
    if (safe(() => field.isReadOnly(), false)) continue;
    const v = values[name];
    try {
      if (field instanceof PDFTextField && typeof v === "string") {
        field.setText(v.length ? v : undefined);
      } else if (field instanceof PDFCheckBox) {
        v ? field.check() : field.uncheck();
      } else if (field instanceof PDFRadioGroup && typeof v === "string") {
        if (v) field.select(v);
        else field.clear();
      } else if (field instanceof PDFDropdown && typeof v === "string") {
        if (v) field.select(v);
        else field.clear();
      } else if (field instanceof PDFOptionList && Array.isArray(v)) {
        if (v.length) field.select(v);
        else field.clear();
      }
    } catch (err) {
      console.warn(`[forms] could not set field "${name}"`, err);
    }
  }

  // Regenerate appearances with our font so flatten renders correctly.
  try {
    form.updateFieldAppearances(font);
  } catch (err) {
    console.warn("[forms] updateFieldAppearances failed", err);
  }

  if (flatten) {
    try {
      form.flatten();
    } catch (err) {
      // Leave the form interactive but filled rather than failing the export.
      console.warn("[forms] flatten failed — exporting interactive form", err);
    }
  }
}

/** Run `fn`, returning `fallback` if it throws. Keeps detection resilient. */
function safe<T>(fn: () => T, fallback: T): T {
  try {
    return fn();
  } catch {
    return fallback;
  }
}
