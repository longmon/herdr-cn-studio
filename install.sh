#!/bin/sh
# install.sh — Install or uninstall herdr-studio-3d ("Studio 3D") into ~/.config/herdr-app
# without touching existing layouts or built-ins. Supports local clones and curl | sh.
set -eu

REPO="${HERDR_STUDIO_REPO:-longmon/herdr-studio-3d}"
REF="${HERDR_STUDIO_REF:-main}"
TARGET="${HERDR_APP_HOME:-$HOME/.config/herdr-app}"
DRY_RUN=0
MERGE_KEYS=0
UNINSTALL=0
MODS="studio-bar studio-office studio-pane"
TMP_DIR=""

usage() {
  cat <<'EOF'
Usage:
  ./install.sh [options]
  curl -fsSL https://raw.githubusercontent.com/longmon/herdr-studio-3d/main/install.sh | sh
  curl -fsSL https://raw.githubusercontent.com/longmon/herdr-studio-3d/main/install.sh | sh -s -- [options]

Options:
  --dry-run        Preview download, install, uninstall, key merge, and check steps without writing or fetching
  --merge-keys     Safely merge "layout:studio-3d" from keys.json into target keys.json (creates a .bak backup)
  --ref <ref>      Remote branch or tag to install (default: ${HERDR_STUDIO_REF:-main}, e.g. v1.0.0)
  --target <dir>   Target Herdr App config directory (default: ${HERDR_APP_HOME:-$HOME/.config/herdr-app})
  --uninstall      Remove only studio-3d layout, themes, mods, and its "layout:studio-3d" key bindings
  -h, --help       Show this help message

Environment:
  HERDR_APP_HOME     Override default target config directory
  HERDR_STUDIO_REPO  Override default GitHub repository (default: longmon/herdr-studio-3d)
  HERDR_STUDIO_REF   Override default remote branch or tag (default: main)
EOF
}

while [ $# -gt 0 ]; do
  case "$1" in
    --dry-run)
      DRY_RUN=1
      shift
      ;;
    --merge-keys)
      MERGE_KEYS=1
      shift
      ;;
    --uninstall)
      UNINSTALL=1
      shift
      ;;
    --ref)
      if [ $# -lt 2 ] || [ -z "$2" ]; then
        echo "Error: --ref requires a non-empty branch or tag name" >&2
        exit 2
      fi
      REF="$2"
      shift 2
      ;;
    --ref=*)
      REF="${1#--ref=}"
      if [ -z "$REF" ]; then
        echo "Error: --ref requires a non-empty branch or tag name" >&2
        exit 2
      fi
      shift
      ;;
    --target)
      if [ $# -lt 2 ] || [ -z "$2" ]; then
        echo "Error: --target requires a non-empty directory path" >&2
        exit 2
      fi
      TARGET="$2"
      shift 2
      ;;
    --target=*)
      TARGET="${1#--target=}"
      if [ -z "$TARGET" ]; then
        echo "Error: --target requires a non-empty directory path" >&2
        exit 2
      fi
      shift
      ;;
    -h|--help)
      usage
      exit 0
      ;;
    *)
      echo "Error: unknown option: $1" >&2
      usage >&2
      exit 2
      ;;
  esac
done

cleanup() {
  if [ -n "$TMP_DIR" ] && [ -d "$TMP_DIR" ]; then
    rm -rf "$TMP_DIR"
  fi
}
trap cleanup EXIT
trap 'cleanup; exit 130' INT TERM

is_repo_root() {
  [ -n "$1" ] \
    && [ -f "$1/layouts/studio-3d.json" ] \
    && [ -f "$1/themes/studio-3d-light.json" ] \
    && [ -f "$1/mods/studio-office/mod.json" ]
}

# Detect local clone accurately: under curl | sh, $0 is the shell name and must never match cwd.
SCRIPT_DIR=""
IS_LOCAL=0
case "$0" in
  sh|-sh|bash|-bash|dash|-dash|zsh|-zsh|ash|-ash|ksh|-ksh|*/sh|*/bash|*/dash|*/zsh|*/ash|*/ksh)
    ;;
  *)
    if [ -f "$0" ]; then
      _cand="$(CDPATH= cd -- "$(dirname -- "$0")" 2>/dev/null && pwd || true)"
      if is_repo_root "$_cand"; then
        SCRIPT_DIR="$_cand"
        IS_LOCAL=1
      fi
    fi
    ;;
esac

run_cmd() {
  if [ "$DRY_RUN" -eq 1 ]; then
    echo "[dry-run] $*"
  else
    "$@"
  fi
}

remove_keys_section() {
  _keys_file="$TARGET/keys.json"
  if [ ! -f "$_keys_file" ]; then
    return 0
  fi
  if [ "$DRY_RUN" -eq 1 ]; then
    echo "[dry-run] remove \"layout:studio-3d\" from $_keys_file if present (backup to $_keys_file.bak)"
    return 0
  fi
  if ! command -v python3 >/dev/null 2>&1; then
    echo "Warning: python3 not found; please remove \"layout:studio-3d\" from $_keys_file manually." >&2
    return 0
  fi
  python3 - "$_keys_file" <<'PY'
import json
import shutil
import sys
from pathlib import Path

dst_path = Path(sys.argv[1])
dst = json.loads(dst_path.read_text(encoding="utf-8"))
if not isinstance(dst, dict):
    raise SystemExit(f"Error: expected JSON object in {dst_path}")
if "layout:studio-3d" not in dst:
    print(f'No "layout:studio-3d" entry found in {dst_path}; left untouched.')
    raise SystemExit(0)

backup_path = dst_path.with_name(dst_path.name + ".bak")
shutil.copy2(dst_path, backup_path)
del dst["layout:studio-3d"]
dst_path.write_text(json.dumps(dst, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
print(f'Backed up existing keys to {backup_path}')
print(f'Removed "layout:studio-3d" from {dst_path}')
PY
}

do_uninstall() {
  echo "Uninstalling herdr-studio-3d (\"Studio 3D\") from $TARGET ..."
  for f in \
    "$TARGET/layouts/studio-3d.json" \
    "$TARGET/layouts/studio-3d.png" \
    "$TARGET/themes/studio-3d-light.json" \
    "$TARGET/themes/studio-3d-dark.json"; do
    run_cmd rm -f "$f"
  done
  for mod in $MODS; do
    run_cmd rm -rf "$TARGET/mods/$mod"
  done
  remove_keys_section
  if [ "$DRY_RUN" -eq 1 ]; then
    echo "[dry-run] Completed uninstall preview for $TARGET"
  else
    echo "Uninstalled studio-3d files only; all other layouts, themes, and key bindings were left untouched."
  fi
}

if [ "$UNINSTALL" -eq 1 ]; then
  do_uninstall
  exit 0
fi

HERDR_BIN="$(command -v herdr-app || true)"
if [ -z "$HERDR_BIN" ] && [ -x "$HOME/.local/bin/herdr-app" ]; then
  HERDR_BIN="$HOME/.local/bin/herdr-app"
fi

if [ "$MERGE_KEYS" -eq 1 ] && [ "$DRY_RUN" -eq 0 ] && ! command -v python3 >/dev/null 2>&1; then
  echo "Error: python3 is required for --merge-keys" >&2
  exit 1
fi

HEAD_URL="https://github.com/${REPO}/archive/refs/heads/${REF}.tar.gz"
TAG_URL="https://github.com/${REPO}/archive/refs/tags/${REF}.tar.gz"
case "$REF" in
  v[0-9]*)
    PRIMARY_URL="$TAG_URL"
    FALLBACK_URL="$HEAD_URL"
    ;;
  *)
    PRIMARY_URL="$HEAD_URL"
    FALLBACK_URL="$TAG_URL"
    ;;
esac

if [ "$IS_LOCAL" -eq 1 ]; then
  REPO_DIR="$SCRIPT_DIR"
else
  if [ "$DRY_RUN" -eq 1 ]; then
    echo "[dry-run] remote mode: repo=${REPO}, ref=${REF}"
    echo "[dry-run] would download $PRIMARY_URL (fallback: $FALLBACK_URL)"
    REPO_DIR="<remote:${REPO}@${REF}>"
  else
    for tool in curl tar mktemp; do
      if ! command -v "$tool" >/dev/null 2>&1; then
        echo "Error: required command not found: $tool" >&2
        exit 1
      fi
    done
    TMP_DIR="$(mktemp -d "${TMPDIR:-/tmp}/herdr-studio-3d.XXXXXX")"
    ARCHIVE="$TMP_DIR/source.tar.gz"
    echo "Downloading ${REPO}@${REF} from GitHub ..."
    if ! curl -fsSL "$PRIMARY_URL" -o "$ARCHIVE"; then
      echo "Primary download failed, trying fallback URL: $FALLBACK_URL"
      curl -fsSL "$FALLBACK_URL" -o "$ARCHIVE"
    fi
    tar -xzf "$ARCHIVE" -C "$TMP_DIR"
    REPO_DIR=""
    for entry in "$TMP_DIR"/*; do
      if [ -d "$entry" ] && is_repo_root "$entry"; then
        REPO_DIR="$entry"
        break
      fi
    done
    if [ -z "$REPO_DIR" ]; then
      echo "Error: downloaded archive does not contain a valid herdr-studio-3d repository layout" >&2
      exit 1
    fi
  fi
fi

# Only touch studio-3d files; never modify existing user layouts, cozy-*, cn-*, or built-ins.
run_cmd mkdir -p "$TARGET/layouts" "$TARGET/themes" "$TARGET/mods"
run_cmd cp "$REPO_DIR/layouts/studio-3d.json" "$TARGET/layouts/studio-3d.json"
run_cmd cp "$REPO_DIR/layouts/studio-3d.png" "$TARGET/layouts/studio-3d.png"
run_cmd cp "$REPO_DIR/themes/studio-3d-light.json" "$TARGET/themes/studio-3d-light.json"
run_cmd cp "$REPO_DIR/themes/studio-3d-dark.json" "$TARGET/themes/studio-3d-dark.json"

for mod in $MODS; do
  run_cmd rm -rf "$TARGET/mods/$mod"
  run_cmd cp -R "$REPO_DIR/mods/$mod" "$TARGET/mods/$mod"
done

run_cmd chmod +x \
  "$TARGET/mods/studio-office/scan.sh" \
  "$TARGET/mods/studio-bar/cca" \
  "$TARGET/mods/studio-bar/usage-tap.sh"

if [ "$MERGE_KEYS" -eq 1 ]; then
  if [ "$DRY_RUN" -eq 1 ]; then
    echo "[dry-run] merge keys.json \"layout:studio-3d\" into $TARGET/keys.json (backup to $TARGET/keys.json.bak if exists)"
  else
    python3 - "$REPO_DIR/keys.json" "$TARGET/keys.json" <<'PY'
import json
import shutil
import sys
from pathlib import Path

src_path = Path(sys.argv[1])
dst_path = Path(sys.argv[2])
src = json.loads(src_path.read_text(encoding="utf-8"))
if "layout:studio-3d" not in src:
    raise SystemExit('Error: "layout:studio-3d" section missing in source keys.json')

if dst_path.exists():
    backup_path = dst_path.with_name(dst_path.name + ".bak")
    shutil.copy2(dst_path, backup_path)
    dst = json.loads(dst_path.read_text(encoding="utf-8"))
    if not isinstance(dst, dict):
        raise SystemExit(f"Error: expected JSON object in {dst_path}")
    print(f"Backed up existing keys to {backup_path}")
else:
    dst = {}

dst["layout:studio-3d"] = src["layout:studio-3d"]
dst_path.parent.mkdir(parents=True, exist_ok=True)
dst_path.write_text(json.dumps(dst, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
print(f'Merged "layout:studio-3d" into {dst_path}')
PY
  fi
fi

if [ -n "$HERDR_BIN" ]; then
  for mod in $MODS; do
    if [ "$DRY_RUN" -eq 1 ]; then
      echo "[dry-run] $HERDR_BIN check $TARGET/mods/$mod"
    else
      "$HERDR_BIN" check "$TARGET/mods/$mod"
    fi
  done
  if [ "$DRY_RUN" -eq 1 ]; then
    echo "[dry-run] Completed preview for $TARGET"
  else
    echo "Installed & checked all 3 mods (studio-bar, studio-office, studio-pane) in $TARGET"
  fi
else
  echo "Warning: herdr-app binary not found; skipped mod check." >&2
fi

if [ "$DRY_RUN" -eq 0 ]; then
  echo ""
  echo 'Done! Switch layout to "Studio 3D" (studio-3d) via Ctrl+Shift+L in Herdr App.'
  if [ "$MERGE_KEYS" -eq 0 ]; then
    if [ "$IS_LOCAL" -eq 1 ]; then
      echo "Tip: run ./install.sh --merge-keys to enable Studio 3D shortcuts, or merge \"layout:studio-3d\" from $REPO_DIR/keys.json into $TARGET/keys.json."
    else
      echo "Tip: to enable Studio 3D shortcuts, run:"
      echo "  curl -fsSL https://raw.githubusercontent.com/${REPO}/${REF}/install.sh | sh -s -- --ref ${REF} --merge-keys"
    fi
  fi
fi
