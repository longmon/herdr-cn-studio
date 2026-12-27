#!/bin/sh
# install.sh — 独立安装或卸载 herdr-cn-studio（「现代研发室」）到 ~/.config/herdr-app，不触碰已有 cozy-* / cn-* 或内置布局。
# 支持本地克隆运行与 curl | sh 远程一键安装/卸载。
set -eu

REPO="${HERDR_STUDIO_REPO:-longmon/herdr-cn-studio}"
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
  curl -fsSL https://raw.githubusercontent.com/longmon/herdr-cn-studio/main/install.sh | sh
  curl -fsSL https://raw.githubusercontent.com/longmon/herdr-cn-studio/main/install.sh | sh -s -- [options]

Options:
  --dry-run        仅预览将要执行的下载/安装/卸载/快捷键合并与校验动作，不实际写入或联网
  --merge-keys     安全合并 keys.json 中的 "layout:studio-cn" 段至目标 keys.json（自动生成 .bak 备份）
  --ref <ref>      指定远程安装分支或标签（默认：${HERDR_STUDIO_REF:-main}；支持如 v1.0.0）
  --target <dir>   指定 Herdr App 配置目录（默认：${HERDR_APP_HOME:-$HOME/.config/herdr-app}）
  --uninstall      仅卸载 studio-cn 专属布局/主题/模块并安全移除 keys.json 中的 "layout:studio-cn"
  -h, --help       显示本帮助信息

Environment:
  HERDR_APP_HOME     覆盖默认目标配置目录
  HERDR_STUDIO_REPO  覆盖默认远程 GitHub 仓库（默认：longmon/herdr-cn-studio）
  HERDR_STUDIO_REF   覆盖默认远程分支或标签（默认：main）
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
    && [ -f "$1/layouts/studio-cn.json" ] \
    && [ -f "$1/themes/studio-cn-light.json" ] \
    && [ -f "$1/mods/studio-office/mod.json" ]
}

# 精确判定本地模式：管道执行（curl | sh）时 $0 为 shell 名称，绝不误判当前工作目录为源码目录。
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
    echo "[dry-run] remove \"layout:studio-cn\" from $_keys_file if present (backup to $_keys_file.bak)"
    return 0
  fi
  if ! command -v python3 >/dev/null 2>&1; then
    echo "Warning: python3 not found; please remove \"layout:studio-cn\" from $_keys_file manually." >&2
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
}

do_uninstall() {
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
  remove_keys_section
  if [ "$DRY_RUN" -eq 1 ]; then
    echo "[dry-run] Completed uninstall preview for $TARGET"
  else
    echo "卸载完成！已仅清理 studio-cn 专属文件，其他布局与快捷键未受影响。"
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
    TMP_DIR="$(mktemp -d "${TMPDIR:-/tmp}/herdr-cn-studio.XXXXXX")"
    ARCHIVE="$TMP_DIR/source.tar.gz"
    echo "正在从 GitHub 下载 ${REPO}@${REF} ..."
    if ! curl -fsSL "$PRIMARY_URL" -o "$ARCHIVE"; then
      echo "首选地址下载失败，尝试回退地址: $FALLBACK_URL"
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
      echo "Error: downloaded archive does not contain a valid herdr-cn-studio repository layout" >&2
      exit 1
    fi
  fi
fi

# 仅操作 studio-cn 专属文件，绝不触碰用户已有的 cozy-* / cn-* 或内置布局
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
  echo "安装完成！请在 Herdr 中切换布局为「现代研发室」(studio-cn)。"
  if [ "$MERGE_KEYS" -eq 0 ]; then
    if [ "$IS_LOCAL" -eq 1 ]; then
      echo "提示：如需启用专属快捷键，请执行 ./install.sh --merge-keys，或手动合并 $REPO_DIR/keys.json 中的 \"layout:studio-cn\" 段至 $TARGET/keys.json。"
    else
      echo "提示：如需启用专属快捷键，请执行："
      echo "  curl -fsSL https://raw.githubusercontent.com/${REPO}/${REF}/install.sh | sh -s -- --ref ${REF} --merge-keys"
    fi
  fi
fi
