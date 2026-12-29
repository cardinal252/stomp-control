# Android

Back to [development.md](development.md).

The app talks to the pedal over Wi-Fi/Ethernet or Bluetooth LE (btleplug). USB serial is not built for Android.

## CI
`release.yml` has an `android` job (every tag, or a manual run with the `android` box ticked, optionally with the `desktop` box unticked). It installs the SDK and NDK 27, builds an APK for all four ABIs (JDK 17), signs it, uploads it as the `android-apk` workflow artifact and, on a tag, attaches it to the draft release. With the `ANDROID_KEYSTORE`, `ANDROID_KEYSTORE_PASSWORD` and `ANDROID_KEY_ALIAS` secrets it signs with your key; without them it uses a throwaway key (fine for test installs, but later builds cannot update it). The generated project lives in `app/src-tauri/gen/android` (committed; the job only runs `tauri android init` if it is missing).

## Building locally
One-time: `brew install --cask android-commandlinetools`, then
```bash
export ANDROID_HOME=/opt/homebrew/share/android-commandlinetools
sdkmanager "platforms;android-34" "build-tools;34.0.0" "platform-tools" "ndk;27.0.12077973"
rustup target add aarch64-linux-android armv7-linux-androideabi x86_64-linux-android i686-linux-android
```
Build (JDK 17 or newer; if `cargo` is Homebrew's, put `~/.rustup/toolchains/stable-aarch64-apple-darwin/bin` first on `PATH`):
```bash
export NDK_HOME=$ANDROID_HOME/ndk/27.0.12077973 JAVA_HOME=$(/usr/libexec/java_home -v 21)
cd app && pnpm tauri android build --apk --target aarch64 --ci
```
The output is an unsigned APK under `src-tauri/gen/android/app/build/outputs/apk/`. Sign it with `zipalign` and `apksigner` from `$ANDROID_HOME/build-tools/34.0.0` before installing (`adb install`).

## Known gaps
- One tester has run 1.0.8 on a real Android phone with a pedal over Bluetooth (reported 2026-12-29): the pedal is found and connects, but loading is slow. Everything else is emulator only; Wi-Fi to a pedal has not been tried on Android at all.
- Not built for Android: USB serial, the in-app updater and the TONE3000 sign-in (it opens the system browser; see [tone3000.md](tone3000.md)). Updates are manual (install a new APK, signed with the same key).
- mDNS discovery may need a Wi-Fi multicast lock on real devices (the manifest has the permissions; the lock is not taken). Entering the pedal's address by hand works regardless.

## MIDI bridge
`midir` has no Android backend, so `MidiPlugin.kt` lists and opens the inputs through Android's MIDI service (`MidiManager`) and passes the raw bytes to `android_midi.rs`; from there `bridge.rs` works as on the other systems, including noticing a controller that is unplugged or comes back (it looks every 2 s). Clock and active sensing are dropped on the Kotlin side. USB needs no permission.

- **Bluetooth MIDI:** Android has no system screen that connects a Bluetooth MIDI controller, and this app does not do it yet (`bluetooth_midi_kind` is `none`). One that another app has connected should be listed.
- **Tried** on an Android 16 emulator (2026-12-29) with a throwaway app offering a virtual MIDI device that sent CC 40, against the simulated pedal: listed, started, moved the parameter, stopped, and was heard again after being removed and put back. **Not tried:** a real controller, a real phone, or a phone holding a USB controller and a Bluetooth pedal together.

## Bluetooth
Built 2026-12-25 on the same `ble.rs` as the other platforms.

- **Java half:** btleplug's Android backend is part Java. `app/build.gradle.kts` asks `cargo metadata` where the crate in `Cargo.lock` is and compiles the sources inside it, so the two halves cannot drift apart. `proguard-rules.pro` keeps those classes: they are reached only through JNI, and without the rules a debug build works and a release build fails.
- **Getting ready:** `bluetooth_prepare` (`bluetooth.rs`) calls `BluetoothPlugin.kt`, which asks for the permission, checks that Bluetooth is on, and starts btleplug from the main thread. It answers with one word (`ready`, `denied`, `off`, `location-off`, `missing`, `failed`); the text for each is `connect.bt.*`. The app asks when a Bluetooth button is pressed, never at launch; once allowed, Bluetooth joins the first scan.
- **Permissions:** `BLUETOOTH_SCAN` (`neverForLocation`) and `BLUETOOTH_CONNECT` from Android 12; Location up to Android 11, where a scan finds nothing unless Location is also on.
- **Differences handled in `ble.rs`:** the adapter is one for the whole app, so what earlier scans heard is cleared before each scan; Android silently ignores a sixth scan start within 30 s, so the sixth waits; notifications do not end when the link drops, so a silent request asks whether the link is still up; after connecting it asks for the high connection priority (Android's default pace is slow for the 92 KB tree) and keeps it while connected. Neither the gain nor the battery cost has been measured on a phone; the log says `asked Android for a fast link`.

**Tried** between two Android 16 emulators (they share a virtual radio): a throwaway app on the second advertised as a StompStation with the UART service and relayed to `stompsim`. Refusing and allowing the permission, scanning, connecting, reading the whole tree (92 KB in 2.0 s, MTU 517), a write, losing the radio, reconnecting, and Bluetooth switched off all worked.

**Not tried by the developer:** a real phone or a real pedal, Android 15 and older (the Location path is Android 11 and older), the scan limit against Android itself, sending captures or IRs, and long sessions or the screen locking. A virtual radio has no interference, so its speed says nothing about a phone.

**First check on a phone:** install the APK, press *Also look over Bluetooth*, allow, connect, and note the read time from the diagnostics log. Then change a parameter, walk out of range and back, and leave it connected for an hour with the screen locking. Unlocking a password-protected pedal does not work over Bluetooth on any platform.
