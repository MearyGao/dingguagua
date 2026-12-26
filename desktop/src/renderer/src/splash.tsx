import dingguaguaMarkUrl from "./assets/dingguagua-mark.png";
import { LinuxWindowControls } from "./linux-window-controls";
import { mount } from "./mount";
import "./base.less";
import styles from "./splash.module.less";

/**
 * Splash of the Early Window (§4). It owns no state: the main process loads the
 * Dashboard into this same window once ``/api/health`` is green, or replaces this
 * page with the failure Result.
 *
 * The sidecar can take ten seconds or more on a cold start, so the page has to
 * read as "working", not as "stuck on a blank screen": the 鼎呱呱 lockup,
 * connection state, and configured service address stay visible while the
 * sidecar becomes healthy.
 *
 * 顶部 58px 的拖动热区由 base.less 提供，正文区域不参与窗口拖动。
 */
function Splash() {
  const startupLogo = new URLSearchParams(window.location.search).get("logo");

  return (
    <main className={styles.splash} role="status" aria-live="polite">
      <LinuxWindowControls />
      <div className={styles.stack}>
        <div className={styles.brand}>
          <img
            className={styles.logo}
            src={startupLogo || dingguaguaMarkUrl}
            alt=""
            height={72}
          />
          <span className={styles.wordmark}>鼎呱呱</span>
        </div>
        <p className={styles.status}>
          <span className={styles.spinner} aria-hidden="true">
            <span className={styles.track} />
            <span className={styles.ring} />
          </span>
          正在连接鼎呱呱服务…
        </p>
        <p className={styles.endpoint}>服务地址&nbsp;&nbsp;http://113.128.184.82:31236</p>
        <p className={styles.hint}>连接成功后将自动进入登录页</p>
      </div>
    </main>
  );
}

mount(<Splash />);
