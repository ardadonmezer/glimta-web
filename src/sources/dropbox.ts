/**
 * The Dropbox Chooser (docs/DECISIONS.md, D6). The Dropbox script is loaded
 * only when the button is clicked - nothing from dropbox.com is requested
 * before that - and the chosen file is fetched by this page from the direct
 * link the Chooser returns. It never passes through a Glimta server.
 */
import { checkSize } from "../reader/read";
import { cloudScriptAdded, cloudScriptFailed } from "./cloud";
import type { FileSource, OpenedFile } from "./types";

/** Public by design: a Chooser app key identifies the app, it is not a secret. */
export const DROPBOX_APP_KEY = "hs1zdu1e369ggsr";
export const DROPINS_URL = "https://www.dropbox.com/static/api/2/dropins.js";

interface ChooserFile {
  name: string;
  link: string;
  bytes: number;
}

interface ChooserOptions {
  linkType: "direct" | "preview";
  multiselect: boolean;
  extensions: string[];
  success(files: ChooserFile[]): void;
  cancel?(): void;
}

declare global {
  interface Window {
    Dropbox?: { choose(options: ChooserOptions): void };
  }
}

export class DropboxScriptError extends Error {}
export class DropboxDownloadError extends Error {}

let loading: Promise<void> | undefined;

function loadDropins(): Promise<void> {
  if (window.Dropbox) return Promise.resolve();
  if (loading) return loading;
  loading = new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.id = "dropboxjs";
    script.src = DROPINS_URL;
    script.setAttribute("data-app-key", DROPBOX_APP_KEY);
    script.addEventListener("load", () => resolve());
    script.addEventListener("error", () => {
      loading = undefined;
      cloudScriptFailed(DROPINS_URL);
      script.remove();
      reject(new DropboxScriptError("dropins"));
    });
    cloudScriptAdded(DROPINS_URL);
    document.head.appendChild(script);
  });
  return loading;
}

function opened(file: ChooserFile): OpenedFile {
  return {
    name: file.name,
    size: file.bytes,
    origin: "dropbox",
    async bytes() {
      let response: Response;
      try {
        response = await fetch(file.link);
      } catch {
        throw new DropboxDownloadError("network");
      }
      if (!response.ok) throw new DropboxDownloadError(`HTTP ${response.status}`);
      const declared = Number(response.headers.get("content-length"));
      if (Number.isFinite(declared) && declared > 0) checkSize(declared);
      const blob = await response.blob();
      checkSize(blob.size);
      return new Uint8Array(await blob.arrayBuffer());
    },
  };
}

export const dropboxSource: FileSource = {
  id: "dropbox",
  labelKey: "open.dropbox",
  icon: "folder",
  titleKey: "open.dropbox_title",
  textKey: "open.dropbox_text",
  async open() {
    await loadDropins();
    const dropbox = window.Dropbox;
    if (!dropbox) throw new DropboxScriptError("dropins");
    return new Promise((resolve) => {
      dropbox.choose({
        linkType: "direct",
        multiselect: false,
        extensions: [".json", ".zip"],
        success: (files) => resolve(files[0] ? opened(files[0]) : null),
        cancel: () => resolve(null),
      });
    });
  },
};
