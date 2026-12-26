import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { appConfigApi, brandingApi } from "../../../api/modules/appConfig";
import {
  applyBranding,
  defaultBranding,
  brandMascot,
} from "../../../context/branding";
import AppVersionBadge from "../../../components/AppVersionBadge";
import CurrentVersionBadge from "../../../components/CurrentVersionBadge";
import { CHANNEL_ICONS } from "../../Agent/Channels/components/constants";
import AppConfigPanel from "./AppConfigPanel";
import BrandingSection from "./BrandingSection";
import BrandIdentity from "../../../components/BrandIdentity";
import WelcomeScreen from "../../Chat/components/WelcomeScreen";
import * as crop from "./logoCrop";

vi.mock("react-i18next", () => {
  const t = (key: string) => key;
  return { useTranslation: () => ({ t }) };
});
vi.mock("../../../context/ServiceRestartContext", () => ({
  useServiceRestartContext: () => ({ restartPhase: "idle" }),
}));
vi.mock("../../Agent/Workspace/components/CodeEditor", () => ({
  default: () => null,
}));
vi.mock("../../../api/modules/appConfig", () => ({
  appConfigApi: { get: vi.fn(), save: vi.fn(), saveRaw: vi.fn() },
  brandingApi: {
    save: vi.fn(),
  },
}));
vi.mock("../../../utils/antdMessage", () => ({
  message: { success: vi.fn(), error: vi.fn() },
}));
vi.mock("../../../hooks/useIsMobile", () => ({ useIsMobile: () => false }));
vi.mock("../../../hooks/useCurrentUser", () => ({
  useCurrentUser: () => ({ role: "admin" }),
}));
vi.mock("../../../hooks/useUpdateStatus", () => ({
  useUpdateStatus: () => ({
    status: { current_version: "1.2.3", latest_version: "2.0.0" },
    hasUpdate: true,
  }),
}));

const custom = {
  ...defaultBranding,
  revision: "a".repeat(20),
  mark: true,
  dark: true,
  mascot: true,
};
beforeEach(() => {
  vi.stubGlobal("BASE_URL", "");
  document.head.innerHTML =
    '<link rel="icon"><link rel="apple-touch-icon"><link rel="manifest">';
});
afterEach(() => {
  cleanup();
  act(() => applyBranding(defaultBranding));
  document.head.innerHTML = "";
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

it("saves branding inside app config while keeping the server draft untouched", async () => {
  vi.mocked(appConfigApi.get).mockResolvedValueOnce({
    path: "config.json",
    raw: "{}",
    valid: true,
    config: null,
    error: null,
    overrides: [],
    has_database_password: false,
    restart_available: false,
    service_mode: null,
  });
  vi.mocked(brandingApi.save).mockResolvedValueOnce({
    ...defaultBranding,
    show_version: false,
  });
  render(<AppConfigPanel />);
  await screen.findByText("config.json");
  const host = screen.getByLabelText("adminAppConfig.bindHost");
  const branding = screen.getByRole("region", { name: "branding.title" });
  expect(host.closest("form")?.previousElementSibling).toBe(branding);
  const headings = screen.getAllByRole("heading", { level: 4 });
  expect(headings[0]).toHaveTextContent("branding.title");
  expect(headings[1]).toHaveTextContent("adminAppConfig.sectionServer");
  fireEvent.change(host, { target: { value: "localhost" } });
  fireEvent.click(screen.getByRole("switch", { name: "branding.version" }));
  fireEvent.click(screen.getByText("branding.save"));
  await waitFor(() => expect(screen.queryByText("branding.cancel")).toBeNull());
  expect(brandingApi.save).toHaveBeenCalledOnce();
  expect(appConfigApi.save).not.toHaveBeenCalled();
  expect(appConfigApi.saveRaw).not.toHaveBeenCalled();
  expect(host).toHaveValue("localhost");
  expect(screen.getByText("adminAppConfig.unsaved")).toBeInTheDocument();
});

it("uses the single logo for channel images and install links", () => {
  const original = CHANNEL_ICONS.dashboard;
  const other = CHANNEL_ICONS.weixin;
  applyBranding(custom);
  expect(CHANNEL_ICONS.octopbot).toContain("slot=mark");
  expect(CHANNEL_ICONS.dashboard).toContain(custom.revision);
  expect(CHANNEL_ICONS.weixin).toBe(other);
  expect(document.querySelector('link[rel="icon"]')).toHaveAttribute(
    "type",
    "image/png",
  );
  expect(
    document
      .querySelector('link[rel="apple-touch-icon"]')
      ?.getAttribute("href"),
  ).toContain("slot=apple");
  expect(
    document.querySelector('link[rel="manifest"]')?.getAttribute("href"),
  ).toContain(custom.revision);
  applyBranding(defaultBranding);
  expect(CHANNEL_ICONS.dashboard).toBe(original);
  expect(document.querySelector('link[rel="icon"]')).toHaveAttribute(
    "href",
    "/dingguagua-logo.png",
  );
});

it("saves trimmed page titles separately from images and sends an explicit empty title on clear", async () => {
  const published = { ...custom, show_version: false, page_title: "研发中心" };
  applyBranding(published);
  const updated = { ...published, page_title: "产品团队 🐙" };
  vi.mocked(brandingApi.save)
    .mockResolvedValueOnce(updated)
    .mockResolvedValueOnce({ ...published, page_title: "" });
  render(<BrandingSection />);
  const input = screen.getByRole("textbox", { name: "branding.pageTitle" });
  const save = screen.getByRole("button", { name: "branding.save" });
  expect(input).toHaveValue(published.page_title);
  fireEvent.change(input, { target: { value: "  产品团队 🐙  " } });
  fireEvent.click(save);
  await waitFor(() => expect(input).toHaveValue(updated.page_title));
  expect(
    Object.fromEntries(vi.mocked(brandingApi.save).mock.calls[0][0]),
  ).toEqual({
    page_title: updated.page_title,
    show_version: "false",
  });
  fireEvent.change(input, { target: { value: "   " } });
  fireEvent.click(save);
  await waitFor(() => expect(input).toHaveValue(""));
  expect(vi.mocked(brandingApi.save).mock.calls[1][0].get("page_title")).toBe(
    "",
  );
  expect(save).toBeDisabled();
});

it("counts Unicode characters, keeps the title when clearing the logo and discards unsaved edits", () => {
  applyBranding({ ...custom, mascot: false, page_title: "团队助手" });
  render(<BrandingSection />);
  const input = screen.getByRole("textbox", { name: "branding.pageTitle" });
  const save = screen.getByRole("button", { name: "branding.save" });
  fireEvent.change(input, { target: { value: "🐙".repeat(65) } });
  expect(input).toHaveAttribute("aria-invalid", "true");
  expect(input).toHaveAccessibleDescription("branding.pageTitleTooLong");
  expect(save).toBeDisabled();
  const valid = "🐙".repeat(64);
  fireEvent.change(input, { target: { value: valid } });
  expect(input).toHaveAccessibleDescription("branding.pageTitleHint");
  expect(save).toBeEnabled();
  fireEvent.click(screen.getByRole("button", { name: "branding.clear" }));
  expect(input).toHaveValue(valid);
  fireEvent.click(screen.getByText("branding.cancel"));
  expect(input).toHaveValue("团队助手");
  expect(save).toBeDisabled();
  expect(brandingApi.save).not.toHaveBeenCalled();
});

it("saves version visibility without a logo and retains a number-free update action", async () => {
  applyBranding({ ...defaultBranding, show_version: true });
  vi.mocked(brandingApi.save).mockResolvedValueOnce({
    ...defaultBranding,
    show_version: false,
  });
  render(
    <MemoryRouter>
      <BrandingSection />
      <CurrentVersionBadge />
      <CurrentVersionBadge isMobile />
      <AppVersionBadge />
    </MemoryRouter>,
  );
  expect(screen.getAllByText("v1.2.3")).toHaveLength(2);
  fireEvent.click(screen.getByRole("switch"));
  expect(screen.getAllByText("v1.2.3")).toHaveLength(2);
  fireEvent.click(screen.getByText("branding.save"));
  await waitFor(() => expect(screen.queryByText("v1.2.3")).toBeNull());
  expect(screen.getByLabelText("nav.newVersionBadge")).toBeInTheDocument();
  expect([...vi.mocked(brandingApi.save).mock.calls[0][0].entries()]).toEqual([
    ["show_version", "false"],
  ]);
});

it("keeps the published logo after a failed save and clears it independently on retry", async () => {
  applyBranding({ ...custom, mascot: false, page_title: "团队助手" });
  vi.mocked(brandingApi.save)
    .mockRejectedValueOnce(new Error("offline"))
    .mockResolvedValueOnce({
      ...custom,
      mark: false,
      mascot: false,
      page_title: "团队助手",
    });
  render(<BrandingSection />);
  fireEvent.click(screen.getByRole("button", { name: "branding.clear" }));
  const save = screen.getByRole("button", { name: "branding.save" });
  fireEvent.click(save);
  await waitFor(() => expect(save).toBeEnabled());
  expect(CHANNEL_ICONS.dashboard).toContain(custom.revision);
  fireEvent.click(save);
  await waitFor(() =>
    expect(CHANNEL_ICONS.dashboard).not.toContain(custom.revision),
  );
  expect(
    Object.fromEntries(vi.mocked(brandingApi.save).mock.calls[1][0]),
  ).toEqual({ clear: "mark", show_version: "false" });
});

it("updates the visible system name, navigation logo and welcome mascot independently", () => {
  const { container } = render(
    <>
      <BrandIdentity size={36} />
      <WelcomeScreen quickCards={[]} onPromptClick={vi.fn()} />
    </>,
  );
  const defaultMascot = screen.getByAltText("鼎呱呱智能体");
  act(() =>
    applyBranding({ ...custom, page_title: "团队助手", mascot: false }),
  );
  expect(screen.getByText("团队助手")).toBeInTheDocument();
  expect(container.querySelector('img[alt=""]')?.getAttribute("src")).toContain(
    "slot=mark",
  );
  expect(defaultMascot).toHaveAttribute("src", "/dingguagua-mascot.png");
  act(() => applyBranding({ ...custom, page_title: "团队助手", mark: false }));
  expect(container.querySelector('img[alt=""]')).toHaveAttribute(
    "src",
    "/dingguagua-logo.png",
  );
  expect(defaultMascot).toHaveAttribute("src", brandMascot());
  expect(brandMascot()).toContain("slot=mascot");
  expect(
    document.querySelector('link[rel="manifest"]')?.getAttribute("href"),
  ).toContain("/branding/manifest.webmanifest");
});

function pickImage(slot: string, width: number, height: number) {
  vi.spyOn(crop, "readLogo").mockImplementationOnce(async (file) => ({
    width,
    height,
    file,
  }));
  vi.stubGlobal(
    "URL",
    class extends URL {
      static createObjectURL = () => "blob:preview-" + slot;
      static revokeObjectURL = vi.fn();
    },
  );
  fireEvent.change(document.getElementById("brand-" + slot)!, {
    target: { files: [new File(["test"], "test.png", { type: "image/png" })] },
  });
}

it("previews and saves a portrait mascot as-is, and clears it independently", async () => {
  const logoOnly = {
    ...defaultBranding,
    mark: true,
    revision: custom.revision,
  };
  applyBranding(logoOnly);
  vi.mocked(brandingApi.save)
    .mockResolvedValueOnce({ ...logoOnly, mascot: true })
    .mockResolvedValueOnce(logoOnly);
  render(<BrandingSection />);
  const logo = screen.getByAltText("branding.mark");
  const mascot = screen.getByAltText("branding.mascot");
  const initialLogo = logo.getAttribute("src");
  expect(document.querySelectorAll('input[type="file"]')).toHaveLength(3);
  pickImage("mascot", 480, 720);
  await waitFor(() =>
    expect(mascot).toHaveAttribute("src", "blob:preview-mascot"),
  );
  expect(logo).toHaveAttribute("src", initialLogo);
  expect(screen.queryByRole("dialog")).toBeNull();
  const save = screen.getByRole("button", { name: "branding.save" });
  fireEvent.click(save);
  await waitFor(() =>
    expect(mascot.getAttribute("src")).toContain("slot=mascot"),
  );
  const first = vi.mocked(brandingApi.save).mock.calls[0][0];
  expect(first.get("mascot")).toBeInstanceOf(File);
  expect(first.has("mark")).toBe(false);
  fireEvent.click(
    within(mascot.closest('[class*="slot"]') as HTMLElement).getByRole(
      "button",
      { name: "branding.clear" },
    ),
  );
  expect(mascot).toHaveAttribute("src", "/dingguagua-mascot.png");
  fireEvent.click(save);
  await waitFor(() => expect(save).toBeDisabled());
  expect(vi.mocked(brandingApi.save).mock.calls[1][0].getAll("clear")).toEqual([
    "mascot",
  ]);
  expect(logo).toHaveAttribute("src", initialLogo);
});

it("saves a separate square desktop installer icon without changing the Logo", async () => {
  const logoOnly = {
    ...defaultBranding,
    mark: true,
    revision: custom.revision,
  };
  const published = { ...logoOnly, desktop: true, revision: "b".repeat(20) };
  applyBranding(logoOnly);
  vi.mocked(brandingApi.save).mockResolvedValueOnce(published);
  render(<BrandingSection />);
  const logo = screen.getByAltText("branding.mark");
  const desktop = screen.getByAltText("branding.desktop");
  const originalLogo = logo.getAttribute("src");
  expect(desktop).toHaveAttribute("src", "/desktop-icon-default.png");

  pickImage("desktop", 1024, 1024);
  await waitFor(() =>
    expect(desktop).toHaveAttribute("src", "blob:preview-desktop"),
  );
  fireEvent.click(screen.getByRole("button", { name: "branding.save" }));
  await waitFor(() => expect(desktop.getAttribute("src")).toContain("slot=desktop"));
  expect(logo.getAttribute("src")).toContain("slot=mark");
  expect(logo.getAttribute("src")).not.toContain("slot=desktop");
  expect(originalLogo).toContain("slot=mark");
  const form = vi.mocked(brandingApi.save).mock.calls[0][0];
  expect(form.get("desktop")).toBeInstanceOf(File);
  expect(form.has("mark")).toBe(false);

  const open = vi.spyOn(window, "open").mockReturnValue(null);
  const build = screen.getByRole("button", { name: "branding.buildDesktop" });
  expect(build).toBeEnabled();
  fireEvent.click(build);
  expect(open).toHaveBeenCalledWith(
    "https://github.com/MearyGao/dingguagua/actions/workflows/octop-desktop.yml",
    "_blank",
    "noopener,noreferrer",
  );
});

it("retains the mascot preview when an old backend ignores a mascot upload", async () => {
  vi.mocked(brandingApi.save)
    .mockResolvedValueOnce({ ...defaultBranding, mascot: undefined })
    .mockResolvedValueOnce({
      ...defaultBranding,
      mascot: true,
      revision: custom.revision,
    });
  render(<BrandingSection />);
  pickImage("mascot", 480, 720);
  const preview = screen.getByAltText("branding.mascot");
  await waitFor(() =>
    expect(preview).toHaveAttribute("src", "blob:preview-mascot"),
  );
  const save = screen.getByRole("button", { name: "branding.save" });
  fireEvent.click(save);
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "branding.mascotNotSaved",
  );
  expect(preview).toHaveAttribute("src", "blob:preview-mascot");
  expect(save).toBeEnabled();
  fireEvent.click(save);
  await waitFor(() =>
    expect(preview.getAttribute("src")).toContain("slot=mascot"),
  );
  expect(screen.queryByRole("alert")).toBeNull();
});

it("waits for confirmation before changing the logo with a portrait image", async () => {
  const slot = "mark";
  const width = 640;
  const height = 960;
  applyBranding(custom);
  render(<BrandingSection />);
  const preview = screen.getByAltText("branding." + slot);
  const original = preview.getAttribute("src");
  pickImage(slot, width, height);
  expect(await screen.findByRole("dialog")).toBeInTheDocument();
  const slider = screen.getByRole("slider");
  expect(screen.queryByRole("radio")).toBeNull();
  expect(screen.queryByRole("combobox")).toBeNull();
  expect(slider).toHaveValue("100");
  expect(slider).toHaveAttribute("min", "10");
  expect(slider).toHaveAttribute("max", "400");
  for (const value of [50, 100, 200, 75]) {
    fireEvent.change(slider, { target: { value } });
    expect(slider).toHaveValue(String(value));
    expect(screen.queryByText(value + "%")).toBeNull();
    expect(slider).toHaveAttribute("aria-valuetext", value + "%");
  }
  fireEvent.click(screen.getByLabelText("branding.zoomIn"));
  expect(slider).toHaveValue("85");
  fireEvent.click(screen.getByLabelText("branding.zoomOut"));
  expect(slider).toHaveValue("75");
  fireEvent.click(screen.getByText("branding.recenter"));
  expect(slider).toHaveValue("100");
  expect(preview).toHaveAttribute("src", original);
  fireEvent.click(screen.getByText("branding.cancel"));
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(preview).toHaveAttribute("src", original);
  expect(screen.getByText("branding.save").closest("button")).toBeDisabled();
  expect(brandingApi.save).not.toHaveBeenCalled();
});

it("zooms with the wheel inside the crop stage and resets to the entire image", async () => {
  render(<BrandingSection />);
  pickImage("mark", 640, 960);
  const slider = await screen.findByRole("slider");
  const stage = screen.getByRole("group", { name: "branding.moveImage" });
  vi.spyOn(stage.firstElementChild!, "getBoundingClientRect").mockReturnValue(
    new DOMRect(0, 0, 200, 200),
  );
  const wheel = (deltaY: number) =>
    fireEvent.wheel(stage, {
      deltaY,
      clientX: 100,
      clientY: 100,
      cancelable: true,
    });
  expect(wheel(-100)).toBe(false);
  expect(Number((slider as HTMLInputElement).value)).toBeGreaterThan(100);
  wheel(100);
  expect(slider).toHaveValue("100");
  wheel(100);
  expect(Number((slider as HTMLInputElement).value)).toBeLessThan(100);
  fireEvent.click(screen.getByText("branding.recenter"));
  expect(screen.getByText("960 × 960 px")).toBeInTheDocument();
  expect(brandingApi.save).not.toHaveBeenCalled();
});

it("rejects oversized images before offering a crop", async () => {
  render(<BrandingSection />);
  pickImage("mark", 4097, 3000);
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "branding.oversize",
  );
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(screen.getByText("branding.save").closest("button")).toBeDisabled();
});

it("keeps the original for recropping and sends only the result on save", async () => {
  const file = new File(["cropped"], "logo.png", { type: "image/png" });
  const encode = vi
    .spyOn(crop, "exportLogo")
    .mockResolvedValueOnce(null)
    .mockResolvedValueOnce(file);
  vi.mocked(brandingApi.save).mockResolvedValueOnce(custom);
  render(<BrandingSection />);
  pickImage("mark", 640, 960);
  const zoom = await screen.findByRole("slider");
  fireEvent.change(zoom, { target: { value: 200 } });
  fireEvent.click(screen.getByText("branding.apply"));
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "branding.emptyCrop",
  );
  expect(screen.queryByText("branding.pending")).toBeNull();
  await waitFor(() =>
    expect(
      screen.getByText("branding.apply").closest("button"),
    ).not.toHaveClass("ant-btn-loading"),
  );
  fireEvent.click(screen.getByText("branding.apply"));
  fireEvent.click(await screen.findByText("branding.adjust"));
  expect(await screen.findByRole("slider")).toHaveValue("200");
  expect(screen.getByText("480 × 480 px")).toBeInTheDocument();
  fireEvent.click(screen.getByText("branding.recenter"));
  expect(screen.getByText("960 × 960 px")).toBeInTheDocument();
  fireEvent.click(
    within(screen.getByRole("dialog")).getByText("branding.cancel"),
  );
  expect(encode).toHaveBeenCalledTimes(2);
  expect(brandingApi.save).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("branding.save"));
  await waitFor(() =>
    expect(screen.queryByText("branding.pending")).toBeNull(),
  );
  const payload = vi.mocked(brandingApi.save).mock.calls[0][0];
  expect(payload.get("mark")).toBe(file);
  expect(payload.has("light")).toBe(false);
  expect(payload.has("dark")).toBe(false);
});

it("undoes one direct preview without dropping the mascot or version change", async () => {
  applyBranding(custom);
  render(<BrandingSection />);
  fireEvent.click(screen.getByRole("switch"));
  pickImage("mascot", 600, 800);
  await screen.findByText("branding.pending");
  const original = screen.getByAltText("branding.mark").getAttribute("src");
  pickImage("mark", 512, 512);
  await waitFor(() =>
    expect(screen.getAllByText("branding.pending")).toHaveLength(2),
  );
  expect(screen.queryByRole("dialog")).toBeNull();
  fireEvent.click(screen.getAllByText("branding.undo")[0]);
  expect(screen.getByAltText("branding.mark")).toHaveAttribute("src", original);
  expect(screen.getByAltText("branding.mascot")).toHaveAttribute(
    "src",
    "blob:preview-mascot",
  );
  expect(screen.getByRole("switch")).toBeChecked();
  expect(brandingApi.save).not.toHaveBeenCalled();
});
