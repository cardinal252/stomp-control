# Known limits and what has been tried

Back to the [guide index](README.md). The app sends only the writes that have been tried on a real pedal. Everything else works in the demo and the built-in simulator, and is refused (with a reason) on a real connection. This page is the user-facing summary; the full record, with dates and test details, is in [write-policy.md](../write-policy.md).

## Sent to a real pedal

| What | Status |
|---|---|
| Block parameters and on/off, global volume, tempo | Allowed. |
| Selecting a preset; the tuner's power and reference pitch | Allowed. The tuner switch works while editing is locked. |
| Several writes in one message (MIDI bridge sweeps, undo, A/B, effect templates, EQ resets; desktop app) | Up to 16 writes in one message, tried 2026-12-07 over USB and Wi-Fi (about 21 ms whatever the count). Not tried over Bluetooth. |
| Chain edits: move, add, replace, remove | Allowed. |
| Save the current preset | Tried over USB (2026-12-05); confirmed on a real pedal by the maintainer (2026-12-17). |
| Save as, new preset, reorder, delete | Tried over USB; saving presets confirmed by the maintainer (2026-12-17). |
| Rename a preset; change its LED colour | Tried over USB (2026-12-28) on a throwaway preset with the command-line tool. Not tried from the app's own screens, over Wi-Fi or Bluetooth, and the LED itself has not been checked by eye. |
| Parallel routing | Allowed, and reasonably well tested on a real pedal (reported 2026-12-17). |
| Connecting over Wi-Fi | Works on a real pedal (reported 2026-12-17). |
| Wi-Fi join (Settings > Device) | The app's own join was tried on a pedal (2026-12-05) and the user reported it worked. Only the `DISCONNECTED` and `CONNECTED` states are known. |
| Assign a CC to a controller | Tried over USB; being tested further on a real pedal now (December 2026). What the pedal does with the CC afterwards has not been tested. |
| Send an IR to an empty IR slot | Tried over USB (2026-12-06); confirmed by the maintainer (2026-12-17). |
| Send NAM captures (`.nam`) and choose a capture | Tried over USB (2026-12-09) with amp captures; confirmed by the maintainer (2026-12-17). |
| Rename, delete and reorder captures and IRs on the pedal | Tried over USB on the amp, drive and IR lists (2026-12-09). |
| MIDI bridge (live writes) | Being tested on a real pedal now (December 2026); results to follow. Tried with a CC through the macOS IAC loopback over USB. A physical keyboard has not been tried. It runs on desktop and iPad (CoreMIDI), not Android. **Bluetooth MIDI…** (Apple's Bluetooth MIDI screen on iPad, Audio MIDI Setup on macOS) has not been tried with a real Bluetooth MIDI controller, on a real iPad or in the iOS Simulator. Listening on all inputs at once and the tuner on/off rule are untested with real controllers (see below). |
| MIDI into the pedal's 3.5 mm jack | Not tried here. The app cannot send to it; the pedal's own CC and program change maps, and what a CC does through a controller, are unconfirmed. Its 3.5 mm MIDI output has no settings. |
| Global EQ | Tried on a real pedal by the author (firmware 2.2.4). |

## Demo and simulator only

- Applying a snapshot, creating a preset from one, and importing a preset file.
- Evening out preset levels (Library > Levels).
- Renaming, deleting and reordering parametric amps, parametric drives and VxAmp models (firmware 2.5.3). They are listed, but no file can be sent to those lists or copied off them.
- The whole-setup backup and restore (behind Development features).
- The pedal password (Settings > Device): on a real pedal the app can now unlock a locked pedal (over USB or Wi-Fi; Bluetooth does not report the needed challenge), enabled ahead of a controlled hardware test. Setting, changing and removing a password stay refused on a real pedal (simulator and demo only) until their own test.
- Editing the CC and program numbers on Settings > MIDI (editable on screen; the app refuses the writes on a real pedal).
- The MIDI test message (visible; sending is refused on a real pedal), the Settings > Chain actions (clear chain, load default: they only say "Not enabled yet." for now), assigning the Live knobs and the factory reset. **Development features** in Settings > About shows the last two on a real pedal's screen, but the pedal's own protections still refuse them.

## Not yet tried on a real pedal

New in 1.0.7: Library > Presets and the rename and colour controls have been tried in a desktop browser with the demo only; the writes behind them were tried on a pedal over USB. The parametric and VxAmp lists were empty on that pedal, so they have been seen filled in the simulator only.

New in 1.0.6: the phone menu, the roomier phone editor, the layout for phones on their side, the swipes and the header shared with Live have been tried in iPhone and iPad simulators and desktop browsers with the demo only, not on a real phone or tablet. They add no new kind of write to the pedal. A tap on a block in Live now always switches it, with no button to turn that on first; this has been tried with the demo only, not on a real pedal.

New in 1.0.5: the Faces view's zoom fix for iPad has been checked in Safari on an iPad simulator with the demo, not in the installed app on a real iPad. The shrinkable bottom bar and the MIDI parameter lists grouped by block have been tried in a desktop browser with the demo only. None of these adds a new kind of write to the pedal.

New in 1.0.4: Live's Stomp view (with block taps and **Choose**), press and hold to type a value, and the grid's click and double-click have been tried in desktop browsers with the demo only, not on a real pedal, an iPad or an Android device. They send only writes the app already made: a block's on/off and parameter values.

Parametric NAM (firmware 2.5.3): the Type switch and its model picker are offered, but the twelve parameters are not shown, since no Parametric NAM model has been seen on a pedal; "Used by N presets" and the missing-capture warning were read from a real PRO but renaming or deleting with them shown was not tried; Several pedals at once (the pedals menu, MIDI bridge rules per pedal and rig setlists: simulated pedals on macOS only); The longer network scan on the start screen (up to 9 seconds with nothing on USB) and its diagnostics counts; the remembered Wi-Fi address and the sweep of the local network; the shorter network scan after a unit without Wi-Fi and the USB port list in diagnostics (neither tried with a Core or AMP Station, nor on Windows or Linux); unit nicknames; undo, redo and A/B; recalling and placing effect templates (templates are kept in the app only; recalling one writes ordinary effect values, which a pedal accepts); the whole-pedal backup (**Back up whole pedal…**) and the whole-setup bundle; Dual Amp controls; the Global EQ band resets; the MIDI bridge's tuner rule and listening on several inputs with two physical controllers; in-app updates (none has been installed end to end yet); connection diagnostics; firmware 2.5.3 pedals (the read-reply fix is tested over USB only; Wi-Fi and Bluetooth are not); the interface translations (machine-made drafts, not reviewed by native speakers); PDFs on setlist songs on iPad and Android; a real TONE3000 sign-in and downloads; the Library's Save dialog on Windows and Linux; saving on iPad and Android; the backup's mute (the global volume goes to minimum and back while it runs), the level meters (which meter node is which channel, units and read cost), the preset summary's LED colour read, the Bluetooth signal values on the connect screen, and the firmware check against a real pedal.

## Other units (Core and AMP Station)

The app is built and tested against a StompStation PRO. A **StompStation Core** and an **AMP Station** (the original StompStation) have connected in user reports, but neither has been tried by the developer.

- **Core:** connects over USB, Bluetooth and Wi-Fi. Over Bluetooth on macOS the connection itself can take up to about 30 seconds after the pedal is found. It counts as one footswitch (presets are numbered without banks), and the firmware check uses the Core's page. Its own settings (output mode Stereo or Balanced, footswitch mode A-B-C, A-B or On/Off, input digital gain) appear in a user's log and are shown like any setting; changing them has not been tried.
- **AMP Station:** connects over Bluetooth and Wi-Fi (Wi-Fi is quicker: about 2.5 s to connect instead of about 7); presets, live parameter reads and the tuner worked over both in users' logs. In Live its four dials are the amp's gain and the EQ's low, mid and treble; whether the unit's own knobs move them has not been seen. It has no router, so the chain is fixed: the editor shows its effects in order, read-only (edit and switch blocks, never move, add or remove). It counts as one footswitch, and the firmware check is not offered (the app knows only the PRO's and Core's firmware pages). Parameter, model and IR choices use the same writes as on the PRO but have not been tried on one.
- If yours is one of these, turn on **Diagnostics**, connect, and send the log: it now lists how the unit differs from a PRO, never your values ([troubleshooting](troubleshooting.md)).

## Platforms

| Platform | Connection | Status |
|---|---|---|
| macOS | USB, Bluetooth, Wi-Fi | Where the project is developed and tested. In-app updates are desktop only. |
| Windows, Linux | USB, Bluetooth, Wi-Fi | Built in CI. Not tried on hardware. |
| iPad | Bluetooth, Wi-Fi (not USB) | Built in CI. Bluetooth has been tried on an iOS device by the developer (December 2026); nothing else has been tried on an iPad. MIDI bridge supported (CoreMIDI, not run on an iPad), with Apple's Bluetooth MIDI screen for Bluetooth controllers (not run either). Updates come through TestFlight. |
| Android | Wi-Fi and Bluetooth (no USB) | Built in CI. Bluetooth was tried between two Android 16 emulators with a stand-in pedal, never on a real phone or with a real pedal. No MIDI bridge. Updates come through the APK. See [android.md](../android.md). |
| Browser | Demo only | `pnpm dev`. |

Faceplate fonts (the script logos) have not been checked on iPad, Android, Windows or Linux.
