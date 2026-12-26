#!/bin/sh
# install.sh — 独立安装 herdr-cn-studio（「现代研发室」）到 ~/.config/herdr-app，不触碰已有 cozy-* / cn-* 或内置布局。
set -eu

REPO_DIR="$(CDPATH= cd -- "$(dirname "$0")" && pwd)"
TARGET="${HERDR_APP_HOME:-$HOME/.config/herdr-app}"
DRY_RUN=0
MERGE_KEYS=0

usage() {
  cat <<'EOF'
Usage: ./install.sh [--dry-run] [--merge-keys] [--target <dir>] [-h|--help]

Options:
  --dry-run        仅预览将要执行的安装、权限设置、快捷键合并与校验命令，不实际写入
  --merge-keys     安全合并 keys.json 中的 "layout:studio-cn" 段至目标 keys.json（自动生成 .bak 备份）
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
    --merge-keys)
      MERGE_KEYS=1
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

HERDR_BIN="$(command -v herdr-app || true)"
if [ -z "$HERDR_BIN" ] && [ -x "$HOME/.local/bin/herdr-app" ]; then
  HERDR_BIN="$HOME/.local/bin/herdr-app"
fi

if [ "$MERGE_KEYS" -eq 1 ] && [ "$DRY_RUN" -eq 0 ] && ! command -v python3 >/dev/null 2>&1; then
  echo "Error: python3 is required for --merge-keys" >&2
  exit 1
fi

run_cmd() {
  if [ "$DRY_RUN" -eq 1 ]; then
    echo "[dry-run] $*"
  else
    "$@"
  fi
}

# 仅操作 studio-cn 专属文件，绝不触碰用户已有的 cozy-* / cn-* 或内置布局
MODS="studio-bar studio-office studio-pane"

run_cmd mkdir -p "$TARGET/layouts" "$TARGET/themes" "$TARGET/mods"
run_cmd cp "$REPO_DIR/layouts/studio-cn.json" "$TARGET/layouts/studio-cn.json"
run_cmd cp "$REPO_DIR/layouts/studio-cn.png" "$TARGET/layouts/studio-cn.png"
run_cmd cp "$REPO_DIR/themes/studio-cn-light.json" "$TARGET/themes/studio-cn-light.json"
run_cmd cp "$REPO_DIR/themes/studio-cn-dark.json" "$TARGET/themes/studio-cn-dark.json"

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
    echo "[dry-run] merge keys.json \"layout:studio-cn\" into $TARGET/keys.json (backup to $TARGET/keys.json.bak if exists)"
  else
    python3 - "$REPO_DIR/keys.json" "$TARGET/keys.json" <<'PY'
import json
import shutil
import sys
from pathlib import Path

src_path = Path(sys.argv[1])
dst_path = Path(sys.argv[2])
src = json.loads(src_path.read_text(encoding="utf-8"))
if "layout:studio-cn" not in src:
    raise SystemExit('Error: "layout:studio-cn" section missing in source keys.json')

if dst_path.exists():
    backup_path = dst_path.with_name(dst_path.name + ".bak")
    shutil.copy2(dst_path, backup_path)
    dst = json.loads(dst_path.read_text(encoding="utf-8"))
    if not isinstance(dst, dict):
        raise SystemExit(f"Error: expected JSON object in {dst_path}")
    print(f"Backed up existing keys to {backup_path}")
else:
    dst = {}

dst["layout:studio-cn"] = src["layout:studio-cn"]
dst_path.parent.mkdir(parents=True, exist_ok=True)
dst_path.write_text(json.dumps(dst, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
print(f'Merged "layout:studio-cn" into {dst_path}')
PY
  fi
else
  echo "提示：如需启用现代研发室专属快捷键，请执行 ./install.sh --merge-keys，或手动合并 $REPO_DIR/keys.json 中的 \"layout:studio-cn\" 段至 $TARGET/keys.json。"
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
