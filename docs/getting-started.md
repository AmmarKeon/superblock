# Getting started

## Install

Download from the [latest release](https://github.com/AmmarKeon/superblock/releases/latest). Every file name says which system it is for.

| Your computer | File |
|---|---|
| Windows 10 or 11 | `Superblock-Windows-Setup.exe` (recommended), or `Superblock-Windows.msi` |
| Mac with Apple Silicon (M1 and newer) | `Superblock-macOS-Apple-Silicon.dmg` |
| Mac with Intel | `Superblock-macOS-Intel.dmg` |
| Any Linux | `Superblock-Linux.AppImage` |
| Ubuntu, Debian, Mint, Pop!_OS | `Superblock-Linux-Debian-Ubuntu.deb` |
| Fedora, Red Hat, openSUSE | `Superblock-Linux-Fedora-RedHat.rpm` |

The `.app.tar.gz` files on the release page are the Mac app in another package. You don't need them.

### Windows

Run `Superblock-Windows-Setup.exe`. It is a normal installer:

1. Choose to install just for you (no admin prompt; installs under your user folder) or for everyone who uses this computer (asks for admin; installs to `Program Files`).
2. Choose the install folder, or keep the default.
3. Choose the Start menu folder (default `Superblock`).
4. Finish. You get a Start menu shortcut and a desktop shortcut, and Superblock appears in **Settings › Apps › Installed apps** with an uninstaller.

The installer isn't code-signed yet, so Windows SmartScreen may say *"Windows protected your PC"*. Click **More info**, then **Run anyway**.

The `.msi` installs the same app, for people who deploy software with Group Policy or Intune.

### macOS

Open the `.dmg` and drag Superblock into Applications. The app isn't notarized by Apple yet. The first time, right-click Superblock in Applications and choose **Open**, then **Open** again. After that it opens normally.

To check which Mac you have: Apple menu › **About This Mac**. "Chip: Apple M…" means Apple Silicon; "Processor: Intel" means Intel.

### Linux

- **AppImage**: `chmod +x Superblock-Linux.AppImage`, then run it. Nothing is installed. It is also listed in the [AppImage catalog](https://appimage.github.io/Superblock/).
- **.deb**: `sudo apt install ./Superblock-Linux-Debian-Ubuntu.deb`
- **.rpm**: `sudo dnf install ./Superblock-Linux-Fedora-RedHat.rpm`

## Your first scan

1. Open Superblock. The home screen shows a card for every drive with how full it is, plus **All drives** when you have more than one.
2. Click a drive. A prompt shows its used and free space and lets you list folders to skip. See [Scanning](scanning.md).
3. Press **Scan** or <kbd>Enter</kbd>. The scanning screen counts bytes, files, folders and files per second as they are found.
4. When it finishes you land on the **Folders** tab, showing the top level of what you scanned, biggest first.

From there:

- Click a folder to go inside it. Press <kbd>Backspace</kbd> to go back up.
- Press <kbd>1</kbd> for the Overview, <kbd>3</kbd> for file types, <kbd>4</kbd> for age, <kbd>5</kbd> for growth, <kbd>6</kbd> for duplicates.
- Right-click any folder for actions such as **Show in Explorer** or **Move to Recycle Bin**.
- Click any chart or bar to see its folders in the Folders tab. A chip says what you picked; its **×** removes it.
- The first time you open Superblock it asks how much to show. **Simple** keeps the main charts with a plain explanation under each; **Full** shows everything. Switch any time with the switch above the results. See [the interface](interface.md#simple-full-or-custom).

## Update

Superblock updates itself. At startup, at most once a day, it asks GitHub whether there's a newer version. When there is, a banner at the top of the window says *"Superblock 1.2.0 is ready to install"*:

- **Restart and update** downloads it, installs it and restarts Superblock on the new version. Your settings, scan history and the tab you were on stay. A running scan is cancelled first, after you confirm.
- **What's new** shows the release notes.
- **Later** hides the banner until the next time you open Superblock.

Every update is signed, and Superblock refuses one that isn't signed by the project's key. If a download fails, nothing is installed and the version you have keeps running.

To check right away, press <kbd>Ctrl</kbd>+<kbd>K</kbd> and choose **Check for updates**, or use the button in **Settings › Updates**. To stop the automatic check, turn off **Check for updates automatically** there. What the check sends is in [Privacy](privacy.md#updates).

**Linux `.deb` and `.rpm`:** your package manager owns those files, so Superblock can't replace them. The banner says *"Superblock 1.2.0 is available"* with **Download**, which opens the release page; install the new package the way you installed the first one. The AppImage updates itself like the other systems. It also carries update information, so [AppImageUpdate](https://github.com/AppImageCommunity/AppImageUpdate) or Gear Lever can update it in place too.

## Uninstall

- **Windows**: Settings › Apps › Installed apps › Superblock › Uninstall.
- **macOS**: drag Superblock from Applications to the Trash.
- **Linux**: delete the AppImage, or `sudo apt remove superblock` / `sudo dnf remove superblock`.

Uninstalling leaves your scan history and settings. To remove them too, delete the folders listed in [Privacy](privacy.md#what-is-stored-and-where).
