# Release checklist: manual hardware smoke test

Run with a real StompStation PRO. Close VoidX-Control first (the pedal accepts one connection). Use the **USB** cable first,
then repeat the short Bluetooth section. The preset-management steps write stored presets: do them only on throwaway
presets named `ZZ ...`, and check the preset list against a note taken before you start. The MIDI test, the CC editing on the MIDI page, the Chain actions and the model picker show on a pedal
without Development features, but the write policy refuses all of them except the model picker (effect templates are allowed: they live in the app and recall writes ordinary values) (see the next section); knob assignment
and the factory reset stay hidden: if those two show with Development features off, stop and report it.

## Before
- [ ] `cargo fmt --all -- --check`, `cargo clippy --workspace --all-targets -- -D warnings`, `cargo test --workspace`
- [ ] `pnpm design:check`, `pnpm check`, `pnpm test`, `pnpm build` (in `app/`); the e2e specs (`pnpm e2e`) run in CI (`coverage.yml`), run them locally if UI behaviour changed
- [ ] Version is the same in `Cargo.toml` (`[workspace.package]`), `app/src-tauri/tauri.conf.json`, `app/package.json`, and the tag `vX.Y.Z` (`release.yml` fails the run if the tag and `tauri.conf.json` differ); `Cargo.lock` is updated; `CHANGELOG.md` has the entry

## Updates (desktop)
- [ ] Repo secret `TAURI_SIGNING_PRIVATE_KEY` is set (`..._PASSWORD` only if the key has one; GitHub cannot store an empty secret, and an unset one reads as empty); the public key in `tauri.conf.json` matches it. Losing the key means installed apps can never update
- [ ] The `publish` job of the tag run publishes the release when every build succeeded (and sets Latest when it is the highest version); if any build failed it stays a draft: fix, re-run the failed jobs, and the job publishes. Otherwise publish the draft by hand (the feed is `releases/latest/download/latest.json`; a draft is invisible to it). The feed follows whichever release GitHub marks "Latest", which goes to the most recently *published* one: `latest.yml` re-marks the highest version as Latest whenever a release is published (0.9.0 was missed once because 0.7.7 was published after it); still check `gh release list` shows the new one as Latest
- [ ] With no pedal connected, the connection screen offers the new version (Download, then Install and restart or Later); nothing installs or restarts without a click. Unverified until a real release has been through this
- [ ] From the previous version: Settings > About > Updates > Check now offers the new one; Install and restart relaunches into it. Unverified until a real release has been through this
- [ ] iPad and Android do not self-update (the App Store, TestFlight and the APK are separate)

## Connect
- [ ] After connecting over Wi-Fi once, restart the app: the address box shows that address. With mDNS blocked (or the pedal's announcement not heard) and USB unplugged, the start screen still lists the pedal (last address or sweep); the diagnostics log has the `sweep of ... pedal(s)` line
- [ ] With USB unplugged and the pedal on Wi-Fi, the start screen lists it (the scan listens up to 9 s while nothing answers); with Diagnostics on, the log has a `wifi` line `scan listened ... heard N _http._tcp service(s), 1 like a pedal` and no other device names
- [ ] With Diagnostics on, scan with the pedal on USB: the log has `serial ports: N usb` and a `usb serial port ...: recognised as a pedal` line, with no serial number or port name
- [ ] Connect via USB: the preset list and chain appear; the About page shows a masked id (last four characters only)
- [ ] Disconnect and reconnect works; Disconnect with unsaved edits asks first

## Parameters and presets (allowed on hardware)
- [ ] Turn a block on and off (double-click a tile, or `B`); the pedal follows
- [ ] Move one dial or slider; the pedal follows and the value sticks after a refresh
- [ ] New in 1.0.4, unverified: press and hold a dial, a slider and a fader for half a second: the typing box opens and the pedal's value does not change until Enter. On an iPad the on-screen keyboard comes up when the finger lifts
- [ ] New in 1.0.4, unverified: a double-click on a grid tile only switches the block; a single click opens its parameters
- [ ] New in 1.0.5, unverified on a real iPad: in the chain's Faces view, zoom from 50 % to 125 %: lettering and knobs stay on their plates (try Noise Gate, Pickup Sim and an amp with Dual Amp on), the current block stays in the middle, and a knob still drags
- [ ] New in 1.0.5, unverified: on a phone or a narrow window the arrow in the bottom bar shrinks it to one row and back; the tempo, Tap, tuner and padlock still work, and the choice is kept after a restart
- [ ] New in 1.0.5, unverified: in the MIDI bridge, *Assign a CC to a parameter* and the Live knobs, parameters are listed under their block with distinct names (Global EQ against Parametric EQ, Delay against Delay 2), and rules made before the update still move the same parameter
- [ ] Global volume and tempo change; Tap tempo sets a sensible BPM
- [ ] Undo and redo after a few edits put the values back on the pedal (several values go out as one batched frame; undo, A/B and EQ resets have not been tried on a pedal)
- [ ] Hide or minimise the window for a minute and bring it back: the values refresh and nothing is lost (the poll pauses while hidden)
- [ ] Select a preset from the list, with the title-bar arrows and from the Live view footswitch buttons

## Chain edits
- [ ] Drag a block, add one by clicking an empty slot (Add effect), remove one; the chain is read back and matches the pedal
- [ ] While dragging a block or a preset, only that one item follows the pointer

## Preset management (throwaway presets only)
- [ ] Click an empty preset row (or right-click it, Create a preset here…): it asks for a name first, starts a blank preset, and the new preset has only the fixed amp, delay and reverb
- [ ] Right-click a preset, Save as...: it lands in the first empty slot and becomes active; the original is unchanged
- [ ] Drag a preset to a new place and onto an empty slot; the list read back from the pedal matches
- [ ] New in 1.0.10, untried on a pedal: Library > Presets > Select, tick two ZZ presets and delete them together; only those two slots are empty, and with the loaded one among them the next preset loads
- [ ] Change a parameter on a ZZ preset and Save; select another preset and back: the change is kept
- [ ] New in 1.0.7, unverified from the app: rename a ZZ preset while it is loaded and again while another is; only its name changes, a save afterwards makes no second preset, and a setlist song that used it follows. Repeat over Wi-Fi and Bluetooth
- [ ] New in 1.0.7, unverified from the app: change a ZZ preset's LED colour under the preset list and in Library > Presets; the footswitch LED matches, and after Save, another preset and back the colour is kept
- [ ] Right-click, Delete a ZZ preset: the slot is empty, later presets did not move, another preset is active

## Models and IRs on the pedal (amp, drive and IR lists confirmed over USB 2026-12-09 with throwaway entries)
- [ ] Repeat over Wi-Fi and Bluetooth with a throwaway amp model: send, rename, drag to reorder, copy off (byte-identical), delete; no other slot changes
- [ ] Drag a row onto another and onto an empty slot in the app, with editing on; the padlock off blocks dragging
- [ ] Do not delete or move the model the active preset uses (never tried)
- [ ] Info panel: set a name, tags and note on a library file; the list shows the name; sending uses it by default
- [ ] Settings > About > Unit report: save and copy; open the file and check it holds no key, password or Wi-Fi value
- [ ] Connect screen > *Having trouble connecting?* > unit report over USB, Bluetooth and Wi-Fi with no unit connected: the report names the unit or says what failed, and holds no key, password or Wi-Fi value

## Hidden or refused on hardware (Settings > About > Development features off)
- [ ] No Live knob assignment and no factory reset in Settings
- [ ] Shown but refused with a reason on a pedal: the MIDI test (Send), the Chain page's Clear chain and Load default (they do nothing in the simulator either). Nothing changes on the pedal when you try them
- [ ] The amp/drive/IR model picker opens and a choice is written (model select is confirmed over USB)
- [ ] On a throwaway preset: save a delay as an effect template, change its values, recall the template onto Delay and Delay 2 and check the values came back; place one from Add effect into an empty slot, save, reselect the preset and check it held
- [ ] Turning Development features on shows the hidden ones (knob assignment, factory reset, whole-setup backup, firmware card); they are unconfirmed: do not use them on a pedal you care about
- [ ] **Unlock a locked pedal** (Development features on; USB or Wi-Fi — Bluetooth cannot, no challenge), new in 1.0.3 and not yet confirmed: with VoidX set a throwaway password and lock the pedal; our Device card shows it locked — enter the password and unlock; confirm the pedal is usable (read a value, make one allowed edit); with VoidX remove the password. If unlock fails, revert `WriteKind::Unlock` to `refuse(...)` in `policy.rs` and the `"unlock"` early return in `policy.ts` (see [write-policy.md](write-policy.md))

## Enabled ahead of a test (new in 1.0.8; none tried on a pedal)
Back up the whole pedal first, use a throwaway preset, and note each result in [write-policy.md](write-policy.md#enabled-ahead-of-a-controlled-test-2026-12-28).
- [ ] Apply a snapshot to a throwaway preset, save, reselect: the comparison shows no differences and it sounds right. Create a preset from a snapshot, and import a preset file: each lands in the first empty slot, other presets unchanged
- [ ] Add Volume, Wah, Virtual Capo and Dual Detune: each does what its name says, also after saving and reselecting
- [ ] Settings: ground lift, encoder direction, MIDI address and expression pedal calibration each take a change and still hold it after reconnecting. Put each back
- [ ] Settings > Controllers: change a set-up controller's source, learn and address and put them back; one that was never set up is refused
- [ ] Firmware 2.5.3, with something in the list: rename, move and delete a parametric amp, a parametric drive and a VxAmp model; the other slots do not change
- [ ] AMP Station: each input's gain and pad in the Input panel
- [ ] Library > Levels (Development features on): first check by hand that moving Level by 6 dB moves OUT by 6 dB; then run it on two throwaway presets, and **Put the old levels back**
- [ ] Pedal password (Development features on, USB, VoidX at hand): with the switch off the card is hidden; set a throwaway password: the card says Set and an edit still works; reconnect and unlock; change it; remove it; VoidX asks for none. Over Bluetooth the card refuses, with a reason

## Input panel and MIDI bridge Toggle (new in 1.0.8, unverified on a pedal from the app)
- [ ] PRO: change each input's gain in the Input panel (the IN tile) and in Settings; the sound follows, the other input does not move, and the value is still there after reconnecting. Put it back. Repeat over Wi-Fi and Bluetooth
- [ ] Input panel: the cable dots follow plugging and unplugging, and the meter goes red when the input is clearly too loud
- [ ] MIDI bridge with a real controller: a **Toggle** rule switches a block once per press (a footswitch that sends 127 each time), and an expression pedal feels even across a frequency or time knob
- [ ] MIDI bridge with a real controller: an **Amp capture by CC value** rule loads slots by number, 61 and 62 step on and back, a swept knob loads only the last one, and choosing a preset brings back its own capture; the same in Live mode, where the padlock stays closed. How long the sound drops while a capture loads is not known: note it
- [ ] MIDI bridge with a real controller, Development features on: two rules recall two delay templates onto Delay (one CC, one program change); each press gives the right values, the preset is not marked edited, and choosing the preset again brings back what is stored. With Development features off a press only shows a notice
- [ ] Effect templates in Live mode (allowed since 2026-12-30, [write-policy.md](write-policy.md#effect-templates-in-live-mode)), Development features on: in Live, with a real controller, two rules recall two EQ templates in turn, and one press recalls an amp template and an EQ template together (**Add to this press**), the sound follows, the preset is not marked edited and choosing it again brings back what is stored; note any click or gap in the sound
- [ ] iPhone held upright, pedal on 2.5.3: the six list names in Library > Captures and IRs do not overlap

## Read-only information (new, unverified on a pedal)
- [ ] Level meters (top bar, wide window): with a guitar plugged into input 1, the IN 1 bar moves and the peak marker holds for about 2 s; note which bar moves for each jack and whether OUT 1 and OUT 2 match the outputs. Over Wi-Fi and Bluetooth the bars update about 2 to 3 times a second and writes feel no slower
- [ ] Preset summary (under the preset list): volume, tempo, LED colour and blocks on match the pedal for a few presets (the colour should match the footswitch LED)
- [ ] Models and IRs: the slot counts match the pedal's own lists
- [ ] PRO on 2.5.3, Captures and IRs > On the pedal: "Used by N presets" matches the presets that use a capture (load two of them to check), the delete question names them (answer Keep), and the missing-capture warning lists presets whose capture is not in the list
- [ ] PRO on 2.5.3: the amp, drive and Dual Amp show one model picker; switching Type to Parametric NAM shows the other (empty without a Parametric NAM model), and back
- [ ] Connect screen over Bluetooth: the signal wording changes when you move the pedal away
- [ ] Settings > MIDI > MIDI bridge > **Bluetooth MIDI…** with a Bluetooth MIDI controller: on iPad, Apple's screen opens, the controller connects, Done closes it and the controller is listed as an input that moves a parameter after Start; on macOS, Audio MIDI Setup opens and the controller is listed when you come back; on Android, it is found and connected from the app's own list, moves a parameter while the pedal is also on Bluetooth, and comes back by itself after being switched off and on, and after the app was closed and opened; after Forget it stays away; on Windows, the Bluetooth settings open, a paired controller is listed and moves a parameter, and USB controllers still work, also after unplugging and plugging back in while the bridge runs (new MIDI backend, never run)
- [ ] MIDI bridge setlist actions with a real controller and a pedal: make a setlist, add rules for next, previous, song N and setlist N (a CC press, a note and a program change), press Start, and check each press chooses the right song's preset once (a release does nothing); with no setlist active a press shows a notice and changes nothing
- [ ] Settings > About > Pedal firmware: Check firmware reports the right state for the installed version; the app installs nothing

## Headphones
- [ ] Play through a connected input with headphones plugged in: they play that input; toggle Settings > Input and output > Headphones between Stereo and Mono / L and listen (what Mono / L does is unverified); change main Volume and confirm the headphones follow it (no independent headphone level exists in the node tree)

## Tuner
- [ ] Open the tuner: needle moves with a played note; change the reference pitch; switch needle/strobe
- [ ] Leave the tuner: the pedal is not left in tuner mode (check the pedal's screen), also after closing the window while it was open

## Live view
- [ ] New in 1.0.11, seen over USB only: in Live's Stomp view, switch blocks on the pedal; Live follows within about a second, and the grid and Faces views agree afterwards. Repeat over Wi-Fi and Bluetooth
- [ ] New in 1.0.11, unverified from the app: on 2.5.3, add a VxAmp from Add effect with a model loaded, save it in a ZZ preset, reselect the preset and check it held
- [ ] New in 1.0.12, unverified: on 2.5.3, with a tone match loaded in a VxAmp, choose Faceplates: the plate's screen names the match, each of the six knobs moves its own parameter, and choosing another match from the menu below changes the name; the same in Faces and Live's Stomp view
- [ ] New in 1.0.11, unverified from the app: Captures and IRs, Move here and Swap on two throwaway captures, by finger on an iPad and a phone; the list read back matches. Faces with the panel open: scrolling changes the panel to the block in the middle
- [ ] New in 1.0.12, unverified: with the MIDI bridge running and a real controller, enter Live (Stomp view on): a **Toggle** rule still switches its block, the card follows, and an expression pedal still moves its parameter; switching the same block on the pedal in between keeps all three in step. With the padlock closed in the editor the same presses do nothing
- [ ] Enter Live: editing locks; F1-F4 dials show amp Low, Mid, Treble, Gain and follow the pedal's knobs (about 5 Hz)
- [ ] New in 1.0.4, unverified: **Stomp** shows a card per block, lit or dimmed as on the pedal, and follows a block switched on the pedal; a tap switches that block only; holding a card offers *Hide in this preset* and does not switch it. On an iPad, note how long the board takes to open
- [ ] New in 1.0.4, unverified: **Choose** hides a block in this preset only; the choice is back after switching presets and after reconnecting, and choosing never switches a block on the pedal
- [ ] New in 1.0.6, unverified: Live and Stomp keep the main header with the Live button lit; the presets, library and Settings open from it, and closing Settings goes back to Live, still locked. On a wide window the level meters stay on in Live: check that the F1-F4 dials still follow the pedal's knobs
- [ ] The lit Live button / Esc leaves Live and restores the padlock as it was; with unsaved edits, switching preset warns "Unsaved edits will be lost"

## iPhone
- [ ] New in 1.0.6, checked only in a simulator with the demo: the app opens with no USB error and finds the pedal over Bluetooth or Wi-Fi; the menu at the top right opens Library and Settings and disconnects; the presets drawer closes by a tap beside it; every control of a long block can be reached with the editor expanded; on its side, both ways round, nothing sits under the Dynamic Island
- [ ] New in 1.0.6, checked only in a simulator with the demo: a swipe from the left edge brings the presets and one to the left puts them away; a swipe up on the bottom bar brings the volume without leaving the app; in Faces a finger scrolls the plates, a tap opens one and a pinch zooms; in Captures and IRs the names are whole and "…" opens rename, download and delete

## iPad
- [ ] New in 1.0.6, checked only in a simulator with the demo: no white strip along the bottom when the app opens; upright, the preset name is in the middle; on its side with the presets list open, both sliders in the bottom bar are long enough to use

## Bluetooth (repeat briefly)
- [ ] Connect via Bluetooth, change a parameter, select a preset, open the tuner

## Android (a real phone; never tried)
- [ ] Library > TONE3000: Continue opens tone3000.com in a tab, signing in returns to the app, Browse picks a tone and it downloads (`stompcontrol://callback` must be registered with TONE3000)
- [ ] New in 1.0.7: press *Also look over Bluetooth*: the app asks for the permission, finds the pedal and connects. Refuse it once, and switch Bluetooth off once: the start screen says what to do. The rest is in [android.md](android.md)

## Other units (only if one is at hand; none is owned by the developer)
- [ ] StompStation Core: start screen lists it over Bluetooth within 6 s; connect over USB and Bluetooth (after "Found", the screen says the link can take up to 30 s, not "still looking"); presets numbered without banks; diagnostics log has `unit` lines and no `assign` line skipped; Captures and IRs > On the pedal shows "Used by N presets"
- [ ] AMP Station: the chain shows its nine effects with a "fixed order" tag; selecting the amp opens its model picker; nothing can be moved or removed; Settings > About explains why there is no firmware check; it connects over Wi-Fi (port 8080) as well as Bluetooth, and after a Wi-Fi connect the next start screen scan is not kept short (after a Bluetooth connect it is kept short only if the diagnostics log says it has no Wi-Fi settings; USB unplugged); Live shows four dials (amp Gain, EQ Low, Mid, Treble), and note whether turning the unit's knobs moves them
- [ ] Two pedals at once (USB + Wi-Fi, or two over Wi-Fi): add the second from the pedals menu, connect it, switch back and forth (each keeps its own preset); connecting the same pedal again as a third is refused; a MIDI bridge rule for each pedal moves only its own pedal; a setlist song with a preset for the other pedal changes both; removing either pedal from the menu disconnects it and leaves the other working

## Platforms not covered by this checklist
Windows and Linux are built in CI but untested on hardware; on iOS only Bluetooth has been tried on a device (December 2026). The Android APK is built in CI and has run on an emulator only, never on a device ([android.md](android.md)). Languages other than English are machine-made drafts ([i18n.md](i18n.md)); switch Settings > Theme > Language to one and check the footer and Live for clipped text if the UI changed.
