import {
  ArrowRight,
  Boxes,
  CalendarClock,
  Check,
  Download,
  ExternalLink,
  Globe,
  Network,
  PlugZap,
  UsersRound,
} from "lucide-react";
import { useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { brandMark, brandMascot, useBranding } from "../../context/branding";
import { getAuthToken } from "../../api/request";
import { publicUrl } from "../../utils/publicUrl";
import styles from "./index.module.less";

const DOWNLOAD_URLS = {
  windows:
    "https://github.com/MearyGao/dingguagua/releases/latest/download/dingguagua-desktop-windows-amd64.exe",
  macos:
    "https://github.com/MearyGao/dingguagua/releases/latest/download/dingguagua-desktop-darwin-arm64.dmg",
};

const capabilities = [
  {
    icon: Network,
    title: "多智能体协作",
    copy: "创建不同职责的智能体和专家团队，让任务自动拆分、分工和汇总。",
    hint: "适合项目推进、研究分析和跨部门协作",
  },
  {
    icon: UsersRound,
    title: "专家与团队空间",
    copy: "把常用角色沉淀为专家，配置成员、权限和专属工作空间。",
    hint: "每个团队都有自己的协作边界",
  },
  {
    icon: Boxes,
    title: "技能包与知识库",
    copy: "接入技能包、知识文档和工作资料，让智能体基于你的内容完成任务。",
    hint: "支持持续积累和复用",
  },
  {
    icon: PlugZap,
    title: "MCP 工具连接",
    copy: "连接外部工具和服务，把查询、操作和数据处理纳入对话流程。",
    hint: "统一管理连接器和授权信息",
  },
  {
    icon: Globe,
    title: "浏览器与桌面操作",
    copy: "在获得授权后协助完成网页操作、信息整理和桌面流程。",
    hint: "适合重复性、跨页面的工作",
  },
  {
    icon: CalendarClock,
    title: "定时任务与消息触达",
    copy: "设置定时任务，把结果推送到工作空间或已连接的沟通渠道。",
    hint: "让重要事项按时发生",
  },
];

function assetUrl(custom: string | undefined, fallback: string): string {
  return custom ?? publicUrl(fallback);
}

export default function LandingPage() {
  const navigate = useNavigate();
  const branding = useBranding();
  const mark = assetUrl(brandMark(branding), "dingguagua-logo.png");
  const mascot = assetUrl(brandMascot(branding), "dingguagua-mascot.png");

  useEffect(() => {
    if (getAuthToken()) navigate("/chat", { replace: true });
  }, [navigate]);

  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <a className={styles.brand} href="#top">
          <img src={mark} alt="" />
          鼎呱呱
        </a>
        <nav className={styles.nav} aria-label="官网导航">
          <a href="#product">产品介绍</a>
          <a href="#ability">核心能力</a>
          <a href="#download">桌面端下载</a>
          <a href="#help">帮助中心</a>
        </nav>
        <div className={styles.navActions}>
          <button
            className={styles.navButtonSecondary}
            onClick={() => navigate("/login")}
          >
            登录使用
          </button>
          <button
            className={styles.navButton}
            onClick={() => navigate("/login")}
          >
            立即体验
          </button>
        </div>
      </header>

      <main id="top">
        <section className={styles.hero}>
          <div className={styles.container + " " + styles.heroGrid}>
            <div className={styles.heroCopy}>
              <span className={styles.eyebrow}>
                <i />
                鼎呱呱智能体工作平台
              </span>
              <h1>
                让智能体，成为你的
                <br />
                <em>得力伙伴</em>
              </h1>
              <p>
                连接知识、工具与团队，协助你高效完成工作。网页直接登录使用，也可以安装桌面版，随时开始协作。
              </p>
              <div className={styles.actions}>
                <button
                  className={styles.primary}
                  onClick={() => navigate("/login")}
                >
                  网页登录使用 <ArrowRight size={16} />
                </button>
                <a className={styles.outline} href="#download">
                  下载桌面端 <Download size={16} />
                </a>
              </div>
              <div className={styles.support}>
                <span>
                  <Check size={14} /> 多智能体协作
                </span>
                <span>
                  <Check size={14} /> 团队知识接入
                </span>
                <span>
                  <Check size={14} /> 安全工作空间
                </span>
              </div>
            </div>
            <div className={styles.heroArt} aria-label="鼎呱呱智能体形象">
              <div className={styles.blob} />
              <img
                className={styles.mascot}
                src={mascot}
                alt="鼎呱呱智能体形象"
              />
              <div className={styles.logoCard}>
                <img src={mark} alt="" />
                <div>
                  <strong>鼎呱呱智能体</strong>
                  <small>在线工作中</small>
                </div>
              </div>
              <div className={styles.statusCard}>
                <span />
                <div>
                  <strong>智能体已就绪</strong>
                  <small>可以开始对话</small>
                </div>
              </div>
            </div>
          </div>
        </section>

        <section className={styles.section} id="ability">
          <div className={styles.container}>
            <div className={styles.sectionTitle}>
              <h2>一个入口，连接你的工作</h2>
              <p>从理解任务到执行协作，让智能体真正进入团队日常</p>
            </div>
            <div className={styles.cards}>
              {capabilities.map(({ icon: Icon, title, copy, hint }) => (
                <article className={styles.card} key={title}>
                  <div className={styles.icon}>
                    <Icon size={21} />
                  </div>
                  <h3>{title}</h3>
                  <p>{copy}</p>
                  <small>{hint}</small>
                </article>
              ))}
            </div>
          </div>
        </section>

        <section className={styles.story} id="product">
          <div className={styles.container + " " + styles.storyGrid}>
            <div>
              <span className={styles.eyebrow}>
                <i />
                从一个任务开始
              </span>
              <h2>鼎呱呱如何参与一项工作</h2>
              <p>
                你只需要描述目标，鼎呱呱会根据当前工作空间里的智能体、技能和知识，协助你完成从理解到交付的过程。
              </p>
              <div className={styles.steps}>
                <div>
                  <b>1</b>
                  <span>
                    <strong>理解任务与上下文</strong>
                    读取当前对话、团队知识和已授权的工具。
                  </span>
                </div>
                <div>
                  <b>2</b>
                  <span>
                    <strong>组织专家与执行步骤</strong>
                    选择合适的智能体，拆分工作并持续反馈进度。
                  </span>
                </div>
                <div>
                  <b>3</b>
                  <span>
                    <strong>汇总结果并沉淀复用</strong>
                    输出可查看的结果，保留后续协作所需的上下文。
                  </span>
                </div>
              </div>
            </div>
            <div className={styles.flow}>
              <strong>任务协作流程</strong>
              <div>
                <span>
                  提出目标<small>一句话描述任务</small>
                </span>
                <ArrowRight />
                <span>
                  智能体协作<small>分工调用资源</small>
                </span>
              </div>
              <div>
                <span>
                  连接知识<small>读取工作空间</small>
                </span>
                <ArrowRight />
                <span>
                  交付结果<small>生成并继续跟进</small>
                </span>
              </div>
            </div>
          </div>
        </section>

        <section className={styles.workspace}>
          <div className={styles.container + " " + styles.workspaceGrid}>
            <div>
              <span className={styles.eyebrow}>
                <i />
                网页端直接使用
              </span>
              <h2>登录即用，打开你的智能体工作空间</h2>
              <p>
                在浏览器中完成对话、任务协作和知识调用。登录同一账号，网页端与桌面端保持一致。
              </p>
              <button
                className={styles.primary}
                onClick={() => navigate("/login")}
              >
                进入工作空间 <ArrowRight size={16} />
              </button>
            </div>
            <div className={styles.preview}>
              <div className={styles.previewTop}>
                <i />
                <i />
                <i />
              </div>
              <div className={styles.previewBody}>
                <aside>
                  <span>工作空间</span>
                  <span>我的专家</span>
                  <span>技能包市场</span>
                  <span>设置</span>
                </aside>
                <div>
                  <p>你好，我是鼎呱呱。今天想先处理什么任务？</p>
                  <p className={styles.userBubble}>
                    整理本周项目进展并生成一份汇报。
                  </p>
                  <p>好的，我正在连接你的项目知识库和团队协作空间。</p>
                </div>
              </div>
            </div>
          </div>
        </section>

        <section className={styles.download} id="download">
          <div className={styles.container}>
            <div className={styles.downloadBox}>
              <div>
                <span className={styles.darkEyebrow}>
                  <i />
                  桌面端
                </span>
                <h2>把鼎呱呱带在身边</h2>
                <p>下载桌面应用，获得更专注、更顺手的工作体验。</p>
              </div>
              <div className={styles.platforms}>
                <a
                  href={DOWNLOAD_URLS.windows}
                  target="_blank"
                  rel="noreferrer"
                >
                  <span className={styles.platformIcon}>⊞</span>
                  <span>
                    <strong>Windows</strong>
                    <small>Windows 10 / 11 · x64</small>
                  </span>
                  <ExternalLink size={15} />
                </a>
                <a href={DOWNLOAD_URLS.macos} target="_blank" rel="noreferrer">
                  <span className={styles.platformIcon + " " + styles.apple}>
                    ●
                  </span>
                  <span>
                    <strong>macOS · Apple 芯片</strong>
                    <small>适用于 M 系列 Mac</small>
                  </span>
                  <ExternalLink size={15} />
                </a>
              </div>
            </div>
          </div>
        </section>
      </main>
      <footer className={styles.footer} id="help">
        <div className={styles.container}>
          <div>
            <a className={styles.brand} href="#top">
              <img src={mark} alt="" />
              鼎呱呱
            </a>
            <p>让智能体，成为你的得力伙伴</p>
          </div>
          <span>帮助中心 · 服务条款 · 隐私政策</span>
        </div>
      </footer>
    </div>
  );
}
