/// <reference types="vitest/config" />
import { execSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { defineConfig, type Plugin } from "vite";

/** The commit being built: CI sets GITHUB_SHA, a local build asks git. */
function commitHash(): string {
  if (process.env.GITHUB_SHA) return process.env.GITHUB_SHA;
  try {
    return execSync("git rev-parse HEAD", { encoding: "utf8" }).trim();
  } catch {
    return "unknown";
  }
}

const COMMIT = commitHash();

/**
 * Writes dist/version.json so the post-deploy check can wait until the
 * deployed site is the commit it expects before it looks at the headers.
 */
function versionFile(): Plugin {
  return {
    name: "glimta-version-file",
    apply: "build",
    closeBundle() {
      const outDir = resolve(import.meta.dirname, "dist");
      mkdirSync(outDir, { recursive: true });
      writeFileSync(
        resolve(outDir, "version.json"),
        JSON.stringify({ commit: COMMIT }) + "\n",
      );
    },
  };
}

export default defineConfig({
  define: {
    __COMMIT__: JSON.stringify(COMMIT),
  },
  plugins: [versionFile()],
  build: {
    target: "es2022",
    sourcemap: false,
    // The OUI table is inlined into the one bundle on purpose: a separate
    // chunk would be a request after page load (see docs/DECISIONS.md, D2).
    chunkSizeWarningLimit: 3000,
  },
  test: {
    include: ["tests/unit/**/*.test.ts"],
    environment: "node",
  },
});
