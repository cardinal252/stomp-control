# Changelog

## 1.0.12 - 2026-12-31

### Added
- **VxAmp has its own faceplate** (firmware 2.5.3), in the editor, the Faces view and Live's Stomp view: a tone-match head with the loaded match's name on its screen and knobs for Gain, Bass, Mid, Treble, Sag and Volume. The match is still chosen from the menu below it.

### Fixed
- **The MIDI bridge keeps working in Live mode**, in the Controls, Stomp and Notes views. Opening Live locks editing, and that lock also stopped bridge rules that move a parameter or switch a block, so a footswitch or expression pedal did nothing until you left Live. In Live the lock is now for the screen only, also when you had closed the padlock before opening Live. In the editor, a closed padlock still stops the bridge.
- A block switched on the pedal at the moment the MIDI bridge writes is no longer missed on screen.

### Unverified
- The VxAmp faceplate was tried in a desktop browser with a VxAmp added to the demo data, not on a pedal or with a real tone match loaded.
- The bridge in Live was tested with the simulator only, not yet with a real controller and a pedal.

## 1.0.11 - 2026-12-30

### Added
- **MIDI bridge: one press for several effect templates** ([guide](docs/guide/settings-midi.md)), with Development features on: **Add to this press** on a rule adds another for the same press, so one footswitch can change the amp and its EQs together.
- **MIDI bridge: effect templates work in Live mode on a real pedal**, with Development features on. Before, Live recalled them with the simulator only.
- **Captures and IRs: Move** (the ⇅ button) reorders the pedal's amp, drive, parametric and IR lists without dragging, as in Library > Presets: *Move here* or *Swap*. It works on iPad and phones, where a finger cannot drag a row.
- **VxAmp can be added to the chain** on a pedal that has it (firmware 2.5.3): it is in Add effect, under *Amp and cab*. Before, a VxAmp taken out of a preset could not be put back.

### Changed
- Add effect leaves out effects the pedal does not have, instead of calling them all in use.
- The MIDI bridge's list of effect templates says when a block is not in the loaded preset, for example *Graphic EQ 2 (not in this preset)*. It can still be chosen, for presets that have the block.

### Fixed
- **Faces view: the open panel follows the chain.** On iPad, and in any window wide enough to show the plates above the panel, scrolling to another block left the panel on the old one. It now changes with the block in the middle, also with the arrows and the chips. A value sent by the pedal no longer pulls the strip back to the old block.
- **Captures and IRs on an upright iPad:** the buttons no longer push the names out of the rows.
- **Live follows the pedal.** A block switched on the pedal now shows in Live's Stomp view and chain row, and in the grid and Faces views afterwards. Before, Live re-read only its four dials, which made the pedal's other changes disappear for every view. A slow read can no longer undo a tap on a block in Live.

### Unverified
- The panel following the chain, and the Move buttons, were tried in an iPad simulator with the demo, not in the installed app. The requests behind *Move here* and *Swap* were tried on a pedal over USB on the amp, drive and IR lists; the parametric and VxAmp lists were empty there and remain untried.
- Adding and removing a VxAmp was tried on a pedal over USB with a test program, not from the app, and without a VxAmp model loaded, so not by ear. Nor was it saved in a preset.
- Following the pedal in Live was tried on a PRO over USB from the app (macOS), not over Bluetooth or Wi-Fi, nor with two apps connected at once.
- Effect templates in Live mode, one or several at a time, were tried on a pedal over USB with a test program (templates for both Graphic EQs, and an amp capture with its settings): not from the app, with a real MIDI controller, over Bluetooth or Wi-Fi, or by ear.

## 1.0.10 - 2026-12-30

### Added
- **MIDI bridge on Android** ([Android](docs/android.md#midi-bridge)): USB MIDI controllers are listed in Settings > MIDI > MIDI bridge and work as on the other systems, also after unplugging and plugging back in. **Bluetooth MIDI…** there finds Bluetooth MIDI controllers and connects them. A controller connected once reconnects by itself while the app is open, until you press Disconnect or Forget.
- **TONE3000 on iPad and iPhone:** signing in works there now; TONE3000 opens in a sheet over the app, and **Done** cancels.
- **TONE3000 on Android:** sign in, browse and download as on the other systems; TONE3000 opens in a browser tab over the app.
- **Bluetooth MIDI controllers on Windows:** a controller paired in Windows' Bluetooth settings is now listed in the MIDI bridge, and **Bluetooth MIDI…** opens those settings. The app now uses Windows' newer MIDI system, so inputs may have other names than before: check which are ticked. Not yet tried on Windows.
- **Library > Presets: Select** ([guide](docs/guide/presets-library.md)): tick some presets, or **Select all**, then export or delete them together. A pedal needs one preset, so deleting all of them keeps the loaded one.
- **Library > Presets: Move** (the ⇅ button) puts a preset in another slot without dragging, which a finger cannot do there: into an empty slot, between two others, or swapped with one.
- **Library > Snapshots: Delete all…** empties the list, after a question.

### Changed
- **Restoring a backup says what to do.** *Restore from a backup file…*, and importing a backup, now show the steps above the snapshots: choose the file, then create or apply a preset from each snapshot you want back.
- Android asks for a faster Bluetooth connection, so reading the pedal should take less time.

### Fixed
- **Captures and IRs: In use** now marks both cab IRs when the stereo IR is on, and the Dual Amp's second capture.

### Unverified
- TONE3000 sign-in on iPad and Android was tried in a simulator and an emulator against a stand-in for tone3000.com, not with the real one or on a real device.
- Bluetooth MIDI on Windows, and the newer MIDI system it brings for USB controllers there, has never been run.
- The faster Bluetooth connection has not been timed on a phone with a real pedal.
- The Android MIDI bridge was tried on emulators with stand-in controllers (one built in, one over Bluetooth) and the simulated pedal, not with a real controller or a phone, nor with a Bluetooth pedal and a Bluetooth controller together.
- Deleting several presets at once has not been tried on a real pedal; it repeats the single delete, which has.

## 1.0.9 - 2026-12-29

### Added
- **MIDI bridge: recall effect templates** ([guide](docs/guide/settings-midi.md)), with Development features on: a CC, note or program change recalls an effect template onto the block you choose, without marking the preset edited. In Live mode it works with the simulator only for now.

### Fixed
- **Faceplate knobs stay on the plate.** On an iPhone or in a narrow window, the Delay and Reverb faceplates in the editor lost their right-hand knobs off the edge; the display and the selector now sit above the knobs there. The Rotary's Stereo and Level knobs hung over the edge at every size. Checked in browsers and in iPhone and iPad simulators, not on a real one.

### Unverified
- Recalling effect templates over MIDI has been tried in automated tests only, not with a real MIDI controller or on a pedal.

## 1.0.8 - 2026-12-28

### Added
- **Input panel** ([guide](docs/guide/editing.md#input-gain)): click the **IN** tile in the grid for each input's digital gain beside its level after the gain. The PRO's two input gains can now be changed on a real pedal, and an AMP Station's gains and pads too (untried).
- `stompctl input-gain-test`: a check of writing the input gains and putting them back.
- **MIDI bridge: Toggle** ([guide](docs/guide/settings-midi.md)): each press of a footswitch flips a parameter between its two percentages, and every parameter on the same switch flips together.
- **MIDI bridge: amp capture by CC value** ([guide](docs/guide/settings-midi.md)): one CC chooses the amp's capture within the preset. Values 1 to 60 load that slot, 61 the next capture and 62 the previous one. It works in Live mode too.

### Changed
- **More works on a real pedal, ahead of testing** ([list](docs/guide/limits.md#allowed-but-not-tried-on-a-pedal-yet)): applying and importing snapshots, the settings behind Volume, Wah, Virtual Capo and Dual Detune, renaming, deleting and reordering parametric and VxAmp models, ground lift, encoder direction, MIDI address, expression calibration and global controller settings. With Development features on: Library > Levels, and setting, changing or removing the pedal password (USB and Wi-Fi). Installing firmware, the MIDI test and assigning the Live knobs are still refused.
- **MIDI bridge: percentages follow the knob's own curve**, so 50% is the middle of its travel, as on screen. Rules from 0 to 100% still reach the same ends, but on curved parameters (attack, rate, frequency and similar) the values in between, and any other minimum or maximum, now give a different number: check rules you have already set.

### Fixed
- On a phone held upright, the names of the lists in Library > Captures and IRs no longer overlap.
- Library > Captures and IRs said that copying back, renaming and deleting were not possible, and the pedal password card said the app could not unlock a pedal. Both now say what the app does, in every language.
- Exported MIDI bridge rules, and the whole-setup backup, now keep which pedal each rule belongs to. Before, every rule came back on the first pedal.

### Unverified
- None of what is newly allowed "ahead of testing" has been tried on a real pedal. Back up the pedal first.
- The input gains were written to a PRO over USB with the command-line tool, not from the app's own panel, and not over Wi-Fi or Bluetooth.
- Toggle, the curve and choosing the amp capture by CC have been tried in automated tests only, not with a real MIDI controller or on a pedal.

## 1.0.7 - 2026-12-28

### Added
- **Rename a preset**, from its menu in the preset list or in the Library. Tried on a real pedal over USB.
- **Change a preset's LED colour**, under the preset list or in the Library. Tried on a real pedal over USB.
- **Library > Presets**: the presets stored on the pedal, to load, rename, copy or delete ([guide](docs/guide/presets-library.md)).
- **Captures and IRs** lists the pedal's parametric amps, parametric drives and VxAmp models (firmware 2.5.3). They can be seen and chosen; sending files to these lists is not possible yet, and renaming, deleting and reordering them is refused on a real pedal.
- **Bluetooth on Android** ([Android](docs/android.md)): the app asks for the permission when you first press a Bluetooth button, and says what to do if Bluetooth is off or was refused.
- **Library > Levels** evens out the loudness of your presets. Demo and simulator only: it is refused on a real pedal.
- `stompctl`: `rename-preset` and `preset-colour`, and `restore-test`, an experimental check of putting a preset file back on a pedal.

### Changed
- A preset's LED colour must be six hexadecimal digits; anything else is refused before it is sent.

### Unverified
- Renaming and recolouring were tried over USB with the command-line tool, not from the app's own screens, and not over Wi-Fi or Bluetooth. The pedal reported the right colour; nobody has reported looking at the LED.
- Bluetooth on Android was tried between two emulators with a stand-in pedal, never on a real phone or with a real pedal.
- The parametric and VxAmp lists were empty on the pedal used for testing, so they have been seen filled in the simulator only.

## 1.0.6 - 2026-12-24

### Added
- **A menu on phones** ([guide](docs/guide/editing.md)): Library, Settings, your pedals and Disconnect moved from the crowded top row into a menu with words, and the buttons left are bigger.
- **A layout for phones on their side**: the chain and the open block sit side by side, the bottom bar is one row, Live fits the preset, all three footswitches and the F1 to F4 knobs, and the tuner fits on one screen.
- **Swipes on phones and narrow windows** ([guide](docs/guide/editing.md)): from the left edge for the presets (to the left puts them away), and up from the bottom bar for the global volume and preset level (down folds them).
- **Hold a block in Live's Stomp view** for a menu to hide it in this preset ([guide](docs/guide/live-and-tuner.md)).
- Faces view: pinch to zoom on a touch screen.

### Changed
- **Live: tapping a block always switches it**, in the chain row and in the Stomp view. The **Tap blocks** button is gone, and so is its setting: be aware that a tap on a block in Live now changes the pedal.
- **Captures and IRs on phones**: whole names, one list at a time (*On the pedal* or *My library*), and rename, download and delete behind a "…" button on each row. Reordering by dragging is not offered there.
- **Faces view on phones**: the block names have a row of their own, a finger on a plate scrolls the chain instead of turning a knob, and a tap opens the block. With a block open, the names stay above the editor to change block.
- **Live and Stomp keep the main screen's header** ([guide](docs/guide/live-and-tuner.md)), with the Live button lit; press it again to leave (it replaces **Done**). The presets, the library and Settings can be opened from Live. **Controls**, **Stomp**, **Notes** and the tuner are in a row under the header. On a phone the preset is named in the header only, larger.
- The phone menu lights up the setlist and the pedal in use, and the presets button lights up while its drawer is open.
- On a phone, an open block gets most of the screen, the bottom bar shrinks while it is open, the chain's rows are closer together, and the preset summary starts folded.

### Fixed
- The volume and level sliders in the bottom bar shrank to nothing with the presets list open in windows 1200 to 1359 px wide (an 11-inch iPad Pro on its side).
- iPad upright: the preset name was left of the middle of the screen.
- With the editor expanded, a block's last controls were hidden behind the bottom bar and could not be reached.
- The editor's Expand button covered **Templates** on a phone, and both corner buttons covered controls while scrolling.
- The presets drawer on phones and narrow windows started too low and cut across the Grid / Faces choice.
- The presets drawer on phones and narrow windows could only be closed with the button that opened it. A tap beside it, or Esc, now closes it too.
- iPad: a white strip showed along the bottom when the app opened, until the iPad was rotated.
- iPhone, iPad and Android no longer open with "USB serial is not available on this platform".
- The Dynamic Island no longer covers buttons when a phone is on its side, and the top of the screen is no longer left empty there. The iOS app now uses the scene lifecycle, without which iOS 27 reports the wrong safe areas.

### Unverified
- The phone changes: checked in an iPhone simulator and desktop browsers with the demo only, not on a real iPhone, iPad or Android device, or with a real pedal. Switching a block from Live has never been tried on a real pedal.

## 1.0.5 - 2026-12-23

### Added
- **Shrink the bottom bar on small screens** ([guide](docs/guide/editing.md)): on a phone or a narrow window, the arrow in the bar folds away the volume and level sliders and leaves one row with the tempo, Tap, the connection in use, the tuner and the padlock. The choice is kept on this device.

### Changed
- **MIDI parameters are grouped by block** in the MIDI bridge, *Assign a CC to a parameter* and the Live knobs ([guide](docs/guide/settings-midi.md)): Global, Global EQ and Preset first, then each block.

### Fixed
- **Faces view on iPad**: zooming now scales a plate's lettering along with the plate. Before, the text kept its full size, so labels overlapped and knobs ran off the edge.
- Zooming in Faces view keeps the current block in the middle.
- The **Global EQ**'s bands had the same names as the Parametric EQ block's in the MIDI lists, and so did many parameters of blocks that come in pairs (both delays, reverbs and mod engines). Every parameter now has its own name. Existing rules and assignments are unchanged: only the names were wrong.

### Unverified
- The bottom bar and the MIDI lists: checked in a desktop browser with demo data only, not on an iPhone, an iPad, an Android device or a real pedal.
- The Faces view fixes: checked in Safari on an iPad simulator and in desktop Chromium with demo data, not in the installed iPad app, on a real iPad or with a real pedal.

## 1.0.4 - 2026-12-23

### Added
- **Press and hold to type a value** ([guide](docs/guide/editing.md)): holding a dial, slider, fader, faceplate knob or a value for half a second without moving opens its typing box. The hold itself never changes the value.
- **Stomp view in Live** ([guide](docs/guide/live-and-tuner.md)): the **Stomp** button swaps the controls for a board of small faceplates, lit when a block is on and dimmed when it is bypassed. With **Tap blocks** on, tapping one switches it.
- **Choose the blocks on the Stomp board** ([guide](docs/guide/live-and-tuner.md)): **Choose** shows every block, and a tap shows or hides it. Each preset keeps its own choice on this computer; **Save as** copies it. Nothing is written to the pedal.

### Changed
- **Double-clicking a block in the grid only switches it on or off**; a single click opens its parameters. With no editor open, the click waits 0.3 s to be sure it is not a double-click, because opening the editor moves the tiles.
- A tap on an EQ fader or slider track takes effect when it is let go, not when it is pressed.

### Fixed
- Choosing a capture or IR in a block, or adding or replacing an effect, no longer brings up the on-screen keyboard. Tap the search box for it; on a real keyboard, just start typing.

### Unverified
- All of the above is checked in desktop browsers (Chromium and WebKit) with demo data only, not on an iPad, an Android device or a real pedal.

## 1.0.3 - 2026-12-22

### Added
- **Faceplates for Dual Detune, Classic Pitch and Pickup Sim** ([guide](docs/guide/editing.md)): Dual Detune has a row of knobs per voice, Classic Pitch a treadle for its Flex mode, and Pickup Sim a big output dial with the pickup's name on a display. Checked in the browser demo only, not on an iPad or a real pedal.

### Changed
- **The Global EQ looks and works like a parametric EQ** ([guide](docs/guide/editing.md#master-and-global-eq)): each band has its own colour and response under the combined curve, a bell's width (Q) can be dragged on the graph, the filter type is picked by its shape, and the band's controls are knobs whatever control style is set. Checked in the browser demo only.
- **Unlocking a locked pedal now works on a real pedal** (Settings > Device, Development features): unlocking is a login (a token handshake), not a settings write, so it is now allowed over USB and Wi-Fi, while setting, changing or removing the password stays simulator-only. Bluetooth does not report the challenge the handshake needs, so it is USB and Wi-Fi only. Not yet confirmed on hardware.

### Fixed
- **Live state keeps up with changes made on the pedal.** The pedal reports each change once, to whichever read takes it first; a write only read back its own value and dropped any change riding with the reply, so a block toggled by hand (most visibly in Live, where the main poll is paused) could be swallowed and never shown. Writes now harvest the whole reply and apply those changes. Verified against the simulator and unit tests; the hardware timing that first showed it is not reproducible here.

### Unverified
- Unlocking a real pedal is enabled but not yet confirmed on hardware (USB and Wi-Fi; Bluetooth cannot do it, as it does not report the challenge). Setting, changing or removing a password stays refused on a real pedal.
- The new faceplates and the Global EQ are checked in the browser demo only, not on an iPad or a real pedal.

## 1.0.2 - 2026-12-22

### Added
- **Unlock a locked pedal** (Settings > Device): when a pedal has a password, the card now takes the password and unlocks it so the pedal can be used, finishing the lock support started in 1.0.1. Tested against the simulator only.

### Fixed
- **Settings: the section list fits on narrow screens.** Below 899 px the side list was a fixed 80 px and clipped the longer labels; it now flexes to fit.

### Changed
- Dependency updates (mdns-sd, if-addrs, and grouped Rust and UI minor and patch bumps).

### Unverified
- Unlocking a pedal is tested against the simulator only; on a real pedal it stays refused on every connection (USB, Wi-Fi, Bluetooth) by the same gate as setting the password, until it is confirmed on hardware.

## 1.0.1 - 2026-12-22

### Added
- **Hands-free screens from MIDI** ([guide](docs/guide/settings-midi.md)): a MIDI bridge rule can go into Live mode and back (one switch, or separate ones), open or close the tuner, show the song's notes in Live mode, or go round the editor, Live mode and the tuner. Nothing is written to the pedal for them (closing the tuner turns its tuner off, as Done does). Tested with the simulator only.
- **MIDI strip in Live mode** ([guide](docs/guide/live-and-tuner.md)): the MIDI inputs the bridge has open, by name, with Start and Stop, in the desktop and iPad apps once there is a bridge rule.
- **Pedal password** (Settings > Device): in the demo and simulator, see whether a password is set and set, change or remove it. On a real pedal the card is read-only (Development features only) and now shows when the pedal is locked, read from the reply token line; the app cannot yet log in to a locked pedal, so it cannot change the password there.

### Fixed
- **A way back from "Add another pedal".** The new pedal's start screen has a **Back to …** button that returns to the pedal you were on and drops the empty slot. Before, the only way out was the small pedal menu in the corner, which a tester missed on an iPad and had to quit the app.
- **iPad: the Bluetooth MIDI screen's Done button is now at the top left.** A tester found no way out of the screen and had to quit the app. In the simulator, Done shows and closes the screen; not yet checked on a real iPad.

### Unverified
- The MIDI screen actions and the Live MIDI strip are tested against the simulator only, not on a pedal or with a physical MIDI source.
- The pedal password is refused on every real connection; logging in to a locked pedal is not implemented, so lock state over Bluetooth shows as unknown.
- The iPad Bluetooth MIDI Done button was checked in the simulator, not on a real iPad.

## 1.0.0 - 2026-12-20

First release for the App Store (iPhone and iPad, free). The app and the pedal protocol are unchanged in this release; the version number marks the App Store release, not a change of compatibility.

### Added
- **Faceplates for more effects** ([guide](docs/guide/editing.md)): restyled faces for the reverb (type on a segment display and rotary), chorus, graphic EQ, phaser, delay (time on a 14-segment display), Virtual Capo (pitch shifter), overdrive, flanger, both compressors and the noise gate. Values are not printed on a faceplate any more: double-click or right-click a knob or fader (or press Enter on it) to type a value while editing is on; with editing off the value shows for a moment, and hovering shows it. Drawn from the same parameters as the dials; only seen in the demo and the simulator, not checked against a pedal on every block.
- **A privacy policy page** for the App Store listing (<https://cardinal252.github.io/stomp-control/privacy.html>): the app collects no data and has no analytics.

### Fixed
- **iPad: the toolbar no longer sits under the status bar.** The clock and Wi-Fi icons were drawn over the toolbar buttons because the device's top inset was only applied on phone widths.
- **iPad portrait and narrow windows (900 to 1199 px): the bottom-bar sliders are usable again.** Global volume and Preset level were squeezed to about 30 px, so the thumb covered the value. Each label now sits above its slider and the bar stays on one row from 1024 px (it is 8 px taller); narrower than that it wraps instead of squeezing. Checked in the iPad Pro 13-inch simulator (iOS 26.5) in demo mode; not checked on a real iPad or in desktop windows of this width.

### Unverified
- iPhone and iPad: only Bluetooth has been tried on an iOS device by the developer; USB is not offered there. The faceplate fonts (script logos) have not been checked on iPad, Android, Windows or Linux.

## 0.9.17 - 2026-12-19

### Added
- **StompStation Core: "Used by N presets" and the missing-capture warning** in Captures and IRs, as on a PRO with firmware 2.5.3. The Core reports the same list in another place, which the app now reads too. Read from a Core 1.0.8 unit report; not yet seen in the app on a Core.

### Fixed
- **StompStation Core:** the four Assign settings it sends with a stray backslash are read instead of skipped.
- **Connecting over Bluetooth:** once the pedal is found, the start screen says so while the link is made (macOS took up to 21 s in a Core user's log) instead of "still looking", so it is clearer to keep waiting.
- Diagnostics say when a finished connect was dropped because a disconnect or another connect came while it was opening, no longer list lines that could not be read as missing too, and say what happened at the last Wi-Fi address in plain words.

## 0.9.16 - 2026-12-19

### Added
- **Which presets use each capture or IR** ([guide](docs/guide/models-irs.md#captures-and-irs-tone3000)): on a StompStation PRO with firmware 2.5.3, the pedal reports the capture and IRs each stored preset uses. **On the pedal** in Captures and IRs now shows "Used by N presets" under each capture or IR (the presets on hover), keeps it in view while renaming, and the delete question names those presets. The pedal sends this list only when the app connects, so after you save, move, copy or delete a preset the counts are hidden until you reconnect, rather than shown out of date. Units that do not report it (older firmware, Core, AMP Station) show nothing new.
- **Presets that use a capture or IR no longer on the pedal are flagged** in each list, with the preset and the missing name, and how to fix one (load it, choose another, save). On the developer's PRO this found 7 presets naming a removed drive capture and 2 naming a removed IR.

### Changed
- **Firmware 2.5.3: the amp, drive and Dual Amp offer one model picker.** 2.5.3 adds Parametric NAM, with a second model picker switched by the block's new Type setting; the editor showed both, the second always empty. It now offers only the one the Type uses. The twelve Parametric NAM parameters are not shown yet: no Parametric NAM model has been seen on a pedal.
- **Diagnostics and unit reports say more about an unknown unit:** why each line the unit sent could not be read (the reason and where, never the text), the details of settings of a kind the app does not know yet, and up to 100 missing sections instead of 40.
- `stompctl`: commands whose writes are already enabled on a real pedal need only `--allow-write`; `--experimental` is still needed for the rest.

### Fixed
- A read the pedal refuses no longer marks the connection broken, which stopped the MIDI bridge; only a timeout or a lost link does.
- `stompctl latency` and `latency-batch` with a count of 0 crashed; they now say the count must be at least 1.
- The simulator (`stompsim`) no longer logs Wi-Fi details or the session token.
- **A lost Bluetooth link now counts as a lost connection.** A dropped link was reported as a different kind of error, so the MIDI bridge and the tuner kept trying to write to it. Not yet tried with a real pedal over Bluetooth.

Read on a real PRO (firmware 2.5.3, over USB, read only). Not yet seen: what the pedal plays for a preset whose capture is gone, and renaming or deleting from the list on a real pedal with these counts shown.

## 0.9.15 - 2026-12-19

### Added
- **Several pedals at once** ([guide](docs/guide/presets-library.md#several-pedals)): up to 8, each over its own USB, Wi-Fi or Bluetooth connection (one at a time over Bluetooth). The square **+** at the top right adds a pedal; with two or more it becomes a pedals menu to switch between them, remove any of them, or add another. Each pedal keeps its own presets, edits, undo history and setlists; the Library, effect templates and MIDI bridge rules are shared, so a snapshot or template kept from one pedal can be applied on another. The same pedal cannot be opened twice, and two pedals with the same name show their number.
- **MIDI bridge rules per pedal** ([guide](docs/guide/settings-midi.md#midi-control)): with several pedals open, each rule names the pedal it moves or whose setlists it steps; one CC can drive several pedals. Rules files carry the pedal.
- **Rig setlists:** a setlist song can choose a preset on each other connected pedal; playing the song switches them all at once. A pedal that is not connected, lacks the preset or has unsaved edits is left as it is, and the screen says why. Setlist files carry the choices.

### Changed
- **Setlists are kept per unit**, so two pedals of the same model no longer share one list. Each unit starts from the setlists you had for its model the first time it connects after updating.
- Stepping through a setlist goes by song rather than by preset name, so a setlist that uses one preset twice lands on the right song.

Tried with simulated pedals on macOS only: not yet with two real pedals at once, a Bluetooth pedal alongside others, or on Windows, Linux, iPad or Android.

## 0.9.14 - 2026-12-18

### Added
- **Setlist actions in the MIDI bridge** ([guide](docs/guide/settings-midi.md#midi-control)): a bridge rule can go to the next, previous, first or last song, to song N, to setlist N, to the next or previous setlist, or to the song matching a program change (PC 0 = song 1), instead of moving a parameter. Actions run on a press (a CC at 64 or more, a note, or a program change) and choose the song's preset as if you picked it. Rules files carry them. Tested through the macOS IAC loopback port and with the simulator; not yet tried with a real controller or on a pedal.

### Changed
- **An AMP Station works over Wi-Fi.** A user's log showed one found on the network and connected over Wi-Fi in about 2.5 s (about 7 s over Bluetooth), with presets and the tuner working. 0.9.13 said an AMP Station could never be found on the network; that was wrong. Connecting to any unit over Wi-Fi now counts it as having Wi-Fi, so the next start screen no longer cuts the network wait short for it.
- **Live shows four dials on an AMP Station.** Its amp has only Gain, so Live showed one dial; it now uses the EQ's Low, Mid and Treble for the other three. Whether the unit's own knobs move them has not been seen.

### Fixed
- **Saved presets no longer carry an AMP Station's global tempo or IN 2 volume.** They were stored in every preset in the library and in backups, so applying one could reset the unit's tempo. They are no longer saved, and are skipped when an older saved preset or backup is applied. IN 2 volume being a global setting is inferred from one user's backup. Not yet tried on a real AMP Station.

## 0.9.13 - 2026-12-18

### Added
- **Diagnostics list every USB serial port the scan sees**, with its USB vendor and product IDs, maker and product name, and whether the app recognised it as a pedal. A unit that uses another USB chip, or needs a driver, now shows up in a user's log instead of being invisible. Serial numbers and port names are never logged. Not yet tried with a Core or AMP Station.
- **Diagnostics say whether the connected unit has Wi-Fi settings.** An AMP Station has none, so it can never be found on the network.
- **Nicknames for units** (Settings > Device): name the connected pedal on this device, and the start screen shows that name for it when it is found over Wi-Fi. Kept in the app only, never sent to the pedal, and tied to a short hash of the unit's ID (the ID itself is never stored or shown). Not yet tried in the app with a real pedal.
- **The app remembers the last Wi-Fi address that connected** and fills it in on the start screen. It also tries that address directly while it looks for the pedal, so a pedal whose announcements do not get through can still be found. If the pedal has moved to a new address, connecting with the filled-in one looks for it on the network instead of failing. Kept in `wifi.json` in the app's data folder on this device only.
- **Sweep of the local network when the pedal cannot be found.** If no pedal announces itself, the last address does not answer and nothing is on USB, the app asks each address on this computer's private network (at most 253 of them, on at most two networks; VPN, container and virtual-machine networks are left out) for its name, on the ports pedals have been heard on before. It only reads the unit's name. With no port learned yet (no pedal ever found or connected over Wi-Fi), there is no sweep. Connecting over Wi-Fi without an address does the same. Diagnostics count how many addresses were asked and answered, without names. Tried on a real StompStation PRO (firmware 2.5.3) over Wi-Fi on 2026-12-18: `stompctl sweep 8080` found it by name in about 1.2 s, three times out of three, and the pedal answered normally straight afterwards; in the same session two of five announcement scans missed it. Not yet tried in the app itself, with a changed address, or on iPad, Android, Windows or Linux.

### Changed
- **The start screen does not wait 9 s on the network for a unit without Wi-Fi.** When the last unit connected (not the simulator) had no Wi-Fi settings, the network scan listens 3 s as when a pedal is on USB, and the log says why (the last address and the sweep are still tried). The app's periodic look for other connections does the same for the unit that is connected.

### Fixed
- **The start screen no longer shows a Wi-Fi pedal's full device id.** A pedal found by its network announcement was listed under the announcement's name, which on a real PRO contains the whole device id; it is now listed as "StompStation" (its real name appears once connected), and `stompctl scan` prints the same.

## 0.9.12 - 2026-12-17

### Changed
- **The network scan waits longer for a slow pedal and says what it heard.** With nothing on USB, the start screen now listens up to 9 s for a pedal on the network while none has answered (the Bluetooth scan waits up to 6 s) (3 s when a pedal is plugged in, so the list is not held up). Diagnostics now record why a network scan failed, how long it listened, and how many network services it heard, how many looked like a pedal and how many others carry a MAC address in their announcement (a hint that a unit announces itself under a name the app does not recognise). Counts only: other devices' names are never logged. Not yet tried on a real pedal or a Core or AMP Station.

### Fixed
- A network scan that could not start browsing left its background listener running; it is now stopped.

## 0.9.11 - 2026-12-17

### Changed
- **The app is now called Stomp Control** (window title, start screen in all seven languages, TONE3000 sign-in page, diagnostics and unit report, release titles). The project moved to `cardinal252/stomp-control`, and updates now come from there. The app's identifier is unchanged, so installs and settings carry over; updating from 0.9.10 relies on GitHub forwarding the old address.
- **Effect templates work on a real pedal.** Templates are kept in the app only (the pedal has no such feature), and recalling or placing one sends ordinary effect settings and chain edits, which the pedal already accepts, so the app no longer refuses it. Not yet tried on a pedal.
- **The guide says what has been confirmed on a real pedal** (2026-12-17): parallel routing, Wi-Fi, saving presets, and sending captures and IRs. MIDI into the pedal is still being tested.

### Added
- **The user guide is a website** with search and a getting-started page: [cardinal252.github.io/stomp-control](https://cardinal252.github.io/stomp-control/). The chapters are still the ones in `docs/guide`.

### Fixed
- **The pedal's MIDI channel is shown as 1 to 16** (Settings > MIDI), not 0 to 15 as the pedal stores it. The value sent is unchanged: channel 1 is still the pedal's 0.

## 0.9.10 - 2026-12-16

### Added
- **AMP Station (the original StompStation): the editor shows its effects.** It has no router, so the chain is built from its fixed effects and is read-only: select a block to edit it or switch it on or off; nothing can be moved, added or removed. Not yet tried on a real AMP Station.
- **Diagnostics describe the connected unit.** After a connect the log lists the unit's name and firmware, lines it sent that could not be read, and how its tree differs from a StompStation PRO's (names, types and ranges, never values). Bluetooth scans log how many devices were heard and how long the pedal took to appear. This is how a Core or AMP Station can be supported from a user's log.

### Fixed
- **A StompStation Core missed by the Bluetooth scan on the start screen.** The scan now keeps listening up to 6 s while no pedal has been heard (a Core took 3.8 s to appear in a user's log). Not tried with a Core.
- **The AMP Station counts as one footswitch** (it has one bypass or A/B switch), so its presets are numbered without banks.
- **USB pedals on the start screen are called "StompStation"**, not "StompStation PRO": the model is only known after connecting.
- **The firmware check no longer sends an AMP Station (or any unit that is neither PRO nor Core) to the PRO's firmware page.** Settings > About says why the check and install are not offered for it.

## 0.9.9 - 2026-12-16

### Added
- **Bluetooth MIDI… in the MIDI bridge.** On iPad and iPhone it opens Apple's Bluetooth MIDI screen inside the app, which is where iPadOS connects Bluetooth MIDI controllers (not Settings > Bluetooth); on macOS it opens Audio MIDI Setup. The port list is read again afterwards. Not tried with a real Bluetooth MIDI controller or on a real iPad.

## 0.9.8 - 2026-12-11

### Added
- **Firmware install (Development features, simulator only).** Settings > About > Pedal firmware can choose a `.upd` file (or the vendor's zip) and send it to a pedal in update mode, with progress; `stompctl firmware-update FILE [check]` does the same from the command line. The format was recorded from VoidX over USB; our sender is **refused on a real pedal** until it has been tried on one. Not tried on a pedal.
- **Unit report from the start screen** (*Trouble connecting?*): pick USB, Bluetooth or Wi-Fi and it reads the unit once without connecting the app and notes what failed, so a unit the app cannot use still gives something to send. Read only; refused while a unit is connected. Not yet tried on a real unit.

### Changed
- **Five things are no longer behind Development features:** effect templates (Templates menu, the Library's Effects tab and the picker's Templates group), editing the CC numbers on Settings > MIDI, choosing a capture or IR (the model picker), the Settings > Chain actions, and the MIDI test. This only shows the controls: the write policy is unchanged, so on a real pedal the app still refuses a CC edit and the MIDI test and says why (model select was already confirmed over USB). The Chain actions (Clear chain, Load default) are not built: they only say "Not enabled yet." The factory reset (Danger zone), Live knob assignment, whole-setup backup and the firmware card stay behind Development features.
- **The Pedal firmware card (Settings > About) is now a Development feature.** It shows only with *Development features* on, and the startup look at the vendor's page happens only then. The check itself is unchanged and still read-only.

## 0.9.7 - 2026-12-09

### Changed
- **Captures and IRs moved from Settings to the Library, and rebuilt.** The Library sheet has a **Captures and IRs** tab and a separate **TONE3000** tab. Captures and IRs shows your files beside the pedal's slots in one screen, with a tab each for Amp captures, Drive captures and IRs; drag a file onto an empty slot to send it. The capture in use is an orange **Revert** pill when it differs from the preset's saved one. Settings no longer has an entry for it.

### Fixed
- **IR upload on current firmware.** The IR list's data piece size (its `chunk` field) is now followed: it is 1024 on a pedal read 2026-12-09 and was 128 in older captures. Sending 128-byte pieces made the pedal refuse the upload at the first data piece (nothing was written); with 1024 an IR went in on the real pedal.

### Added
- **Info panel on library files.** An info button on each file opens its own name (shown in the list instead of the file's name, and used as the default name on the pedal), tags, note, file name and size and where it came from. A **Select all** tickbox sits above the list.
- **`stompctl rename-model-long`** (experimental): renames with a name up to 127 characters, to find the pedal's real name limit.
- **Manage what is on the pedal.** Each filled slot in the pedal list is dragged to a new place to reorder it, and has buttons to rename it, delete it (asks first) and, for amp and drive captures, copy it off the pedal into the library (folder **From pedal**). The requests are what VoidX sent, captured 2026-12-09. Tried on a real pedal over USB (2026-12-09, throwaway captures): copy-off, rename, reorder (a swap and a three-slot move) and delete all worked and left the rest of the list untouched, so they are **on for amp captures, drive captures and IRs**. (Uploading a capture to the drive list, and copying one off it, were also tried on the pedal and worked.) IRs cannot be copied off (what the pedal returns for them was never captured). `stompctl pull-capture`, `rename-capture`, `delete-capture` and `move-capture` do the same from the command line.
- **Folders in My library.** Captures and IRs can sit in folders (one level) inside the library: zip imports keep the folder each file was in, or use the zip's name; a folder button on each row (or **Move selected**) moves files into an existing or new folder, and the empty name takes them back out. Folders fold shut, an emptied folder disappears, and notes and tags follow the file. They are real folders under the library folder; the pedal has none.
- **Multi-select send.** Tick files in My library and **Send selected** fills the next empty slots with just those.
- **Presets import from zips.** Library > Snapshots > Import file… takes several `.json` preset or backup files and `.zip` archives of them at once; files in a zip that are not presets are counted and skipped. The presets sidebar's import button takes zips too, and importing several files no longer stops at the first one that is not a preset.
- **Bulk add and send of captures and IRs.** My library has **Add files…**: pick several `.nam`, `.wav` or `.zip` files (zips are read, with zip-slip, size and entry-count limits) and they are sorted into captures and IRs by extension. **Send all new captures** and **Send all new IRs** fill the next empty slots one after another. Uploading `.nam` captures to the pedal is enabled: the upload format was decoded from a VoidX capture and confirmed over USB 2026-12-09 (four captures sent, one played). `stompctl send-capture` and `stompctl select-capture` are the command-line versions.
- **On the pedal tab** is a numbered slot table per list with a filter and a **Use** button that loads a capture or IR into the editor (capture select confirmed over USB 2026-12-09). Rename, delete, reorder and copy-off are listed under "Manage what is on the pedal".
- **Unit report** (Settings > About): saves or copies a text file describing the connected unit (name, firmware, the node tree and which nodes the app expects but the unit lacks) with an optional note, so a StompStation Core, PRO or Original can be sent to the developer for support. Made from what the app has already read; it sends nothing. The licence key, passwords, Wi-Fi network and password, device id, alias and your preset names are removed before the text exists. Not yet tried in the desktop app on a pedal.
- **Firmware check for the Core**: a connected Core is compared with the vendor's StompStation Core page (`s_core_*` downloads). Read only; the app still does not install firmware.

## 0.9.6 - 2026-12-08

### Changed
- **Backups mute the pedal.** A whole-pedal backup, or exporting chosen presets, sets the global volume to its minimum while it steps through the presets and puts it back afterwards (also if the backup fails or is cancelled). If putting it back fails the app says the pedal may still be muted. Tested against the simulator; a community tester is trying it on a real pedal with 0.9.6, so it is unconfirmed until they report.

### Fixed
- **The app stopped following the pedal.** The pedal gives each change to whichever read arrives first, whatever path it names, and the app's level-meter reads (every 150 ms over USB) took changes before the main refresh could see them, so a knob or block moved on the pedal showed late or never (the app could end up on an old value). The meter read now reads the app's values first in the same request and applies what it finds. Found by reading the real pedal over USB (a meter read first hid the change, a `root\\app` read first returned it) and covered by a store test; after the fix the app followed the volume knob, a block switched on and off, and other parameters on a real pedal over USB (checked by the user on 0.9.6); not tried over Bluetooth or Wi-Fi.

## 0.9.5 - 2026-12-08

### Known issue
- **The app can miss changes made on the pedal** (a knob or block moved on the pedal shows late, or never). The level meters read the pedal every 150 ms over USB and took changes before the main refresh saw them. Fixed in 0.9.6; update to that.

### Fixed
- **The app could miss a change made on the pedal.** The pedal reports each change only once. If the app's background read arrived while it was busy with a preset or chain operation, the app threw the reply away and never showed that change (for example a block switched on or off on the pedal) until it changed again. The changes are now kept and shown on the next read, unless you have changed that value yourself in the meantime. Covered by a store test with a simulated reply; not tried on a real pedal, so unverified there, over Bluetooth, or on iPad and Android.

### Added
- **Update banner while connected.** When a newer version is available, a banner with Download and Later now shows above the editor, not only on the connect screen. Component test only; the real updater was not run.

### Tests
- Poll test for a change held back during an operation; component tests for the update banner. No pedal writes.

## 0.9.4 - 2026-12-08

### Known issue
- **The app can miss changes made on the pedal** (a knob or block moved on the pedal shows late, or never). The level meters read the pedal every 150 ms over USB and took changes before the main refresh saw them. Fixed in 0.9.6; update to that.

### Added
- **Settings icons and keys.** Each section in the Settings list now has an icon, and the list works from the keyboard like the effects chain: Up/Down step through the sections, Cmd/Ctrl+, moves focus into the section's controls, and Esc goes back to the list and then closes Settings (an open dialog, the Models and IRs sheet or the Library takes the Esc first). Settings opens with focus on the current section. Tried in a desktop browser with the demo only; not tried with a screen reader, on a real pedal, on Windows or Linux, or on an iPad or Android device. No new text and no pedal writes.

### Tests
- Component tests for the icons (drawn as SVG), Up/Down, Cmd+, and the two-step Esc.

## 0.9.3 - 2026-12-08

### Known issue
- **The app can miss changes made on the pedal** (a knob or block moved on the pedal shows late, or never). The level meters read the pedal every 150 ms over USB and took changes before the main refresh saw them. Fixed in 0.9.6; update to that.

### Fixed
- **Connect and disconnect races.** Disconnecting while a connection is still opening now cancels it instead of letting the pedal reappear a moment later; a second connect request waits for the one in flight; and a command queued before a disconnect or a newer connect is refused rather than run on the wrong connection. Closing the window no longer waits for a stuck request. Covered by simulator and fake-transport tests; not yet tried on a real pedal, over Bluetooth, or on Windows, Linux, iPad or Android.
- A Wi-Fi pedal that closes the connection is now reported as a dropped link (an I/O error), so the app marks the link broken like it does for other lost connections.

### Changed
- The release workflow uses `tauri-apps/tauri-action` v1. Not yet run on a real release build: check that the update feed (`latest.json`) is still produced and that the in-app updater finds the new version.

### Tests
- Fault-injection tests: scripted client faults, real TCP wire faults and a Bluetooth drop (fake worker). No new pedal writes.

## 0.9.2 - 2026-12-08

### Known issue
- **The app can miss changes made on the pedal** (a knob or block moved on the pedal shows late, or never). The level meters read the pedal every 150 ms over USB and took changes before the main refresh saw them. Fixed in 0.9.6; update to that.

### Added
- **Command palette** (Ctrl/Cmd+K): find actions, blocks and presets by typing; write actions are greyed with the reason while editing is locked.
- **Live: tap blocks** (Live header, off by default): the chain pills become buttons that switch a block on or off, the only write Live allows while editing is locked.
- **Headphones** (Settings > Input and output): Stereo / Mono / L as plain options with a note, and the write is allowed on the pedal after a controlled USB test (set, read back, restored). What Mono / L sounds like is unverified.
- **App updates on the connection screen** (desktop): with no pedal connected, a newer app version is offered with *Download* and *Later*; downloading is separate from installing and nothing restarts without a click. Not yet tried end to end with a real signed release.
- **Level meters** (top bar, wide layout): input and output peaks with a 2 s peak hold, read-only. The pedal's meter nodes are not yet checked on hardware.
- **Preset summary** (under the preset list): volume, tempo, footswitch LED colour and which blocks are on for the loaded preset. Read-only.
- **Room on the pedal** (Models and IRs): slot counts next to the files you could send, and a bar per list on the pedal tab.
- **Bluetooth signal** on the connect screen, in words and dBm. Wi-Fi and USB show none.
- **Settings list** has group headings and a one-line description under each section.
- **Firmware check** (Settings > About > Pedal firmware): compares the connected pedal's firmware with the versions on the vendor's StompStation PRO page and says whether a newer one is listed; with *Check for updates at start* on it looks when About is opened. It reads that page only: it downloads no firmware, writes nothing to the pedal and opens the vendor's page for you to follow their guide. The app does not install firmware yet (the update commands have never been captured). Tried against the live page's links only; not run in the desktop app on a pedal.

## 0.9.1 - 2026-12-07

### Changed
- **Settings text in every language.** The pedal's own labels on the Input and output, Controllers, Tuner and Chain pages are now translated (for example "Digitale Verstärkung (Eingang 1)", "Vorderer Pedalanschlag", "Kette löschen"), as are the Yes/No and encoder direction values. The controller address reads "CC number" while the source is MIDI CC. German comes from a customer's review; the other languages are still drafts.
- The controller CC number shows as a whole number (32, not 32.0); the measured tuner frequency and the reference pitch show "Hz".

### Fixed
- In-app updates found nothing because GitHub marked v0.7.7 as the latest release, so the update feed served 0.7.7. A new workflow (`latest.yml`) now marks the highest version as Latest whenever a release is published.

## 0.9.0 - 2026-12-07

### Added
- **Language support:** the whole interface can be shown in German, Dutch, Italian, French, Spanish or Czech (Settings > Theme > Language; "Auto" follows the system). The translations are machine-made drafts that need a native speaker's review; English is the fallback for anything missing. Rust and Tauri messages and the user guide are not translated yet (docs/i18n.md).
- **Batched writes.** Several parameters written together (a MIDI bridge sweep, an effect template, undo, A/B compare) are sent to the pedal as one message of up to 16 writes instead of one round trip each; Live mode's four dials are re-read in one message too. Measured over USB: 2 to 16 writes took the time of one (about 21 ms). `stompctl latency-batch` repeats the measurement. Not measured over Wi-Fi or Bluetooth.

### Fixed
- Firmware 2.5.3 over USB runs consecutive `read` answers together on one line; they are now split into their records, so refreshes and Live no longer miss values. Not tried over Wi-Fi or Bluetooth.
- A Svelte warning about the transport list in the footer.
- The main poll of the pedal pauses while the window is hidden, and the tuner skips redraws when nothing changed, so a background window no longer keeps talking to the pedal.

### Known gaps
- If the connection fails part way through a batch of more than 16 writes, the whole batch is reported as failed although the first 16 were sent (the link is marked broken either way).

## 0.8.0 - 2026-12-07

### Added
- **MIDI bridge listens on all inputs.** Every computer MIDI input port is listened on at once (untick any you do not want), so several controllers, a USB hub or a chained or merged port work; rules still match channel and CC, so controllers need different channels. Not tested with two physical controllers. Whether the pedal's own USB port can host a MIDI hub is untested and not claimed.
- **Per-band EQ resets (#20).** In the Parametric EQ block and the Global EQ, each band has **Reset gain to 0 dB** (gain only; hidden for LP/HP cuts) and **Reset band** (gain, frequency, Q, type and slope back to the pedal's defaults), as buttons and on the right-click or Menu-key menu. The block's reset is one undo step and marks the preset Edited without saving; the Global EQ is device-wide so it is not in undo. Simulator and tests only: writing the Global EQ from this app is unverified on a real pedal.
- **Whole-setup backup** (Settings > Device > Whole setup, behind Settings > About > Development features until tried on a pedal): one `.stompbundle.json` file with Library snapshots and notes, setlists with song notes and PDFs, MIDI bridge rules, model and IR notes and effect templates, and optionally every pedal preset. A manifest in the file lists what it holds and what it leaves out (F1-F4 and controller mappings, MIDI port names, Wi-Fi and licence details, unsaved edits, the model files themselves). Restoring shows a preview first: what would be added, what is already here, setlist presets and bridge targets the connected pedal lacks, models it does not hold. Nothing is replaced and nothing is written to the pedal; pedal presets come back as Library snapshots. The individual exports still work on their own. Not tried on a real pedal, iPad or Android.

### Changed
- **Icon-only controls.** The connection types (USB, Wi-Fi, Bluetooth), the Tuner, Save and Disconnect are icons now, with their names and state in the tooltip and accessible name. The connection in use is a solid green disc. The Tuner is a tuning fork the size of the edit lock, here and in Live.
- Plain arrow keys move the focus between chain blocks; Shift+arrow reorders them.
- At tablet width the footer no longer overflows: the Tuner and the edit lock stay on screen.

### Fixed
- Escape with an EQ band menu open closed the whole editor as well; it now closes only the menu.
- A setup file over the size limit named the file twice in its error.
- A one-song setlist in Live read "1 songs".
- Updated serde_json to 1.0.157 (RUSTSEC-2026-0649 and -0650).

## 0.7.7 - 2026-12-06

### Added
- **PDFs on setlist songs:** attach a PDF chart or lyrics to a song in Library > Setlists; Live shows it in the notes view. The file is kept on this device only, and travels inside a setlist export (as far as the file size limit allows).
- **Export and import** of MIDI bridge rules (without the MIDI port) and of setlists, as JSON files, to move a setup between a desktop, an iPad and an iPhone.
- **Phone layout:** a two-row header, compact footer, a chain grid that fits, a Settings strip and one-row Live footswitches with two-line names.

### Fixed
- A PDF is drawn with limits (60 pages, 16 megapixels a page), since setlist files can carry PDFs from anyone.
- Imported setlists never overwrite existing ones, and a PDF in a file is checked by content before it is kept.

## 0.7.6 - 2026-12-06

### Added
- **MIDI bridge: tuner on/off.** A bridge rule can now target the pedal's global tuner switch (CC 127 turns it on, 0 turns it off), offered only when the pedal has that node. The tuner's reference pitch and level stay out of reach. Not yet tried through the bridge on a pedal.
- `stompctl timing`, `read-sizes` and `probe-list`: read-only tools that print sizes, timings and paths (never values) for working out faster connects. Findings are in docs/protocol.md: a full `browse` takes about 4.7 s over Bluetooth against 113 ms over USB, and a `read` of a container behaves as a change feed (confirmed on USB).

### Fixed
- The iPad and Android builds failed in 0.7.5 (the updater permission was granted on every platform, but the updater is desktop only). It is now a desktop-only capability. The iOS target compiles; the Android build was not run locally.

## 0.7.5 - 2026-12-06

### Added
- **In-app updates (desktop):** Settings > About > Updates checks the GitHub release feed and installs a newer version on request (nothing downloads until you ask). Updates are accepted only if signed with the project key; release builds now sign them. Needs a published (not draft) release to be seen. The iPad and Android apps still update through TestFlight and the APK. Not yet tried end to end: the first real update will be from 0.7.5 to the next release.

## 0.7.4 - 2026-12-06

### Fixed
- Pedals on firmware 2.5.3 (seen over USB and Bluetooth) begin every reply with a `token <hex> n` line; it is now dropped before parsing, so those replies read correctly. A reply that is only a token line is kept. Not yet tried on a 2.5.3 pedal.

### Changed
- iOS: the app opts out of running on a Mac as an iPad app, so TestFlight on a Mac no longer offers it.

## 0.7.3 - 2026-12-06

### Added
- **Diagnostics:** an opt-in, in-memory log of the scan, each connect step with timings, every request with a short preview of its reply, and the Bluetooth steps. Start it from the start screen ("Having trouble connecting?") or Settings > About; Copy log or Save log to send it to us. The licence, `key`, `pwd`, `wifi` values and the device id are never recorded. Not yet checked on iOS, Android or a real pedal.
- **MIDI bridge on iPad** (CoreMIDI); Android keeps the not-available stub.

### Changed
- The README is now a short overview, with a user guide under `docs/guide` (MIDI control, limits, troubleshooting, shortcuts).

## 0.7.2 - 2026-12-06

### Added
- **Effect templates:** keep one effect's settings (say a delay) from its **Templates** menu and recall them onto the same kind of effect in any preset, or add one from Add effect, which places a free block and applies the settings. Library > Effects renames, exports, imports and deletes them. Behind Settings > About > Development features, and simulator only until tried on a pedal (docs/write-policy.md).

### Internal
- More guards and tests for the MIDI bridge, tuner, core client and Tauri commands; a Faces end-to-end test.

## 0.7.1 - 2026-12-06

### Changed
- Live with a setlist: the big arrows now step songs like the Song buttons and the arrow keys (they stepped presets, which looked broken), and from a preset outside the setlist, back goes to the last song. The next-song line no longer shows its note.

### Added
- **Global EQ** (Master block, reached from the OUT tile): a switch and four parametric bands (gain, frequency, Q and type: low and high shelf, low and high cut, bell) drawn as one curve you can drag, stored on the pedal and not part of a preset. Found by recording VoidX against the real pedal (`root\app\output\global_eq`, firmware 2.2.4) and tried on the real pedal by the author; the hidden slope settings are not exposed.
- **Big note editor:** a song note in Library > Setlists opens full screen for editing (the expand button beside the note box), for lyrics and charts.
- **Setlist picker in Live:** choose which setlist is in Live, or none to step through the presets, without leaving Live.
- **Faces view of the signal chain:** a Grid / Faces toggle above the chain (remembered). Faces shows every block as its faceplate, in signal order, in a sideways-scrolling strip: the centred plate snaps in, a chip rail jumps to a block, and the arrows or arrow keys step along. Plates are drawn at 75 % with zoom buttons (50 % to 125 %, or Ctrl/Cmd and the wheel). Blocks in parallel stack in one column, each with its own connector to a bus on either side. Cab IR is drawn as a speaker. Design: `design/ChainScroll.dc.html`.

### Fixed
- Faces view: the Dual Amp's second plate is stacked below the first, and switching a block on or off no longer moves its plate or the wires between columns.
- MIDI bridge: stops on a page reload, does not write to a link already marked broken, writes at most every 40 ms, skips values the pedal already has, and uses less CPU while idle.
- TONE3000: downloads stream to a file instead of memory, the screen reuses the tone it already fetched, and status, library and delete no longer block the interface.
- The tuner and bridge listeners are released when a start fails or is replaced.
- Sending an IR shows progress on the Send button (each acknowledged chunk).

### Internal
- The Tauri shell, the TONE3000 module, the core client and the UI store are split into smaller modules; no change in behaviour.

## 0.6.0 - 2026-12-06

### Added
- **Undo and redo** (Header, or Cmd/Ctrl+Z and Cmd/Ctrl+Shift+Z): one step per edited parameter burst, chain edit or applied snapshot, up to 200, re-sent through the normal checked writes. Undoing back to the saved state clears "Edited".
- **A/B compare** (Header "A/B", Cmd/Ctrl+Shift+B): flip between the preset as last saved and your unsaved edits.
- **Library** (Header, books icon): keep the sound on screen as a snapshot, import and export `.stomppreset.json` and `.stompbackup.json` files, compare a snapshot with the current sound, apply it to the current preset or create a preset from it, and review what changed from the saved state. Imports are validated; applying lists what it skipped.
- **Backup and export:** Settings > Device > Backup saves every preset to one file (with progress and Cancel), and a preset's menu has Export. Both ask where to save with the system Save dialog; phones and tablets save into Downloads without overwriting.
- **Setlists:** ordered songs, each a preset with an optional song name and note. In Live the setlist shows "Song n of m", the note and what is next; the on-screen buttons, arrow keys and Page Up/Down step through it.
- **Live Notes view:** a Notes button in Live shows the current song's note full screen with line breaks kept, for lyrics or a chord chart, with A- / A+ text size (remembered). A song note can now hold 20000 characters (was 300) and is edited in a multi-line box.
- **Input and output as stereo pairs:** the chain's IN and OUT tiles read "1·2", and IN shows a dot for each plugged-in jack (live refresh not yet confirmed on a pedal).

### Changed
- Effect category colours now use the pedal's own hues (from each block's `style` in its tree), and active chain tiles are filled with their colour like the pedal's own screen.
- IR upload to a real pedal is documented as allowed (confirmed in 0.5.0); models remain refused.
- Dependencies: btleplug 0.13, sha2 0.11, base64 0.23, getrandom 0.4, TypeScript 6.

### Unverified
- Real TONE3000 sign-in and downloads, Bluetooth with btleplug 0.13, the Save dialog on Windows and Linux, saving on iPad and Android, and faceplate fonts on iPad, Android, Windows and Linux.

## 0.5.0 - 2026-12-06

### Added
- **Faceplates control style** (Settings > Theme > Control style, next to Sliders and Dials): the Amp is drawn as a British head and cab, a Cali head or an American combo (by model name; fake brands), and compressor, gate, overdrive, chorus and other mod blocks, delay, reverb, wah, Virtual Capo and Dynamic Comp as stompboxes in their chain colour. Knobs, the wah treadle and the footswitch work like the dials (drag, arrow keys); the block's other controls stay below as dials. The EQ is drawn as a graphic EQ: a fader per band and a Level knob. Any named amp model gets a head (an unknown name gets the generic Cali one); blocks with no drawing (cab, parametric EQ, crossover, Dual Detune) keep the dials. Unverified: iPad, Android and Windows/Linux fonts for the script logos.
- **Models and IRs manager** (the **Models and IRs…** entry in the Settings sidebar, Settings > Device, or "Browse TONE3000…" in a model picker): sign in to TONE3000 (in a window of the app, not your browser), browse your Favorites, Created and Downloaded tones or open TONE3000's own browser, and download NAM models and IRs into a library on this computer with the creator and licence kept beside each file; see what the pedal holds (read only). An IR in the library can be sent to an empty IR slot, **also on a real pedal** (converted the way VoidX does it, checked against two real VoidX captures; confirmed over USB 2026-12-06: the pedal acknowledged every chunk and listed the IR, neighbouring slots untouched). The app cannot delete or rename an IR on the pedal yet (use VoidX). Models cannot be sent yet. A real TONE3000 sign-in is untested (see docs/tone3000.md).
- **MIDI CC to any parameter** (Settings > MIDI > Assign a CC to a parameter): point one of the pedal's six controllers at a CC (32-127) and up to three parameters (reverb, delay, EQ bands, any float or on/off switch) with a min and max range. Writing the controllers was confirmed over USB; what a CC then does on the pedal is not tested yet. The CC list also shows what the controllers are linked to.
- **MIDI bridge** (desktop and iPad apps, Settings > MIDI; the iPad build compiles and links CoreMIDI but has not been run on an iPad, and Android has no MIDI input yet): listens on a MIDI input port of the computer and writes each CC that matches a rule straight to its parameter, so there is no limit of three. Changes are live only: nothing is saved to the pedal, the preset is not marked as edited, and choosing a preset brings back what is stored (waiting values are dropped on a preset change). Needs the app open and connected; a checked write over USB takes about 21 ms on the real pedal (30 writes, reverb mix, restored; `stompctl --allow-write latency PATH [N]`), so about 45 changes a second across parameters; automated tests send a real CC through the OS loopback port to the real pedal over USB: reverb mix followed it (127, 0, 64 gave 1.0, 0.0, 0.504) in about 41 ms each and was restored; a physical keyboard has not been tried (a loopback test through the OS passes).
- `stompmidi`, a small real MIDI sender and monitor (`cc`, `pc`, `sweep`, `listen`) to test CC control of the pedal from a MIDI source.
- `stompctl send-ir FILE NAME SLOT` (experimental) puts a 48 kHz mono IR in an empty IR slot.
- `stompctl ctl-assign` (experimental) and `tools/ctl-snapshot.sh` (read-only snapshot of the controllers).

### Fixed
- TONE3000 sign-in could stay stuck on "Already waiting for TONE3000 in your browser" after its window or browser tab was closed; a new attempt now ends the old one.
- A browse or refresh no longer fails when the pedal sends leftover bytes for an unused node (seen in never-set-up global controllers); the line is skipped and its path reported.

## 0.4.1 - 2026-12-05

### Fixed
- Dragging: a block can be dropped on any gap or beside its group to leave parallel; the drag picture is centred on the pointer, drop strips are wider, and the drag no longer flickers when it starts.
- Touch (iPad, phone): blocks can be dragged again. Hold a block to lift it, then drag to a slot, a wire, the bin or a Parallel slot; release without moving for the menu. iOS no longer selects text or shows Copy / Look Up on a long-press.
- Dropping a block on the Parallel slot next to a locked block (the block before Delay, Delay itself) no longer fails with "locked in place".

### Changed
- The open Parallel slot is a tile-sized dashed "+", and dragging shows dashed insertion guides between blocks.

## 0.4.0 - 2026-12-05

### Added
- **Preset management on the pedal**, each confirmed over USB: right-click a preset for **Save as...**, **Delete** or Switch; drag presets to reorder (empty slots included); click an empty slot to start a **blank preset** and name it up front. Save as goes to the first empty slot or the one you pick.
- `stompctl` gains `save`, `select`, `move-preset`, `delete-preset`, `new-preset` and `save-as`.
- `stompsim --forward` records what another app sends to a real pedal (secrets redacted, localhost only).
- A MIDI test screen, Live knob assignment and F1-F4 behaviour, still unconfirmed on the pedal.

### Changed
- Unconfirmed controls (MIDI test, knob assignment, model picker, Settings actions and the Chain page) are hidden on a real pedal unless **Development features** is on; the simulator and demo always show them.
- Dragging a block or a preset now moves only that item instead of the rows after it.
- Presets lose their bin and pencil icons; use the right-click menu.

### Fixed
- Save as sent its keys in the wrong order for the pedal (`value` must come first), and the read-back after a store could miss the new preset.

## 0.3.0 - 2026-12-05

### Tests
- UI unit coverage with a ratcheted threshold, Rust coverage via `scripts/coverage-rust.sh`, a Playwright end-to-end suite (desktop, tablet and phone touch, WebKit) that records video of every gesture test, and CI that publishes the figures as README badges.

### Added
- **Parallel routing**: right-click a block, "Run in parallel with next" / "Run in series with next", or drag a block to the dashed "Parallel" slot that opens under another block (dropping a block onto a block swaps them). Blocks joined by parallel links are drawn as one stacked group; a run of links makes one group and a series link joins whole groups. The pedal stores a parallel link as `p`. It is allowed on the pedal, but only one link beside an empty slot has been tested there; real blocks, groups and the sound are unverified. Covered by `app/e2e/parallel.spec.ts`, which saves screenshots to `app/e2e-results/parallel-evidence/`.

### Fixed
- Touch: the long-press block menu closed again as soon as the finger lifted.
- The preset list did not refresh after reordering presets in the demo.

### Added
- **Wi-Fi / Ethernet connection**: "Connect via Wi-Fi" finds the pedal on the local network (mDNS) or connects to a
  `host:port` you type. Same write rules as USB and Bluetooth. `stompctl` gains `--wifi [HOST:PORT]` and `scan`.
  Tested against the simulator over loopback only; not yet confirmed on a real pedal.
- iOS/macOS Local Network permission text and Bonjour service declaration.
- **Join the pedal to Wi-Fi** from Settings, Device: network name and password (never kept or shown) and the pedal's state.
  Simulator only until confirmed on the pedal.

## 0.2.1

### Added
- **Chain edits on the pedal**: moving, removing and adding blocks now work over USB and Bluetooth (series only; the app
  refuses parallel routing on hardware until its token is confirmed). The chain is read back after each write.
- Right-click (or long-press) a block for a menu: Edit, Turn on/off, Remove; an empty slot offers Add effect.
- The bin sits at the top of the chain while dragging and highlights when a block is over it.

### Changed
- Chain grid: wider gaps (6, 4 or 3 blocks per line), empty slots are plain placeholders, the wire "+" is no longer drawn
  (wires stay invisible drop targets while dragging), block tiles show only the name, and the padlock on fixed blocks is a
  larger badge.
- The Expression block is now named **Volume** (or **Wah** when the wah is on).
- Editor: the on/off switch is left of the title; long option lists are compact dropdowns; with EQ faders the faders are
  taller and the other controls sit in a narrow right-hand column.
- Lock and Tuner moved to the bottom right; Tuner is reachable from Live and returns there; Live buttons match the rest.
- Preset level bar shortened; new settings cog icon.

## 0.2.0

### Added
- **Chain view** redesigned: the 14 slots on one wire from IN to OUT (wrapping onto more lines on smaller windows), coloured
  tiles with the block's name and value, **+** insert spots on every wire, drag to reorder or drop on the bin, fixed slots
  (Amp, Delay, Reverb) shown locked. Click a block to open its editor, click it again (or the x, or Esc) to close it;
  double-click (or press `B`) turns a block on or off. The editor can be dragged taller or expanded to near full screen.
- **Add effect** window: grouped by type with a search field and a type menu, and each effect's availability.
- **Tuner** view (needle or strobe), reading the pedal's pitch detector.
- **Live** view for performing: big preset name with bank and tempo, the three footswitch presets of the bank, previous
  and next, and four F1-F4 dials (default mapping amp Low, Mid, Treble, Gain, refreshed about five times a second).
  Editing is locked while it is open.
- **Settings** view (Tuner, Input, Misc, Ctrl, Theme, About).
- **Theme** page: dark, light or follow the system, an accent colour, and the default control style.
- Dials are now the default control style.

### Safety and privacy
- Writes to a real pedal (USB/Bluetooth) are limited to block parameters and on/off, global volume and tempo, preset
  select, and the tuner's power and reference. Chain edits, model select, preset save and reorder, Settings actions and
  anything under `root\sys` or `root\settings` (other than the tuner) work in the simulator only. The command-line tool
  enforces the same rule.
- After every chain write the router is read back, because the pedal echoes writes to fixed slots and then reverts them.
- The device id is masked and the licence key, password and Wi-Fi values never reach the web view.
- The frame reader refuses unbounded frames; a dead link no longer makes closing the app wait on timeouts.

### Known limits
See the README. Parallel routing is not part of this release (only a series chain is drawn).

## 0.1.0

First release: read-only browsing of the pedal over USB and Bluetooth, preset switching, parameter editing, the built-in
demo simulator and the `stompctl` command-line tool.
