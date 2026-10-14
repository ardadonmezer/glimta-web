import { dropboxSource } from "./dropbox";
import { localSource } from "./local";
import type { FileSource } from "./types";

/** The sources the page offers, in button order. A new provider is one more entry. */
export const sources: FileSource[] = [localSource, dropboxSource];
