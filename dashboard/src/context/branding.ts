import { useSyncExternalStore } from "react";
import {
  brandImage,
  fetchBranding,
  type Branding,
} from "../api/modules/branding";
import { getApiUrl } from "../api/config";
import { publicUrl } from "../utils/publicUrl";

export const defaultBranding: Branding = {
  revision: "",
  show_version: false,
  page_title: "",
  mark: false,
  mascot: false,
  use_mark: false,
  light: false,
  dark: false,
  desktop: false,
};

let current = defaultBranding;
const listeners = new Set<() => void>();
function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useBranding() {
  return useSyncExternalStore(subscribe, () => current);
}

export function brandMark(view = current) {
  return view.mark ? brandImage(view, "mark") : undefined;
}

export function brandMascot(view = current) {
  return view.mascot ? brandImage(view, "mascot") : undefined;
}

/** The bundled general assistant portraits follow the configured agent mascot. */
export function brandedExpertAvatar(url: string, view: Branding) {
  const path = url.trim().split(/[?#]/, 1)[0];
  if (
    path === "/experts/avatars/default.svg" ||
    path === "/experts/avatars/general-assistant.svg"
  ) {
    return brandMascot(view) ?? publicUrl("dingguagua-mascot.png");
  }
  return undefined;
}

export function applyBranding(view: Branding) {
  current = { ...defaultBranding, ...view };
  const icon = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
  const apple = document.querySelector<HTMLLinkElement>(
    'link[rel="apple-touch-icon"]',
  );
  const manifest = document.querySelector<HTMLLinkElement>(
    'link[rel="manifest"]',
  );
  if (icon) {
    icon.type = view.mark ? "image/png" : "image/svg+xml";
    icon.href = brandMark() ?? publicUrl("dingguagua-logo.png");
  }
  if (apple)
    apple.href = view.mark
      ? brandImage(view, "apple")
      : publicUrl("apple-touch-icon.png");
  if (manifest)
    manifest.href =
      view.mark || view.page_title
        ? getApiUrl(`/branding/manifest.webmanifest?v=${view.revision}`)
        : publicUrl("manifest.json");
  try {
    localStorage.setItem(
      "octop:branding:" + publicUrl(""),
      JSON.stringify(view),
    );
  } catch {
    /* Private browsing. */
  }
  listeners.forEach((listener) => listener());
}

export async function initBranding() {
  try {
    applyBranding(await fetchBranding());
  } catch {
    try {
      const raw = localStorage.getItem("octop:branding:" + publicUrl(""));
      const cached = raw && JSON.parse(raw);
      if (cached && /^(?:[a-f0-9]{20})?$/.test(cached.revision))
        applyBranding(cached);
    } catch {
      /* The built-in artwork is always available. */
    }
  }
}
