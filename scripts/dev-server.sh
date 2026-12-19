#!/usr/bin/env bash
# Build Backup Atlas and run it with Docker Compose on a server.
#
#   scripts/dev-server.sh [start|stop|restart|status|logs] [--pull]
#
#   start     build the image and start the container, then wait until it is healthy (default)
#   stop      stop and remove the container (the catalog stays on the host)
#   restart   same as start: rebuild and replace the running container
#   status    show the container and its health
#   logs      follow the container's log
#   --pull    git pull before building (start and restart)
#
# Needs Docker with the Compose plugin, and a .env next to docker-compose.yml with
# APP_USERNAME and APP_PASSWORD (copy .env.example). In .env, PORT changes the host port (3000)
# and DATA_PATH the folder that holds the catalog (./data).
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

say() { printf '\033[1m==>\033[0m %s\n' "$*"; }
die() { printf 'Error: %s\n' "$*" >&2; exit 1; }

COMMAND=start
PULL=0
for arg in "$@"; do
  case "$arg" in
    start | stop | restart | status | logs) COMMAND="$arg" ;;
    --pull) PULL=1 ;;
    -h | --help) awk 'NR > 1 && !/^#/ { exit } NR > 1 { sub(/^# ?/, ""); print }' "$0"; exit 0 ;;
    *) die "unknown argument: $arg (try --help)" ;;
  esac
done

command -v docker >/dev/null || die "Docker is not installed"
docker compose version >/dev/null 2>&1 || die "the Docker Compose plugin is not installed (docker compose)"
docker info >/dev/null 2>&1 || die "cannot reach the Docker daemon (is it running, and may this user use it?)"

compose() { docker compose "$@"; }

# The value of KEY in .env, without quotes ('' when missing).
env_value() {
  local line
  line="$(grep -E "^$1=" .env 2>/dev/null | tail -n 1)" || true
  line="${line#*=}"
  line="${line%$'\r'}"
  if [[ "$line" =~ ^\'(.*)\'$ || "$line" =~ ^\"(.*)\"$ ]]; then line="${BASH_REMATCH[1]}"; fi
  printf '%s' "$line"
}

check_env() {
  [[ -f .env ]] || die ".env is missing: cp .env.example .env, then set APP_USERNAME and APP_PASSWORD"
  [[ -n "$(env_value APP_USERNAME)" ]] || die "set APP_USERNAME in .env"
  [[ -n "$(env_value APP_PASSWORD)" ]] || die "set APP_PASSWORD in .env"
  [[ -n "$(env_value SESSION_SECRET)" ]] ||
    echo "    Note: SESSION_SECRET is empty in .env, so every restart signs you out (openssl rand -hex 32)."
}

# On Linux the container's user must be able to write to the catalog folder. (Docker Desktop sorts it out.)
check_owner() {
  [[ "$(uname)" = Linux ]] || return 0
  local uid gid owner
  uid="$(env_value APP_UID)"; uid="${uid:-1000}"
  gid="$(env_value APP_GID)"; gid="${gid:-1000}"
  owner="$(stat -c %u "$1")"
  [[ "$owner" = "$uid" ]] && return 0
  if (( EUID == 0 )); then
    say "Handing $1 over to user $uid"
    chown -R "$uid:$gid" "$1"
  elif [[ "$owner" = "$(id -u)" ]]; then
    die "the app runs as user $uid, but you own $1: set APP_UID=$(id -u) and APP_GID=$(id -g) in .env"
  else
    die "the app runs as user $uid and can't write to $1. Run once: sudo chown -R $uid:$gid '$1'"
  fi
}

start() {
  check_env
  if (( PULL )); then
    say "Pulling the latest code"
    git pull --ff-only
  fi
  # Create the catalog folder as this user, so Docker doesn't make it owned by root.
  local data
  data="$(env_value DATA_PATH)"
  data="${data:-./data}"
  data="${data/#\~/$HOME}"
  [[ "$data" = /* ]] || data="$ROOT/${data#./}"
  mkdir -p "$data" || die "cannot create the catalog folder $data"
  check_owner "$data"
  say "Building the image"
  compose build
  say "Starting the container"
  compose up -d --remove-orphans

  local id state=starting port
  id="$(compose ps -q whereisit)"
  [[ -n "$id" ]] || die "the container did not start; see: scripts/dev-server.sh logs"
  port="$(env_value PORT)"
  port="${port:-3000}"
  say "Waiting for the health check"
  for _ in $(seq 1 60); do
    state="$(docker inspect -f '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' "$id" 2>/dev/null || echo gone)"
    case "$state" in
      healthy)
        say "Running: http://$(hostname):$port (catalog in $data)"
        return
        ;;
      unhealthy | exited | dead | gone) break ;;
    esac
    # The compose health check runs every 30 s; ask the app directly in between.
    if curl -fsS "http://localhost:$port/api/health" >/dev/null 2>&1; then
      say "Running: http://$(hostname):$port (catalog in $data)"
      return
    fi
    sleep 1
  done
  echo "The app did not come up (state: $state). Last lines of the log:" >&2
  compose logs --tail 30 whereisit >&2
  exit 1
}

case "$COMMAND" in
  start | restart) start ;;
  stop)
    say "Stopping"
    compose down
    ;;
  status) compose ps ;;
  logs) compose logs -f --tail 50 whereisit ;;
esac
