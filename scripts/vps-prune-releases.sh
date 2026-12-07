#!/usr/bin/env bash

set -euo pipefail

APP_DIR="${APP_DIR:-$HOME/apps/heic2pdf}"
RELEASES_DIR="${RELEASES_DIR:-$HOME/apps/heic2pdf-releases}"
KEEP=3
DRY_RUN=false

usage() {
  cat <<'EOF'
Usage: vps-prune-releases.sh [--keep COUNT] [--dry-run] [options]

Removes old release directories while preserving active and rollback targets.

Options:
  --keep COUNT        Number of newest releases to preserve (default: 3)
  --dry-run           Show releases that would be removed
  --app-dir DIR       Active symlink path (default: $HOME/apps/heic2pdf)
  --releases-dir DIR  Release storage directory (default: $HOME/apps/heic2pdf-releases)
  -h, --help          Show this help
EOF
}

while (($#)); do
  case "$1" in
    --keep)
      KEEP=${2:-}
      shift 2
      ;;
    --dry-run)
      DRY_RUN=true
      shift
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

if [[ ! "$KEEP" =~ ^[1-9][0-9]*$ ]]; then
  echo "--keep must be a positive integer" >&2
  exit 2
fi

if [[ ! -d "$RELEASES_DIR" ]]; then
  echo "Release directory does not exist: $RELEASES_DIR" >&2
  exit 1
fi

active_real=
previous_real=
if [[ -L "$APP_DIR" && -e "$APP_DIR" ]]; then
  active_real=$(realpath "$APP_DIR")
fi
if [[ -f "$RELEASES_DIR/.previous" ]]; then
  IFS= read -r previous_target < "$RELEASES_DIR/.previous"
  if [[ -n "$previous_target" && -d "$previous_target" ]]; then
    previous_real=$(realpath "$previous_target")
  fi
fi

declare -a releases=()
shopt -s nullglob
release_candidates=("$RELEASES_DIR"/*)
if ((${#release_candidates[@]})); then
  while IFS= read -r path; do
    if [[ -d "$path" && ! -L "$path" ]]; then
      releases+=("$path")
    fi
  done < <(ls -1td "${release_candidates[@]}")
fi

for ((index = KEEP; index < ${#releases[@]}; index++)); do
  candidate=$(realpath "${releases[$index]}")
  if [[ "$candidate" == "$active_real" || "$candidate" == "$previous_real" ]]; then
    continue
  fi

  if [[ "$DRY_RUN" == true ]]; then
    echo "Would remove $candidate"
  else
    echo "Removing $candidate"
    rm -rf -- "$candidate"
  fi
done
