#!/usr/bin/env bash
# Make the ready-made Docker image, for Intel/AMD and ARM.
#
#   scripts/image/release.sh
#       A dry run: runs the tests, builds both and tries each one. Uploads nothing.
#   scripts/image/release.sh --push ghcr.io/someone/backup-atlas --source https://github.com/someone/backup-atlas
#       The same, then uploads exactly what was tried, as its version and, when it is the newest, as "latest".
#       --first: for a name that isn't in the registry at all yet (some answer "denied" then).
#
# The version is the one in server/package.json. Uploading needs everything committed, the tag v<version> on this
# commit, and a version that isn't in the registry yet. The steps of a release are in the README.
# Needs Docker with the containerd image store (the default in Docker Desktop), which keeps both under one name.
set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")/../.."

say() { printf '\033[1m==>\033[0m %s\n' "$*"; }
die() { printf 'Error: %s\n' "$*" >&2; exit 1; }

PUSH=0 FIRST=0 NAME='' SOURCE=''
while (( $# )); do
  case "$1" in
    --push) PUSH=1; NAME="${2:-}"; shift ;;
    --first) FIRST=1 ;;
    --source) SOURCE="${2:-}"; shift ;;
    -h | --help) awk 'NR > 1 && !/^#/ { exit } NR > 1 { sub(/^# ?/, ""); print }' "$0"; exit 0 ;;
    *) die "unknown argument: $1 (try --help)" ;;
  esac
  shift || true
done

VERSION="$(node -p 'require("./server/package.json").version')"
PLATFORMS=(linux/amd64 linux/arm64)
IMAGE="backup-atlas:$VERSION"

# A published version never changes: people choose one to stay on it. So when the registry can't say, stop.
check_unpublished() {
  local answer
  if answer="$(docker manifest inspect "$NAME:$VERSION" 2>&1)"; then die "$NAME:$VERSION is already in the registry: raise the version"; fi
  case "$answer" in
    *"manifest unknown"* | *"no such manifest"* | *"name unknown"* | *"not found"*) ;;
    *denied* | *unauthorized*)
      (( FIRST )) || die "the registry won't say whether $NAME:$VERSION exists. Use docker login first; if the name is new there, add --first" ;;
    *) die "can't ask the registry whether $NAME:$VERSION exists: $answer" ;;
  esac
}

if (( PUSH )); then
  [[ "$NAME" =~ ^[a-z0-9.-]+\.[a-z]+(/[a-z0-9._-]+)+$ ]] || die "--push needs the registry and the name, without a version: ghcr.io/someone/backup-atlas"
  [[ "$SOURCE" =~ ^https:// ]] || die "--push needs --source, the public address of the code"
  [[ -z "$(git status --porcelain)" ]] || die "there are changes that are not committed"
  [[ "$(git rev-parse -q --verify "v$VERSION^{commit}" || true)" = "$(git rev-parse HEAD)" ]] || die "put the tag v$VERSION on this commit first: git tag v$VERSION"
  check_unpublished
fi

say "Running the tests"
npm test

say "Building $IMAGE for ${PLATFORMS[*]}"
LABELS=(--label "org.opencontainers.image.version=$VERSION" --label "org.opencontainers.image.revision=$(git rev-parse HEAD)")
if [[ -n "$SOURCE" ]]; then LABELS+=(--label "org.opencontainers.image.source=$SOURCE"); fi
# --pull: the newest Node and Debian fixes. No provenance: it would hold details of this computer and repository.
docker buildx build --pull --provenance=false --platform "$(IFS=,; echo "${PLATFORMS[*]}")" "${LABELS[@]}" -t "$IMAGE" --load .

for platform in "${PLATFORMS[@]}"; do
  say "Trying the $platform image"
  node scripts/image/check.mjs "$IMAGE" "$platform"
done

if (( ! PUSH )); then
  say "Done: $IMAGE works on ${PLATFORMS[*]}. Nothing was uploaded."
  exit 0
fi

check_unpublished # again: the build took a while
say "Uploading $NAME:$VERSION"
docker tag "$IMAGE" "$NAME:$VERSION"
docker push "$NAME:$VERSION"

# "latest" is the newest release: not a trial such as 2.0.0-beta.1, nor a fix for an older version.
NEWEST="$(git tag -l 'v*' | grep -v -- - | sort -V | tail -n 1 || true)"
if [[ "$NEWEST" != "v$VERSION" ]]; then
  say "Done. \"latest\" stays as it is: the newest release is ${NEWEST:-none}."
  exit 0
fi
say "Uploading $NAME:latest"
docker tag "$IMAGE" "$NAME:latest"
docker push "$NAME:latest" || die "$VERSION is uploaded, but \"latest\" isn't. To finish: docker buildx imagetools create -t $NAME:latest $NAME:$VERSION"
say "Done: $NAME:$VERSION, also as latest"
