<p align="center"><img src="../assets/logo.svg" alt="" width="112"></p>

<h1 align="center">ConsoleDeck</h1>

<p align="center"><b>Settings and upkeep for a Steam console, with a controller, without going back to the desktop.</b></p>

<p align="center"><a href="../README.md">Français</a> · <b>English</b></p>

<p align="center">
  <img src="https://img.shields.io/badge/Decky%20Loader-3.3%20%C2%B7%204.0-eeebe4?labelColor=0d0c0a" alt="Decky Loader 3.3 and 4.0">
  <img src="https://img.shields.io/badge/Steam-Gaming%20Mode-eeebe4?labelColor=0d0c0a" alt="Steam Gaming Mode">
  <img src="https://img.shields.io/badge/license-MIT-eeebe4?labelColor=0d0c0a" alt="MIT License">
</p>

<!-- ai-notice -->
> [!IMPORTANT]
> **Made with AI, as a draft.** The code and documentation in this repository were written with the help of artificial intelligence. This is not a finished product: it is here to suggest ideas and to show what is possible. Try it, borrow from it, build on it; it comes with no warranty and no promise of support.

ConsoleDeck is a [Decky Loader](https://decky.xyz/) plugin for PCs that boot straight into Steam's Gaming Mode (gamescope):
CachyOS, Arch, Bazzite, SteamOS. It adds what Steam does not offer on such a PC plugged into a TV:

- a full-screen **Settings** application (display, sound, controllers, connections, power, storage, updates, notifications,
  appearance);
- **system and Flatpak updates**, installed while nobody is playing;
- a **rest mode** (black screen, sound off, game frozen) that stands in for sleep where sleep does not come back;
- a single **notification queue**, held during games, with its history;
- **storage**: free space, games rarely played, save copies with Ludusavi;
- a **phone remote**, **streaming to Moonlight**, **VPNs** and **Wake on LAN**.

Everything works with a controller. Texts are in French when Steam is in French, in English otherwise.

> [!WARNING]
> ConsoleDeck runs as **root** (`"flags": ["root"]` in `plugin.json`): it runs the package manager, writes systemd settings and
> restarts the console when asked to. Automatic updates, restart at rest and maintenance while asleep are off after installation
> and are turned on one by one. Keep a way back (snapper snapshots, rpm-ostree's previous image) before turning them on.

## Contents

- [Screenshots](#screenshots)
- [Compatibility](#compatibility)
- [Installation](#installation)
- [Getting started](#getting-started)
- [Features](#features)
- [With the other plugins](#with-the-other-plugins)
- [Defaults](#defaults)
- [Privacy](#privacy)
- [Safety](#safety)
- [Troubleshooting](#troubleshooting)
- [Known limitations](#known-limitations)
- [Building from source](#building-from-source)
- [License](#license)

## Screenshots

The screenshots show the French interface; with Steam in English, every text is in English.

<p align="center">
  <img src="../media/settings.jpg" alt="Settings, Display section: the TV, the list of resolutions open on the current one, HDR and the picture settings" width="720">
</p>

<table>
  <tr>
    <td><img src="../media/settings-sound.jpg" alt="Settings, Audio section: the volume slider, mute, the output and the test volume as a list"></td>
    <td><img src="../media/settings-controllers.jpg" alt="Settings, Controllers section"></td>
  </tr>
  <tr>
    <td align="center">Audio</td>
    <td align="center">Controllers</td>
  </tr>
  <tr>
    <td><img src="../media/notifications.jpg" alt="Notification history: one line per subject, with its place and count"></td>
    <td><img src="../media/storage.jpg" alt="Storage: free space, actions and largest games"></td>
  </tr>
  <tr>
    <td align="center">Notifications</td>
    <td align="center">Storage</td>
  </tr>
  <tr>
    <td><img src="../media/panel.jpg" alt="The Quick Access panel"></td>
    <td><img src="../media/settings-notheme.jpg" alt="Settings without a theme: the same design, drawn by the plugin alone"></td>
  </tr>
  <tr>
    <td align="center">Quick Access panel</td>
    <td align="center">Without any theme</td>
  </tr>
</table>

<details>
<summary>More screenshots</summary>

| | |
|---|---|
| <img src="../media/appearance.jpg" alt="Appearance: the six palettes and the named color of each place"> | <img src="../media/make-room.jpg" alt="Make room: games rarely played and the state of their saves"> |
| Appearance | Make room |
| <img src="../media/moonlight.jpg" alt="Streaming to Moonlight, pairing code blurred"> | <img src="../media/sound.jpg" alt="Audio: speaker test, interface sounds and a listen to each kind of notification"> |
| Streaming to Moonlight | Audio: speakers and sounds |
| <img src="../media/game-volume.jpg" alt="This game's volume in the Quick Access menu"> | <img src="../media/quiet-hours-notheme.jpg" alt="Notification settings without a theme: quiet hours"> |
| This game's volume | Quiet hours, without a theme |
| <img src="../media/panel-notheme.jpg" alt="Quick Access panel without a theme"> | <img src="../media/updates.jpg" alt="Updates, “Details” open: each list’s server, the automatic choice of an up-to-date server and “Choose the server…”"> |
| Panel without a theme | Updates |
| <img src="../media/storage-upkeep.jpg" alt="Storage, Upkeep: disk reserve, caches of removed games and Steam's logs"> | <img src="../media/connections.jpg" alt="Connections: the phone remote, streaming to Moonlight and Steam’s Internet settings"> |
| Storage upkeep and Steam's logs | Phone remote, on the console |
| <img src="../media/remote-phone.jpg" alt="The remote on the phone: the running game, the downloads, the D-pad and buttons, then “Type on the console”"> | |
| Phone remote, on the phone (sample games) | |

</details>

## Compatibility

| | |
|---|---|
| **Decky Loader** | 4.0 (new Steam client) and 3.3. |
| **Steam** | Gaming Mode (gamescope), current and previous client: Steam's internals are read through a single module that knows both. |
| **System** | **Arch / CachyOS**: updates through pacman. **Bazzite / Fedora Atomic**: through rpm-ostree. **SteamOS**: the system stays with Steam, ConsoleDeck handles Flatpaks. **Others** (Debian, Ubuntu…): Flatpaks only. |
| **Hardware** | Used daily on an ASRock BC-250 running CachyOS, plugged into a TV. Settings specific to that board (BC-250 Performance, S3 sleep) have no effect elsewhere. |
| **Required** | `python3` in `/usr/bin`, systemd, PipeWire. NetworkManager for Wake on LAN and VPNs. |
| **Optional** | [Ludusavi](https://github.com/mtkennerly/ludusavi) (Flatpak) for saves, Sunshine for Moonlight, snapper and snap-pac for snapshots, the BC250 Nova theme (CSS Loader) and the other plugins of the family: [GameDeck](https://github.com/GaetRekt/GameDeck), [MediaDeck](https://github.com/GaetRekt/MediaDeck), [NovaHome](https://github.com/GaetRekt/NovaHome), [ROMDeck](https://github.com/GaetRekt/ROMDeck), [DeckLink](https://github.com/GaetRekt/DeckLink), [SplitDeck](https://github.com/GaetRekt/SplitDeck) ([what each one brings](#with-the-other-plugins)). ConsoleDeck works and keeps its look without any of them. |

## Installation

ConsoleDeck is not in Decky's store: it is installed from its published releases.

**From a URL (easiest)**

1. In Decky: **Settings › General**, turn on **Developer mode**.
2. **Settings › Developer › Install plugin from URL**, then paste the address of the
   `ConsoleDeck-v<version>-decky.zip` archive of the [latest release](https://github.com/GaetRekt/ConsoleDeck/releases/latest).
3. Confirm: Decky downloads, installs and loads the plugin.

**From a zip file**

1. Download `ConsoleDeck-v<version>-decky.zip` (and check it against the `.sha256` file published beside it).
2. Copy it to the console, then **Decky Settings › Developer › Install plugin from zip file**.

**Updates**

Once installed, ConsoleDeck updates itself from this repository
(<https://github.com/GaetRekt/ConsoleDeck>): **Settings › Updates**, “Console settings” block, in “Manual”,
“Notify” (default) or “Install when idle” mode. An archive whose SHA-256 does not match the published one is refused. A version
that fails to start is removed and the previous one put back. “Install when idle” never puts back a version you
left for the previous one: it waits for the next. What changes from one version to the next is in the
[changelog](../CHANGELOG.en.md).

**Uninstalling**

From Decky's list of plugins. Uninstalling also removes what ConsoleDeck wrote to the system: the “Prevent sleep” setting,
the sleep hook, `/var/lib/consoledeck/` and `/var/log/consoledeck/`. The boot menu's delay and the number of snapshots kept go
back to what they were; if one could not be given back, its copy from before stays in `/var/lib/consoledeck/`
(`limine.conf.before`, `snapper-root.before`).

The state, the logs, the VPN settings, Pangolin's credentials and the notification history are set aside in
`/var/lib/consoledeck-kept/` (readable by root only): a reinstall within ten minutes takes them back, which is what an update
through Decky's store, DeckyHub or an archive does. After that, they are deleted. An update started from ConsoleDeck gives
nothing back to the system and moves nothing.

What stays: streaming to Moonlight (Sunshine) as you left it, the VPN tools installed and the profiles imported into
NetworkManager, and the plugin's settings in Decky's settings folder, including the fingerprint of the paired phones (turn the
remote off before uninstalling to forget them).

## Getting started

1. Open the Quick Access menu (`…` button) and the **Console settings** tab (TV icon): the panel shows the state of
   updates; “Details” says what is updated on this system.
2. **Check now**, then **Install now** once (or **Install and restart** when a kernel is waiting), following the log.
3. If all goes well, turn on **Install at rest** (and, if wanted, **Restart at rest**) in **Settings › Updates**.
4. **Settings** in Steam's main menu now opens ConsoleDeck's application; “Steam’s advanced settings”, at the top of the
   sidebar, leads to Steam's own pages.

## Features

### Steam's main menu

The doors to games come together right after the library: **Découvrir** (Discover, NovaHome) first, then **Catalogue**
(GameDeck) and **Consoles** (ROMDeck), then the **Steam Store** and **Boutiques** (Stores, SkullKey), which leave the menu as
soon as Discover opens them itself. Steam's “Friends & Chat” is called **Friends** and opens NovaHome's friends' page when it
is installed, Steam's otherwise; Steam's “Media” is called **Captures**. Every entry stays Steam's or the plugin's own (icon,
sound, what A does); an unknown entry keeps its place, a missing plugin simply leaves its own empty.

### Settings

A full-screen application, opened by **Settings** in Steam's main menu (if it cannot be drawn, Steam's own page opens instead),
by the panel or by NovaHome's home screen. On the left, a sidebar of sections; LB and RB move between sections, A enters,
B goes back.

| Section | Contents |
|---|---|
| **Display** | The TV and its mode, the resolution among Steam's modes (back to the previous mode after 15 s without confirmation, never during a game), HDR state, underscan, night mode, a way to Steam's game recording. |
| **Audio** | Output volume and mute, output choice, what the TV can play (stereo, 5.1, Dolby…), speaker test channel by channel, a listen to each kind of notification (action, error, message, call), volume of interface sounds, set on a −22 LUFS target. |
| **Controllers** | Connected controllers and their battery, “Identify” (rumble), virtual controllers shown as such, Bluetooth state (read only). |
| **Connections** | Connection test, VPN, Wake on LAN, phone remote, streaming to Moonlight. |
| **Power** | Rest mode, automatic rest, power-off after a long rest, screen saver delay, system sleep. |
| **Storage** | Free space per disk, Btrfs upkeep, Make room, Steam's logs, save copies and restore. |
| **Updates** | System, Flatpaks, ConsoleDeck, MediaDeck and NovaHome, Steam, snapshots kept, boot menu delay. |
| **System** | The console's name on the network (can be renamed, no restart), versions (system, kernel, Steam, Decky), uptime, temperatures, plugin memory. |
| **Notifications** | History, duration, position and style, quiet hours, “Do not disturb during a game”. |
| **Appearance** | The console's palette (Waypoints by default, one color per place), each place's color, background, text size, reduced motion, density. |
| **Quick access** | Order and visibility of the Quick Access tabs, a “Shortcuts” tab to pinned plugins. |
| **Home and friends** | NovaHome's settings, when it is installed. |

Every Steam setting changed from these pages is read again a second later; if Steam did not keep it, the page says so and
shows the previous value.

### System updates

- **Detected system** from `/etc/os-release`: pacman on Arch and CachyOS (checked against a private copy of the databases with
  `checkupdates`), rpm-ostree on Bazzite and Fedora Atomic. Flatpaks are handled everywhere, system and user installations,
  followed by `flatpak uninstall --unused`.
- **Check** every 6 h (1 to 24 h). Installation, when turned on, only happens **at rest**: no game, no controller touched for
  30 min (adjustable), no download from Steam, GameDeck, ROMDeck or the package manager, no video, call or Moonlight
  session in progress. A check that fails is made again after 10 minutes, then 30, then every hour until one succeeds.
- **One conclusion, one button**: the Updates page says in a sentence what is left to do and puts the useful action forward;
  the rest is under “Details”. A single application waiting is named.
- **Server not up to date**: when the first server serves a database its signature does not cover (it has not finished
  updating), the page says so instead of a failed check. Under “Details”, each list's server and the choice of another: the
  servers are looked at (headers of the database and its signature, nothing downloaded), the healthiest first; the previous
  list is copied beside it (`.bak-YYYYMMDD`). Optionally, the console puts the healthiest one first by itself when the first
  one is not up to date, then checks again.
- **Cut install**: if a power cut left pacman's lock behind (older than the start, no package manager running), “Repair”
  removes it after a question, checks the packages (`pacman -Dk`) and then offers the update. Never without your consent.
- **Controller drivers** (DKMS): those of the running kernel are checked at start. A missing driver is mentioned on the page
  (under “Details” when the console doesn't use it); it holds the restart back only when the console uses it (driver loaded lately, or its device plugged in).
- **Restart at rest** (optional) after a kernel, graphics drivers, Steam, systemd or a new rpm-ostree image, once: a
  console restarted in the meantime forgets the request. Outside the rest mode, a “Restarting in 1 min” notification comes
  first and a controller press postpones it; during the rest mode it happens at once and the rest resumes afterwards. It
  waits while notifications are kept in Steam (a restart would clear them), and while a downloaded Steam update waits (the
  next start would install it with nobody in front of the screen); “Restart to finish the update” still works.
- **Steam update waiting**: the Updates page says it will install the next time Steam restarts and offers “Restart Steam
  now”. The question before it counts the notifications kept in Steam, which will be cleared: the player chooses the moment.
- **Restart Steam at rest** when its interface uses too much memory after many plugin updates: never during a game, a
  download, a video or a remote session, nor while notifications are kept in Steam, nor while a new Steam version waits to
  be applied (it would change the interface with nobody there to see it).
- **After a Steam update**, ConsoleDeck checks what the console's plugins find in the new interface and whether the theme
  still applies. All fine: one line in the history (“Steam updated”). A piece missing, or the theme losing too many of its
  anchors: a notification, and a line on the Updates page until everything is back.
- **Steam that should restart** but can't on its own (notifications kept, a Steam update waiting): the Updates page says so,
  and a notification tells it once if its memory stays too high.
- **Maintenance while asleep** (optional): before each sleep, the clock is set to wake the console at the maintenance hour
  (04:00 by default); it checks, installs, restarts if needed, then goes back to sleep.
- The update runs in a **separate systemd unit**, under a lock that prevents sleep and shutdown: restarting Steam or Decky does
  not interrupt it. The log of the last update opens full screen.
- **Snapshots**: with snapper and snap-pac, each update leaves a snapshot before and after; how many are kept is adjustable
  (system setting, 10 or 20).

### Rest

- **Unexpected shutdown**: after a power cut or a crash, the console says so once, when you reach the home screen.
- **The console’s screensaver**: when installed, it follows Steam's language and its clock format (12 or 24 h).
- **Screen saver**: the D-pad ends it too, as the buttons do (Steam alone does not react to the D-pad).
- **Put to rest** (panel, phone remote, or by itself after 60 min without a controller): black screen, TV signal cut, sound off,
  Steam downloads paused if chosen. The first press wakes everything and brings back what was running. A call or an
  invitation to play wakes the screen too (the Rest and Steam's screen saver). During the quiet hours an invitation neither
  lights the screen nor rings: it waits for the morning, in the history; a call rings at any hour. While an invitation waits
  (fifteen minutes at most), the screen saver does not come back over it.
- **Full rest**: a running game is frozen (SIGSTOP) and resumes where it was on wake; the CPU and GPU drop to their lowest
  level; optional power-off after 1 to 8 h of rest.
- **Prevent sleep**: on a console that does not come back from S3 sleep, system sleep is turned off by a file in
  `/etc/systemd/sleep.conf.d/`, and the “Sleep” entry of Steam's power menu is hidden.

### Notifications

- **One queue for the whole console**: ConsoleDeck, MediaDeck, NovaHome, GameDeck, Decky and other plugins go through it; one
  notification at a time, at the position, for the duration and in the style chosen.
- **Do not disturb during a game** and **quiet hours** (23:00 – 08:00 by default): anything not urgent waits and is shown
  afterwards, summarised. Friends' messages and a room ready to join still come through, as Steam's messages do.
- **History**: one line per subject, the newest replacing the others with their count; A opens the screen it is about, and on
  an invitation to play, the invitation itself. Lines that are no longer true (an update already installed) leave by
  themselves; a line from a plugin that was uninstalled stays readable without leading to an empty page.
  The updates DeckyHub announces and a game's pictures changed with SteamGridDB each take one line there, in the console's
  language.
- **Invitations**: a reminder of an invitation replaces the first one (one line, one entry in Steam), its subtitle shows as the
  second line, and nothing is shown under the screen saver.
- **Unexpected shutdown**: after a power cut or a crash, the history says so once, with the time. Read from the system's
  login records (`/var/log/wtmp`), with no special rights.
- During a trial by one of the console's plugins, its trial notifications are neither shown nor kept. A trial can also ask
  for the real wake (an invitation that lights the screen) while leaving nothing behind: no history line, no entry in Steam.
- On a console in French, another plugin's notifications written in English go to the history only.
- **Achievements**: a sound by rarity, “100%” once every achievement of a game is unlocked. Nothing plays during the quiet
  hours, the Rest or a trial.
- A notification from another plugin stays in ConsoleDeck's history without also landing in Steam's notification tray.

### Storage and saves

- Free space per disk; an alert when a disk drops under 10% **and** under 60 GB free (then 5% and 30 GB, 2% and 10 GB), or
  under 10 GB whatever its size: a big disk with room left is no longer called “nearly full”. On Btrfs, the disk's
  unallocated reserve is watched and the
  upkeep (`btrfs balance`) runs at rest when it gets too low.
- **Make room**: games not launched for 3 months (1 to 12), largest first, with the state of their saves (Steam Cloud,
  Ludusavi). Uninstalling always goes through Steam or GameDeck, after confirmation.
- **Copy the saves** at rest with Ludusavi, and **Restore a save** from a dated copy.
  The saves in place are kept first, and can be put back from the same page. A copy waits for a game to end: if a game
  starts while it is getting ready, it stops before writing anything and starts again afterwards.
- **Caches of missing games** and **library check**: orphaned shader caches, shortcuts whose program is gone. A shortcut is only
  hidden in Steam, never deleted.
- **Steam's logs**: how much room Steam's logs take, including its interface log, which Steam never trims (it can reach tens of
  gigabytes). “Empty” asks first; games, settings and saves aren't touched.
- **Transfer files**: opens Decky Localsend, when it is installed.

### Games

- **This game's mode**: with the BC-250 Performance plugin, one of its profiles per game, applied at launch and reverted at
  the end.
- **This game's volume**: in the Quick Access menu during a game, the game's own sound from 0 to 150%, kept for that game.
- **Launch curtain** (off by default): the game's artwork and logo full screen during launch, over launcher and Proton windows;
  placement adjustable with the controller, game by game, on the page that turns it on.

### Network

- **Phone remote** (off by default): a page for the phone on the local network, with D-pad, A/B/X/Y, volume, rest and the
  latest games to launch. It also shows the running game, with “Quit game” (it asks first), and Steam's and GameDeck's
  downloads. “Type on the console” sends a line typed on the phone to the text field open on the screen (a search…), with or without Enter, never
  during a game nor into a password field.
- **Pairing a phone**: open “Pair a phone” in Console settings › Connections, then scan the QR code or type the six-digit code.
  The phone then stays paired, even after a restart; browser menu › “Add to Home screen” gives it an icon. On an iPhone, the
  icon may ask for a code the first time. The same page lists what other plugins offer the phone.
- **Streaming to Moonlight**: Sunshine starts with the console; the switch shows its service's real state and the page tells
  where to type Moonlight's PIN.
- **VPN**: NetworkManager's WireGuard and OpenVPN profiles, NetBird and Pangolin on your own servers; connect at startup,
  disconnect during a game; missing clients install with one button, at rest.
- **Wake on LAN** on the wired connection, its state explained in words.
- **Connection test** on demand: DNS, latency, and throughput over 10 MB at most.

### Appearance

The console's colors are a **palette** of your choice, the same in every application of the console:

| Palette | In short |
|---|---|
| **Waypoints** (default) | One color per place: amber at home, sky blue in the stores, brick in videos, soft green with friends, mauve in consoles, chalk white in settings. |
| Lamplight | One warm light, the amber of a lamp, on a very dark brown background. |
| Chalk | What has the focus is always chalk white; the place's color only marks where you are. |
| Slate | A single color, a cool gray blue. |
| Mint 2026 | The former identity, without its glow. |
| Custom | A color and its intensity chosen with the controller; the text always stays easy to read. |

The focus on a card shows the palette at once, A chooses it, B gives back the previous one, Y opens it full screen. In
Waypoints and Chalk, each place's color has a name (amber, sky blue…) and is tried as a preview: ◀ ▶ offers another, Y
changes its intensity, X restores the palette's own, A keeps it, B brings back the previous one. The same section sets the background (Graphite, Brown,
Bluish, or Black for OLED screens), the text size of every full-screen page of the family, reduced
motion (Steam's “Reduce motion” follows) and the density.

The choice applies to the whole console, with or without the BC250 Nova theme. ConsoleDeck keeps a copy of it, which comes
back if Steam loses its local data. Without any theme or other plugin, ConsoleDeck draws its pages and panel itself in the
chosen palette.

## With the other plugins

None is required: ConsoleDeck looks at which ones are there, and a missing one only takes away what it brings. The first six
hand it their notifications; without ConsoleDeck, each one shows its own.

| With | What it adds | Without it |
|---|---|---|
| [NovaHome](https://github.com/GaetRekt/NovaHome) | “Discover” first in the main menu, “Friends” on its own page, its settings under “Home and friends”, its updates on the Updates page; its power menu offers ConsoleDeck's rest. | “Friends” opens Steam's page; no “Home and friends” section. |
| [GameDeck](https://github.com/GaetRekt/GameDeck) | Its games in Storage and Make room, its downloads on the phone remote, its achievements and the state of its saves, its pages for the phone. | Only Steam's games, downloads and achievements. |
| [MediaDeck](https://github.com/GaetRekt/MediaDeck) | During a full-screen video, notifications wait; an open video holds installs and the restart back. Its updates are on the Updates page, its pages for the phone in the remote. | Nothing to wait for. |
| [ROMDeck](https://github.com/GaetRekt/ROMDeck) | “Consoles” at its place in the main menu, its notifications in the queue. | Its place stays empty. |
| [DeckLink](https://github.com/GaetRekt/DeckLink) | The screen saver waits while an invitation to play waits for an answer (fifteen minutes at most). | No invitation from DeckLink. |
| [SplitDeck](https://github.com/GaetRekt/SplitDeck) | Its notifications in the queue, and a possible shortcut under “Shortcuts”. | Nothing changes. |
| BC250 Nova theme ([BC250-Console](https://github.com/GaetRekt/BC250-Console)) | The same design across Steam's whole interface, with the palette chosen in ConsoleDeck. | ConsoleDeck draws its own pages itself. |
| BC-250 Performance (another author) | “This game's mode”: one profile per game. | The section is absent. |
| Decky Localsend (another author) | “Transfer files” in Storage. | The entry is absent. |

## Defaults

After installation, ConsoleDeck **reads** without installing or restarting anything. A few settings are on from the start,
chosen for a living-room console:

| On by default | Off by default |
|---|---|
| Update check (read only) | Automatic installation of updates |
| Rest by itself after 60 min without a controller (never during a game or a video) | Restart at rest |
| Prevent sleep (and hide “Sleep”) | Maintenance while asleep |
| Btrfs upkeep when a disk's reserve drops below 5 GB | Phone remote |
| Do not disturb during a game, quiet hours 23:00 – 08:00 | Launch curtain |
| Health alerts (disk nearly full, temperature) | Disconnect a VPN during a game |
| Streaming to Moonlight: whatever Sunshine is already set to, nothing is started | “Shortcuts” tab |

## Privacy

**Kept on the console**

- Settings, notification history (the last 20) and alert state, in Decky's settings folder
  (`~/homebrew/settings/ConsoleDeck/`).
- The state of updates and of operations in progress (frozen game, previous profile, sleep hook, the last minute the console
  was seen on), and the repository chosen for ConsoleDeck's own updates, in `/var/lib/consoledeck/`.
- The last five update logs in `/var/log/consoledeck/` and, after an unexpected shutdown, the end of the system's journal
  (400 lines, three shutdowns at most, readable by root only).
- For Pangolin only: the client's id, secret and address, in `/var/lib/consoledeck/pangolin.env` (readable by root only).
- For the phone remote: the fingerprint (SHA-256) of each paired phone and the day it was last used, eight phones at most, in
  `phones.json` (permissions 0600). The token itself only stays in the phone's browser, never on the console nor in a log. A
  phone is forgotten after 30 days without use, with “Forget the phones”, with “Forget this phone” on its page, or when the
  remote is turned off.

**Never read nor kept**

- Keyboard, mouse and other input: only controllers are watched, and only the time of their last event is kept.
- Sunshine's state files and PINs, WireGuard and OpenVPN keys (masked in logs), NetBird's setup key (passed through a temporary
  file deleted at once).
- No address of the console (MAC, IP) is shown unless asked for, nor sent anywhere.

**What goes out on the network**

| When | To |
|---|---|
| System update | The repositories already configured on the console (pacman, rpm-ostree, Flatpak). |
| ConsoleDeck update | This repository (`github.com`), or the source chosen in its settings. |
| Connection test, on demand | `store.steampowered.com` (DNS and latency), `client-update.steamstatic.com` (throughput, 10 MB at most, nothing kept). |
| Installing a VPN client, on demand | The system's repositories, or NetBird's and Pangolin's releases on GitHub, checked against their checksums. |
| VPN, phone remote, Moonlight | The servers you configure; the remote only answers the local network. |

No analytics, no tracking, no third-party service besides these.

## Safety

- **pacman only runs on Arch and CachyOS**, never on SteamOS nor on a system whose `/usr` is read-only. Commands are run
  without a shell, each part of the update (system, system Flatpaks, user Flatpaks) separately: one failing does not stop the
  others.
- When pacman cannot resolve an update on its own (a conflict), it stops before touching the system; ConsoleDeck says so and
  does not retry in a loop.
- **Nothing during a game**: no check, no installation, no restart, no non-urgent notification (except a friend's message or
  a room ready to join).
- **Phone remote**: a separate server, running as the console's user (not root), answering local addresses only, checking the
  `Host` header and requiring a token for every command. A phone is only accepted while “Pair a phone” is open on the TV, five
  minutes at most; a code pairs a single phone, and five wrong codes lock pairing for a while.
- **What the phone remote does not protect**: its page goes over HTTP, unencrypted. On a public Wi-Fi, one without a password or
  one shared with strangers, someone can read what goes through (the code, the token, the text sent) and use it to drive the
  console until the phone is forgotten. Only turn it on at home; if in doubt, use “Forget the phones”.
- **Rest**: the list of frozen processes and the previous power settings are written to disk **before** acting, and restored on
  wake, when the plugin unloads, or at the next start after a crash.
- **ConsoleDeck updates**: HTTPS only, SHA-256 checked, archive contents inspected, files replaced one by one under a journal,
  back to the previous version if the new one fails to start.
- Internal pages are served on `127.0.0.1` only. Those of the curtain and the compact notifications carry a token drawn each
  time their server starts; the rest page has none and only shows the time and a sentence.

## Troubleshooting

| Symptom | What to do |
|---|---|
| “No supported update engine on …” (technical details) | The system is neither Arch/CachyOS nor rpm-ostree: only Flatpaks are updated. |
| An update stops on a package conflict | Run it once by hand: `sudo pacman -Syu`, then **Check now**. |
| Updates never install | They wait for rest: neither a controller nor the phone remote used for the chosen delay, no game, no download (Steam, GameDeck, ROMDeck, package manager). The panel says what holds them back. |
| “The last install was cut short” | A power cut during an update left pacman's lock behind. **Repair** (Updates page) removes it after a question and checks the packages; by hand, in desktop mode: `sudo rm /var/lib/pacman/db.lck`, then `sudo pacman -Syu`. |
| “The update server isn't up to date” | The first server of the list has not finished updating. Wait for the next try, or choose another one under **Details › Choose the server…**. |
| Steam's “Settings” opens Steam's own page | The application could not be drawn; it comes back the next time ConsoleDeck loads. Decky's log gives the reason. |
| The phone remote does not answer | The phone must be on the same local network (not through a VPN); with a firewall (ufw, firewalld), allow the remote's TCP port (8795 by default). The phone's icon follows the console's address: if the router gives it another one, pair the phone again, or reserve the address in the router. |
| Wake on LAN does not wake a powered-off console | It depends on the BIOS (“Wake on LAN” or “PCIe PME”); from sleep, on the network card and its driver. |
| Moonlight finds no encoder | Sunshine started before the screen was lit; ConsoleDeck restarts it once the screen is on. Otherwise, turn streaming off and on again. |
| The TV stays on during rest | Some screens ignore the signal cut; the screen then stays black. |
| A Steam update broke a page | The notification history says, under “Steam updated”, what the plugins no longer find; a ConsoleDeck update usually follows. |
| Logs | Decky: `journalctl -u plugin_loader`. System updates: `/var/log/consoledeck/`. |

## Known limitations

- The rpm-ostree engine (Bazzite, Fedora Atomic) and SteamOS have not been tried on real hardware; only the pacman path
  (CachyOS) is used daily.
- On SteamOS, ConsoleDeck does not update the system (Steam does); only Flatpaks are updated.
- Only controllers and the phone remote count for rest: playing with keyboard and mouse prevents neither an update nor automatic
  rest.
- The phone remote drives Steam's interface (Big Picture), not a running game: during a game, its D-pad and buttons only act in
  the Steam menu, the quick menu and the Steam pages opened over it.
- A game frozen during rest may be disconnected by an online server or disliked by an anti-cheat: freezing can be turned off in
  the rest settings.
- The order of Quick Access tabs relies on an internal Decky hook; a Steam or Decky update may remove it, and the menu then
  keeps Steam's order.
- “This game's mode” uses the call Decky uses between plugins; if BC-250 Performance changes, the section disappears without
  an error.

## Building from source

Requirements: Node.js 22 and pnpm 9.

```bash
pnpm install --frozen-lockfile
pnpm build          # writes dist/index.js
pnpm typecheck      # optional
```

The plugin is made of `plugin.json`, `package.json`, `main.py`, `py_modules/`, `dist/index.js` and `LICENSE`. To try it by hand,
copy these into `~/homebrew/plugins/ConsoleDeck/` on the console, then reload Decky.

| Folder | Contents |
|---|---|
| `src/` | The interface (TypeScript, React): full-screen pages, Quick Access panel, notification queue. `src/ui/` holds the visual charter and the modules shared by the plugins of the family. |
| `main.py` | The backend's entry point, called by Decky. |
| `py_modules/consoledeck/` | The backend (Python, standard library only): updates, rest, storage, network, phone remote. |
| `py_modules/consoledeck/sounds/BC250 Console/` | The interface sound pack, for Audio Loader. |
| `media/`, `assets/` | Screenshots and logo of this page. |

## License

[MIT](../LICENSE). Part of the code of “This game's volume” is adapted from Guided, under the MIT License, and the interface
bundles a few libraries and icons: see [THIRD_PARTY_NOTICES.md](../THIRD_PARTY_NOTICES.md).
