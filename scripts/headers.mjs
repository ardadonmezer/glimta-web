// The _headers file format Cloudflare reads: a path pattern on its own line,
// then indented "Name: value" lines. Shared by the local test server and the
// post-deploy check so both apply exactly the rules the deployment does.

/** Parse the file into [{ pattern, headers: [[name, value], ...] }, ...]. */
export function parseHeaders(text) {
  const rules = [];
  let current = null;
  for (const raw of text.split("\n")) {
    const line = raw.replace(/\r$/, "");
    if (!line.trim() || line.trim().startsWith("#")) continue;
    if (!/^\s/.test(line)) {
      current = { pattern: line.trim(), headers: [] };
      rules.push(current);
    } else if (current) {
      const i = line.indexOf(":");
      if (i > 0) current.headers.push([line.slice(0, i).trim(), line.slice(i + 1).trim()]);
    }
  }
  return rules;
}

/** True when a _headers glob (only `*` is special) matches a request path. */
export function matches(pattern, path) {
  const re = new RegExp("^" + pattern.split("*").map((s) => s.replace(/[.+?^${}()|[\]\\]/g, "\\$&")).join(".*") + "$");
  return re.test(path);
}

/** The headers every matching rule sets for `path`, later rules winning. */
export function headersFor(rules, path) {
  const out = {};
  for (const rule of rules) if (matches(rule.pattern, path)) for (const [k, v] of rule.headers) out[k] = v;
  return out;
}
