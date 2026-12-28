# Troubleshooting

Back to the [guide index](README.md).

**The app cannot connect.**
- The pedal accepts one connection at a time. Quit VoidX-Control (and any other copy of this app, or `stompctl`) first.
- USB is available in the desktop app only. If a plugged-in unit is not listed, a diagnostics log lists every USB serial port the computer sees (its IDs and product name, not its serial number), which shows whether the unit is there under another name or missing a driver.
- Wi-Fi: the pedal and your computer, tablet or phone must be on the same network. On iPhone and iPad, allow Local Network access when asked. If the pedal is not found, type its address as `host:port`; the app remembers the last address that connected and fills it in next time. With nothing on USB the app listens for up to 9 seconds (3 seconds if the last unit you connected, such as an AMP Station, has no Wi-Fi), tries the last address, and then asks the addresses on your network on the ports it has seen the pedal use (only after it has found the pedal once); if the pedal is still not found, a diagnostics log shows whether the scan failed and how many devices it heard on the network.
- The pedal can take up to 30 seconds to be found again after a disconnect. Release builds scan Bluetooth from the start; other builds only when you tick *Also look over Bluetooth* on the connect screen.
- Bluetooth: allow Bluetooth access the first time the system asks. On Android the app asks when you first press a Bluetooth button; if you refused, allow *Nearby devices* (*Location* on Android 11 and older) in Android's Settings > Apps > StompStation Control > Permissions. The browser build only offers the demo.

**A connection fails and I do not know why.** Turn on **Diagnostics** (the connect screen's *Having trouble connecting?*, or Settings > About), try to connect again, then **Copy log** or **Save log** and send it with your report. The log is kept in memory and never records the licence, `key`, `pwd`, Wi-Fi details or the device ID. See [Settings](settings-midi.md#about-updates-and-diagnostics). With a StompStation Core, an AMP Station or another unit the app has not been tested on, the log also lists how that unit differs from a StompStation PRO (names, types and ranges, never your values), which is what is needed to support it.

**I want to switch from USB to Wi-Fi or Bluetooth without disconnecting.** The USB, Wi-Fi and Bluetooth icons in the bottom bar show which one is in use and what else was found; click one to switch. A pedal that is not found, or a transport the platform does not support, is greyed out.

**The pedal is on firmware 2.5.3.** The app reads its replies correctly over USB. Wi-Fi and Bluetooth have not been tried with 2.5.3, so a diagnostics log would be welcome if something looks wrong there.

**I can see everything but cannot change anything.** Editing is locked. Press the padlock at the bottom right to unlock it. Live mode locks it while it is open and restores it when you leave.

**The pedal is locked with a password.** Turn on Settings > About > Development features, then enter the password in Settings > Device (USB or Wi-Fi only; not yet confirmed on a real pedal). See [Settings](settings-midi.md#settings).

**A change was refused, with a message about the pedal.** Some writes are only allowed in the demo and simulator until they have been tried on a real pedal, such as applying a snapshot or changing the pedal's ground lift. The message names the reason. [Known limits](limits.md) lists what is allowed.

**Changes from the MIDI bridge disappeared.** That is by design: the bridge never saves. Choosing a preset again brings back what is stored. Use **Save** to keep an edit.

**macOS says the app cannot be opened, or Windows shows SmartScreen.** The builds may not be code-signed. On macOS, right-click the app and choose **Open**. On Windows, choose **More info**, then **Run anyway**.

**TONE3000 will not sign in.** Sign-in opens tone3000.com in your web browser and the app waits for it. If it stays on "waiting" after you closed that tab, start the sign-in again; a new attempt ends the old one. A build without a TONE3000 key cannot browse at all. Real TONE3000 sign-in has not been tried end to end; see [Captures and IRs](models-irs.md).

**A MIDI controller moves nothing in the bridge.** Check that its port is ticked and that you pressed **Start** (a port plugged in or switched back on afterwards is picked up within a few seconds; if the Live strip does not list it, press Stop and Start), that a rule matches its channel and CC (press **Learn** and move it), and that editing is unlocked. Two controllers on the same channel and CC cannot be told apart; give each its own channel.

**A footswitch only works on every second press in the bridge.** It probably sends 127 and 0 on alternate presses while the rule has **Toggle** ticked: untick it. If it sends 127 every time, tick it.

**The Library does not remember my snapshots.** They are stored in the browser storage of the app on this computer and are not sent to the pedal. If that storage is full the app says so; export snapshots to files and delete some.
