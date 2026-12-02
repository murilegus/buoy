<p align="center">
  <img src="docs/mascot/hello.svg" width="120" height="120" alt="Bu, the Buoy mascot, waving hello">
</p>

<h1 align="center">Buoy</h1>

<p align="center"><strong>A living pill for the GNOME top bar.</strong></p>

<p align="center">Say it "BOO-ee" (or "boy", if you're British). The mascot is <strong>Bu</strong>, the first half of the name.</p>

<p align="center">
  <a href="https://github.com/murilegus/buoy/actions/workflows/ci.yml"><img src="https://github.com/murilegus/buoy/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <img src="https://img.shields.io/badge/GNOME_Shell-50-4a86cf?logo=gnome&logoColor=white" alt="GNOME Shell 50">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-GPL--2.0-blue" alt="License: GPL-2.0"></a>
  <a href="https://github.com/murilegus/buoy/releases/latest"><img src="https://img.shields.io/github/v/release/murilegus/buoy?label=release" alt="Latest release"></a>
  <img src="https://img.shields.io/badge/extensions.gnome.org-in_review-lightgrey?logo=gnome&logoColor=white" alt="extensions.gnome.org: in review">
</p>

Islands sit still and wait for you to visit. A buoy floats, stays quiet, and lights
up only when something is happening on the water. Buoy turns the centre of your top
bar into exactly that: a small black pill that grows when music plays, a file copies,
a charger connects or a coding agent asks for permission — and shrinks back the
moment it's over. You never open a buoy; there is nothing inside. Glance at it and
you know whether something is up. Come closer, and hover, to read what it is. Click,
and you look at the water under it: a single home panel with what's going on, no
assistant to talk to, no setup. Just a mark on the surface telling you what's
happening underneath.

<p align="center">
  <img src="docs/screenshots/claude-busy@2x.gif" width="200" height="54" alt="The pill while Claude Code works: Bu bobs beside &quot;Claude · buoy, 5 min&quot;">
  &nbsp;&nbsp;
  <img src="docs/screenshots/claude-busy-hover@2x.gif" width="262" height="78" alt="The same pill under the pointer: Bu bigger, &quot;Claude · buoy&quot; and &quot;Running pnpm test&quot;">
</p>

## New in 0.2

Released 28 November 2026; everything in it: [release notes](https://github.com/murilegus/buoy/releases/tag/v0.2).

<p align="center">
  <img src="docs/screenshots/whats-new.png" alt="Buoy 0.2: pills for a meeting about to start, two timers, a terminal command done in 48 s, a VPN on and a print job on page 3; Bu's hello with the time and the weather; a meeting card with Join Google Meet; the Timer tab with its ring; an event's page in the Calendar tab">
</p>

<p align="center">
  <img src="docs/screenshots/greeting.gif" width="600" height="140" alt="Bu waves as his hello types itself in: Good afternoon, Ethan; the time and date; Ho Chi Minh City, 28 °C, partly cloudy, light breeze">
</p>
<p align="center">
  <img src="docs/screenshots/meeting.gif" width="600" height="130" alt="A meeting four minutes away: its card with Join Google Meet comes on its own, then folds into a pill counting down to it">
</p>
<p align="center">
  <img src="docs/screenshots/timer.gif" width="600" height="130" alt="A tea timer in the pill, its ring counting down; under the pointer its card with Pause, +1 min and Stop">
</p>
<p align="center">
  <img src="docs/screenshots/terminal.gif" width="600" height="130" alt="cargo build finished in a Ptyxis tab you are not in: a card with exit 0, 48 s and Go to Tab, then a pill with a check and 48 s">
  <br>
  <img src="docs/screenshots/vpn.gif" width="200" height="50" alt="A flash as the VPN comes on">
</p>

- **Meetings:** five minutes before a calendar event, a card with **Join** (Google Meet,
  Zoom, Teams, Webex, Jitsi). Click an event in the Calendar tab for its page: the place,
  the guests, the description, the reminders.
- **Timers:** the time left as a ring in the pill, Pause, +1 min and Stop, Pomodoro, and a
  Timer tab. Your saved timers are GNOME Clocks' own list.
- **Your phone**, through GSConnect: its battery, its notifications and one-time codes, calls
  with a reply right in the card, and a Phone tab.
- **Quick feedback:** headphones and displays plugged in, the battery and power modes,
  Bluetooth devices, USB drives and webcams, Wi-Fi, a VPN or a network asking you to sign in,
  print jobs, and a command that finished in a Ptyxis tab you are not in.
- **Windows asking for attention** on another workspace stay on the pill until you go there.
- **Privacy dots** for the microphone, the camera and a shared screen; a screen recording
  in the pill with Stop.
- **Claude Code** asks its questions in the pill; **Bu's eyes** or the battery can rest in the idle pill.
- **Bu says hello** when the computer starts or wakes from a long sleep — with the time,
  the weather or an umbrella, holidays like Tết and Mid-Autumn, and your birthday — welcome
  back after a log in, and goodbye when you shut down.
- **A Devices tab** (this computer, wireless and plugged devices) and a redesigned look throughout.

## What's in 0.1

<p align="center">
  <img src="docs/screenshots/overview.png" alt="Buoy's pill: the weather when idle, a track playing, the volume, the hover view with the cover and controls, a Claude Code permission prompt with Deny, Allow and Always, Home with Now playing, the weather and Up next, and the Calendar tab">
</p>

- **In the pill:** music from any player, file copies and browser downloads, volume,
  brightness and Caps Lock, notifications, and your Claude Code sessions — permission
  prompts answered right from the pill.
- **When nothing is going on:** the next event, the weather or the time of day, whichever
  matters most.
- **Home** (click the pill): what you missed, what's running, Now playing, the weather and
  the rest of today; tabs for media, notifications, transfers and the calendar.
- **The top bar:** the app and the system menu on rounded backgrounds that follow your
  wallpaper, and rounded corners on maximized windows.

Everything in it: [release notes](https://github.com/murilegus/buoy/releases/tag/v0.1).

## Requirements

- **GNOME Shell 50** — tested on Ubuntu 26.04. Older or newer Shells are refused by the
  installer (`--force` tries anyway).
- Nothing else to install: Buoy is a plain GNOME Shell extension, with no daemon and no
  background program.

## Install

### From extensions.gnome.org

Buoy has been submitted to [extensions.gnome.org](https://extensions.gnome.org) and is
**waiting for review**. Its page, `extensions.gnome.org/extension/11684/buoy`, opens to
everyone once it is accepted; then it installs from there or from the Extensions app, with
updates from there too. Until then, use one of the ways below.

### With one command

```bash
curl -fsSL https://murilegus.dev/buoy/install.sh | bash
```

It downloads the latest release from GitHub and installs it for your user only — no sudo,
nothing outside `~/.local/share/gnome-shell/extensions` and GNOME's settings. Then **log
out and back in**: GNOME on Wayland loads new extensions at login.

The script is [`install.sh`](install.sh) in this repository; read it first if you like, or
run it with `--help`. A given version: `… | bash -s -- --version 0.1`.

### From a zip

Download `buoy@murilegus.shell-extension.zip` from the
[latest release](https://github.com/murilegus/buoy/releases/latest), then:

```bash
gnome-extensions install --force buoy@murilegus.shell-extension.zip
gnome-extensions enable buoy@murilegus
```

and log out and back in. (`./install.sh --zip buoy@murilegus.shell-extension.zip` does the
same and checks your GNOME version.)

### From source

```bash
git clone https://github.com/murilegus/buoy.git
cd buoy
./install.sh --from-source
```

It builds the zip with `gnome-extensions pack` and installs it. To work on Buoy instead, see
[CONTRIBUTING.md](CONTRIBUTING.md).

## Update

```bash
curl -fsSL https://murilegus.dev/buoy/install.sh | bash -s -- --update
```

It installs the latest release only if it is newer than yours, then asks you to log out and
back in. Bu tells you when a newer release is out, with this command ready to copy. Once
Buoy is on extensions.gnome.org, the Extensions app keeps it up to date — the same
extension, so nothing to reinstall.

## First run

Bu says hello in the pill the first time and walks you through the basics: hover the pill
to read more, click it for Home, scroll on it when idle to flip through what it can show.
After an update, Bu tells you what's new — once.

## Settings

Click the pill, then **⚙** in Home — or run `gnome-extensions prefs buoy@murilegus`.

- **Island** — what the pill shows when nothing is going on, and how it behaves.
- **Modules** — turn each part on or off (music, transfers, notifications, Claude Code…)
  and tune it.
- **Apps** — per-app tweaks: an app's icon, name, priority or what it shows.
- **Panel** — the left and right clusters of the top bar.
- **Windows** — maximized windows under the top bar.
- **About** — the version, Bu, links, and "Support Buoy" when donations are set.

### Claude Code

Buoy shows each Claude Code session in the pill — what it is doing and for how long — and
lets you answer its permission prompts (Deny · Allow · Always) from the pill or the
keyboard.

Turn it on in **Settings → Modules → Claude Code → Show my Claude Code sessions**. That
adds Buoy's hooks to `~/.claude/settings.json` (or `$CLAUDE_CONFIG_DIR/settings.json`),
keeps everything else in the file, and saves the old one as `settings.json.bak`. Turning
it off removes exactly Buoy's hooks. Running sessions pick the change up by themselves.

If Buoy is off or removed, the hooks do nothing and Claude Code carries on as without it.

### Terminal

When a command finishes in a Ptyxis tab you are not in, Buoy shows it in the pill; a click
takes you to the tab. For its exit code and how long it ran, add the line from **Settings →
Modules → Terminal commands → Exit code and time** to `~/.zshrc` or `~/.bashrc`. Buoy never
edits those files. Without the line, zsh on Ubuntu does not tell Ptyxis when a command ends,
so nothing shows.

## Privacy

- **Nothing about you is sent anywhere by Buoy.** No account, no telemetry, no server.
- **A newer version**: installed with `install.sh`, Buoy asks GitHub once a day at most
  whether a newer release is out, so Bu can tell you. The request carries nothing about you
  or your version. Turn it off in Settings → Modules → Greeting. Installed from
  extensions.gnome.org, Buoy asks nothing: GNOME Shell checks for extension updates itself.
- **The weather** comes from GNOME's own weather service (GWeather, the same one as the
  date menu and GNOME Weather).
- **"Use my location"** (on by default, Settings → Island → Weather) asks GNOME's location
  service, Geoclue, for your city when the weather refreshes. Turn it off and pick a city
  to keep your location to yourself. Geoclue only answers when Location Services is on in
  GNOME Settings.
- **Calendars**: Buoy reads your events from GNOME's calendar service (Evolution Data
  Server), the same ones as the date menu. A meeting about to start has its link read there
  too. GNOME fetches online calendars (Google, Microsoft) once an hour; set "Refresh online
  calendars" (Settings → Modules → Calendar) shorter and Buoy asks that service to fetch them
  more often. As GNOME by default.
- **Album covers** are loaded from the address the music player gives, as GNOME's own media
  controls do.
- **The clipboard**: when you copy, Buoy reads it (text, file names or an image thumbnail)
  to show it briefly, and keeps it in the Clipboard tab's history, in memory. Only pinned
  items are written to disk, in `~/.cache/buoy/clipboard` ("Save to disk" changes it). A
  password manager's secret is never read; excluded apps and a paused history keep nothing.
  Turn "Keep a history" and "Show what was copied" off and the clipboard is not read. An
  item goes to your phone only when you press Send to Phone (GSConnect).
- **The network**: Buoy reads what GNOME's Quick Settings already knows (the network's name, the
  VPN's) to show it for a moment when it changes; on a shared screen, without the names.
- **Terminal**: with Buoy's line in your shell's config, each command's exit code, start and
  end time, directory and (zsh) command line are written to one small file per shell in
  `$XDG_RUNTIME_DIR` (memory only, gone at logout). Buoy reads it only when Ptyxis says a
  command finished.
- **Claude Code** talks to Buoy over your session's local D-Bus. The prompt you type is
  never shown, and Buoy keeps no transcript or permission of its own; "Always" writes the
  rule Claude Code suggested into Claude Code's own settings.

## GNOME settings Buoy sets

The first time it runs, Buoy writes a few defaults into GNOME's own settings — **only the
ones you never changed yourself**, and only once:

| Where | Setting | Buoy's value |
|---|---|---|
| Date & Time (top bar clock) | weekday, date, seconds | off |
| | clock format | 24-hour |
| Ubuntu Dock | auto-hide | on |
| | panel mode (edge to edge) | off |
| | icon size | 32 px |
| | position | bottom |
| | show on | primary display only |
| | trash, volumes and devices | hidden |
| GNOME Weather units | temperature, wind speed | °C, km/h |

GNOME Clocks' saved timers are the Timer tab's own list: saving, renaming or deleting one in Buoy
changes it in Clocks too (`org.gnome.clocks timers`), and the other way round.

Change any of them back in GNOME Settings (or in Buoy's settings, which show the same
values). Removing Buoy leaves them as they are; the uninstaller prints the
`gsettings reset` commands for the ones still at Buoy's value.

## Uninstall

```bash
curl -fsSL https://murilegus.dev/buoy/install.sh | bash -s -- --uninstall
```

(or `./install.sh --uninstall` in a clone). It switches Buoy off, removes it and its Claude
Code hooks, and lists the GNOME settings above that are still at Buoy's value with the
command to reset each. Buoy's own settings are kept for a reinstall; add `--purge` to
reset them too.

Installed from extensions.gnome.org? Remove it in the Extensions app — turn off
**Show my Claude Code sessions** first if you use it (left behind, the hooks just do
nothing).

## Troubleshooting

- **Nothing in the top bar after installing** — log out and back in. Then check it is on:
  `gnome-extensions info buoy@murilegus` should say `State: ACTIVE`; if it says
  `DISABLED`, run `gnome-extensions enable buoy@murilegus`. Also check that the Extensions
  app's **Use Extensions** switch is on.
- **"needs GNOME Shell 50"** — `gnome-shell --version` shows yours. Buoy 0.2 is made for 50
  only.
- **Claude Code sessions don't show** — the switch in Settings → Modules → Claude Code says
  what it found: hooks installed, Claude Code not found, or a `settings.json` that is not
  valid JSON (Buoy never writes into a file it cannot read).
- **Something looks wrong** — look for Buoy's lines in GNOME Shell's log and attach them to
  an [issue](https://github.com/murilegus/buoy/issues):

  ```bash
  journalctl -b -o cat /usr/bin/gnome-shell | grep -i buoy
  ```

## Known limits

- **GNOME Shell 50 only.**
- **The pill lives on the primary display.**
- **Installing or updating needs a new login** (GNOME on Wayland loads extensions at login).
- **Downloads** from Chrome and Firefox show their size and speed but no percentage —
  browsers don't tell the desktop how big a download will be. Buoy watches your Downloads
  folder (more folders in Settings → Modules → Transfers).
- **Fn Lock** shows only where the laptop's driver reports it: today Lenovo IdeaPads
  (`ideapad-laptop`, tested on an IdeaPad Slim 3). Caps Lock and Num Lock work everywhere.
- **Calendar colours** are not shown: GNOME's calendar service doesn't pass them on.
- **Coding agents:** Claude Code only, for now.

## Contributing

Bug reports and ideas are welcome in [issues](https://github.com/murilegus/buoy/issues).
To build and change Buoy, see [CONTRIBUTING.md](CONTRIBUTING.md). Security problems:
[SECURITY.md](SECURITY.md). Accessibility: [ACCESSIBILITY.md](ACCESSIBILITY.md). Everyone
taking part follows the [code of conduct](CODE_OF_CONDUCT.md).

Inspired by Dynamic Island, Notchy and Islet. Licensed under [GPL-2.0](LICENSE).
