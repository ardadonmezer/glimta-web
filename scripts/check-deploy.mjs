// Post-deploy check: wait until the deployed site is the commit we built
// (right after a deploy, requests can still hit the old version), then
// assert that every header in public/_headers is on the response, with the
// exact value, for the page and for one hashed asset.
// Usage: node scripts/check-deploy.mjs <base url> <commit sha>
import { readFile } from "node:fs/promises";
import { parseHeaders } from "./serve-dist.mjs";

const [base, sha] = process.argv.slice(2);
if (!base || !sha) {
  console.error("usage: check-deploy.mjs <base url> <commit sha>");
  process.exit(2);
}

const deadline = Date.now() + 5 * 60 * 1000;
let seen = "";
while (Date.now() < deadline) {
  try {
    const res = await fetch(`${base}/version.json`, { cache: "no-store" });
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

const rules = parseHeaders(await readFile(new URL("../public/_headers", import.meta.url), "utf8"));
const expectedFor = (path) => {
  const out = {};
  for (const rule of rules) {
    const re = new RegExp("^" + rule.pattern.split("*").map((s) => s.replace(/[.+?^${}()|[\]\\]/g, "\\$&")).join(".*") + "$");
    if (re.test(path)) for (const [k, v] of rule.headers) out[k.toLowerCase()] = v;
  }
  return out;
};

const failures = [];
async function check(path) {
  const res = await fetch(`${base}${path}`, { cache: "no-store" });
  if (!res.ok) failures.push(`${path}: HTTP ${res.status}`);
  for (const [name, expected] of Object.entries(expectedFor(path))) {
    const actual = res.headers.get(name);
    if (actual !== expected) failures.push(`${path} ${name}: ${actual ?? "(missing)"} - expected: ${expected}`);
    else console.log(`${path} ${name}: ok`);
  }
  return res;
}

const page = await check("/");
const html = await page.text();
if (/<script(?![^>]*\bsrc=)/i.test(html)) failures.push("index.html contains an inline script");
const asset = html.match(/\/assets\/[^"']+\.js/)?.[0];
if (asset) await check(asset);
else failures.push("no /assets/*.js reference found in index.html");

if (failures.length) {
  console.error("post-deploy check failed:\n  " + failures.join("\n  "));
  process.exit(1);
}
console.log("post-deploy check passed");
