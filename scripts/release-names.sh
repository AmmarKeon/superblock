#!/usr/bin/env bash
# Renames a release's installers so each file says which system it is for,
# points the updater's latest.json at the new names, and writes the
# "which file do I need" notes.
#   bash scripts/release-names.sh <owner/repo> <tag>
set -euo pipefail
REPO="$1"
TAG="$2"
# Drafts can't be looked up by tag, so find the release by listing.
ID=$(gh api --paginate "repos/$REPO/releases" | jq -r --arg tag "$TAG" '.[] | select(.tag_name==$tag) | .id' | head -1 || true)
[ -n "$ID" ] || { echo "No release for $TAG"; exit 1; }

name_for() {
  case "$1" in
    # The updater's signatures follow their files.
    *.sig) local base; base=$(name_for "${1%.sig}"); [ -z "$base" ] || echo "$base.sig" ;;
    *-setup.exe) echo "Superblock-Windows-Setup.exe" ;;
    *.msi) echo "Superblock-Windows.msi" ;;
    *aarch64.dmg) echo "Superblock-macOS-Apple-Silicon.dmg" ;;
    *x64.dmg) echo "Superblock-macOS-Intel.dmg" ;;
    *aarch64.app.tar.gz) echo "Superblock-macOS-Apple-Silicon.app.tar.gz" ;;
    *x64.app.tar.gz) echo "Superblock-macOS-Intel.app.tar.gz" ;;
    *.AppImage) echo "Superblock-Linux.AppImage" ;;
    *.deb) echo "Superblock-Linux-Debian-Ubuntu.deb" ;;
    *.rpm) echo "Superblock-Linux-Fedora-RedHat.rpm" ;;
    superblock-cli-*) echo "$1" ;; # the command-line archives are already named by release.yml
    *) echo "" ;;
  esac
}

gh api "repos/$REPO/releases/$ID/assets" -q '.[] | "\(.id) \(.name)"' | while read -r aid aname; do
  new=$(name_for "$aname")
  if [ -n "$new" ] && [ "$new" != "$aname" ]; then
    gh api -X PATCH "repos/$REPO/releases/assets/$aid" -f name="$new" -q '.name'
  fi
done

# The built-in updater reads latest.json and downloads whatever URL it names for this
# system, so every URL in it must follow the renames above, or installed copies can't
# update. Each URL's file name is renamed the same way as the asset.
assets() { gh api --paginate "repos/$REPO/releases/$ID/assets" -q '.[] | "\(.id) \(.name)"'; }
LATEST_ID=$(assets | awk '$2 == "latest.json" { print $1 }' | head -1 || true)
[ -n "$LATEST_ID" ] || { echo "No latest.json on $TAG: installed copies won't see this release"; exit 1; }
WORK=$(mktemp -d)
trap 'rm -rf "$WORK"' EXIT
gh api -H "Accept: application/octet-stream" "repos/$REPO/releases/assets/$LATEST_ID" > "$WORK/latest.json"
cp "$WORK/latest.json" "$WORK/before.json"
jq -r '.platforms[].url' "$WORK/before.json" | sort -u | while read -r url; do
  new=$(name_for "${url##*/}")
  if [ -n "$new" ]; then
    jq --arg old "$url" --arg new "${url%/*}/$new" '(.platforms[] | select(.url == $old) | .url) |= $new' "$WORK/latest.json" > "$WORK/next.json"
    mv "$WORK/next.json" "$WORK/latest.json"
  fi
done
if ! cmp -s "$WORK/before.json" "$WORK/latest.json"; then
  # Same safe replace as appimage-update.sh: upload under a temporary name, then swap,
  # so the release never lacks a latest.json.
  up=$(curl -fsS -X POST -H "Authorization: Bearer $GH_TOKEN" -H "Content-Type: application/json" \
    --data-binary "@$WORK/latest.json" \
    "https://uploads.github.com/repos/$REPO/releases/$ID/assets?name=latest.json.uploading" | jq -r .id)
  { [ -n "$up" ] && [ "$up" != "null" ]; } || { echo "Upload of latest.json failed"; exit 1; }
  gh api -X DELETE "repos/$REPO/releases/assets/$LATEST_ID"
  gh api -X PATCH "repos/$REPO/releases/assets/$up" -f name="latest.json" > /dev/null
  echo "latest.json now names the renamed files"
fi

# Check every URL in latest.json. A draft's download links only work once it is
# published, so for a draft check that each named file is on the release instead.
DRAFT=$(gh api "repos/$REPO/releases/$ID" -q .draft)
NAMES=$(assets | awk '{ print $2 }')
BAD=0
while read -r platform url sig; do
  if [ "$sig" = "-" ]; then echo "MISSING SIGNATURE $platform"; BAD=1; fi
  if [ "$DRAFT" = "true" ]; then
    grep -qxF "${url##*/}" <<< "$NAMES" || { echo "MISSING $platform $url"; BAD=1; }
  else
    code=$(curl -sIL -o /dev/null -w '%{http_code}' "$url")
    [ "$code" = "200" ] || { echo "HTTP $code $platform $url"; BAD=1; }
  fi
done < <(jq -r '.platforms | to_entries[] | "\(.key) \(.value.url) \(if (.value.signature // "") == "" then "-" else "ok" end)"' "$WORK/latest.json")
[ "$BAD" = 0 ] || { echo "latest.json names files that aren't on the release: the updater would fail"; exit 1; }
echo "Every URL in latest.json is good$([ "$DRAFT" = "true" ] && echo " (draft: the links go live when the release is published)" || true)"

DL="https://github.com/$REPO/releases/download/$TAG"
NOTES=$(jq -r '.notes // ""' "$WORK/latest.json")
TABLE=$(cat <<EOF
## Which file do I need?

| Your computer | Download | |
|---|---|---|
| **Windows 10 / 11** | [Superblock-Windows-Setup.exe]($DL/Superblock-Windows-Setup.exe) | Recommended. Normal installer: choose the folder, adds Start menu and desktop shortcuts |
| Windows (IT / managed PCs) | [Superblock-Windows.msi]($DL/Superblock-Windows.msi) | Same app as an MSI package |
| **Mac with Apple Silicon** (M1, M2, M3, M4…) | [Superblock-macOS-Apple-Silicon.dmg]($DL/Superblock-macOS-Apple-Silicon.dmg) | Most Macs from 2021 on |
| **Mac with Intel** | [Superblock-macOS-Intel.dmg]($DL/Superblock-macOS-Intel.dmg) | Older Macs |
| **Linux**, any distro | [Superblock-Linux.AppImage]($DL/Superblock-Linux.AppImage) | Make it executable, then run it |
| Linux: Ubuntu, Debian, Mint, Pop!_OS | [Superblock-Linux-Debian-Ubuntu.deb]($DL/Superblock-Linux-Debian-Ubuntu.deb) | Installs with your package manager |
| Linux: Fedora, Red Hat, openSUSE | [Superblock-Linux-Fedora-RedHat.rpm]($DL/Superblock-Linux-Fedora-RedHat.rpm) | Installs with your package manager |

**Command line** (no window, for scripts and AI agents): [Windows]($DL/superblock-cli-Windows-x64.zip), [Mac Apple Silicon]($DL/superblock-cli-macOS-Apple-Silicon.tar.gz), [Mac Intel]($DL/superblock-cli-macOS-Intel.tar.gz), [Linux]($DL/superblock-cli-Linux-x64.tar.gz). Unpack it and run \`superblock report C:\`. See the [command-line guide](https://github.com/$REPO/blob/main/docs/cli.md).

Not sure which Mac you have? Apple menu › **About This Mac**: "Chip: Apple M…" means Apple Silicon, "Processor: Intel" means Intel.

**Windows** may say *"Windows protected your PC"* because the installer isn't code-signed yet: click **More info**, then **Run anyway**.
**macOS** may say the app can't be opened because it's from an unidentified developer: right-click Superblock in Applications and choose **Open** once.

The \`.app.tar.gz\` files, the \`.sig\` files and \`latest.json\` are what Superblock's built-in updater downloads. You don't need them.
The \`.AppImage.zsync\` file lets [AppImageUpdate](https://github.com/AppImageCommunity/AppImageUpdate) or Gear Lever update the AppImage in place. You don't need to download it.
EOF
)
if [ -n "$NOTES" ]; then
  BODY="$NOTES

$TABLE"
else
  BODY="$TABLE"
fi
gh api -X PATCH "repos/$REPO/releases/$ID" -f tag_name="$TAG" -f body="$BODY" -q '.html_url'
