---
title: Home
nav_order: 1
description: User guide for Stomp Control, an unofficial, open companion app for the StompStation PRO pedal.
permalink: /
---

# Stomp Control
{: .fs-9 }

An open, cross-platform companion app for the StompStation PRO pedal: edit the signal chain, manage presets and
setlists, tune, and play live, on macOS, Windows, Linux, iPhone, iPad and Android.
{: .fs-6 .fw-300 }

[Download the app](https://github.com/cardinal252/stomp-control/releases/latest){: .btn .btn-primary .fs-5 .mb-4 .mb-md-0 .mr-2 }
[iPhone and iPad](https://apps.apple.com/app/stomp-control/id6843680537){: .btn .fs-5 .mb-4 .mb-md-0 .mr-2 }
[Get started]({{ "/getting-started.html" | relative_url }}){: .btn .fs-5 .mb-4 .mb-md-0 }

![The editor: preset list, signal chain and the Amp block's dials](screenshots/dials.png)

Stomp Control is an unofficial, independent project. It is not made by Sonulab and does not replace their
support. It talks to the pedal over USB, Bluetooth or Wi-Fi, and has a built-in demo you can try with no pedal at all.

<div class="shots">
  <figure>
    <img src="{{ 'screenshots/face-amp.png' | relative_url }}" alt="The amp drawn as a head and cab">
    <figcaption><strong>Faceplates</strong>: amps and effects drawn as the real thing.</figcaption>
  </figure>
  <figure>
    <img src="{{ 'screenshots/live-setlist.png' | relative_url }}" alt="Live mode with a setlist">
    <figcaption><strong>Live mode</strong>: presets, setlists and notes for the stage.</figcaption>
  </figure>
  <figure>
    <img src="{{ 'screenshots/library-snapshots.png' | relative_url }}" alt="Library snapshots compared with the current sound">
    <figcaption><strong>Library</strong>: snapshots, backups and setlists.</figcaption>
  </figure>
  <figure>
    <img src="{{ 'screenshots/master-global-eq.png' | relative_url }}" alt="The Global EQ on the Master panel">
    <figcaption><strong>Global EQ</strong>: drag four bands on a curve.</figcaption>
  </figure>
</div>

## In this guide

| Page | What is in it |
|---|---|
| [Getting started](getting-started.md) | Install the app, connect your pedal, find your way around |
| [Editing](guide/editing.md) | The signal chain, input gains, dials, sliders and faceplates, the Faces view, Dual Amp, Master and Global EQ, parallel routing |
| [Presets, undo and the Library](guide/presets-library.md) | Rename, recolour, save as, delete, reorder, export and import; undo, redo and A/B; snapshots, backup, setlists, effect templates and preset levels |
| [Live mode and the tuner](guide/live-and-tuner.md) | The stage view, setlists and notes, the tuner |
| [Captures and IRs](guide/models-irs.md) | Your capture and IR library, TONE3000, sending files to the pedal |
| [Settings and MIDI](guide/settings-midi.md) | The pedal's global settings, theme and language, assigning a CC, the live MIDI bridge, updates and diagnostics |
| [Keyboard shortcuts](guide/shortcuts.md) | Every key in one table |
| [Troubleshooting](guide/troubleshooting.md) | Connection problems, locked editing, unsigned builds |
| [Known limits](guide/limits.md) | What has been tried on a real pedal, what is demo only, platform status |

What changed in each version is in the [changelog](https://github.com/cardinal252/stomp-control/blob/main/CHANGELOG.md).

## Good to know

- **Not everything is sent to a real pedal yet.** The app only sends the changes that have been tried on real
  hardware; anything else works in the demo and is refused, with a reason, on a pedal. [Known limits](guide/limits.md)
  lists both.
- **Tested mostly on macOS.** Windows, Linux, iPhone, iPad and Android builds are made on every release, but the
  project has tried little or nothing of them on real devices ([platforms](guide/limits.md#platforms)). Reports are welcome.
- **The guide is in English.** The app itself can also be shown in German, Dutch, Italian, French, Spanish or Czech
  (Settings > Theme > Language).

Found a problem or have a question? [Open an issue on GitHub](https://github.com/cardinal252/stomp-control/issues).
The [Unit report](guide/settings-midi.md#about-updates-and-diagnostics) in Settings > About gives a text file to attach.
