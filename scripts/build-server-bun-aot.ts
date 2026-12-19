#!/usr/bin/env bun
// oxlint-disable effecttsgo/node-builtin-import, effecttsgo/global-console, t3code/no-global-process-runtime -- Standalone Bun CLI build script executed directly under `bun` without an Effect runtime.
/**
 * Compiles the bundled T3 Code server (`apps/server/dist/bin.mjs`) into a
 * standalone Bun AOT native executable (`bun build --compile --aot`).
 *
 * Usage:
 *   bun scripts/build-server-bun-aot.ts --out <output-binary-path> [--entry <bin.mjs>]
 */
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";

interface BunPluginBuilder {
  onResolve(
    options: { filter: RegExp; namespace?: string },
    callback: () => { path: string; namespace?: string } | undefined,
  ): void;
  onLoad(
    options: { filter: RegExp; namespace?: string },
    callback: (args: { path: string }) => { contents: string; loader: string } | undefined,
  ): void;
}

interface BunPlugin {
  name: string;
  setup(build: BunPluginBuilder): void;
}

interface BunGlobal {
  build(options: Record<string, unknown>): Promise<{
    success: boolean;
    logs: ReadonlyArray<unknown>;
  }>;
}

declare const Bun: BunGlobal;

const args = process.argv.slice(2);
let outPath: string | undefined;
let entryPath: string | undefined;

for (let i = 0; i < args.length; i += 1) {
  const arg = args[i];
  if (arg === "--out" && args[i + 1]) {
    outPath = args[++i];
  } else if (arg === "--entry" && args[i + 1]) {
    entryPath = args[++i];
  }
}

const repoRoot = NodePath.resolve(import.meta.dirname, "..");
const resolvedEntry = NodePath.resolve(
  entryPath ?? NodePath.resolve(repoRoot, "apps/server/dist/bin.mjs"),
);
const defaultBinaryName = process.platform === "win32" ? "t3-server-bun.exe" : "t3-server-bun";
const resolvedOut = NodePath.resolve(
  outPath ?? NodePath.resolve(repoRoot, "apps/server/dist-bun", defaultBinaryName),
);

// Keep aligned with scripts/lib/cli-external-packages.ts so native addons and
// filesystem-loaded packages stay external and resolve from staged node_modules.
const EXTERNAL_PACKAGES = [
  "@cursor/sdk",
  "playwright-core",
  "node-pty",
  "ffi-rs",
  "@yuuang/*",
  "@ff-labs/*",
  "transcribe-cpp",
  "@transcribe-cpp/*",
  "koffi",
  "@koromix/*",
  "onnxruntime-node",
  "onnxruntime-common",
  "@breezystack/lamejs",
  "speech-rule-engine",
  "@xmldom/xmldom",
  "commander",
  "wicked-good-xpath",
  "@napi-rs/keyring",
  "@clerk/electron-passkeys",
  "node-gyp-build",
  "node-addon-api",
  "bufferutil",
  "utf-8-validate",
];

const bunCompatPlugin: BunPlugin = {
  name: "t3code-bun-aot-compat",
  setup(build) {
    // Bun does not implement Node's `node:sea` built-in; stub it so bin.ts loads
    // the bundled binMain directly while HostProcess.IsExecutable detects Bun AOT.
    build.onResolve({ filter: /^node:sea$/ }, () => ({
      path: "node:sea",
      namespace: "t3code-sea-stub",
    }));
    build.onLoad({ filter: /.*/, namespace: "t3code-sea-stub" }, () => ({
      contents: `
        export function isSea() { return false; }
        export function getAsset() { throw new Error("node:sea unavailable in Bun AOT"); }
        export function getRawAsset() { throw new Error("node:sea unavailable in Bun AOT"); }
        export function getAssetAsBlob() { throw new Error("node:sea unavailable in Bun AOT"); }
        export function getAssetKeys() { return []; }
        export default { isSea, getAsset, getRawAsset, getAssetAsBlob, getAssetKeys };
      `,
      loader: "js",
    }));

    // Guard @effect/platform-node-shared's child.channel.unref()/ref() calls where Bun's
    // child_process channel object omits those methods.
    build.onLoad({ filter: /\.mjs$/ }, (loadArgs) => {
      const contents = NodeFS.readFileSync(loadArgs.path, "utf8");
      if (!contents.includes("channel?.unref()") && !contents.includes("channel?.ref()")) {
        return undefined;
      }
      return {
        contents: contents
          .replaceAll("channel?.unref()", "channel?.unref?.()")
          .replaceAll("channel?.ref()", "channel?.ref?.()"),
        loader: "js",
      };
    });
  },
};

NodeFS.mkdirSync(NodePath.dirname(resolvedOut), { recursive: true });

console.log(`[bun-aot] Compiling ${resolvedEntry} -> ${resolvedOut}`);
const startedAt = performance.now();

const compileOptions: Record<string, unknown> = {
  outfile: resolvedOut,
  aot: true,
  allowCodeFromDisk: true,
};
if (process.platform === "win32") {
  compileOptions.windows = {
    hideConsole: true,
    title: "T3 Code Bun Server",
    description: "T3 Code Desktop Server (Bun AOT)",
  };
}

const result = await Bun.build({
  entrypoints: [resolvedEntry],
  external: EXTERNAL_PACKAGES,
  plugins: [bunCompatPlugin],
  define: {
    "globalThis.__T3CODE_BUN_AOT__": "true",
  },
  compile: compileOptions,
});

if (!result.success) {
  console.error("[bun-aot] Compilation failed:");
  for (const log of result.logs) {
    console.error(log);
  }
  process.exit(1);
}

const elapsedSec = ((performance.now() - startedAt) / 1000).toFixed(2);
console.log(`[bun-aot] Built ${resolvedOut} in ${elapsedSec}s`);
