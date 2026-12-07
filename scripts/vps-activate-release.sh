#!/usr/bin/env bash

set -euo pipefail

APP_DIR="${APP_DIR:-$HOME/apps/heic2pdf}"
RELEASES_DIR="${RELEASES_DIR:-$HOME/apps/heic2pdf-releases}"
STAGED_DIR=
RELEASE_NAME=

usage() {
  cat <<'EOF'
Usage: vps-activate-release.sh --staged-dir DIR --release NAME [options]

Moves an uploaded static build into a release directory and atomically activates it.

Options:
  --staged-dir DIR    Directory containing the uploaded build
  --release NAME      Safe release identifier, for example v1.2.3
  --app-dir DIR       Active symlink path (default: $HOME/apps/heic2pdf)
  --releases-dir DIR  Release storage directory (default: $HOME/apps/heic2pdf-releases)
  -h, --help          Show this help
EOF
}

while (($#)); do
  case "$1" in
    --staged-dir)
      STAGED_DIR=${2:-}
      shift 2
      ;;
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

if [[ -z "$STAGED_DIR" || -z "$RELEASE_NAME" ]]; then
  echo "--staged-dir and --release are required" >&2
  usage >&2
  exit 2
fi

if [[ ! "$RELEASE_NAME" =~ ^[A-Za-z0-9._-]+$ ]]; then
  echo "Invalid release name: $RELEASE_NAME" >&2
  exit 2
fi

if [[ ! -d "$STAGED_DIR" ]]; then
  echo "Staged build directory does not exist: $STAGED_DIR" >&2
  exit 1
fi

for required_file in index.html version.txt manifest.webmanifest; do
  if [[ ! -f "$STAGED_DIR/$required_file" ]]; then
    echo "Staged build is missing $required_file" >&2
    exit 1
  fi
done

if ! find "$STAGED_DIR" -type f -name '*.js' -print -quit | grep -q .; then
  echo "Staged build does not contain JavaScript assets" >&2
  exit 1
fi

if ! find "$STAGED_DIR" -type f -name '*.css' -print -quit | grep -q .; then
  echo "Staged build does not contain CSS assets" >&2
  exit 1
fi

mkdir -p "$RELEASES_DIR" "$(dirname "$APP_DIR")"
release_path="$RELEASES_DIR/$RELEASE_NAME"

if [[ -e "$release_path" || -L "$release_path" ]]; then
  echo "Release already exists: $release_path" >&2
  exit 1
fi

staged_real=$(cd "$STAGED_DIR" && pwd -P)
releases_real=$(cd "$RELEASES_DIR" && pwd -P)
release_real="$releases_real/$RELEASE_NAME"
if [[ "$staged_real" == "$release_real" ]]; then
  echo "Staged directory is already the release directory" >&2
  exit 1
fi

find "$STAGED_DIR" -type d -exec chmod 0755 {} +
find "$STAGED_DIR" -type f -exec chmod 0644 {} +
mv "$STAGED_DIR" "$release_path"

previous_target=
if [[ -L "$APP_DIR" ]]; then
  previous_target=$(realpath "$APP_DIR")
elif [[ -d "$APP_DIR" ]]; then
  legacy_name="legacy-$(date -u +%Y%m%dT%H%M%SZ)"
  legacy_path="$RELEASES_DIR/$legacy_name"
  if [[ -e "$legacy_path" ]]; then
    legacy_name="$legacy_name-$$"
    legacy_path="$RELEASES_DIR/$legacy_name"
  fi
  mv "$APP_DIR" "$legacy_path"
  previous_target=$legacy_path
elif [[ -e "$APP_DIR" ]]; then
  echo "Active app path exists but is not a directory or symlink: $APP_DIR" >&2
  exit 1
fi

temporary_link="$APP_DIR.new.$$"
rm -f "$temporary_link"
ln -s "$release_path" "$temporary_link"
if mv --help 2>&1 | grep -q -- '--no-target-directory'; then
  mv -Tf "$temporary_link" "$APP_DIR"
else
  mv -fh "$temporary_link" "$APP_DIR"
fi

state_tmp="$RELEASES_DIR/.previous.$$"
printf '%s\n' "$previous_target" > "$state_tmp"
mv -f "$state_tmp" "$RELEASES_DIR/.previous"

echo "Activated $RELEASE_NAME at $APP_DIR"
if [[ -n "$previous_target" ]]; then
  echo "Previous release: $previous_target"
fi
