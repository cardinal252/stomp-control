# Known limits and what has been tried

Back to the [guide index](README.md). The app sends the kinds of write that have been tried on a real pedal, and [some that have not](#allowed-but-not-tried-on-a-pedal-yet). A few are refused on a real connection, with a reason. This page is the user-facing summary; the full record, with dates and test details, is in [write-policy.md](../write-policy.md).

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
| The PRO's two input gains | Tried over USB (2026-12-28) with the command-line tool. Not tried from the app's own screens, over Wi-Fi or Bluetooth. |
| Headphone mode (Stereo or Mono / L) | Tried over USB (2026-12-08). What Mono / L sounds like has not been checked. |
| Unlocking a pedal that has a password | Allowed over USB and Wi-Fi ahead of its test; not yet confirmed on a real pedal. |
| Parallel routing | Allowed, and reasonably well tested on a real pedal (reported 2026-12-17). |
| Connecting over Wi-Fi | Works on a real pedal (reported 2026-12-17). |
| Wi-Fi join (Settings > Device) | The app's own join was tried on a pedal (2026-12-05) and the user reported it worked. Only the `DISCONNECTED` and `CONNECTED` states are known. |
| Assign a CC to a controller | Tried over USB; being tested further on a real pedal now (December 2026). What the pedal does with the CC afterwards has not been tested. |
| Send an IR to an empty IR slot | Tried over USB (2026-12-06); confirmed by the maintainer (2026-12-17). |
| Send NAM captures (`.nam`) and choose a capture | Tried over USB (2026-12-09) with amp captures; confirmed by the maintainer (2026-12-17). |
| Rename, delete and reorder captures and IRs on the pedal | Tried over USB on the amp, drive and IR lists (2026-12-09). |
| MIDI bridge (live writes) | Being tested on a real pedal now (December 2026); results to follow. Tried with a CC through the macOS IAC loopback over USB. A physical keyboard has not been tried. It runs on desktop, iPad (CoreMIDI) and, tried on an emulator only, Android. **Bluetooth MIDI…** (Apple's Bluetooth MIDI screen on iPad, Audio MIDI Setup on macOS, the Bluetooth settings on Windows, the app's own list on Android) has not been tried with a real Bluetooth MIDI controller, on a real iPad or in the iOS Simulator. Listening on all inputs at once and the tuner on/off rule are untested with real controllers (see below). |
| MIDI into the pedal's 3.5 mm jack | Not tried here. The app cannot send to it; the pedal's own CC and program change maps, and what a CC does through a controller, are unconfirmed. Its 3.5 mm MIDI output has no settings. |
| Global EQ | Tried on a real pedal by the author (firmware 2.2.4). |

## Allowed but not tried on a pedal yet

New in 1.0.8. The app sends these to a real pedal over USB, Bluetooth and Wi-Fi (except where the table says otherwise), but **nobody has tried them on one yet**. Make a whole-pedal backup first (Settings > Device), try them on a preset you can lose, and [tell us](troubleshooting.md) how it went.

| What | Where |
|---|---|
| Applying a snapshot, creating a preset from one, and importing a preset file as a new preset | Library, and **Import…** above the preset list |
| The settings that make a block **Volume**, **Wah**, **Virtual Capo** or **Dual Detune** | Add effect |
| Renaming, deleting and reordering parametric amps, parametric drives and VxAmp models (firmware 2.5.3) | Library > Captures and IRs |
| Ground lift, encoder direction, the pedal's MIDI address and expression pedal calibration | Settings |
| A global controller's source, learn mode and address. A controller that was never set up is refused: set it up in VoidX first | Settings > Controllers |
| An AMP Station's input gains and pads | The Input panel |
| Evening out preset levels. It saves the presets you tick | Library > Levels (needs Development features) |
| Setting, changing or removing the pedal password, over USB or Wi-Fi only | Settings > Device (needs Development features) |

**Before you set a password:** the app does not keep it, and cannot unlock a pedal over Bluetooth. Write it down.

## Demo and simulator only

Checked against the code on 2026-12-28. On a real pedal the app refuses these and says why.

| What | Where | Why |
|---|---|---|
| Installing firmware from a file | Settings > About (needs Development features, in the demo too) | A failed install could leave a pedal unusable. Use the vendor's guide. |
| The MIDI test message | Settings > MIDI | A pedal takes MIDI on its own input, which the app cannot reach. |
| Assigning the Live knobs F1 to F4 | Settings > MIDI (on a real pedal, shown only with Development features) | How the pedal stores them is not known. |

**Not working anywhere yet**, in the demo or on a pedal: clear chain, load default and factory reset in Settings > Chain, and changing a CC number in Settings > MIDI. The app shows the controls, but they send nothing.

No file can be sent to the parametric amp, parametric drive and VxAmp lists, or copied off them, in the demo or on a pedal.

## Not yet tried on a real pedal

New in 1.0.8: the Input panel, the MIDI bridge's **Toggle**, percentages that follow the knob's curve and choosing the amp capture by CC. Tried in the demo and automated tests only; the input gains behind the panel were written to a pedal over USB. An input meter that reads before the gain was checked on a PRO, not on an AMP Station.

New in 1.0.7: Library > Presets and the rename and colour controls have been tried in a desktop browser with the demo only; the writes behind them were tried on a pedal over USB. The parametric and VxAmp lists were empty on that pedal, so they have been seen filled in the simulator only.

New in 1.0.6: the phone menu, the roomier phone editor, the layout for phones on their side, the swipes and the header shared with Live have been tried in iPhone and iPad simulators and desktop browsers with the demo only, not on a real phone or tablet. They add no new kind of write to the pedal. A tap on a block in Live now always switches it, with no button to turn that on first; this has been tried with the demo only, not on a real pedal.

New in 1.0.5: the Faces view's zoom fix for iPad has been checked in Safari on an iPad simulator with the demo, not in the installed app on a real iPad. The shrinkable bottom bar and the MIDI parameter lists grouped by block have been tried in a desktop browser with the demo only. None of these adds a new kind of write to the pedal.

New in 1.0.4: Live's Stomp view (with block taps and **Choose**), press and hold to type a value, and the grid's click and double-click have been tried in desktop browsers with the demo only, not on a real pedal, an iPad or an Android device. They send only writes the app already made: a block's on/off and parameter values.

From earlier versions:

- **Parametric NAM** (firmware 2.5.3): the Type switch and its model picker are offered, but the twelve parameters are not shown, since no Parametric NAM model has been seen on a pedal.
- **"Used by N presets"** and the missing-capture warning were read from a real PRO, but renaming or deleting with them shown was not tried.
- **Several pedals at once**: the pedals menu, MIDI bridge rules per pedal and rig setlists have been tried with simulated pedals on macOS only.
- **Finding a pedal over Wi-Fi from the start screen**: the longer scan (up to 9 seconds with nothing on USB) and its diagnostics counts, the remembered address, the sweep of the local network, and the shorter scan after a unit without Wi-Fi. The USB port list in diagnostics has not been tried with a Core or AMP Station, nor on Windows or Linux.
- **Unit nicknames.**
- **Undo, redo and A/B**, and recalling or placing effect templates (recalling one writes ordinary effect values, which a pedal accepts).
- **Backups**: the whole-pedal backup (**Back up whole pedal…**), its mute (the global volume goes to minimum and back while it runs) and the whole-setup bundle.
- **Dual Amp controls** and the Global EQ band resets.
- **New in 1.0.12:** MIDI bridge rules that move a parameter or switch a block in Live mode were tested with the simulator only, not with a real controller and a pedal. The VxAmp faceplate was tried in a desktop browser with a VxAmp added to the demo data, not on a pedal or with a real tone match loaded.
- **New in 1.0.11:** Live following blocks switched on the pedal was tried over USB only. Adding a VxAmp, and the moves behind *Move here* and *Swap* in Captures and IRs (amp, drive and IR lists), were tried on a pedal over USB by test programs, not from the app; no VxAmp model was loaded. The Faces panel following the strip was tried in an iPad simulator only.
- **Recalling effect templates from the MIDI bridge**, one or several on a press (a development feature): what Live mode sends was tried on a pedal over USB (2026-12-30: Graphic EQ templates, and an amp template with its capture), but not from the app, with a real controller, over Bluetooth or Wi-Fi, or by ear.
- **The MIDI bridge's** tuner rule, setlist and screen actions, and listening to two physical controllers at once.
- **In-app updates**: none has been seen to install end to end yet.
- **Connection diagnostics.**
- **Firmware 2.5.3 over Wi-Fi and Bluetooth** (reading its replies is tested over USB only).
- **The interface translations**: machine-made drafts, not reviewed by native speakers.
- **Setlist PDFs** on iPad and Android.
- **TONE3000 downloads**, and signing in to TONE3000 on anything but a Mac.
- **Saving files** on iPad and Android, and the Save dialog on Windows and Linux.
- **Readings**: the level meters (which meter is which channel, and their units), the LED colour shown in the preset summary, the Bluetooth signal on the connect screen, and the firmware check.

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
| iPhone and iPad | Bluetooth, Wi-Fi (not USB) | On the App Store; built in CI. Bluetooth has been tried on an iOS device by the developer (December 2026); nothing else has been tried on an iPad. MIDI bridge supported (CoreMIDI, not run on an iPad), with Apple's Bluetooth MIDI screen for Bluetooth controllers (not run either). Updates come through the App Store. |
| Android | Wi-Fi and Bluetooth (no USB) | Built in CI. Bluetooth was tried between two Android 16 emulators with a stand-in pedal, and by one tester on a real phone with a real pedal (it connects; loading was slow in 1.0.8). The MIDI bridge has been tried on emulators only, Bluetooth MIDI controllers included. Updates come through the APK. See [android.md](../android.md). |
| Browser | Demo only | `pnpm dev`. |

Faceplate fonts (the script logos) have not been checked on iPad, Android, Windows or Linux.
