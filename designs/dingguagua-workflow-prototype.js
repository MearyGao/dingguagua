/* 鼎呱呱工作流原型，业务数据与执行结果均为本地演示。 */
(() => {
  "use strict";
  const app = document.getElementById("app");
  const modal = document.getElementById("modal-root");
  const mascot = "../dashboard/public/dingguagua-mascot.png";
  const storageKey = "dingguagua-workflow-demo-v1";
  const shapes = {
    workflow:
      '<rect x="3" y="3" width="6" height="6" rx="1.5"/><rect x="15" y="15" width="6" height="6" rx="1.5"/><rect x="3" y="15" width="6" height="6" rx="1.5"/><path d="M6 9v6m3-9h9v9"/>',
    message: '<path d="M21 11a9 9 0 0 1-13 8l-6 2 2-6A9 9 0 1 1 21 11z"/>',
    users:
      '<circle cx="9" cy="7" r="4"/><path d="M2 21v-3a5 5 0 0 1 5-4h4a5 5 0 0 1 5 4v3M17 3a4 4 0 0 1 0 8m2 4a5 5 0 0 1 3 4v2"/>',
    folder: '<path d="M3 7V4h7l3 3h8v14H3z"/>',
    list: '<path d="M8 5h13M8 12h13M8 19h13M3 5h.01M3 12h.01M3 19h.01"/>',
    inbox: '<path d="m3 10 3-7h12l3 7v11H3zM3 13h5l2 3h4l2-3h5"/>',
    refresh:
      '<path d="M20 7A9 9 0 0 0 5 5L2 8m0-5v5h5m-3 9a9 9 0 0 0 15 2l3-3m0 5v-5h-5"/>',
    arrow: '<path d="M4 12h16m-6-6 6 6-6 6"/>',
    plus: '<path d="M12 4v16M4 12h16"/>',
    minus: '<path d="M4 12h16"/>',
    search: '<circle cx="10" cy="10" r="7"/><path d="m15 15 6 6"/>',
    play: '<path d="m7 3 14 9L7 21z"/>',
    check: '<path d="m4 12 5 5L20 6"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 6v6l4 2"/>',
    file: '<path d="M14 2H4v20h16V8zM14 2v6h6M8 12h8m-8 4h6"/>',
    robot:
      '<rect x="4" y="7" width="16" height="14" rx="4"/><path d="M12 3v4M1 12v5m22-5v5M8 11v3m8-3v3m-6 3h4"/><circle cx="12" cy="2" r="1"/>',
    tool: '<path d="m14 6 4 4m-9 5-6 6m11-18a6 6 0 0 0-7 7l-5 5 7 7 5-5a6 6 0 0 0 7-7l-4 4-5-5z"/>',
    branch:
      '<path d="M6 5v10a6 6 0 0 0 12 0V9M6 9h12"/><circle cx="6" cy="3" r="2"/><circle cx="18" cy="6" r="2"/>',
    edit: '<path d="m15 5 4 4M4 20l5-1L21 7l-4-4L5 15z"/>',
    stop: '<rect x="5" y="5" width="14" height="14" rx="3"/>',
    close: '<path d="m6 6 12 12M6 18 18 6"/>',
    save: '<path d="M3 3h14l4 4v14H3zM7 3v6h10V3M7 21v-8h10v8"/>',
    upload: '<path d="M12 16V3m-5 5 5-5 5 5M4 16v5h16v-5"/>',
    undo: '<path d="M3 8h11a7 7 0 0 1 0 14M3 8l5-5M3 8l5 5"/>',
    redo: '<path d="M21 8H10a7 7 0 0 0 0 14M21 8l-5-5m5 5-5 5"/>',
    fit: '<path d="M8 3H3v5m13-5h5v5M3 16v5h5m13-5v5h-5"/><rect x="8" y="8" width="8" height="8" rx="1"/>',
    trash: '<path d="M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7"/>',
    variable: '<path d="M8 3H6v7l-3 2 3 2v7h2m8-18h2v7l3 2-3 2v7h-2"/>',
    shield: '<path d="m12 2 9 4v6c0 5-9 10-9 10S3 17 3 12V6zM8 12l3 3 5-6"/>',
    box: '<path d="m12 2 10 5v10l-10 5-10-5V7zM2 7l10 5 10-5m-10 5v10M7 4l10 5"/>',
    chart: '<path d="M4 3v17h17M8 15l4-5 4 2 5-7"/>',
    alert: '<path d="m12 3 10 18H2zM12 9v5m0 3h.01"/>',
    copy: '<rect x="8" y="8" width="13" height="13" rx="2"/><path d="M16 8V3H3v13h5"/>',
  };
  const icon = (name) =>
    `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true">${
      shapes[name] || shapes.workflow
    }</svg>`;
  const esc = (value) =>
    String(value ?? "").replace(
      /[&<>"']/g,
      (c) =>
        ({
          "&": "&amp;",
          "<": "&lt;",
          ">": "&gt;",
          '"': "&quot;",
          "'": "&#39;",
        })[c],
    );
  const btn = (text, action, glyph, cls = "", extra = "") =>
    `<button class="button ${cls}" data-action="${action}" ${extra}>${
      glyph ? icon(glyph) : ""
    }${text}</button>`;
  const pill = (text, cls = "") =>
    `<span class="status-pill ${cls}">${esc(text)}</span>`;
  const types = {
    start: ["开始", "play", "#7b9d53", "#eff5e5"],
    agent: ["智能体", "robot", "#608d62", "#edf5e9"],
    tool: ["业务工具", "tool", "#6b91a5", "#edf3f7"],
    condition: ["条件判断", "branch", "#be9a55", "#fcf5e6"],
    approval: ["人工审核", "users", "#a18ab4", "#f4eff8"],
    supplement: ["补充与处理", "edit", "#bd9174", "#fbf0e8"],
    end: ["结束", "stop", "#8c9b82", "#f1f4ed"],
  };
  const typeIcon = (type) =>
    `<span class="type-icon" style="--type-color:${
      types[type][2]
    };--type-soft:${types[type][3]}">${icon(types[type][1])}</span>`;
  const initialFlows = [
    {
      id: "order",
      code: "WF-ORDER-001",
      name: "订单录入与审核",
      desc: "从订单资料中提取信息，核验客户与物料，生成草稿并交由人工审核。",
      category: "单据处理",
      icon: "file",
      color: "",
      status: "published",
      enabled: true,
      version: "1.3",
      runs: 128,
      steps: ["资料上传", "智能提取", "人工审核", "提交订单"],
    },
    {
      id: "stock",
      code: "WF-STOCK-002",
      name: "库存异常处理",
      desc: "接收库存预警，分析差异原因，给出处置建议并通知责任人。",
      category: "异常处理",
      icon: "box",
      color: "amber",
      status: "published",
      enabled: true,
      version: "1.1",
      runs: 56,
      steps: ["库存预警", "异常分析", "处置确认", "结果回写"],
    },
    {
      id: "purchase",
      code: "WF-BUY-003",
      name: "采购单据核验",
      desc: "关联采购订单与收货资料，自动核对数量、价格及供应商信息。",
      category: "单据处理",
      icon: "shield",
      color: "blue",
      status: "published",
      enabled: true,
      version: "1.0",
      runs: 42,
      steps: ["获取单据", "规则核验", "差异判断", "反馈结果"],
    },
    {
      id: "quote",
      code: "WF-QUOTE-004",
      name: "客户报价生成",
      desc: "整理客户需求，查询商品价格与报价规则，生成可供确认的报价草稿。",
      category: "销售协同",
      icon: "chart",
      color: "purple",
      status: "published",
      enabled: true,
      version: "1.2",
      runs: 35,
      steps: ["客户需求", "匹配商品", "生成报价", "业务确认"],
    },
    {
      id: "contract",
      code: "WF-FILE-005",
      name: "合同资料提取",
      desc: "识别合同中的交易主体、金额和关键条款，输出结构化归档资料。",
      category: "资料处理",
      icon: "folder",
      color: "",
      status: "draft",
      enabled: false,
      version: "0.1",
      runs: 0,
      steps: ["上传合同", "资料提取", "人工核验", "归档保存"],
    },
    {
      id: "notice",
      code: "WF-MSG-006",
      name: "业务通知分发",
      desc: "根据业务事件与责任人规则，将处理结果发送到对应的通知渠道。",
      category: "业务协同",
      icon: "message",
      color: "blue",
      status: "published",
      enabled: false,
      version: "1.0",
      runs: 86,
      steps: ["业务事件", "解析内容", "匹配人员", "发送通知"],
    },
  ];
  function orderGraph() {
    return {
      nodes: [
        {
          id: "start",
          type: "start",
          name: "上传订单资料",
          x: 50,
          y: 50,
          caption: "表单触发 · 附件与客户信息",
          variable: "input.attachment",
        },
        {
          id: "extract",
          type: "agent",
          name: "订单信息提取",
          x: 330,
          y: 50,
          caption: "订单处理专家 · 结构化提取",
          expert: "订单处理专家",
          prompt:
            "识别附件中的客户、产品、数量与交期。只提取有依据的信息，无法确认的字段写入 missing_fields，输出结构化 JSON。",
          variable: "input.attachment",
          timeout: 120,
          retries: 1,
        },
        {
          id: "lookup",
          type: "tool",
          name: "查询基础资料",
          x: 610,
          y: 50,
          caption: "ERP · 查询客户与物料",
          tool: "ERP · 查询客户与物料",
          variable: "extract.output",
        },
        {
          id: "condition",
          type: "condition",
          name: "资料是否完整",
          x: 610,
          y: 260,
          caption: "缺失字段为空且资料匹配成功",
          rule: "missing_fields.length == 0",
          variable: "lookup.output",
        },
        {
          id: "draft",
          type: "tool",
          name: "创建订单草稿",
          x: 330,
          y: 260,
          caption: "ERP · 创建草稿 / 幂等写入",
          tool: "ERP · 创建订单草稿",
          variable: "extract.output",
        },
        {
          id: "approval",
          type: "approval",
          name: "人工审核",
          x: 50,
          y: 260,
          caption: "李明 · 核对后批准或退回",
          reviewer: "李明（业务审核员）",
          variable: "draft.document_id",
        },
        {
          id: "supplement",
          type: "supplement",
          name: "补充订单资料",
          x: 610,
          y: 470,
          caption: "发起人补充 · 完成后重新核验",
          variable: "condition.missing_fields",
        },
        {
          id: "revise",
          type: "supplement",
          name: "修订原订单草稿",
          x: 330,
          y: 470,
          caption: "沿用原单据 ID · 数据版本 +1",
          variable: "draft.document_id",
        },
        {
          id: "submit",
          type: "tool",
          name: "提交正式订单",
          x: 50,
          y: 470,
          caption: "ERP · 提交前校验审批版本",
          tool: "ERP · 提交正式订单",
          variable: "approval.document_version",
        },
        {
          id: "end",
          type: "end",
          name: "处理完成",
          x: 50,
          y: 680,
          caption: "返回订单编号与处理结果",
          variable: "submit.order_no",
        },
      ],
      edges: [
        ["start", "extract", ""],
        ["extract", "lookup", ""],
        ["lookup", "condition", ""],
        ["condition", "draft", "通过"],
        ["draft", "approval", ""],
        ["condition", "supplement", "缺少资料"],
        ["supplement", "lookup", "补充后核验"],
        ["approval", "submit", "批准"],
        ["submit", "end", ""],
        ["approval", "revise", "退回修订"],
        ["revise", "approval", "重新审核"],
      ],
    };
  }
  function freshState() {
    return {
      flows: structuredClone(initialFlows),
      graphs: { order: orderGraph() },
      tasks: [
        {
          id: "T-1028",
          title: "华东商贸 · 销售订单审核",
          flow: "订单录入与审核",
          customer: "华东商贸有限公司",
          document: "SO-DRAFT-20261230-0086",
          status: "pending",
          version: 1,
        },
        {
          id: "T-1027",
          title: "成品仓 · 库存差异确认",
          flow: "库存异常处理",
          customer: "鼎呱呱供应链有限公司",
          document: "INV-20261230-0021",
          status: "pending",
          version: 1,
        },
        {
          id: "T-1026",
          title: "嘉禾科技 · 采购单据核验",
          flow: "采购单据核验",
          customer: "嘉禾科技有限公司",
          document: "PO-20261230-0042",
          status: "pending",
          version: 1,
        },
      ],
      runStatus: "waiting",
      runId: "RUN-20261230-0128",
      runName: "订单录入与审核",
      audit: [],
    };
  }
  let state;
  try {
    state = JSON.parse(localStorage.getItem(storageKey)) || freshState();
  } catch {
    state = freshState();
  }
  let filter = "all",
    search = "",
    category = "全部分类",
    currentFlow = "order",
    selectedNode = "extract",
    inspectorTab = "config";
  let taskTab = "pending",
    selectedTask = "T-1028",
    taskDetailTab = "document",
    runTab = "path",
    recordFilter = "all",
    recordSearch = "";
  let dirty = false,
    connecting = null,
    history = [],
    future = [],
    runTimer = null,
    previousFocus = null;
  let view = { scale: 1, x: 20, y: 20 };
  const graph = () => state.graphs[currentFlow];
  const flow = () => state.flows.find((f) => f.id === currentFlow);
  const pendingCount = () =>
    state.tasks.filter((t) => t.status === "pending" || t.status === "returned")
      .length;
  function persist() {
    try {
      localStorage.setItem(storageKey, JSON.stringify(state));
    } catch {
      /* Storage may be unavailable in file previews. */
    }
  }
  function toast(text, warning = false) {
    const el = document.createElement("div");
    el.className = "toast" + (warning ? " warning" : "");
    el.innerHTML =
      icon(warning ? "alert" : "check") + `<span>${esc(text)}</span>`;
    document.getElementById("toast-stack").append(el);
    setTimeout(() => el.remove(), 3200);
  }
  function topbar(title) {
    return `<header class="topbar"><div class="breadcrumb">工作空间 <span>›</span> 工作流 <span>›</span> <strong>${esc(
      title,
    )}</strong></div><div class="topbar-right"><span class="environment">业务测试环境</span><span class="avatar">李</span></div></header>`;
  }
  function head(title, desc, actions = "") {
    return `<div class="page-head"><div><h1>${esc(title)}</h1><p>${esc(
      desc,
    )}</p></div><div class="actions">${actions}</div></div>`;
  }
  function render() {
    const route = (location.hash.slice(1) || "flows").split("/"),
      section = route[0];
    document
      .querySelectorAll("[data-icon]")
      .forEach((el) => (el.innerHTML = icon(el.dataset.icon)));
    document
      .querySelectorAll("[data-nav]")
      .forEach((el) =>
        el.classList.toggle(
          "active",
          el.dataset.nav ===
            (section === "editor"
              ? "flows"
              : section === "run"
              ? "records"
              : section),
        ),
      );
    document.getElementById("nav-task-count").textContent = pendingCount();
    if (section === "editor") {
      currentFlow = route[1] || "order";
      if (!flow()) {
        location.hash = "flows";
        return;
      }
      ensureGraph();
      renderEditor();
    } else if (section === "records") renderRecords();
    else if (section === "run") renderRun();
    else if (section === "tasks") renderTasks();
    else renderFlows();
  }
  function filteredFlows() {
    return state.flows.filter(
      (f) =>
        (filter === "all" ||
          (filter === "disabled"
            ? f.status === "published" && !f.enabled
            : f.status === filter)) &&
        (category === "全部分类" || category === f.category) &&
        (f.name + f.code).toLowerCase().includes(search.toLowerCase()),
    );
  }
  function flowCards() {
    const visible = filteredFlows();
    if (!visible.length)
      return `<div class="empty-state"><img src="${mascot}" alt="鼎呱呱智能体"><h3>没有找到对应的工作流</h3><p>试试其他关键词，或创建一个新流程。</p>${btn(
        "新建工作流",
        "new-flow",
        "plus",
        "primary",
      )}</div>`;
    return visible
      .map(
        (f) =>
          `<article class="flow-card"><div class="card-header"><span class="card-icon ${
            f.color
          }">${icon(
            f.icon,
          )}</span><div class="card-heading"><div class="card-title-row"><button data-action="edit-flow" data-id="${
            f.id
          }">${esc(f.name)}</button>${pill(
            f.status === "draft" ? "草稿" : f.enabled ? "已发布" : "已停用",
            f.status === "draft" ? "amber" : f.enabled ? "" : "gray",
          )}</div><div class="card-id">${
            f.code
          }</div></div><button class="card-state-switch ${
            f.enabled ? "" : "off"
          }" data-action="toggle-flow" data-id="${
            f.id
          }" role="switch" aria-checked="${f.enabled}" aria-label="启停${esc(
            f.name,
          )}"></button></div><p class="card-desc">${esc(
            f.desc,
          )}</p><div class="mini-flow">${f.steps
            .map(
              (s, i) =>
                `${
                  i ? '<span class="mini-flow-line"></span>' : ""
                }<span class="mini-flow-item"><i>${icon(
                  ["file", "robot", "users", "check"][i],
                )}</i>${s}</span>`,
            )
            .join("")}</div><div class="card-meta"><span>当前版本 v${
            f.version
          }</span><span>累计执行 ${
            f.runs
          } 次</span></div><footer class="card-footer"><span class="category-tag">${
            f.category
          }</span><div class="actions">${btn(
            "编排",
            "edit-flow",
            "edit",
            "text",
            `data-id="${f.id}"`,
          )}${btn(
            "试运行",
            "test-flow",
            "play",
            "text run",
            `data-id="${f.id}"`,
          )}</div></footer></article>`,
      )
      .join("");
  }
  function renderFlows() {
    app.innerHTML =
      topbar("我的工作流") +
      `<section class="page-scroll">${head(
        "我的工作流",
        "将智能体、业务工具与人工审核连接起来，让每一步执行都有迹可循。",
        btn("从模板创建", "templates", "copy") +
          btn("新建工作流", "new-flow", "plus", "primary"),
      )}<div class="stats">${[
        ["工作流总数", state.flows.length, "workflow", ""],
        ["今日执行", "38", "play", "较昨日 +12"],
        ["待我处理", pendingCount(), "inbox", "需要人工确认"],
        ["执行成功率", "98.2%", "chart", "近 7 天"],
      ]
        .map(
          ([label, num, glyph, note]) =>
            `<div class="stat"><div><div class="stat-label">${label}</div><div class="stat-number">${num}<small>${note}</small></div></div><span class="stat-icon">${icon(
              glyph,
            )}</span></div>`,
        )
        .join("")}</div><div class="list-toolbar"><div class="tabs">${[
        ["all", "全部工作流"],
        ["published", "已发布"],
        ["draft", "草稿"],
        ["disabled", "已停用"],
      ]
        .map(
          ([v, label]) =>
            `<button data-action="flow-filter" data-value="${v}" class="${
              filter === v ? "active" : ""
            }">${label}<span>${
              v === "all"
                ? state.flows.length
                : state.flows.filter((f) =>
                    v === "disabled"
                      ? f.status === "published" && !f.enabled
                      : f.status === v,
                  ).length
            }</span></button>`,
        )
        .join("")}</div><label class="search">${icon(
        "search",
      )}<input id="flow-search" aria-label="搜索工作流" placeholder="搜索工作流名称或编号" value="${esc(
        search,
      )}"></label><select id="category" class="category-select" aria-label="流程分类">${[
        "全部分类",
        "单据处理",
        "异常处理",
        "销售协同",
        "资料处理",
        "业务协同",
      ]
        .map((v) => `<option ${category === v ? "selected" : ""}>${v}</option>`)
        .join(
          "",
        )}</select></div><div class="workflow-grid" id="flow-grid">${flowCards()}</div><div class="list-footnote"><span id="result-count">${
        filteredFlows().length
      } 个工作流 · 仅显示有权限访问的流程</span><span class="pagination">第 <span class="current">1</span> 页</span></div></section>`;
  }
  function ensureGraph() {
    if (graph()) return;
    state.graphs[currentFlow] = {
      nodes: flow().steps.map((name, i) => ({
        id: "step" + i,
        type: ["start", "agent", "approval", "end"][i],
        name,
        x: 70 + (i % 2) * 310,
        y: 70 + Math.floor(i / 2) * 230,
        caption: flow().name,
        expert: "订单处理专家",
        reviewer: "李明（业务审核员）",
        prompt: "根据业务输入完成本节点任务，输出结构化结果。",
        variable: i ? "step" + (i - 1) + ".output" : "input.attachment",
      })),
      edges: [
        ["step0", "step1", ""],
        ["step1", "step2", ""],
        ["step2", "step3", ""],
      ],
    };
  }
  function remember() {
    history.push(JSON.stringify(graph()));
    if (history.length > 30) history.shift();
    future = [];
    dirty = true;
  }
  function libraryNode(type) {
    return `<button class="library-node" draggable="true" data-type="${type}" data-action="add-node" title="添加${
      types[type][0]
    }">${typeIcon(type)}<span>${
      types[type][0]
    }</span><span class="grip">⠿</span></button>`;
  }
  function renderEditor() {
    const f = flow();
    app.innerHTML = `<div class="editor-toolbar"><div class="editor-heading"><a class="icon-button back" href="#flows" aria-label="返回工作流列表">${icon(
      "arrow",
    )}</a><div><h2>${esc(f.name)}</h2><small>${f.code} · v${f.version} · ${
      dirty ? "有未保存更改" : "草稿已保存"
    }</small></div>${pill("编辑草稿", "amber")}</div><div class="actions">${btn(
      "版本",
      "versions",
      "clock",
    )}${btn("校验", "validate", "shield")}${btn(
      "保存草稿",
      "save-draft",
      "save",
    )}${btn("试运行", "test-flow", "play", "", `data-id="${f.id}"`)}${btn(
      "发布",
      "publish",
      "upload",
      "primary",
    )}</div></div><div class="editor-body"><aside class="node-library"><div class="library-heading"><h3>节点库</h3><span>拖拽到画布</span></div><div class="library-group">流程控制</div>${[
      "start",
      "condition",
      "end",
    ]
      .map(libraryNode)
      .join("")}<div class="library-group">智能与业务</div>${["agent", "tool"]
      .map(libraryNode)
      .join("")}<div class="library-group">人机协作</div>${[
      "approval",
      "supplement",
    ]
      .map(libraryNode)
      .join(
        "",
      )}<div class="library-note">点击或拖入节点添加<br>点击连线端点建立连接<br>拖动画布空白处平移</div></aside><div class="canvas-stage" id="canvas-stage" aria-label="工作流画布"><div class="canvas-world" id="canvas-world"><svg class="canvas-edges" id="edges" aria-hidden="true"></svg><div id="canvas-nodes"></div></div><div class="canvas-context"><i></i>${esc(
      f.name,
    )} / 编排画布</div><div class="canvas-controls">${[
      ["undo", "撤销", "undo"],
      ["redo", "重做", "redo"],
      ["zoom-out", "缩小", "minus"],
      ["zoom-in", "放大", "plus"],
      ["fit", "适应画布", "fit"],
    ]
      .map(
        ([action, label, glyph], i) =>
          `${
            i === 2 ? '<i class="control-divider"></i>' : ""
          }<button data-action="${action}" aria-label="${label}" title="${label}">${icon(
            glyph,
          )}</button>${i === 2 ? '<span id="zoom-label">100%</span>' : ""}`,
      )
      .join(
        "",
      )}</div><div class="canvas-hint">拖动节点调整位置 · 双指平移 · ⌘ + 滚轮缩放</div></div><aside class="node-inspector" id="inspector"></aside></div><footer class="editor-statusbar"><span>${icon(
      "workflow",
    )}<span id="graph-count">${graph().nodes.length} 个节点 · ${
      graph().edges.length
    } 条连接</span><span id="save-status">· ${
      dirty ? "尚未保存" : "已保存到本机原型"
    }</span></span><span>${icon(
      "shield",
    )}写入超时先查询结果 · 退回后修订原单据</span></footer>`;
    drawCanvas();
    renderInspector();
    attachCanvasEvents();
    requestAnimationFrame(fitCanvas);
  }
  function edgeRoute(a, b, index) {
    const ax = a.x + 222,
      ay = a.y + 48,
      bx = b.x,
      by = b.y + 48;
    if (Math.abs(ay - by) < 5) {
      if (bx > ax)
        return {
          d: `M${ax},${ay} C${ax + 30},${ay} ${bx - 30},${by} ${bx},${by}`,
          x: (ax + bx) / 2,
          y: ay - 10,
        };
      const y = ay + 77;
      return {
        d: `M${a.x + 111},${a.y + 96} V${y} H${b.x + 111} V${b.y + 96}`,
        x: (a.x + b.x) / 2 + 111,
        y: y - 8,
      };
    }
    if (a.x === b.x && by > ay)
      return {
        d: `M${a.x + 111},${a.y + 96} V${b.y}`,
        x: a.x + 151,
        y: (a.y + 96 + b.y) / 2,
      };
    if (a.x === b.x) {
      const side = ax + 36 + (index % 2) * 18;
      return {
        d: `M${ax},${ay} H${side} V${by} H${b.x + 222}`,
        x: side + 5,
        y: (ay + by) / 2,
      };
    }
    if (by > ay) {
      const y = (a.y + 96 + b.y) / 2;
      return {
        d: `M${a.x + 111},${a.y + 96} V${y} H${b.x + 111} V${b.y}`,
        x: (a.x + b.x) / 2 + 111,
        y: y - 9,
      };
    }
    return {
      d: `M${a.x + 111},${a.y} V${b.y + 135} H${b.x + 244} V${by} H${
        b.x + 222
      }`,
      x: a.x + 155,
      y: a.y - 18,
    };
  }
  function drawEdges() {
    const svg = document.getElementById("edges");
    if (!svg) return;
    svg.innerHTML =
      '<defs><marker id="arrowhead" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5" markerHeight="5" orient="auto"><path d="M0 0 10 5 0 10z" fill="#b3c4a7"/></marker></defs>' +
      graph()
        .edges.map(([source, target, label], i) => {
          const a = graph().nodes.find((n) => n.id === source),
            b = graph().nodes.find((n) => n.id === target);
          if (!a || !b) return "";
          const r = edgeRoute(a, b, i),
            back = label.includes("退回") || label.includes("重新");
          return `<path d="${r.d}" fill="none" stroke="${
            back ? "#cbb795" : "#b8c9ab"
          }" stroke-width="1.3" ${
            back ? 'stroke-dasharray="5 4"' : ""
          } marker-end="url(#arrowhead)"/>${
            label
              ? `<text class="edge-label" x="${r.x}" y="${
                  r.y
                }" text-anchor="middle" paint-order="stroke" stroke="#f7f9f4" stroke-width="5" stroke-linejoin="round">${esc(
                  label,
                )}</text>`
              : ""
          }`;
        })
        .join("");
  }
  function drawCanvas() {
    document.getElementById("canvas-nodes").innerHTML = graph()
      .nodes.map(
        (n) =>
          `<div class="canvas-node ${
            selectedNode === n.id ? "selected" : ""
          }" data-node="${n.id}" style="left:${n.x}px;top:${
            n.y
          }px" tabindex="0" role="button" aria-label="配置${esc(n.name)}">${
            n.type === "start"
              ? ""
              : `<button class="node-port in" data-port="in" data-id="${
                  n.id
                }" aria-label="连接到${esc(n.name)}"></button>`
          }<div class="node-title">${typeIcon(n.type)}${esc(
            n.name,
          )}<span class="node-indicator">${icon(
            "check",
          )}</span></div><p class="node-caption">${esc(
            n.caption || types[n.type][0],
          )}</p><div class="node-footer">${types[n.type][0]} · ${n.id}</div>${
            n.type === "end"
              ? ""
              : `<button class="node-port out ${
                  connecting === n.id ? "chosen" : ""
                }" data-port="out" data-id="${n.id}" aria-label="从${esc(
                  n.name,
                )}开始连线"></button>`
          }</div>`,
      )
      .join("");
    drawEdges();
    applyView();
    document.getElementById("graph-count").textContent = `${
      graph().nodes.length
    } 个节点 · ${graph().edges.length} 条连接`;
  }
  function applyView() {
    const world = document.getElementById("canvas-world");
    if (!world) return;
    world.style.transform = `translate(${view.x}px,${view.y}px) scale(${view.scale})`;
    document.getElementById("zoom-label").textContent =
      Math.round(view.scale * 100) + "%";
  }
  function fitCanvas() {
    const stage = document.getElementById("canvas-stage");
    if (!stage) return;
    const nodes = graph().nodes;
    if (!nodes.length) {
      view = { scale: 1, x: 30, y: 50 };
      applyView();
      return;
    }
    const minX = Math.min(...nodes.map((n) => n.x)),
      minY = Math.min(...nodes.map((n) => n.y));
    const w = Math.max(...nodes.map((n) => n.x + 285)) - minX,
      h = Math.max(...nodes.map((n) => n.y + 96)) - minY;
    const scale = Math.max(
      0.18,
      Math.min(
        1.15,
        (stage.clientWidth - 65) / w,
        (stage.clientHeight - 125) / h,
      ),
    );
    view = {
      scale,
      x: (stage.clientWidth - w * scale) / 2 - minX * scale,
      y: 62 - minY * scale,
    };
    applyView();
  }
  function zoom(factor) {
    const stage = document.getElementById("canvas-stage"),
      next = Math.min(1.8, Math.max(0.2, view.scale * factor)),
      ratio = next / view.scale;
    view.x = stage.clientWidth / 2 - (stage.clientWidth / 2 - view.x) * ratio;
    view.y = stage.clientHeight / 2 - (stage.clientHeight / 2 - view.y) * ratio;
    view.scale = next;
    applyView();
  }
  function field(label, control, help = "") {
    return `<label class="field"><span class="field-label">${label}</span>${control}${
      help ? `<small class="field-help">${help}</small>` : ""
    }</label>`;
  }
  function inspectorFields(n) {
    let html = field(
      '节点名称 <span class="required">*</span>',
      `<input name="name" value="${esc(n.name)}" maxlength="24" required>`,
    );
    if (n.type === "agent") {
      html += `<div class="field"><div class="field-label">执行专家 <span class="required">*</span></div><div class="expert-choice"><img src="${mascot}" alt="鼎呱呱智能体"><div><select name="expert" aria-label="执行专家">${[
        "订单处理专家",
        "库存分析专家",
        "财务审核专家",
      ]
        .map((v) => `<option ${n.expert === v ? "selected" : ""}>${v}</option>`)
        .join(
          "",
        )}</select><small>复用专家已有的模型与工具配置</small></div></div></div>`;
      html += field(
        '任务指令 <span class="required">*</span>',
        `<textarea name="prompt" rows="5" required>${esc(
          n.prompt || "",
        )}</textarea>`,
        "使用结构化输出，供后续节点引用。",
      );
    } else if (n.type === "tool") {
      html += field(
        '业务工具 <span class="required">*</span>',
        `<select name="tool">${[
          "ERP · 查询客户与物料",
          "ERP · 创建订单草稿",
          "ERP · 提交正式订单",
          "WMS · 查询库存",
          "MCP · 发送业务通知",
        ]
          .map((v) => `<option ${n.tool === v ? "selected" : ""}>${v}</option>`)
          .join("")}</select>`,
        "凭据从连接器读取，节点保存工具引用。",
      );
      html += `<div class="notice">${icon(
        "shield",
      )}写入节点使用幂等键。超时后先查询业务结果，再决定是否重试。</div>`;
    } else if (n.type === "condition") {
      html += field(
        "通过条件",
        `<input name="rule" value="${esc(
          n.rule || "",
        )}" placeholder="missing_fields.length == 0">`,
        "满足条件走「通过」分支，其余走「缺少资料」分支。",
      );
    } else if (n.type === "approval") {
      html += field(
        "审核人",
        `<select name="reviewer">${[
          "李明（业务审核员）",
          "王敏（财务审核员）",
          "流程发起人主管",
        ]
          .map(
            (v) =>
              `<option ${n.reviewer === v ? "selected" : ""}>${v}</option>`,
          )
          .join("")}</select>`,
      );
      html += `<div class="notice">${icon(
        "shield",
      )}审核绑定单据 ID 与数据版本。修订后重新审核，通过后才能提交。</div>`;
    } else if (n.type === "supplement") {
      html += field(
        "处理人",
        '<select name="reviewer"><option>流程发起人</option><option>李明（业务审核员）</option></select>',
      );
      html += `<div class="notice amber">${icon("edit")}${
        n.id === "revise"
          ? "修订单据沿用原草稿 ID，增加数据版本并重新发起审核。"
          : "补充后回到资料核验环节，继续当前流程实例。"
      }</div>`;
    } else if (n.type === "start") {
      html += field(
        "触发方式",
        '<select name="trigger"><option>手动表单</option><option>业务事件 Webhook</option><option>定时任务</option></select>',
      );
      html += field(
        "输入字段",
        '<input value="attachment, customer, requested_date" readonly>',
        "原型包含附件、客户名称和期望交期。",
      );
    } else
      html += `<div class="notice">${icon(
        "check",
      )}输出业务单据编号、处理状态与执行摘要。</div>`;
    html += `<div class="field"><div class="field-label">输入引用</div><div class="variable-box"><span class="variable-chip">${icon(
      "variable",
    )}${esc(
      n.variable || "input.attachment",
    )}</span><button class="variable-add" type="button" data-action="variables" aria-label="选择输入变量">${icon(
      "plus",
    )}</button></div><small class="field-help">引用前序节点输出，避免重复录入。</small></div><div class="section-label">执行设置<small>失败处理</small></div><div class="settings-row">${field(
      "超时 / 秒",
      `<input type="number" name="timeout" min="1" max="3600" value="${
        n.timeout || 120
      }">`,
    )}${field(
      "最大重试次数",
      `<input type="number" name="retries" min="0" max="5" value="${
        n.retries ?? (n.type === "tool" ? 0 : 1)
      }">`,
    )}</div>`;
    return html;
  }
  function outputFields(n) {
    const rows =
      n.type === "agent"
        ? [
            ["customer", "客户名称", "string"],
            ["items", "订单明细", "array"],
            ["missing_fields", "待补充字段", "array"],
            ["requested_date", "期望交期", "string"],
          ]
        : [
            ["document_id", "业务单据 ID", "string"],
            ["document_version", "数据版本", "number"],
            ["status", "处理结果", "string"],
          ];
    return `<div class="notice">${icon(
      "variable",
    )}后续节点可通过「节点 ID.字段名」引用输出。</div>${rows
      .map(
        ([key, label, type]) =>
          `<div class="output-row"><code>${key}</code><span>${label}</span><small>${type}</small></div>`,
      )
      .join("")}`;
  }
  function renderInspector() {
    const panel = document.getElementById("inspector");
    if (!panel) return;
    const n = graph().nodes.find((n) => n.id === selectedNode);
    panel.classList.toggle("inspector-closed", !n);
    if (!n) {
      panel.innerHTML = `<div class="inspector-empty">${icon(
        "workflow",
      )}<p>选择画布中的节点<br>查看并编辑节点配置</p></div>`;
      return;
    }
    panel.innerHTML = `<div class="inspector-title">${typeIcon(n.type)}<h3>${
      types[n.type][0]
    }</h3><button class="icon-button" data-action="close-inspector" aria-label="关闭节点配置">${icon(
      "close",
    )}</button></div><div class="tabs inspector-tabs">${[
      ["config", "节点配置"],
      ["output", "输出结构"],
    ]
      .map(
        ([v, label]) =>
          `<button data-action="inspector-tab" data-value="${v}" class="${
            inspectorTab === v ? "active" : ""
          }">${label}</button>`,
      )
      .join("")}</div><div class="inspector-scroll"><form id="node-form">${
      inspectorTab === "config" ? inspectorFields(n) : outputFields(n)
    }</form></div><div class="inspector-footer"><button class="icon-button bordered" data-action="delete-node" aria-label="删除节点">${icon(
      "trash",
    )}</button>${btn("保存节点配置", "save-node", "check", "primary")}</div>`;
  }
  function saveNode(show = true) {
    const form = document.getElementById("node-form");
    if (!form || inspectorTab !== "config") return true;
    if (!form.reportValidity()) return false;
    const n = graph().nodes.find((n) => n.id === selectedNode);
    if (!n) return true;
    const data = Object.fromEntries(new FormData(form));
    remember();
    Object.assign(n, data, {
      timeout: Number(data.timeout),
      retries: Number(data.retries),
    });
    n.caption = n.expert ? n.expert + " · 结构化提取" : n.tool || n.caption;
    drawCanvas();
    document.getElementById("save-status").textContent = "· 尚未保存";
    if (show) toast("节点配置已应用，请保存草稿");
    return true;
  }
  function attachCanvasEvents() {
    const stage = document.getElementById("canvas-stage");
    let drag = null;
    stage.addEventListener("pointerdown", (event) => {
      if (event.button !== 0 || event.target.closest("button")) return;
      const el = event.target.closest("[data-node]");
      if (el) {
        selectedNode = el.dataset.node;
        const n = graph().nodes.find((n) => n.id === selectedNode);
        drag = {
          kind: "node",
          x: event.clientX,
          y: event.clientY,
          nodeX: n.x,
          nodeY: n.y,
          id: n.id,
          el,
          changed: false,
        };
        document
          .querySelectorAll(".canvas-node")
          .forEach((el) =>
            el.classList.toggle("selected", el.dataset.node === selectedNode),
          );
        renderInspector();
      } else if (!event.target.closest(".canvas-controls")) {
        drag = {
          kind: "pan",
          x: event.clientX,
          y: event.clientY,
          viewX: view.x,
          viewY: view.y,
        };
        stage.classList.add("panning");
      }
      if (drag) {
        stage.setPointerCapture(event.pointerId);
        event.preventDefault();
      }
    });
    stage.addEventListener("pointermove", (event) => {
      if (!drag) return;
      const dx = event.clientX - drag.x,
        dy = event.clientY - drag.y;
      if (drag.kind === "pan") {
        view.x = drag.viewX + dx;
        view.y = drag.viewY + dy;
        applyView();
      } else if (Math.abs(dx) + Math.abs(dy) > 3) {
        if (!drag.changed) {
          remember();
          drag.changed = true;
        }
        const n = graph().nodes.find((n) => n.id === drag.id);
        n.x = Math.max(10, Math.min(1200, drag.nodeX + dx / view.scale));
        n.y = Math.max(10, Math.min(1100, drag.nodeY + dy / view.scale));
        drag.el.style.left = n.x + "px";
        drag.el.style.top = n.y + "px";
        drawEdges();
      }
    });
    const finish = () => {
      drag = null;
      stage.classList.remove("panning");
    };
    stage.addEventListener("pointerup", finish);
    stage.addEventListener("pointercancel", finish);
    stage.addEventListener(
      "wheel",
      (event) => {
        event.preventDefault();
        if (event.ctrlKey || event.metaKey)
          zoom(event.deltaY < 0 ? 1.08 : 0.92);
        else {
          view.x -= event.deltaX;
          view.y -= event.deltaY;
          applyView();
        }
      },
      { passive: false },
    );
    document
      .querySelectorAll(".library-node")
      .forEach((el) =>
        el.addEventListener("dragstart", (event) =>
          event.dataTransfer.setData("text/plain", el.dataset.type),
        ),
      );
    stage.addEventListener("dragover", (event) => event.preventDefault());
    stage.addEventListener("drop", (event) => {
      event.preventDefault();
      const type = event.dataTransfer.getData("text/plain");
      if (!types[type]) return;
      const rect = stage.getBoundingClientRect();
      addNode(
        type,
        (event.clientX - rect.left - view.x) / view.scale - 111,
        (event.clientY - rect.top - view.y) / view.scale - 48,
      );
    });
  }
  function addNode(type, x, y) {
    const stage = document.getElementById("canvas-stage");
    remember();
    const n = {
      id: type + "_" + Date.now().toString(36),
      type,
      name: types[type][0],
      x: Math.max(
        10,
        Math.min(
          1200,
          x ?? (stage.clientWidth / 2 - view.x) / view.scale - 111,
        ),
      ),
      y: Math.max(
        10,
        Math.min(
          1100,
          y ?? (stage.clientHeight / 2 - view.y) / view.scale - 48,
        ),
      ),
      caption: "点击配置此节点",
      variable: "input.attachment",
    };
    graph().nodes.push(n);
    selectedNode = n.id;
    inspectorTab = "config";
    drawCanvas();
    renderInspector();
    toast("已添加" + types[type][0] + "节点");
  }
  function issues() {
    const g = graph(),
      result = [];
    if (!g.nodes.some((n) => n.type === "start"))
      result.push({ text: "请添加开始节点" });
    if (!g.nodes.some((n) => n.type === "end"))
      result.push({ text: "请添加结束节点" });
    g.nodes.forEach((n) => {
      if (n.type !== "start" && !g.edges.some((e) => e[1] === n.id))
        result.push({ id: n.id, text: n.name + "缺少输入连线" });
      if (n.type !== "end" && !g.edges.some((e) => e[0] === n.id))
        result.push({ id: n.id, text: n.name + "缺少输出连线" });
      if (n.type === "agent" && !n.prompt)
        result.push({ id: n.id, text: n.name + "尚未配置任务指令" });
      if (n.type === "tool" && !n.tool)
        result.push({ id: n.id, text: n.name + "尚未选择业务工具" });
    });
    return result;
  }
  function validate() {
    const found = issues();
    showModal(
      found.length ? `有 ${found.length} 项待完善` : "基础配置校验通过",
      `<p class="modal-copy">检查节点配置与连接关系。业务权限与工具可用性需在接入后验证。</p>${
        found.length
          ? found
              .map(
                (i) =>
                  `<div class="validation-item error">${icon("alert")}${
                    i.id
                      ? `<button data-action="locate-node" data-id="${
                          i.id
                        }">${esc(i.text)}</button>`
                      : esc(i.text)
                  }</div>`,
              )
              .join("")
          : [
              "包含开始与结束节点",
              "节点输入与输出连接完整",
              "智能体任务与业务工具已配置",
            ]
              .map(
                (t) =>
                  `<div class="validation-item">${icon("check")}${t}</div>`,
              )
              .join("")
      }`,
      btn("返回画布", "close-modal", "", "primary"),
    );
  }
  function showModal(
    title,
    body,
    footer = btn("关闭", "close-modal"),
    wide = false,
  ) {
    previousFocus = document.activeElement;
    modal.innerHTML = `<div class="modal-backdrop"><section class="modal ${
      wide ? "wide" : ""
    }" role="dialog" aria-modal="true" aria-labelledby="modal-title" tabindex="-1"><header class="modal-header"><h2 id="modal-title">${esc(
      title,
    )}</h2><button class="icon-button" data-action="close-modal" aria-label="关闭对话框">${icon(
      "close",
    )}</button></header><div class="modal-body">${body}</div><footer class="modal-footer">${footer}</footer></section></div>`;
    modal.querySelector(".modal").focus();
  }
  function closeModal() {
    if (runTimer) {
      clearInterval(runTimer);
      runTimer = null;
    }
    modal.innerHTML = "";
    previousFocus?.focus?.();
  }
  function templates() {
    showModal(
      "从业务场景开始",
      `<p class="modal-copy">选择模板后，可在画布中调整智能体、业务工具和人工处理环节。</p>${initialFlows
        .slice(0, 3)
        .map(
          (f) =>
            `<div class="template-option"><span class="card-icon ${
              f.color
            }">${icon(f.icon)}</span><div><h3>${f.name}</h3><p>${f.steps.join(
              " → ",
            )}</p></div>${btn(
              "使用模板",
              "use-template",
              "plus",
              "small",
              `data-id="${f.id}"`,
            )}</div>`,
        )
        .join("")}`,
      btn("取消", "close-modal"),
      true,
    );
  }
  function newFlow(templateId) {
    const template = initialFlows.find((f) => f.id === templateId);
    showModal(
      template ? "创建" + template.name : "新建工作流",
      `<form id="new-flow-form">${field(
        '工作流名称 <span class="required">*</span>',
        `<input name="name" placeholder="例如：销售订单自动录入" value="${
          template ? template.name + "（副本）" : ""
        }" required maxlength="30">`,
      )}${field(
        "流程说明",
        `<textarea name="desc" placeholder="说明这个流程要完成什么业务任务" rows="3">${
          template?.desc || ""
        }</textarea>`,
      )}</form>`,
      btn("取消", "close-modal") +
        btn(
          "创建并编排",
          "create-flow",
          "arrow",
          "primary",
          `data-id="${templateId || ""}"`,
        ),
    );
  }
  function testDialog(id) {
    currentFlow = id || currentFlow;
    ensureGraph();
    showModal(
      "试运行 · " + flow().name,
      `<p class="modal-copy">使用示例订单查看节点协作过程。本次试运行采用预设的订单审核演示路径。</p><form id="test-form"><label class="upload-area">${icon(
        "upload",
      )}<span>上传测试资料，或使用下方示例</span><small>文件仅用于本地原型预览，不会上传</small><input type="file" id="test-file" accept=".xlsx,.xls,.pdf,.png,.jpg"></label><div class="sample-file">${icon(
        "file",
      )}<span id="sample-filename">订单资料_20261230.xlsx · 示例</span>${icon(
        "check",
      )}</div><div style="height:19px"></div>${field(
        "客户名称",
        '<input name="customer" value="华东商贸有限公司" required maxlength="50">',
      )}${field(
        "测试环境",
        '<input value="ERP 测试环境 · 演示数据" readonly>',
      )}</form>`,
      btn("取消", "close-modal") +
        btn("开始试运行", "start-run", "play", "primary"),
    );
  }
  function startRun() {
    const form = document.getElementById("test-form");
    if (!form.reportValidity()) return;
    const customer = new FormData(form).get("customer"),
      f = flow();
    let step = 0;
    const names = [
      "读取输入资料",
      "智能体提取并核验信息",
      "调用业务工具生成草稿",
      "进入人工审核",
    ];
    const body = () =>
      `<p class="modal-copy">正在演示「${esc(
        f.name,
      )}」的订单审核路径。</p><div class="run-progress">${names
        .map(
          (name, i) =>
            `<div class="progress-item ${
              i < step ? "done" : i === step ? "current" : ""
            }">${icon(i < step ? "check" : "clock")}${name}<small>${
              i < step ? "已完成" : i === step ? "处理中" : "等待"
            }</small></div>`,
        )
        .join("")}</div>`;
    showModal("测试流程运行中", body(), btn("停止演示", "close-modal"));
    runTimer = setInterval(() => {
      step++;
      modal.querySelector(".modal-body").innerHTML = body();
      if (step >= names.length) {
        clearInterval(runTimer);
        runTimer = null;
        state.runId = "RUN-DEMO-" + Date.now().toString().slice(-6);
        state.runName = f.name;
        state.runStatus = "waiting";
        state.audit = [];
        f.runs++;
        Object.assign(state.tasks[0], {
          customer,
          flow: f.name,
          title: customer + " · " + f.name,
          status: "pending",
          version: 1,
          comment: "",
        });
        persist();
        closeModal();
        location.hash = "run/current";
        render();
        toast("流程已到达人工审核节点");
      }
    }, 650);
  }
  function renderRecords() {
    const rows = [
      {
        id: state.runId,
        name: state.runName,
        status:
          state.runStatus === "completed"
            ? "completed"
            : state.runStatus === "cancelled"
            ? "cancelled"
            : "waiting",
        source: "表单试运行",
        time: "14:32:18",
        duration:
          state.runStatus === "completed" ? "2 分 08 秒" : "等待人工处理",
      },
      {
        id: "RUN-20261230-0127",
        name: "采购单据核验",
        status: "completed",
        source: "业务事件",
        time: "14:28:06",
        duration: "18.6 秒",
      },
      {
        id: "RUN-20261230-0126",
        name: "库存异常处理",
        status: "failed",
        source: "库存预警",
        time: "14:21:45",
        duration: "31.2 秒",
      },
      {
        id: "RUN-20261230-0125",
        name: "客户报价生成",
        status: "completed",
        source: "手动发起",
        time: "14:16:02",
        duration: "24.8 秒",
      },
      {
        id: "RUN-20261230-0124",
        name: "订单录入与审核",
        status: "completed",
        source: "业务事件",
        time: "13:58:37",
        duration: "2 分 46 秒",
      },
    ];
    const labels = {
      waiting: ["等待处理", "amber"],
      completed: ["已完成", ""],
      failed: ["执行异常", "red"],
      cancelled: ["已取消", "gray"],
    };
    const visible = rows.filter(
      (r) =>
        (recordFilter === "all" || r.status === recordFilter) &&
        (r.name + r.id).toLowerCase().includes(recordSearch.toLowerCase()),
    );
    app.innerHTML =
      topbar("执行记录") +
      `<section class="page-scroll">${head(
        "执行记录",
        "查看节点进度、输入输出和人工处理记录，定位执行中的问题。",
        btn("刷新", "refresh-records", "refresh"),
      )}<div class="record-panel"><div class="table-toolbar"><strong style="font-size:12px">全部执行</strong><select id="record-filter" aria-label="执行状态">${[
        ["all", "全部状态"],
        ["waiting", "等待处理"],
        ["completed", "已完成"],
        ["failed", "执行异常"],
        ["cancelled", "已取消"],
      ]
        .map(
          ([v, label]) =>
            `<option value="${v}" ${
              recordFilter === v ? "selected" : ""
            }>${label}</option>`,
        )
        .join("")}</select><label class="search">${icon(
        "search",
      )}<input id="record-search" value="${esc(
        recordSearch,
      )}" placeholder="搜索流程或执行编号" aria-label="搜索执行记录"></label></div><div class="table-scroll"><table><thead><tr><th>工作流 / 执行编号</th><th>状态</th><th>触发方式</th><th>开始时间</th><th>耗时 / 当前环节</th><th>操作</th></tr></thead><tbody>${
        visible
          .map(
            (r) =>
              `<tr><td><strong>${esc(r.name)}</strong><small class="mono">${
                r.id
              }</small></td><td>${pill(...labels[r.status])}</td><td>${
                r.source
              }</td><td>2026-12-30 ${r.time}</td><td>${
                r.duration
              }</td><td>${btn(
                "查看详情",
                r.id === state.runId ? "open-run" : "record-detail",
                "arrow",
                "text small",
                `data-id="${r.id}" data-status="${r.status}" data-name="${r.name}"`,
              )}</td></tr>`,
          )
          .join("") ||
        '<tr><td colspan="6">没有符合筛选条件的执行记录</td></tr>'
      }</tbody></table></div></div><div class="list-footnote"><span>共 ${
        visible.length
      } 条示例记录</span><span>服务器时区 Asia/Shanghai</span></div></section>`;
  }
  function renderRun() {
    const task = state.tasks[0],
      completed = state.runStatus === "completed",
      returned = state.runStatus === "returned",
      cancelled = state.runStatus === "cancelled";
    const title = completed
      ? "订单已审核并提交"
      : returned
      ? "等待修订原订单草稿"
      : cancelled
      ? "流程已取消"
      : "等待订单审核";
    const steps = [
      ["start", "接收订单资料", "附件与客户信息已就绪"],
      ["agent", "智能体提取与核验", "订单处理专家 · 提取 6 项业务字段"],
      ["tool", "创建订单草稿", task.document + " · v" + task.version],
      [
        returned ? "supplement" : "approval",
        returned ? "修订原订单草稿" : "人工审核",
        completed
          ? "李明已批准 · 审核版本已锁定"
          : returned
          ? "沿用原单据 ID，修改后重新审核"
          : cancelled
          ? "已取消待办"
          : "李明 · 等待处理",
      ],
      [
        "tool",
        "提交正式订单",
        completed ? "SO-20261230-0086 · 提交成功" : "审核通过后执行",
      ],
      ["end", "处理完成", completed ? "已记录业务结果" : "等待上游节点"],
    ];
    app.innerHTML =
      topbar("执行详情") +
      `<section class="page-scroll">${head(
        state.runName,
        state.runId + " · 发起人 李明 · 业务测试环境",
        `<a class="button" href="#records">${icon("list")}全部记录</a>${
          !completed && !cancelled ? btn("取消执行", "cancel-run", "stop") : ""
        }`,
      )}<div class="run-banner ${
        completed ? "completed" : ""
      }"><span class="type-icon">${icon(
        completed ? "check" : cancelled ? "stop" : "clock",
      )}</span><div><strong>${title}</strong><p>${
        completed
          ? "正式订单号 SO-20261230-0086 · 全流程处理完成"
          : returned
          ? "退回意见已记录，修订后重新校验并发起审核。"
          : cancelled
          ? "本次示例执行已停止，尚未提交正式订单。"
          : "资料提取与基础核验已完成，请确认订单后继续提交。"
      }</p></div>${
        !completed && !cancelled
          ? btn(
              returned ? "去修订草稿" : "去处理待办",
              returned ? "revise-document" : "open-task",
              "arrow",
              "",
              'data-id="T-1028"',
            )
          : ""
      }</div><div class="run-grid"><div class="panel"><div class="panel-title"><div class="tabs">${[
        ["path", "执行路径"],
        ["input", "输入数据"],
        ["output", "输出结果"],
      ]
        .map(
          ([v, label]) =>
            `<button data-action="run-tab" data-value="${v}" class="${
              runTab === v ? "active" : ""
            }">${label}</button>`,
        )
        .join("")}</div><small>示例执行</small></div>${
        runTab === "path"
          ? `<div class="run-flow">${steps
              .map(
                ([type, name, desc], i) =>
                  `${
                    i ? '<div class="run-connector"></div>' : ""
                  }<div class="run-step ${
                    !completed && i === 3
                      ? "waiting"
                      : !completed && i > 3
                      ? "future"
                      : ""
                  }">${typeIcon(type)}<div><strong>${name}</strong><small>${esc(
                    desc,
                  )}</small></div>${icon(
                    completed || i < 3 ? "check" : "clock",
                  )}</div>`,
              )
              .join("")}</div>`
          : `<div class="panel-body"><pre class="code-output">${esc(
              JSON.stringify(
                runTab === "input"
                  ? {
                      attachment: "订单资料_20261230.xlsx",
                      customer: task.customer,
                      requested_date: "2027-01-05",
                      source: "prototype_fixture",
                    }
                  : {
                      document_id: task.document,
                      document_version: task.version,
                      status: state.runStatus,
                      order_no: completed ? "SO-20261230-0086" : null,
                      missing_fields: [],
                    },
                null,
                2,
              ),
            )}</pre></div>`
      }</div><div class="run-right"><div class="panel"><div class="panel-title">执行信息 ${pill(
        completed ? "已完成" : cancelled ? "已取消" : "等待处理",
        completed ? "" : "amber",
      )}</div><div class="panel-body"><dl class="key-value"><dt>当前节点</dt><dd>${
        completed
          ? "处理完成"
          : returned
          ? "修订原订单草稿"
          : cancelled
          ? "已取消"
          : "人工审核"
      }</dd><dt>业务单据</dt><dd class="mono">${
        task.document
      }</dd><dt>数据版本</dt><dd>v${
        task.version
      }</dd><dt>执行专家</dt><dd>订单处理专家</dd><dt>业务连接</dt><dd>ERP 测试环境</dd><dt>时区</dt><dd>Asia/Shanghai</dd><dt>开始时间</dt><dd>2026-12-30 14:32:18</dd></dl></div></div><div class="panel"><div class="panel-title">处理动态<small>按执行顺序</small></div><div class="timeline"><div class="timeline-item">李明发起流程<small>14:32:18 · 上传订单资料</small></div><div class="timeline-item">订单提取与资料匹配完成<small>14:32:24 · 必填字段完整</small></div><div class="timeline-item">订单草稿已生成<small>14:32:26 · 幂等键已绑定</small></div>${state.audit
        .map(
          (a) =>
            `<div class="timeline-item">${esc(a.text)}<small>${esc(
              a.detail,
            )}</small></div>`,
        )
        .join("")}<div class="timeline-item current">${title}<small>${
        completed
          ? "已生成正式订单"
          : returned
          ? "等待发起人处理"
          : cancelled
          ? "待办已撤销"
          : "14:32:27 · 待办已送达李明"
      }</small></div></div></div></div></div></section>`;
  }
  function documentMarkup(task) {
    const stock = task.id === "T-1027",
      purchase = task.id === "T-1026";
    const itemRows = stock
      ? [
          [
            "工业控制模块",
            "MAT-001028",
            "账面 100 件",
            "实盘 98 件",
            "差异 -2 件",
          ],
        ]
      : purchase
      ? [
          [
            "工业控制模块",
            "MAT-001028",
            "采购 100 件",
            "收货 100 件",
            "数量一致",
          ],
          [
            "数据连接组件",
            "MAT-001036",
            "采购 200 件",
            "收货 200 件",
            "数量一致",
          ],
        ]
      : [
          ["工业控制模块", "MAT-001028", "100 件", "¥168.00", "¥16,800.00"],
          ["数据连接组件", "MAT-001036", "200 件", "¥40.00", "¥8,000.00"],
        ];
    return `<div class="notice ${stock ? "amber" : ""}">${icon(
      stock ? "alert" : "shield",
    )}${
      stock
        ? "发现账面库存与盘点数量不一致，请核对差异原因后确认处置建议。"
        : "智能体已完成往来单位、物料编码与数量校验。请核对内容后作出审核决定。"
    }</div><div class="content-heading">${
      stock ? "差异单信息" : purchase ? "采购核验信息" : "单据基本信息"
    }<span>数据版本 v${task.version}</span></div><div class="order-info">${[
      ["客户 / 往来单位", task.customer],
      ["业务单据 ID", task.document],
      [
        "业务部门",
        stock ? "仓储管理部" : purchase ? "采购管理部" : "华东销售部",
      ],
      ["期望交付日期", "2027-01-05"],
      ["业务负责人", "张晓 · 业务专员"],
      ["来源", "智能体提取 / 业务资料核验"],
    ]
      .map(
        ([label, value]) =>
          `<div><label>${label}</label><strong>${esc(value)}</strong></div>`,
      )
      .join("")}</div><div class="content-heading">${
      stock ? "库存差异明细" : purchase ? "采购核验明细" : "订单明细"
    }<span>${
      stock ? "数量单位 · 件" : "金额单位 · 人民币"
    }</span></div><div class="order-table"><table><thead><tr>${(stock
      ? ["物料名称 / 编码", "账面库存", "盘点库存", "差异数量"]
      : purchase
      ? ["物料名称 / 编码", "采购数量", "收货数量", "核验结果"]
      : ["物料名称 / 编码", "数量", "单价", "金额"]
    )
      .map((h) => `<th>${h}</th>`)
      .join("")}</tr></thead><tbody>${itemRows
      .map(
        ([name, code, a, b, c]) =>
          `<tr><td><strong>${name}</strong><small>${code}</small></td><td>${a}</td><td>${b}</td><td>${c}</td></tr>`,
      )
      .join("")}</tbody></table>${
      stock
        ? ""
        : `<div class="order-total"><span>合计</span><strong>¥24,800.00</strong></div>`
    }</div><div class="attachment">${icon("file")}<div><strong>${
      stock ? "库存盘点资料" : purchase ? "采购核验资料" : "订单资料"
    }_20261230.xlsx</strong><small>示例附件 · 28 KB · 发起人上传</small></div>${btn(
      "预览",
      "preview-file",
      "file",
      "small text",
      `data-id="${task.id}"`,
    )}</div>`;
  }
  function renderTasks() {
    const tasks = state.tasks.filter((t) =>
      taskTab === "pending"
        ? ["pending", "returned"].includes(t.status)
        : ["approved", "cancelled"].includes(t.status),
    );
    const task = tasks.find((t) => t.id === selectedTask) || tasks[0];
    if (task) selectedTask = task.id;
    app.innerHTML =
      topbar("我的待办") +
      `<section class="page-scroll">${head(
        "我的待办",
        "智能体负责整理与核验，你来确认关键业务决策。",
      )}<div class="tasks-layout"><aside class="task-list"><div class="tabs">${[
        ["pending", "待处理"],
        ["processed", "已处理"],
      ]
        .map(
          ([v, label]) =>
            `<button data-action="task-tab" data-value="${v}" class="${
              taskTab === v ? "active" : ""
            }">${label}<span>${
              v === "pending"
                ? pendingCount()
                : state.tasks.length - pendingCount()
            }</span></button>`,
        )
        .join("")}</div>${
        tasks
          .map(
            (t) =>
              `<button class="task-card ${
                selectedTask === t.id ? "active" : ""
              }" data-action="select-task" data-id="${
                t.id
              }"><div class="task-card-top">${pill(
                t.status === "returned"
                  ? "待修订"
                  : t.status === "approved"
                  ? "已批准"
                  : t.status === "cancelled"
                  ? "已取消"
                  : "待审核",
                ["pending", "returned"].includes(t.status) ? "amber" : "",
              )}<span class="mono">${t.id}</span></div><strong>${esc(
                t.title,
              )}</strong><p>${esc(
                t.flow,
              )}</p><div class="task-card-footer"><span>发起人 张晓</span><span>今天 14:32</span></div></button>`,
          )
          .join("") || '<div class="empty-state">暂无事项</div>'
      }</aside>${
        task
          ? `<article class="task-detail"><header class="task-detail-header">${pill(
              task.status === "approved"
                ? "审核通过"
                : task.status === "returned"
                ? "等待修订"
                : task.status === "cancelled"
                ? "已取消"
                : "人工审核",
              task.status === "approved" ? "" : "amber",
            )}<h2>${esc(task.title)}</h2><p>${task.id} · ${esc(
              task.flow,
            )} · 由业务专家转交</p><div class="tabs">${[
              ["document", "单据内容"],
              ["history", "处理记录"],
            ]
              .map(
                ([v, label]) =>
                  `<button data-action="task-detail-tab" data-value="${v}" class="${
                    taskDetailTab === v ? "active" : ""
                  }">${label}</button>`,
              )
              .join("")}</div></header><div class="task-content">${
              taskDetailTab === "document"
                ? documentMarkup(task) +
                  (task.status === "pending"
                    ? field(
                        "审核意见",
                        '<textarea class="review-text" id="review-comment" placeholder="填写核验结论；退回时请说明需要修改的内容"></textarea>',
                      )
                    : `<div class="notice ${
                        task.status === "returned" ? "amber" : ""
                      }">${icon("message")}${esc(
                        task.comment || "本任务已处理。",
                      )}</div>`)
                : `<div class="timeline"><div class="timeline-item">张晓提交业务资料<small>今天 14:32 · 发起流程</small></div><div class="timeline-item">专家提取与核验完成<small>今天 14:32 · 数据版本 v${
                    task.version
                  }</small></div>${
                    task.id === "T-1028"
                      ? state.audit
                          .map(
                            (a) =>
                              `<div class="timeline-item">${esc(
                                a.text,
                              )}<small>${esc(a.detail)}</small></div>`,
                          )
                          .join("")
                      : ""
                  }<div class="timeline-item current">${
                    task.status === "pending"
                      ? "等待李明审核"
                      : task.status === "returned"
                      ? "等待发起人修订原草稿"
                      : "任务已处理"
                  }<small>${esc(
                    task.comment || "审批意见将记录在此处",
                  )}</small></div></div>`
            }</div><footer class="review-footer"><span>审核绑定单据 v${
              task.version
            }</span>${
              task.status === "pending"
                ? btn(
                    "退回修订",
                    "return-task",
                    "undo",
                    "",
                    `data-id="${task.id}"`,
                  ) +
                  btn(
                    "批准并继续",
                    "approve-task",
                    "check",
                    "primary",
                    `data-id="${task.id}"`,
                  )
                : task.status === "returned"
                ? btn(
                    "演示修订后重新送审",
                    "revise-document",
                    "edit",
                    "primary",
                    `data-id="${task.id}"`,
                  )
                : btn("查看处理记录", "show-task-history", "clock")
            }</footer></article>`
          : `<div class="panel empty-state"><img src="${mascot}" alt="鼎呱呱智能体"><h3>当前没有待处理事项</h3><p>新的人工审核任务会出现在这里。</p></div>`
      }</div></section>`;
    document.getElementById("nav-task-count").textContent = pendingCount();
  }
  function reviewTask(id, approved) {
    const comment =
      document.getElementById("review-comment")?.value.trim() || "";
    if (!approved && !comment) {
      toast("请填写退回意见，说明需要修改的内容", true);
      document.getElementById("review-comment")?.focus();
      return;
    }
    showModal(
      approved ? "确认批准并继续执行？" : "确认退回原单据？",
      `<p class="modal-copy">${
        approved
          ? "流程将使用当前审核的数据版本继续执行，并记录审核人和审核意见。"
          : "流程进入原单据修订环节，沿用单据 ID。修订后重新核验并审核。"
      }</p><div class="notice ${approved ? "" : "amber"}">${icon("file")}${
        state.tasks.find((t) => t.id === id).document
      }</div>${
        comment ? `<p class="modal-copy">审核意见 · ${esc(comment)}</p>` : ""
      }`,
      btn("取消", "close-modal") +
        btn(
          approved ? "确认批准" : "确认退回",
          "confirm-review",
          approved ? "check" : "undo",
          "primary",
          `data-id="${id}" data-approved="${approved}"`,
        ),
    );
    modal.dataset.reviewComment = comment;
  }
  const actions = {
    reset: () =>
      showModal(
        "重置演示数据？",
        '<p class="modal-copy">将清除原型中保存的草稿、审核记录与试运行状态，恢复初始示例。</p>',
        btn("取消", "close-modal") +
          btn("重置演示", "confirm-reset", "refresh", "primary"),
      ),
    "confirm-reset": () => {
      state = freshState();
      persist();
      dirty = false;
      history = [];
      future = [];
      closeModal();
      location.hash = "flows";
      render();
      toast("演示数据已重置");
    },
    "flow-filter": (el) => {
      filter = el.dataset.value;
      renderFlows();
    },
    "new-flow": () => newFlow(),
    templates: templates,
    "use-template": (el) => newFlow(el.dataset.id),
    "create-flow": (el) => {
      const form = document.getElementById("new-flow-form");
      if (!form.reportValidity()) return;
      const data = Object.fromEntries(new FormData(form)),
        template =
          initialFlows.find((f) => f.id === el.dataset.id) || initialFlows[0],
        id = "flow-" + Date.now().toString(36);
      state.flows.unshift({
        ...structuredClone(template),
        ...data,
        id,
        code: "WF-CUSTOM-" + String(state.flows.length + 1).padStart(3, "0"),
        status: "draft",
        enabled: false,
        version: "0.1",
        runs: 0,
      });
      if (el.dataset.id === "order") state.graphs[id] = orderGraph();
      if (!el.dataset.id)
        state.graphs[id] = {
          nodes: [
            {
              id: "start",
              type: "start",
              name: "开始",
              x: 80,
              y: 100,
              caption: "手动表单触发",
            },
            {
              id: "end",
              type: "end",
              name: "结束",
              x: 430,
              y: 100,
              caption: "流程结束",
            },
          ],
          edges: [],
        };
      selectedNode = el.dataset.id === "order" ? "extract" : "start";
      persist();
      closeModal();
      location.hash = "editor/" + id;
    },
    "edit-flow": (el) => {
      history = [];
      future = [];
      selectedNode = el.dataset.id === "order" ? "extract" : null;
      location.hash = "editor/" + el.dataset.id;
    },
    "toggle-flow": (el) => {
      const f = state.flows.find((f) => f.id === el.dataset.id);
      if (f.status === "draft") {
        toast("草稿需校验并发布后才能启用", true);
        return;
      }
      f.enabled = !f.enabled;
      persist();
      renderFlows();
      toast(f.enabled ? "流程已启用" : "流程已停用，已有执行继续处理");
    },
    "test-flow": (el) => testDialog(el.dataset.id),
    "start-run": startRun,
    "close-modal": closeModal,
    "close-inspector": () => {
      selectedNode = null;
      drawCanvas();
      renderInspector();
    },
    "inspector-tab": (el) => {
      if (inspectorTab === "config" && !saveNode(false)) return;
      inspectorTab = el.dataset.value;
      renderInspector();
    },
    "save-node": () => saveNode(),
    "add-node": (el) => addNode(el.dataset.type),
    "delete-node": () => {
      const n = graph().nodes.find((n) => n.id === selectedNode);
      if (n)
        showModal(
          "删除节点？",
          `<p class="modal-copy">将删除「${esc(n.name)}」及其相关连线。</p>`,
          btn("取消", "close-modal") +
            btn("删除节点", "confirm-delete-node", "trash", "danger"),
        );
    },
    "confirm-delete-node": () => {
      remember();
      graph().nodes = graph().nodes.filter((n) => n.id !== selectedNode);
      graph().edges = graph().edges.filter(
        (e) => !e.slice(0, 2).includes(selectedNode),
      );
      selectedNode = null;
      closeModal();
      drawCanvas();
      renderInspector();
      toast("节点与相关连线已删除");
    },
    undo: () => {
      if (!history.length) {
        toast("没有可撤销的操作");
        return;
      }
      future.push(JSON.stringify(graph()));
      state.graphs[currentFlow] = JSON.parse(history.pop());
      drawCanvas();
      renderInspector();
    },
    redo: () => {
      if (!future.length) {
        toast("没有可重做的操作");
        return;
      }
      history.push(JSON.stringify(graph()));
      state.graphs[currentFlow] = JSON.parse(future.pop());
      drawCanvas();
      renderInspector();
    },
    "zoom-in": () => zoom(1.15),
    "zoom-out": () => zoom(1 / 1.15),
    fit: fitCanvas,
    validate: validate,
    "locate-node": (el) => {
      selectedNode = el.dataset.id;
      closeModal();
      drawCanvas();
      renderInspector();
      const n = graph().nodes.find((n) => n.id === selectedNode),
        s = document.getElementById("canvas-stage");
      view.x = s.clientWidth / 2 - (n.x + 111) * view.scale;
      view.y = s.clientHeight / 2 - (n.y + 48) * view.scale;
      applyView();
    },
    "save-draft": () => {
      if (selectedNode && !saveNode(false)) return;
      dirty = false;
      persist();
      document.getElementById("save-status").textContent = "· 已保存到本机原型";
      document.querySelector(".editor-heading small").textContent =
        flow().code + " · v" + flow().version + " · 草稿已保存";
      toast("草稿已保存，可刷新页面继续查看");
    },
    variables: () => {
      const ancestors = new Set();
      function collect(id) {
        graph()
          .edges.filter((e) => e[1] === id)
          .forEach(([source]) => {
            if (!ancestors.has(source) && source !== selectedNode) {
              ancestors.add(source);
              collect(source);
            }
          });
      }
      collect(selectedNode);
      const options = [
        "input.attachment",
        ...graph()
          .nodes.filter((n) => ancestors.has(n.id))
          .map((n) => n.id + ".output"),
      ];
      showModal(
        "选择输入变量",
        `<p class="modal-copy">选择流程输入或上游节点提供的字段。</p>${options
          .map(
            (v) =>
              `<button class="variable-option" data-action="select-variable" data-value="${v}"><span>${icon(
                "variable",
              )} ${v}</span><small>点击引用</small></button>`,
          )
          .join("")}`,
      );
    },
    "select-variable": (el) => {
      remember();
      graph().nodes.find((n) => n.id === selectedNode).variable =
        el.dataset.value;
      closeModal();
      renderInspector();
    },
    versions: () =>
      showModal(
        "版本记录",
        `<p class="modal-copy">发布版本用于正式运行，画布中的编辑先保存为草稿。</p>${[
          flow().version,
          "1.2",
          "1.1",
        ]
          .map(
            (v, i) =>
              `<div class="version-item">${typeIcon("end")}<div><strong>v${v} ${
                i === 0 ? "· 当前版本" : ""
              }</strong><p>${
                [
                  "完善审核退回与原草稿修订路径",
                  "增加客户与物料资料匹配",
                  "增加审核人配置",
                ][i]
              }</p><small>李明 · 2026-12-${
                30 - i * 3
              } 14:00 · 示例记录</small></div></div>`,
          )
          .join("")}`,
      ),
    publish: () => {
      if (!saveNode(false)) return;
      if (issues().length) {
        validate();
        return;
      }
      showModal(
        "发布工作流",
        '<p class="modal-copy">生成新的发布版本。已有执行继续使用发起时的版本，新发起的执行使用最新版本。</p>' +
          field(
            "发布说明",
            '<textarea id="release-note" rows="3">完善节点配置与审核退回路径</textarea>',
          ),
        btn("取消", "close-modal") +
          btn("确认发布", "confirm-publish", "upload", "primary"),
      );
    },
    "confirm-publish": () => {
      const f = flow(),
        [major, minor] = f.version.split(".").map(Number);
      f.version = `${major || 1}.${minor + 1}`;
      f.status = "published";
      f.enabled = true;
      dirty = false;
      persist();
      closeModal();
      renderEditor();
      toast("示例流程 v" + f.version + " 已发布");
    },
    "refresh-records": () => {
      renderRecords();
      toast("示例执行记录已刷新");
    },
    "open-run": () => {
      location.hash = "run/current";
    },
    "record-detail": (el) => {
      const failed = el.dataset.status === "failed";
      showModal(
        el.dataset.name + " · 执行详情",
        `<div class="notice ${failed ? "amber" : ""}">${icon(
          failed ? "alert" : "check",
        )}${
          failed
            ? "查询库存接口超时，流程停在查询节点。"
            : "流程已完成，结果已回写业务系统。"
        }</div><dl class="key-value"><dt>执行编号</dt><dd>${
          el.dataset.id
        }</dd><dt>当前节点</dt><dd>${
          failed ? "WMS · 查询库存" : "处理完成"
        }</dd><dt>错误分类</dt><dd>${
          failed ? "可重试的只读查询超时" : "无"
        }</dd></dl><p class="modal-copy" style="margin-top:20px">${
          failed
            ? "处理方式示例：检查业务连接后从失败节点重试；写入操作需先查询执行结果。"
            : "此为历史示例记录。第一条记录可体验完整审核过程。"
        }</p>`,
        btn("关闭", "close-modal") +
          (failed ? btn("模拟重试", "retry-record", "refresh", "primary") : ""),
      );
    },
    "retry-record": () => {
      closeModal();
      toast("示例查询重试成功，库存信息已获取");
    },
    "run-tab": (el) => {
      runTab = el.dataset.value;
      renderRun();
    },
    "open-task": (el) => {
      selectedTask = el.dataset.id || "T-1028";
      taskTab = "pending";
      taskDetailTab = "document";
      location.hash = "tasks";
      render();
    },
    "task-tab": (el) => {
      taskTab = el.dataset.value;
      renderTasks();
    },
    "select-task": (el) => {
      selectedTask = el.dataset.id;
      taskDetailTab = "document";
      renderTasks();
    },
    "task-detail-tab": (el) => {
      taskDetailTab = el.dataset.value;
      renderTasks();
    },
    "show-task-history": () => {
      taskDetailTab = "history";
      renderTasks();
    },
    "preview-file": (el) => {
      const t = state.tasks.find((t) => t.id === el.dataset.id);
      showModal(
        "业务附件预览 · 示例",
        `<p class="modal-copy">演示业务资料摘要，实际附件在接入后读取。</p><pre class="code-output">${esc(
          JSON.stringify(
            {
              document_id: t.document,
              customer: t.customer,
              material: "工业控制模块",
              quantity: 100,
              requested_date: "2027-01-05",
            },
            null,
            2,
          ),
        )}</pre>`,
        btn("返回审核", "close-modal"),
        true,
      );
    },
    "approve-task": (el) => reviewTask(el.dataset.id, true),
    "return-task": (el) => reviewTask(el.dataset.id, false),
    "confirm-review": (el) => {
      const t = state.tasks.find((t) => t.id === el.dataset.id),
        approved = el.dataset.approved === "true";
      t.status = approved ? "approved" : "returned";
      t.comment =
        modal.dataset.reviewComment || "审核通过，按当前版本继续执行。";
      if (t.id === "T-1028") {
        state.runStatus = approved ? "completed" : "returned";
        state.audit.push({
          text: "李明" + (approved ? "批准" : "退回") + "单据 v" + t.version,
          detail: t.comment,
        });
      }
      persist();
      closeModal();
      if (approved) taskTab = "processed";
      render();
      toast(
        approved
          ? "审核已批准，示例流程已继续执行"
          : "已退回原单据，等待发起人修订",
      );
    },
    "revise-document": (el) => {
      const t = state.tasks.find((t) => t.id === (el.dataset.id || "T-1028"));
      showModal(
        "修订原单据",
        `<p class="modal-copy">模拟发起人修订同一张单据。保存后数据版本增加，并重新进入审核。</p><div class="notice amber">${icon(
          "file",
        )}${t.document} · v${t.version} → v${t.version + 1}</div>${field(
          "修订说明",
          '<textarea id="revision-note" rows="3" placeholder="例如：已补充交付地址并核对交期" required></textarea>',
        )}`,
        btn("取消", "close-modal") +
          btn(
            "保存并重新送审",
            "confirm-revision",
            "check",
            "primary",
            `data-id="${t.id}"`,
          ),
      );
    },
    "confirm-revision": (el) => {
      const note = document.getElementById("revision-note");
      if (!note.reportValidity()) return;
      const t = state.tasks.find((t) => t.id === el.dataset.id);
      t.version++;
      t.status = "pending";
      t.comment = "";
      if (t.id === "T-1028") {
        state.runStatus = "waiting";
        state.audit.push({
          text: "原草稿修订为 v" + t.version + "，重新送审",
          detail: note.value,
        });
      }
      persist();
      closeModal();
      taskTab = "pending";
      selectedTask = t.id;
      location.hash = "tasks";
      render();
      toast("同一单据已重新送审，数据版本已更新");
    },
    "cancel-run": () =>
      showModal(
        "取消本次执行？",
        '<p class="modal-copy">取消当前等待中的示例流程，同时撤销待审核任务。</p>',
        btn("保留执行", "close-modal") +
          btn("确认取消", "confirm-cancel-run", "stop", "danger"),
      ),
    "confirm-cancel-run": () => {
      state.runStatus = "cancelled";
      state.tasks[0].status = "cancelled";
      persist();
      closeModal();
      render();
      toast("执行已取消，待办已撤销");
    },
  };
  document.addEventListener("click", (event) => {
    const port = event.target.closest("[data-port]");
    if (port) {
      if (port.dataset.port === "out") {
        connecting = port.dataset.id;
        drawCanvas();
        document.getElementById("canvas-stage").classList.add("connecting");
        toast("再点击目标节点左侧的连接点");
      } else if (connecting && connecting !== port.dataset.id) {
        if (
          !graph().edges.some(
            (e) => e[0] === connecting && e[1] === port.dataset.id,
          )
        ) {
          remember();
          graph().edges.push([connecting, port.dataset.id, ""]);
          toast("节点已连接");
        }
        connecting = null;
        document.getElementById("canvas-stage").classList.remove("connecting");
        drawCanvas();
      }
      return;
    }
    const el = event.target.closest("[data-action]");
    if (el && actions[el.dataset.action]) actions[el.dataset.action](el);
    if (event.target.classList.contains("modal-backdrop")) closeModal();
  });
  document.addEventListener("input", (event) => {
    if (event.target.id === "flow-search") {
      search = event.target.value;
      document.getElementById("flow-grid").innerHTML = flowCards();
      document.getElementById("result-count").textContent =
        filteredFlows().length + " 个工作流 · 仅显示有权限访问的流程";
    }
    if (event.target.id === "record-search") {
      const caret = event.target.selectionStart;
      recordSearch = event.target.value;
      renderRecords();
      const input = document.getElementById("record-search");
      input.focus();
      input.setSelectionRange(caret, caret);
    }
  });
  document.addEventListener("change", (event) => {
    if (event.target.id === "category") {
      category = event.target.value;
      document.getElementById("flow-grid").innerHTML = flowCards();
      document.getElementById("result-count").textContent =
        filteredFlows().length + " 个工作流 · 仅显示有权限访问的流程";
    }
    if (event.target.id === "record-filter") {
      recordFilter = event.target.value;
      renderRecords();
    }
    if (event.target.id === "test-file" && event.target.files[0])
      document.getElementById("sample-filename").textContent =
        event.target.files[0].name + " · 本地选择";
  });
  document.addEventListener("submit", (event) => event.preventDefault());
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      closeModal();
      connecting = null;
      document.getElementById("canvas-stage")?.classList.remove("connecting");
    }
    if (event.key === "Tab" && modal.firstChild) {
      const items = [
        ...modal.querySelectorAll("button,input,textarea,select,[href]"),
      ].filter((el) => !el.disabled);
      if (
        items.length &&
        event.shiftKey &&
        (document.activeElement === items[0] ||
          document.activeElement.classList.contains("modal"))
      ) {
        event.preventDefault();
        items.at(-1).focus();
      } else if (
        items.length &&
        !event.shiftKey &&
        document.activeElement === items.at(-1)
      ) {
        event.preventDefault();
        items[0].focus();
      }
    }
    if (event.target.closest("input,textarea,select")) return;
    if (
      (event.key === "Enter" || event.key === " ") &&
      event.target.matches(".canvas-node")
    ) {
      event.preventDefault();
      selectedNode = event.target.dataset.node;
      drawCanvas();
      renderInspector();
    }
    if (
      (event.metaKey || event.ctrlKey) &&
      event.key.toLowerCase() === "s" &&
      location.hash.startsWith("#editor")
    ) {
      event.preventDefault();
      actions["save-draft"]();
    }
  });
  window.addEventListener("hashchange", render);
  window.addEventListener("resize", () => {
    if (location.hash.startsWith("#editor")) fitCanvas();
  });
  render();
})();
