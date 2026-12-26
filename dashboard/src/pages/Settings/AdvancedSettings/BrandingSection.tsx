import { useEffect, useState } from "react";
import { Button, Input, Switch, Tooltip } from "antd";
import { Crop, RotateCcw, Upload } from "lucide-react";
import { useTranslation } from "react-i18next";
import { brandingApi } from "../../../api/modules/appConfig";
import { ApiResponseError } from "../../../api/responseError";
import { brandImage } from "../../../api/modules/branding";
import { applyBranding, useBranding } from "../../../context/branding";
import { message } from "../../../utils/antdMessage";
import { publicUrl } from "../../../utils/publicUrl";
import LogoCropDialog from "./LogoCropDialog";
import {
  initialCrop,
  maxLogoBytes,
  outputSize,
  readLogo,
  type LogoDraft,
} from "./logoCrop";
import panel from "./AppConfigPanel.module.less";
import styles from "./BrandingSection.module.less";

const slots = ["mark", "mascot", "desktop"] as const;
const maxTitleLength = 64;
const desktopWorkflowUrl =
  "https://github.com/MearyGao/dingguagua/actions/workflows/octop-desktop.yml";
type ImageSlot = (typeof slots)[number];
type Changes = {
  mark?: LogoDraft | null;
  mascot?: File | null;
  desktop?: File | null;
};

function usePreview(file?: File | null) {
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    if (!file) {
      setUrl(undefined);
      return;
    }
    const next = URL.createObjectURL(file);
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [file]);
  return file ? url : undefined;
}

export default function BrandingSection() {
  const { t } = useTranslation();
  const saved = useBranding();
  const [changes, setChanges] = useState<Changes>({});
  const [version, setVersion] = useState<boolean>();
  const [titleDraft, setTitleDraft] = useState<string>();
  const [error, setError] = useState<{ slot: ImageSlot; text: string }>();
  const [busy, setBusy] = useState<"check" | "save">();
  const [editing, setEditing] = useState<LogoDraft>();
  const originalUrl = usePreview(editing?.source.file);
  const draft = {
    mark: usePreview(changes.mark?.file),
    mascot: usePreview(changes.mascot),
    desktop: usePreview(changes.desktop),
  };

  const showVersion = version ?? saved.show_version;
  const pageTitle = titleDraft ?? saved.page_title;
  const trimmedTitle = pageTitle.trim();
  const titleLength = Array.from(trimmedTitle).length;
  const titleTooLong = titleLength > maxTitleLength;
  const dirty =
    Object.keys(changes).length > 0 ||
    trimmedTitle !== saved.page_title ||
    showVersion !== saved.show_version;

  function preview(slot: ImageSlot) {
    if (draft[slot]) return draft[slot];
    if (changes[slot] === undefined && saved[slot])
      return brandImage(saved, slot);
    if (slot === "mark")
      return publicUrl("dingguagua-logo.png") + "?builtin=1";
    if (slot === "desktop") return publicUrl("desktop-icon-default.png");
    return publicUrl("dingguagua-mascot.png");
  }

  function undo(slot: ImageSlot) {
    setError(undefined);
    setChanges((prev) => {
      const next = { ...prev };
      delete next[slot];
      return next;
    });
  }

  function clearImage(slot: ImageSlot) {
    setError(undefined);
    setChanges((prev) => ({ ...prev, [slot]: null }));
  }

  async function select(slot: ImageSlot, file?: File) {
    if (!file) return;
    const name = t(`branding.${slot}`);
    const reject = (text: string) => setError({ slot, text });
    if (
      !["image/png", "image/jpeg", "image/webp"].includes(file.type) ||
      !file.size
    ) {
      reject(t("branding.invalid", { slot: name }));
      return;
    }
    if (file.size > maxLogoBytes) {
      reject(t("branding.tooLarge", { slot: name }));
      return;
    }
    setBusy("check");
    try {
      const source = await readLogo(file);
      if (!source) {
        reject(t("branding.transparent", { slot: name }));
        return;
      }
      const { width, height } = source;
      if (Math.max(width, height) > 4096) {
        reject(t("branding.oversize", { slot: name, width, height }));
        return;
      }
      setError(undefined);
      if (slot === "mascot" || slot === "desktop") {
        setChanges((prev) => ({ ...prev, [slot]: file }));
        return;
      }
      const crop = initialCrop("mark");
      const next = { source, crop, file };
      if (crop.ratio !== width / height) {
        setEditing(next);
        return;
      }
      setChanges((prev) => ({ ...prev, mark: next }));
    } catch {
      reject(t("branding.invalid", { slot: name }));
    } finally {
      setBusy(undefined);
    }
  }

  function discard() {
    setChanges({});
    setTitleDraft(undefined);
    setVersion(undefined);
    setError(undefined);
  }

  async function save() {
    const data = new FormData();
    data.set("show_version", String(showVersion));
    if (trimmedTitle !== saved.page_title) data.set("page_title", trimmedTitle);
    if (changes.mark) data.set("mark", changes.mark.file);
    if (changes.mascot) data.set("mascot", changes.mascot);
    if (changes.desktop) data.set("desktop", changes.desktop);
    for (const slot of slots) {
      if (changes[slot] === null) data.append("clear", slot);
    }
    setBusy("save");
    try {
      const published = await brandingApi.save(data);
      if (
        ((changes.mascot !== undefined &&
          published.mascot !== Boolean(changes.mascot)) ||
          (changes.desktop !== undefined &&
            published.desktop !== Boolean(changes.desktop)))
      ) {
        const slot = changes.desktop !== undefined ? "desktop" : "mascot";
        setError({
          slot,
          text:
            slot === "mascot"
              ? t("branding.mascotNotSaved")
              : t("branding.imageNotSaved", { slot: t(`branding.${slot}`) }),
        });
        return;
      }
      applyBranding(published);
      discard();
      message.success({ key: "branding-saved", content: t("branding.saved") });
    } catch (error) {
      const invalidSlot =
        error instanceof ApiResponseError
          ? error.apiError?.details?.slot
          : undefined;
      const slot = slots.find((name) => name === invalidSlot);
      if (slot) {
        setError({
          slot,
          text: t("branding.invalid", { slot: t(`branding.${slot}`) }),
        });
      } else {
        message.error(t("branding.failed"));
      }
    } finally {
      setBusy(undefined);
    }
  }

  return (
    <section
      className={`${panel.section} ${styles.section}`}
      aria-labelledby="branding-title"
    >
      <div className={panel.sectionHeader}>
        <h4 className={panel.sectionTitle} id="branding-title">
          {t("branding.title")}
        </h4>
        <p className={panel.sectionHint}>{t("branding.description")}</p>
      </div>
      <div className={styles.grid}>
        {slots.map((slot) => {
          const value = changes[slot];
          const name = t(`branding.${slot}`);
          return (
            <div key={slot} className={styles.slot}>
              <input
                id={`brand-${slot}`}
                hidden
                type="file"
                accept="image/png,image/jpeg,image/webp"
                onChange={(event) => {
                  void select(slot, event.target.files?.[0]);
                  event.target.value = "";
                }}
              />
              <button
                type="button"
                className={styles.upload}
                disabled={!!busy}
                aria-describedby={`brand-info-${slot}`}
                aria-invalid={error?.slot === slot}
                aria-errormessage={
                  error?.slot === slot ? "brand-error" : undefined
                }
                aria-label={t("branding.uploadLabel", {
                  slot: name,
                })}
                onClick={() =>
                  document.getElementById(`brand-${slot}`)?.click()
                }
              >
                <span className={styles.imagePreview}>
                  <img src={preview(slot)} alt={name} />
                </span>
                <span className={styles.label}>
                  <Upload size={14} aria-hidden />
                  {name}
                </span>
                <span className={styles.info} id={`brand-info-${slot}`}>
                  {t(
                    value !== undefined
                      ? "branding.pending"
                      : saved[slot]
                      ? "branding.custom"
                      : "branding.builtin",
                  )}
                </span>
              </button>
              {slot === "desktop" && (
                <p className={panel.sectionHint}>{t("branding.desktopHint")}</p>
              )}
              {value !== undefined && (
                <div className={styles.actions}>
                  {slot === "mark" && changes.mark && (
                    <Button
                      size="small"
                      type="text"
                      icon={<Crop size={14} />}
                      disabled={!!busy}
                      aria-label={t("branding.editTitle", { slot: name })}
                      onClick={() => setEditing(changes.mark ?? undefined)}
                    >
                      {t("branding.adjust")}
                    </Button>
                  )}
                  <Button
                    size="small"
                    type="text"
                    disabled={!!busy}
                    aria-label={t("branding.undoLabel", { slot: name })}
                    onClick={() => undo(slot)}
                  >
                    {t("branding.undo")}
                  </Button>
                </div>
              )}
              {value === undefined && saved[slot] && (
                <Tooltip title={t("branding.clear", { slot: name })}>
                  <Button
                    className={styles.clear}
                    size="small"
                    icon={<RotateCcw size={13} />}
                    aria-label={t("branding.clear", {
                      slot: name,
                    })}
                    disabled={!!busy}
                    onClick={() => clearImage(slot)}
                  />
                </Tooltip>
              )}
            </div>
          );
        })}
      </div>
      {editing && originalUrl && (
        <LogoCropDialog
          slot="mark"
          showVersion={showVersion}
          draft={editing}
          url={originalUrl}
          linked={[]}
          onCancel={() => setEditing(undefined)}
          onApply={(value) => {
            setError(undefined);
            setChanges((prev) => ({ ...prev, mark: value }));
            setEditing(undefined);
          }}
        />
      )}
      {changes.mark &&
        outputSize(changes.mark.source, changes.mark.crop).height < 512 && (
          <p className={styles.warning}>{t("branding.lowResolution")}</p>
        )}
      {error && (
        <p role="alert" id="brand-error" className={styles.error}>
          {error.text}
        </p>
      )}
      <p className={panel.sectionHint}>{t("branding.requirements")}</p>
      <div className={styles.pageTitle}>
        <div>
          <label className={panel.sectionTitle} htmlFor="brand-page-title">
            {t("branding.pageTitle")}
          </label>
          <p
            id="brand-title-hint"
            aria-live="polite"
            className={titleTooLong ? styles.error : panel.sectionHint}
          >
            {titleTooLong
              ? t("branding.pageTitleTooLong", {
                  length: titleLength,
                  max: maxTitleLength,
                })
              : t("branding.pageTitleHint", {
                  defaultTitle: t("app.pageTitle"),
                })}
          </p>
        </div>
        <Input
          id="brand-page-title"
          aria-describedby="brand-title-hint"
          aria-invalid={titleTooLong}
          allowClear
          disabled={!!busy}
          placeholder={t("app.pageTitle")}
          value={pageTitle}
          status={titleTooLong ? "error" : undefined}
          onChange={(event) => setTitleDraft(event.target.value)}
        />
      </div>
      <div className={styles.version}>
        <div className={panel.enableText}>
          <div id="brand-version-label" className={panel.sectionTitle}>
            {t("branding.version")}
          </div>
          <p className={panel.sectionHint}>{t("branding.versionHint")}</p>
        </div>
        <Switch
          aria-labelledby="brand-version-label"
          checked={showVersion}
          disabled={!!busy}
          onChange={setVersion}
        />
      </div>
      <div className={styles.footer}>
        {dirty && (
          <Button disabled={!!busy} onClick={discard}>
            {t("branding.cancel")}
          </Button>
        )}
        <Button
          type="primary"
          disabled={!dirty || titleTooLong || !!busy}
          loading={busy === "save"}
          onClick={save}
        >
          {t("branding.save")}
        </Button>
        <Button
          disabled={dirty || titleTooLong || !!busy}
          onClick={() =>
            window.open(desktopWorkflowUrl, "_blank", "noopener,noreferrer")
          }
        >
          {t("branding.buildDesktop")}
        </Button>
      </div>
      <p className={panel.sectionHint}>{t("branding.buildDesktopHint")}</p>
    </section>
  );
}
