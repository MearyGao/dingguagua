import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const nsh = readFileSync(join(here, "../build/installer.nsh"), "utf8");
const config = readFileSync(join(here, "../electron-builder.config.ts"), "utf8");
const workflow = readFileSync(join(here, "../../../.github/workflows/octop-desktop.yml"), "utf8");
const main = readFileSync(join(here, "../main/index.ts"), "utf8");

test("Windows installer keeps the app-running update grace period", () => {
  assert.match(nsh, /!define OCTOP_UPDATE_GRACE_SECONDS 300\b/);
  assert.match(nsh, /Call octopShowGraceProgress/);
  assert.match(nsh, /Sleep 1000/);
  assert.match(main, /UPDATE_STOP_GRACE_MS = 5 \* 60 \* 1000/);
});

test("remote-only installers do not bundle or extract the local service", () => {
  assert.doesNotMatch(config, /resources\/portable/);
  assert.doesNotMatch(workflow, /bootstrap-runtime|portable\/package\.sh|dashboard-dist/);
  assert.doesNotMatch(nsh, /octopRunExtract|octopRunCompile|resources\\sidecar/);
  assert.match(main, /opening remote service \$\{REMOTE_SERVICE_URL\}/);
  assert.match(main, /continueInEarlyWindow\(early, REMOTE_SERVICE_URL\)/);
});
