/**
 * Open from Google Drive through the Google Picker (docs/DECISIONS.md, D50,
 * D51). Nothing from Google is requested before the button is clicked; the
 * access token stays in this module, in memory, for this tab only, and goes
 * nowhere but to Google. The chosen file is downloaded by this page from the
 * Drive API and never passes through a Glimta server.
 */
import site from "../../site.json";
import { cloudScriptAdded, cloudScriptFailed } from "./cloud";
import { downloadLimited } from "./download";
import type { FileSource, OpenedFile } from "./types";

export const GAPI_URL = "https://apis.google.com/js/api.js";
export const GIS_URL = "https://accounts.google.com/gsi/client";
export const DRIVE_FILES_URL = "https://www.googleapis.com/drive/v3/files/";
/**
 * The Picker's view: scan files and zips under every type an uploader may
 * have given them (Drive keeps the uploader's type, D53). Only a filter: a
 * file is told by its signature once downloaded.
 */
export const PICKER_MIME_TYPES = ["application/json", "application/zip", "application/x-zip-compressed", "application/x-zip", "application/octet-stream"].join(",");

/** Why the Google flow stopped; each code has its own status line. */
export type DriveFailure = "script" | "popup_blocked" | "consent";

export class DriveError extends Error {
  constructor(readonly failure: DriveFailure) {
    super(failure);
  }
}

/** The button shows when the flag is "on", or when it is "hidden" and the URL has ?gdrive. */
export function driveEnabled(search = location.search): boolean {
  if (site.googleDrive === "on") return true;
  return site.googleDrive === "hidden" && new URLSearchParams(search).has("gdrive");
}

interface TokenResponse {
  access_token?: string;
  expires_in?: number | string;
  scope?: string;
  error?: string;
}

interface TokenClient {
  requestAccessToken(overrides?: { prompt?: string }): void;
}

interface PickerDoc {
  id: string;
  name?: string;
  sizeBytes?: number | string;
}

interface PickerResponse {
  action?: string;
  docs?: PickerDoc[];
}

/* The parts of the two Google libraries this module uses. */
interface GoogleNamespace {
  accounts: {
    oauth2: {
      initTokenClient(config: {
        client_id: string;
        scope: string;
        callback: (response: TokenResponse) => void;
        error_callback?: (error: { type?: string }) => void;
      }): TokenClient;
      hasGrantedAllScopes?(response: TokenResponse, ...scopes: string[]): boolean;
    };
  };
  picker: {
    PickerBuilder: new () => PickerBuilder;
    DocsView: new (viewId?: string) => DocsView;
    ViewId: { DOCS: string };
    DocsViewMode: { LIST: string };
    Action: { PICKED: string; CANCEL: string };
  };
}

interface DocsView {
  setMimeTypes(types: string): DocsView;
  setMode(mode: string): DocsView;
  setIncludeFolders(include: boolean): DocsView;
  setSelectFolderEnabled(enabled: boolean): DocsView;
}

interface PickerBuilder {
  setAppId(id: string): PickerBuilder;
  setOAuthToken(token: string): PickerBuilder;
  setDeveloperKey(key: string): PickerBuilder;
  addView(view: DocsView): PickerBuilder;
  setLocale(locale: string): PickerBuilder;
  setCallback(callback: (response: PickerResponse) => void): PickerBuilder;
  build(): { setVisible(visible: boolean): void };
}

declare global {
  interface Window {
    gapi?: { load(name: string, options: { callback: () => void; onerror?: () => void }): void };
    google?: GoogleNamespace;
  }
}

const scripts = new Map<string, Promise<void>>();

function loadScript(id: string, url: string): Promise<void> {
  const known = scripts.get(url);
  if (known) return known;
  const loading = new Promise<void>((resolve, reject) => {
    const script = document.createElement("script");
    script.id = id;
    script.src = url;
    script.async = true;
    script.addEventListener("load", () => resolve());
    script.addEventListener("error", () => {
      scripts.delete(url);
      cloudScriptFailed(url);
      script.remove();
      reject(new DriveError("script"));
    });
    cloudScriptAdded(url);
    document.head.appendChild(script);
  });
  scripts.set(url, loading);
  return loading;
}

let pickerLoaded: Promise<void> | undefined;

function loadPicker(): Promise<void> {
  pickerLoaded ??= loadScript("gapi", GAPI_URL).then(
    () =>
      new Promise<void>((resolve, reject) => {
        const gapi = window.gapi;
        if (!gapi) return reject(new DriveError("script"));
        gapi.load("picker", { callback: resolve, onerror: () => reject(new DriveError("script")) });
      }),
  );
  pickerLoaded.catch(() => (pickerLoaded = undefined));
  return pickerLoaded;
}

/** The access token: in memory only, never stored, logged or put in a URL (D50). */
let token: { value: string; expiresAt: number } | undefined;
let tokenClient: TokenClient | undefined;
let waiting: { resolve: (value: string) => void; reject: (error: DriveError) => void } | undefined;

/** A token is reused only while more than a minute of it is left. */
const MARGIN_MS = 60_000;

function requestToken(google: GoogleNamespace): Promise<string> {
  if (token && token.expiresAt - MARGIN_MS > Date.now()) return Promise.resolve(token.value);
  token = undefined;
  const { clientId, scope } = site.google;
  tokenClient ??= google.accounts.oauth2.initTokenClient({
    client_id: clientId,
    scope,
    callback: (response) => {
      const pending = waiting;
      waiting = undefined;
      const granted = response.access_token && !response.error && (google.accounts.oauth2.hasGrantedAllScopes?.(response, scope) ?? true);
      if (!granted || !response.access_token) return pending?.reject(new DriveError("consent"));
      const seconds = Number(response.expires_in);
      token = { value: response.access_token, expiresAt: Date.now() + (Number.isFinite(seconds) && seconds > 0 ? seconds : 3600) * 1000 };
      pending?.resolve(token.value);
    },
    error_callback: (error) => {
      const pending = waiting;
      waiting = undefined;
      pending?.reject(new DriveError(error.type === "popup_failed_to_open" ? "popup_blocked" : "consent"));
    },
  });
  return new Promise((resolve, reject) => {
    waiting?.reject(new DriveError("consent"));
    waiting = { resolve, reject };
    // An empty prompt asks for consent only when it has not been given yet.
    tokenClient!.requestAccessToken({ prompt: "" });
  });
}

function pick(google: GoogleNamespace, accessToken: string): Promise<PickerDoc | null> {
  const { picker } = google;
  return new Promise((resolve) => {
    const view = new picker.DocsView(picker.ViewId.DOCS).setMimeTypes(PICKER_MIME_TYPES).setMode(picker.DocsViewMode.LIST).setIncludeFolders(true).setSelectFolderEnabled(false);
    new picker.PickerBuilder()
      .setAppId(site.google.appId)
      .setOAuthToken(accessToken)
      .setDeveloperKey(site.google.apiKey)
      .setLocale("en")
      .addView(view)
      .setCallback((response) => {
        if (response.action === picker.Action.PICKED) resolve(response.docs?.[0] ?? null);
        else if (response.action === picker.Action.CANCEL) resolve(null);
      })
      .build()
      .setVisible(true);
  });
}

/** The Drive download of one file, with the token in a header and the input limit enforced while streaming. */
export function driveDownload(fileId: string, accessToken: string, fetcher: typeof fetch = fetch): Promise<Uint8Array> {
  return downloadLimited(`${DRIVE_FILES_URL}${encodeURIComponent(fileId)}?alt=media`, { headers: { Authorization: `Bearer ${accessToken}` }, cache: "no-store", credentials: "omit" }, undefined, fetcher);
}

/** True once both libraries have loaded in this page: the next click signs in (D52). */
let ready = false;

function loadedGoogle(): GoogleNamespace | undefined {
  const google = window.google;
  return ready && google?.accounts?.oauth2 && google.picker ? google : undefined;
}

export const driveSource: FileSource = {
  id: "gdrive",
  labelKey: "open.gdrive",
  icon: "cloud",
  titleKey: "open.gdrive_title",
  textKey: "open.gdrive_text",
  currentLabelKey: () => (loadedGoogle() ? "open.gdrive_continue" : "open.gdrive"),
  async open() {
    const google = loadedGoogle();
    if (!google) {
      // First click: both libraries are requested together, on this click and
      // not before. Signing in waits for the next click, because a browser may
      // no longer count a pop-up opened after a script load as the user's (D52).
      await Promise.all([loadScript("gis", GIS_URL), loadPicker()]);
      ready = true;
      if (!loadedGoogle()) {
        ready = false;
        throw new DriveError("script");
      }
      return "ready";
    }
    // Second click: nothing is awaited before this point, so the sign-in
    // window opens inside the click.
    const accessToken = await requestToken(google);
    const doc = await pick(google, accessToken);
    if (!doc) return null;
    const size = Number(doc.sizeBytes);
    const opened: OpenedFile = {
      name: doc.name ?? "drive-file",
      size: Number.isFinite(size) && size > 0 ? size : 0,
      origin: "gdrive",
      bytes: () => driveDownload(doc.id, accessToken),
    };
    return opened;
  },
};
