# Stomp Control

[![CI](https://github.com/cardinal252/stomp-control/actions/workflows/ci.yml/badge.svg)](https://github.com/cardinal252/stomp-control/actions/workflows/ci.yml)
[![Coverage and E2E](https://github.com/cardinal252/stomp-control/actions/workflows/coverage.yml/badge.svg)](https://github.com/cardinal252/stomp-control/actions/workflows/coverage.yml)
[![UI line coverage](https://img.shields.io/endpoint?url=https://raw.githubusercontent.com/cardinal252/stomp-control/badges/ui-lines.json)](https://github.com/cardinal252/stomp-control/actions/workflows/coverage.yml)
[![UI branch coverage](https://img.shields.io/endpoint?url=https://raw.githubusercontent.com/cardinal252/stomp-control/badges/ui-branches.json)](https://github.com/cardinal252/stomp-control/actions/workflows/coverage.yml)
[![Rust line coverage](https://img.shields.io/endpoint?url=https://raw.githubusercontent.com/cardinal252/stomp-control/badges/rust-lines.json)](https://github.com/cardinal252/stomp-control/actions/workflows/coverage.yml)

An open, cross-platform, unofficial companion app for the StompStation PRO pedal (an alternative to VoidX-Control).
Targets: macOS, Windows, Linux, iPhone, iPad and Android (see [platform status](docs/guide/limits.md#platforms)). See [PLAN.md](PLAN.md) for the original plan and
[docs/protocol.md](docs/protocol.md) for the wire protocol (most of it checked on a real pedal; what is not is marked there).

## Install

Download the latest build from the [Releases page](https://github.com/cardinal252/stomp-control/releases/latest)
and pick the file for your system:

| System | File |
|---|---|
| macOS (Apple silicon and Intel) | `…_universal.dmg`: open it and drag the app to Applications |
| Windows | `…_x64-setup.exe` (installer) or `…_x64_en-US.msi` |
| Linux (Debian/Ubuntu) | `…_amd64.deb` or `…_arm64.deb` |
| Linux (Fedora/RHEL) | `….x86_64.rpm` or `….aarch64.rpm` |
| Linux (any distro) | `…_amd64.AppImage` or `…_aarch64.AppImage`: `chmod +x` it and run it |
| Android | `…-android.apk`: allow installs from your browser or file manager when Android asks |
| iPhone and iPad (iOS 15 or later) | From the [App Store](https://apps.apple.com/app/stomp-control/id6843680537), free; it can be a version or two behind |

The desktop builds may not be code-signed. If macOS says the app can't be
opened, right-click it and choose **Open**; on Windows, choose **More info → Run anyway** in SmartScreen.

## Connect your pedal

1. Quit VoidX-Control first if it is talking to the pedal; the pedal accepts one connection at a time.
2. Connect over **USB** (desktop only), **Bluetooth** (the app asks for Bluetooth permission the first time) or **Wi-Fi**
   (Android has Wi-Fi and Bluetooth, no USB; for Wi-Fi, the pedal and your computer, iPad or phone must be on the same network; the app finds the pedal automatically, or you can
   type its address as `host:port`, which the app remembers. iPadOS asks for Local Network permission the first time).
   There is also a built-in **demo** that needs no pedal.
3. Editing starts unlocked; the padlock in the bottom bar locks it again. Over USB, Bluetooth or Wi-Fi the app only sends the
   writes listed in [Known limits](docs/guide/limits.md). See [Development](docs/development.md#writing-parameters-safety-rules).

![Connect screen: USB, Bluetooth, Wi-Fi or the demo](docs/screenshots/connect.png)

This is the browser build, which only offers the demo; the desktop apps enable USB, Bluetooth and Wi-Fi, the iPhone, iPad and Android apps Bluetooth and Wi-Fi, and all of them list any pedal they find.

Building from source, running the tests and the command-line tool are covered in [docs/development.md](docs/development.md).

## New in 1.0.12

- **The MIDI bridge keeps working in Live mode:** a footswitch still switches its block and an expression pedal still moves its parameter while Live locks the screen ([guide](docs/guide/live-and-tuner.md)). Tested with the simulator only, not yet with a real controller and a pedal.
- **VxAmp has its own faceplate** (firmware 2.5.3): a tone-match head with the loaded match's name on its screen ([guide](docs/guide/editing.md)). Tried in a desktop browser only, not on a pedal or with a real tone match loaded.

## New in 1.0.11

- **Live follows the pedal:** a block switched on the pedal now shows in Live's Stomp view, and in the grid and Faces views afterwards ([guide](docs/guide/live-and-tuner.md)). Tried on a real pedal over USB only.
- **MIDI bridge: one press for the amp and its EQs** (with *Development features* on): several effect templates can share a footswitch, in Live mode too ([guide](docs/guide/settings-midi.md)). Tried on a pedal over USB by a test program, not yet from the app or with a real controller.
- **Faces view:** the open panel follows the block in the middle of the strip. Tried in an iPad simulator only.
- **Captures and IRs: Move** reorders the pedal's lists without dragging, on iPad and phones too ([guide](docs/guide/models-irs.md)). Its requests were tried on a pedal over USB on the amp, drive and IR lists.
- **VxAmp can be added to the chain** on a pedal that has it (firmware 2.5.3). Tried on a pedal over USB by a test program, with no VxAmp model loaded.

## New in 1.0.10

- **MIDI bridge on Android**, with USB and Bluetooth MIDI controllers; a Bluetooth one reconnects by itself while the app is open ([guide](docs/guide/settings-midi.md)). Tried on emulators only.
- **TONE3000 sign-in on iPad, iPhone and Android** ([guide](docs/guide/models-irs.md)). Tried in simulators and emulators against a stand-in for TONE3000 only.
- **Bluetooth MIDI controllers on Windows:** pair one in Windows' Bluetooth settings and the bridge lists it. MIDI inputs may have other names than before, so check which are ticked. Not yet tried on Windows.
- **Library > Presets:** tick some or all presets to export or delete them together, and move a preset without dragging ([guide](docs/guide/presets-library.md)). Deleting several at once has not been tried on a real pedal.
- **Library > Snapshots: Delete all…** empties the list, and restoring a backup says what to do next.
- **Android asks for a faster Bluetooth connection** to the pedal. Not yet timed on a real phone.

## New in 1.0.9

- **Faceplate knobs stay on the plate:** on an iPhone or in a narrow window, the Delay and Reverb show their display above the knobs instead of losing the right-hand ones off the edge, and the Rotary's knobs no longer hang over its side. Checked in iPhone and iPad simulators, not on a real one.
- **MIDI bridge: recall effect templates** (with *Development features* on): a CC, note or program change recalls a saved effect template onto a block ([guide](docs/guide/settings-midi.md)). In Live mode it works with the simulator only. Not yet tried with a real controller or on a pedal.

## New in 1.0.8

- **Input panel:** click the **IN** tile for each input's gain beside its level ([guide](docs/guide/editing.md#input-gain)). The PRO's gains were tried on a pedal over USB, not from the panel itself.
- **MIDI bridge: Toggle:** each press of a footswitch flips a parameter, or several together, between two settings ([guide](docs/guide/settings-midi.md)). Not yet tried with a real controller.
- **MIDI bridge: change the amp by CC:** one CC chooses the amp's capture within the preset: values 1 to 60 for the slot, 61 for the next, 62 for the previous, in Live mode too ([guide](docs/guide/settings-midi.md)). Not yet tried with a real controller or on a pedal.
- **MIDI bridge percentages follow the knob's own curve.** Check rules you have already set: on curved parameters the values in between change.
- **More works on a real pedal, but nobody has tried it on one yet:** snapshots and preset import, Volume, Wah, Virtual Capo and Dual Detune, the parametric and VxAmp lists, and most remaining settings. With *Development features* on, also evening out preset levels and the pedal password. **Back up your pedal first**; see [what is untested](docs/guide/limits.md#allowed-but-not-tried-on-a-pedal-yet).

## New in 1.0.7

- **Rename presets and change their LED colour**, from the preset list or the Library ([guide](docs/guide/presets-library.md)). Tried on a real pedal over USB only.
- **Library > Presets:** the presets stored on the pedal, to load, rename, copy, move or delete, one or several at a time ([guide](docs/guide/presets-library.md)).
- **Parametric amps, parametric drives and VxAmp models** are listed under Captures and IRs (firmware 2.5.3). Files cannot be sent to them yet.
- **Bluetooth on Android** ([Android](docs/android.md)). Tried between emulators only, never on a real phone or with a real pedal.

## New in 1.0.6

Tried in iPhone and iPad simulators and desktop browsers with the demo only so far, not on a real phone, tablet or pedal.

- **A better fit on phones:** a menu with words for Library, Settings, your pedals and Disconnect, a roomier editor, Captures and Faces views you can use with a thumb, and a layout for a phone on its side ([guide](docs/guide/editing.md)).
- **Swipes:** from the left edge for the presets, up from the bottom bar for the volume and level sliders ([guide](docs/guide/editing.md)).
- **Live and Stomp keep the main header**, so the presets, the library and Settings are one tap away; press the lit Live button again to leave ([guide](docs/guide/live-and-tuner.md)).
- **Tapping a block in Live always switches it**, with no Tap blocks button to turn on first. Hold a block in the Stomp view to hide it in this preset ([guide](docs/guide/live-and-tuner.md)).
- **iPad fixes:** no white strip when the app opens, the preset name is centred, and the bottom bar's sliders keep their length with the presets list open.

## New in 1.0.5

- **Faces view zooms properly on iPad:** a plate's lettering now scales with the plate, so labels no longer overlap and knobs stay on it ([guide](docs/guide/editing.md)). Checked on an iPad simulator, not yet on a real iPad.
- Zooming in Faces view keeps the current block in the middle.
- **Shrink the bottom bar** on a phone or a narrow window to one row with the tempo, Tap, the connection, the tuner and the padlock ([guide](docs/guide/editing.md)). Browser demo only so far.
- **MIDI parameters are grouped by block and each has its own name**, so the Global EQ and paired blocks can be told apart; existing rules are unchanged ([guide](docs/guide/settings-midi.md)). Browser demo only so far.

## New in 1.0.4

- **Stomp view in Live:** every block as a small pedal, lit when it is on and grey when it is bypassed. A tap switches it, and holding it opens a menu to hide it in this preset ([guide](docs/guide/live-and-tuner.md)). Browser demo only so far.
- **Choose which blocks each preset shows** on the Stomp board; the choice is kept on this computer ([guide](docs/guide/live-and-tuner.md)). Browser demo only so far.
- **Press and hold to type a value** on any dial, slider, fader or faceplate knob ([guide](docs/guide/editing.md)). Not yet tried on an iPad or an Android device.
- **Double-clicking a block in the grid only switches it**; a single click opens its parameters.
- The model picker and Add effect no longer bring up the on-screen keyboard by themselves.

## New in 1.0.3

- **Parametric Global EQ:** each band has its own colour and response under the combined curve, a bell's width drags on the graph, and the filter type is picked by its shape ([guide](docs/guide/editing.md#master-and-global-eq)). Browser demo only so far.
- **Faceplates for Dual Detune, Classic Pitch and Pickup Sim** ([guide](docs/guide/editing.md)). Browser demo only so far.
- **Unlocking a locked pedal now works on a real pedal** (USB and Wi-Fi; Development features): unlocking is a login, not a settings write, so it is enabled while changing the password stays simulator-only ([guide](docs/guide/limits.md)). Not yet confirmed on hardware.
- **Live state keeps up with hand changes on the pedal:** a change made on the pedal while a write is in flight is no longer swallowed.

## New in 1.0.2

- **Unlock a locked pedal** from Settings > Device: enter the password to use a pedal that has one ([guide](docs/guide/limits.md)). Simulator only in this version; allowed on a real pedal since 1.0.3.
- A settings layout fix so the section list fits on narrow windows.

## New in 1.0.1

- **Hands-free screens from MIDI:** a bridge rule can move between Live mode, the tuner and the editor without touching the screen ([guide](docs/guide/settings-midi.md)). Simulator only so far.
- **MIDI strip in Live mode:** see the MIDI inputs the bridge has open, and Start/Stop, from Live ([guide](docs/guide/live-and-tuner.md)).
- **Pedal password** (Settings > Device): see, set or remove the pedal's lock password in the demo and simulator; read-only on a real pedal, where it now shows when the pedal is locked ([guide](docs/guide/limits.md)).
- **Never stuck on a screen:** a **Back to …** button on the "Add another pedal" start screen, and a **Done** button on the iPad Bluetooth MIDI screen.

## New in 1.0.0

First App Store release (iPhone and iPad, free).

- **Faceplates for more effects:** reverb, chorus, graphic EQ, phaser, delay, Virtual Capo, overdrive, flanger, both compressors and the noise gate ([guide](docs/guide/editing.md)). Faceplate values open with a double-click or right-click.
- **iPad:** the toolbar clears the status bar and the bottom-bar volume and level sliders keep a usable track.
- A [privacy policy](https://cardinal252.github.io/stomp-control/privacy.html): no data is collected.

## New in 0.9.17

- **StompStation Core:** "Used by N presets" and the missing-capture warning in [Captures and IRs](docs/guide/models-irs.md#captures-and-irs-tone3000), and its four Assign settings are read.
- **Bluetooth:** once the pedal is found, the start screen says so while the link is made, which can take up to 30 seconds on macOS.
- Clearer diagnostics when a connect is dropped or a unit sends lines the app cannot read.

## New in 0.9.16

- **Which presets use each capture or IR**, and a warning for presets whose capture or IR is no longer on the pedal ([Captures and IRs](docs/guide/models-irs.md#captures-and-irs-tone3000)). Needs a PRO on firmware 2.5.3.
- **Firmware 2.5.3:** the amp and drive show one model picker again; Parametric NAM's own parameters are not shown yet.
- Diagnostics and unit reports explain more about units the app does not know yet.

## New in 0.9.15

- **Several pedals at once** ([Several pedals](docs/guide/presets-library.md#several-pedals)): up to 8 over USB, Wi-Fi or Bluetooth, with a pedals menu to switch, add and remove them. Each keeps its own presets and setlists; the Library and effect templates are shared.
- **MIDI bridge rules per pedal**, and **rig setlists** where one song chooses a preset on every pedal.
- Tried with simulated pedals on macOS only; not yet with two real pedals.

## New in 0.9.14

- **Setlist actions in the MIDI bridge** ([MIDI control](docs/guide/settings-midi.md#midi-control)): a footswitch, note or program change can go to the next, previous, first or last song, to song or setlist N, or to the song matching a program change. Tested with the simulator and a loopback MIDI port; not yet with a real controller or on a pedal.
- **AMP Station** ([limits](docs/guide/limits.md#other-units-core-and-amp-station)): it connects over Wi-Fi as well as Bluetooth, Live shows four dials (Gain, Low, Mid, Treble), and saved presets no longer carry its global tempo. Not yet tried on a real AMP Station.

## New in 0.9.13

- **The app remembers your pedal's Wi-Fi address** ([troubleshooting](docs/guide/troubleshooting.md)) and fills it in next time. If the pedal does not announce itself, the app tries that address and then asks the addresses on your network for a pedal (only on ports it has seen a pedal use). Tried with `stompctl` on a real PRO; not yet in the app itself, on iPad, Android, Windows or Linux.
- **Nicknames for units** ([Settings > Device](docs/guide/settings-midi.md)): name your pedal on this device and the start screen shows that name when it finds it over Wi-Fi. Never sent to the pedal.
- **A Wi-Fi pedal is listed as "StompStation"**, no longer under a name containing its full device ID.
- **Better diagnostics for Core and AMP Station users** ([troubleshooting](docs/guide/troubleshooting.md)): the log lists every USB serial port the computer sees (IDs and product name, never the serial number), and says whether the unit has Wi-Fi. After a unit without Wi-Fi, the start screen waits 3 seconds on the network, not 9. Not yet tried with a Core or AMP Station.

## New in 0.9.12

- **Finding the pedal over Wi-Fi is more patient** ([troubleshooting](docs/guide/troubleshooting.md)): with nothing on USB, the start screen listens up to 9 seconds for a pedal on the network. Not yet tried on a real pedal.
- **Diagnostics say why a Wi-Fi scan found nothing**: whether it failed, how long it listened and how many devices it heard (counts only, never other devices' names), so a log can tell a blocked network from a unit the app does not recognise.

## New in 0.9.11

- **New name: Stomp Control.** The project moved to [cardinal252/stomp-control](https://github.com/cardinal252/stomp-control); your settings carry over, and updates come from the new address.
- **The user guide is a website**, with search and a getting-started page: [cardinal252.github.io/stomp-control](https://cardinal252.github.io/stomp-control/).
- **Effect templates work on a real pedal** ([guide](docs/guide/presets-library.md)): templates are kept in the app, and recalling one sends ordinary effect settings. Not yet tried on a pedal.
- **Settings > MIDI shows the pedal's MIDI channel as 1 to 16** ([guide](docs/guide/settings-midi.md)), not 0 to 15.
- **The guide says what is confirmed on a real pedal** ([Known limits](docs/guide/limits.md)): parallel routing, Wi-Fi, saving presets, and sending captures and IRs.

## New in 0.9.10

- **StompStation Core and AMP Station** ([guide](docs/guide/limits.md#other-units-core-and-amp-station)): the start screen's Bluetooth scan listens longer while it has not heard a pedal (a Core was missed by the old 3 s scan), and USB pedals are listed as "StompStation" until connected. Not yet tried with a Core.
- **AMP Station (the original StompStation) in the editor:** it has no router, so its effects show as a fixed, read-only chain. Select a block to edit it or switch it on or off; nothing can be moved, added or removed. It counts as one footswitch, and the firmware check is not offered for it. Not yet tried on a real AMP Station.
- **Diagnostics describe the connected unit:** the log lists its name and firmware, lines it sent that could not be read, and how its settings differ from a StompStation PRO's (names, types and ranges, never your values), so a unit the app has not been tested on can be supported from a log.

## New in 0.9.9

- **Bluetooth MIDI… in the MIDI bridge** ([guide](docs/guide/settings-midi.md)): on iPad and iPhone it opens Apple's Bluetooth MIDI screen inside the app, which is where iPadOS connects Bluetooth MIDI controllers (not Settings > Bluetooth); on a Mac it opens Audio MIDI Setup; on Android the app lists the controllers itself (tried between emulators only). The controller is then listed as a bridge input. Not yet tried with a real Bluetooth MIDI controller or on a real iPad.

## New in 0.9.8

- **Unit report from the start screen** (*Trouble connecting?*, [guide](docs/guide/settings-midi.md#about-updates-and-diagnostics)): pick USB, Bluetooth or Wi-Fi and the app reads the unit once without connecting and notes what failed, so a unit it cannot use still gives you something to send. Read only. Not yet tried on a real unit.
- **Five controls are out from behind Development features:** effect templates, CC numbers on Settings > MIDI, the capture and IR picker, the Chain actions and the MIDI test. On a real pedal the write policy still refuses what is not confirmed, and says why.
- **Header fits between 1200 and 1359 px:** the master cluster and level meters show from 1360 px; below that the bottom bar carries volume and tempo.
- **Firmware install (Development features, simulator only):** refused on a real pedal until it has been tried on one.

## New in 0.9.7

- **Captures and IRs manager** ([guide](docs/guide/models-irs.md)): add `.nam`, `.wav` and zip files (zips inside zips too) to library folders, tick several and send them at once, give each file its own name, tags and note in an info panel. On the pedal list, drag to reorder, rename, delete, and copy amp or drive captures back into the library. Confirmed on a real pedal over USB (amp, drive and IR lists); not tried over Wi-Fi or Bluetooth, on Windows, Linux, iPad or Android.
- **IR upload fixed for current firmware** (the pedal asks for 1024-byte pieces).
- **Unit report** ([Settings > About](docs/guide/settings-midi.md#about-updates-and-diagnostics)): save or copy a text file describing the connected unit (name, firmware, node tree, nodes the app expects but the unit lacks) with an optional note, for bug reports. Contains no licence key, passwords or Wi-Fi details.
- **Firmware check for the Core**: a connected Core is compared with the vendor's Core page. Read only; the app installs no firmware.

## New in 0.9.6

- **The app follows the pedal again.** The level meters were taking changes made on the pedal before the app could see them, so a knob could show late or stay on an old value. Checked on a real pedal over USB (volume, block on/off and other parameters); Bluetooth and Wi-Fi not tried.
- **Backups mute the pedal** while they step through the presets and put the volume back afterwards ([presets and Library](docs/guide/presets-library.md)). Being tried on a real pedal by a community tester; unconfirmed until they report.

## New in 0.9.5

- **Known issue:** the app can miss changes made on the pedal (fixed in 0.9.6).
- **Pedal changes no longer get lost** while the app is busy: a block switched on or off on the pedal at that moment now shows up on the next refresh. Update banner shown while connected too. Unverified on a real pedal.

## New in 0.9.4

- **Known issue:** the app can miss changes made on the pedal (fixed in 0.9.6).
- **Settings icons and keyboard** ([Settings](docs/guide/settings-midi.md), [shortcuts](docs/guide/shortcuts.md)): every section has an icon; Up/Down step through the sections, Cmd/Ctrl+, moves into the controls and Esc goes back, then closes Settings. Tried in a browser with the demo only.

## New in 0.9.3

- **Known issue:** the app can miss changes made on the pedal (fixed in 0.9.6).
- **More reliable connecting**: disconnecting while a connection is opening now cancels it, repeated connect requests no longer open a second link, and closing the window no longer waits on a stuck request. Tried against the simulator and in tests, not on a real pedal.
- **Release builds** use the newer Tauri release action; the in-app update path is still to be checked on the first release.

## New in 0.9.2

- **Known issue:** the app can miss changes made on the pedal (fixed in 0.9.6).
- **Level meters** (top bar on a wide window): input and output peaks with a short peak hold. Read-only; which meter is which channel is not yet checked on a pedal.
- **Command palette** (Ctrl/Cmd+K): find actions, blocks and presets by typing; write actions are greyed with the reason while editing is locked.
- **Live: tap blocks**: tap a block in the chain to switch it on or off while the rest of Live stays locked. Not yet tried on a real pedal.
- **Headphones** (Settings > Input and output): Stereo or Mono / L; writing it to a pedal was tried once over USB, what Mono / L sounds like is unchecked.
- **Wi-Fi network name**: the Wi-Fi card shows the network the pedal has stored.
- **Preset summary** under the preset list: volume, tempo, footswitch LED colour and which blocks are on for the loaded preset.
- **Room on the pedal** ([Captures and IRs](docs/guide/models-irs.md)): how many amp, drive and IR slots are used, next to the files you could send, with a bar per list.
- **Bluetooth signal** on the connect screen, in words and dBm (Wi-Fi and USB report none).
- **Settings** has group headings and a one-line description for each section.
- **App updates on the connection screen** (desktop): a newer version is offered with Download and Later before you connect a pedal. Nothing installs or restarts without a click.
- **Firmware check** (Settings > About): says whether the vendor lists a newer firmware than the pedal has. The app installs no firmware.

Not yet tried on a real pedal; see [Known limits](docs/guide/limits.md).

## New in 0.9.1

- **Settings in your language**: the pedal's own labels (inputs, controllers, tuner, chain) and their values are translated, German from a customer's review. The update feed now always points at the highest version.

## New in 0.9.0

- **Languages** ([Settings](docs/guide/settings-midi.md)): German, Dutch, Italian, French, Spanish and Czech, chosen in Settings > Theme > Language. They are drafts awaiting a native speaker's review; the user guide stays in English. See [docs/i18n.md](docs/i18n.md).
- **Faster multi-parameter writes**: a template, undo, A/B compare or a MIDI bridge sweep goes to the pedal as one message, and Live re-reads its dials in one. Measured over USB only.
- **Firmware 2.5.3 over USB**: answers the pedal runs together are read correctly. Not tried on Wi-Fi or Bluetooth.

## New in 0.8.0

- **MIDI bridge listens on all inputs** ([MIDI control](docs/guide/settings-midi.md#midi-control)): every computer MIDI input is listened to at once (untick any you do not want), so several controllers, a hub or a merged port work. Give each controller its own MIDI channel. Not tried with two physical controllers.
- **Per-band EQ resets** ([Editing](docs/guide/editing.md#master-and-global-eq)): in the Parametric EQ block and the Global EQ, each band has *Reset gain to 0 dB* and *Reset band*, as buttons and on the right-click menu.
- **Whole-setup backup** ([Presets and the Library](docs/guide/presets-library.md)): one file with your snapshots, setlists (with notes and PDFs), MIDI bridge rules, model and IR notes and effect templates, and optionally every pedal preset, with a preview before restoring. Behind Development features; not tried on a real pedal.
- **Edit the volume and tempo numbers in place** ([Editing](docs/guide/editing.md#editor)): scroll over a value, or right-click it (or press Enter) to type one, and double-click to reset it. The bottom bar also shows USB, Wi-Fi and Bluetooth and which one is in use.
- **Select presets to export** ([Presets and the Library](docs/guide/presets-library.md)): tick several presets in the list and export them in one go.

## New in 0.7.5 to 0.7.7

- **PDFs on setlist songs** ([Live mode](docs/guide/live-and-tuner.md)): attach a PDF chart or lyrics to a song and Live shows it in the Notes view. The file stays on this device and travels inside a setlist export.
- **Export and import** of MIDI bridge rules and of setlists as files, to move a setup between a desktop, an iPad and an iPhone.
- **Phone layout**: a two-row header, compact footer, a chain grid that fits and one-row footswitches in Live.
- **MIDI bridge can switch the tuner** on and off (CC 127 on, 0 off). Not tried through the bridge on a pedal.
- **In-app updates** on the desktop app ([Settings](docs/guide/settings-midi.md#about-updates-and-diagnostics)): check for a newer version and install it on request. Updates are accepted only if signed with the project key. Not yet tried end to end.
- **Connection diagnostics and firmware 2.5.3** ([Troubleshooting](docs/guide/troubleshooting.md)): an opt-in log you can copy or save when a connection fails, and replies from firmware 2.5.3 are read correctly. Not tried on a 2.5.3 pedal.

## New in 0.7.1

- **Dual Amp in the Faces view** ([Editing](docs/guide/editing.md)): when an amp's Dual Amp is on, its second plate is stacked under the first, so the first plate and the wires between blocks stay where they were when you switch it.
- **IR sending shows progress:** the Send button on the Models and IRs sheet counts the chunks the pedal has acknowledged.
- **MIDI:** a new [MIDI control](docs/guide/settings-midi.md#midi-control) section explains assigning a CC to a parameter and the live MIDI bridge, with screenshots.
- **MIDI bridge and TONE3000 fixes:** the bridge stops when the page reloads, writes at most every 40 ms and skips values the pedal already has; TONE3000 downloads are streamed to disk instead of held in memory.

## New in 0.7

- **Master and Global EQ** ([Editing](docs/guide/editing.md#master-and-global-eq)): click the OUT tile at the end of the chain for the Master panel: volume, tempo and a four-band Global EQ you drag on a response curve.
- **Dual Amp** ([Editing](docs/guide/editing.md)): a second amp (its own model, tone and pan) beside the first, drawn as a second faceplate.
- **Setlists in Live** ([Live mode](docs/guide/live-and-tuner.md#live-mode)): pick the setlist from Live itself, step songs with the big arrows, read the song's note full screen and edit long notes (lyrics, chords) in a full-screen editor.

The full list is in the [changelog](CHANGELOG.md).

For developers: [development and tests](docs/development.md), [wire protocol](docs/protocol.md), [write policy](docs/write-policy.md), [UI conventions](docs/ui-conventions.md), [languages](docs/i18n.md), [Android](docs/android.md), and a [proposal for the vendor](docs/firmware-midi-proposal.md) to run the MIDI bridge inside the pedal firmware (an idea only; nothing like it exists today).

## What it does

![Dial controls on the Amp block, with the preset list and signal chain](docs/screenshots/dials.png)

| | |
|---|---|
| ![Faceplates: the amp as a head and cab](docs/screenshots/face-amp.png) | ![Library snapshots, compared with the current sound](docs/screenshots/library-snapshots.png) |
| **Faceplates:** amps and effects drawn as the real thing | **Library:** snapshots, backups and setlists |
| ![Live mode with a setlist](docs/screenshots/live-setlist.png) | ![The Global EQ on the Master panel](docs/screenshots/master-global-eq.png) |
| **Live mode:** presets, setlists and notes for the stage | **Global EQ:** drag four bands on a curve |

Screenshots are from the built-in demo (`pnpm dev`), which runs against a simulated unit.

## User guide

Read it online at **[cardinal252.github.io/stomp-control](https://cardinal252.github.io/stomp-control/)**, with search and a getting-started page, or here on GitHub:

| Guide | What is in it |
|---|---|
| [Editing](docs/guide/editing.md) | Chain, input gains, dials, sliders and faceplates, Faces view, Dual Amp, Master and Global EQ, parallel routing |
| [Presets, undo and the Library](docs/guide/presets-library.md) | Rename, recolour, save as, delete, reorder, export; undo and A/B; snapshots, backup, setlists, preset levels |
| [Live mode and the tuner](docs/guide/live-and-tuner.md) | The stage view, setlists and notes, the tuner |
| [Settings and MIDI](docs/guide/settings-midi.md) | Global settings, theme, assigning a CC, the live MIDI bridge |
| [Captures and IRs (TONE3000)](docs/guide/models-irs.md) | Your capture and IR library, TONE3000, sending and managing files on the pedal |
| [Keyboard shortcuts](docs/guide/shortcuts.md) | Every key in one table |
| [Known limits](docs/guide/limits.md) | What has been tried on a real pedal, what is demo only, platform status |
| [Troubleshooting](docs/guide/troubleshooting.md) | Connection problems, locked editing, unsigned builds |

## License

Licensed under the [Apache License, Version 2.0](LICENSE).

This is an unofficial, independent project. It is not affiliated with or endorsed by Sonulab; "StompStation" and "Sonulab" belong to their owners.

## Security scanning (Semgrep)

Because the app can talk to the pedal over Wi-Fi (and so handle its Wi-Fi password), every PR runs
[Semgrep](https://semgrep.dev) in the `quality` workflow, alongside CodeQL, `cargo audit` and `cargo deny`.

- Run locally: `tools/semgrep.sh` (install with `brew install semgrep`). It exits non-zero on any finding.
- Rulesets: `p/default`, `p/rust`, `p/typescript`, `p/secrets`, plus project rules in `semgrep-rules/`
  (secrets in logs or web storage, `{@html}`, unmasked password inputs).
- Test the project rules: `cd semgrep-rules && semgrep --test .`
- Suppress a reviewed false positive with `// nosemgrep: <rule-id>` and a reason. Two noisy community
  rules are disabled in `tools/semgrep.sh` (`args.args`, mutable action tags).
