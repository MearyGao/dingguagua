import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Alert,
  App,
  Button,
  Card,
  Descriptions,
  Drawer,
  Empty,
  Input,
  Select,
  Space,
  Spin,
  Statistic,
  Table,
  Tabs,
  Tag,
} from "antd";
import type { ColumnsType } from "antd/es/table";
import {
  Bot,
  CircleAlert,
  Link2,
  RefreshCw,
  ShieldCheck,
  Users,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import {
  adminResourcesApi,
  type AdminConnectorResource,
  type AdminExpertResource,
} from "../../../api/modules/adminResources";
import { useServerTimezone } from "../../../hooks/useServerTimezone";
import { formatServerDateTime } from "../../../utils/formatMessageTime";
import PageShell from "../../../layouts/PageShell";
import styles from "./index.module.less";

type ResourceTab = "experts" | "connectors";
type Resource = AdminExpertResource | AdminConnectorResource;
const isConnector = (item: Resource): item is AdminConnectorResource =>
  "instance_id" in item;
const ownerName = (item: Resource) =>
  item.owner_display_name?.trim() || item.owner_username;
const showDate = (value: number, timezone: string) =>
  value ? formatServerDateTime(value, timezone) : "—";

function state(item: Resource): { label: string; color: string } {
  if (isConnector(item)) {
    if (item.status !== "active") return { label: "已停用", color: "default" };
    if (item.auth_status === "expired")
      return { label: "认证已过期", color: "error" };
    if (item.auth_status === "required")
      return { label: "需要认证", color: "warning" };
    return { label: "已连接", color: "success" };
  }
  if (!item.enabled) return { label: "已停用", color: "default" };
  if (["failed", "error"].includes(item.state))
    return { label: "启动异常", color: "error" };
  return item.loaded
    ? { label: "运行中", color: "success" }
    : { label: item.state || "待启动", color: "processing" };
}

export default function AdminResourcesPage() {
  const { t } = useTranslation();
  const { message } = App.useApp();
  const timezone = useServerTimezone();
  const [experts, setExperts] = useState<AdminExpertResource[]>([]);
  const [connectors, setConnectors] = useState<AdminConnectorResource[]>([]);
  const [tab, setTab] = useState<ResourceTab>("experts");
  const [query, setQuery] = useState("");
  const [owner, setOwner] = useState("all");
  const [status, setStatus] = useState("all");
  const [selected, setSelected] = useState<Resource | null>(null);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const [nextExperts, nextConnectors] = await Promise.all([
        adminResourcesApi.experts(),
        adminResourcesApi.connectors(),
      ]);
      setExperts(nextExperts);
      setConnectors(nextConnectors);
    } catch (error) {
      message.error(error instanceof Error ? error.message : "资源加载失败");
    } finally {
      setLoading(false);
    }
  }, [message]);
  useEffect(() => {
    void refresh();
  }, [refresh]);

  const items: Resource[] = tab === "experts" ? experts : connectors;
  const owners = useMemo(
    () =>
      Array.from(new Set([...experts, ...connectors].map(ownerName))).sort(
        (a, b) => a.localeCompare(b, "zh-CN"),
      ),
    [experts, connectors],
  );
  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return items.filter((item) => {
      const id = isConnector(item) ? item.instance_id : item.agent_id;
      const secondary = isConnector(item)
        ? item.mcp_server_name
        : item.default_model;
      const matches =
        !needle ||
        [
          isConnector(item) ? item.display_name : item.name,
          id,
          ownerName(item),
          secondary,
        ]
          .join(" ")
          .toLowerCase()
          .includes(needle);
      const current = state(item);
      const matchesStatus =
        status === "all" ||
        (status === "active" && current.color === "success") ||
        (status === "disabled" && current.color === "default") ||
        (status === "attention" &&
          ["error", "warning"].includes(current.color));
      return (
        matches &&
        (owner === "all" || ownerName(item) === owner) &&
        matchesStatus
      );
    });
  }, [items, query, owner, status]);
  const metrics = useMemo(
    () => ({
      total: items.length,
      owners: new Set(items.map((item) => item.owner_user_id)).size,
      active: items.filter((item) => state(item).color === "success").length,
      attention: items.filter((item) =>
        ["error", "warning"].includes(state(item).color),
      ).length,
    }),
    [items],
  );

  const openDetail = (item: Resource) => setSelected(item);
  const expertColumns: ColumnsType<AdminExpertResource> = [
    {
      title: "专家",
      dataIndex: "name",
      render: (_: string, item) => (
        <div className={styles.resourceCell}>
          <span className={styles.resourceIcon}>
            <Bot size={18} />
          </span>
          <span>
            <strong>{item.name}</strong>
            <code>{item.agent_id}</code>
          </span>
        </div>
      ),
    },
    {
      title: "创建者",
      key: "owner",
      render: (_, item) => (
        <span className={styles.ownerCell}>
          <span className={styles.avatar}>{ownerName(item).slice(0, 1)}</span>
          {ownerName(item)}
        </span>
      ),
    },
    {
      title: "类型",
      dataIndex: "kind",
      render: (value: string) =>
        value === "team"
          ? "智能体团队"
          : value === "managed"
          ? "托管专家"
          : "标准专家",
    },
    {
      title: "默认模型",
      dataIndex: "default_model",
      render: (value: string | null) => value || "未配置",
    },
    {
      title: "状态",
      key: "state",
      render: (_, item) => {
        const value = state(item);
        return <Tag color={value.color}>{value.label}</Tag>;
      },
    },
    {
      title: "最近更新",
      dataIndex: "updated_at",
      render: (value: number) => showDate(value, timezone),
    },
    {
      title: "操作",
      key: "action",
      render: (_, item) => (
        <Button type="link" onClick={() => openDetail(item)}>
          查看详情
        </Button>
      ),
    },
  ];
  const connectorColumns: ColumnsType<AdminConnectorResource> = [
    {
      title: "连接器",
      dataIndex: "display_name",
      render: (_: string, item) => (
        <div className={styles.resourceCell}>
          <span
            className={[styles.resourceIcon, styles.connectorIcon].join(" ")}
          >
            <Link2 size={18} />
          </span>
          <span>
            <strong>{item.display_name}</strong>
            <code>{item.instance_id}</code>
          </span>
        </div>
      ),
    },
    {
      title: "创建者",
      key: "owner",
      render: (_, item) => (
        <span className={styles.ownerCell}>
          <span className={styles.avatar}>{ownerName(item).slice(0, 1)}</span>
          {ownerName(item)}
        </span>
      ),
    },
    { title: "类型", dataIndex: "kind" },
    {
      title: "服务器",
      dataIndex: "mcp_server_name",
      render: (value: string) => value || "内置连接器",
    },
    {
      title: "状态",
      key: "state",
      render: (_, item) => {
        const value = state(item);
        return <Tag color={value.color}>{value.label}</Tag>;
      },
    },
    {
      title: "共享范围",
      key: "shared",
      render: (_, item) =>
        item.shared
          ? item.visibility === "groups"
            ? "指定用户组"
            : "已共享"
          : "仅创建者",
    },
    {
      title: "最近更新",
      dataIndex: "updated_at",
      render: (value: number) => showDate(value, timezone),
    },
    {
      title: "操作",
      key: "action",
      render: (_, item) => (
        <Button type="link" onClick={() => openDetail(item)}>
          查看详情
        </Button>
      ),
    },
  ];

  return (
    <PageShell
      title={t("pageShell.adminResources.title")}
      subtitle={t("pageShell.adminResources.subtitle")}
      actions={
        <Button icon={<RefreshCw size={15} />} onClick={() => void refresh()}>
          {t("common.refresh")}
        </Button>
      }
    >
      <div className={styles.page}>
        <div className={styles.stats}>
          <Card>
            <Statistic
              title={tab === "experts" ? "用户创建的专家" : "用户创建的连接器"}
              value={metrics.total}
            />
          </Card>
          <Card>
            <Statistic
              title={tab === "experts" ? "运行中" : "已连接"}
              value={metrics.active}
            />
          </Card>
          <Card>
            <Statistic
              title="涉及创建者"
              value={metrics.owners}
              prefix={<Users size={16} />}
            />
          </Card>
          <Card>
            <Statistic
              title="需要关注"
              value={metrics.attention}
              prefix={<CircleAlert size={16} />}
            />
          </Card>
        </div>
        <Card className={styles.contentCard} styles={{ body: { padding: 0 } }}>
          <div className={styles.tabsLine}>
            <Tabs
              activeKey={tab}
              onChange={(key) => {
                setTab(key as ResourceTab);
                setQuery("");
                setOwner("all");
                setStatus("all");
              }}
              items={[
                { key: "experts", label: "专家 " + experts.length },
                { key: "connectors", label: "连接器 " + connectors.length },
              ]}
            />
            <span className={styles.readOnlyHint}>
              <ShieldCheck size={15} />
              管理员只读视图 · 凭据与密钥已脱敏
            </span>
          </div>
          <div className={styles.filters}>
            <Input.Search
              allowClear
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder={
                tab === "experts"
                  ? "搜索专家名称或 ID"
                  : "搜索连接器、服务器或 ID"
              }
            />
            <Select
              value={owner}
              onChange={setOwner}
              options={[
                { value: "all", label: "所有创建者" },
                ...owners.map((name) => ({ value: name, label: name })),
              ]}
            />
            <Select
              value={status}
              onChange={setStatus}
              options={[
                { value: "all", label: "全部状态" },
                { value: "active", label: "运行中 / 已连接" },
                { value: "disabled", label: "已停用" },
                { value: "attention", label: "需要关注" },
              ]}
            />
            <span className={styles.count}>共 {visible.length} 项</span>
          </div>
          <Spin spinning={loading}>
            <Table<Resource>
              rowKey={(item) =>
                isConnector(item) ? item.instance_id : item.agent_id
              }
              dataSource={visible}
              columns={
                tab === "experts"
                  ? (expertColumns as ColumnsType<Resource>)
                  : (connectorColumns as ColumnsType<Resource>)
              }
              locale={{ emptyText: <Empty description="没有符合条件的资源" /> }}
              pagination={{ pageSize: 10, showSizeChanger: false }}
              onRow={(item) => ({ onClick: () => openDetail(item) })}
              className={styles.table}
              scroll={{ x: tab === "experts" ? 850 : 980 }}
            />
          </Spin>
        </Card>
        <Alert
          className={styles.notice}
          type="info"
          showIcon
          message="只展示资源概要和脱敏后的连接状态。专家对话内容、工作区文件与连接器秘密凭据不在此页面提供。"
        />
      </div>
      <Drawer
        width={470}
        open={selected !== null}
        onClose={() => setSelected(null)}
        title={
          selected
            ? isConnector(selected)
              ? selected.display_name
              : selected.name
            : "资源详情"
        }
        extra={
          selected ? (
            <Tag color={state(selected).color}>{state(selected).label}</Tag>
          ) : null
        }
      >
        {selected ? (
          <Space direction="vertical" size={20} className={styles.detail}>
            <Descriptions title="创建者" bordered size="small" column={1}>
              <Descriptions.Item label="显示名称">
                {ownerName(selected)}
              </Descriptions.Item>
              <Descriptions.Item label="用户名">
                {selected.owner_username}
              </Descriptions.Item>
            </Descriptions>
            <Descriptions title="资源信息" bordered size="small" column={1}>
              <Descriptions.Item label="资源 ID">
                {isConnector(selected)
                  ? selected.instance_id
                  : selected.agent_id}
              </Descriptions.Item>
              <Descriptions.Item label="类型">
                {isConnector(selected)
                  ? selected.kind
                  : selected.kind === "team"
                  ? "智能体团队"
                  : selected.kind === "managed"
                  ? "托管专家"
                  : "标准专家"}
              </Descriptions.Item>
              {isConnector(selected) ? (
                <>
                  <Descriptions.Item label="MCP 服务器">
                    {selected.mcp_server_name || "内置连接器"}
                  </Descriptions.Item>
                  <Descriptions.Item label="共享范围">
                    {selected.shared
                      ? selected.visibility === "groups"
                        ? "指定用户组"
                        : "已共享"
                      : "仅创建者"}
                  </Descriptions.Item>
                  <Descriptions.Item label="凭据状态">
                    {selected.has_credentials ? "已配置，内容隐藏" : "未配置"}
                  </Descriptions.Item>
                </>
              ) : (
                <>
                  <Descriptions.Item label="默认模型">
                    {selected.default_model || "未配置"}
                  </Descriptions.Item>
                  <Descriptions.Item label="运行状态">
                    {selected.state || "未知"}
                  </Descriptions.Item>
                  <Descriptions.Item label="运行时加载">
                    {selected.loaded ? "已加载" : "未加载"}
                  </Descriptions.Item>
                </>
              )}
              <Descriptions.Item label="最近更新">
                {showDate(selected.updated_at, timezone)}
              </Descriptions.Item>
            </Descriptions>
            <Alert
              type="success"
              showIcon
              message="只读详情"
              description="连接器令牌、密码和 API 密钥不会向此页面返回。私人对话和工作区文件也不包含在全局资源概览中。"
            />
          </Space>
        ) : null}
      </Drawer>
    </PageShell>
  );
}
