# MindStudio 2027 交互演示底座

本 demo 现维护于 InsightChat 仓库的 `demo/`。图标统一引用 `../src/pic/icon/`；示例工具清单、构造数据与截图说明均随本目录保存，不依赖私有规划仓。

GitHub Pages 从仓库根目录发布后，入口为 `https://lovebearanddonkey.github.io/InsightChat/demo/`；源码中的相对路径同时支持本地服务器与该项目子路径。

本地、无构建步骤的 HTML/CSS/JS 原型。请通过本地服务器打开，以启用真正的 Monaco 编辑器及其 worker：

```powershell
# 在仓库根目录运行，需要 Node.js
node demo/server.cjs
```

访问 http://127.0.0.1:2027/demo/ 。可在命令后添加其他端口。

### FSDP Turbo 训练加速与显存寻优

在 VS Code 聊天欢迎页选「训练加速与显存寻优」，发送预填问题。回复比较三套策略，末尾的链接会在编辑区打开策略地图并收起工程侧栏。策略地图默认进入内存仿真并选中第一张推荐卡。切换推荐或调整自定义范围后，点击「应用方案」，即可把所选策略和复验要求填入聊天框。指标来自策略地图的合成案例。

FSDP Turbo 与 msModeling WebView 优先加载 GitHub Pages 发布版。线上不可用时使用随包快照。FSDP Turbo 快照与其他资源一起通过 `npm run sync:demo-assets` 从上游源文件生成。

### msModeling 推理性能仿真

在 VS Code 聊天欢迎页选「推理性能仿真」，发送预填的 Qwen3-32B 问题。回复展示分析和候选对比表，末尾链接自动在编辑区打开仿真评估并收起工程树。可在图表和候选表中切换方案，再选「直接复测候选」→「应用实验计划」。当前方案的 JSON 会填入聊天框，确认并发送后可打开修复回答中的「代码变更」卡片。聊天对比数据来自同一嵌入页面的构造仿真。

资源随 `npm run sync:demo-assets` 生成与校验。详见[上游页面同步](../docs/demo-assets-sync.md)。

### MindSpeed MCP 实时配置演示

右侧“检查当前训练配置”卡片只填写自然语言问题，不要求用户指定 MCP；点击发送时读取当前 VS Code 文件与同目录的 `.sh` / `.ssh`、JSON、YAML 配置，包括未保存的编辑内容。当前演示由前端按配置检查意图路由到真实 MCP stdio 连接，调用 `parse_training_config`，只有工具就绪时继续 `validate_parallel_config`；这不是大模型自主选工具的实现。回答给出简短结论与工作台链接，同时打开 VS Code Webview；来源、模型配置和本次解析值随链接交接，工作台的计算继续通过 MCP 执行。其他故事仍为构造回放，不启动训练或 SSH。

使用本机 Live Server 打开页面时，页面会优先探测并连接 `http://127.0.0.1:2027` 的真实 MCP 后端。GitHub Pages 不会尝试连接访问者的本机后端。默认 MCP 项目为相邻的 `../mindspeed-config-mcp`，可用 `MINDSPEED_CONFIG_MCP_ROOT` 指定其他路径；真实 MCP 模式须已安装依赖并完成 `npm run build:ui`。

MCP 连接或调用失败时，demo 自动打开静态工作台，以 `postMessage` 交接当前文件夹的配置内容，复用页面打包的 `config-core` 解析与静态校验。公开站点优先使用 `https://lovebearanddonkey.github.io/mindspeed-config-mcp/config-relation-plane-mindspeed-config-mcp.html`；该地址不可用、版本过旧或未响应时，使用随 demo 保存的 `vendor/mindspeed/index.html`。本地预览直接使用随附包。两端都核对消息来源窗口、origin 和请求编号。回答明确标注“页面本地校验”，不会宣称 MCP 已调用；输入不全时不报告完整通过。Webview 中导入、拓扑、规划、报告和快照继续使用页面计算核心。

因此只发布 InsightChat 静态文件也能演示校验，无需公开 MCP 凭据。部署到项目子路径时保留整个 `demo/vendor/mindspeed/` 目录；结论链接在当前 demo 会话内可重新打开并恢复当次发送内容。若需指定其他工作台地址，可在 `mindspeed-pages.js` 加载前设置 `window.MINDSPEED_DEMO_WORKBENCH_URL`（目标须支持本次页面通信协议并信任宿主 origin）。更新规则或界面后，在 MCP 仓库运行 `npm run package:github-pages`，再在 InsightChat 运行 `node tools/sync-mindspeed-pages.cjs` 同步经过 SHA-256 核对的完整静态包。腾讯云发布与此独立。

`ConfigTest/07_mindspeed_128rank_experiment/` 是现有“128Rank-实验配置”的完整契约样例：DP16、PP4、TP2、CP1、切出式 EP8，46 层按 `[12,12,11,11]` 分配，GBS384。训练 JSON 与模型 JSON 联合解析后无缺失必填项、无来源冲突、无并行规则错误或警告；这表示静态校验通过，不能代替实机训练验证。

01 的第三栏自动采用经过规则与理论容量复验的候选：优先保持原有 256 Rank 和 DP64，将 EP128 调整为 EP64，并预填需确认的前置 Dense 层数 2。缺口补充保留普通样式；改动输入配置时显示黄色“源配置解析值：xx”及黄色表单框，切换方案或恢复原值后同步更新。交接保留本次 MindSpeed 规则口径，确认应用前不修改原文件。

重新生成 07 后运行 `node tools/build-demo-training-configs.cjs` 更新工程文件索引；`node --test demo/mindspeed-bridge.test.cjs` 覆盖真实 MCP 调用、07 正例、未保存负例与输入缺口。

Windows 下也可双击 `启动预览.cmd` 启动服务器，然后打开上述地址。

不要用 `file://` 地址评估编辑器观感：直接双击 HTML 时，为避开浏览器的文件安全限制，编辑区会回退为简易文本编辑层。

窗口拖动按 `requestAnimationFrame` 合并指针事件，移动期间仅更新 `translate3d`，松手后提交坐标；桌面边界和尺寸下限在手势开始时读取。边缘缩放同样按帧处理，窗口显示/最大化状态不变时不重建按钮 DOM。合成的 100 次连续移动检查中，移动阶段尺寸读取由 1000 次降为 0，显示状态回调由 100 次降为 0；这只验证 DOM 工作量，不是浏览器 FPS 或绘制耗时测量。已检查八方向缩放、边界、松手/取消/失焦清理、窗口大小变化、最大化和任务栏恢复。

## 本地训练配置样本

`training-configs/` 保存六组训练配置的本地副本，共 12 个 Shell、JSON 和 YAML 文件。来源与固定版本说明保留在 `training-configs/README.md`，预览无需访问原项目目录。

VS Code 工程树将 `01_…` 至 `06_…` 六组样本放在 `ConfigTest/` 下，默认展开 01 组并选中其第一个文件，其他组折叠。可打开、编辑、添加聊天上下文并通过 Ctrl+S 保存到浏览器。已有浏览器工程会自动补入缺少的样本，旧的顶层样本路径会迁入 `ConfigTest/`，保留已保存的文件修改。页面初始显示 VS Code 在前、msAgent 在后。

修改本地样本后，在仓库根目录运行 `node tools/build-demo-training-configs.cjs`，更新随页面加载的 `training-configs/workspace.js`。样本仅作为工程文件接入，S1 仍使用原有固定故事配置。

## 已实现

- 复用 InsightChat 的虚拟 Windows 桌面、三套壁纸、窗口拖动、八方向缩放、最小化、关闭、最大化和还原。桌面/任务栏快捷方式恢复窗口；Windows 图标切换壁纸。
- **窗口外的演示控制台**：故事切换、分镜推进、任务视图入口、宿主选择、重置和工程设置全部位于模拟桌面与 IDE 之外。控制台支持收起；最大化 IDE 不会覆盖它。
- VS Code Dark Modern 风格的标题栏、菜单、活动栏、标签、Breadcrumbs、终端与状态栏；使用官方 Codicons 图标字体。
- 工程树使用 VS Code 默认 Seti 文件图标、Codicons 折叠箭头和上游树样式，包含 22px 行高、8px 层级缩进、缩进线、选中/聚焦态和键盘导航。
- 真正的 Monaco 编辑器：本地语法着色、折叠、缩进参考线、选区、查找、缩略图、行列状态、源码定位和原生 Diff。
- 原生聊天区结构：文件上下文附件、用户/回答区域、可折叠工具调用、复制/反馈操作、Agent/Auto 选择器、发送按钮的禁用/启用态及执行中的停止按钮。
- 工程树、聊天区和终端支持拖动分隔线调整大小。
- 两个独立应用窗口：VS Code 保留原生 Copilot 对话；msAgent 首屏默认打开并位于 VS Code 后方，右侧露出 20px，两窗上下对齐。msAgent 默认宽度优先增至 1560px，并受 IDE 初始宽度及桌面边界约束。点击露出的窗口边缘、桌面图标或任务栏即可将 msAgent 切到前台。窗口可独立拖动、缩放、最大化、最小化、恢复和切换前后层级。
- msAgent 左上角切换 **GUI / TUI**。GUI 的左栏列出与 VS Code 相同的对话历史，支持搜索。中间沿用 InsightChat 助手的点阵欢迎区、引导卡、问题卡、回答操作和输入框，读取与 VS Code 相同的消息、文件附件、快捷提问和草稿。右侧预览默认收起，可通过标题栏按钮或对话中的工作台链接打开。展开后依次显示 **页签栏、地址栏、嵌入区**，两个窗口均可在地址栏重新加载当前页。可拖动分隔条调整宽度，或用方向键切换页签、Delete 关闭当前页签。TUI 以文本显示同一会话。
- msAgent 外壳复用 InsightChat 的窗口与主题样式。当前对话和 Webview 由两个窗口共用，回答中的工作台链接在当前窗口打开。支持状态保留 DOM 移动的浏览器会在切换窗口时延续已打开页面的交互状态。
- msAgent 支持 [MS Tools Design System](https://github.com/LoveBearandDonkey/MS-Tools-DesignSystem) 中的 **追光 / 计算 / 新无限**，首次默认 **追光**。顶栏月亮/太阳图标按钮按“追光 → 计算 → 新无限”循环，悬停显示当前主题，记住手动选择。`?agentTheme=calc|infinite|chase` 可指定客户端主题；不改变 VS Code 或桌面壁纸。
- msAgent 的历史、对话区、输入区和右侧导航跟随客户端主题。精度对齐、训练结构与时序（包含模型结构图）、MindSpeed 工作台、约束卡片、FSDP 策略地图、推理部署评估与硬件画像、内置配置任务随客户端切换深浅模式。只支持两套配色的页面将计算和新无限映射为浅色，将追光映射为深色。FSDP 策略地图随当前窗口切换主题，支持计算、新无限和追光。其他嵌入页在返回 VS Code 后恢复原主题。演示设置中的任意外部 URL 由目标页面决定主题。
- msAgent 的外壳沿用本地主题的字号和语义色。msAgent 对话区沿用 InsightChat 助手的字号和组件，随客户端主题切换文字色、表面色与品牌色。
- msAgent 侧栏底部依次为 **MCP已就绪 / 设置 / 用户信息**。MCP 状态点与设置齿轮共用居中的 18px 图标列，文字共用左对齐的一列。用户信息使用 24×24 彩色渐变底、白色首字母头像，中心与设置齿轮对齐，用户名与“设置”对齐；示例名称来自 `data.js` 的 `DEMO.user.name`，当前为 LinLan_AscendLab（16 个字符），点击无操作。两者打开同一个 **助手设置** 弹窗：“设置”每次默认选中“通用”；MCP 状态入口默认选中“msAgent MCP → 外部Agent接入”。对外只提供 **1 个 MindStudio MCP**，配置标识 `mindstudio`，演示地址 `http://127.0.0.1:20270/mcp`。状态只表示该入口已开启，不代表外部客户端已连接；关闭后显示“MCP未开启”。“MCP 设置”页用 7 个内部分组管理 40 项工具草案，默认启用任务、训练、性能 3 组共 19 项；各宿主配置始终只有一个 `mindstudio` 条目。领域开关改变工具范围，关闭入口保留能力选择和已有任务。TUI 同样只显示一个 MCP。连接、工具数量及端口均为演示状态。
- 桌面及任务栏使用 `src/pic/icon/MindStudio.svg`，不额外添加白底。GUI/TUI 胶囊仅显示 `src/pic/icon` 中的鼠标与终端 SVG，保留悬停说明和无障碍名称；侧栏不再显示静态“本地工作区”标签。外部接入列表包含 VS Code、Cursor、Codex、Claude Code、Gemini 和其他宿主；Cursor/Codex 在追光主题下用浅色，在新无限/计算主题下用黑色。Codex 提供单 Server TOML 示例，Claude Code 提供项目 `.mcp.json` 示例，Gemini 按 Gemini CLI 提供 `settings.json` 的 `httpUrl` 配置示例。
- 助手设置复用 `app/pages/chat.html` 的原始内容、`settings-dialog.css` 和 `settings-skills.css`：保留 **通用 / Agent / Skills / MCP / 知识库**，并在“通用”下方增加 **msAgent MCP**。未对接的启动方式、助手形态、自动锚定、更新、Agent 服务配置、目录导入及服务启停等控制保留入口并禁用；目录采用原项目的只读界面示例，支持查看、筛选和搜索。原始 Skills 添加页保留，导入与目录操作禁用。
- “msAgent MCP” 使用与 Skills 一致的下划线页签，分为 **外部Agent接入 / MCP 设置**：前者是六种宿主的导航、步骤与可复制配置；后者是服务总开关与地址卡片、Tools 计数和纵向工具分组列表。40 项 tool 的名称和任务级描述保存在本目录 `mcp-tools.js`，按 7 组展示完整清单，可展开查看；计数由清单计算，切换开关保留展开状态。清单仍为规划契约，不代表已实现 MCP 工具。原来的“MCP”分类保留为外部服务目录示例。
- 助手设置页头不显示额外说明文字，也不为说明预留空行；保留分类标题与 msAgent MCP 状态徽标。
- 助手设置使用软件窗口内的模态层，沿用 800×600 外框、160px 侧栏、主题渐变背板及圆角内容面板。小窗口下内容独立滚动，标题区支持拖动。
- 配置任务页、MindSpeed 工作台、FSDP 策略地图、推理部署评估、代码变更和预置 Webview 通过同一套页签状态打开。配置任务页可在演示设置中指定允许 iframe 嵌入的 HTTP(S) 地址。
- 完整 S1 固定演示：64→32 卡四处变化 → DP/EP 分组阻断 → 仅修 EP 的理论 OOM 风险 → 三类内存联动 → A/B 候选 → 仿真测量缺口 → IDE Diff → 保留 → 导出。全程不占卡。支持上一步、切换方案、重置和重演。
- 对话历史包含训练配置检查、训练加速与显存寻优、推理性能仿真、训练配置容量预估和五轮 MindSpeed 配置约束对话。两个窗口共用新增会话与当前选中项。
- 演示设置可修改工程名、文件路径/内容与 Webview URL，保存到浏览器 localStorage。Ctrl+S 保存文件编辑；可恢复初始工程。

## 故事 1：连续点击即可讲完

打开页面后，默认进入 S1。按窗口外右下角的主按钮连续点击，即可依次走完 10 个画面（含开场与完成）。每一步同步切换中间证据、右侧对话和底部讲述提示。

1. **开场**：林岚要把 64 卡配置缩到 32 卡，锁定 GBS=128、16K、模型 / Top-K 与 BF16 / FP32 数值策略，本轮不占卡。
2. **四处变化**：节点 / Rank、DP、微批、优化器分片。来源链接可以定位文件行。
3. **分组阻断**：world 已匹配 32，但 DP=4 无法按 split 口径组成 EP=8；非法草稿不生成容量柱。
4. **仅修 EP**：在候选副本改成 EP=4 后，首段理论 68.61 GiB 超过示例 64 GiB；尚未发生真实 OOM。
5. **解释容量**：每卡专家增加、激活翻倍、优化器分片关闭，联动展示前后逐 Stage 容量。
6. **选择 A / B**：A 减微批增累积（46.79 GiB）；B 增加重计算（33.14 GiB）。默认选 A，可点击候选卡或 Diff 顶栏切换。
7. **仿真缺口**：无匹配测量包，兼容性待核对，未执行 Tinker；不填虚构步时或收益。
8. **Diff 审阅**：在原 IDE 比较新草稿与所选候选，点击底部主按钮或“保留方案”。
9. **待验交付**：静态通过、理论可容纳，运行待验证；不需要先短测即可导出。
10. **完成**：下载 JSON 包，包含完整构造输入、规则版本、容量分项、A/B 候选、所选 Diff、恢复语义待验项和空运行引用。再次点击主按钮从头重演。

“上一步”用于回讲；从已保留状态退回 Diff 会恢复草稿，再选择其他方案。可选真机计划只记录目标主机、队列、截止时间、32 卡设备预算和最长占用时间，不提交作业。记录计划后重新导出可将其带入配置包。

本轮固定数据随本目录 `s1-evidence.js` 一起保存，非实时 MCP 结果。容量是 theoretical、未校准，非实际设备峰值。修改任何固定输入会使结果失效，不为自定义配置套用预置结论；“重置”保留用户编辑，需恢复完整样例时使用“演示设置 → 恢复初始工程”。新版样例使用独立 localStorage 键，旧版浏览器工程仍保留。

## 独立 msAgent 客户端

客户端的窗口、主题、GUI/TUI 与 MCP 配置继续保留。默认六个主题是按规划构造的历史对话，与 IDE 的可执行固定 S1 脚本分开；历史中的结论不变成真实任务状态。新建空白对话仍可使用原 S1 建议接续 IDE 记录，主控与 Diff 审阅留在 IDE。

S1–S6 历史分别覆盖缩卡约束/容量、精度可比与映射纠正、OOM 联合验收、补采受阻和范围修订、迁移验收缺项、仿真候选及校准。TUI 读取同样的历史；`/preview` 打开本主题首个截图。新增输入仅追加演示说明，不执行真实分析。

## 快捷键

| 快捷键 | 功能 |
| --- | --- |
| Ctrl+B | 显示/隐藏工程树 |
| Ctrl+J | 显示/隐藏终端 |
| Ctrl+P / Ctrl+Shift+P | 文件搜索 / 原生命令面板 |
| Ctrl+S | 将当前工程保存到浏览器 |
| Enter / Shift+Enter | 聊天发送 / 换行 |

终端仅模拟 `help`、`ls`、`pwd`、`cat <file>`、`clear`、`git status`。不执行系统命令。分镜推进不再放在 IDE 终端或命令面板中。

## 代码入口与扩展

| 文件 | 作用 |
| --- | --- |
| `index.html` / `styles.css` | 桌面中的 IDE 壳与样式 |
| `data.js` | 工程文件、六个故事、S1 分镜文案 |
| `s1.js` / `s1.css` | S1 分镜、证据视图、候选配置生成和样式 |
| `s1-evidence.js` | 从场景核验 JSON 提取的构造输入、版本、规则结果和容量分项 |
| `app.js` | 文件编辑、对话回放、状态、Diff、导出和 Webview 容器 |
| `editor.js` | 本地 Monaco 生命周期、模型、编辑事件、源码定位和 Diff 集成 |
| `agent-history.css` | msAgent 历史列表和 Webview 页签、地址栏样式 |
| `reuse-catalog.js` / `assets/reuse/manifest.json` | 14 张原图的来源、规划映射及 SHA-256；截图不依赖外部仓库运行 |
| `agent-client.js` / `agent-client.css` | 独立 msAgent 的主题、GUI/TUI、预览、MCP 配置及演示任务 |
| `agent-conversation.js` / `agent-conversation.css` | msAgent 对话外壳及共享对话区、输入区的宿主样式 |
| `agent-settings.js` / `agent-settings.css` | 助手设置的宿主适配、禁用入口及 msAgent MCP 双页签 |
| `mcp-tools.js` | 随 demo 保存的 40 项示例 tool 名称、分组和任务级描述 |
| `vendor/insight-settings/` | 原始助手设置模板、目录只读快照及限定客户端作用域的原始样式 |
| `vendor/insight-chat.css` / `vendor/insight-chat-dots.js` | 从 InsightChat 原始文件提取的对话样式与欢迎点阵动画 |
| `assets/insight-chat/` | 原始对话头像、引导卡与工具栏图标 |
| `agent-themes.css` | 来自 InsightChat 的三套配色 token，与语义色映射 |
| `task-theme.css` | 内置任务预览的主题样式，只在独立客户端传入主题时启用 |
| `task.html` / `task.css` / `task.js` | 内置配置任务 UI |
| `vendor/desktop.js` / `vendor/desktop.css` | 复用的 InsightChat 桌面代码 |
| `vendor/insight-surface.css` | 从 InsightChat 原样提取并限定作用域的底板渐变与模糊参数 |
| `vendor/agent-window.js` | 从 InsightChat 浮窗几何逻辑适配的独立窗口管理 |
| `vendor/codicons` / `vendor/seti` / `vendor/monaco` | 固定在本地的官方图标字体、文件图标映射与编辑器依赖 |
| `assets/` | 复用的壁纸与本原型绘制的 Code 风格图标 |
| `server.cjs` | 仅监听 127.0.0.1 的预览服务器 |

默认不加载外部资源，无需 npm install。编辑器与图标依赖已置于 vendor/。内置 iframe 使用 sandbox，通过固定类型的 postMessage 与父窗口交互；父窗口校验消息来源窗口。自定义 URL 不参与内置任务消息协议。外部站点可能通过 CSP / X-Frame-Options 阻止嵌入，此时使用“在浏览器打开”。

内置任务页在单独浏览器标签打开时显示入口说明，不从 URL 构造通过状态。IDE 发起的任务由 IDE 演示壳持有；独立 msAgent 发起的任务由主题状态持有。GUI 与 TUI 读取同一主题；接续 IDE 任务时沿用任务编号并保持原主控。

本地服务器按同源路径提供 demo 与共享图标。仅用于本机预览。

## 范围与来源

这是轻量仿真界面，没有编译或 fork 整套 Code - OSS，也未接入真实 VS Code 插件 API、MCP Apps 协议、模型、SSH、任务服务或训练执行器。代码编辑已接入 Monaco；未接入 Python/YAML 的真实项目 LSP。所有状态、日志、任务编号与验证结果均为演示数据，不代表已交付能力。

S1–S6 的固定脚本与构造历史均保存在本目录。S1 默认保留 IDE Agent 主控；Webview 是演示壳明确提供的可选容器，不声称普通 MCP 自动具备 IDE Webview 能力。规划中的自有 GUI/CLI/Insight/Modeling 入口在其他故事说明中保留。

复用来源：`app/pages/chat.html` 的桌面结构，以及其引用的 `app/desktop.css`、`app/desktop.js`、`src/pic/wallpaper*.{jpg,png}`。源项目未修改。桌面 CSS 将壁纸路径改为本地 assets/；桌面脚本调整可用区域以避开独立控制台，并增加打开窗口事件。第三方来源与许可见 `THIRD_PARTY.md`。

## 既有底座验证记录（历史）

已通过 JavaScript 语法检查、HTTP 预览及基于 jsdom 的交互状态检查：演示控制全部位于窗口外、工程树箭头/图标/缩进线/折叠、聊天附件与消息操作、发送/停止按钮状态、S1 全流程、来源跳转、Diff 应用、预算与导出、窗口开关、故事切换、自定义文件保留、无效 URL 拒绝、旧结果失效。

真实 Monaco 的 AMD 初始化、YAML/Shell 模型、文件切换、原生 Diff 创建/保留及编辑事件回写也通过 jsdom 集成检查。该环境没有实际 worker 或布局引擎，Diff 检查禁用缩略图，不能替代真实浏览器排版与渲染验收。

当前环境的 Windows 浏览器自动化因无法可靠识别浏览器 URL 而停止，未完成真实浏览器的截图、排版、拖动手感及外部页面嵌入验收。

独立客户端通过 jsdom 交互检查：独立窗口与图标、前后层级、GUI/TUI 同主题、六个主题与新建、MCP 双向配置和开关、独立配置检查/预览/Diff/短测/导出、IDE 任务只读接续与不重复创建、键盘隔离、关闭恢复与最大化。浏览器访问 host 当前不可用，本次仍未完成真实截图验收。

多主题与卡片改动通过 jsdom 检查：默认追光、三套原始色值与玻璃底板参数、切换与记忆、GUI/TUI/弹窗/预览同步、IDE 主题隔离、切换时任务与 iframe 保留、七张 MCP 卡片的两列 CSS Grid 与开关。真实浏览器访问 host 仍不可用，未做截图验收。

窗口内弹窗改动通过 jsdom 检查：弹窗/遮罩归属于客户端、未使用全页 showModal、仅客户端背景 inert、页签与关闭按钮共用一行标题、各选项的固定尺寸样式一致、开关切换保留内部滚动位置，以及 Tab 焦点循环、方向键切换页签、Esc/遮罩/按钮关闭与焦点恢复。关闭配置不会停止正在处理的任务。完整独立客户端演示流程也通过回归；实际像素尺寸与裁切仍待真实浏览器截图验收。

## 本轮故事 1 刷新验证

通过 JavaScript 语法、HTTP 200 和 jsdom 交互状态检查：连续 10 画面、非法配置不显示容量、逐 Stage 容量分项求和、A/B Diff 与导出一致、无短测也能导出、计划不产生运行状态、回退恢复草稿、重演、来源编辑使旧结论失效、恢复工程、msAgent 同任务接续与 S2 入口隔离。

浏览器访问 host 不可用，Windows Computer Use 因无法可靠识别 Chrome URL 停止。本轮未完成真实浏览器截图、排版或拖动验收；jsdom 不验证真实布局与 worker。

## 2026-11-10 历史对话与原型复用

本 demo 使用 14 张已有原型截图，来源、原页面、适配说明与 SHA-256 见 `assets/reuse/manifest.json`。截图目录、示例清单与固定场景数据均随 demo 保存，运行时不读取私有规划仓库。

右侧仅显示 `assets/reuse/` 的原始截图：支持标签切换、按原始尺寸查看和新标签打开原图；显示原 demo 路径、复用方向及适配缺口。S3 的片上内存视图只复用生命周期表达，S6 的算子候选/硬件视图只复用取舍与画像表达；尚未实现整网 HBM 现场、推理服务仿真或校准接入。

本轮完成 JS 语法、资源完整性、原图哈希及 jsdom 对话/预览交互检查。Windows 浏览器工具因无法可靠确认 Chrome URL 而停止，本轮未完成实际浏览器排版与截图验收。

后续界面调整：侧栏“对话历史”使用二级文字色；收起侧栏时按钮切为空心图标，对话面板保留左侧 8px 间距。标题使用 InsightChat 的 `wzh-chat-session-btn` 原位改名，Enter/失焦保存、Esc 取消，空标题保留原值，最多 40 字。移除历史说明块；只有最新一轮问题置顶，长问题遵循原组件的三行折叠与点击展开规则。对话头部移除下分割线。预览页签左侧无图标、右侧可单独关闭，支持方向键切换和 Delete 关闭；最后一页关闭时收起预览。新建图标复用 `newchat.svg`，网页 favicon 使用 `MindStudio.svg`，MSAgent 默认位于 VS Code 前景。上述状态与交互已通过 jsdom 检查；jsdom 不验证实屏布局。

上下文标签仅保留项目目录，复用 InsightChat 的目录添加/已绑定、悬浮关闭、文字渐隐和目录气泡结构，不显示性能任务锚点。所用 `folder.svg`、`localfile.svg`、`close.svg`、`addfile.svg` 原样复制到 `src/pic/icon/`。六段历史和新建对话默认绑定目录。输入区与问题气泡共用同一锚点组件，图标、目录名称、虚线边框及悬浮控件一致；每条问题保存提问时的绑定快照，后续输入区解绑不改写历史。问题锚点可独立操作，点击时不触发问题卡片折叠。目录绑定按主题保存，移除目录后恢复添加入口。目录绑定为当前演示工作区引用，“打开目录”在预览中展示该工作区 README。预览正文透明，页头无下分割线，页签选中使用品牌淡色；侧栏开关无持续蓝底，新对话操作区下间距为 12px。Chromium 下使用显式 8px 轨道和圆角滑块并隐藏全部原生箭头按钮，保留原已隐藏滚动条；Firefox 保留细滚动条回退。完整的[滚动条规范](https://github.com/LoveBearandDonkey/MS-Tools-DesignSystem/blob/HEAD/components/scrollbars/spec.md)在设计系统维护。

## 2026-11-12 · S1 历史对话打磨

当时的六主题历史保存在 `agent-history.js`，`s1.js` 用于 IDE 逐步演示。当前 Demo 已改为共用 VS Code 的历史与对话。本轮只打磨历史 S1 的四轮回答。每轮回答上方提供 3–4 步可折叠的演示调用记录，复用 `app/pages/chat.html` 对应 `wzh-chat-think-*` 的竖轨、节点及收起样式，不显示虚构耗时。

映射规划《六个故事与 Demo》S1 与《产品架构与接入》：统一服务 `mindstudio`，`training` / `task` 为内部分组。工具名与 `mcp-tools.js` 一致；`resolve_training_config` / `check_training_config` 对应本仓 `MindSpeed/`，方案规划与仿真前提对应 `MindStudio Training Tools/TinkerREADME.md`，产物关联/读取对应 `MindStudio Agent/` 的拟议任务职责。20 个产品目录按职责选择，本故事不调用其余诊断/推理/算子能力；不将目录逐个虚构成独立 MCP。所有步骤均为构造历史，不是真实调用。

首屏及前两张证据卡改用指定 `Profiling_Insight_and_Tool/工具矩阵.md` 中的 `training-run-twin-standalone/config-relation-plane.html`，新截图见 `assets/reuse/config-relations.png`，来源及 SHA256 见 manifest。此前 Training Run Twin 是从 launch-v2 复用清单选择的训练大盘上下文，偏离 S1 的配置校验重点；保留原素材供其他故事按需使用。新截图保持原始示例数据，不作为 32 卡故事的实测证据。

## ????????

? VS Code ?????????????MindSpeed ???? ? ????????? WorldSize???????????????????????????????? inline ??????????????????????????????????????????????? MCP?

??????????????? iframe ???????????????? [Constraint Lens ????](vendor/constraint-lens/README.md)??? `npm run sync:constraint-lens` ???`npm run verify:constraint-lens` ??????????

## Demo 上游页面同步

两份 iframe 资源统一从 mindspeed-config-mcp 生成，不在 Demo 中独立维护界面。`npm run preview:demo` 启动前同步并持续监听；Live Server 配合 `npm run watch:demo-assets`；发布使用 `npm run package:demo`，过期快照会阻止打包。详见[同步机制与发布门禁](../docs/demo-assets-sync.md)。
