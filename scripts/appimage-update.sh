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
ID=$(gh api "repos/$REPO/releases" -q ".[] | select(.tag_name==\"$TAG\") | .id" | head -1)
[ -n "$ID" ] || { echo "No release for $TAG"; exit 1; }
asset_id() { gh api "repos/$REPO/releases/$ID/assets" -q ".[] | select(.name==\"$1\") | .id"; }

AID=$(asset_id "$NAME")
[ -n "$AID" ] || { echo "No $NAME on $TAG"; exit 1; }

WORK=$(mktemp -d)
cd "$WORK"
gh api -H "Accept: application/octet-stream" "repos/$REPO/releases/assets/$AID" > in.AppImage
chmod +x in.AppImage
./in.AppImage --appimage-extract > /dev/null

# appimagetool repacks with the update information and writes the .zsync next to the AppImage.
# Its static runtime also means the AppImage no longer needs libfuse2 on the user's system.
curl -fsSL -o appimagetool https://github.com/AppImage/appimagetool/releases/download/continuous/appimagetool-x86_64.AppImage
chmod +x appimagetool
ARCH=x86_64 APPIMAGE_EXTRACT_AND_RUN=1 ./appimagetool --no-appstream -u "$UPDATE" squashfs-root "$NAME"
if [ ! -f "$NAME.zsync" ]; then
  zsyncmake -u "$NAME" -o "$NAME.zsync" "$NAME"
fi

# Replace the AppImage and add or replace the .zsync.
upload() {
  local file="$1" old
  old=$(asset_id "$file")
  [ -n "$old" ] && gh api -X DELETE "repos/$REPO/releases/assets/$old"
  curl -fsS -X POST \
    -H "Authorization: Bearer $GH_TOKEN" \
    -H "Content-Type: application/octet-stream" \
    --data-binary "@$file" \
    "https://uploads.github.com/repos/$REPO/releases/$ID/assets?name=$file" > /dev/null
  echo "uploaded $file"
}
upload "$NAME"
upload "$NAME.zsync"
