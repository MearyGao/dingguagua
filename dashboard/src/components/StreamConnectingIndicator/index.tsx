import { brandMascot, useBranding } from "../../context/branding";
import type { ReactNode } from "react";
import cx from "classnames";
import styles from "./StreamConnectingIndicator.module.less";

const MASCOT_TYPE = `${import.meta.env.BASE_URL}dingguagua-mascot.png`;

interface StreamConnectingIndicatorProps {
  /** Status line under the animation (e.g. 「连接中」). */
  label: ReactNode;
  /** Optional secondary hint. */
  hint?: ReactNode;
  /** Light page chrome vs dark stream surfaces (phone / browser viewport). */
  tone?: "default" | "onDark";
  /** Compact for phone bezel / dock panels. */
  size?: "md" | "sm";
}

/**
 * Shared connecting / waiting-frame indicator for remote browser & desktop.
 * Uses the Ding Guagua mascot on connecting surfaces.
 */
export default function StreamConnectingIndicator({
  label,
  hint,
  tone = "default",
  size = "md",
}: StreamConnectingIndicatorProps) {
  const customMascot = brandMascot(useBranding());
  const rootClass = cx(
    styles.root,
    tone === "onDark" && styles.onDark,
    size === "sm" && styles.sizeSm,
  );

  return (
    <div className={rootClass}>
      <img
        className={styles.mascot}
        src={customMascot ?? MASCOT_TYPE}
        alt=""
        aria-hidden
        draggable={false}
      />
      <div className={styles.label}>{label}</div>
      {hint ? <div className={styles.hint}>{hint}</div> : null}
    </div>
  );
}
