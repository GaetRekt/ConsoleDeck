# Changelog

[Français](CHANGELOG.md) · **English**

The visible changes of each ConsoleDeck version. Published versions and their archives are on the
[Releases](https://github.com/GaetRekt/ConsoleDeck/releases) page.

## 0.43.1

- **Play together**: in French, its name is now “Jeu à plusieurs” instead of “Jeu à deux”, because SplitDeck brings together two to four players. Notifications, their history and the shortcuts use it; the lines already recorded take the new name and keep their date. Nothing changes in English.

## 0.43.0

- **Update log**: it now tells the truth. An update longer than 30 seconds was recorded as refused, and the page claimed the console had never made one. It now says whether the last one went well, whether one is running, or whether the last one couldn’t start. The restart a long update needs is no longer forgotten. A pass recorded wrongly is read again and corrected once, at the start.
- **Screen saver**: the D-pad ends it too, as the buttons do.
- **Rest**: if ConsoleDeck is updated or reloaded during the rest, the frozen game resumes and the sound comes back every time.
- **Updates at rest**: the installation and the restart wait for a Steam download to finish, and the page says so.
- **ConsoleDeck’s own updates**: a version you left for the previous one no longer comes back by itself; the next one will be installed. A setting changed during a check is no longer lost. The files are written to the disk before the old ones go, in case of a power cut.
- **Storage**: the buttons of the saves are there as soon as the page opens; the list no longer moves down under the focus.
- **Settings**: the title of the left column stays whole at the top; only the lines scroll.
- **Console sounds**: this is the new name of the sound pack, “BC250 Console” in Audio Loader. If you had chosen it, it moves to its new folder by itself and stays chosen; the sounds are the same. Their volume is kept.
- **System**: the section is now called “About this console”. The language, clock and colors of the console’s screen saver follow the current version of the BC250-Console guide.
- **Safety**: a link planted in your folders can no longer make ConsoleDeck write somewhere else. Pangolin’s identifiers and the address of the updates are kept where only the system writes; the ones you had are carried over.

## 0.42.4

- **Steam’s notifications**: in French, the console says “Manette connectée” and “Manette déconnectée”, as everywhere else, instead of “Contrôleur”. Other languages keep Steam’s words.
- **Notifications › Place and style**: the preview shows the new bubble of the BC250 Nova 3.0.8 theme. The “Darker” style is now called “Translucent”: the page or the game shows a little through it.

## 0.42.3

- **Interface sounds**: the console’s pack is redone. The high beeps, which recalled a telephone's keys, give way to low, short and soft sounds, like a finger on wood. A pack already installed updates itself.
- **Columns**: the name at the head of a column stays one word when it can fit.

## 0.42.2

- **Notifications › Recent**: the updates DeckyHub announces take one line, in the console's language (“4 plugins to update” and their names), instead of one “Updates available” line per announcement. It leaves once those plugins are up to date. A game's pictures changed with SteamGridDB make one line per game, “Game artwork changed”. Lines already kept are read the same way.
- **Settings**: without a theme and with the largest text, the French title “Paramètres” stays one word in the left column.

## 0.42.1

- **Rest**: during the rest, ConsoleDeck checks whether a game starts every 5 seconds, outside its main loop, instead of reading the list of every program each second. The rest uses far less processor time; a key or the controller still ends it within the second.

## 0.42.0

- **Console settings**: the left column scrolls as the page does. The line in focus stays above the “Sections · A · B” legend, down to “Home and friends”; going back up, the first line brings the “Settings” title back. The same fix applies to the other column pages that use the same kit.
- **Audio › Output**: the choices carry the output's name, as the status line under them does: “TV (HDMI)”, “Remote control box (USB)”, “USB headset or speaker”, “Headphone socket”. Before, they showed the sound card's own name (“HD-Audio Generic”). Two outputs with the same name keep Steam's name after it.
- **VPN**: each connection writes its name once, with its state spelled out under it (“Off”, “Connected”, “Account login needed”). The first button says what A does, “Connect” or “Disconnect”. “At start-up” and “Cut during a game” are buttons with a switch. “At start-up” already on is no longer grayed out while the NetBird account waits to be linked: it can be turned off.
- **Rest**: a rest ended from its page, the phone or a tool no longer starts again by itself a few seconds later. After a wake, the automatic rest waits the set number of minutes again.
- **Launch curtain**: the “Curtain when a game starts” switch is at the top of its settings page, and has the focus when the curtain is off. The page no longer sends you to another panel.

## 0.41.4

- **Settings**: a Storage notification, opened while Settings shows another section, keeps Storage on screen. Before, Storage showed for a moment, then the previous section came back; the Storage line now takes the focus in the left column.

## 0.41.3

- **Save copies**: a copy stops if a game starts while it is getting ready, for example the game just installed. Nothing is written, the last copy stays the previous one, and the copy runs again after the game. A copy already writing goes on to the end, so a copy is never left half done.
- The console responds during an update: the phone, waking from rest and the panel no longer wait for the system's status to be read. Two update starts at the same moment launch only one.
- **Settings**: a Storage notification now opens Storage when Settings is already open on another section.

## 0.41.2

- Quick Access menu, Updates section: after “Check now”, “Up to date” is no longer said twice in a row; the version is still written below it. Two A presses at the same moment start only one check or one installation.
- Steam in English: American spelling in every text (“color”, “center”, “gray”) and a clearer line under a palette color's preview (“A to keep it; nothing changes until then”). Nothing changes in French.

## 0.41.1

- Steam in English: more natural sentences across the panel (Moonlight, disk upkeep, server choice, VPN refusals, save copies, the phone's page). The “Freeze the game during rest” switch has the same name everywhere it is quoted, and English quotation marks replace « » in English text.
- Collapsible sections say “Expand” and “Collapse”. Nothing changes in French.

## 0.41.0

- **Restore a save**: before a copy goes back in place, the console first keeps the current saves, in a folder of their own
  beside the copies. If they can't be kept, nothing is restored and the page says so. The kept saves appear under their game
  on the same page (“Kept before a restore, …”), so a restore made by mistake is undone in the same place. The question
  before the restore says so.
- **Switch-off after a long rest** and **return to sleep after the upkeep**: when the system refuses them (a program holds
  them), a notification says so, with the program's name when it is known, and opens Power. The console stays on and no
  longer acts as if it had switched off.
- **Appearance › Notifications › Style**: “Glass, no blur” is now called “Darker”. Its help no longer promises the game seen
  through it: Steam draws its notifications on an opaque background. The preview shows it on that background. A choice
  already made is kept.
- **“Check now” keeps the selection** in the Quick Access menu (Updates section): the button no longer greys out while the
  check runs. A second A during the check starts nothing more; the status line shows “Checking…”. The same for “Install” and
  “Back to”.
- The system's certificates are read once for all update requests, instead of once per request.

## 0.40.0

- **Updates through Decky** (store, DeckyHub, archive): the console's state, the logs, the VPN settings, Pangolin's credentials and the notification history are kept. An update started from ConsoleDeck also leaves the boot menu delay and the number of snapshots as they are.
- **End of rest**: if the TV doesn't get a picture back, the console asks for the signal again every 5 seconds, six times.
- **Restart**: when a program prevents the restart, it stays scheduled and “Restart” says so. The console tries again a quarter of an hour later.
- **Quick Access menu**: “Test the connection” and “Check the connection again” keep the selection while they test.
- **Updates › Details**: the option is now called “Switch servers when one is out of date”.
- A slow Catalog download counts as a transfer: no system update and no restart meanwhile.
- Decky's updates no longer stay hidden for the whole session when the first read fails at startup.
- **Notifications**: the compact view names the place (“Catalog”, “Videos & live”), as the history does. Turning off “Quiet hours” or “Do not disturb during a game” shows what was waiting at once; sound trials in a row no longer pile up.
- **Quiet hours**: the text says that errors also wait for quiet hours to end.
- **Settings**: the controllers' charge follows them being plugged in, and a console that doesn't answer is reported instead of leaving a switch stuck.
- **This game's volume**: a held slider applies its steps in order and ends on the right value.
- Sunshine's log is no longer read every minute once the encoder is found.

## 0.39.0

- **Steam's main menu**: the doors to games come together right after the library. Discover comes first, then Catalog and Consoles, then the Steam Store and Stores. “Friends & Chat” becomes “Friends”: NovaHome's friends page when it is there, Steam's otherwise. “Media” becomes “Captures”, even without the theme.
- **Updates**: when a cut-short install left its lock behind, “Repair” removes it after a question, checks the packages, then offers the update. The button only shows up in that case.
- **Updates**: “The update server isn't up to date” replaces “The system couldn't be checked” when the first server hasn't finished updating. Under “Details”: each list's server, the choice of another one and, as an option, the automatic choice of the healthiest. The previous list is kept.
- **System › About**: “Console name”, the name other devices on the network see, can be changed without a restart.

## 0.38.1

- **Controllers**: the page says that a wireless controller connects through its USB receiver. Only Bluetooth needs an adapter.
- **Notifications**: a “Videos & live” line opens the film, the channel or the video it is about, instead of the application's home (with MediaDeck 0.42.0). Coming back with B, the line is selected again.
- Updates announced by another plugin are filed under “Updates”.
- In English, the rest settings read more clearly.

## 0.38.0

- **Restart**: an update that needs a restart no longer asks for one once the console has restarted, for whatever reason.
- **Updates**: the page says in one sentence what is left to do, with a single button; the rest is under “Details”. When only one application is waiting, it is named. The end-of-install notification says the same as the page.
- **Checks**: when one fails, the console tries again after 10 minutes, then 30, then every hour until it works.
- **Controller drivers**: those of the running system are checked at start. A missing driver is mentioned on the page, and holds the restart back only when the console uses it.
- **Unexpected shutdown**: the technical details keep the temperature, the reason given by the processor and the end of the log.
- **Notifications**: one line per plugin for its new versions, and “In the history only” when nothing was shown on screen.

## 0.37.1

- **Rest screen**: the time is drawn like the screen saver's, larger and easier to read, and just as dim.
- **Storage**: the French label of A on a game of the list now matches the rest of the console (“Page du jeu”). Nothing changes in
  English.

## 0.37.0

A sturdiness release: nothing new to set.

- **Phone remote, always there**: a device on the network, even one never paired, could freeze the phone's page until the remote
  was turned off. The remote now limits what one device can ask of it, and a server that stops answering is started again on its
  own.
- **Phone remote in the menus**: the D-pad and A now walk the Steam menu and the Quick Access menu. After a game played with a
  mouse, the first press shows where the selection is instead of doing nothing.
- **During a game**, the phone's D-pad and buttons no longer act on the Steam page hidden behind it: the phone says to open the
  Steam menu or the quick menu first. A held arrow stops as soon as the finger is up.
- **Someone at the phone counts as someone at the console**: no install and no restart begins while the remote is in use.
- **Waking up**: the frozen game and the sound come back without waiting for the TV's picture. A rest asked during a wake no
  longer leaves the sound cut.
- **Updates**: an install cut short by a power failure blocked the next ones without a word. The page now says so and gives the
  two commands to run; the disk upkeep and the scheduled power-off are no longer held back.
- **Uninstalling**: the boot menu's delay, the number of snapshots kept and the masked service go back to what they were.
- Time spent asleep, or a clock set right, no longer counts as time with nobody there; the plugin stops faster.

## 0.36.0

- **Phone remote, fixed**: when Steam's screen saver was showing, “Play” and “Put to rest” closed it and did nothing more, while
  the phone said “Launch asked”. The console now wakes up, then launches the game or goes to rest. A single key still only wakes
  it, as before. The console's own screen saver, which ConsoleDeck did not see, is recognised: the remote, a call or an invitation
  close it too.
- **A refusal can be read on the phone**: a game already running, a game gone from the library, Steam not answering… one sentence
  says why nothing happened.
- **What the console is doing**: the page shows the running game, with “Quit game” (the phone asks first and reminds you that
  unsaved progress is lost), and Steam's and GameDeck's downloads with how far they are. During a game, nothing is read in a loop.
- **The phone stays paired** after a restart, and the page can be added to the home screen with its icon. It is forgotten after
  30 days without use, with “Forget the phones”, or when the remote is turned off. The console only keeps a fingerprint of each
  phone.
- **Safer pairing**: a phone is only accepted while “Pair a phone” is open on the TV, five minutes at most, and each code works
  once. Phones paired before this version need to be paired again. The screen and the README say what the page, which is not
  encrypted, does not protect.
- **Type on the console**: a line typed on the phone goes into the text field open on the screen (200 characters at most). Never
  during a game nor into a password field; the text is neither kept nor logged.
- **Display**: a way to Steam's game recording. On a BC-250, a sentence warns that the processor does the work, as there is no
  usable hardware video encoder.

## 0.35.0

- **The console's lists and sliders on every full-screen page**: a setting with more than four values (“After”,
  “Maintenance hour”, “Check every”, screen saver delay, resolution, sound output…) opens as a list: A opens it on the
  current value, A picks one and closes it, B closes it without changing anything. Up to four values, they are the
  console's buttons side by side, the focus landing on the current one. The sliders (volume, picture size, strength,
  interface sounds) are the same as in every console application, with Steam's tick at each step. The Quick Access menu
  keeps Steam's own lists.
- Repository page: the Waypoints palette's colours are named as on screen (sky blue, soft green, mauve, chalk white,
  “Background”).

## 0.34.0

- **Invitations at night**: during the quiet hours, an invitation to play no longer lights the screen or rings. It waits for
  the morning, already in the history. A call keeps its ringtone and wakes the screen at any hour.
- **Sounds**: the Audio page lets you listen to a message (a friend's message, the same sound as Steam's); there is no longer
  a “Listen” button for information, which makes no sound. The console's notification sounds are set to the same loudness
  (−22 LUFS), so the message is no longer quieter than the others. An achievement's sound stays silent during the quiet
  hours, the Rest and a trial.
- **Steam's logs** in Storage: how much room they take, including Steam's interface log, which Steam never trims. “Empty”
  asks first and doesn't touch games, settings or saves.
- **Disk nearly full**: the alert also counts in gigabytes. A disk is “nearly full” under 10 % and 60 GB free (then 5 % and
  30 GB, 2 % and 10 GB), or under 10 GB whatever its size; a big disk with 250 GB free is no longer flagged every day.
- **Less backstage**: on a console in French, another plugin's notification written in English goes to the history only;
  Decky Toolkit's pairing request is said in the console's language. After a Steam update, the line says what works without
  counting the theme's anchors or naming Steam's internals. The plugins' memory is no longer a notification: a line in the
  history, in plain words.
- **Trials**: a trial can ask for the real wake of an invitation (screen back on, Rest ended) while leaving nothing in the
  history or in Steam's notifications.
- Appearance and notifications without jargon (shared kit 4.1): “Background” instead of “Ink”, named colours, the “Dark”
  notification style; pills at 16 px. Logo in Waypoints colours.

## 0.33.1

- **A system update that needs a restart**: a new kernel no longer installs on its own at rest when the console can't
  restart right after (“Restart at rest” off, notifications kept in Steam, a Steam update waiting, a restart put off). It
  waits, and the Updates page says so: “System update ready · restart needed”, with the reason. The other updates install
  as usual without it.
- “Install and restart” installs everything, the kernel included, then starts the restart countdown (any button puts it
  off). “Install now” installs the rest and leaves the kernel waiting.
- After a kernel is installed, ConsoleDeck checks that the drivers built for it (DKMS: Xbox and wired controllers) are
  ready. If one is missing, the page names it and the console doesn't restart on its own.

## 0.33.0

- **Invitations to play**: a reminder of the same invitation replaces the first one instead of adding another: one line in
  the history, one entry in Steam's notifications. A notification's subtitle ("Quick Access menu, Notifications: open the
  invitation") shows as its second line.
- While an invitation waits or a call rings, the screen saver doesn't come back over it (fifteen minutes at most). An
  invitation that arrives during the screen saver dismisses it and only shows once the screen is back, as during Rest.
- In the notification history, A on an invitation opens it, like A on its notification ("A Open"). A line from a plugin
  that was uninstalled or turned off no longer leads to an empty page.
- On its own, ConsoleDeck no longer mentions plugins that aren't there: "Non-Steam achievements" only appears with the
  Catalog, the sentences about notifications and the remote name only the places installed, and a missing theme loader is
  simply stated.
- The web remote and the Rest clock take the colours of the chosen palette; the Quick Access panel carries the settings'
  hue, like ConsoleDeck's pages.
- Shared kit 4.0.1: in Appearance, ◀ ▶ previews a hue without changing it, A saves it, B restores the previous one;
  intensity moves to Y.

## 0.32.0

- **Palettes of your choice**: Appearance offers six palettes, the same in every application of the console. The default
  becomes **Waypoints**, one hue per place (amber at home, Rigel blue in the stores, brick in videos, lichen with friends,
  heather in consoles, chalk in settings) on a graphite ink, with no glow at all. The others: Lamplight, Chalk, Slate,
  Mint 2026 (the former mint, without its glow) and Custom.
- The focus on a card shows the palette at once, A chooses it, B gives back the previous one, Y opens it full screen. In
  Waypoints and Chalk, each place's hue is set with the D-pad (◀ ▶), its intensity with A, X resets it. Ink, density, text
  size and reduced motion are in the same section.
- The choice applies to the whole console, with or without the BC250 Nova theme, and ConsoleDeck keeps a copy that comes
  back if Steam loses its local data. The text size and reduced motion chosen before are taken over once; Steam's
  « Reduce motion » still follows.
- Without a theme loader installed, the page simply says so (no more « isn't responding » warning) and the colours can still
  be set.
- The launch curtain, the compact notification and the web remote take the palette's colours (amber on
  graphite by default); the « Mint » notification style is called « Accent ».
- Shared kit 4.0.

## 0.31.1

- Repository screenshots updated (Display, Audio, Appearance, notification settings, without a theme).

## 0.31.0

- The charter's buttons throughout the pages: an outline at rest, filled with the accent when focused, fine without a theme (Appearance, Notifications, Tabs and shortcuts, VPN, curtain, keep this resolution, confirmation questions). No more grey Steam buttons.
- One switch row: « Reduced motion », the notification settings and every switch of the pages share the same row; the whole row takes the focus.
- The open section of the rail is marked by an accent bar on its left, never like the focus.
- One width for settings pages (1100 px).
- Shared kit 3.10.

## 0.30.10

- **Steam updates told to the player**: when a new version of Steam is downloaded, the Updates page says so (“It will
  install the next time Steam restarts: choose the moment”) and offers “Restart Steam now”. Before restarting, the console
  reads the notifications kept in Steam and warns about those that will be cleared. Until then, neither Steam nor the
  console restarts on its own, not even after a system update.
- **Alert after a Steam update**: if the console's plugins no longer find a piece of Steam, or the theme loses too many of
  its anchors (compared with the first check and with the whole), a notification says so and the Updates page keeps the
  line until a later check finds everything.
- **Steam that should restart**: when its interface's memory stays too high and the restart at rest waits (notifications
  kept, a Steam update waiting), the Updates page says so, and a notification tells it once.
- **Calls and invitations**: a call or an invitation to play wakes the screen (the Rest ends, Steam's screen saver closes),
  as a person in front of the console would; an invitation waits for the end of the quiet hours.
- **Other plugins' trials**: Rooms, Consoles and Play together have their own trial mark too; their trial notes are
  neither shown nor kept.
- System: the plugins' swap is followed over a day. Storage no longer reads the save copies again when they are less than
  two minutes old. “Reading…” becomes “Loading…”.

## 0.30.9

- Repository screenshots updated.

## 0.30.8

- **Steam updates watched**: while a new Steam version waits to be applied, ConsoleDeck no longer restarts Steam at rest.
  After each change of version, it checks what the console's plugins find in the new interface and whether the theme still
  applies, and writes it in the history (“Steam updated”), without a notification.
- **Steam's notifications kept**: a restart decided by the console (Steam restarted at rest, the restart after a system update)
  waits until no notification is kept in Steam any more, since it would clear them. The Updates page says why it waits; the
  “Restart to finish the update” button still works.
- **Unexpected shutdown shown on screen**: after a power cut or a crash, the notification shows once, when you reach the home
  screen, not only in the history.
- **The console’s screensaver**: it gets Steam's language and clock format (12 or 24 h).
- **Settings**: a section still reading its information shows “Reading…” instead of an empty pane; Storage keeps its last
  reading for two minutes and reads nothing when you only pass over it; every switch of the hub has the shared look; the
  Updates page no longer names the distribution first.
- History: a repeated line says its day (“3 times · last yesterday 6:34 PM”); “Held” becomes “Shown later”; the lines of Rooms, Consoles and Play together open their page.
- Rest writes the time as the screensaver does (“03:36”). Speakers: “Center” in American English. Connection test:
  “Steam Store”.

## 0.30.7

- **Display in plain words**: Settings › Display reads "TV · 49-inch · 1080p" instead of the raw name the display gives;
  that name and the picture size are under "Technical details". The System section reads "Linux"; the distribution,
  snapshots and boot menu are under "Technical details" too.
- **History without stale lines**: "Console restarted" replaces the end of the update it concludes, and "Restarting in
  10 s" goes away once the console has restarted. Games whose save folder is unknown are named, and the line goes away
  once the problem is solved. The nearly-full-disk line follows the free space: the same
  percentage as the Storage badge, with no new notification. No more pointers
  to a screen that does not exist.
- **Unexpected shutdown**: after a power cut or a crash, the history says so once ("The console turned off without warning
  at 20:14").
- The switches of the Appearance and Notifications pages use the shared look of the console's plugins.
- **Room ready shown in game**: room notifications from multiplayer plugins show over a game, like messages.
- **Other plugins' trials**: during a GameDeck or MediaDeck trial, their trial notifications (saves copied, achievements)
  are neither spoken nor kept.
- English text rewritten throughout the hub, with American spelling; a few French sentences made clearer.

## 0.30.6

- **Repository page redone**: logo, short presentation, screenshots, compatibility, installation (from a URL or a zip file), defaults, privacy (what is kept, what goes out on the network), troubleshooting and building from source, in French and English. The changelog is rewritten for users.
- **Cleaner code**, with no change in behavior: functions no longer used removed, small backend helpers gathered into one module, comments rewritten as technical explanations.
- ConsoleDeck updates: in the source form, the account field now reads « Compte » in French.

## 0.30.5

- **HDMI mute respected**: while the output is muted, changing the volume no longer lifts the mute, not even for a moment.
- **Shorter history**: one line per subject however far apart two notifications are; the newest replaces the others and shows
  their count.
- **New version offers** without a number in the title (« Consoles: new version available »); the line goes once that version
  is installed.
- **Other plugins' errors** said in plain words, in the console's language; Decky Ludusavi's are filed under « Saves ».
- **A declined game update**: the Catalogue no longer offers it, and a line in Notifications › Settings brings the offer back.

## 0.30.4

- HDMI mute kept while the D-pad is held on the volume slider.
- No address of the console (card, MAC, IP) in Settings any more; Wake on LAN is described in words.
- A single notification per cycle of system updates; the daily reminder, the installation and its end go to the history.
- « Settings » in Steam's main menu: the way into the application is more robust.

## 0.30.3

- The volume slider is a stop of the navigation: the D-pad no longer skips over it to reach the search.
- A section no longer takes the focus by itself when it finishes loading.

## 0.30.2

- **A single « Settings » door**: the entry of Steam's main menu opens the application; if it cannot be drawn, Steam's own page
  opens instead. « Steam's advanced settings » sits at the top of the sidebar.
- Sections get short names: Display, Audio, Controllers, Power.
- Sliders are set with the D-pad without leaving their row; A enters the first row of the open section.
- Controllers: a controller created by software is shown as « Virtual »; without Bluetooth, the page suggests plugging a
  controller in over USB.
- Local network addresses are only shown on demand.

## 0.30.1

- The TV is named by its own name; HDR is said « on » only when the TV receives it; the TV's 16:9 sizes come first.
- System sleep, time zone and Decky's version are read correctly with Steam's new client.
- Bluetooth: a stopped service is reported at once, without waiting.

## 0.30.0

- **New Settings application**: a sidebar of sections instead of a grid of tiles — Display, Audio, Controllers, Connections,
  Power, Storage, Updates, System, Notifications, Appearance, Quick access.
- Resolution chosen among Steam's modes, with an automatic return to the previous mode after 15 s without confirmation (never
  during a game).
- Volume, mute and output; controllers and their batteries with « Identify »; Bluetooth state.
- Screen saver delay, system sleep, Steam update check, an « About » page.
- Every Steam setting written is read back; if it was not kept, the page says so.

## 0.29

- **Quiet hours** (23:00 – 08:00 by default): nothing non-urgent during the night, everything is shown afterwards.
- The history removes lines that are no longer true by itself (a version already installed, a plugin that loaded after all).
- A notification says what it is about (« Updates », « Saves », « Storage ») rather than the plugin's name.
- A received message sounds like a Steam message; never an achievement sound without a visible notification.
- A single slider for the volume of interface sounds.
- System: the memory used by plugins, with an alert above 4 GB.
- Moonlight: « Ready » only once Sunshine has found an encoder; it is restarted once the screen is lit.

## 0.28

- **Quick Access menu in the charter, even without a theme**: mint focus, sentence-case titles, 16 px text.
- Notifications from Decky and other plugins go through the console's queue: held during a game, in the console's language,
  without a duplicate in Steam's tray.
- Library check: a problematic shortcut is hidden in Steam, never deleted; tools chosen by the user stay visible.
- Achievements of GameDeck games: a single sound per achievement.
- The plugin stops faster, always within a bound.
- Moonlight: the page tells where to type the PIN, on screen only.

## 0.27

- **Support for Steam's new client and Decky 4**: everything that touches Steam's internals goes through a single module that
  knows both clients.
- **Streaming to Moonlight**: Sunshine starts with the console; the switch shows its service's real state.
- **This game's volume**: the running game's own sound, 0 to 150 %, kept for that game.
- « Restart to finish the update » asks for confirmation.
- Optional fallback for interface sounds and the theme when Audio Loader or CSS Loader no longer apply them.

## 0.26

- **More reliable saves**: « no game yet » only when nothing is found, emulated Steam clients' folders included.
- **Restore a save** from a dated copy, with confirmation.
- Uninstall a GameDeck game from Storage after seeing the state of its saves.
- **Restart Steam at rest** when its interface uses too much memory (can be turned off).
- Sound and notification trials leave nothing in Steam's tray.

## 0.25

- Without a theme, the accent is the console's mint on ink, never Steam's blue.
- Tabbed pages follow the charter even without a theme.

## 0.24

- Every percentage in French uses the narrow no-break space (« 95 % utilisés »).
- Appearance says exactly which pages follow the text size and reduced motion.

## 0.23

- **Saves copied at rest** with Ludusavi, and their state in Storage.
- Sound page: the output, what the TV plays, sound plugins under clear names.
- An error no longer sounds like a success.
- A single B gesture to go back, everywhere.
- Decky Ludusavi's notifications in French.

## 0.22

- Settings carry the console's emblem and its interface sound pack for Audio Loader (Sound › Console sounds).
- A notification offering an action sounds again.
- French texts in the console's register.

## 0.21

- **Disk upkeep**: Btrfs balance at rest when a disk's reserve gets too low.
- **Boot and snapshots**: number of snapper snapshots kept, Limine boot menu delay.
- Automatic rest on by default, never during a game or a video.
- More careful restart at rest (never right after a plugin install or during a remote session).
- BC-250 Performance's « Rest » profile is applied during rest.

## 0.20

- **Rest**: TV signal cut, black page with the time; an update restart is announced a minute ahead.
- **Text size** and **Reduced motion** for the whole console.
- **Caches of missing games** and **Library check** in Storage.
- Sound page; a single Updates page; clearer achievements.

## 0.19

- **Console settings**: a grid of full-screen pages (Connections, Power and rest, Updates, Home and friends).
- The Quick Access panel opens on Settings, Notifications and Storage.
- A single Notifications page: history and settings.

## 0.18

- Full-screen notification history and Storage page.
- Tidier Quick Access panel; compact notifications above the button legend.

## 0.17

- The phone remote and portal run as the console's user, no longer as root.

## 0.16

- **One notification queue for the whole console**, and « Do not disturb during a game » for every plugin.
- **One address for the phone**: the remote also lists what other plugins offer.

## 0.15

- **This game's mode**: a BC-250 Performance profile per game.
- « Sleep » hidden in Steam's power menu while sleep is prevented.
- Clearer update log.

## 0.14

- **Prevent sleep** for consoles that do not come back from S3 sleep.
- **Full rest**: game frozen, lower power, power-off after a long rest.
- **Make room**: rarely played games, largest first.
- Improved phone remote; compact notifications.

## 0.13

- **Launch curtain** and its placement editor, with the controller.

## 0.12

- **Phone remote**, **rest mode**, Health, Storage, Connection test and Speaker test cards.
- **VPN page**: WireGuard, OpenVPN, NetBird, Pangolin.

## 0.11

- Quick Access tabs in the order you choose; a « Shortcuts » tab to pinned plugins.
- Richer achievements; « Do not disturb during a game »; accessibility settings.

## 0.10

- The console's accent color is chosen with the controller.
- Quick Access tabs stay correct after a hot update, DeckyHub included.

## 0.9

- Never again an update, restart or sleep over a film, a call or a download.
- The package cache no longer grows without end on Arch and CachyOS.

## 0.8

- CachyOS without `pacman-contrib`; Bazzite support (rpm-ostree); SteamOS limited to Flatpaks.
- The current choice no longer looks like the focus.

## 0.7

- **ConsoleDeck updates itself** from its published versions, with checksum verification.
- Full-screen page titles no longer slide under Steam's bar.

## 0.6

- Full-screen **Appearance** page: position, size and style of notifications, with a preview; notification sounds.

## 0.5

- Console charter, full-screen log, notifications with ConsoleDeck's icon, its own Quick Access tab.

## 0.4

- Nothing automatic after installation: each automation is turned on separately.
- Detected system, user Flatpaks, update steps run separately and without a shell.
- No cost during a game; only controllers count to tell whether someone is playing.
- Times shown like Steam's clock.

## 0.3

- French or English following Steam's language.
- Back to the right plugin when leaving a panel with B.

## 0.2

- Maintenance during sleep with bc250-sleep; wake detected from the system clocks.

## 0.1

- First version: system and Flatpak updates at rest, restart at rest, maintenance during sleep, Wake on LAN.
