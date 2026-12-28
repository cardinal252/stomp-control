---
title: Privacy policy
nav_order: 90
---

# Privacy policy

*Last updated: 28 December 2026*

Stomp Control is a free, open-source companion app for the StompStation PRO pedal, published under the
Apache-2.0 licence. It is an independent project and is not affiliated with or endorsed by Sonulab.

**The short version: Stomp Control does not collect, sell or share your personal data. It has no accounts of
its own, no advertising and no analytics or tracking.**

## What stays on your device

- **Pedal data.** Presets, settings, models and impulse responses are exchanged directly between the app and
  your pedal over USB, Bluetooth or your local network. This traffic does not pass through any server of ours.
- **App data.** Your remembered pedal address, unit nicknames, rig setlists, saved presets and the model and
  IR library are stored only on your own device.

## Permissions the app asks for

- **Bluetooth:** to connect to your pedal and to Bluetooth MIDI controllers.
- **Local network:** to find and talk to your pedal over Wi-Fi.
- **Location, on Android 11 and older only:** those versions of Android require it before an app may look for
  Bluetooth devices. The app does not read or store your location. It is not requested on any other system.

None of these is used for anything else.

## Third-party services the app can contact

Stomp Control contacts these when you use the matching feature. The one exception is the desktop app's check for
new versions, which also runs when the app starts:

- **TONE3000** (tone3000.com), if you choose to sign in and browse or download models and IRs. You sign in on
  their website; the app receives a sign-in token, which it keeps on your device and sends only to TONE3000.
  Their [privacy policy](https://www.tone3000.com) applies to your account and activity there.
- **Sonulab** (sonulab.com), to read the list of available pedal firmware when you ask for a firmware check, or
  open Settings > About with Development features on. The app does not download
  firmware; it can open the vendor's page in your browser.
- **GitHub** (github.com), on the desktop builds only, to check for new versions of the app when it starts
  and when you ask, and to download one when you choose to. The check at startup can be turned off in Settings > About.

Those services can see your IP address and the request itself, as with any website. We do not receive or
store that information.

## Children

The app is not directed at children and collects no personal information from anyone.

## Changes and contact

If this policy changes, the new version is published on this page with a new date. For questions, open an
issue at [github.com/cardinal252/stomp-control](https://github.com/cardinal252/stomp-control/issues).
