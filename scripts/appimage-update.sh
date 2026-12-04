#!/usr/bin/env bash
# Embeds update information in a release's AppImage and publishes the matching .zsync,
# so AppImageUpdate, Gear Lever and similar tools can update Superblock in place.
# Runs on Linux after release-names.sh has named the file Superblock-Linux.AppImage.
#   bash scripts/appimage-update.sh <owner/repo> <tag>
#
# The app itself still never connects to the internet: the update information is a
# line of metadata that external update tools read, nothing inside Superblock uses it.
set -euo pipefail
REPO="$1"
TAG="$2"
NAME="Superblock-Linux.AppImage"
OWNER="${REPO%%/*}"
PROJECT="${REPO##*/}"
UPDATE="gh-releases-zsync|$OWNER|$PROJECT|latest|$NAME.zsync"

# Drafts can't be looked up by tag, so find the release by listing (as release-names.sh does).
# gh api has no --arg, so values go through a real jq. --paginate: the tag may sit past
# page one. '|| true' after head: head closing the pipe reads as failure under pipefail.
ID=$(gh api --paginate "repos/$REPO/releases" | jq -r --arg tag "$TAG" '.[] | select(.tag_name==$tag) | .id' | head -1 || true)
[ -n "$ID" ] || { echo "No release for $TAG"; exit 1; }
asset_id() { gh api --paginate "repos/$REPO/releases/$ID/assets" | jq -r --arg name "$1" '.[] | select(.name==$name) | .id' | head -1 || true; }

AID=$(asset_id "$NAME")
[ -n "$AID" ] || { echo "No $NAME on $TAG"; exit 1; }

WORK=$(mktemp -d)
trap 'rm -rf "$WORK"' EXIT
cd "$WORK"
gh api -H "Accept: application/octet-stream" "repos/$REPO/releases/assets/$AID" > in.AppImage
chmod +x in.AppImage
./in.AppImage --appimage-extract > /dev/null

# appimagetool repacks with the update information and writes the .zsync next to the AppImage.
# Its static runtime also means the AppImage no longer needs libfuse2 on the user's system.
# Pinned by version and verified by hash: never pull an executable from a moving tag.
APPIMAGETOOL_VERSION="1.9.1"
APPIMAGETOOL_SHA256="ed4ce84f0d9caff66f50bcca6ff6f35aae54ce8135408b3fa33abfc3cb384eb0"
curl -fsSL -o appimagetool "https://github.com/AppImage/appimagetool/releases/download/${APPIMAGETOOL_VERSION}/appimagetool-x86_64.AppImage"
echo "$APPIMAGETOOL_SHA256  appimagetool" | sha256sum -c -
chmod +x appimagetool
ARCH=x86_64 APPIMAGE_EXTRACT_AND_RUN=1 ./appimagetool --no-appstream -u "$UPDATE" squashfs-root "$NAME"
if [ ! -f "$NAME.zsync" ]; then
  zsyncmake -u "$NAME" -o "$NAME.zsync" "$NAME"
fi

# Replace the AppImage and add or replace the .zsync.
# GitHub refuses a second asset with the same name, so: upload under a temporary name,
# delete the old asset only after that upload succeeded, then rename the new one.
# A failure at any step leaves the old file in place (or, at worst, the new one under
# the temporary name), never a release without the file.
upload() {
  local file="$1" old new
  old=$(asset_id "$file")
  new=$(curl -fsS -X POST \
    -H "Authorization: Bearer $GH_TOKEN" \
    -H "Content-Type: application/octet-stream" \
    --data-binary "@$file" \
    "https://uploads.github.com/repos/$REPO/releases/$ID/assets?name=$file.uploading" | jq -r .id)
  { [ -n "$new" ] && [ "$new" != "null" ]; } || { echo "Upload of $file failed"; exit 1; }
  if [ -n "$old" ]; then
    gh api -X DELETE "repos/$REPO/releases/assets/$old"
  fi
  gh api -X PATCH "repos/$REPO/releases/assets/$new" -f name="$file" > /dev/null
  echo "uploaded $file"
}
upload "$NAME"
upload "$NAME.zsync"
