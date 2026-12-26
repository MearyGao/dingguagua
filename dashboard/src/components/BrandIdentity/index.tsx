import type { CSSProperties } from "react";
import { useTranslation } from "react-i18next";
import { brandMark, useBranding } from "../../context/branding";
import { publicUrl } from "../../utils/publicUrl";
import styles from "./BrandIdentity.module.less";

interface BrandIdentityProps {
  className?: string;
  iconClassName?: string;
  iconOnly?: boolean;
  size: number;
  style?: CSSProperties;
}

export default function BrandIdentity({
  className,
  iconClassName,
  iconOnly,
  size,
  style,
}: BrandIdentityProps) {
  const { t } = useTranslation();
  const branding = useBranding();
  const name = branding.page_title || t("app.pageTitle");

  return (
    <span
      className={[styles.brand, className].filter(Boolean).join(" ")}
      style={style}
    >
      <img
        className={iconClassName}
        src={brandMark(branding) ?? publicUrl("dingguagua-logo.png")}
        alt={iconOnly ? name : ""}
        width={size}
        height={size}
      />
      {!iconOnly && (
        <span className={styles.name} title={name}>
          {name}
        </span>
      )}
    </span>
  );
}
