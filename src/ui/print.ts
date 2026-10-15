/**
 * "Save as PDF" is the browser's print dialog with a print stylesheet
 * (docs/DECISIONS.md, D10). Masking is applied to the DOM before the dialog
 * opens - from the button and from Ctrl+P alike - and undone afterwards.
 */
export interface PrintHooks {
  /** Re-render with masking on or off. Synchronous. */
  setMasked(masked: boolean): void;
  /** Whether the "Mask names and addresses in the PDF" box is ticked. */
  maskWanted(): boolean;
}

export function setupPrint(hooks: PrintHooks): { print(): void } {
  let maskedForPrint = false;
  const before = (): void => {
    if (hooks.maskWanted() && !maskedForPrint) {
      hooks.setMasked(true);
      maskedForPrint = true;
    }
  };
  const after = (): void => {
    if (maskedForPrint) {
      hooks.setMasked(false);
      maskedForPrint = false;
    }
  };
  window.addEventListener("beforeprint", before);
  window.addEventListener("afterprint", after);
  return {
    print() {
      before();
      window.print();
    },
  };
}
