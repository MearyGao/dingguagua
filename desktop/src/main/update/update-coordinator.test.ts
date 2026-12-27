import assert from "node:assert/strict";
import { test } from "node:test";

import {
  channelHeadTag,
  manifestFromGitHubReleases,
  selectRelease,
  platformAssetKey,
  isValidAssetUrl,
} from "./update-coordinator";

const stable = {
  tag: "v1.0.2",
  releasesUrl: "https://github.com/x/releases",
  assets: {
    mac_arm: { name: "dingguagua.dmg", ext: "dmg", url: "https://github.com/MearyGao/dingguagua/releases/download/v1.0.2/dingguagua.dmg", sha256: "a".repeat(64) },
  },
};
const beta = {
  tag: "v1.0.3b1",
  releasesUrl: "https://github.com/x/releases",
  assets: {
    mac_arm: { name: "dingguagua.dmg", ext: "dmg", url: "https://github.com/MearyGao/dingguagua/releases/download/v1.0.3b1/dingguagua.dmg", sha256: "b".repeat(64) },
  },
};

test("platformAssetKey maps platform+arch", () => {
  assert.equal(platformAssetKey("darwin", "arm64"), "mac_arm");
  assert.equal(platformAssetKey("darwin", "x64"), "mac_intel");
  assert.equal(platformAssetKey("win32", "arm64"), "win_arm");
  assert.equal(platformAssetKey("win32", "x64"), "win_x64");
  assert.equal(platformAssetKey("linux", "x64"), null);
});

test("channel head stays on stable when stableOnly and beta is higher", () => {
  assert.equal(channelHeadTag({ client: { stable, beta } }, true), "v1.0.2");
});

test("channel head is the higher tag when stableOnly is off", () => {
  assert.equal(channelHeadTag({ client: { stable, beta } }, false), "v1.0.3b1");
  const release = {
    ...stable,
    tag: "v1.0.3",
  };
  assert.equal(channelHeadTag({ client: { stable: release, beta } }, false), "v1.0.3");
});

test("missing channel is a failed check for the head", () => {
  assert.throws(() => channelHeadTag({ client: {} }, true), /selected channel/);
  assert.throws(() => channelHeadTag({ client: {} }, false), /selected channel/);
});

test("stableOnly ignores higher beta", () => {
  const sel = selectRelease(
    { client: { stable, beta } },
    "1.0.1",
    "mac_arm",
    true,
  );
  assert.equal(sel?.tag, "v1.0.2");
});

test("beta channel selected when stableOnly off and beta is newer", () => {
  const sel = selectRelease(
    { client: { stable, beta } },
    "1.0.2",
    "mac_arm",
    false,
  );
  assert.equal(sel?.tag, "v1.0.3b1");
});

test("installed beta higher than stable never downgrades", () => {
  const sel = selectRelease(
    { client: { stable, beta } },
    "1.0.3b1",
    "mac_arm",
    false,
  );
  assert.equal(sel, null);
});

test("missing platform asset yields no update", () => {
  const sel = selectRelease({ client: { stable } }, "1.0.1", "win_x64", true);
  assert.equal(sel, null);
});

test("GitHub Release API and release manifests build the stable/beta catalog", async () => {
  const releases = [
    { tag_name: beta.tag, prerelease: true, assets: [{ name: "dingguagua-update-manifest.json", browser_download_url: "https://github.com/manifest-beta" }] },
    { tag_name: stable.tag, prerelease: false, assets: [{ name: "dingguagua-update-manifest.json", browser_download_url: "https://github.com/manifest-stable" }] },
  ];
  const manifest = await manifestFromGitHubReleases(releases, async (url) => ({
    tag: url.endsWith("beta") ? beta.tag : stable.tag,
    release_url: "https://github.com/MearyGao/dingguagua/releases/tag/v1.0.2",
    desktop: {
      "darwin-arm64": stable.assets.mac_arm,
      "windows-amd64": {
        name: "dingguagua.exe",
        url: "https://github.com/MearyGao/dingguagua/releases/download/v1.0.2/dingguagua.exe",
        sha256: "c".repeat(64),
      },
    },
  }));
  assert.equal(manifest.client.stable?.tag, stable.tag);
  assert.equal(manifest.client.beta?.tag, beta.tag);
});

test("GitHub Release API requires a release list", async () => {
  await assert.rejects(manifestFromGitHubReleases({}, async () => ({})), /was not a list/);
});

test("missing update channels remain a selection failure", () => {
  assert.throws(
    () => selectRelease({ client: {} }, "1.0.1", "mac_arm", true),
    /selected channel/,
  );
});

test("non-download-host urls are rejected", () => {
  assert.equal(isValidAssetUrl("https://github.com/MearyGao/dingguagua/releases/download/v1/a.dmg"), true);
  assert.equal(isValidAssetUrl("http://github.com/MearyGao/dingguagua/releases/download/v1/a.dmg"), false);
  assert.equal(isValidAssetUrl("https://github.com/other/repo/releases/download/v1/a.dmg"), false);
  assert.equal(isValidAssetUrl("https://evil.example/a.dmg"), false);
});
