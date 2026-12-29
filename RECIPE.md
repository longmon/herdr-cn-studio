# Studio 3D

A modern 3D studio layout and theme suite for [Herdr](https://herdr.dev) that pairs a collapsible two-level `Spaces & Sessions` rail (with spacious 52px cards and 34px 3D avatars) with a 3-mode adaptive 0° orthographic studio inhabited by 24 unique 3D blind-box colleagues, independent scene Day/Night switching, and live 5-agent integration.

![Studio 3D — Dark Theme & Night Studio](preview.png)

## What you see

### Window geometry (`layouts/studio-3d.json`)

The root container is a `column` with `titlebar: "none"`, `traffic_lights: [14, 14]`, `terminal_padding: [14, 12]`, `background: "chrome"`, and theme pairs `{ light: "studio-3d-light", dark: "studio-3d-dark" }`:

- **`studio-topbar`** (`height: 40px`, `window_drag: true`): mounts `studio-bar` (`role: "bar"`) with the sidebar toggle, status summary counts, independent 3D scene Day/Night selector, dock/orientation switcher, and agent account/usage controls.
- **`studio-body`** (`row`, `gap: 8`, `padding: [6, 8]`, resizable divider):
  - **`studio-spaces`** (visible by default, `width: 236px`, range `180–360px`): mounts `studio-bar` with `props: { role: "spaces-rail" }`. Renders two-level **Spaces & Sessions** grouping with **52px two-line session cards**, **34×34 rounded 3D avatars** (`faces-3d-v2/`), live status pills with native GPUI breathing pulse (`Working`, `Needs you`, `Approve`, `Done`, `Idle`), and real agent/model badges (e.g. `Claude`, `Codex · GPT-*`, `Gemini`, `Kimi`).
  - **`studio-main-col`** (`column`, `gap: 8`, resizable divider):
    - **`main`**: active tab terminal block (`radius: 10`, `1px border`, focused `2px accent`, `lone: true`) topped by an always-visible `28px` minimal pane header (`mod: "studio-pane"`).
    - **`office-bottom`** (`hidden: true` by default, `height: 250px`, range `180–480px`): mounts `studio-office` with `props: { role: "dock-bottom" }` for the 4:1 ultra-wide panorama corridor.
  - **`office-right`** (visible by default, `width: 380px`, range `280–720px`): mounts `studio-office` with `props: { role: "dock-right" }` for the portrait studio view.
- **Floating PiP**: a third view mode sharing the same `studio-office` mod (default `360×196`), cycled with `studio-bar.dock_next`.

### 3D Studio Cast & Brand Wall

- **24 unique 3D blind-box colleagues**: `mods/studio-office/art/{light,dark}/people-3d-v2/` holds `432` light + `432` dark `228×368 RGBA` sprites (18 poses per character), paired with `24` `128×128 RGBA` Morandi rounded avatars in `mods/studio-bar/faces-3d-v2/`.
- **Three 0° orthographic rooms** (both light and dark SVG sets): `room.svg` (landscape/PiP), `room-portrait.svg` (right dock), and `room-wide.svg` (bottom 4:1 panorama), filling the block edge-to-edge with no black bars.
- **Brand wall (`brandSign`)**: displays `mods/studio-office/art/brand/momentide-logo.png` (`Momentide · https://momentide.app`) mounted cleanly on the studio back wall:
  - `scene-data.js`: `{ cx: 598, cy: -58, w: 188, h: 46 }`
  - `scene-portrait.js`: `{ cx: 240, cy: 235.48, w: 196.8, h: 46 }`
  - `scene-wide.js`: `{ cx: 1454, cy: -58, w: 188, h: 46 }`

### Theme palettes

| Token | `studio-3d-light` (`themes/studio-3d-light.json`) | `studio-3d-dark` (`themes/studio-3d-dark.json`) |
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

## How it behaves

- **5-agent live tracking**: `mods/studio-office/scan.sh` detects **Claude Code**, **Codex CLI**, **Gemini CLI**, **Kimi CLI**, and **Herdr** sessions and maps them to five clear states:
  - `working` (`Working` — `#2563EB` light / `#38BDF8` dark): seated low-hand typing loop; runs at `145ms/step` when relocating.
  - `needs` (`Needs you` — `#EF4444` light / `#FB7185` dark): high-priority speech bubble; runs at `145ms/step`.
  - `approve` (`Approve` — `#F59E0B` light / `#FBBF24` dark): approval prompt bubble; runs at `145ms/step`.
  - `done` (`Done` — `#10B981` light / `#34D399` dark): completion alert; viewed sessions transition to ambient lounge strolling at `260ms/step` while staying visible.
  - `idle` (`Idle` — `#94A3B8` light / `#64748B` dark): always visible, strolling casually through corridors and lounge zones at `260ms/step`.
- **Native dual-frame animations**:
  - 4-way movement uses `walk-{down,right,left,up}-{a,b}` (where `left` is mirrored from `right` around `cx = 108` to eliminate asymmetric hairstyle drift).
  - Seated desk work uses `sit-{a,b}` and `back-{a,b}` low-hand typing frames aligned via rigid head registration.
  - Both systems swap frames via strictly mutually exclusive `opacity` (`showB ? 0 : 1` vs `showB ? 1 : 0`) to prevent double-exposure ghosting.
- **Independent scene Day/Night auto-switch**: `studio-bar` exposes `theme_next`, `theme_auto`, `theme_light`, and `theme_dark` to switch **only the 3D studio scene** between sunlit Day (`06:00–19:00`) and warm-lit Night (`19:00–06:00`) without altering Herdr's terminal or sidebar theme.
- **Interactive studio canvas**: Clicking any colleague opens an anchored detail/memo card with status summary and quick actions; scrolling zooms smoothly and dragging pans across the orthographic floorplan; clicking the wall logo opens `https://momentide.app`.
- **Stable ordering & two-way rename sync**: Tabs and panes keep their fixed order rather than jumping on status changes. Native `tab.rename` / `space.rename` (and the sidebar rename pencil) persist custom titles and propagate immediately across `studio-bar`, `studio-pane`, and `studio-office` bubbles.
- **Keyboard shortcuts (`keys.json` → `"layout:studio-3d"`)**:

| Key | Command | Action |
| --- | --- | --- |
| `cmd-shift-n` / `ctrl-alt-n` | `studio-bar.new_session` | Open quick new session menu |
| `ctrl-alt-s` | `studio-bar.spaces_toggle` | Toggle left `Spaces & Sessions` sidebar |
| `ctrl-alt-p` | `studio-bar.toggle` | Show / hide the 3D studio |
| `ctrl-alt-d` | `studio-bar.dock_next` | Cycle dock mode (Right / Bottom / Floating PiP) |
| `ctrl-alt-o` | `studio-bar.orient_next` | Cycle scene orientation (`auto` / portrait / wide / landscape) |
| `cmd-=` / `cmd-+` | `studio-bar.font_in` | Increase terminal font size |
| `cmd--` | `studio-bar.font_out` | Decrease terminal font size |
| `cmd-0` | `studio-bar.font_reset` | Reset terminal font size |
| `cmd-[` | `studio-bar.prev` | Focus previous session |
| `cmd-]` | `studio-bar.next` | Focus next session |

## Built from

- **Layout**: `layouts/studio-3d.json`, `layouts/studio-3d.png`
- **Themes**: `themes/studio-3d-light.json`, `themes/studio-3d-dark.json`
- **Key bindings snippet**: `keys.json` (`"layout:studio-3d"` section only)
- **Mods** (copied to `~/.config/herdr-app/mods/`):
  - `mods/studio-bar/` (`title: "Studio 3D Bar"`, `overlay.kind: "popup"`): top command bar & `spaces-rail`, `main.js`, `models.mjs`, `codex-usage.mjs`, `usage-api.mjs`, `cca` (**`chmod +x`**), `usage-tap.sh` (**`chmod +x`**), and `faces-3d-v2/0.png .. 23.png` (24 × `128×128 RGBA`).
  - `mods/studio-office/` (`title: "Studio 3D Office"`, `focusable: true`): `main.js`, `office-view.js`, `place.js`, `pip.js`, `zoom.js`, `site.js`, `demo.js`, `hangul.js`, `scan.sh` (**`chmod +x`**), `scene-data.js`, `scene-portrait.js`, `scene-wide.js` (each defines `brandSign`), plus:
    - `art/brand/momentide-logo.png` (customizable wall logo)
    - `art/{light,dark}/room.svg`, `room-portrait.svg`, `room-wide.svg`, and furniture SVGs
    - `art/{light,dark}/people-3d-v2/` (`432` light + `432` dark `228×368 RGBA` sprites)
    - `fonts/` (Nunito + `OFL.txt`) and `icons/`
  - `mods/studio-pane/` (`title: "Studio 3D Pane"`): `28px` pane header synced with `tab.rename` / custom aliases.
- **Runtime prerequisites**: `sh` and `python3` (for `scan.sh`, `cca`, `usage-tap.sh`, and optional `keys.json` merging). No third-party Python or Node packages are required at runtime.

## Watch out

- **Never disturb existing user layouts**: Only copy `layouts/studio-3d.{json,png}`, `themes/studio-3d-{light,dark}.json`, and `mods/studio-{bar,office,pane}/`. Merge only the `"layout:studio-3d"` section into `~/.config/herdr-app/keys.json` (back up `keys.json.bak` first).
- **Executable bits required**: After copying, run `chmod +x` on `mods/studio-office/scan.sh`, `mods/studio-bar/cca`, and `mods/studio-bar/usage-tap.sh`.
- **Keep scene Day/Night isolated**: `studio-bar.theme_*` controls **only the 3D scene tone** inside `studio-office` — never rewrite Herdr's global `settings.json` appearance when toggling studio Day/Night.
- **Strictly mutually exclusive dual frames**: Do not replace `showB ? 0 : 1` / `showB ? 1 : 0` opacity swaps in `office-view.js` with cross-fade transitions, or walking legs and typing hands will ghost.
- **Preserve static furniture `uid`s**: `office-view.js` anchors `od-screen-*` and static props using `d.uid` so GPUI updates never jitter furniture positions.
- **Keep `site.js` blank by default**: `JIRA_BROWSE`, `SLACK_ARCHIVES`, `KNOWN_REPOS`, and `TOPIC_TAILS` in `mods/studio-office/site.js` ship empty so the layout works out of the box without workplace-specific URLs.
- **Keep all colleagues visible**: Viewed/completed sessions switch to ambient strolling rather than disappearing from the room.

## Done when

- [ ] `herdr-app check` passes with zero errors for all 3 mods:
  ```sh
  herdr-app check ~/.config/herdr-app/mods/studio-bar
  herdr-app check ~/.config/herdr-app/mods/studio-office
  herdr-app check ~/.config/herdr-app/mods/studio-pane
  ```
- [ ] `herdr-app do layout.switch --name studio-3d` succeeds and `herdr-app status` reports no errors.
- [ ] `Ctrl+Shift+L` switches cleanly between **Studio 3D** (`studio-3d`) and any pre-existing layouts.
- [ ] Left **Spaces & Sessions** rail shows 52px two-line cards with 34px 3D avatars, toggles with `Ctrl+Option+S`, keeps fixed tab order, and syncs `tab.rename` / `space.rename` across sidebar, pane header, and office bubbles.
- [ ] Toggling the top-bar scene Day/Night control switches the 3D studio (including the Momentide brand wall) between Day and Night without changing the terminal or sidebar theme.
- [ ] Cycling `Ctrl+Option+D` switches cleanly between Right dock, Bottom 4:1 panorama, and Floating PiP; clicking any colleague opens its detail/memo card; walk/run and seated typing animations show zero ghosting.
