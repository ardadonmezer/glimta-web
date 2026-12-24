import type { FileSource, OpenedFile } from "./types";

/** A File from the picker or a drop, wrapped without reading it yet. */
export function fromFile(file: File, origin = "local"): OpenedFile {
  return {
    name: file.name,
    size: file.size,
    origin,
    bytes: async () => new Uint8Array(await file.arrayBuffer()),
  };
}

let input: HTMLInputElement | undefined;
/** The open() call waiting for the dialog, if any. */
let pending: ((file: OpenedFile | null) => void) | undefined;
/** Where a file goes when the input changes with no open() waiting. */
let unsolicited: ((file: OpenedFile) => void) | undefined;

/**
 * One file input for the life of the page, kept in the document (hidden, out
 * of the tab order - the visible button opens it). It listens once: a change
 * answers the open() that clicked it, or, when nothing clicked it (assistive
 * technology or test tooling setting the file directly), goes to `onFile`.
 */
export function fileInput(onFile?: (file: OpenedFile) => void): HTMLInputElement {
  if (onFile) unsolicited = onFile;
  if (!input) {
    const picker = document.createElement("input");
    picker.type = "file";
    picker.id = "file-input";
    picker.accept = ".json,.zip,application/json,application/zip";
    picker.className = "visually-hidden";
    picker.tabIndex = -1;
    picker.setAttribute("aria-hidden", "true");
    picker.addEventListener("change", () => {
      const file = picker.files?.[0];
      const opened = file ? fromFile(file) : null;
      if (pending) {
        const resolve = pending;
        pending = undefined;
        resolve(opened);
      } else if (opened && unsolicited) {
        unsolicited(opened);
      }
    });
    picker.addEventListener("cancel", () => {
      const resolve = pending;
      pending = undefined;
      resolve?.(null);
    });
    document.body.appendChild(picker);
    input = picker;
  }
  return input;
}

/** The file picker. Drag-and-drop feeds `fromFile` directly from the page. */
export const localSource: FileSource = {
  id: "local",
  labelKey: "open.local",
  icon: "device",
  titleKey: "open.local_title",
  textKey: "open.local_text",
  open() {
    const picker = fileInput();
    picker.value = "";
    return new Promise((resolve) => {
      pending?.(null);
      pending = resolve;
      picker.click();
    });
  },
};
