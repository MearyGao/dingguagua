import assert from "node:assert/strict";
import { test } from "node:test";

import { scheduleMacInstallerOpenAfterExit } from "./mac-installer-handoff";

test("Mac installer handoff waits for the desktop process before opening the DMG", () => {
  let command = "";
  let args: string[] = [];
  let detached = false;
  let stdio: string | undefined;
  let unrefCalled = false;

  scheduleMacInstallerOpenAfterExit("/tmp/dingguagua update.dmg", 1234, (
    executable,
    childArgs,
    options,
  ) => {
    command = executable;
    args = childArgs;
    detached = options.detached ?? false;
    stdio = options.stdio as string | undefined;
    return { unref: () => (unrefCalled = true) } as never;
  });

  assert.equal(command, "/bin/sh");
  assert.equal(args[0], "-c");
  assert.match(args[1] ?? "", /kill -0 "\$parent_pid"/);
  assert.match(args[1] ?? "", /exec \/usr\/bin\/open "\$installer_path"/);
  assert.equal(args[2], "dingguagua-update");
  assert.equal(args[3], "1234");
  assert.equal(args[4], "/tmp/dingguagua update.dmg");
  assert.equal(detached, true);
  assert.equal(stdio, "ignore");
  assert.equal(unrefCalled, true);
});
