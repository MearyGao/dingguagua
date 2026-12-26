import { act, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const imageState = {
  src: "",
  loadState: "loading" as "loading" | "ready" | "error",
};

vi.mock("../../../hooks/useAuthImageSrc", () => ({
  useAuthImageSrc: (url: string) =>
    url.startsWith("/api/agents/")
      ? imageState
      : { src: url, loadState: "ready" },
}));

import { applyBranding, defaultBranding } from "../../../context/branding";
import { ExpertIcon } from "./iconForName";

afterEach(() => {
  act(() => applyBranding(defaultBranding));
  vi.unstubAllGlobals();
});

describe("ExpertIcon portrait loading", () => {
  it("shows a gray placeholder instead of the default icon while loading", () => {
    imageState.src = "";
    imageState.loadState = "loading";
    const { container } = render(
      <ExpertIcon iconUrl="/api/agents/agt/avatar" iconName="cpu" size={42} />,
    );
    expect(container.querySelector("svg")).toBeNull();
    expect(container.querySelector("img")).toBeNull();
    expect(container.querySelector("span")).toBeTruthy();
  });

  it("shows the portrait once it is ready", () => {
    imageState.src = "blob:avatar";
    imageState.loadState = "ready";
    const { container } = render(
      <ExpertIcon iconUrl="/api/agents/agt/avatar" iconName="cpu" size={42} />,
    );
    expect(container.querySelector("img")?.getAttribute("src")).toBe(
      "blob:avatar",
    );
    expect(container.querySelector("svg")).toBeNull();
  });

  it("falls back to the default icon when the portrait fails", () => {
    imageState.src = "";
    imageState.loadState = "error";
    const { container } = render(
      <ExpertIcon iconUrl="/api/agents/agt/avatar" iconName="cpu" size={42} />,
    );
    expect(container.querySelector("svg")).toBeTruthy();
    expect(container.querySelector("img")).toBeNull();
  });
});

it("uses the default agent mascot for general assistant portraits", () => {
  vi.stubGlobal("BASE_URL", "");
  const general = "/experts/avatars/general-assistant.svg";
  const other = "/experts/avatars/engineering-expert.svg";
  const { container } = render(
    <>
      <ExpertIcon iconUrl={general} />
      <ExpertIcon iconUrl={other} />
    </>,
  );
  const [assistant, custom] = container.querySelectorAll("img");
  expect(assistant).toHaveAttribute("src", "/dingguagua-mascot.png");
  for (const revision of ["a".repeat(20), "b".repeat(20)]) {
    act(() =>
      applyBranding({ ...defaultBranding, mascot: true, revision }),
    );
    expect(assistant).toHaveAttribute(
      "src",
      "/api/branding/image?slot=mascot&v=" + revision,
    );
    expect(custom).toHaveAttribute("src", other);
  }
  act(() => applyBranding(defaultBranding));
  expect(assistant).toHaveAttribute("src", "/dingguagua-mascot.png");
});
