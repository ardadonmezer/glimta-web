import { describe, expect, it, vi } from "vitest";
import site from "../../site.json";
import { ScanReadError } from "../../src/reader/types";
import { DownloadError, downloadLimited } from "../../src/sources/download";
import { DRIVE_FILES_URL, PICKER_MIME_TYPES, driveDownload, driveEnabled } from "../../src/sources/gdrive";

/** A body delivered in chunks, recording whether the reader cancelled it. */
function chunked(sizes: number[]): { body: ReadableStream<Uint8Array>; pulled: () => number; cancelled: () => boolean } {
  let index = 0;
  let wasCancelled = false;
  const body = new ReadableStream<Uint8Array>({
    pull(controller) {
      const size = sizes[index++];
      if (size === undefined) controller.close();
      else controller.enqueue(new Uint8Array(size).fill(0x7b));
    },
    cancel() {
      wasCancelled = true;
    },
  });
  return { body, pulled: () => index, cancelled: () => wasCancelled };
}

const fetcherFor = (response: Response) => vi.fn<typeof fetch>(async () => response);

describe("Google Drive source (D50)", () => {
  it("is on for everyone, and ?gdrive is harmless (D53)", () => {
    expect(site.googleDrive).toBe("on");
    expect(driveEnabled("")).toBe(true);
    expect(driveEnabled("?demo")).toBe(true);
    expect(driveEnabled("?gdrive")).toBe(true);
    expect(driveEnabled("?x=1&gdrive")).toBe(true);
  });

  it("lists JSON and every zip type an uploader may have given, and nothing else (D53)", () => {
    expect(PICKER_MIME_TYPES.split(",")).toEqual(["application/json", "application/zip", "application/x-zip-compressed", "application/x-zip", "application/octet-stream"]);
  });

  it("asks for drive.file only, with the public identifiers of the Web client", () => {
    expect(site.google.scope).toBe("https://www.googleapis.com/auth/drive.file");
    expect(site.google.clientId).toMatch(/^444129201678-[a-z0-9]+\.apps\.googleusercontent\.com$/);
    expect(site.google.appId).toBe("444129201678");
    expect(site.google.apiKey).toMatch(/^AIza[\w-]{35}$/);
  });

  it("downloads with the token in the Authorization header, never in the URL", async () => {
    const fetcher = fetcherFor(new Response('{"a":1}', { status: 200 }));
    const bytes = await driveDownload("file id/1", "secret-token", fetcher);
    expect(new TextDecoder().decode(bytes)).toBe('{"a":1}');
    const [url, init] = fetcher.mock.calls[0]!;
    expect(url).toBe(`${DRIVE_FILES_URL}file%20id%2F1?alt=media`);
    expect(String(url)).not.toContain("secret-token");
    expect((init?.headers as Record<string, string>).Authorization).toBe("Bearer secret-token");
    expect(init?.credentials).toBe("omit");
  });
});

describe("downloadLimited", () => {
  it("returns the whole body under the limit", async () => {
    const stream = chunked([10, 20, 30]);
    const bytes = await downloadLimited("https://example.test/f", {}, 100, fetcherFor(new Response(stream.body)));
    expect(bytes.length).toBe(60);
    expect(stream.cancelled()).toBe(false);
  });

  it("refuses a declared length over the limit without reading the body", async () => {
    const stream = chunked([10]);
    const response = new Response(stream.body, { headers: { "content-length": "101" } });
    await expect(downloadLimited("https://example.test/f", {}, 100, fetcherFor(response))).rejects.toMatchObject({ error: { code: "too_large" } });
    expect(stream.pulled()).toBeLessThanOrEqual(1);
  });

  it("aborts a body that grows past the limit while streaming, and reads no further", async () => {
    const stream = chunked([40, 40, 40, 40, 40]);
    let signal: AbortSignal | undefined;
    const fetcher = vi.fn<typeof fetch>(async (_url, init) => {
      signal = init?.signal ?? undefined;
      return new Response(stream.body);
    });
    const error = await downloadLimited("https://example.test/f", {}, 100, fetcher).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ScanReadError);
    expect((error as ScanReadError).error.code).toBe("too_large");
    expect(signal?.aborted).toBe(true);
    expect(stream.cancelled()).toBe(true);
    expect(stream.pulled()).toBeLessThan(5);
  });

  it("accepts exactly the limit", async () => {
    const bytes = await downloadLimited("https://example.test/f", {}, 100, fetcherFor(new Response(chunked([50, 50]).body)));
    expect(bytes.length).toBe(100);
  });

  it("reports an HTTP error with its status and a network failure as such", async () => {
    await expect(downloadLimited("https://example.test/f", {}, 100, fetcherFor(new Response("no", { status: 404 })))).rejects.toEqual(new DownloadError("HTTP 404"));
    const failing = vi.fn<typeof fetch>(async () => {
      throw new TypeError("Failed to fetch");
    });
    await expect(downloadLimited("https://example.test/f", {}, 100, failing)).rejects.toEqual(new DownloadError("network"));
  });
});
