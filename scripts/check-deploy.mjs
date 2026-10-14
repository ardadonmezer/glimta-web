// Post-deploy check: wait until the deployed site is the commit we built
// (right after a deploy, requests can still hit the old version), then
// assert the security headers of docs/DECISIONS.md D2/D3 are on the response.
// Usage: node scripts/check-deploy.mjs <base url> <commit sha>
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

const res = await fetch(`${base}/`, { cache: "no-store" });
const failures = [];
const expectHeader = (name, test, description) => {
  const value = res.headers.get(name);
  if (!value || !test(value)) failures.push(`${name}: ${value ?? "(missing)"} - expected ${description}`);
  else console.log(`${name}: ${value}`);
};
expectHeader("content-security-policy", (v) => v.includes("default-src 'none'") && v.includes("script-src 'self' https://www.dropbox.com") && !v.includes("unsafe-inline"), "the strict policy from public/_headers");
expectHeader("referrer-policy", (v) => v === "no-referrer", "no-referrer");
expectHeader("x-content-type-options", (v) => v === "nosniff", "nosniff");
expectHeader("x-frame-options", (v) => v === "DENY", "DENY");
expectHeader("cross-origin-opener-policy", (v) => v === "same-origin-allow-popups", "same-origin-allow-popups");

const html = await res.text();
if (/<script(?![^>]*\bsrc=)/i.test(html)) failures.push("index.html contains an inline script");

if (failures.length) {
  console.error("post-deploy check failed:\n  " + failures.join("\n  "));
  process.exit(1);
}
console.log("post-deploy check passed");
