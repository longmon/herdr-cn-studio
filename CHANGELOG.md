# Changelog

Notable changes to **Studio 3D (`herdr-studio-3d`)**, following [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [v2.0.0] - 2026-12-28

International major release rebranded as **Studio 3D (`longmon/herdr-studio-3d`)**, ready for the global [Herdr Gallery](https://herdr.dev/layouts) and `awesome-herdr`.

### Added

- **Momentide Brand Wall**: Added a customizable company brand sign mounted on the 0° studio back wall (`mods/studio-office/art/brand/momentide-logo.png`, `brandSign` coordinates in `scene-data.js`, `scene-portrait.js`, and `scene-wide.js`), clickable to open `https://momentide.app`.
- **Independent 3D Scene Day/Night Auto-Switch**: Toggle only the **3D studio scene** between sunlit **Day** (`06:00–19:00`), warm-lit **Night** (`19:00–06:00`), or **Auto** via the top bar (`studio-bar.theme_next`, `theme_auto`, `theme_light`, `theme_dark`) without altering your terminal or sidebar theme.
- **Spacious Two-Line Session Cards**: Upgraded the left **Spaces & Sessions** rail (`236px`) with **52px two-line cards**, **34×34 rounded 3D avatars**, native GPUI breathing status pills (`Working`, `Needs you`, `Approve`, `Done`, `Idle`), and live agent/model badges (`Claude`, `Codex · GPT-*`, `Gemini`, `Kimi`).
- **Two-Way Native Rename Sync**: Native Herdr `tab.rename` / `space.rename` and the sidebar rename button stay synced across `studio-bar`, `studio-pane`, and `studio-office` bubbles.
- **English-First Documentation & 6-Section `RECIPE.md`**: Rewrote `README.md` (with a concise Chinese summary at the end) and upgraded `RECIPE.md` to the official 6-section English Herdr Gallery blueprint (`What you see`, `How it behaves`, `Built from`, `Watch out`, `Done when`).

### Changed

- **International Rebrand**: Renamed repository target, layout, themes, and key-binding scope from `herdr-cn-studio` / `studio-cn` to **`herdr-studio-3d`** / **`studio-3d`** (`layouts/studio-3d.{json,png}`, `themes/studio-3d-{light,dark}.json`, `keys.json` `"layout:studio-3d"`, `install.sh`, `uninstall.sh`, and mod titles `Studio 3D Bar` / `Studio 3D Office` / `Studio 3D Pane`).
- **English UI Across Mods**: Localized top bar, sidebar, pane header, status pills (`Needs you`, `Approve`, `Working`, `Done`, `Idle`), tooltips, and interactive card controls to clean English for international Herdr users.

### Fixed

- **Stable Tab & Pane Ordering**: Tabs and panes no longer jump or reorder when agent status changes.
- **Colleague Memo/Detail Card Interaction**: Fixed clicking on colleagues inside the 3D studio scene so anchored detail/memo cards and quick actions open reliably across docked and PiP views.

## [v1.0.1] - 2026-12-27

对齐 **Herdr 官方发布与安装规范**（`herdr.dev/layouts` Gallery 收录与 Coding Agent 一句话安装标准）。

### 变更内容

- **新增 `RECIPE.md`**：按 Herdr 官方结构（`What you see` / `Built from` / `Watch out` / `Done when`）补齐完整安装与验收配方，精确列出窗口布局结构、24 位 3D 同事与五态动画、亮/暗双色主题色板、10 条快捷键、可执行权限与客观测验清单，供 AI Agent 零歧义自动安装与 `herdr.dev` Gallery 收录使用。
- **调整 `README.md` 安装指引顺序**：
  - 方式一（推荐）：Herdr 官方 **Coding Agent 一句话安装**（`Read ~/.config/herdr-app/AGENTS.md, then add this layout: https://github.com/longmon/herdr-cn-studio`）。
  - 方式二：**官方标准手动安装（Add it）**，提供透明的 `cp` / `chmod +x` / `herdr-app check` 步骤与 `"layout:studio-cn"` 快捷键片段。
  - 方式三：将 `install.sh` / `uninstall.sh` 收纳为可选便捷脚本章节。
- **同步目录结构**：在 `README.md` 文件树中补齐 `RECIPE.md`。

## [v1.0.0] - 2026-12-27

首个正式开源版本，带来完整的 24 人 3D 盲盒研发团队资产、原生四向走跑与低手位打字双帧动画、左侧两级 Space/会话树、三态自适应 0° 研发室以及亮/暗双色主题。

### 主要特性

- **24 位完全独立的 3D 盲盒中国研发同事**
  - 重新设计全员 24 套五官神态、肤色、发型剪影、头颈强配饰与穿搭版型，取消千篇一律的胸前挂绳大工牌，搭配 `24` 张 `128×128` 莫兰迪圆角 3D 头像（`mods/studio-bar/faces-3d-v2/`）。
  - 配备亮/暗双套 `228×368 RGBA` 精灵帧库（`mods/studio-office/art/{light,dark}/people-3d-v2/`，各 `432` 张，每人 `18` 帧）。
- **原生四向行走 / 小跑与坐姿打字双帧动画**
  - 行走帧：正面、右侧（大跨步 Stride ↔ 交错收腿 Passing）、左侧（沿 `cx=108` 轴对称镜像消除不对称发型偏移）与背面抬鞋底双帧；`空闲中 / 已完成` 舒缓漫步（`260ms/步`），`开发中 / 等你回 / 待确认` 紧急小跑（`145ms/步`），A/B 双帧严格互斥切换零重影。
  - 工作帧：采用 v3 超低手位端坐敲键盘母版（不盘腿、手垂腰际不遮胸），配合头部 `0%~40%` 像素级 SAD 刚性配准，确保敲击动画头部稳固不抖。
- **左侧两级 Space → 会话树与自定义命名**
  - 左侧常驻可折叠空间树（默认 `236px`，可调 `180~360px`，`Ctrl+Option+S` 切换显隐），按 Space 分组呈现全部会话。
  - 支持就地重命名空间与会话别名，持久化后实时同步至顶栏 `studio-bar`、窗格头 `studio-pane` 与研发室气泡，并内建账号与用量展示。
- **三态自适应 0° 正交全幅现代研发室**
  - 支持右侧停靠竖版（`380px`）、底部 4:1 超宽全景长廊（`250px`）与悬浮小窗（PiP）三种形态无缝切换（`Ctrl+Option+D` / `Ctrl+Option+O`），满幅延展无黑边。
  - 全员常显，空闲及已标阅完成同事在走廊与茶水间休闲漫步；支持点击人物跳转会话、滚轮缩放漫游、智能避让气泡与详情卡。
- **五路 AI Coding Agent 实时联动**
  - 通过 `scan.sh` 联动 **Claude Code**、**Codex CLI**、**Gemini CLI**、**Kimi CLI** 与 **Herdr** 会话状态，统一呈现 `等你回` / `待确认` / `开发中` / `已完成` / `空闲中` 五态。
- **亮 / 暗双色现代主题**
  - 新增 `studio-cn-light`（暖白画布 `#F7F8FA` / 克莱因蓝 `#2563EB`）与 `studio-cn-dark`（深曜石画布 `#11141C` / 冰青 `#38BDF8`），房间底图、家具与全部 3D 人物均有独立亮/暗双套资源。

### 架构与工具链

- **模块化三件套**：`studio-bar`（顶栏与空间树）、`studio-office`（三态 0° 研发室）、`studio-pane`（28px 极简窗格头），零侵入共存于 Herdr App，不触碰已有 `cozy-*` / `cn-*` 或内置布局。
- **资产烘焙与切图管线**（`tools/bake/`）：内置 `cast_v2.json`、3 个 Codex 并发出图脚本（`gen_*_codex.py`）与 3 个零外部重依赖切图配准脚本（`slice_*.py`，基于外边界 8-邻域 BFS 抠图防白衣误抠，行走图默认关闭 `--clean-shadow` 保护白袜）。
- **自动化校验测试**：配备 `tests/test_studio_adaptive.mjs`、`tests/test_scan_kimi.py`、3 套切图管线单元测试及 `tools/verify-svg.mjs`。

### 安装与升级

- **远程安装（推荐）**：
  ```sh
  curl -fsSL https://raw.githubusercontent.com/longmon/herdr-cn-studio/main/install.sh | sh -s -- --merge-keys
  ```
- **本地安装**：
  ```sh
  git clone https://github.com/longmon/herdr-cn-studio.git
  cd herdr-cn-studio
  ./install.sh --merge-keys
  ```
- **启用方式**：在 Herdr App 布局选择器选择 **「现代研发室」**（`studio-cn`），或执行 `herdr-app do layout.switch --name studio-cn`。
- **快捷键合并**：`--merge-keys` 会自动备份原有 `keys.json` 为 `keys.json.bak`，并仅写入 `"layout:studio-cn"` 段。

### 致谢与许可

- 感谢 [Herdr](https://herdr.dev) 与上游启发项目 [lcalmsky/herdr-cozy-office](https://github.com/lcalmsky/herdr-cozy-office)。
- 本项目原创代码与布局主题采用 MIT License；内置 Nunito 字体采用 SIL OFL 1.1；源自 Herdr 内置模组的衍生部分保留 Apache-2.0。
