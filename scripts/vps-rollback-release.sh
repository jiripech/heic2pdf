#!/usr/bin/env bash

set -euo pipefail

APP_DIR="${APP_DIR:-$HOME/apps/heic2pdf}"
RELEASES_DIR="${RELEASES_DIR:-$HOME/apps/heic2pdf-releases}"
RELEASE_NAME=

usage() {
  cat <<'EOF'
Usage: vps-rollback-release.sh [--release NAME] [options]

Atomically restores the previous release, or an explicitly named release.

Options:
  --release NAME      Release directory name to restore
  --app-dir DIR       Active symlink path (default: $HOME/apps/heic2pdf)
  --releases-dir DIR  Release storage directory (default: $HOME/apps/heic2pdf-releases)
  -h, --help          Show this help
EOF
}

while (($#)); do
  case "$1" in
    --release)
      RELEASE_NAME=${2:-}
      shift 2
      ;;
    --app-dir)
      APP_DIR=${2:-}
      shift 2
      ;;
    --releases-dir)
      RELEASES_DIR=${2:-}
      shift 2
      ;;
    -h | --help)
      usage
      exit 0
      ;;
    *)
      echo "Unknown argument: $1" >&2
      usage >&2
      exit 2
      ;;
  esac
done

if [[ -n "$RELEASE_NAME" ]]; then
  if [[ ! "$RELEASE_NAME" =~ ^[A-Za-z0-9._-]+$ ]]; then
    echo "Invalid release name: $RELEASE_NAME" >&2
    exit 2
  fi
  target="$RELEASES_DIR/$RELEASE_NAME"
else
  previous_file="$RELEASES_DIR/.previous"
  if [[ ! -f "$previous_file" ]]; then
    echo "No previous release is recorded in $previous_file" >&2
    exit 1
  fi
  IFS= read -r target < "$previous_file"
fi

if [[ -z "$target" || ! -d "$target" ]]; then
  echo "Rollback target does not exist: $target" >&2
  exit 1
fi

releases_real=$(realpath "$RELEASES_DIR")
target_real=$(realpath "$target")
if [[ "$target_real" != "$releases_real/"* ]]; then
  echo "Rollback target is outside the release directory: $target_real" >&2
  exit 1
fi

current_target=
if [[ -L "$APP_DIR" ]]; then
  current_target=$(realpath "$APP_DIR")
elif [[ -e "$APP_DIR" ]]; then
  echo "Active app path is not a symlink: $APP_DIR" >&2
  exit 1
fi

if [[ "$current_target" == "$target_real" ]]; then
  echo "Target release is already active: $target_real" >&2
  exit 1
fi

temporary_link="$APP_DIR.rollback.$$"
rm -f "$temporary_link"
ln -s "$target_real" "$temporary_link"
if mv --help 2>&1 | grep -q -- '--no-target-directory'; then
  mv -Tf "$temporary_link" "$APP_DIR"
else
  mv -fh "$temporary_link" "$APP_DIR"
fi

state_tmp="$RELEASES_DIR/.previous.$$"
printf '%s\n' "$current_target" > "$state_tmp"
mv -f "$state_tmp" "$RELEASES_DIR/.previous"

echo "Rolled back to $(basename "$target_real") at $APP_DIR"
