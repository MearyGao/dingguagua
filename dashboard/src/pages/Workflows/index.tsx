import "@flowgram.ai/free-layout-editor/index.css";
import {
  FreeLayoutEditor,
  InteractiveType,
  WorkflowNodeRenderer,
  useNodeRender,
  usePlaygroundTools,
  type FreeLayoutPluginContext,
  type WorkflowNodeRegistry,
} from "@flowgram.ai/free-layout-editor";
import {
  Alert,
  App,
  Button,
  Card,
  Empty,
  Form,
  Input,
  InputNumber,
  List,
  Modal,
  Segmented,
  Select,
  Space,
  Spin,
  Switch,
  Table,
  Tabs,
  Tag,
  Tooltip,
  Typography,
  message,
} from "antd";
import {
  Bot,
  ChevronLeft,
  ChevronRight,
  CircleCheck,
  ClipboardCheck,
  Copy,
  FilePenLine,
  FilePlus2,
  GitBranch,
  History,
  Layers3,
  Play,
  Redo2,
  RefreshCw,
  ScanSearch,
  Save,
  ShieldCheck,
  Undo2,
  Trash2,
  Workflow as WorkflowIcon,
  Wrench,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import {
  Fragment,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { brandMascot, useBranding } from "../../context/branding";
import { useCurrentUser } from "../../hooks/useCurrentUser";
import { canAccessKeys } from "../../utils/permissions";
import { useServerTimezone } from "../../hooks/useServerTimezone";
import { formatServerDateTime } from "../../utils/formatMessageTime";
import { publicUrl } from "../../utils/publicUrl";
import {
  workflowsApi,
  nodeTypes,
  ruleOperators,
  runStatuses,
  type RunStatus,
  type Data,
  type NodeType,
  type WorkflowDefinition,
  type WorkflowEdge,
  type WorkflowGraph,
  type WorkflowIssue,
  type WorkflowNode,
  type WorkflowNodeRun,
  type WorkflowResources,
  type WorkflowRule,
  type WorkflowRun,
  type WorkflowRunDetail,
  type WorkflowTask,
  type WorkflowTool,
} from "../../api/modules/workflows";
import {
  createNode,
  emptyGraph,
  fromCanvasGraph,
  record,
  referencePaths,
  toCanvasGraph,
  toCanvasNode,
} from "./graph";
import styles from "./workflows.module.less";

const labels: Record<NodeType, string> = {
  start: "开始",
  agent: "智能体",
  tool: "业务工具",
  condition: "条件判断",
  approval: "人工审核",
  supplement: "补充与处理",
  end: "结束",
};
const icons: Record<NodeType, typeof Play> = {
  start: Play,
  agent: Bot,
  tool: Wrench,
  condition: GitBranch,
  approval: ClipboardCheck,
  supplement: FilePenLine,
  end: CircleCheck,
};
const colors: Record<NodeType, string> = {
  start: "#537c55",
  agent: "#476d9a",
  tool: "#916b42",
  condition: "#7b6d9b",
  approval: "#aa6d61",
  supplement: "#9a763c",
  end: "#537c55",
};
const categories = ["单据处理", "异常处理", "销售协同", "资料处理", "业务协同"];
const requestId = () =>
  "wf-" + Date.now() + "-" + Math.random().toString(36).slice(2);
function FlowNode() {
  const { node, data } = useNodeRender();
  const type = node.flowNodeType as NodeType;
  const Icon = icons[type] || WorkflowIcon;
  return (
    <WorkflowNodeRenderer
      node={node}
      className={styles.flowNode}
      portPrimaryColor={colors[type]}
    >
      <span className={styles.nodeIcon} style={{ color: colors[type] }}>
        <Icon size={17} />
      </span>
      <span className={styles.nodeCopy}>
        <strong>{String(data?.name || labels[type] || type)}</strong>
        <small>{summary(type, data?.config || {})}</small>
      </span>
    </WorkflowNodeRenderer>
  );
}
function CanvasControls({
  canvasRef,
  onUndo,
  onRedo,
}: {
  canvasRef: RefObject<HTMLElement>;
  onUndo: () => void;
  onRedo: () => void;
}) {
  const tools = usePlaygroundTools();
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let panning = false;
    let interactionBeforePan = tools.interactiveType;
    const handleWheel = (event: WheelEvent) => {
      event.preventDefault();
      event.stopImmediatePropagation();
      if (event.deltaY < 0) tools.zoomin();
      else if (event.deltaY > 0) tools.zoomout();
    };
    const startPan = (event: PointerEvent) => {
      if (event.button !== 0 || !(event.target instanceof Element)) return;
      if (
        event.target.closest(
          '[class*="canvasControls"], [class*="canvasContext"], [class*="canvasHint"], .gedit-flow-activity-node, .gedit-playground-scroll-right, .gedit-playground-scroll-bottom',
        )
      )
        return;
      interactionBeforePan = tools.interactiveType;
      panning = true;
      tools.setInteractiveType(InteractiveType.MOUSE);
    };
    const endPan = () => {
      if (!panning) return;
      panning = false;
      tools.setInteractiveType(interactionBeforePan);
    };
    canvas.addEventListener("wheel", handleWheel, {
      capture: true,
      passive: false,
    });
    canvas.addEventListener("pointerdown", startPan, true);
    window.addEventListener("pointerup", endPan);
    window.addEventListener("pointercancel", endPan);
    return () => {
      canvas.removeEventListener("wheel", handleWheel, true);
      canvas.removeEventListener("pointerdown", startPan, true);
      window.removeEventListener("pointerup", endPan);
      window.removeEventListener("pointercancel", endPan);
    };
  }, [canvasRef, tools]);
  return (
    <div className={styles.canvasControls}>
      <Tooltip title="撤销">
        <Button aria-label="撤销" icon={<Undo2 size={15} />} onClick={onUndo} />
      </Tooltip>
      <Tooltip title="重做">
        <Button aria-label="重做" icon={<Redo2 size={15} />} onClick={onRedo} />
      </Tooltip>
      <span className={styles.canvasDivider} />
      <Tooltip title="缩小画布">
        <Button
          aria-label="缩小画布"
          icon={<ZoomOut size={15} />}
          onClick={() => tools.zoomout()}
        />
      </Tooltip>
      <Tooltip title="放大画布">
        <Button
          aria-label="放大画布"
          icon={<ZoomIn size={15} />}
          onClick={() => tools.zoomin()}
        />
      </Tooltip>
      <span className={styles.canvasDivider} />
      <Tooltip title="适应画布">
        <Button
          aria-label="适应画布"
          icon={<ScanSearch size={15} />}
          onClick={() => void tools.fitView(true)}
        />
      </Tooltip>
    </div>
  );
}
function summary(type: NodeType, config: Data): string {
  if (type === "agent") return String(config.agent_id || "选择专家");
  if (type === "tool") return String(config.tool_name || "选择工具");
  if (type === "approval" || type === "supplement")
    return String(
      config.candidate_group_id || config.assignee_id || "配置处理人",
    );
  if (type === "end") return String(config.outcome || "success");
  return type === "condition"
    ? "按规则分支"
    : type === "start"
    ? "启动参数"
    : "流程入口";
}
function nodeRegistry(): WorkflowNodeRegistry[] {
  return nodeTypes.map(
    (type) =>
      ({
        type,
        meta: { defaultPorts: [{ type: "input" }, { type: "output" }] },
      }) as WorkflowNodeRegistry,
  );
}

export default function WorkflowsPage() {
  const { workflowId, runId } = useParams<{
    workflowId?: string;
    runId?: string;
  }>();
  const location = useLocation();
  const navigate = useNavigate();
  const timezone = useServerTimezone();
  const { message: feedback } = App.useApp();
  const currentUser = useCurrentUser();
  const canList = canAccessKeys(currentUser, [
    "workflows",
    "workflow_edit",
    "workflow_publish",
    "workflow_run",
  ]);
  const canReadRuns = canAccessKeys(currentUser, [
    "workflow_run",
    "workflow_operate",
  ]);
  const canReadTasks = canAccessKeys(currentUser, ["workflow_tasks"]);
  const canEdit = canAccessKeys(currentUser, ["workflow_edit"]);
  const canRun = canAccessKeys(currentUser, ["workflow_run"]);
  const active = location.pathname.endsWith("/tasks")
    ? "tasks"
    : location.pathname.endsWith("/runs")
    ? "runs"
    : "mine";
  const availableTabs = useMemo(
    () => [
      ...(canList ? [{ key: "mine", label: "我的工作流" }] : []),
      ...(canReadRuns ? [{ key: "runs", label: "执行记录" }] : []),
      ...(canReadTasks ? [{ key: "tasks", label: "我的待办" }] : []),
    ],
    [canList, canReadRuns, canReadTasks],
  );
  useEffect(() => {
    if (availableTabs.some((tab) => tab.key === active)) return;
    const next = availableTabs[0]?.key;
    if (next)
      navigate(next === "mine" ? "/workflows" : "/workflows/" + next, {
        replace: true,
      });
  }, [active, availableTabs, navigate]);
  if (runId) return <RunDetail key={runId} id={runId} timezone={timezone} />;
  if (workflowId && workflowId !== "runs" && workflowId !== "tasks")
    return (
      <Editor
        key={workflowId}
        id={workflowId}
        onBack={() => navigate("/workflows")}
      />
    );
  const createWorkflow = async () => {
    try {
      const item = await workflowsApi.create({
        name: "未命名工作流",
        description: "",
        category: "单据处理",
        graph: emptyGraph,
      });
      navigate("/workflows/" + item.workflow_id);
    } catch (error) {
      feedback.error(error instanceof Error ? error.message : "创建失败");
    }
  };
  return (
    <div className={[styles.page, styles.tabsPage].join(" ")}>
      <Tabs
        activeKey={active}
        className={active === "mine" ? styles.tabsWithActions : undefined}
        tabBarExtraContent={
          active === "mine" && canEdit ? (
            <Space className={styles.tabActions} wrap>
              <Button
                icon={<Layers3 size={15} />}
                onClick={() => feedback.info("模板创建正在接入")}
              >
                从模板创建
              </Button>
              <Button
                type="primary"
                icon={<FilePlus2 size={15} />}
                onClick={createWorkflow}
              >
                新建工作流
              </Button>
            </Space>
          ) : null
        }
        onChange={(key) =>
          navigate(key === "mine" ? "/workflows" : "/workflows/" + key)
        }
        items={availableTabs}
      />
      {active === "runs" ? (
        <Runs timezone={timezone} />
      ) : active === "tasks" ? (
        <Tasks timezone={timezone} />
      ) : canList ? (
        <Definitions
          timezone={timezone}
          canRun={canRun}
          canReadRuns={canReadRuns}
          canReadTasks={canReadTasks}
          onOpen={(id) => navigate("/workflows/" + id)}
        />
      ) : null}
    </div>
  );
}

function Definitions({
  timezone,
  canRun,
  canReadRuns,
  canReadTasks,
  onOpen,
}: {
  timezone: string;
  canRun: boolean;
  canReadRuns: boolean;
  canReadTasks: boolean;
  onOpen: (id: string) => void;
}) {
  const { t } = useTranslation();
  const { modal, message: feedback } = App.useApp();
  const canEdit = canAccessKeys(useCurrentUser(), ["workflow_edit"]);
  const [items, setItems] = useState<WorkflowDefinition[]>([]);
  const [runs, setRuns] = useState<WorkflowRun[]>([]);
  const [pendingCount, setPendingCount] = useState(0);
  const [query, setQuery] = useState("");
  const [selectedStatus, setSelectedStatus] = useState<
    "all" | "published" | "draft" | "disabled"
  >("all");
  const [category, setCategory] = useState("全部分类");
  const [loading, setLoading] = useState(true);
  const load = useCallback(() => {
    setLoading(true);
    return Promise.all([
      workflowsApi.list(),
      canReadRuns ? workflowsApi.runs({ limit: 200 }) : Promise.resolve([]),
      canReadTasks ? workflowsApi.tasks("pending") : Promise.resolve([]),
    ])
      .then(([definitions, recentRuns, tasks]) => {
        setItems(definitions);
        setRuns(recentRuns);
        setPendingCount(tasks.length);
      })
      .catch((error) =>
        feedback.error(error instanceof Error ? error.message : "列表加载失败"),
      )
      .finally(() => setLoading(false));
  }, [canReadRuns, canReadTasks, feedback]);
  useEffect(() => {
    void load();
  }, [load]);
  const counts = {
    all: items.filter((item) => !item.archived).length,
    published: items.filter(
      (item) =>
        Boolean(item.published_version) && item.enabled && !item.archived,
    ).length,
    draft: items.filter((item) => !item.published_version && !item.archived)
      .length,
    disabled: items.filter(
      (item) =>
        Boolean(item.published_version) && !item.enabled && !item.archived,
    ).length,
  };
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: timezone }).format(
    new Date(),
  );
  const todayRuns = runs.filter(
    (run) =>
      new Intl.DateTimeFormat("en-CA", { timeZone: timezone }).format(
        new Date(run.created_at * 1000),
      ) === today,
  ).length;
  const settledRuns = runs.filter((run) =>
    ["completed", "failed", "cancelled"].includes(run.status),
  ).length;
  const successRate = settledRuns
    ? Math.round(
        (runs.filter((run) => run.status === "completed").length /
          settledRuns) *
          1000,
      ) / 10
    : 0;
  const visible = items.filter((item) => {
    const matchesStatus =
      selectedStatus === "all"
        ? !item.archived
        : selectedStatus === "published"
        ? Boolean(item.published_version) && item.enabled && !item.archived
        : selectedStatus === "draft"
        ? !item.published_version && !item.archived
        : Boolean(item.published_version) && !item.enabled && !item.archived;
    return (
      matchesStatus &&
      (category === "全部分类" || item.category === category) &&
      (item.name + " " + item.workflow_id + " " + item.description)
        .toLowerCase()
        .includes(query.toLowerCase())
    );
  });
  const confirmRemoval = (item: WorkflowDefinition) => {
    const archive = Boolean(item.published_version || item.has_runs);
    modal.confirm({
      title: t(archive ? "workflows.archiveTitle" : "workflows.deleteTitle", {
        name: item.name,
      }),
      content: t(
        archive
          ? "workflows.archiveDescription"
          : "workflows.deleteDescription",
      ),
      okText: t(archive ? "workflows.archive" : "common.delete"),
      okType: "danger",
      cancelText: t("common.cancel"),
      onOk: async () => {
        try {
          if (archive)
            await workflowsApi.patch(item.workflow_id, {
              archived: true,
              enabled: false,
            });
          else await workflowsApi.remove(item.workflow_id);
          setItems((current) =>
            current.filter((entry) => entry.workflow_id !== item.workflow_id),
          );
          feedback.success(
            t(archive ? "workflows.archived" : "workflows.deleted"),
          );
        } catch (error) {
          feedback.error(
            error instanceof Error
              ? error.message
              : t("workflows.removeFailed"),
          );
          await load();
          throw error;
        }
      },
    });
  };
  const createCopy = async (item: WorkflowDefinition) => {
    try {
      await workflowsApi.copy(item.workflow_id);
      feedback.success("已复制为新草稿");
      await load();
    } catch (error) {
      feedback.error(error instanceof Error ? error.message : "复制失败");
    }
  };
  const setEnabled = async (item: WorkflowDefinition, enabled: boolean) => {
    try {
      await workflowsApi.patch(item.workflow_id, { enabled });
      await load();
    } catch (error) {
      feedback.error(error instanceof Error ? error.message : "操作失败");
    }
  };
  return (
    <div className={styles.listPage}>
      <section className={styles.stats}>
        <StatCard
          label="工作流总数"
          value={String(counts.all)}
          icon={<WorkflowIcon size={18} />}
          tone="green"
        />
        <StatCard
          label="今日执行"
          value={String(todayRuns)}
          note={
            runs.length ? "最近 " + runs.length + " 次执行" : "等待首次执行"
          }
          icon={<Play size={17} />}
          tone="green"
        />
        <StatCard
          label="待我处理"
          value={String(pendingCount)}
          note="需要人工确认"
          icon={<ClipboardCheck size={18} />}
          tone="amber"
        />
        <StatCard
          label="执行成功率"
          value={successRate + "%"}
          note="最近已完成的执行"
          icon={<CircleCheck size={18} />}
          tone="blue"
        />
      </section>
      <div className={styles.listToolbar}>
        <div
          className={styles.statusFilters}
          role="tablist"
          aria-label="工作流状态"
        >
          {(["all", "published", "draft", "disabled"] as const).map(
            (status) => (
              <button
                key={status}
                type="button"
                role="tab"
                aria-selected={selectedStatus === status}
                className={selectedStatus === status ? styles.activeFilter : ""}
                onClick={() => setSelectedStatus(status)}
              >
                {
                  {
                    all: "全部工作流",
                    published: "已发布",
                    draft: "草稿",
                    disabled: "已停用",
                  }[status]
                }
                <span className={styles.filterCount}>{counts[status]}</span>
              </button>
            ),
          )}
        </div>
        <div className={styles.filtersRight}>
          <Input.Search
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="搜索工作流名称或编号"
          />
          <Select
            aria-label="流程分类"
            value={category}
            options={["全部分类", ...categories].map((value) => ({
              value,
              label: value,
            }))}
            onChange={setCategory}
          />
        </div>
      </div>
      {loading ? (
        <div className={styles.loadingState}>
          <Spin />
        </div>
      ) : (
        <>
          <div className={styles.workflowGrid}>
            {visible.map((item) => (
              <WorkflowCard
                key={item.workflow_id}
                item={item}
                onOpen={onOpen}
                onCopy={() => void createCopy(item)}
                onRemove={() => confirmRemoval(item)}
                onEnabled={(enabled) => void setEnabled(item, enabled)}
                canEdit={canEdit}
                canRun={canRun}
              />
            ))}
            {!visible.length && (
              <Empty
                className={styles.emptyState}
                description="没有符合筛选条件的工作流"
              />
            )}
          </div>
          <div className={styles.listFootnote}>
            <span>{visible.length} 个工作流 · 仅显示有权限访问的流程</span>
            <span>
              {formatServerDateTime(Math.floor(Date.now() / 1000), timezone)} ·
              服务器时区
            </span>
          </div>
        </>
      )}
    </div>
  );
}

function StatCard({
  label,
  value,
  note,
  icon,
  tone,
}: {
  label: string;
  value: string;
  note?: string;
  icon: ReactNode;
  tone: "green" | "amber" | "blue";
}) {
  return (
    <Card className={styles.statCard} bordered>
      <div>
        <Typography.Text>{label}</Typography.Text>
        <div className={styles.statNumber}>
          {value}
          <small>{note}</small>
        </div>
      </div>
      <span className={[styles.statIcon, styles[tone]].join(" ")}>{icon}</span>
    </Card>
  );
}

function WorkflowCard({
  item,
  onOpen,
  onCopy,
  onRemove,
  onEnabled,
  canEdit,
  canRun,
}: {
  item: WorkflowDefinition;
  onOpen: (id: string) => void;
  onCopy: () => void;
  onRemove: () => void;
  onEnabled: (enabled: boolean) => void;
  canEdit: boolean;
  canRun: boolean;
}) {
  const status = item.archived
    ? "已归档"
    : item.published_version
    ? item.enabled
      ? "已发布"
      : "已停用"
    : "草稿";
  const tone =
    item.archived || !item.enabled
      ? "gray"
      : item.published_version
      ? "green"
      : "amber";
  const steps = item.graph.nodes
    .filter((node) => node.type !== "start" && node.type !== "end")
    .slice(0, 4);
  const stepNodes = steps.length ? steps : item.graph.nodes.slice(0, 4);
  return (
    <Card
      className={styles.workflowCard}
      hoverable
      onClick={() => onOpen(item.workflow_id)}
    >
      <div className={styles.cardHeader}>
        <span className={[styles.cardIcon, styles[tone]].join(" ")}>
          <WorkflowIcon size={22} />
        </span>
        <div className={styles.cardHeading}>
          <div className={styles.cardTitleRow}>
            <button
              type="button"
              onClick={(event) => {
                event.stopPropagation();
                onOpen(item.workflow_id);
              }}
            >
              {item.name}
            </button>
            <span className={[styles.statusPill, styles[tone]].join(" ")}>
              {status}
            </span>
          </div>
          <code className={styles.cardId}>{item.workflow_id}</code>
        </div>
        {canEdit && Boolean(item.published_version) && !item.archived && (
          <Switch
            size="small"
            checked={item.enabled}
            aria-label={item.enabled ? "停用工作流" : "启用工作流"}
            onClick={(_, event) => event.stopPropagation()}
            onChange={(enabled) => onEnabled(enabled)}
          />
        )}
      </div>
      <Typography.Paragraph
        className={styles.cardDescription}
        ellipsis={{ rows: 2 }}
      >
        {item.description || "暂无工作流说明"}
      </Typography.Paragraph>
      <div className={styles.miniFlow}>
        {stepNodes.length ? (
          stepNodes.map((node, index) => {
            const Icon = icons[node.type];
            return (
              <Fragment key={node.id}>
                {index > 0 && <span className={styles.miniFlowLine} />}
                <span className={styles.miniFlowItem}>
                  <i>
                    <Icon size={13} />
                  </i>
                  <span title={node.name}>{node.name}</span>
                </span>
              </Fragment>
            );
          })
        ) : (
          <Typography.Text type="secondary">尚未配置节点</Typography.Text>
        )}
      </div>
      <div className={styles.cardMeta}>
        <span>
          当前版本{" "}
          {item.published_version
            ? "v" + item.published_version
            : "草稿 · 修订 " + item.revision}
        </span>
        <span>{item.has_runs ? "已有执行记录" : "尚无执行记录"}</span>
      </div>
      <footer className={styles.cardFooter}>
        <span className={styles.categoryTag}>{item.category || "未分类"}</span>
        <div
          className={styles.cardActions}
          onClick={(event) => event.stopPropagation()}
        >
          {canEdit && (
            <>
              <Button type="text" icon={<Copy size={13} />} onClick={onCopy}>
                复制
              </Button>
              <Button
                type="text"
                icon={<FilePenLine size={13} />}
                onClick={() => onOpen(item.workflow_id)}
              >
                编排
              </Button>
            </>
          )}
          {canRun && (
            <Button
              type="text"
              className={styles.runAction}
              icon={<Play size={13} />}
              disabled={!item.enabled || !item.published_version}
              onClick={() => onOpen(item.workflow_id)}
            >
              试运行
            </Button>
          )}
          {canEdit && (
            <Button
              type="text"
              danger
              icon={<Trash2 size={13} />}
              onClick={onRemove}
            >
              {item.published_version || item.has_runs ? "归档" : "删除"}
            </Button>
          )}
        </div>
      </footer>
    </Card>
  );
}

function Editor({ id, onBack }: { id: string; onBack: () => void }) {
  const navigate = useNavigate();
  const { t } = useTranslation();
  const user = useCurrentUser();
  const canEdit = canAccessKeys(user, ["workflow_edit"]);
  const canPublish = canAccessKeys(user, ["workflow_publish"]);
  const canRun = canAccessKeys(user, ["workflow_run"]);
  const selectionSubscription = useRef<{ dispose: () => void }>();
  useEffect(() => () => selectionSubscription.current?.dispose(), []);
  const [item, setItem] = useState<WorkflowDefinition>();
  const [graph, setGraph] = useState<WorkflowGraph>(emptyGraph);
  const [selected, setSelected] = useState<string>();
  const [issues, setIssues] = useState<WorkflowIssue[]>([]);
  const [run, setRun] = useState(false);
  const [runTest, setRunTest] = useState(true);
  const [publish, setPublish] = useState(false);
  const [versionsOpen, setVersionsOpen] = useState(false);
  const context = useRef<FreeLayoutPluginContext>();
  const canvasRef = useRef<HTMLElement>(null);
  const [resources, setResources] = useState<WorkflowResources>();
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    const abort = new AbortController();
    void Promise.all([
      workflowsApi.get(id, abort.signal),
      canEdit
        ? workflowsApi.resources(abort.signal)
        : Promise.resolve(undefined),
    ])
      .then(([next, data]) => {
        setItem(next);
        setGraph(fromCanvasGraph(toCanvasGraph(next.graph)));
        if (data) setResources(data);
      })
      .catch((e) => message.error(e instanceof Error ? e.message : "加载失败"));
    return () => abort.abort();
  }, [canEdit, id]);
  if (!item) return <Spin />;
  if (!canEdit) {
    return (
      <ReadOnlyWorkflow
        item={item}
        canPublish={canPublish}
        canRun={canRun}
        onBack={onBack}
        onRun={(runId) => navigate("/workflows/runs/" + runId)}
      />
    );
  }
  const saveDraft = async () => {
    const next = await workflowsApi.save(id, {
      name: item.name,
      description: item.description,
      category: item.category,
      graph,
      revision: item.revision,
    });
    setItem(next);
    return next;
  };
  const save = async (openTest = false) => {
    setSaving(true);
    try {
      await saveDraft();
      if (openTest) {
        setRunTest(true);
        setRun(true);
      } else message.success("草稿已保存");
    } catch (e) {
      message.error(e instanceof Error ? e.message : "保存失败");
    } finally {
      setSaving(false);
    }
  };
  const changeNode = (next: WorkflowNode) => {
    context.current?.document
      .getNode(next.id)
      ?.updateExtInfo(toCanvasNode(next).data, true);
    setGraph((current) => ({
      ...current,
      nodes: current.nodes.map((entry) =>
        entry.id === next.id ? next : entry,
      ),
    }));
  };
  const changeEdge = (next: WorkflowEdge) => {
    const { source, target, ...data } = next;
    const line = context.current?.document
      .getAllEdges()
      .find((entry) => entry.from?.id === source && entry.to?.id === target);
    if (line) line.lineData = data;
    setGraph((current) => ({
      ...current,
      edges: current.edges.map((edge) => (edge.id === next.id ? next : edge)),
    }));
  };
  const node = graph.nodes.find((entry) => entry.id === selected);
  const deleteNode = () => {
    const editor = context.current;
    const entity = editor?.document
      .getAllNodes()
      .find((entry) => entry.id === selected);
    if (!editor || !entity || !editor.document.canRemove(entity)) return;
    editor.operation.deleteNode(entity);
    editor.document.selectServices.clear();
    setGraph(fromCanvasGraph(editor.document.toJSON()));
  };
  const addNode = (type: NodeType) => {
    const editor = context.current;
    if (!editor) return;
    const created = createNode(type, labels[type]);
    const offset = graph.nodes.length;
    created.position = { x: 80 + offset * 34, y: 100 + offset * 22 };
    const entity = editor.document.createWorkflowNode(toCanvasNode(created));
    editor.document.selectServices.selectNode(entity);
    setGraph(fromCanvasGraph(editor.document.toJSON()));
  };
  const outputRows = (
    entry: WorkflowNode,
  ): Array<{ name: string; path: string; type: string }> => {
    if (entry.type === "start")
      return [{ name: "输入参数", path: "input", type: "对象" }];
    if (entry.type === "agent")
      return Object.entries(
        record(record(entry.config.output_schema).properties),
      ).map(([name, schema]) => ({
        name,
        path: "nodes." + entry.id + ".output." + name,
        type: String(record(schema).type || "任意"),
      }));
    if (entry.type === "tool")
      return [
        {
          name: "工具返回值",
          path: "nodes." + entry.id + ".output",
          type: "对象",
        },
      ];
    if (entry.type === "approval")
      return ["action", "comment", "document_id", "document_version"].map(
        (name) => ({
          name,
          path: "nodes." + entry.id + ".output." + name,
          type: "值",
        }),
      );
    if (entry.type === "supplement")
      return (
        Array.isArray(entry.config.fields)
          ? (entry.config.fields as Data[])
          : []
      ).map((field) => ({
        name: String(field.name),
        path: "nodes." + entry.id + ".output.data." + String(field.name),
        type: String(field.type || "值"),
      }));
    if (entry.type === "condition")
      return [
        {
          name: "命中连线",
          path: "nodes." + entry.id + ".output.edge_id",
          type: "文本",
        },
      ];
    return [
      { name: "结束结果", path: "nodes." + entry.id + ".output", type: "对象" },
    ];
  };
  return (
    <div className={styles.editorPage}>
      <header className={styles.editorToolbar}>
        <div className={styles.editorHeading}>
          <Button
            className={styles.backButton}
            type="default"
            aria-label="返回工作流列表"
            icon={<WorkflowIcon size={15} />}
            onClick={onBack}
          />
          <div className={styles.editorIdentity}>
            <Input
              className={styles.editorName}
              aria-label="工作流名称"
              value={item.name}
              onChange={(e) => setItem({ ...item, name: e.target.value })}
            />
            <Typography.Text className={styles.editorMeta}>
              {item.workflow_id} · v{item.published_version || "未发布"} ·{" "}
              {saving ? "保存中" : "编辑草稿"}
            </Typography.Text>
          </div>
          <Tag color="gold">草稿</Tag>
        </div>
        <Space className={styles.editorActions}>
          {(canEdit || canPublish) && (
            <Button
              icon={<History size={15} />}
              onClick={() => setVersionsOpen(true)}
            >
              版本
            </Button>
          )}
          <Button
            style={{ display: canEdit ? undefined : "none" }}
            icon={<ShieldCheck size={15} />}
            onClick={async () => {
              const result = await workflowsApi.validate(id, graph);
              setIssues(result.issues);
              message[result.valid ? "success" : "error"](
                result.valid ? "校验通过" : "存在校验问题",
              );
            }}
          >
            校验
          </Button>
          <Button
            style={{ display: canEdit ? undefined : "none" }}
            loading={saving}
            icon={<Save size={15} />}
            onClick={() => void save()}
          >
            保存草稿
          </Button>
          <Button
            style={{ display: canEdit ? undefined : "none" }}
            icon={<Play size={15} />}
            disabled={saving}
            onClick={() => void save(true)}
          >
            试运行
          </Button>
          <Button
            style={{ display: canRun ? undefined : "none" }}
            disabled={!item.published_version || !item.enabled}
            onClick={() => {
              setRunTest(false);
              setRun(true);
            }}
          >
            启动
          </Button>
          <Button
            type="primary"
            style={{ display: canPublish ? undefined : "none" }}
            onClick={() => setPublish(true)}
          >
            发布
          </Button>
        </Space>
      </header>
      <div className={styles.editorBody}>
        <aside className={styles.palette}>
          <div className={styles.libraryHeading}>
            <Typography.Text strong>节点库</Typography.Text>
            <Typography.Text type="secondary">拖拽到画布</Typography.Text>
          </div>
          <Typography.Text className={styles.libraryGroup}>
            流程控制
          </Typography.Text>
          {(["start", "condition", "end"] as NodeType[]).map((type) => {
            const Icon = icons[type];
            return (
              <Button
                key={type}
                className={styles.paletteItem}
                onClick={() => addNode(type)}
              >
                <Icon size={16} color={colors[type]} />
                {labels[type]}
              </Button>
            );
          })}
          <Typography.Text className={styles.libraryGroup}>
            智能与业务
          </Typography.Text>
          {(["agent", "tool"] as NodeType[]).map((type) => {
            const Icon = icons[type];
            return (
              <Button
                key={type}
                className={styles.paletteItem}
                onClick={() => addNode(type)}
              >
                <Icon size={16} color={colors[type]} />
                {labels[type]}
              </Button>
            );
          })}
          <Typography.Text className={styles.libraryGroup}>
            人机协作
          </Typography.Text>
          {(["approval", "supplement"] as NodeType[]).map((type) => {
            const Icon = icons[type];
            return (
              <Button
                key={type}
                className={styles.paletteItem}
                onClick={() => addNode(type)}
              >
                <Icon size={16} color={colors[type]} />
                {labels[type]}
              </Button>
            );
          })}
          <Typography.Text type="secondary" className={styles.paletteHint}>
            点击或拖入节点添加
            <br />
            点击端点建立连接
            <br />
            按住画布空白处拖动平移
          </Typography.Text>
        </aside>
        <main ref={canvasRef} className={styles.canvas}>
          <FreeLayoutEditor
            ref={(value) => {
              context.current = value || undefined;
            }}
            initialData={toCanvasGraph(graph)}
            nodeRegistries={nodeRegistry()}
            materials={{ renderDefaultNode: FlowNode }}
            onLoad={(ctx) => {
              const selection = ctx.document.selectServices;
              selectionSubscription.current?.dispose();
              selectionSubscription.current = selection.onSelectionChanged(() =>
                setSelected(selection.activatedNode?.id),
              );
              requestAnimationFrame(() => {
                void ctx.tools.fitView(true);
              });
            }}
            onContentChange={(ctx, event) => {
              setGraph(fromCanvasGraph(ctx.document.toJSON()));
              if (event.type === "DELETE_NODE") setIssues([]);
            }}
          >
            <div className={styles.canvasContext}>
              <i />
              {item.name} / 编排画布
            </div>
            <CanvasControls
              canvasRef={canvasRef}
              onUndo={() => context.current?.history.undo()}
              onRedo={() => context.current?.history.redo()}
            />
            <Typography.Text className={styles.canvasHint}>
              按住空白处拖动画布 · 拖动节点调整位置 · 滚轮缩放
            </Typography.Text>
          </FreeLayoutEditor>
        </main>
        <aside className={styles.inspector}>
          {node ? (
            <Inspector
              key={node.id}
              node={node}
              graph={graph}
              resources={resources}
              onChange={changeNode}
              onEdgeChange={changeEdge}
              onDelete={canEdit ? deleteNode : undefined}
              deleteLabel={t("workflows.deleteNode")}
              outputRows={outputRows(node)}
              onSave={() => void save()}
            />
          ) : (
            <div className={styles.inspectorEmpty}>
              <Empty
                image={Empty.PRESENTED_IMAGE_SIMPLE}
                description="选择画布中的节点"
              />
              <Typography.Text type="secondary">
                查看并编辑节点配置
              </Typography.Text>
            </div>
          )}
          {issues.map((issue, index) => (
            <Alert key={index} type="error" message={issue.message} />
          ))}
        </aside>
      </div>
      <footer className={styles.editorStatusbar}>
        <span>
          <WorkflowIcon size={12} />
          {graph.nodes.length} 个节点 · {graph.edges.length} 条连接 ·{" "}
          {saving ? "保存中" : "保存后发布新版本"}
        </span>
        <span>
          <ShieldCheck size={12} />
          写入超时先核对结果 · 退回后修订单据
        </span>
      </footer>
      {versionsOpen && (
        <VersionsModal id={id} onClose={() => setVersionsOpen(false)} />
      )}
      {run && (
        <RunModal
          item={item}
          test={runTest}
          onClose={() => setRun(false)}
          onStart={(runId) => navigate("/workflows/runs/" + runId)}
        />
      )}
      {publish && (
        <PublishModal
          item={item}
          graph={graph}
          onClose={() => setPublish(false)}
          saveDraft={saveDraft}
          onIssues={setIssues}
          onDone={setItem}
        />
      )}
    </div>
  );
}

function ReadOnlyWorkflow({
  item,
  canPublish,
  canRun,
  onBack,
  onRun,
}: {
  item: WorkflowDefinition;
  canPublish: boolean;
  canRun: boolean;
  onBack: () => void;
  onRun: (runId: string) => void;
}) {
  const { modal, message: feedback } = App.useApp();
  const [runOpen, setRunOpen] = useState(false);
  const [versionsOpen, setVersionsOpen] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const publishSavedDraft = () => {
    modal.confirm({
      title: "发布已保存的工作流草稿？",
      content: "当前账号没有编辑权限，只会发布现有草稿版本。",
      okText: "发布",
      cancelText: "取消",
      onOk: async () => {
        setPublishing(true);
        try {
          const version = await workflowsApi.publish(
            item.workflow_id,
            item.revision,
            "管理员发布保存的草稿",
          );
          feedback.success("已发布 v" + version.version);
        } catch (error) {
          feedback.error(error instanceof Error ? error.message : "发布失败");
          throw error;
        } finally {
          setPublishing(false);
        }
      },
    });
  };
  return (
    <div className={styles.editorPage}>
      <header className={styles.editorToolbar}>
        <div className={styles.editorHeading}>
          <Button
            className={styles.backButton}
            aria-label="返回工作流列表"
            icon={<WorkflowIcon size={15} />}
            onClick={onBack}
          />
          <div className={styles.editorIdentity}>
            <Typography.Title level={5} style={{ margin: 0 }}>
              {item.name}
            </Typography.Title>
            <Typography.Text className={styles.editorMeta}>
              {item.workflow_id} · v{item.published_version || "未发布"} ·
              只读查看
            </Typography.Text>
          </div>
          <Tag color={item.enabled ? "green" : "default"}>
            {item.enabled ? "已启用" : "未启用"}
          </Tag>
        </div>
        <Space className={styles.editorActions}>
          {canPublish && (
            <Button
              icon={<History size={15} />}
              onClick={() => setVersionsOpen(true)}
            >
              版本
            </Button>
          )}
          {canRun &&
            item.published_version != null &&
            item.published_version > 0 &&
            item.enabled && (
              <Button
                type="primary"
                icon={<Play size={15} />}
                onClick={() => setRunOpen(true)}
              >
                启动
              </Button>
            )}
          {canPublish && !item.archived && (
            <Button
              type="primary"
              loading={publishing}
              onClick={publishSavedDraft}
            >
              发布已保存草稿
            </Button>
          )}
        </Space>
      </header>
      <div className={styles.readOnlyOverview}>
        {item.description && (
          <Card size="small" title="流程说明">
            <Typography.Paragraph style={{ marginBottom: 0 }}>
              {item.description}
            </Typography.Paragraph>
          </Card>
        )}
        <Card
          size="small"
          title="流程节点"
          extra={
            item.graph.nodes.length +
            " 个节点 · " +
            item.graph.edges.length +
            " 条连接"
          }
        >
          <List
            dataSource={item.graph.nodes}
            renderItem={(node, index) => (
              <List.Item>
                <List.Item.Meta
                  avatar={<Tag>{index + 1}</Tag>}
                  title={
                    <Space>
                      <strong>{node.name}</strong>
                      <Tag>{labels[node.type]}</Tag>
                    </Space>
                  }
                  description={
                    node.type === "agent"
                      ? "执行专家：" + String(node.config.agent_id || "未配置")
                      : node.type === "tool"
                      ? "业务工具：" + String(node.config.tool_name || "未配置")
                      : node.type === "approval" || node.type === "supplement"
                      ? "人机协作节点"
                      : "流程控制节点"
                  }
                />
              </List.Item>
            )}
          />
          <Alert
            type="info"
            showIcon
            message="当前账号可以查看工作流概要，编辑权限由管理员在用户角色中分配。"
          />
        </Card>
      </div>
      {versionsOpen && (
        <VersionsModal
          id={item.workflow_id}
          onClose={() => setVersionsOpen(false)}
        />
      )}
      {runOpen && (
        <RunModal
          item={item}
          test={false}
          onClose={() => setRunOpen(false)}
          onStart={onRun}
        />
      )}
    </div>
  );
}

function Inspector({
  node,
  graph,
  resources,
  onChange,
  onEdgeChange,
  onDelete,
  deleteLabel,
  outputRows,
  onSave,
}: {
  node: WorkflowNode;
  graph: WorkflowGraph;
  resources?: WorkflowResources;
  onChange: (node: WorkflowNode) => void;
  onEdgeChange: (edge: WorkflowEdge) => void;
  onDelete?: () => void;
  deleteLabel: string;
  outputRows: Array<{ name: string; path: string; type: string }>;
  onSave: () => void;
}) {
  const [json, setJson] = useState<string>();
  const [tab, setTab] = useState<"config" | "output">("config");
  const setConfig = (patch: Data) =>
    onChange({ ...node, config: { ...node.config, ...patch } });
  const agents = resources?.agents || [];
  const users = resources?.users || [];
  const groups = resources?.groups || [];
  const refs = referencePaths(graph, node.id);
  const [toolOptions, setToolOptions] = useState<WorkflowTool[]>([]);
  useEffect(() => {
    if (!node.config.agent_id || !node.config.server_name) {
      setToolOptions([]);
      return;
    }
    void workflowsApi
      .tools(String(node.config.agent_id), String(node.config.server_name))
      .then(setToolOptions)
      .catch(() => setToolOptions([]));
  }, [node.config.agent_id, node.config.server_name]);
  return (
    <div className={styles.inspectorContent}>
      <div className={styles.inspectorHeader}>
        <Typography.Title level={5}>{labels[node.type]}配置</Typography.Title>
      </div>
      <div className={styles.inspectorTabs} role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={tab === "config"}
          onClick={() => setTab("config")}
        >
          节点配置
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "output"}
          onClick={() => setTab("output")}
        >
          输出结构
        </button>
      </div>
      {tab === "config" ? (
        <div className={styles.inspectorForm}>
          <Form layout="vertical">
            <Form.Item label="节点名称">
              <Input
                value={node.name}
                onChange={(e) => onChange({ ...node, name: e.target.value })}
              />
            </Form.Item>
            {node.type === "start" || node.type === "supplement" ? (
              <FieldEditor
                value={node.config.fields}
                onChange={(fields) => setConfig({ fields })}
              />
            ) : null}
            {node.type === "agent" ? (
              <>
                <Form.Item label="执行专家">
                  <Select
                    showSearch
                    value={String(node.config.agent_id || "")}
                    options={agents.map((agent) => ({
                      value: agent.agent_id,
                      label: agent.name,
                    }))}
                    onChange={(agent_id) => setConfig({ agent_id })}
                    notFoundContent="暂无可用专家"
                  />
                </Form.Item>
                <Form.Item label="任务说明">
                  <Input.TextArea
                    rows={4}
                    value={String(node.config.prompt || "")}
                    onChange={(e) => setConfig({ prompt: e.target.value })}
                  />
                </Form.Item>
                <Form.Item label="输入引用">
                  <Select
                    mode="tags"
                    value={Object.values(record(node.config.inputs)).flatMap(
                      (value) => {
                        const path =
                          typeof value === "string"
                            ? value
                            : record(value).$ref;
                        return typeof path === "string" ? [path] : [];
                      },
                    )}
                    options={refs.map((ref) => ({ value: ref, label: ref }))}
                    onChange={(values) =>
                      setConfig({
                        inputs: Object.fromEntries(
                          values.map((value) => [value, { $ref: value }]),
                        ),
                      })
                    }
                  />
                </Form.Item>
              </>
            ) : null}
            {node.type === "tool" ? (
              <>
                <Form.Item label="执行专家">
                  <Select
                    value={String(node.config.agent_id || "")}
                    options={agents.map((agent) => ({
                      value: agent.agent_id,
                      label: agent.name,
                    }))}
                    onChange={(agent_id) => setConfig({ agent_id })}
                  />
                </Form.Item>
                <Form.Item label="服务器">
                  <Select
                    value={String(node.config.server_name || "")}
                    options={(resources?.servers || []).map((server) => ({
                      value: server.name,
                      label: server.label,
                    }))}
                    onChange={(server_name) => setConfig({ server_name })}
                  />
                </Form.Item>
                <Form.Item label="工具名称">
                  <Select
                    showSearch
                    value={String(node.config.tool_name || "")}
                    options={toolOptions.map((tool) => ({
                      value: tool.name,
                      label: tool.name,
                      title: tool.description,
                    }))}
                    onChange={(tool_name) => setConfig({ tool_name })}
                    notFoundContent={
                      node.config.server_name
                        ? "暂无可用工具"
                        : "请先选择服务器"
                    }
                  />
                </Form.Item>
                <Form.Item label="操作类型">
                  <Select
                    value={String(node.config.operation || "read")}
                    options={[
                      { value: "read", label: "读取" },
                      { value: "write", label: "写入" },
                    ]}
                    onChange={(operation) => setConfig({ operation })}
                  />
                </Form.Item>
              </>
            ) : null}
            {node.type === "approval" || node.type === "supplement" ? (
              <>
                <Form.Item label="指定用户">
                  <Select
                    allowClear
                    value={node.config.assignee_id as number}
                    options={users.map((user) => ({
                      value: user.user_id,
                      label: user.display_name || user.username,
                    }))}
                    onChange={(assignee_id) =>
                      setConfig({ assignee_id, candidate_group_id: undefined })
                    }
                  />
                </Form.Item>
                <Form.Item label="候选组">
                  <Select
                    allowClear
                    value={String(node.config.candidate_group_id || "")}
                    options={groups.map((group) => ({
                      value: group.group_id,
                      label: group.name,
                    }))}
                    onChange={(candidate_group_id) =>
                      setConfig({ candidate_group_id, assignee_id: undefined })
                    }
                  />
                </Form.Item>
                {node.type === "supplement" && (
                  <Form.Item label="处理方式">
                    <Select
                      value={
                        node.config.mode === "revise" ? "revise" : "supplement"
                      }
                      options={[
                        { value: "supplement", label: "补充信息" },
                        { value: "revise", label: "修订单据" },
                      ]}
                      onChange={(mode) => setConfig({ mode })}
                    />
                  </Form.Item>
                )}
              </>
            ) : null}
            {node.type === "end" ? (
              <Form.Item label="结束结果">
                <Select
                  value={String(node.config.outcome || "success")}
                  options={[
                    { value: "success", label: "成功" },
                    { value: "rejected", label: "业务拒绝" },
                  ]}
                  onChange={(outcome) => setConfig({ outcome })}
                />
              </Form.Item>
            ) : null}
            {(node.type === "approval" || node.type === "condition") &&
              graph.edges
                .filter((edge) => edge.source === node.id)
                .map((edge) => (
                  <BranchEditor
                    key={edge.id}
                    edge={edge}
                    target={
                      graph.nodes.find((entry) => entry.id === edge.target)
                        ?.name || edge.target
                    }
                    type={node.type as "approval" | "condition"}
                    onChange={onEdgeChange}
                  />
                ))}
            <details className={styles.advancedConfig}>
              <summary>高级配置 JSON</summary>
              <Input.TextArea
                rows={6}
                value={json ?? JSON.stringify(node.config, null, 2)}
                onChange={(e) => setJson(e.target.value)}
                onBlur={() => {
                  if (json === undefined) return;
                  try {
                    onChange({ ...node, config: parseObject(json) });
                    setJson(undefined);
                  } catch (error) {
                    message.error((error as Error).message);
                  }
                }}
              />
            </details>
          </Form>
        </div>
      ) : (
        <div className={styles.inspectorForm}>
          <Typography.Paragraph type="secondary">
            此节点可供后续步骤引用的数据
          </Typography.Paragraph>
          {outputRows.length ? (
            outputRows.map((row) => (
              <div className={styles.outputRow} key={row.path}>
                <span>{row.name}</span>
                <code>{row.path}</code>
                <small>{row.type}</small>
              </div>
            ))
          ) : (
            <Empty
              image={Empty.PRESENTED_IMAGE_SIMPLE}
              description="暂无输出字段"
            />
          )}
        </div>
      )}
      <footer className={styles.inspectorFooter}>
        {onDelete && (
          <Button
            danger
            icon={<Trash2 size={14} />}
            aria-label={deleteLabel}
            onClick={onDelete}
          />
        )}
        <Button type="primary" icon={<Save size={14} />} onClick={onSave}>
          保存配置
        </Button>
      </footer>
    </div>
  );
}

function VersionsModal({ id, onClose }: { id: string; onClose: () => void }) {
  const timezone = useServerTimezone();
  const [versions, setVersions] = useState<
    import("../../api/modules/workflows").WorkflowVersion[]
  >([]);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    const abort = new AbortController();
    void workflowsApi
      .versions(id, abort.signal)
      .then(setVersions)
      .catch((error) =>
        message.error(error instanceof Error ? error.message : "版本加载失败"),
      )
      .finally(() => setLoading(false));
    return () => abort.abort();
  }, [id]);
  return (
    <Modal
      open
      title="工作流版本"
      onCancel={onClose}
      footer={<Button onClick={onClose}>关闭</Button>}
    >
      <Spin spinning={loading}>
        <List
          dataSource={versions}
          locale={{ emptyText: "暂无已发布版本" }}
          renderItem={(version) => (
            <List.Item>
              <List.Item.Meta
                title={
                  <Space>
                    <strong>v{version.version}</strong>
                    <Tag color="green">已发布</Tag>
                  </Space>
                }
                description={
                  <>
                    {version.note || "无变更说明"}
                    <br />
                    {formatServerDateTime(version.created_at, timezone)}
                  </>
                }
              />
            </List.Item>
          )}
        />
      </Spin>
    </Modal>
  );
}

function parseObject(json: string): Data {
  const value: unknown = JSON.parse(json);
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("请输入 JSON 对象");
  }
  return value as Data;
}

const emptyRule: WorkflowRule = { path: "", operator: "eq", value: null };
const ruleLabels: Record<WorkflowRule["operator"], string> = {
  eq: "等于",
  ne: "不等于",
  gt: "大于",
  gte: "大于等于",
  lt: "小于",
  lte: "小于等于",
  empty: "为空",
  not_empty: "非空",
  contains: "包含",
  exists: "存在",
};

function BranchEditor({
  edge,
  target,
  type,
  onChange,
}: {
  edge: WorkflowEdge;
  target: string;
  type: "approval" | "condition";
  onChange: (edge: WorkflowEdge) => void;
}) {
  const condition = edge.condition ?? { mode: "all", rules: [emptyRule] };
  return (
    <Form.Item label={"连线至 " + target}>
      {type === "approval" ? (
        <Select
          placeholder="选择处理结果"
          value={edge.action || undefined}
          options={[
            { value: "approve", label: "批准" },
            { value: "return", label: "退回" },
            { value: "reject", label: "拒绝" },
          ]}
          onChange={(action) => onChange({ ...edge, action })}
        />
      ) : (
        <Space direction="vertical" style={{ width: "100%" }}>
          <Switch
            checked={edge.is_default}
            checkedChildren="默认分支"
            unCheckedChildren="按规则判断"
            onChange={(is_default) =>
              onChange({
                ...edge,
                is_default,
                condition: is_default ? null : condition,
              })
            }
          />
          {!edge.is_default &&
            condition.rules.map((rule, index) => (
              <RuleEditor
                key={index}
                rule={rule}
                onChange={(next) =>
                  onChange({
                    ...edge,
                    condition: {
                      ...condition,
                      rules: condition.rules.map((entry, i) =>
                        i === index ? next : entry,
                      ),
                    },
                  })
                }
              />
            ))}
        </Space>
      )}
    </Form.Item>
  );
}

function RuleEditor({
  rule,
  onChange,
}: {
  rule: WorkflowRule;
  onChange: (rule: WorkflowRule) => void;
}) {
  return (
    <Space direction="vertical" style={{ width: "100%" }}>
      <Input
        aria-label="变量路径"
        placeholder="例如 input.amount"
        value={rule.path}
        onChange={(event) => onChange({ ...rule, path: event.target.value })}
      />
      <Select
        aria-label="比较方式"
        value={rule.operator}
        options={ruleOperators.map((value) => ({
          value,
          label: ruleLabels[value],
        }))}
        onChange={(operator) => onChange({ ...rule, operator })}
      />
      {!["exists", "empty", "not_empty"].includes(rule.operator) && (
        <Input
          key={JSON.stringify(rule.value)}
          aria-label="比较值"
          placeholder='JSON 值，例如 100 或 "通过"'
          defaultValue={JSON.stringify(rule.value)}
          onBlur={(event) => {
            const value = event.target.value.trim();
            if (value === JSON.stringify(rule.value)) return;
            try {
              onChange({ ...rule, value: JSON.parse(value) });
            } catch {
              message.error("比较值必须是有效的 JSON");
            }
          }}
        />
      )}
    </Space>
  );
}

function FieldEditor({
  value,
  onChange,
}: {
  value: unknown;
  onChange: (value: Data[]) => void;
}) {
  const fields = Array.isArray(value) ? (value as Data[]) : [];
  return (
    <Form.Item label="字段">
      <Space direction="vertical" style={{ width: "100%" }}>
        {fields.map((field, index) => (
          <Space key={index}>
            <Input
              placeholder="字段名"
              value={String(field.name || "")}
              onChange={(e) =>
                onChange(
                  fields.map((entry, itemIndex) =>
                    itemIndex === index
                      ? { ...entry, name: e.target.value }
                      : entry,
                  ),
                )
              }
            />
            <Input
              placeholder="显示名称"
              value={String(field.label || "")}
              onChange={(e) =>
                onChange(
                  fields.map((entry, itemIndex) =>
                    itemIndex === index
                      ? { ...entry, label: e.target.value }
                      : entry,
                  ),
                )
              }
            />
            <Button
              onClick={() =>
                onChange(fields.filter((_, itemIndex) => itemIndex !== index))
              }
            >
              移除
            </Button>
          </Space>
        ))}
        <Button
          onClick={() =>
            onChange([
              ...fields,
              { name: "field", label: "字段", type: "text", required: false },
            ])
          }
        >
          添加字段
        </Button>
      </Space>
    </Form.Item>
  );
}
function RunModal({
  item,
  onClose,
  test,
  onStart,
}: {
  item: WorkflowDefinition;
  onClose: () => void;
  test: boolean;
  onStart: (runId: string) => void;
}) {
  const [id] = useState(requestId);
  const [input, setInput] = useState("{}");
  const [loading, setLoading] = useState(false);
  return (
    <Modal
      open
      title={test ? "试运行工作流" : "启动工作流"}
      onCancel={onClose}
      footer={null}
    >
      <Typography.Paragraph type="secondary">
        请输入 JSON 对象。{test ? "使用已保存的草稿。" : "使用已发布的版本。"}
      </Typography.Paragraph>
      {test &&
        item.graph.nodes.some(
          (node) => node.type === "tool" && node.config.operation === "write",
        ) && (
          <Alert
            type="warning"
            showIcon
            message="此草稿包含写入节点，试运行会调用已配置的业务系统。"
          />
        )}
      <Input.TextArea
        rows={10}
        value={input}
        onChange={(e) => setInput(e.target.value)}
      />
      <Button
        type="primary"
        loading={loading}
        style={{ marginTop: 16 }}
        onClick={async () => {
          setLoading(true);
          try {
            const run = await workflowsApi.start(item.workflow_id, {
              request_id: id,
              input: parseObject(input),
              is_test: test,
              revision: test ? item.revision : undefined,
            });
            onStart(run.run_id);
          } catch (e) {
            message.error(e instanceof Error ? e.message : "启动失败");
          } finally {
            setLoading(false);
          }
        }}
      >
        提交
      </Button>
    </Modal>
  );
}
function PublishModal({
  item,
  graph,
  onClose,
  onDone,
  onIssues,
  saveDraft,
}: {
  item: WorkflowDefinition;
  graph: WorkflowGraph;
  onClose: () => void;
  onDone: (item: WorkflowDefinition) => void;
  onIssues: (issues: WorkflowIssue[]) => void;
  saveDraft: () => Promise<WorkflowDefinition>;
}) {
  const [note, setNote] = useState("");
  const [loading, setLoading] = useState(false);
  return (
    <Modal open title="发布工作流" onCancel={onClose} footer={null}>
      <Input.TextArea
        rows={4}
        placeholder="变更说明"
        value={note}
        onChange={(e) => setNote(e.target.value)}
      />
      <Button
        type="primary"
        style={{ marginTop: 16 }}
        loading={loading}
        onClick={async () => {
          setLoading(true);
          try {
            const check = await workflowsApi.validate(item.workflow_id, graph);
            onIssues(check.issues);
            if (!check.valid) {
              message.error("校验未通过");
              onClose();
              return;
            }
            const draft = await saveDraft();
            const version = await workflowsApi.publish(
              item.workflow_id,
              draft.revision,
              note,
            );
            onDone(await workflowsApi.get(item.workflow_id));
            message.success("已发布 v" + version.version);
            onClose();
          } catch (e) {
            message.error(e instanceof Error ? e.message : "发布失败");
          } finally {
            setLoading(false);
          }
        }}
      >
        确认发布
      </Button>
    </Modal>
  );
}

const runsPageSize = 10;

function RunStatusBadge({ status }: { status: string }) {
  const { t } = useTranslation();
  return (
    <span className={styles.runStatus} data-status={status}>
      {t("workflows.runs.statuses." + status, { defaultValue: status })}
    </span>
  );
}

function runDuration(
  seconds: number,
  t: ReturnType<typeof useTranslation>["t"],
) {
  const rounded = Math.max(0, Math.round(seconds));
  return rounded < 60
    ? t("workflows.runs.seconds", { seconds: rounded })
    : t("workflows.runs.minutes", {
        minutes: Math.floor(rounded / 60),
        seconds: rounded % 60,
      });
}

function Runs({ timezone }: { timezone: string }) {
  const { t } = useTranslation();
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState<RunStatus | "all">("all");
  const [page, setPage] = useState(1);
  const [rows, setRows] = useState<WorkflowRun[]>();
  const [loadError, setLoadError] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const [refreshing, setRefreshing] = useState(false);

  useEffect(() => {
    const abort = new AbortController();
    let loading = false;
    const load = async () => {
      if (loading) return;
      loading = true;
      try {
        const runs = await workflowsApi.runs(
          {
            status: status === "all" ? undefined : status,
            q: query,
            limit: runsPageSize + 1,
            offset: (page - 1) * runsPageSize,
          },
          abort.signal,
        );
        if (!abort.signal.aborted) {
          setRows(runs);
          setLoadError(false);
        }
      } catch {
        if (!abort.signal.aborted) setLoadError(true);
      } finally {
        loading = false;
        if (!abort.signal.aborted) setRefreshing(false);
      }
    };
    void load();
    const timer = window.setInterval(
      () => document.visibilityState === "visible" && void load(),
      8000,
    );
    return () => {
      abort.abort();
      window.clearInterval(timer);
    };
  }, [page, query, refresh, status]);

  const clearResults = () => {
    setRows(undefined);
    setLoadError(false);
  };
  const onSearch = (value: string) => {
    const next = value.trim();
    if (next === query) return;
    clearResults();
    setPage(1);
    setQuery(next);
  };
  const changePage = (next: number) => {
    clearResults();
    setPage(next);
  };
  const hasNext = (rows?.length ?? 0) > runsPageSize;
  const loading = !rows && !loadError;
  const statusLabel = (value: RunStatus) =>
    t("workflows.runs.statuses." + value);

  return (
    <section
      className={styles.recordsPage}
      aria-label={t("workflows.runs.title")}
    >
      <div className={styles.recordsToolbar}>
        <div className={styles.recordsFilters}>
          <Input.Search
            className={styles.recordsSearch}
            aria-label={t("workflows.runs.search")}
            placeholder={t("workflows.runs.search")}
            allowClear
            onSearch={onSearch}
          />
          <Select
            className={styles.recordsStatusFilter}
            aria-label={t("workflows.runs.filter")}
            value={status}
            options={[
              { value: "all", label: t("workflows.runs.allStatuses") },
              ...runStatuses.map((value) => ({
                value,
                label: statusLabel(value),
              })),
            ]}
            onChange={(next) => {
              if (next === status) return;
              clearResults();
              setPage(1);
              setStatus(next);
            }}
          />
        </div>
        <Button
          icon={<RefreshCw size={15} />}
          loading={refreshing}
          onClick={() => {
            setRefreshing(true);
            setRefresh((current) => current + 1);
          }}
        >
          {t("common.refresh")}
        </Button>
      </div>
      {loadError && (
        <Alert type="error" showIcon message={t("workflows.runs.loadFailed")} />
      )}
      <div className={styles.recordsPanel}>
        <Table<WorkflowRun>
          rowKey="run_id"
          size="small"
          scroll={{ x: 760 }}
          dataSource={rows?.slice(0, runsPageSize) ?? []}
          loading={loading}
          pagination={false}
          locale={{
            emptyText:
              loading || loadError ? null : (
                <Empty
                  image={Empty.PRESENTED_IMAGE_SIMPLE}
                  description={t(
                    query || status !== "all"
                      ? "workflows.runs.noMatches"
                      : "workflows.runs.empty",
                  )}
                />
              ),
          }}
          columns={[
            {
              title: t("workflows.runs.workflow"),
              dataIndex: "name",
              render: (_, run) => (
                <div className={styles.tablePrimary}>
                  <strong>{run.name}</strong>
                  <code>{run.run_id}</code>
                </div>
              ),
            },
            {
              title: t("workflows.runs.status"),
              dataIndex: "status",
              width: 104,
              render: (value: RunStatus) => <RunStatusBadge status={value} />,
            },
            {
              title: t("workflows.runs.trigger"),
              width: 132,
              render: (_, run) =>
                t(
                  run.is_test
                    ? "workflows.runs.testRun"
                    : "workflows.runs.formalRun",
                ),
            },
            {
              title: t("workflows.runs.startedAt"),
              dataIndex: "created_at",
              width: 164,
              render: (value: number) => (
                <span className={styles.runTime}>
                  {formatServerDateTime(value, timezone)}
                </span>
              ),
            },
            {
              title: t("workflows.runs.elapsed"),
              width: 120,
              render: (_, run) => (
                <span className={styles.runTime}>
                  {run.finished_at == null
                    ? statusLabel(run.status)
                    : runDuration(run.finished_at - run.created_at, t)}
                </span>
              ),
            },
            {
              title: t("workflows.runs.actions"),
              width: 112,
              render: (_, run) => (
                <Link
                  className={styles.runDetailsLink}
                  to={"/workflows/runs/" + run.run_id}
                >
                  {t("workflows.runs.details")}
                  <ChevronRight size={14} aria-hidden="true" />
                </Link>
              ),
            },
          ]}
        />
        {(page > 1 || hasNext) && (
          <nav
            className={styles.recordsPager}
            aria-label={t("workflows.runs.pagination")}
          >
            <Button
              size="small"
              icon={<ChevronLeft size={15} />}
              aria-label={t("workflows.runs.previous")}
              disabled={page === 1}
              onClick={() => changePage(page - 1)}
            />
            <span>{t("workflows.runs.page", { page })}</span>
            <Button
              size="small"
              icon={<ChevronRight size={15} />}
              aria-label={t("workflows.runs.next")}
              disabled={!hasNext}
              onClick={() => changePage(page + 1)}
            />
          </nav>
        )}
      </div>
    </section>
  );
}

function RunData({ value }: { value: unknown }) {
  return value == null ? (
    <Typography.Text type="secondary">—</Typography.Text>
  ) : (
    <pre className={styles.runPayload}>{JSON.stringify(value, null, 2)}</pre>
  );
}

function RunDetail({ id, timezone }: { id: string; timezone: string }) {
  const { t } = useTranslation();
  const { modal, message: feedback } = App.useApp();
  const [detail, setDetail] = useState<WorkflowRunDetail>();
  const [loadError, setLoadError] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const user = useCurrentUser();
  useEffect(() => {
    const abort = new AbortController();
    let loading = false;
    const load = async () => {
      if (loading) return;
      loading = true;
      try {
        const next = await workflowsApi.run(id, abort.signal);
        if (abort.signal.aborted) return;
        setDetail(next);
        setLoadError(false);
      } catch {
        if (!abort.signal.aborted) setLoadError(true);
      } finally {
        loading = false;
      }
    };
    void load();
    const timer = window.setInterval(
      () => document.visibilityState === "visible" && void load(),
      8000,
    );
    return () => {
      abort.abort();
      window.clearInterval(timer);
    };
  }, [id, refresh]);

  const reload = () => setRefresh((current) => current + 1);
  const operate = (action: "cancel" | "retry") =>
    modal.confirm({
      title: t("workflows.runDetail." + action + "Confirm"),
      onOk: async () => {
        try {
          await workflowsApi[action](id);
          reload();
        } catch (error) {
          feedback.error(
            error instanceof Error
              ? error.message
              : t("workflows.runDetail.operationFailed"),
          );
        }
      },
    });
  const canOperate =
    detail?.engine_definition_id === "python" &&
    canAccessKeys(user, ["workflow_operate"]);
  const empty = (key: string) => (
    <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={t(key)} />
  );
  const errorText = (error: string) =>
    t("apiErrors." + error, { defaultValue: error });

  return (
    <div className={[styles.page, styles.runDetailPage].join(" ")}>
      <Link className={styles.runDetailsLink} to="/workflows/runs">
        <ChevronLeft size={16} aria-hidden="true" />
        {t("workflows.runDetail.back")}
      </Link>
      {loadError && (
        <Alert
          showIcon
          type="error"
          message={t("workflows.runDetail.loadFailed")}
          action={
            <Button size="small" onClick={reload}>
              {t("common.retry")}
            </Button>
          }
        />
      )}
      {!detail && !loadError && (
        <div className={styles.loadingState}>
          <Spin />
        </div>
      )}
      {detail && (
        <>
          <header className={styles.runOverview}>
            <div className={styles.runOverviewHeading}>
              <div className={styles.runOverviewTitle}>
                <h1>{detail.name}</h1>
                <RunStatusBadge status={detail.status} />
              </div>
              {canOperate &&
                ["queued", "running", "waiting"].includes(detail.status) && (
                  <Button danger onClick={() => operate("cancel")}>
                    {t("workflows.runDetail.cancel")}
                  </Button>
                )}
              {canOperate &&
                detail.status === "failed" &&
                detail.error !== "WORKFLOW_RESULT_UNKNOWN" && (
                  <Button onClick={() => operate("retry")}>
                    {t("workflows.runDetail.retry")}
                  </Button>
                )}
            </div>
            <dl className={styles.runFacts}>
              <div>
                <dt>{t("workflows.runDetail.runId")}</dt>
                <dd>
                  <code>{detail.run_id}</code>
                </dd>
              </div>
              <div>
                <dt>{t("workflows.runs.startedAt")}</dt>
                <dd>{formatServerDateTime(detail.created_at, timezone)}</dd>
              </div>
              <div>
                <dt>{t("workflows.runDetail.duration")}</dt>
                <dd>
                  {detail.finished_at == null
                    ? "—"
                    : runDuration(detail.finished_at - detail.created_at, t)}
                </dd>
              </div>
              <div>
                <dt>{t("workflows.runs.trigger")}</dt>
                <dd>
                  {t(
                    detail.is_test
                      ? "workflows.runs.testRun"
                      : "workflows.runs.formalRun",
                  )}
                </dd>
              </div>
            </dl>
          </header>
          {detail.error && (
            <Alert showIcon type="error" message={errorText(detail.error)} />
          )}
          <Tabs
            items={[
              {
                key: "nodes",
                label: t("workflows.runDetail.nodes"),
                children: (
                  <div className={styles.recordsPanel}>
                    <Table<WorkflowNodeRun>
                      rowKey="node_run_id"
                      size="small"
                      pagination={false}
                      scroll={{ x: 640 }}
                      dataSource={detail.node_runs}
                      locale={{
                        emptyText: empty("workflows.runDetail.noNodes"),
                      }}
                      columns={[
                        {
                          title: t("workflows.runDetail.nodeName"),
                          render: (_, node) => {
                            const type = detail.graph.nodes.find(
                              (entry) => entry.id === node.node_id,
                            )?.type;
                            const Icon = type ? icons[type] : WorkflowIcon;
                            return (
                              <div className={styles.runNodeName}>
                                <span
                                  className={styles.taskTypeIcon}
                                  aria-hidden="true"
                                >
                                  <Icon size={16} />
                                </span>
                                <div className={styles.tablePrimary}>
                                  <strong>{node.node_name}</strong>
                                  {node.error && (
                                    <span className={styles.runNodeError}>
                                      {errorText(node.error)}
                                    </span>
                                  )}
                                </div>
                              </div>
                            );
                          },
                        },
                        {
                          title: t("workflows.runs.status"),
                          width: 128,
                          render: (_, node) => (
                            <RunStatusBadge
                              status={
                                node.status === "running" &&
                                detail.status === "waiting" &&
                                node.node_id === detail.current_node_id
                                  ? "waiting"
                                  : node.status
                              }
                            />
                          ),
                        },
                        {
                          title: t("workflows.runDetail.attempt"),
                          width: 80,
                          dataIndex: "attempt",
                        },
                        {
                          title: t("workflows.runs.startedAt"),
                          width: 175,
                          render: (_, node) => (
                            <span className={styles.runTime}>
                              {formatServerDateTime(node.created_at, timezone)}
                            </span>
                          ),
                        },
                      ]}
                    />
                  </div>
                ),
              },
              {
                key: "data",
                label: t("workflows.runDetail.data"),
                children: (
                  <div className={styles.runDataGrid}>
                    <section className={styles.runDataPanel}>
                      <h2>{t("workflows.runDetail.input")}</h2>
                      <RunData value={detail.input} />
                    </section>
                    <section className={styles.runDataPanel}>
                      <h2>{t("workflows.runDetail.output")}</h2>
                      <RunData value={detail.output} />
                    </section>
                  </div>
                ),
              },
              {
                key: "timeline",
                label: t("workflows.runDetail.timeline"),
                children: detail.timeline.length ? (
                  <ol className={styles.runTimeline}>
                    {detail.timeline.map((event) => (
                      <li key={event.event_id}>
                        <div className={styles.runEventHeading}>
                          <strong>
                            {t(
                              "workflows.runDetail.events." + event.event_type,
                              { defaultValue: event.event_type },
                            )}
                          </strong>
                          <time
                            className={styles.runTime}
                            dateTime={new Date(
                              event.created_at * 1000,
                            ).toISOString()}
                          >
                            {formatServerDateTime(event.created_at, timezone)}
                          </time>
                        </div>
                        {event.message && <p>{event.message}</p>}
                        {event.data != null && (
                          <details className={styles.taskData}>
                            <summary>
                              {t("workflows.runDetail.eventData")}
                            </summary>
                            <RunData value={event.data} />
                          </details>
                        )}
                      </li>
                    ))}
                  </ol>
                ) : (
                  empty("workflows.runDetail.noEvents")
                ),
              },
            ]}
          />
        </>
      )}
    </div>
  );
}

function Tasks({ timezone }: { timezone: string }) {
  const { t } = useTranslation();
  const { message: feedback } = App.useApp();
  const canViewRun = canAccessKeys(useCurrentUser(), [
    "workflow_run",
    "workflow_operate",
  ]);
  const mascot =
    brandMascot(useBranding()) ?? publicUrl("dingguagua-mascot.png");
  const [status, setStatus] = useState<"pending" | "processed">("pending");
  const [rows, setRows] = useState<WorkflowTask[]>();
  const [loadError, setLoadError] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const [selectedId, setSelectedId] = useState<string>();
  const [active, setActive] = useState<WorkflowTask>();
  const [claiming, setClaiming] = useState(false);
  useEffect(() => {
    const abort = new AbortController();
    let loading = false;
    const load = async () => {
      if (loading) return;
      loading = true;
      try {
        const tasks = await workflowsApi.tasks(status, abort.signal);
        if (abort.signal.aborted) return;
        setRows(tasks);
        setLoadError(false);
      } catch {
        if (!abort.signal.aborted) setLoadError(true);
      } finally {
        loading = false;
      }
    };
    void load();
    const timer = window.setInterval(
      () => document.visibilityState === "visible" && void load(),
      10000,
    );
    return () => {
      abort.abort();
      window.clearInterval(timer);
    };
  }, [status, refresh]);

  const selected = rows?.find((row) => row.task_id === selectedId) ?? rows?.[0];
  const selectStatus = (next: typeof status) => {
    if (next === status) return;
    setRows(undefined);
    setLoadError(false);
    setSelectedId(undefined);
    setStatus(next);
  };
  const reload = () => setRefresh((current) => current + 1);
  const claim = async (task: WorkflowTask) => {
    setClaiming(true);
    try {
      await workflowsApi.claim(task.task_id);
      reload();
      feedback.success(t("workflows.tasks.claimed"));
    } catch (error) {
      feedback.error(
        error instanceof Error
          ? error.message
          : t("workflows.tasks.claimFailed"),
      );
    } finally {
      setClaiming(false);
    }
  };

  return (
    <section
      className={styles.taskWorkspace}
      aria-label={t("workflows.tasks.title")}
    >
      <div className={styles.taskToolbar}>
        <Segmented
          aria-label={t("workflows.tasks.filter")}
          value={status}
          onChange={selectStatus}
          options={(["pending", "processed"] as const).map((value) => ({
            value,
            label: t("workflows.tasks." + value),
          }))}
        />
      </div>
      {loadError && (
        <Alert
          showIcon
          type="error"
          message={t("workflows.tasks.loadFailed")}
          action={
            <Button size="small" onClick={reload}>
              {t("common.retry")}
            </Button>
          }
        />
      )}
      {selected ? (
        <div className={styles.tasksLayout}>
          <ul
            className={styles.taskListPanel}
            aria-label={t("workflows.tasks.list")}
          >
            {rows?.map((task) => (
              <li key={task.task_id}>
                <button
                  type="button"
                  className={styles.taskRow}
                  aria-pressed={task.task_id === selected.task_id}
                  onClick={() => setSelectedId(task.task_id)}
                >
                  <span className={styles.taskTypeIcon} aria-hidden="true">
                    {task.type === "approval" ? (
                      <ClipboardCheck size={18} />
                    ) : (
                      <FilePenLine size={18} />
                    )}
                  </span>
                  <span className={styles.taskRowText}>
                    <strong>{task.node_name}</strong>
                    <span>{task.workflow_name}</span>
                    <span>
                      {formatServerDateTime(
                        task.completed_at ?? task.created_at,
                        timezone,
                      )}
                    </span>
                  </span>
                  <ChevronRight size={16} aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
          <article className={styles.taskDetailPanel}>
            <header className={styles.taskDetailHeader}>
              <Tag color={selected.type === "approval" ? "green" : "gold"}>
                {t(
                  selected.type === "approval"
                    ? "workflows.tasks.approval"
                    : "workflows.tasks.supplement",
                )}
              </Tag>
              <h2>{selected.node_name}</h2>
              <p>{selected.workflow_name}</p>
            </header>
            <div className={styles.taskDetailBody}>
              <dl className={styles.taskFacts}>
                <div>
                  <dt>{t("workflows.tasks.taskId")}</dt>
                  <dd>{selected.task_id}</dd>
                </div>
                <div>
                  <dt>{t("workflows.tasks.createdAt")}</dt>
                  <dd>{formatServerDateTime(selected.created_at, timezone)}</dd>
                </div>
                {selected.document_id && (
                  <div>
                    <dt>{t("workflows.tasks.document")}</dt>
                    <dd>
                      {selected.document_id}
                      {selected.document_version != null &&
                        " · v" + selected.document_version}
                    </dd>
                  </div>
                )}
                {selected.completed_at != null && (
                  <div>
                    <dt>{t("workflows.tasks.completedAt")}</dt>
                    <dd>
                      {formatServerDateTime(selected.completed_at, timezone)}
                    </dd>
                  </div>
                )}
              </dl>
              {selected.comment && (
                <div className={styles.taskComment}>
                  <strong>{t("workflows.tasks.comment")}</strong>
                  <p>{selected.comment}</p>
                </div>
              )}
              <details className={styles.taskData} key={selected.task_id}>
                <summary>{t("workflows.tasks.executionData")}</summary>
                <pre className={styles.taskPayload}>
                  {JSON.stringify(selected.input, null, 2)}
                </pre>
              </details>
            </div>
            <footer className={styles.taskDetailFooter}>
              {canViewRun && (
                <Link to={"/workflows/runs/" + selected.run_id}>
                  {t("workflows.tasks.viewRun")}
                </Link>
              )}
              {selected.status === "pending" && (
                <Space wrap>
                  {selected.claimed_by == null && (
                    <Button
                      loading={claiming}
                      onClick={() => void claim(selected)}
                    >
                      {t("workflows.tasks.claim")}
                    </Button>
                  )}
                  <Button
                    type="primary"
                    icon={<ClipboardCheck size={15} />}
                    onClick={() => setActive(selected)}
                  >
                    {t("workflows.tasks.handle")}
                  </Button>
                </Space>
              )}
            </footer>
          </article>
        </div>
      ) : (
        !loadError && (
          <div className={styles.taskEmpty} role="status">
            {rows ? (
              <>
                <div className={styles.taskEmptyArt}>
                  <img src={mascot} alt="" />
                </div>
                <h2>
                  {t(
                    status === "pending"
                      ? "workflows.tasks.emptyPending"
                      : "workflows.tasks.emptyProcessed",
                  )}
                </h2>
                <p>
                  {t(
                    status === "pending"
                      ? "workflows.tasks.emptyPendingHint"
                      : "workflows.tasks.emptyProcessedHint",
                  )}
                </p>
              </>
            ) : (
              <Spin />
            )}
          </div>
        )
      )}
      {active && (
        <TaskModal
          key={active.task_id}
          task={active}
          onClose={() => setActive(undefined)}
          onCompleted={() => {
            setActive(undefined);
            setRows(
              (current) =>
                current?.filter((row) => row.task_id !== active.task_id),
            );
            reload();
          }}
        />
      )}
    </section>
  );
}
function TaskModal({
  task,
  onClose,
  onCompleted,
}: {
  task: WorkflowTask;
  onClose: () => void;
  onCompleted: () => void;
}) {
  const [action, setAction] = useState<
    "approve" | "return" | "reject" | "complete"
  >(task.type === "approval" ? "approve" : "complete");
  const [comment, setComment] = useState("");
  const [data, setData] = useState<Data>({});
  const [id] = useState(requestId);
  const [loading, setLoading] = useState(false);
  const setField = (name: string, value: unknown) =>
    setData((current) => ({ ...current, [name]: value }));
  return (
    <Modal open title={task.node_name} onCancel={onClose} footer={null}>
      <Typography.Paragraph type="secondary">
        {task.workflow_name} · {task.run_id}
      </Typography.Paragraph>
      {task.document_id && (
        <Typography.Paragraph>
          单据 {task.document_id} · 版本 {task.document_version}
        </Typography.Paragraph>
      )}
      <details>
        <summary>执行数据</summary>
        <pre style={{ maxHeight: 220, overflow: "auto" }}>
          {JSON.stringify(task.input, null, 2)}
        </pre>
      </details>
      {task.type === "supplement" && (
        <Form layout="vertical" style={{ marginTop: 14 }}>
          {task.fields.map((field) => {
            const value = data[field.name] ?? field.default;
            return (
              <Form.Item
                key={field.name}
                label={field.label || field.name}
                required={field.required}
              >
                {field.type === "file" ? (
                  <>
                    <Input
                      type="file"
                      onChange={async (event) => {
                        const file = event.target.files?.[0];
                        if (!file) return;
                        setLoading(true);
                        try {
                          setField(
                            field.name,
                            await workflowsApi.upload(file, {
                              runId: task.run_id,
                            }),
                          );
                        } catch (error) {
                          message.error((error as Error).message);
                        } finally {
                          setLoading(false);
                        }
                      }}
                    />
                    <Typography.Text type="secondary">
                      {String(record(value).name || "")}
                    </Typography.Text>
                  </>
                ) : field.type === "number" ? (
                  <InputNumber
                    value={typeof value === "number" ? value : undefined}
                    onChange={(next) => setField(field.name, next)}
                  />
                ) : field.type === "select" ? (
                  <Select
                    value={typeof value === "string" ? value : undefined}
                    options={field.options?.map((option) =>
                      typeof option === "string"
                        ? { label: option, value: option }
                        : option,
                    )}
                    onChange={(next) => setField(field.name, next)}
                  />
                ) : field.type === "textarea" ? (
                  <Input.TextArea
                    value={typeof value === "string" ? value : ""}
                    onChange={(event) =>
                      setField(field.name, event.target.value)
                    }
                  />
                ) : (
                  <Input
                    type={field.type === "date" ? "date" : "text"}
                    value={typeof value === "string" ? value : ""}
                    onChange={(event) =>
                      setField(field.name, event.target.value)
                    }
                  />
                )}
              </Form.Item>
            );
          })}
        </Form>
      )}
      <Select
        value={action}
        onChange={setAction}
        options={
          task.type === "approval"
            ? [
                { value: "approve", label: "批准" },
                { value: "return", label: "退回" },
                { value: "reject", label: "拒绝" },
              ]
            : [{ value: "complete", label: "完成补充" }]
        }
        style={{ width: "100%" }}
      />
      <Input.TextArea
        rows={4}
        value={comment}
        onChange={(event) => setComment(event.target.value)}
        placeholder="处理意见"
        style={{ marginTop: 14 }}
      />
      <Button
        type="primary"
        loading={loading}
        style={{ marginTop: 14 }}
        onClick={async () => {
          setLoading(true);
          try {
            await workflowsApi.complete(task.task_id, {
              request_id: id,
              action,
              comment,
              data,
              document_version: task.document_version,
            });
            message.success("任务已处理");
            onCompleted();
          } catch (e) {
            message.error(e instanceof Error ? e.message : "处理失败");
          } finally {
            setLoading(false);
          }
        }}
      >
        提交决定
      </Button>
    </Modal>
  );
}
