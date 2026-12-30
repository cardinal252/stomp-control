# Captures and IRs (TONE3000)

Finding, keeping and sending amp captures and cab IRs. Back to the [guide index](README.md).

Screenshots are from the built-in demo (`pnpm dev`), which runs against the simulated unit.

## Where to find them

Open the **Library** (the books icon; on a phone, in the menu at the top right). Two of its tabs are about captures and IRs: **Captures and IRs** has your files and what the pedal holds, and **TONE3000** finds new ones. The command palette (Ctrl/Cmd+K) opens the first directly, and **Browse TONE3000…** at the foot of a capture picker opens the second.

![Library > Captures and IRs: your files on the left, the pedal's amp captures on the right](../screenshots/models-library.png)

The buttons above the lists choose **Amp captures**, **Drive captures** or **IRs**, each with how many slots the pedal has used. On firmware 2.5.3 the pedal's parametric amps, parametric drives and VxAmp models have buttons too: you can see and choose them, but the app has no files for them, and renaming, deleting or reordering in those lists has not been tried on a real pedal. The filter box searches both sides by name, and your files by tag and note as well.

On a phone, **On the pedal** and **My library** are two tabs, and the "…" on a row opens its tools.

### My library

The NAM captures (`.nam`) and IRs (`.wav`) kept on this computer.

- **Add files…** takes `.nam` and `.wav` files, and `.zip` files with them inside. **Open folder** shows where the library is; files you put there yourself are listed too.
- The **info** button on a file has its name as shown in the app, tags, a note, and its size and source.
- The **folder** button moves a file into a folder (type a new name to make one). Click a folder's name to fold it.
- **Send to pedal…** (the arrow) puts a file in an empty slot: pick the slot and a name. You can also drag a file onto an empty slot. A file that is already on the pedal says so, and is sent again only if you tick **Send again**.
- Tick several files, or **Select all**, and **Send selected** puts them in the next empty slots; with nothing ticked, **Send all new** sends every file that is not on the pedal yet. **Move selected** puts them in a folder.
- The bin deletes a file from this computer, after asking.

IRs must be 48 kHz mono; the first 2048 samples are used, as VoidX does. Captures over 1 MiB are refused.

### On the pedal

- **Use** loads a capture or IR into the preset you are editing. When more than one block could take it, **Use in** chooses which. **In use** marks what the preset has loaded now; with the stereo IR on, that is both cab IRs.
- With editing on, press **⇅** (Move) to reorder a row: every slot then offers *Move here*, which shifts those in between (into an empty slot nothing else shifts), and *Swap*, which exchanges the two. With a mouse you can also drag the row. Rename it (pencil) or delete it (bin, asks first).
- The download button copies an amp or drive capture off the pedal into your library, in a folder called *From pedal*. IRs cannot be copied off.
- On a PRO with firmware 2.5.3 or a Core (seen on 1.0.8), each capture or IR shows **Used by N presets** (hover for which), the delete question names those presets, and a warning above the list names any preset that uses a capture or IR no longer on the pedal; load that preset, choose another and save it to fix it. The pedal reports this when the app connects, so after you save, move, copy or delete a preset the counts are hidden until you reconnect. Older PRO firmware and the AMP Station do not report it.

### TONE3000

**Continue** signs you in to [TONE3000](https://www.tone3000.com): it opens tone3000.com in a window of its own (on iPad and iPhone, a sheet over the app; **Done** cancels; on Android, a browser tab over the app, and closing it cancels), and the app waits for you to finish there. The tab then lists your Favorites, Created and Downloaded tones, with search, and **Browse TONE3000** opens the whole catalogue. You can choose NAM captures, IRs or both, and the NAM architecture. A tone's page shows its creator and licence, and each capture has a **Download** button that puts it in your library.

![Library > TONE3000, signed in](../screenshots/models-tone3000.png)

![A TONE3000 tone with its creator, licence and downloads](../screenshots/models-detail.png)

A build made without a TONE3000 key cannot browse TONE3000 (the tab says so); the library and sending files still work.

Captures and IRs belong to their creators, so check each licence before using one.

### What has been tried

- **On a real pedal over USB:** sending IRs (2026-12-06), sending and choosing captures (2026-12-09), and renaming, deleting, reordering and copying on the amp, drive and IR lists (2026-12-09; IRs cannot be copied off). The maintainer confirmed sending captures and IRs again on 2026-12-17.
- **Not recorded over Wi-Fi or Bluetooth.** See [Known limits](limits.md).
- **TONE3000:** signing in works on a Mac; it has not been tried on Windows, Linux, a real iPad or Android, and downloads have not been confirmed. These screenshots are from the demo, which uses a stand-in for tone3000.com.

For developers: [docs/tone3000.md](../tone3000.md).
