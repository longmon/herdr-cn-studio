# 现代研发室 (studio-cn)

面向 [Herdr](https://herdr.dev) 的独立现代研发室布局与主题套件：将可折叠两级 `Space → 会话` 侧栏、五路 AI Coding Agent 实时监控与三态自适应 0° 正交 3D 现代研发室整合为一体，配备 24 位独一无二的 3D 盲盒中国研发同事及亮 / 暗双色主题。

> Modern Chinese R&D Studio 3D layout & theme suite for Herdr — collapsible Space/Session rail, 5-agent live status tracking, 24 unique 3D blind-box colleagues with native 4-way walk/run and low-hand typing animations, adaptive 0° orthographic studio views, and Light/Dark themes.

![现代研发室](preview.png)

## What you see

### 1. 窗口结构（`layouts/studio-cn.json`）

根容器为 `column`（无系统标题栏 `titlebar: "none"`，`traffic_lights: [14, 14]`，`terminal_padding: [14, 12]`，背景取 `chrome`）：

- **顶栏 `studio-topbar`**（高度 `40px`，`window_drag: true`）：挂载 `studio-bar`（默认 `role: "bar"`），提供空间树开关、会话状态总览、Agent 账号用量、视图停靠与朝向切换。
- **主体 `studio-body`**（横向 `row`，`gap: 8`，`padding: [6, 8]`，可拖拽分隔条）：
  - **左侧空间树 `studio-spaces`**（默认显示，宽 `236px`，可调 `180~360px`）：挂载 `studio-bar`（`props: { role: "spaces-rail" }`），按两级 `Space → 会话` 树分组呈现全量会话，支持 `Ctrl+Option+S` 折叠/展开与就地自定义空间名/会话别名（持久化并同步至顶栏、窗格头与研发室气泡）。
  - **中央主列 `studio-main-col`**（纵向 `column`，`gap: 8`）：
    - **`main` 终端区**：圆角 `10px`，`1px border` / 聚焦 `2px accent`，顶部常显 `28px` 极简窗格头（`mod: "studio-pane"`，实时显示自定义会话别名）。
    - **`office-bottom`**（默认 `hidden: true`，高 `250px`，可调 `180~480px`）：挂载 `studio-office`（`props: { role: "dock-bottom" }`），呈现底部 4:1 超宽全景长廊。
  - **右侧研发室 `office-right`**（默认显示，宽 `380px`，可调 `280~720px`）：挂载 `studio-office`（`props: { role: "dock-right" }`），呈现右侧竖版阶梯纵廊。
- **第三形态 · 悬浮小窗（PiP）**：通过 `studio-bar.dock_next`（`Ctrl+Option+D`）在右侧 / 底部 / 悬浮三态间循环切换，三态共用同一套 `studio-office` 模组，0° 正交满幅延展无黑边。

### 2. 24 位 3D 盲盒同事、五态映射与动画

- **角色与头像**：24 位外观完全独立的 3D 盲盒同事（`people-3d-v2/`，亮/暗双套各 `432` 张 `228×368 RGBA` 精灵帧，每人 `18` 帧）及 `24` 张 `128×128 RGBA` 莫兰迪圆角头像（`faces-3d-v2/`）。
- **五路 Agent 联动**：`scan.sh` 识别 **Claude Code**、**Codex CLI**、**Gemini CLI**、**Kimi CLI** 与 **Herdr** 会话状态，统一映射为五态：

| 状态键 | 中文标签 | 亮色标识 | 暗色标识 | 行为表现 |
| --- | --- | --- | --- | --- |
| `working` | `开发中` | `#2563EB` | `#38BDF8` | 工位端坐低手打字双帧；移动时小跑（`145ms/步`） |
| `needs` | `等你回` | `#EF4444` | `#FB7185` | 高优醒目提示气泡；移动时紧急小跑（`145ms/步`） |
| `approve` | `待确认` | `#F59E0B` | `#FBBF24` | 确认提示气泡；移动时紧急小跑（`145ms/步`） |
| `done` | `已完成` | `#10B981` | `#34D399` | 完成提示；已标阅后转茶水间休闲慢走（`260ms/步`） |
| `idle` | `空闲中` | `#94A3B8` | `#64748B` | 常显于走廊与茶水间休闲漫步（`260ms/步`） |

- **原生双帧动画**：四向行走（`walk-{down,right,left,up}-{a,b}`，其中左向由右向沿 `cx=108` 镜像对齐）与坐姿低手打字（`sit-{a,b}`、`back-{a,b}`，头部像素级刚性配准）；A/B 双帧以严格互斥 `opacity`（`0` / `1`）切换，零重影。
- **交互细节**：点击工位/人物直达对应终端，支持滚轮缩放漫游、智能避让对话气泡与会话详情卡片（浮卡展示会话状态、摘要与操作入口）。

### 3. 亮 / 暗双色主题精确色板

| Token | `studio-cn-light`（`themes/studio-cn-light.json`） | `studio-cn-dark`（`themes/studio-cn-dark.json`） |
| --- | --- | --- |
| `background` | `#FFFFFF` | `#131720` |
| `foreground` | `#111827` | `#F1F5F9` |
| `selection` | `#DBEAFE` | `#1E3A5F` |
| `cursor` / `accent` | `#2563EB` | `#38BDF8` |
| `accent_foreground` | `#FFFFFF` | `#0B1120` |
| `chrome` | `#F2F4F7` | `#0D1017` |
| `canvas` | `#F7F8FA` | `#11141C` |
| `surface` | `#FFFFFF` | `#181D29` |
| `raised` | `#F8FAFC` | `#1F2636` |
| `border` | `#E4E7EC` | `#262D3D` |
| `selected` | `#EFF6FF` | `#1B2A42` |
| `hover` | `#F1F5F9` | `#1E2534` |
| `muted` | `#667085` | `#94A3B8` |
| `dim` | `#98A2B3` | `#64748B` |
| `working` | `#2563EB` | `#38BDF8` |
| `blocked` | `#EF4444` | `#FB7185` |
| `done` | `#10B981` | `#34D399` |
| `idle` | `#94A3B8` | `#64748B` |

### 4. 快捷键（`keys.json` → `"layout:studio-cn"`）

全部 10 条键位绑定：

| 按键 | 绑定命令 | 作用 |
| --- | --- | --- |
| `ctrl-alt-s` | `studio-bar.spaces_toggle` | 显示 / 隐藏左侧两级空间树 |
| `ctrl-alt-p` | `studio-bar.toggle` | 显示 / 隐藏 3D 现代研发室 |
| `ctrl-alt-d` | `studio-bar.dock_next` | 循环切换研发室停靠位（右侧 / 底部 / 悬浮） |
| `ctrl-alt-o` | `studio-bar.orient_next` | 切换场景朝向 / 空间形态（`auto` / 竖版 / 超宽 / 横版） |
| `cmd-=` | `studio-bar.font_in` | 放大终端字号 |
| `cmd-+` | `studio-bar.font_in` | 放大终端字号 |
| `cmd--` | `studio-bar.font_out` | 缩小终端字号 |
| `cmd-0` | `studio-bar.font_reset` | 重置终端字号 |
| `cmd-[` | `studio-bar.prev` | 切换到上一个会话 |
| `cmd-]` | `studio-bar.next` | 切换到下一个会话 |

## Built from

- **布局文件**：
  - `layouts/studio-cn.json`（三区布局定义，自动引用 `studio-cn-light` / `studio-cn-dark`）
  - `layouts/studio-cn.png`（布局选择器缩略预览图）
- **主题文件**：
  - `themes/studio-cn-light.json`
  - `themes/studio-cn-dark.json`
- **快捷键片段**：
  - `keys.json`（仅含 `"layout:studio-cn"` 分组）
- **3 个 Mod 目录**（复制到 `~/.config/herdr-app/mods/`）：
  - `mods/studio-bar/`（`mod.json` `title: "现代指挥条"`, `overlay.kind: "popup"`）：顶栏指挥条与左侧两级空间树（`role: "spaces-rail"`），含自定义空间/会话别名持久化、账号用量展示；内置可执行脚本 `cca`、`usage-tap.sh`（**需 `chmod +x`**）及 `faces-3d-v2/`（`24` 张 `128×128` 莫兰迪 3D 头像）。
  - `mods/studio-office/`（`mod.json` `title: "现代研发室"`, `focusable: true`）：三态自适应 0° 研发室核心渲染、气泡/详情浮卡与 Agent 状态扫描；内置可执行脚本 `scan.sh`（**需 `chmod +x`**）、`scene-data.js` / `scene-portrait.js` / `scene-wide.js`、`office-view.js`、`place.js`、`site.js`、`pip.js`、`zoom.js`、`demo.js`，以及：
    - `art/{light,dark}/room.svg`、`room-portrait.svg`、`room-wide.svg`（0° 正交亮/暗双套房间底图与道具 SVG）
    - `art/{light,dark}/people-3d-v2/`（各 `432` 张 `228×368 RGBA` 精灵帧）
    - `fonts/`（Nunito 字体及 `OFL.txt`）与 `icons/`
  - `mods/studio-pane/`（`mod.json` `title: "极简窗格栏"`）：`28px` 极简窗格头，实时同步 `studio-bar` 写入的自定义会话别名。
- **运行时依赖**：`sh` 与 `python3`（供 `scan.sh` / `usage-tap.sh` / `cca` 及 `keys.json` 合并使用）；无需在目标机安装 Node/Python 第三方包。

## Watch out

- **零侵入原则**：安装与卸载只操作 `layouts/studio-cn.{json,png}`、`themes/studio-cn-{light,dark}.json`、`mods/studio-{bar,office,pane}/` 以及 `keys.json` 中的 `"layout:studio-cn"` 分组，**严禁改动或删除用户已有的 `cozy-*` / `cn-*` / 内置布局及 `keys.json` 其他分组**；合并前请先备份 `keys.json.bak`。
- **可执行权限**：复制完成后必须对以下 3 个脚本执行 `chmod +x`：
  - `~/.config/herdr-app/mods/studio-office/scan.sh`
  - `~/.config/herdr-app/mods/studio-bar/cca`
  - `~/.config/herdr-app/mods/studio-bar/usage-tap.sh`
- **`site.js` 默认留空**：`mods/studio-office/site.js` 中的 `JIRA_BROWSE`、`SLACK_ARCHIVES`、`KNOWN_REPOS`、`TOPIC_TAILS` 默认均为空值，保持留空即可开箱使用（仅当用户显式提供自家工单/聊天域名时再按需填写）。
- **双帧严格互斥零重影**：`office-view.js` 中工作双帧（`sit-a/b`、`back-a/b`）与行走双帧（`walk-*-a/b`）均通过互斥 `opacity`（`showB ? 0 : 1` 与 `showB ? 1 : 0`）切换，不要改成交叉淡入淡出，否则会产生双头/四腿重影。
- **静态家具保留唯一 `uid`**：`office-view.js` 依赖 `d.uid`（或坐标派生 key）稳定锚定屏幕与静态家具节点（如 `od-screen-*`），切勿移除或合并 `uid` 导致 GPUI 重绘抖动。
- **研发室始终全员常显**：已标阅的完成会话仅转为茶水间休闲慢走态，不要过滤隐藏人员节点，否则用户会误判会话丢失。

## Done when

Agent 完成安装后，应逐项核验以下条件全部满足：

- [ ] `herdr-app check` 通过全部 3 个 Mod，无报错：
  ```sh
  herdr-app check ~/.config/herdr-app/mods/studio-bar
  herdr-app check ~/.config/herdr-app/mods/studio-office
  herdr-app check ~/.config/herdr-app/mods/studio-pane
  ```
- [ ] `herdr-app do layout.switch --name studio-cn` 切换成功，且 `herdr-app status` 返回中 `errors` 为空。
- [ ] 按 `Ctrl+Shift+L` 可在 `studio-cn`（「现代研发室」）与用户原有其他布局间自由来回切换，无串扰。
- [ ] 左侧空间树（`studio-spaces`）正常显示全量 Space 与会话，按 `Ctrl+Option+S` 可折叠/展开，并支持自定义空间名与会话别名同步。
- [ ] 按 `Ctrl+Option+D` 在右侧停靠 / 底部 4:1 超宽长廊 / 悬浮小窗（PiP）三态切换正常；切换系统亮 / 暗外观时 `studio-cn-light` 与 `studio-cn-dark` 及对应房间/3D 资产均正确渲染，人物走动与打字零重影。
