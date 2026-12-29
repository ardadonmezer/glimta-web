// Post-deploy check: wait until the deployed site is the commit we built
// (right after a deploy, requests can still hit the old version), then
// assert that every header in public/_headers is on the response, with the
// exact value, for the page and for one hashed asset.
// Usage: node scripts/check-deploy.mjs <base url> <commit sha>
import { readFile } from "node:fs/promises";
import { headersFor, parseHeaders } from "./headers.mjs";

const [base, sha] = process.argv.slice(2);
if (!base || !sha) {
  console.error("usage: check-deploy.mjs <base url> <commit sha>");
  process.exit(2);
}

// Every fetch gets its own timeout: a request that never resolves would
// otherwise keep the job open until the runner's own limit.
const get = (url) => fetch(url, { cache: "no-store", signal: AbortSignal.timeout(15_000) });

const deadline = Date.now() + 5 * 60 * 1000;
let seen = "";
while (Date.now() < deadline) {
  try {
    const res = await get(`${base}/version.json`);
    if (res.ok) {
      seen = (await res.json()).commit;
      if (seen === sha) break;
    }
  } catch (err) {
    seen = String(err);
  }
  await new Promise((r) => setTimeout(r, 10_000));
}
if (seen !== sha) {
  console.error(`deployed commit is ${seen || "unreachable"}, expected ${sha}`);
  process.exit(1);
}
console.log(`deployed commit ${sha.slice(0, 7)} is live at ${base}`);

const DROPINS = "https://www.dropbox.com/static/api/2/dropins.js";
const rules = parseHeaders(await readFile(new URL("../public/_headers", import.meta.url), "utf8"));
const expectedFor = (path) => Object.fromEntries(Object.entries(headersFor(rules, path)).map(([k, v]) => [k.toLowerCase(), v]));

/** One pass over the deployed site; returns what failed, empty when all is well. */
async function runChecks() {
  const failures = [];
  /** Only the origin may leave as a referrer: the Picker's key needs it, a path or query must not go (D52). */
  function checkReferrerPolicy(path, res) {
    const value = res.headers.get("referrer-policy");
    if (value !== "strict-origin") failures.push(`${path} referrer-policy: ${value ?? "(missing)"} - expected: strict-origin (D52)`);
  }
  /** The Dropbox script by its path, never the whole host, and no feature name browsers do not know (D84). */
  function checkNarrowed(path, res) {
    const scripts = (res.headers.get("content-security-policy") ?? "").split(";").map((d) => d.trim().split(/\s+/)).find(([name]) => name === "script-src") ?? [];
    const dropbox = scripts.filter((v) => v.includes("dropbox"));
    if (dropbox.join(" ") !== DROPINS) failures.push(`${path} script-src for Dropbox: ${dropbox.join(" ") || "(missing)"} - expected: ${DROPINS} (D84)`);
    if ((res.headers.get("permissions-policy") ?? "").includes("interest-cohort")) failures.push(`${path} permissions-policy names interest-cohort (D84)`);
  }
  async function check(path) {
    const res = await get(`${base}${path}`);
    if (!res.ok) failures.push(`${path}: HTTP ${res.status}`);
    checkReferrerPolicy(path, res);
    checkNarrowed(path, res);
    for (const [name, expected] of Object.entries(expectedFor(path))) {
      const actual = res.headers.get(name);
      if (actual !== expected) failures.push(`${path} ${name}: ${actual ?? "(missing)"} - expected: ${expected}`);
    }
    return res;
  }

  const page = await check("/");
  // Unknown paths: the designed 404 page, status 404, the same headers (D40).
  {
    const path = `/no-such-page-${sha.slice(0, 7)}`;
    const res = await get(`${base}${path}`);
    if (res.status !== 404) failures.push(`${path}: HTTP ${res.status}, expected 404`);
    checkReferrerPolicy(path, res);
    if (!(await res.text()).includes("There is nothing at this address.")) failures.push(`${path}: not the 404 page`);
    for (const [name, expected] of Object.entries(expectedFor(path))) {
      const actual = res.headers.get(name);
      if (actual !== expected) failures.push(`${path} ${name}: ${actual ?? "(missing)"} - expected: ${expected}`);
    }
  }
  // The third-party notices page: 200, the same headers, and its content (D48).
  {
    const res = await check("/licenses");
    const text = await res.text();
    for (const needle of ["Licenses", "DejaVu", "Figtree", "IEEE", "Vite"]) {
      if (!text.includes(needle)) failures.push(`/licenses: does not mention ${needle}`);
    }
  }
  const html = await page.text();
  if (/<script(?![^>]*\bsrc=)/i.test(html)) failures.push("index.html contains an inline script");
  const asset = html.match(/\/assets\/[^"']+\.js/)?.[0];
  if (asset) await check(asset);
  else failures.push("no /assets/*.js reference found in index.html");
  return failures;
}

// Cloudflare can serve the previous headers for a short time after the new
// commit is live, so a failing pass is retried with backoff before the
// check fails (D53): five tries, 10 + 20 + 30 + 40 s apart.
const WAITS_S = [10, 20, 30, 40];
let failures = [];
for (let attempt = 0; ; attempt++) {
  try {
    failures = await runChecks();
  } catch (err) {
    failures = [`check could not run: ${err}`];
  }
  if (!failures.length || attempt >= WAITS_S.length) break;
  console.log(`try ${attempt + 1} of ${WAITS_S.length + 1} failed (${failures.length} problems); retrying in ${WAITS_S[attempt]} s:\n  ${failures.join("\n  ")}`);
  await new Promise((r) => setTimeout(r, WAITS_S[attempt] * 1000));
}

if (failures.length) {
  console.error(`post-deploy check failed after ${WAITS_S.length + 1} tries:\n  ` + failures.join("\n  "));
  process.exit(1);
}
console.log("post-deploy check passed");
