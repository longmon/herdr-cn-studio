# herdr-cn-studio · 现代研发室

> Modern Chinese R&D Studio 3D Layout & Theme Suite for [Herdr](https://herdr.dev) — featuring 24 unique 3D blind-box colleagues with native 4-way walking & typing animations, a collapsible Space/Session sidebar, adaptive 0° orthographic studio views, and Light/Dark themes.

![Herdr Layout](https://img.shields.io/badge/Herdr_Layout-studio--cn-2563EB?style=flat-square)
![3D Cast](https://img.shields.io/badge/3D_Cast-24%C3%97_Unique-10B981?style=flat-square)
![Themes](https://img.shields.io/badge/Themes-Light_%26_Dark-111827?style=flat-square)
![License](https://img.shields.io/badge/License-MIT-64748B?style=flat-square)

面向现代终端工作流的 [Herdr App](https://herdr.dev) 独立布局与主题套件，将两级空间导航、五路 AI Coding Agent 实时监控与 0° 正交全幅 3D 现代研发室融为一体。安装过程零侵入，**不修改或删除任何已有 `cozy-*` / `cn-*` 或内置布局**。

![现代研发室亮色预览](preview.png)

---

## 核心亮点

1. **24 位独一无二的 3D 盲盒中国研发同事**
   - 24 名成员拥有完全独立的脸型神态、肤色、发型、潮酷配饰与穿搭版型（告别千篇一律的换色娃娃与胸前挂绳大工牌），配套 `24` 张 `128×128` 莫兰迪圆角 3D 头像（`faces-3d-v2/`）及亮/暗双套 `228×368 RGBA` 精灵帧（`432×2` 张）。
   - 内置 **原生四向走路 / 小跑双帧动画**：`空闲中 / 已完成` 状态舒缓漫步（`260ms/步`），`开发中 / 等你回 / 待确认` 状态紧急小跑（`145ms/步`），A/B 双帧采用严格互斥不透明度切换，杜绝重影与闪烁。
   - 内置 **原生坐姿超低手位打字双帧动画**：基于头部像素级刚性配准，工位端坐敲击时头部稳固不抖，仅手指轻微交替动作。

2. **左侧两级 `Space → 会话` 树与自定义命名**
   - 左侧常驻可折叠空间树（默认 `236px`，支持拖拽 `180~360px` 与 `Ctrl+Option+S` 一键显隐），按 Space 分组清晰展示全部终端与 Agent 会话。
   - 支持就地自定义 **空间名** 与 **会话别名**（持久化存储并实时同步到顶栏 `studio-bar`、窗格头 `studio-pane` 与研发室气泡），并内建 Agent 账号与用量展示。

3. **三态自适应 0° 全幅现代研发室**
   - 同一套 `studio-office` 模组支持 **右侧停靠竖版**（`380px`）、**底部 4:1 超宽全景长廊**（`250px`）与 **悬浮小窗（PiP）** 无缝切换（`Ctrl+Option+D` / `Ctrl+Option+O`），0° 正交满幅延展无黑边。
   - 研发室始终全员常显；已标阅的完成会话与空闲同事会在走廊与茶水间休闲漫步，不再凭空消失。

4. **五路 AI Coding Agent 实时联动**
   - 内置 `scan.sh` 自动识别并聚合 **Claude Code**、**Codex CLI**、**Gemini CLI**、**Kimi CLI** 与 **Herdr** 会话状态，统一映射为 `等你回` / `待确认` / `开发中` / `已完成` / `空闲中` 五态标识。
   - 支持点击工位或人物直达对应终端、滚轮缩放漫游、智能避让对话气泡与会话详情卡片。

5. **亮 / 暗双色现代主题**
   - 亮色 `studio-cn-light`：暖白画布 `#F7F8FA`、白橡木与微水泥浅色空间、克莱因蓝 `#2563EB` 强调色。
   - 暗色 `studio-cn-dark`：深曜石画布 `#11141C` 与 `#181D29 / #1F2636` 蓝灰建筑面、冰青 `#38BDF8` 强调色与柔和暖光对比；全部 3D 角色与房间底图均配备独立亮/暗双套美术资产。

---

## 多形态与深浅主题预览

| 暗色主题（`studio-cn-dark`） | 底部 4:1 超宽全景长廊（`office-bottom`） |
| :---: | :---: |
| ![现代研发室暗色主题预览](assets/preview-dark.png) | ![现代研发室底部超宽长廊预览](assets/preview-bottom.png) |

---

## 快速安装

> 零侵入安装：仅写入 `layouts/studio-cn.{json,png}`、`themes/studio-cn-{light,dark}.json` 与 `mods/studio-{bar,office,pane}/`，不会触碰已有 `cozy-*` / `cn-*` 或内置布局。

### 方式一：Herdr 官方方式 — 让你的 Coding Agent 一句话安装（推荐）

在 Herdr 中直接向你的 Coding Agent（Claude Code / Codex / Gemini / Kimi 等）发送：

```text
Read ~/.config/herdr-app/AGENTS.md, then add this layout: https://github.com/longmon/herdr-cn-studio
```

Agent 会读取 `~/.config/herdr-app/AGENTS.md` 与本仓库的 [RECIPE.md](./RECIPE.md)，自动完成文件复制、可执行权限设置、`keys.json` 安全合并（保留原有快捷键）与 `herdr-app check` 校验，不影响已有布局。完成后按 `Ctrl+Shift+L` 即可切换为 **「现代研发室」**（`studio-cn`）。

> 注：被 `herdr.dev` Gallery 收录后，也可直接使用 `herdr.dev/layouts/longmon/herdr-cn-studio`。

### 方式二：官方标准手动安装（Add it）

与 [lcalmsky/herdr-cozy-office](https://github.com/lcalmsky/herdr-cozy-office) 保持一致的透明原生步骤：

```sh
git clone https://github.com/longmon/herdr-cn-studio.git
cd herdr-cn-studio

TARGET="${HERDR_APP_HOME:-$HOME/.config/herdr-app}"
mkdir -p "$TARGET/layouts" "$TARGET/themes" "$TARGET/mods"

# 1. 复制布局、主题与 3 个 Mod
cp layouts/studio-cn.json layouts/studio-cn.png "$TARGET/layouts/"
cp themes/studio-cn-light.json themes/studio-cn-dark.json "$TARGET/themes/"
rm -rf "$TARGET/mods/studio-bar" "$TARGET/mods/studio-office" "$TARGET/mods/studio-pane"
cp -R mods/studio-bar mods/studio-office mods/studio-pane "$TARGET/mods/"

# 2. 为内置扫描与用量脚本添加可执行权限
chmod +x \
  "$TARGET/mods/studio-office/scan.sh" \
  "$TARGET/mods/studio-bar/cca" \
  "$TARGET/mods/studio-bar/usage-tap.sh"

# 3. 校验全部 3 个 Mod
for mod in studio-bar studio-office studio-pane; do
  herdr-app check "$TARGET/mods/$mod"
done
```

将本仓库 [keys.json](./keys.json) 中的 `"layout:studio-cn"` 分组**合并**进 `$TARGET/keys.json`（不要覆盖已有分组）：

```json
"layout:studio-cn": {
  "ctrl-alt-s": "studio-bar.spaces_toggle",
  "ctrl-alt-p": "studio-bar.toggle",
  "ctrl-alt-d": "studio-bar.dock_next",
  "ctrl-alt-o": "studio-bar.orient_next",
  "cmd-=": "studio-bar.font_in",
  "cmd-+": "studio-bar.font_in",
  "cmd--": "studio-bar.font_out",
  "cmd-0": "studio-bar.font_reset",
  "cmd-[": "studio-bar.prev",
  "cmd-]": "studio-bar.next"
}
```

启用布局：按 `Ctrl+Shift+L` 在布局选择器中切换为 **「现代研发室」**（`studio-cn`），或在终端执行：

```sh
herdr-app do layout.switch --name studio-cn
```

### 方式三：可选辅助脚本（便捷安装 / 更新 / 卸载）

如果你希望由脚本自动完成备份与合并，也可使用仓库附带的辅助脚本：

```sh
# 克隆后本地安装并安全合并快捷键（自动备份原 keys.json 为 keys.json.bak）
./install.sh --merge-keys

# 或远程一键安装 / 指定版本（例如 v1.0.0）
curl -fsSL https://raw.githubusercontent.com/longmon/herdr-cn-studio/main/install.sh | sh -s -- --merge-keys
curl -fsSL https://raw.githubusercontent.com/longmon/herdr-cn-studio/main/install.sh | sh -s -- --ref v1.0.0 --merge-keys

# 纯安装（不改动 keys.json）
curl -fsSL https://raw.githubusercontent.com/longmon/herdr-cn-studio/main/install.sh | sh
```

- **平滑更新**：重新执行安装命令或重新让 Agent 按 [RECIPE.md](./RECIPE.md) 同步即可，自定义别名与已有布局配置不受影响。
- **安全卸载**：仅移除 `studio-cn` 专属文件与 `"layout:studio-cn"` 快捷键段，不影响其它布局。
  ```sh
  ./uninstall.sh
  # 或远程卸载：
  curl -fsSL https://raw.githubusercontent.com/longmon/herdr-cn-studio/main/install.sh | sh -s -- --uninstall
  ```

---

## 快捷键一览

对应 `keys.json` 中的 `layout:studio-cn` 配置段：

| 快捷键 | 内部命令 | 说明 |
| --- | --- | --- |
| `Ctrl+Option+S` | `studio-bar.spaces_toggle` | 显示 / 隐藏左侧两级空间树 |
| `Ctrl+Option+P` | `studio-bar.toggle` | 显示 / 隐藏 3D 现代研发室 |
| `Ctrl+Option+D` | `studio-bar.dock_next` | 循环切换研发室停靠位（右侧 / 底部 / 悬浮） |
| `Ctrl+Option+O` | `studio-bar.orient_next` | 切换场景朝向 / 空间形态（`auto` / 竖版 / 超宽 / 横版） |
| `Cmd+=` / `Cmd++` | `studio-bar.font_in` | 放大终端字号 |
| `Cmd+-` | `studio-bar.font_out` | 缩小终端字号 |
| `Cmd+0` | `studio-bar.font_reset` | 重置终端字号 |
| `Cmd+[` | `studio-bar.prev` | 切换到上一个会话 |
| `Cmd+]` | `studio-bar.next` | 切换到下一个会话 |

---

## 目录结构

```text
herdr-cn-studio/
├── layouts/
│   ├── studio-cn.json                 # 三区自适应布局（顶栏 + 空间树 + 主区/研发室）
│   └── studio-cn.png                  # 布局选择器预览图
├── themes/
│   ├── studio-cn-light.json           # 暖白现代亮色主题
│   └── studio-cn-dark.json            # 深曜石现代暗色主题
├── keys.json                          # layout:studio-cn 专属快捷键段
├── mods/
│   ├── studio-bar/                    # 顶栏指挥条 & 左侧两级空间树（含 cca、usage-tap.sh、faces-3d-v2/）
│   ├── studio-office/                 # 三态自适应 0° 研发室（含 scan.sh、office-view.js、place.js、art/）
│   │   ├── art/{light,dark}/          # 亮/暗双套 0° 房间底图、家具道具与 people-3d-v2/（各 432 帧）
│   │   ├── fonts/                     # 内置 Nunito 字体及 OFL.txt
│   │   └── icons/                     # 界面 SVG 图标
│   └── studio-pane/                   # 28px 极简窗格头（同步自定义会话别名）
├── tools/
│   ├── bake/                          # cast_v2.json、Codex 出图脚本、切图与配准管线、房间烘焙器
│   ├── build-preview.mjs              # 预览拼图辅助脚本
│   └── verify-svg.mjs                 # GPUI 纯矢量 SVG 合规校验器
├── tests/
│   ├── test_studio_adaptive.mjs       # 布局、双帧动画、镜像与场景自适应测试
│   ├── test_scan_kimi.py              # Kimi CLI 状态扫描回归测试
│   ├── test_slice_character_sheet.py  # 3×2 基础角色表切图与抠图测试
│   ├── test_slice_work_frames.py      # 2×2 工作双帧刚性配准测试
│   └── test_slice_walk_frames.py      # 3×2 四向行走切图与镜像对齐测试
├── RECIPE.md                          # Herdr 官方 Gallery / Agent 自动安装配方
├── install.sh                         # 零侵入安装、远程安装与 mod 校验脚本
├── uninstall.sh                       # 仅移除 studio-cn 专属文件的安全卸载脚本
├── CHANGELOG.md                       # 版本发布记录
└── LICENSE                            # 许可声明
```

---

## 开发者校验命令

```sh
# 空间自适应、双帧动画互斥与渲染逻辑测试
bun test ./tests/test_studio_adaptive.mjs

# Kimi CLI 扫描器与三套切图管线单元测试
python3 -m unittest tests/test_scan_kimi.py
python3 -m unittest tests/test_slice_character_sheet.py
python3 -m unittest tests/test_slice_work_frames.py
python3 -m unittest tests/test_slice_walk_frames.py

# GPUI 纯矢量 SVG 资产校验
bun tools/verify-svg.mjs --scope=all --include-base

# 安装脚本语法与干跑自检
sh -n install.sh
sh install.sh --dry-run --merge-keys

# 使用 Herdr App 校验全部 3 个 Mod
herdr-app check ~/.config/herdr-app/mods/studio-bar
herdr-app check ~/.config/herdr-app/mods/studio-office
herdr-app check ~/.config/herdr-app/mods/studio-pane
```

---

## 致谢与许可证

- 感谢 [Herdr](https://herdr.dev) 提供极速可扩展的现代终端与布局运行框架。
- 感谢上游项目 [lcalmsky/herdr-cozy-office](https://github.com/lcalmsky/herdr-cozy-office) 对本布局空间架构与交互范式的启发。
- **许可边界**：
  - 本仓库布局、主题、脚本及原创实现采用 **MIT License**（详见 [LICENSE](./LICENSE)）。
  - `mods/studio-office/fonts/` 中的 Nunito 字体采用 **SIL Open Font License 1.1**（见 `mods/studio-office/fonts/OFL.txt`）。
  - 基于 Herdr 内置模组衍生修改的部分保留 **Apache License 2.0**。
