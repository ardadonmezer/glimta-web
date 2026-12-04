/**
 * A place a scan file can come from. Each source is one small module; adding
 * a provider (Google Drive, D50) means one more object in `sources`
 * and no change to the page.
 */
export interface OpenedFile {
  name: string;
  /** Size in bytes as the source reports it, checked before anything is read. */
  size: number;
  /** Which source produced it: "local", "dropbox", ... (a code, not a sentence). */
  origin: string;
  /** The raw bytes: a zip is told by its signature, never by name or type (addendum Z2). */
  bytes(): Promise<Uint8Array>;
}

export interface FileSource {
  id: string;
  /** Locale key of the button label. */
  labelKey: string;
  /** Locale key of a short note under the button, if any. */
  noteKey?: string;
  /** Locale key of a one-line hint under the note, if any. */
  hintKey?: string;
  /** Locale key of the label now, when it changes after a first click (Google Drive, D52). */
  currentLabelKey?(): string;
  /**
   * Resolve the chosen file, null when the user cancelled, or "ready" when
   * this click only prepared the source and the next click opens it (D52).
   * Called from a click handler.
   */
  open(): Promise<OpenedFile | null | "ready">;
}
