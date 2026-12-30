#!/usr/bin/env bash
set -Eeuo pipefail

# Back up the Nicolabz Identity SQLite database to a target directory.
# Works while the service is running or stopped, and never stops or restarts it.
# Run as the same non-root user who installed the rootless Podman service.

readonly SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
readonly PROJECT_DIR="$(cd -- "$SCRIPT_DIR/.." && pwd -P)"
readonly APP_NAME='nicolabz-identity'
readonly IMAGE_NAME='localhost/nicolabz-identity:latest'
readonly HOST_DATA_DIR='/var/volumes/nicolabz-identity'
readonly ENV_FILE="${HOME}/.config/nicolabz-identity/identity.env"

TARGET_DIR=''
STAGING_DIR=''
PARTIAL_FILE=''

info() { printf '[INFO] %s\n' "$*"; }
warn() { printf '[WARN] %s\n' "$*" >&2; }
fail() { printf '[ERROR] %s\n' "$*" >&2; exit 1; }

usage() {
  cat <<'USAGE'
Usage: ./ops/backup-service.sh TARGET_DIR

Write a verified copy of the SQLite database to
TARGET_DIR/nicolabz-identity-YYYY-MM-DD-HHMMSS.sqlite.
TARGET_DIR is created if needed. The service keeps running and existing
backups are never overwritten or deleted.

The encryption key in identity.env is NOT copied: back it up separately.

-h, --help     Display this help
USAGE
}

parse_arguments() {
  while (($#)); do
    case "$1" in
      -h|--help) usage; exit 0 ;;
      -*) fail "Unknown option: $1 (see --help)" ;;
      *)
        [[ -z "$TARGET_DIR" ]] || fail 'Only one target directory is allowed (see --help).'
        [[ -n "$1" ]] || fail 'The target directory is empty (see --help).'
        TARGET_DIR="$1"
        shift ;;
    esac
  done
  [[ -n "$TARGET_DIR" ]] || fail 'Missing target directory (see --help).'
}

check_prerequisites() {
  (( EUID != 0 )) || fail 'Run as the rootless Podman user, without sudo.'
  command -v podman >/dev/null || fail 'Podman is not installed.'
  [[ -f "$HOST_DATA_DIR/identity.sqlite" ]] || fail "Database not found: $HOST_DATA_DIR/identity.sqlite"
  podman image exists "$IMAGE_NAME" || fail "Image $IMAGE_NAME is missing. Deploy the service first."
}

prepare_target() {
  local resolved
  resolved="$(realpath -m -- "$TARGET_DIR")"
  # A purge deletes the data directory, and the repository must never hold user data.
  case "$resolved/" in
    "$HOST_DATA_DIR/"*|"$PROJECT_DIR/"*)
      fail "Choose a target outside $HOST_DATA_DIR and $PROJECT_DIR." ;;
  esac
  TARGET_DIR="$resolved"
  mkdir -p -- "$TARGET_DIR" || fail "Cannot create $TARGET_DIR."
  [[ -w "$TARGET_DIR" ]] || fail "Target directory is not writable: $TARGET_DIR"
}

cleanup() {
  [[ -z "$PARTIAL_FILE" ]] || rm -f -- "$PARTIAL_FILE"
  [[ -z "$STAGING_DIR" ]] || rm -rf -- "$STAGING_DIR"
}

# The application image already ships SQLite, so the host needs no sqlite3 binary.
# Arguments: source database, destination file.
readonly BACKUP_PROGRAM='
const Database = require("better-sqlite3");
const [source, destination] = process.argv.slice(1);

async function main() {
  const live = new Database(source, { fileMustExist: true });
  try {
    await live.backup(destination);
  } finally {
    live.close();
  }

  const copy = new Database(destination, { fileMustExist: true });
  try {
    // Leave a single self-contained file, without -wal and -shm companions.
    copy.pragma("journal_mode = DELETE");
    const result = copy.pragma("integrity_check", { simple: true });
    if (result !== "ok") throw new Error(`Integrity check failed: ${result}`);
  } finally {
    copy.close();
  }
}

main().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
'

create_snapshot() {
  # Stage locally: SQLite locking is unreliable on network shares.
  STAGING_DIR="$(mktemp -d)"
  info "Backing up $HOST_DATA_DIR/identity.sqlite..."
  # Disable labeling instead of using :Z, which would relabel the live volume
  # away from the running container on SELinux hosts.
  podman run --rm --pull=never --network none \
    --userns keep-id \
    --user "$(id -u):$(id -g)" \
    --security-opt label=disable \
    --volume "$HOST_DATA_DIR:/app/data" \
    --volume "$STAGING_DIR:/backup" \
    "$IMAGE_NAME" \
    node -e "$BACKUP_PROGRAM" /app/data/identity.sqlite /backup/identity.sqlite || \
    fail 'Database backup failed. Nothing was written to the target directory.'
}

publish_snapshot() {
  local backup_file
  backup_file="$TARGET_DIR/$APP_NAME-$(date +%F-%H%M%S).sqlite"
  [[ ! -e "$backup_file" ]] || fail "Backup already exists: $backup_file"

  # Copy under a temporary name so an interrupted copy never looks like a backup.
  PARTIAL_FILE="$backup_file.partial"
  cp -- "$STAGING_DIR/identity.sqlite" "$PARTIAL_FILE" || fail "Cannot write to $TARGET_DIR."
  cmp -s -- "$STAGING_DIR/identity.sqlite" "$PARTIAL_FILE" || fail 'The copied backup differs from the original.'
  mv -- "$PARTIAL_FILE" "$backup_file"
  PARTIAL_FILE=''

  info "Backup verified: $backup_file ($(du -h -- "$backup_file" | cut -f1))"
}

main() {
  umask 077
  parse_arguments "$@"
  check_prerequisites
  prepare_target
  trap cleanup EXIT
  create_snapshot
  publish_snapshot
  warn "Encryption key not included. Back up $ENV_FILE separately."
}

main "$@"
