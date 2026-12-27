import { spawn } from "node:child_process";

type DetachedSpawner = (
  command: string,
  args: string[],
  options: { detached: true; stdio: "ignore" },
) => { unref(): unknown };

const OPEN_INSTALLER_AFTER_EXIT = [
  'parent_pid="$1"',
  'installer_path="$2"',
  'remaining=300',
  'while kill -0 "$parent_pid" 2>/dev/null && [ "$remaining" -gt 0 ]; do',
  '  sleep 1',
  '  remaining=$((remaining - 1))',
  'done',
  'exec /usr/bin/open "$installer_path"',
].join("\n");

export function scheduleMacInstallerOpenAfterExit(
  installerPath: string,
  parentPid: number,
  spawnChild: DetachedSpawner = spawn,
): void {
  const helper = spawnChild(
    "/bin/sh",
    ["-c", OPEN_INSTALLER_AFTER_EXIT, "dingguagua-update", String(parentPid), installerPath],
    { detached: true, stdio: "ignore" },
  );
  helper.unref();
}
