# Presets, undo and the Library

Managing presets on the pedal, and the snapshots, backups and setlists kept on your computer. Back to the [guide index](README.md).

Screenshots are from the built-in demo (`pnpm dev`), which runs against the simulated unit.

## Presets

Right-click a preset in the list (or long-press it on a touch screen) for its menu. Editing must be unlocked for anything that changes the pedal's stored presets.

- **Switch to this preset** loads it. If the current preset has unsaved edits you are asked whether to save them, discard them, or cancel.
- **Rename…** changes the name and keeps the sound and the slot; songs in your setlists follow it. Save or discard your edits first if it is the loaded preset. The rename itself was tried on a real pedal over USB with the command-line tool, not yet from this menu, nor over Wi-Fi or Bluetooth.
- **Save as…** stores a copy of the sound, including any unsaved edits, under a new name in the first empty slot, and switches to it.
- **Delete…** empties the slot after a confirmation. Later presets do not shift, and the last remaining preset cannot be deleted.
- **Create a preset here…** (on an empty slot, or just click it) asks for a name first and starts a blank preset there, not a copy of the current sound.
- **Export…** (right-click or long-press a preset) asks where to save its sound as a `.stomppreset.json` file; a preset that is not the active one is loaded first. **Import…** (above the list) reads such a file into the first empty slot as a new preset, applies it and saves. A backup file, several files, or a `.zip` of them go to the Library instead. Import has not been tried on a real pedal yet (see [Known limits](limits.md#allowed-but-not-tried-on-a-pedal-yet)).
- **Select** (above the list) lets you tick several presets, or Cmd/Ctrl-click them, or Shift-click to take a range. **Export…** then saves the chosen presets together in one `.stompbackup.json` file, with their slot numbers, which the Library can import again. Selecting only chooses what to export: it never switches presets or writes to the pedal, though exporting reads each preset from the pedal in turn.
- **Preset colour** sets the loaded preset's footswitch LED colour: press the *Footswitch LED* value under the preset list, or use Library > Presets. Pick a swatch, any other colour, or *LED off*, then save the preset to keep it. Tried on a real pedal over USB with the command-line tool only; the pedal reported the right colour, but nobody has reported looking at the LED.
- **Reorder** by dragging a preset: drop it on the middle of another to swap them, or on the top or bottom edge to move it between two.
- **Current preset**, under the list, sums up the loaded preset: volume, tempo, LED colour and which blocks are on. The × folds it away.
- **Save** in the toolbar stores your edits to the current preset on the pedal. An orange dot in the list and "Edited" under the preset name show that there is something unsaved.

| Preset menu | Save as |
|---|---|
| ![Preset menu: switch, export, save as, delete](../screenshots/preset-menu.png) | ![Save as: name the copy](../screenshots/preset-saveas.png) |
| **Delete** | **Unsaved changes** |
| ![Delete confirmation](../screenshots/preset-delete.png) | ![Save, discard or cancel when switching presets](../screenshots/preset-unsaved.png) |

![Preset list in select mode, with two presets ticked](../screenshots/preset-select.png)

Save as, new, reorder and delete have only been tried on a real pedal over USB; the plain Save of the current preset was tried on one over USB (`stompctl save`, 2026-12-05) and the user reported on 2026-12-06 that Save works. See [docs/write-policy.md](../write-policy.md).

## Undo, A/B and the library

The toolbar's undo and redo arrows and **A/B** button sit at the top left, and the books icon opens the Library.

![Toolbar: undo, redo and A/B](../screenshots/undo-ab.png)

- **Undo / redo** (Cmd/Ctrl+Z, Shift+Cmd/Ctrl+Z) step back through your edits to the current preset, including chain changes. **A/B** flips the pedal between the preset as saved and your edits without storing anything. Cmd/Ctrl+S saves.
- **Presets** (a Library tab) lists the presets stored on the pedal, with a search box, to load, rename, copy (**Save as…**), delete or move. The loaded one also has **Preset colour**. **Select** ticks several, or all with **Select all**, to export or delete together; the pedal needs one preset, so deleting all of them keeps the loaded one. The **⇅** button (Move) shows every slot: *Move here* puts the preset there and shifts those in between (into an empty slot nothing else shifts), *Swap* exchanges the two.
- **Snapshots** are the sound of a preset (every parameter, the chain and the captures), kept on this computer. Keep the current sound, add a note, compare a snapshot with the preset on screen, apply it to the current preset, create a new preset from it, or export it to a `.stomppreset.json` file and import it again. The Library holds up to 60 snapshots; **Delete all…** empties it, without touching your files or the pedal. **Settings > Device > Back up whole pedal…** saves every preset to one file, which the Library can import. It steps through the presets to read them, so save or discard your edits first; the global volume is turned to its minimum meanwhile and put back afterwards. To bring presets back, press **Restore from a backup file…** there, then **Import file…** and choose the file: each preset in it becomes a snapshot, and nothing on the pedal changes yet. **Create preset** then puts one on the pedal in the first empty slot, and **Apply to this preset** puts its sound on the loaded preset (save to keep it).
- **Changes** lists what differs from the saved preset.
- **Effects** (a Library tab): effect templates, the settings of one effect such as a delay, kept from a block's **Templates** menu and recalled onto the same kind of effect in any preset, or added from **Add effect…**. The tab renames, exports, imports and deletes them. Templates are kept in the app, not on the pedal: recalling one sends the effect's settings as ordinary parameter changes, so it works on a real pedal too (not yet tried on one).
- **Captures and IRs** and **TONE3000** (Library tabs) have [their own page](models-irs.md).
- **Setlists** put presets in song order, each with an optional song name, a note (capo, tuning, cues) and, if you like, a PDF chart or lyrics (the **PDF** button beside the note). The PDF is kept on this device only and shows in Live's Notes view; setlists can be exported (**Export this** or **Export all**) to a file and imported (**Import…**) on another device, which carries the PDFs too as far as the file size limit allows. Imported setlists are added next to yours and never replace them. Tick *Use in Live* (or choose it in Live mode itself) and Live steps through the list; see [Live mode](live-and-tuner.md#live-mode).

![Library: the presets stored on the pedal, with the colour choice open](../screenshots/library-presets.png)

![Library: snapshots, with a comparison against the current sound](../screenshots/library-snapshots.png)

| Changes | Setlists |
|---|---|
| ![Library: changes since the saved preset](../screenshots/library-changes.png) | ![Library: a setlist with song names and notes](../screenshots/library-setlists.png) |

**Levels** (a Library tab; on a real pedal it shows with *Development features* on) evens out how loud your presets are. Tick the presets, press **Measure**, then play the same riff for each one as it comes up. The app compares the meter peaks and suggests a new *Level* for each preset, matched to the middle of them all or to a preset you choose. **Change and save** writes them and **Put the old levels back** undoes it. It compares peaks, not loudness as you hear it, so trust your ears for the last decibel. It has not been tried on a real pedal, and it saves every preset you tick, so back up the pedal first and start with one preset.

![Library: Levels, ready to measure the ticked presets](../screenshots/library-levels.png)

**Whole setup** (a development feature: turn on Settings > About > Development features to see it). Settings > Device > Whole setup saves one `.stompbundle.json` file with your Library snapshots and notes, setlists (song notes and PDFs), MIDI bridge rules, capture and IR notes and effect templates, and, if you tick it, every pedal preset. The file says what it holds and what it leaves out: F1-F4 and controller mappings (the pedal does not expose them to this app yet), MIDI port names, Wi-Fi details, the licence key, unsaved edits and the capture files themselves. "Restore a saved setup…" shows a preview before anything is stored: what will be added, what is already here, setlist presets or MIDI rule targets the connected pedal does not have, and captures it does not hold. Nothing you have is replaced, and nothing is written to the pedal; pedal presets arrive as Library snapshots to apply from there. The separate preset, backup, setlist and rules files still work.

Applying a snapshot or creating a preset from one is allowed on a real pedal since 1.0.8, but has not been tried on one (see [Known limits](limits.md#allowed-but-not-tried-on-a-pedal-yet)). Exporting asks where to save the file (the desktop app shows the system Save dialog; cancelling saves nothing). Not yet tried on a real pedal: undo and A/B, and the whole-pedal backup. Undo, redo, A/B, effect templates and EQ resets send their changed parameters as one batched message where the desktop app can (see [Known limits](limits.md)).

## Several pedals

The app can work with up to 8 pedals at once, each over its own connection (USB, Wi-Fi or Bluetooth; one pedal at a time over Bluetooth).

- **Add a pedal** with the square **+** button at the top right. Its start screen opens; connect it as usual, or press **Back to …** under the title to return to the pedal you were on (the empty slot is dropped). With two or more pedals the button becomes a menu showing the pedal on screen: it lists every pedal with a green dot when connected, switches to one on a click, removes one with its **×** (any pedal, while another stays open) and adds another. A pedal you remove is disconnected; if it has unsaved edits, the app shows it and asks first.
- **Each pedal keeps its own** presets, edits, undo history, editing lock and setlists. The Library's snapshots, the effect templates and the MIDI bridge's rules are shared, so a snapshot or template kept from one pedal can be applied on another: switch to that pedal and apply it there. A pedal you are not looking at keeps its connection and still answers the MIDI bridge.
- **Names.** A pedal shows its nickname (Settings > Device), else its model name. Two pedals that would read the same also show their number, *StompStation PRO (pedal 2)*, so give identical pedals nicknames.
- **The same pedal cannot be open twice.** USB with no port chosen takes the first StompStation port no other pedal holds; a Wi-Fi address another pedal holds is refused.
- **Rig setlists.** Once a second pedal is connected, each setlist song shows one menu per other pedal, *no change* by default: choose the preset that pedal plays with this song. Playing the song (the arrows in Live, or a MIDI bridge setlist action) selects its preset here and on the others at the same time. A pedal that is not connected, does not have that preset, or has unsaved edits is left as it is, and the screen says why. The choice is tied to the unit, so it survives reconnecting; setlist files carry it.
- **Setlists per unit.** Setlists are now kept for each unit, so two pedals of the same model no longer share one list. The first time a unit connects after updating, it starts with the setlists you had for its model.

Tried with two simulated pedals (the built-in simulator and two network simulators) on macOS only. Not yet tried with two real pedals at once over any connection, with a Bluetooth pedal alongside others, or on Windows, Linux, iPad or Android.
