#!/usr/bin/env node
/**
 * End-to-end smoke test for the Bun AOT compiled T3 Code server binary.
 * Verifies `--version`, `--bootstrap-fd 3` desktop launch, control fd 5 `serverReady`,
 * HTTP readiness (`/.well-known/t3/environment`), and static web client (`/`).
 */
import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodeNet from "node:net";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";

const args = process.argv.slice(2);
let binaryPath;
let nodeModulesDir;
let staticDir;
for (let i = 0; i < args.length; i += 1) {
  if (args[i] === "--binary") binaryPath = args[++i];
  else if (args[i] === "--node-modules") nodeModulesDir = args[++i];
  else if (args[i] === "--static-dir") staticDir = args[++i];
}

if (!binaryPath) {
  console.error(
    "Usage: node scripts/smoke-server-bun-aot.mjs --binary <path> [--node-modules <dir>] [--static-dir <dir>]",
  );
  process.exit(1);
}

const resolvedBinary = NodePath.resolve(binaryPath);
const resolvedNodeModules = NodePath.resolve(
  nodeModulesDir ?? NodePath.join(NodePath.dirname(resolvedBinary), "node_modules"),
);
const resolvedStaticDir = NodePath.resolve(
  staticDir ?? NodePath.join(NodePath.dirname(resolvedBinary), "client"),
);

const versionResult = NodeChildProcess.spawnSync(resolvedBinary, ["--version"], {
  encoding: "utf8",
  timeout: 15_000,
});
if (versionResult.status !== 0 || !versionResult.stdout.trim().startsWith("t3 ")) {
  console.error(
    "`--version` failed:",
    versionResult.status,
    versionResult.stdout,
    versionResult.stderr,
  );
  process.exit(1);
}
console.log(`[smoke-bun-aot] --version OK: ${versionResult.stdout.trim()}`);

async function findFreePort() {
  return await new Promise((resolvePort, reject) => {
    const server = NodeNet.createServer();
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      if (!addr || typeof addr === "string") {
        server.close();
        reject(new Error("Could not bind ephemeral port"));
        return;
      }
      const { port } = addr;
      server.close(() => resolvePort(port));
    });
    server.on("error", reject);
  });
}

const port = await findFreePort();
const tempHome = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "t3-bun-aot-smoke-"));

const cleanEnv = { ...process.env };
for (const key of Object.keys(cleanEnv)) {
  if (key.startsWith("T3CODE_")) delete cleanEnv[key];
}
cleanEnv.NODE_PATH = resolvedNodeModules;
cleanEnv.T3CODE_STATIC_DIR = resolvedStaticDir;

const bootstrap = {
  mode: "desktop",
  noBrowser: true,
  port,
  t3Home: tempHome,
  host: "127.0.0.1",
  desktopBootstrapToken: "smoke-token-1234567890",
  desktopBootstrapSecret: "smoke-secret-1234567890",
  shellEnvironmentPrepared: true,
  tailscaleServeEnabled: false,
  tailscaleServePort: 443,
  desktopTelemetryFd: 4,
  desktopTelemetryControlFd: 5,
  desktopAppUpdate: false,
  desktopBrowserFd: 6,
  desktopBrowserControlFd: 7,
};

const t0 = Date.now();
// Use os.tmpdir() as cwd (not the binary dir) so this matches Electron's launch
// environment and verifies NODE_PATH resolution of external native packages.
const child = NodeChildProcess.spawn(resolvedBinary, ["--bootstrap-fd", "3"], {
  cwd: NodeOS.tmpdir(),
  env: cleanEnv,
  stdio: ["ignore", "pipe", "pipe", "pipe", "pipe", "pipe", "pipe", "pipe"],
});

let stdoutLog = "";
let stderrLog = "";
child.stdout.on("data", (d) => {
  stdoutLog += d.toString();
});
child.stderr.on("data", (d) => {
  stderrLog += d.toString();
});

child.stdio[3].end(`${JSON.stringify(bootstrap)}\n`);

try {
  await new Promise((resolveReady, rejectReady) => {
    const timer = setTimeout(() => {
      rejectReady(
        new Error(
          `Timed out waiting for serverReady on fd 5.\nstdout:\n${stdoutLog}\nstderr:\n${stderrLog}`,
        ),
      );
    }, 60_000);

    let fd5Buffer = "";
    child.stdio[5].on("data", (chunk) => {
      fd5Buffer += chunk.toString();
      if (fd5Buffer.includes('"serverReady"')) {
        clearTimeout(timer);
        resolveReady();
      }
    });

    child.on("exit", (code, signal) => {
      clearTimeout(timer);
      rejectReady(
        new Error(
          `Server exited prematurely (${code}, ${signal}).\nstdout:\n${stdoutLog}\nstderr:\n${stderrLog}`,
        ),
      );
    });
  });

  const readyMs = Date.now() - t0;
  console.log(`[smoke-bun-aot] fd5 serverReady in ${readyMs}ms`);

  const envRes = await fetch(`http://127.0.0.1:${port}/.well-known/t3/environment`);
  if (!envRes.ok) throw new Error(`/.well-known/t3/environment returned ${envRes.status}`);
  const envJson = await envRes.json();
  console.log(
    `[smoke-bun-aot] environment OK: version=${envJson.serverVersion} migration=${envJson.databaseMigration}`,
  );

  const indexRes = await fetch(`http://127.0.0.1:${port}/`);
  if (!indexRes.ok) throw new Error(`/ returned ${indexRes.status}`);
  const html = await indexRes.text();
  if (!html.includes("<html") && !html.includes("<!doctype html")) {
    throw new Error(`Expected HTML index at /, got: ${html.slice(0, 120)}`);
  }
  console.log(`[smoke-bun-aot] web client staticDir OK (${html.length} bytes)`);
} finally {
  child.kill("SIGTERM");
  await new Promise((r) => {
    const t = setTimeout(() => {
      child.kill("SIGKILL");
      r();
    }, 5000);
    child.once("exit", () => {
      clearTimeout(t);
      r();
    });
  });
  NodeFS.rmSync(tempHome, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
