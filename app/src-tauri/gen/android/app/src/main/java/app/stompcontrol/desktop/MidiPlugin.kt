package app.stompcontrol.desktop

import android.app.Activity
import android.content.Context
import android.content.pm.PackageManager
import android.media.midi.MidiDevice
import android.media.midi.MidiDeviceInfo
import android.media.midi.MidiManager
import android.media.midi.MidiOutputPort
import android.media.midi.MidiReceiver
import android.os.Handler
import android.os.Looper
import app.tauri.annotation.Command
import app.tauri.annotation.InvokeArg
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Channel
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSArray
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin
import java.io.IOException

@InvokeArg
class MidiOpenArgs {
  var id: Int = 0
  var index: Int = 0
  var name: String = ""
  lateinit var channel: Channel
}

@InvokeArg
class MidiCloseArgs {
  var id: Int = 0
}

/** Lists and opens MIDI inputs for the MIDI bridge and passes on what they send, byte for byte (android_midi.rs). */
@TauriPlugin
class MidiPlugin(private val activity: Activity) : Plugin(activity) {
  /** What Android calls an output port: the controller's output, so an input to the app. */
  private class Input(val device: MidiDeviceInfo, val port: Int, val name: String)
  private class Open(val device: MidiDevice, val port: MidiOutputPort)

  private val main = Handler(Looper.getMainLooper())
  private val open = HashMap<Int, Open>()

  private fun manager(): MidiManager? =
    if (activity.packageManager.hasSystemFeature(PackageManager.FEATURE_MIDI))
      activity.getSystemService(Context.MIDI_SERVICE) as? MidiManager
    else null

  @Suppress("DEPRECATION") // the replacement needs Android 13; both list MIDI 1.0 byte stream devices
  private fun list(manager: MidiManager): List<Input> =
    manager.devices.sortedBy { it.id }.flatMap { device ->
      val ports = device.ports.filter { it.type == MidiDeviceInfo.PortInfo.TYPE_OUTPUT }
      val text = { key: String -> device.properties.getString(key)?.trim().orEmpty() }
      val name = text(MidiDeviceInfo.PROPERTY_NAME)
        .ifEmpty { "${text(MidiDeviceInfo.PROPERTY_MANUFACTURER)} ${text(MidiDeviceInfo.PROPERTY_PRODUCT)}".trim() }
        .ifEmpty { "MIDI ${device.id}" }
      ports.map { port ->
        val own = port.name?.trim().orEmpty().ifEmpty { "${port.portNumber + 1}" }
        Input(device, port.portNumber, if (ports.size > 1) "$name $own" else name)
      }
    }

  @Command
  fun inputs(invoke: Invoke) {
    val manager = manager() ?: return invoke.reject("This device has no MIDI support")
    val names = JSArray()
    list(manager).forEach { names.put(it.name) }
    invoke.resolve(JSObject().apply { put("names", names) })
  }

  @Command
  fun open(invoke: Invoke) {
    val args = invoke.parseArgs(MidiOpenArgs::class.java)
    val manager = manager() ?: return invoke.reject("This device has no MIDI support")
    val input = list(manager).getOrNull(args.index)?.takeIf { it.name == args.name }
      ?: return invoke.reject("MIDI input \"${args.name}\" not found")
    manager.openDevice(input.device, { device ->
      val port = device?.openOutputPort(input.port)
      if (device == null || port == null) {
        device?.close()
        invoke.reject("Could not open MIDI input \"${args.name}\"")
      } else {
        port.connect(object : MidiReceiver() {
          override fun onSend(msg: ByteArray, offset: Int, count: Int, timestamp: Long) {
            // Clock and active sensing arrive many times a second and are of no use to a rule.
            val bytes = (offset until offset + count).map { msg[it].toInt() and 0xFF }.filter { it != 0xF8 && it != 0xFE }
            if (bytes.isNotEmpty()) args.channel.sendObject(bytes)
          }
        })
        synchronized(open) { open[args.id] = Open(device, port) }
        invoke.resolve()
      }
    }, main)
  }

  @Command
  fun close(invoke: Invoke) {
    val args = invoke.parseArgs(MidiCloseArgs::class.java)
    synchronized(open) { open.remove(args.id) }?.let {
      try {
        it.port.close()
        it.device.close()
      } catch (_: IOException) {
        // already gone: the controller was unplugged
      }
    }
    invoke.resolve()
  }
}
