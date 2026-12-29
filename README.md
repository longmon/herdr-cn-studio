# Studio 3D (herdr-studio-3d)

> A modern 3D studio layout and theme suite for [Herdr](https://herdr.dev) — featuring 24 unique 3D blind-box colleagues with native 4-way walk/run & low-hand typing animations, spacious two-line Space/Session cards, an independent scene Day/Night toggle, 3-mode adaptive 0° orthographic views, and live 5-agent tracking.

![Herdr Layout](https://img.shields.io/badge/Herdr_Layout-studio--3d-2563EB?style=flat-square)
![3D Cast](https://img.shields.io/badge/3D_Cast-24%C3%97_Unique-10B981?style=flat-square)
![Scene](https://img.shields.io/badge/Scene-Day%2FNight_Auto-38BDF8?style=flat-square)
![License](https://img.shields.io/badge/License-MIT-64748B?style=flat-square)

![Studio 3D — Dark Theme & Night Studio](preview.png)

## Highlights

- **24 Unique 3D Blind-Box Colleagues** — 24 completely distinct stylized characters (`people-3d-v2`, 432 light + 432 dark `228×368 RGBA` sprites) paired with `24` `128×128` rounded Morandi avatars (`faces-3d-v2`). Built with native **4-way walk/run dual-frame animations** (`260ms` casual stroll for `Idle` / `Done`, `145ms` urgent run for `Working` / `Needs you` / `Approve`, strictly mutually exclusive opacity for zero ghosting) and **low-hand seated typing dual-frame animations** with rigid head registration.
- **Spacious Two-Line Session Cards & Space Tree** — Collapsible left **Spaces & Sessions** sidebar (`236px` default, `Ctrl+Option+S`) featuring **52px two-line cards**, **34×34 3D avatars**, live status pills with native GPUI breathing pulse (`Working`, `Needs you`, `Approve`, `Done`, `Idle`), real **agent/model badges** (e.g., `Claude · Opus 4.6`, `Codex · GPT-5.3`, `Gemini · 2.5 Pro`, `Kimi · K2.5`), **stable tab/pane ordering** (never auto-jumps on status churn), and two-way sync with Herdr native `tab.rename` & `space.rename`.
- **Independent Scene Day/Night Auto-Switch** — Switch the **3D studio scene** between sunlit **Day** (`06:00–19:00`), warm-lit **Night** (`19:00–06:00`), or **Auto** directly from the top bar — **without changing your terminal or sidebar theme**.
- **3-Mode Adaptive 0° Orthographic Studio** — Seamlessly toggle between **Right Portrait Dock** (`380px`), **Bottom 4:1 Ultra-Wide Panorama** (`250px`), and **Floating PiP** (`Ctrl+Option+D`) with zero black bars. All colleagues stay visible with ambient lounge/corridor strolling, interactive click-to-focus memo cards, wheel zoom & pan, and a customizable brand wall (showcasing [Momentide](https://momentide.app)).
- **5-Agent Live Integration** — Built-in `scan.sh` tracks **Claude Code**, **Codex CLI**, **Gemini CLI**, **Kimi CLI**, and **Herdr** native agents automatically, alongside account usage readouts in the top bar.

## Previews

### Bottom 4:1 Ultra-Wide Panorama (Dark)

![Studio 3D bottom ultra-wide dark panorama](assets/preview-bottom.png)

### Light Theme & Day Studio

![Studio 3D light theme and day studio](assets/preview-light.png)

## Install

Non-invasive by design: installs only `studio-3d` layouts, themes, and `studio-*` mods — **never modifies or removes your existing layouts**.

### Option 1 · Official Herdr Agent Install (Recommended)

Send this message to any coding agent running inside Herdr (Claude Code, Codex, Gemini, Kimi, etc.):

```text
Read ~/.config/herdr-app/AGENTS.md, then add this layout: https://github.com/longmon/herdr-studio-3d
```

The agent reads `~/.config/herdr-app/AGENTS.md` and this repository's [RECIPE.md](./RECIPE.md), copies the files, sets executable permissions, safely merges the `"layout:studio-3d"` key bindings, and verifies all 3 mods with `herdr-app check`. Press `Ctrl+Shift+L` and pick **Studio 3D** (`studio-3d`).

> Once listed in the Herdr Gallery, you can also reference `herdr.dev/layouts/longmon/herdr-studio-3d`.

### Option 2 · Manual Install (Add it)

```sh
git clone https://github.com/longmon/herdr-studio-3d.git
cd herdr-studio-3d

TARGET="${HERDR_APP_HOME:-$HOME/.config/herdr-app}"
mkdir -p "$TARGET/layouts" "$TARGET/themes" "$TARGET/mods"

# 1. Copy layout, themes, and all 3 mods
cp layouts/studio-3d.json layouts/studio-3d.png "$TARGET/layouts/"
cp themes/studio-3d-light.json themes/studio-3d-dark.json "$TARGET/themes/"
rm -rf "$TARGET/mods/studio-bar" "$TARGET/mods/studio-office" "$TARGET/mods/studio-pane"
cp -R mods/studio-bar mods/studio-office mods/studio-pane "$TARGET/mods/"

# 2. Mark bundled scanner & usage helpers executable
chmod +x \
  "$TARGET/mods/studio-office/scan.sh" \
  "$TARGET/mods/studio-bar/cca" \
  "$TARGET/mods/studio-bar/usage-tap.sh"

# 3. Validate all 3 mods
for mod in studio-bar studio-office studio-pane; do
  herdr-app check "$TARGET/mods/$mod"
done
```

Merge the `"layout:studio-3d"` section from [keys.json](./keys.json) into `$TARGET/keys.json` (do not overwrite your existing sections):

```json
"layout:studio-3d": {
  "cmd-shift-n": "studio-bar.new_session",
  "ctrl-alt-n": "studio-bar.new_session",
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

Switch to the layout via `Ctrl+Shift+L` → **Studio 3D**, or run:

```sh
herdr-app do layout.switch --name studio-3d
```

### Option 3 · Optional Helper Script

```sh
# Remote install + safe key merge (backs up existing keys.json to keys.json.bak)
curl -fsSL https://raw.githubusercontent.com/longmon/herdr-studio-3d/main/install.sh | sh -s -- --merge-keys

# Pin a specific release tag (e.g., v2.0.0)
curl -fsSL https://raw.githubusercontent.com/longmon/herdr-studio-3d/main/install.sh | sh -s -- --ref v2.0.0 --merge-keys

# Install without touching keys.json
curl -fsSL https://raw.githubusercontent.com/longmon/herdr-studio-3d/main/install.sh | sh

# Local install / dry-run preview
./install.sh --dry-run --merge-keys
./install.sh --merge-keys
```

To **update**, re-run the install command. To **uninstall** only `studio-3d` files and key bindings:

```sh
./uninstall.sh
# or remotely:
curl -fsSL https://raw.githubusercontent.com/longmon/herdr-studio-3d/main/install.sh | sh -s -- --uninstall
```

## Keyboard Shortcuts

Bindings in `keys.json` under `"layout:studio-3d"`:

| Shortcut | Command | Action |
| --- | --- | --- |
| `Cmd+Shift+N` / `Ctrl+Option+N` | `studio-bar.new_session` | Open quick new session menu |
| `Ctrl+Option+S` | `studio-bar.spaces_toggle` | Toggle left `Spaces & Sessions` sidebar |
| `Ctrl+Option+P` | `studio-bar.toggle` | Show / hide the 3D studio |
| `Ctrl+Option+D` | `studio-bar.dock_next` | Cycle studio dock: Right / Bottom / Floating PiP |
| `Ctrl+Option+O` | `studio-bar.orient_next` | Cycle studio scene orientation (`auto` / portrait / wide / landscape) |
| `Cmd+=` / `Cmd++` | `studio-bar.font_in` | Increase terminal font size |
| `Cmd+-` | `studio-bar.font_out` | Decrease terminal font size |
| `Cmd+0` | `studio-bar.font_reset` | Reset terminal font size |
| `Cmd+[` | `studio-bar.prev` | Focus previous session |
| `Cmd+]` | `studio-bar.next` | Focus next session |

### Extra Commands & Tips

- **Independent scene Day/Night**: click the scene toggle in the top bar, or trigger `studio-bar.theme_next`, `studio-bar.theme_auto`, `studio-bar.theme_light`, or `studio-bar.theme_dark` via `herdr-app do` / custom key bindings.
- **Native rename sync**: renaming a tab or space with Herdr (`herdr-app do tab.rename --id <id> --name "<title>"` or `space.rename`) or the sidebar pencil icon updates the sidebar, pane header (`studio-pane`), and 3D office bubbles together.

## Directory Structure

```text
herdr-studio-3d/
├── layouts/
│   ├── studio-3d.json                 # 3-region adaptive layout definition
│   └── studio-3d.png                  # Layout picker preview image
├── themes/
│   ├── studio-3d-light.json           # Clean warm-white light theme
│   └── studio-3d-dark.json            # Deep obsidian dark theme
├── keys.json                          # "layout:studio-3d" key bindings snippet
├── mods/
│   ├── studio-bar/                    # Top bar & 236px Spaces/Sessions rail (52px cards, faces-3d-v2/, cca, usage-tap.sh)
│   ├── studio-office/                 # Adaptive 0° 3D studio (scan.sh, office-view.js, place.js, scene-*.js, art/)
│   │   ├── art/brand/                 # Customizable brand wall logo (momentide-logo.png)
│   │   ├── art/{light,dark}/          # Day/Night 0° room SVGs, furniture & people-3d-v2/ (432 sprites each)
│   │   ├── fonts/                     # Bundled Nunito font + OFL.txt
│   │   └── icons/                     # UI SVG icons
│   └── studio-pane/                   # 28px minimal pane header (synced with tab.rename aliases)
├── tools/
│   ├── bake/                          # cast_v2.json, Codex sheet generators, slicers & room SVG bakers
│   ├── build-preview.mjs              # Preview board builder
│   └── verify-svg.mjs                 # GPUI-safe SVG validator
├── tests/
│   ├── test_studio_adaptive.mjs       # Layout, animation mutex, mirroring & day/night tests
│   ├── test_scan_kimi.py              # Kimi CLI scanner tests
│   ├── test_slice_character_sheet.py  # 3×2 base sheet slicer tests
│   ├── test_slice_work_frames.py      # 2×2 typing frame registration tests
│   └── test_slice_walk_frames.py      # 3×2 4-way walk slicer & mirror tests
├── assets/
│   ├── preview-bottom.png             # Bottom 4:1 ultra-wide dark panorama screenshot
│   ├── preview-light.png              # Light theme & day studio screenshot
│   └── preview-dark.png               # Dark theme & night studio copy (for external links)
├── preview.png                        # Hero dark-mode screenshot (Dark Theme & Night Studio)
├── RECIPE.md                          # Official Herdr Gallery / AI agent install blueprint
├── install.sh                         # Optional local/remote installer & uninstaller
├── uninstall.sh                       # Optional safe uninstaller
├── CHANGELOG.md                       # Release history
└── LICENSE                            # License boundaries (MIT / OFL-1.1 / Apache-2.0)
```

## Development & Checks

```sh
# Layout, dual-frame mutex, mirroring & scene adaptive tests
bun test ./tests/test_studio_adaptive.mjs

# Scanner & sprite-slicer unit tests
python3 -m unittest tests/test_scan_kimi.py
python3 -m unittest tests/test_slice_character_sheet.py
python3 -m unittest tests/test_slice_work_frames.py
python3 -m unittest tests/test_slice_walk_frames.py

# Validate GPUI-compatible pure vector SVGs
bun tools/verify-svg.mjs --scope=all --include-base

# Shell syntax & dry-run check
sh -n install.sh uninstall.sh
sh install.sh --dry-run --merge-keys

# Verify all 3 mods in Herdr App
herdr-app check ~/.config/herdr-app/mods/studio-bar
herdr-app check ~/.config/herdr-app/mods/studio-office
herdr-app check ~/.config/herdr-app/mods/studio-pane
```

## Credits & License

- Built for [Herdr](https://herdr.dev).
- Inspired by [lcalmsky/herdr-cozy-office](https://github.com/lcalmsky/herdr-cozy-office).
- Default brand wall showcases [Momentide](https://momentide.app).
- **License**:
  - Layout, themes, scripts, and original code: **MIT License** (see [LICENSE](./LICENSE)).
  - `mods/studio-office/fonts/` (Nunito): **SIL Open Font License 1.1** (`mods/studio-office/fonts/OFL.txt`).
  - `mods/studio-pane/` portions derived from Herdr's shipped pane/tabs mod: **Apache License 2.0**.

---

## 中文简介

**Studio 3D（`herdr-studio-3d`）** 是面向 [Herdr](https://herdr.dev) 的现代 3D 研发室布局与主题套件（布局名 `studio-3d`）。内置 **24 位完全独立的 3D 盲盒同事**（`people-3d-v2` 亮/暗各 432 张精灵帧 + `faces-3d-v2` 24 张莫兰迪圆角头像）、**原生四向走跑双帧动画**（慢走 `260ms` / 小跑 `145ms`，严格互斥零重影）与 **低手位端坐打字动画**；左侧提供 `52px` 双行宽敞会话卡片、`34×34` 3D 头像、真实 Agent/模型徽标、固定不乱跳的 Tab 顺序及 `tab.rename`/`space.rename` 三端双向同步；支持 **独立于终端主题的 3D 场景昼夜自动切换**（`06:00–19:00` 白天 / `19:00–06:00` 夜晚）与右侧 / 底部 4:1 超宽全景 / 悬浮小窗三态自适应。

在 Herdr 里直接发给你的 Coding Agent 即可零侵入安装：

```text
Read ~/.config/herdr-app/AGENTS.md, then add this layout: https://github.com/longmon/herdr-studio-3d
```

安装完成后按 `Ctrl+Shift+L` 切换为 **Studio 3D** 即可体验。
