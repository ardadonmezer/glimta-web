/**
 * "Save as PDF" is the browser's print dialog with a print stylesheet
 * (docs/DECISIONS.md, D10, D20). Masking is applied to the DOM before the
 * dialog opens - from the button and from Ctrl+P alike - and undone
 * afterwards; the charts are re-laid out for the page width meanwhile.
 */
import { neutral } from "./control";

export interface PrintHooks {
  /** Re-render for print (masked when wanted, page-width charts) or back for the screen. Synchronous. False when that failed. */
  setPrinting(printing: boolean, masked: boolean): boolean;
  /** Whether the "Mask names and addresses in the PDF" box is ticked. */
  maskWanted(): boolean;
}

export function setupPrint(hooks: PrintHooks): { print(): void } {
  let printing = false;
  const before = (): boolean => {
    if (printing) return true;
    printing = true;
    return hooks.setPrinting(true, hooks.maskWanted());
  };
  const after = (): void => {
    if (!printing) return;
    printing = false;
    hooks.setPrinting(false, false);
  };
  window.addEventListener("beforeprint", before);
  window.addEventListener("afterprint", after);
  return {
    print() {
      if (before()) window.print();
      // No report, no dialog: the page says why (D87).
      else after();
    },
  };
}

/**
 * Whether the engine has CSS named pages (D44), told by the computed style as
 * the D42 test does: a hidden probe carries `page: glimta-probe` from a screen
 * rule in app.css, so the answer is read under screen media, where
 * `beforeprint` runs. WebKit computes nothing for `page` (although
 * `CSS.supports` says yes); `<html>` then gets the class `no-named-pages`,
 * which turns off the landscape pages and builds the portrait table.
 */
export function detectNamedPages(doc: Document = document): boolean {
  const probe = doc.createElement("div");
  probe.className = "named-page-probe";
  probe.hidden = true;
  doc.body.append(probe);
  const supported = getComputedStyle(probe).getPropertyValue("page") === "glimta-probe";
  probe.remove();
  doc.documentElement.classList.toggle("no-named-pages", !supported);
  return supported;
}

/** Whether the printed table takes its portrait form (D44); the class can be forced by a test. */
export const portraitPrint = (doc: Document = document): boolean => doc.documentElement.classList.contains("no-named-pages");

/**
 * Our own page footer in the @page margin box, where the engine supports
 * margin boxes (Chromium 131+): added through the CSSOM, which the CSP's
 * `style-src 'self'` does not restrict (no inline style is parsed). The
 * date is a CSS string, so it is escaped before it goes in.
 */
export function setPageFooter(sheet: CSSStyleSheet | undefined, text: string, ofWord: string): number | undefined {
  if (!sheet) return undefined;
  const clean = (v: string): string => v.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/[\n\r]/g, " ");
  const escaped = clean(neutral(text));
  ofWord = clean(ofWord);
  // The footer ink is the print token, read from the stylesheet rather than repeated here.
  const ink = getComputedStyle(document.documentElement).getPropertyValue("--print-ink-muted").trim() || "currentColor";
  try {
    const index = sheet.insertRule(`@page { @bottom-center { content: "${escaped}" counter(page) " ${ofWord} " counter(pages); font-size: 8pt; color: ${ink}; font-family: \"DejaVu Sans\", sans-serif; } }`, sheet.cssRules.length);
    // An engine without margin boxes drops the nested rule while parsing; only a kept one counts.
    if (sheet.cssRules[index]?.cssText.includes("@bottom-center")) return index;
    sheet.deleteRule(index);
    return undefined;
  } catch {
    return undefined;
  }
}

export function removePageFooter(sheet: CSSStyleSheet | undefined, index: number): void {
  try {
    if (sheet && index < sheet.cssRules.length) sheet.deleteRule(index);
  } catch {
    /* already gone */
  }
}
