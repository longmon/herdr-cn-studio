#!/bin/sh
# uninstall.sh — 卸载 herdr-cn-studio（「现代研发室」）专属布局、主题与模块，不触碰其他布局或快捷键。
# 本地克隆时委托 ./install.sh --uninstall；也可通过 curl | sh 独立远程执行。
set -eu

# 仅在确实为本地脚本文件且同目录存在 install.sh 时委托执行（排除 curl | sh 管道模式）。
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
  curl -fsSL https://raw.githubusercontent.com/longmon/herdr-cn-studio/main/uninstall.sh | sh
  curl -fsSL https://raw.githubusercontent.com/longmon/herdr-cn-studio/main/uninstall.sh | sh -s -- [--dry-run] [--target <dir>]

Options:
  --dry-run        仅预览将要删除的文件与快捷键移除动作，不实际写入
  --target <dir>   指定 Herdr App 配置目录（默认：${HERDR_APP_HOME:-$HOME/.config/herdr-app}）
  -h, --help       显示本帮助信息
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

echo "正在从 $TARGET 卸载 herdr-cn-studio（「现代研发室」）..."
for f in \
  "$TARGET/layouts/studio-cn.json" \
  "$TARGET/layouts/studio-cn.png" \
  "$TARGET/themes/studio-cn-light.json" \
  "$TARGET/themes/studio-cn-dark.json"; do
  run_cmd rm -f "$f"
done
for mod in $MODS; do
  run_cmd rm -rf "$TARGET/mods/$mod"
done

KEYS_FILE="$TARGET/keys.json"
if [ -f "$KEYS_FILE" ]; then
  if [ "$DRY_RUN" -eq 1 ]; then
    echo "[dry-run] remove \"layout:studio-cn\" from $KEYS_FILE if present (backup to $KEYS_FILE.bak)"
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
if "layout:studio-cn" not in dst:
    print(f'No "layout:studio-cn" entry found in {dst_path}; left untouched.')
    raise SystemExit(0)

backup_path = dst_path.with_name(dst_path.name + ".bak")
shutil.copy2(dst_path, backup_path)
del dst["layout:studio-cn"]
dst_path.write_text(json.dumps(dst, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
print(f'Backed up existing keys to {backup_path}')
print(f'Removed "layout:studio-cn" from {dst_path}')
PY
  else
    echo "Warning: python3 not found; please remove \"layout:studio-cn\" from $KEYS_FILE manually." >&2
  fi
fi

if [ "$DRY_RUN" -eq 1 ]; then
  echo "[dry-run] Completed uninstall preview for $TARGET"
else
  echo "卸载完成！已仅清理 studio-cn 专属文件，其他布局与快捷键未受影响。"
fi
