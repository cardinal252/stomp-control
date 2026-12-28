---
title: Getting started
nav_order: 2
---

# Getting started

Install the app, connect your pedal and find your way around the main screen.

## Install

Download the latest build from the [Releases page](https://github.com/cardinal252/stomp-control/releases/latest)
and pick the file for your system:

| System | File |
|---|---|
| macOS (Apple silicon and Intel) | `…_universal.dmg`: open it and drag the app to Applications |
| Windows | `…_x64-setup.exe` (installer) or `…_x64_en-US.msi` |
| Linux (Debian, Ubuntu) | `…_amd64.deb` or `…_arm64.deb` |
| Linux (Fedora, RHEL) | `….x86_64.rpm` or `….aarch64.rpm` |
| Linux (any distribution) | `…_amd64.AppImage` or `…_aarch64.AppImage`: make it executable (`chmod +x`) and run it |
| Android | `…-android.apk`: allow installs from your browser or file manager when Android asks |
| iPhone and iPad (iOS 15 or later) | From the [App Store](https://apps.apple.com/app/stomp-control/id6843680537), free. It can be a version or two behind the Releases page. |

The desktop builds may not be code-signed:

- **macOS** says the app can't be opened: right-click it and choose **Open**.
- **Windows** shows SmartScreen: choose **More info**, then **Run anyway**.

The desktop app can update itself: it offers a newer version on the connect screen and in Settings > About, and
installs nothing until you click. See [Settings and MIDI](guide/settings-midi.md#about-updates-and-diagnostics).

## Connect your pedal

![Connect screen: USB, Bluetooth, Wi-Fi or the demo](screenshots/connect.png)

1. **Quit VoidX-Control** (and any other copy of this app) if it is talking to the pedal. The pedal accepts one
   connection at a time.
2. **Open the app.** It looks for pedals over USB, the local network and Bluetooth, and lists each one it finds with
   a **Connect** button.
3. **Pick a connection:**

   | Connection | Where | Notes |
   |---|---|---|
   | USB | Desktop only | Plug the pedal in with a USB cable. |
   | Bluetooth | Desktop, iPhone, iPad and Android | Allow Bluetooth access the first time the system asks. |
   | Wi-Fi | Desktop, iPhone, iPad and Android | The pedal and your device must be on the same network. If the pedal is not listed, type its address as `host:port` under *Other ways to connect*. iPhone and iPad ask for Local Network access the first time. |
   | Demo | Everywhere | A simulated pedal: try everything without hardware. |

4. **Start editing.** Editing is unlocked when you connect. The padlock at the bottom right locks it again, so you
   can browse without changing anything by accident.

After connecting, the **USB**, **Wi-Fi** and **Bluetooth** icons in the bottom bar show which connection is in use and
which others were found; click one to switch without disconnecting.

If the pedal is not found, see [Troubleshooting](guide/troubleshooting.md). After a disconnect the pedal can take up to
30 seconds to show up again.

## Find your way around

![The main screen: presets on the left, the signal chain and the selected block's controls](screenshots/main.png)

- **Presets** are listed on the left, with a search box at the top. Click one to load it; right-click it (or
  long-press on a touch screen) for Save as, Delete, Export and more.
- **The signal chain** fills the main area. Click a block to edit it below the chain, double-click it to switch it
  on or off, click an empty slot to add a block, and drag blocks to move them. The **IN** tile at the start opens the
  input gains, and the **OUT** tile at the end opens the Master panel with the volume, tempo and Global EQ.
- **The toolbar** at the top holds undo, redo and **A/B**, **Save**, the Library (books icon), Live mode and Settings
  (gear). On a phone, the Library, Settings, your pedals and Disconnect are in the menu at the top right.
- **The bottom bar** shows the preset level, the tempo and the connection, with the padlock and the tuner
  (tuning-fork icon) at the right.

Changes are sent to the pedal as you move a control, so you hear them straight away. They are kept in the preset only
when you press **Save**; an orange dot in the list and "Edited" under the preset name show unsaved changes.

Press **Ctrl+K** (**Cmd+K** on a Mac) for the command palette: type to find any action, block or preset. Every other
key is in [Keyboard shortcuts](guide/shortcuts.md).

## Next steps

- Shape a sound: [Editing](guide/editing.md)
- Keep and compare sounds, build setlists: [Presets, undo and the Library](guide/presets-library.md)
- Play on stage: [Live mode and the tuner](guide/live-and-tuner.md)
- Control the pedal from a MIDI keyboard or controller: [Settings and MIDI](guide/settings-midi.md#midi-control)
- Add amp captures and cabinet IRs: [Captures and IRs](guide/models-irs.md)
