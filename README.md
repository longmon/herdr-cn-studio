# herdr-cn-studio · 现代研发室

全新独立的 Herdr App 布局套件，采用**无左侧栏极简指挥台**架构与纯净双色主题，将终端工作区与 2.5D 实时互动研发空间融合于一体。可与已有的 `cozy-*`、`cn-*` 布局安全共存，互不干扰。

## 设计亮点

- **无左侧栏极简指挥台**：移除常驻左侧栏，顶部保留 40px `studio-bar` 指挥条（会话总览、Agent 账号与用量、视图切换），主区 `main` 铺满高专注度终端并搭配 28px 极简窗格栏 `studio-pane`。
- **双色现代主题**：
  - 亮色 `studio-cn-light`：纯净冷暖白画布 `#F7F8FA`、清爽白橡木地板与雾灰蓝地毯，搭配克莱因蓝 `#2563EB` 强调色。
  - 暗色 `studio-cn-dark`：深曜石画布 `#11141C` 与 `#141924 ~ #1E2636` 蓝灰建筑面，保留柔和暖黄落地灯/吊灯光晕形成冷暖高级对比，搭配冰青 `#38BDF8` 强调色。
- **三态自适应 2.5D 空间**（`studio-office`）：
  | 形态 | 适用停靠位 | 场景底图与数据 | 空间结构 |
  | --- | --- | --- | --- |
  | **竖版阶梯纵廊** | 右侧停靠（`office-right`，默认 380px 宽） | `art/{light,dark}/room-portrait.svg` · `scene-portrait.js` | 上段窗景咖啡休闲 / 中段答疑枢纽 / 下段 6 岛 24 工位 |
  | **超宽全景长廊** | 底部停靠（`office-bottom`，默认 250px 高） | `art/{light,dark}/room-wide.svg` · `scene-wide.js` | W/H ≈ 4.3 一字长廊：左休闲 / 中 2+2+2 工区 / 右答疑台 |
  | **标准悬浮版** | 悬浮小窗（PiP）与自由预览 | `art/{light,dark}/room.svg` · `scene-data.js` | 左 6 岛 24 工位 / 中央答疑台 / 右咖啡吧与休闲角 |
- **五路 Agent 实时联动**：内置 `scan.sh` 与指挥条监控，统一呈现 **Claude Code**、**Codex**、**Gemini**、**Kimi CLI** 与 **Herdr** 会话状态（等你回 / 待确认 / 开发中 / 已完成 / 摸鱼中），并支持实时走动、工位聚焦与对话气泡预览。
- **纯矢量 GPUI 资产**：全部房间底图、288 张人物姿态精灵、16 张现代道具与 24 张头像均严格零 `<filter>/<mask>/<text>/<clipPath>/<image>`，原生适配 GPUI 渲染。

## 目录结构

```text
herdr-cn-studio/
├── layouts/studio-cn.{json,png}      # 无左侧栏三区布局与预览图
├── themes/studio-cn-{light,dark}.json # 纯净白 #F7F8FA / 深曜石 #11141C 主题
├── keys.json                         # layout:studio-cn 专属快捷键片段
├── mods/
│   ├── studio-bar/                   # 顶栏极简指挥条（含 cca、usage-tap.sh、24 头像）
│   ├── studio-office/                # 三态自适应 2.5D 现代研发室（含 scan.sh、SVG 资产）
│   └── studio-pane/                  # 28px 极简窗格栏
├── tools/
│   ├── bake/                         # 房间、人物与道具单一数据源 SVG 烘焙器
│   └── verify-svg.mjs                # GPUI 纯矢量资产全量校验脚本
├── tests/test_scan_kimi.py           # Kimi CLI 扫描回归测试
└── install.sh                        # 独立安装与 mod 校验脚本
```

## 快捷键

对应 `keys.json` 中的 `layout:studio-cn` 配置段（可通过 `./install.sh --merge-keys` 安全合并并自动备份原文件为 `keys.json.bak`）：

| 快捷键 | 命令 | 说明 |
| --- | --- | --- |
| `Ctrl+Option+P` | `studio-bar.toggle` | 显示 / 隐藏 2.5D 研发室 |
| `Ctrl+Option+D` | `studio-bar.dock_next` | 循环切换停靠位置（右侧 / 底部 / 悬浮） |
| `Ctrl+Option+O` | `studio-bar.orient_next` | 切换场景朝向/空间形态 |
| `Cmd+=` / `Cmd++` | `studio-bar.font_in` | 放大终端字号 |
| `Cmd+-` | `studio-bar.font_out` | 缩小终端字号 |
| `Cmd+0` | `studio-bar.font_reset` | 重置终端字号与缩放 |
| `Cmd+[` | `studio-bar.prev` | 切换到上一个终端会话 |
| `Cmd+]` | `studio-bar.next` | 切换到下一个终端会话 |

## 安装

`install.sh` 仅安装 `layouts/studio-cn.{json,png}`、`themes/studio-cn-{light,dark}.json` 与 `mods/studio-{bar,office,pane}/`，并自动为 `scan.sh`、`cca`、`usage-tap.sh` 添加可执行权限及执行 `herdr-app check`，**不会修改或删除任何 `cozy-*` / `cn-*` 或内置布局**。

```sh
# 1. 预览安装计划（不实际写入）
./install.sh --dry-run --merge-keys

# 2. 正式安装到默认目录 ~/.config/herdr-app 并安全合并快捷键（自动生成 keys.json.bak）
./install.sh --merge-keys

# 3. 或安装到自定义目录
./install.sh --target /path/to/herdr-app --merge-keys
```

安装完成后，在 Herdr App 中选择布局 **「现代研发室」**（`studio-cn`）即可启用。

## 资源重烘与校验

### 重新烘焙 SVG 底图与资产

```sh
# 横版标准房间底图 + scene-data.js
bun tools/bake/bake-room.mjs

# 竖版阶梯纵廊底图 + scene-portrait.js
bun tools/bake/bake-room-portrait.mjs

# 底部 4:1 超宽全景长廊底图 + scene-wide.js
bun tools/bake/bake-room-wide.mjs

# 人物与头像 / 现代道具（按需运行）
bun tools/bake/bake-people.mjs
bun tools/bake/bake-props.mjs
```

### 运行全套校验

```sh
# 全量校验 SVG 资产（6 张三态房间底图 + 288 人物 + 16 现代道具 + 24 头像 + 基础特效）
bun tools/verify-svg.mjs --scope=all --include-base

# 仅校验某类资产
bun tools/verify-svg.mjs --scope=rooms
bun tools/verify-svg.mjs --scope=people
bun tools/verify-svg.mjs --scope=props

# 安装脚本语法与预览自测
sh -n install.sh
sh install.sh --dry-run --merge-keys

# 校验 3 个 Mod
herdr-app check ~/.config/herdr-app/mods/studio-bar
herdr-app check ~/.config/herdr-app/mods/studio-office
herdr-app check ~/.config/herdr-app/mods/studio-pane

# 扫描器回归测试（Kimi CLI）
python3 -m unittest tests/test_scan_kimi.py
```

## 许可

见 [LICENSE](./LICENSE)。
