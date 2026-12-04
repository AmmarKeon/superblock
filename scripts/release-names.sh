#!/usr/bin/env bash
# Renames a release's installers so each file says which system it is for,
# and writes the "which file do I need" notes.
#   bash scripts/release-names.sh <owner/repo> <tag>
set -euo pipefail
REPO="$1"
TAG="$2"
ID=$(gh api "repos/$REPO/releases/tags/$TAG" -q .id 2>/dev/null || gh api "repos/$REPO/releases" -q ".[] | select(.tag_name==\"$TAG\") | .id" | head -1)

name_for() {
  case "$1" in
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

DL="https://github.com/$REPO/releases/download/$TAG"
BODY=$(cat <<EOF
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

The \`.app.tar.gz\` files are the same Mac app in a different package. You don't need them.
The \`.AppImage.zsync\` file lets [AppImageUpdate](https://github.com/AppImageCommunity/AppImageUpdate) or Gear Lever update the AppImage in place. You don't need to download it.
EOF
)
gh api -X PATCH "repos/$REPO/releases/$ID" -f body="$BODY" -q '.html_url'
