#!/bin/sh
# uninstall.sh — Remove herdr-studio-3d ("Studio 3D") layout, themes, and mods
# without touching other layouts or key bindings. Delegates to ./install.sh --uninstall locally
# or runs standalone via curl | sh.
set -eu

# Delegate only when invoked as a local file alongside install.sh (never under curl | sh).
case "$0" in
  sh|-sh|bash|-bash|dash|-dash|zsh|-zsh|ash|-ash|ksh|-ksh|*/sh|*/bash|*/dash|*/zsh|*/ash|*/ksh)
    ;;
  *)
    if [ -f "$0" ]; then
      REPO_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" 2>/dev/null && pwd || true)"
      if [ -n "$REPO_DIR" ] && [ -f "$REPO_DIR/install.sh" ]; then
        exec "$REPO_DIR/install.sh" --uninstall "$@"
      fi
    fi
    ;;
esac

TARGET="${HERDR_APP_HOME:-$HOME/.config/herdr-app}"
DRY_RUN=0
MODS="studio-bar studio-office studio-pane"

usage() {
  cat <<'EOF'
Usage:
  ./uninstall.sh [--dry-run] [--target <dir>] [-h|--help]
  curl -fsSL https://raw.githubusercontent.com/longmon/herdr-studio-3d/main/uninstall.sh | sh
  curl -fsSL https://raw.githubusercontent.com/longmon/herdr-studio-3d/main/uninstall.sh | sh -s -- [--dry-run] [--target <dir>]

Options:
  --dry-run        Preview files and key bindings to remove without modifying disk
  --target <dir>   Target Herdr App config directory (default: ${HERDR_APP_HOME:-$HOME/.config/herdr-app})
  -h, --help       Show this help message
EOF
}

while [ $# -gt 0 ]; do
  case "$1" in
    --dry-run)
      DRY_RUN=1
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

run_cmd() {
  if [ "$DRY_RUN" -eq 1 ]; then
    echo "[dry-run] $*"
  else
    "$@"
  fi
}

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

KEYS_FILE="$TARGET/keys.json"
if [ -f "$KEYS_FILE" ]; then
  if [ "$DRY_RUN" -eq 1 ]; then
    echo "[dry-run] remove \"layout:studio-3d\" from $KEYS_FILE if present (backup to $KEYS_FILE.bak)"
  elif command -v python3 >/dev/null 2>&1; then
    python3 - "$KEYS_FILE" <<'PY'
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
  else
    echo "Warning: python3 not found; please remove \"layout:studio-3d\" from $KEYS_FILE manually." >&2
  fi
fi

if [ "$DRY_RUN" -eq 1 ]; then
  echo "[dry-run] Completed uninstall preview for $TARGET"
else
  echo "Uninstalled studio-3d files only; all other layouts, themes, and key bindings were left untouched."
fi
