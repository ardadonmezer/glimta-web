/**
 * Reading a download with the input limit enforced as the bytes arrive
 * (docs/DECISIONS.md, D50): a declared length over the limit stops it before
 * reading, and a body that grows past it is aborted at that point.
 */
import { MAX_FILE_BYTES } from "../reader/read";
import { ScanReadError } from "../reader/types";

export class DownloadError extends Error {}

function tooLarge(): ScanReadError {
  return new ScanReadError({ code: "too_large" });
}

/**
 * Fetch `url` and return its body, at most `limit` bytes. Throws
 * `ScanReadError` (too_large) past the limit and `DownloadError` for a
 * network failure or an HTTP error, whose message is the detail shown.
 */
export async function downloadLimited(url: string, init: RequestInit = {}, limit = MAX_FILE_BYTES, fetcher: typeof fetch = fetch): Promise<Uint8Array> {
  const controller = new AbortController();
  let response: Response;
  try {
    response = await fetcher(url, { ...init, signal: controller.signal });
  } catch {
    throw new DownloadError("network");
  }
  if (!response.ok) throw new DownloadError(`HTTP ${response.status}`);
  const declared = Number(response.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > limit) {
    controller.abort();
    throw tooLarge();
  }
  if (!response.body) {
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (bytes.length > limit) throw tooLarge();
    return bytes;
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    let step: ReadableStreamReadResult<Uint8Array>;
    try {
      step = await reader.read();
    } catch {
      throw new DownloadError("network");
    }
    if (step.done) break;
    total += step.value.length;
    if (total > limit) {
      controller.abort();
      await reader.cancel().catch(() => undefined);
      throw tooLarge();
    }
    chunks.push(step.value);
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.length;
  }
  return bytes;
}
