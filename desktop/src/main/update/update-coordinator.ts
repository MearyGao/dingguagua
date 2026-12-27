/**
 * Shell update coordinator (§6.1). This module only *selects* a release from the
 * manifest; the download lives in `download.ts` and the install hand-off in
 * `installer.ts`. Neither is reachable from the renderer — the preload bridge
 * exposes exactly one install call, `installUpdate()`, which takes no arguments.
 */

import { compareVersions, isNewer, parseVersion } from "../supervisor/version";

export interface DownloadAsset {
  name: string;
  ext: string;
  url: string;
  sha256: string;
}

export interface ChannelRelease {
  tag: string;
  releasesUrl: string;
  assets: Partial<Record<"mac_arm" | "mac_intel" | "win_x64" | "win_arm", DownloadAsset>>;
}

export interface DownloadManifest {
  client: { stable?: ChannelRelease; beta?: ChannelRelease };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

export type PlatformKey = "mac_arm" | "mac_intel" | "win_x64" | "win_arm";

export function platformAssetKey(platform: NodeJS.Platform, arch: string): PlatformKey | null {
  if (platform === "darwin") return arch === "arm64" ? "mac_arm" : "mac_intel";
  if (platform === "win32") return arch === "arm64" ? "win_arm" : "win_x64";
  return null; // Linux is not in the current manifest keys (§6.1).
}

export interface SelectedRelease {
  tag: string;
  asset: DownloadAsset;
  releasesUrl: string;
}

const ALLOWED_DOWNLOAD_HOST = "github.com";

/** Only versioned Release assets from the Dingguagua repository are accepted. */
export function isValidAssetUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return (
      parsed.protocol === "https:" &&
      parsed.hostname === ALLOWED_DOWNLOAD_HOST &&
      parsed.pathname.startsWith("/MearyGao/dingguagua/releases/download/")
    );
  } catch {
    return false;
  }
}

/** Convert GitHub release API data and each release's signed manifest into the shell catalog. */
export async function manifestFromGitHubReleases(
  releases: unknown,
  fetchJson: (url: string) => Promise<unknown>,
): Promise<DownloadManifest> {
  if (!Array.isArray(releases)) throw new Error("GitHub releases response was not a list");
  const candidates = releases.filter(
    (release): release is Record<string, unknown> =>
      isRecord(release) && release.draft !== true && typeof release.tag_name === "string",
  );

  async function readRelease(prerelease: boolean): Promise<ChannelRelease | undefined> {
    const release = candidates.find((candidate) => candidate.prerelease === prerelease);
    if (!release || !Array.isArray(release.assets)) return undefined;
    const manifestAsset = release.assets.find(
      (asset) => isRecord(asset) && asset.name === "dingguagua-update-manifest.json",
    );
    if (!isRecord(manifestAsset) || typeof manifestAsset.browser_download_url !== "string") {
      return undefined; // Existing releases predate the unified manifest.
    }
    const manifest = await fetchJson(manifestAsset.browser_download_url);
    if (!isRecord(manifest) || manifest.tag !== release.tag_name || !isRecord(manifest.desktop)) {
      throw new Error("GitHub release update manifest is invalid");
    }
    const assets: ChannelRelease["assets"] = {};
    const platformMap = {
      "darwin-arm64": "mac_arm",
      "windows-amd64": "win_x64",
    } as const;
    for (const [releasePlatform, platformKey] of Object.entries(platformMap) as [
      keyof typeof platformMap,
      (typeof platformMap)[keyof typeof platformMap],
    ][]) {
      const asset = manifest.desktop[releasePlatform];
      if (
        !isRecord(asset) ||
        typeof asset.name !== "string" ||
        typeof asset.url !== "string" ||
        typeof asset.sha256 !== "string" ||
        !/^[a-f0-9]{64}$/i.test(asset.sha256) ||
        !isValidAssetUrl(asset.url)
      ) {
        throw new Error(`GitHub release manifest is missing ${releasePlatform}`);
      }
      assets[platformKey] = {
        name: asset.name,
        ext: asset.name.split(".").pop() ?? "",
        url: asset.url,
        sha256: asset.sha256,
      };
    }
    if (typeof manifest.release_url !== "string") {
      throw new Error("GitHub release manifest is missing its release URL");
    }
    return { tag: String(release.tag_name), releasesUrl: manifest.release_url, assets };
  }

  const stable = await readRelease(false);
  const beta = await readRelease(true);
  if (!stable && !beta) throw new Error("GitHub has no published Dingguagua releases");
  return { client: { stable, beta } };
}

/**
 * Highest tag on the channels this check follows.
 * This is the version the page labels "latest", including when it is not an
 * upgrade. ``stableOnly`` uses only ``stable``; otherwise the higher of
 * ``stable`` and ``beta``. A missing channel is a failed check.
 */
export function channelHeadTag(manifest: DownloadManifest, stableOnly: boolean): string | null {
  const client = manifest.client;
  if (!client) throw new Error("downloads response is missing data.client");
  const channelMissing = stableOnly ? !client.stable : !client.stable && !client.beta;
  if (channelMissing) {
    throw new Error("downloads response is missing the selected channel");
  }
  const tags: string[] = [];
  if (client.stable?.tag) tags.push(client.stable.tag);
  if (!stableOnly && client.beta?.tag) tags.push(client.beta.tag);
  const ranked = tags.filter((tag) => parseVersion(tag) !== null);
  ranked.sort((a, b) => compareVersions(b, a));
  return ranked[0] ?? null;
}

/**
 * Pick the highest eligible release from the manifest (§6.1).
 * - stableOnly: only ``stable`` is a candidate.
 * - Drop candidates not newer than ``currentVersion`` and without a local asset.
 * - Never offer a downgrade when the installed version is already a higher beta.
 */
export function selectRelease(
  manifest: DownloadManifest,
  currentVersion: string,
  platform: PlatformKey | null,
  stableOnly: boolean,
): SelectedRelease | null {
  if (platform === null) return null;
  const client = manifest.client;
  if (!client) throw new Error("downloads response is missing data.client");
  // The chosen channel being absent is a failed check, not "already current".
  const channelMissing = stableOnly
    ? !client.stable
    : !client.stable && !client.beta;
  if (channelMissing) {
    throw new Error("downloads response is missing the selected channel");
  }
  const candidates: ChannelRelease[] = [];
  if (client.stable) candidates.push(client.stable);
  if (!stableOnly && client.beta) candidates.push(client.beta);

  const eligible = candidates.filter((release) => {
    const asset = release.assets[platform];
    if (!asset || !isValidAssetUrl(asset.url)) return false;
    let tag = release.tag;
    if (!parseVersion(tag)) return false;
    if (!isNewer(tag, currentVersion)) return false;
    return true;
  });

  eligible.sort((a, b) => {
    // Both parse (filtered above); higher version first.
    const aTag = a.tag.startsWith("v") ? a.tag.slice(1) : a.tag;
    const bTag = b.tag.startsWith("v") ? b.tag.slice(1) : b.tag;
    return parseVersion(bTag)! > parseVersion(aTag)! ? 1 : -1;
  });

  const best = eligible[0];
  if (!best) return null;
  const asset = best.assets[platform]!;
  return { tag: best.tag, asset, releasesUrl: best.releasesUrl };
}
