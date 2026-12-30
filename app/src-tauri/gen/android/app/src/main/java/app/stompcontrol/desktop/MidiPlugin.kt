package app.stompcontrol.desktop

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.bluetooth.BluetoothAdapter
import android.bluetooth.BluetoothDevice
import android.bluetooth.BluetoothManager
import android.bluetooth.BluetoothProfile
import android.bluetooth.le.ScanCallback
import android.bluetooth.le.ScanFilter
import android.bluetooth.le.ScanResult
import android.bluetooth.le.ScanSettings
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.media.midi.MidiDevice
import android.media.midi.MidiDeviceInfo
import android.media.midi.MidiManager
import android.media.midi.MidiOutputPort
import android.media.midi.MidiReceiver
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.ParcelUuid
import android.os.SystemClock
import android.webkit.WebView
import androidx.appcompat.app.AppCompatActivity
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

@InvokeArg
class MidiBluetoothArgs {
  var id: String = ""
}

/** The service every Bluetooth MIDI controller offers. */
private val MIDI_SERVICE: ParcelUuid = ParcelUuid.fromString("03B80E5A-EDE8-4B33-A751-6CE34EC4C700")
private const val SCAN_MS = 5_000L
private const val CONNECT_MS = 20_000L
private const val LINK_CHECK_MS = 250L
private const val SEEK_GAP_MS = 31_000L
private const val NOTICE_MS = 3_000L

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

  @Suppress("DEPRECATION")
  private fun address(device: MidiDeviceInfo): String? =
    device.properties.getParcelable<BluetoothDevice>(MidiDeviceInfo.PROPERTY_BLUETOOTH_DEVICE)?.address

  @Suppress("DEPRECATION") // the replacement needs Android 13; both list MIDI 1.0 byte stream devices
  private fun list(manager: MidiManager): List<Input> =
    manager.devices.sortedBy { it.id }.flatMap { device ->
      val ports = device.ports.filter { it.type == MidiDeviceInfo.PortInfo.TYPE_OUTPUT }
      val text = { key: String -> device.properties.getString(key)?.trim().orEmpty() }
      // Android may not know the name of a controller it has not scanned for since it started.
      val name = address(device)?.let { known.getString(it, null) }.orEmpty()
        .ifEmpty { text(MidiDeviceInfo.PROPERTY_NAME) }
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

  // Bluetooth controllers. Android lists one as a MIDI device for as long as an app holds it open, so the ones connected
  // here are kept in `bluetooth` (by address). The permission is asked for by BluetoothPlugin before any of this.
  // Used on the main thread only.
  private val bluetooth = HashMap<String, MidiDevice>()
  private var watching = false

  /** Drop a controller that was switched off or went out of reach, and listen for it to come back. */
  private fun watch(manager: MidiManager) {
    if (watching) return
    watching = true
    @Suppress("DEPRECATION")
    manager.registerDeviceCallback(object : MidiManager.DeviceCallback() {
      override fun onDeviceRemoved(device: MidiDeviceInfo) {
        bluetooth.entries.filter { it.value.info.id == device.id }.map { it.key }.forEach(::lost)
      }
    }, main)
  }

  /**
   * The link to one is gone. Android does not always notice (Bluetooth switched off), and then hands out the dead device
   * again, so everything that holds it is closed: ours and the bridge's.
   */
  private fun lost(address: String) {
    bluetooth.remove(address)?.let(::shut)
    synchronized(open) {
      val dead = open.filterValues { address(it.device.info) == address }.keys
      dead.mapNotNull { open.remove(it) }
    }.forEach(::shut)
    // The bridge looks at the inputs every 2 s: a controller that is back sooner would not be opened again.
    notBefore = SystemClock.elapsedRealtime() + NOTICE_MS
    seek()
  }

  private fun shut(input: Open) {
    try {
      input.port.close()
    } catch (_: IOException) {
      // already gone
    }
    shut(input.device)
  }

  private fun shut(device: MidiDevice) {
    try {
      device.close()
    } catch (_: IOException) {
      // already gone
    }
  }

  private fun adapter() = (activity.getSystemService(Context.BLUETOOTH_SERVICE) as? BluetoothManager)?.adapter

  /** Android hands over the MIDI device at once, whether or not the controller is there: wait for the link itself. */
  @SuppressLint("MissingPermission")
  private fun whenLinked(device: BluetoothDevice, until: Long, done: (Boolean) -> Unit) {
    val linked = try {
      val state = (activity.getSystemService(Context.BLUETOOTH_SERVICE) as? BluetoothManager)
        ?.getConnectionState(device, BluetoothProfile.GATT)
      state == BluetoothProfile.STATE_CONNECTED
    } catch (_: SecurityException) {
      return done(false)
    }
    if (linked || SystemClock.elapsedRealtime() >= until) done(linked)
    else main.postDelayed({ whenLinked(device, until, done) }, LINK_CHECK_MS)
  }

  @SuppressLint("MissingPermission")
  @Command
  fun scan(invoke: Invoke) {
    main.post {
      try {
        val adapter = adapter()
        val scanner = adapter?.bluetoothLeScanner ?: return@post invoke.reject("Bluetooth is off")
        val found = LinkedHashMap<String, String>()
        fun add(device: BluetoothDevice, name: String?) {
          val heard = name?.trim().orEmpty().ifEmpty { device.name?.trim().orEmpty() }
          if (heard.isNotEmpty() || device.address !in found) found[device.address] = heard.ifEmpty { "Bluetooth MIDI" }
        }
        // Connected or paired ones may not be advertising.
        bluetooth.values.forEach { d ->
          @Suppress("DEPRECATION")
          d.info.properties.getParcelable<BluetoothDevice>(MidiDeviceInfo.PROPERTY_BLUETOOTH_DEVICE)?.let { add(it, null) }
        }
        adapter.bondedDevices.filter { it.uuids?.contains(MIDI_SERVICE) == true }.forEach { add(it, null) }
        var failed = 0
        val callback = object : ScanCallback() {
          override fun onScanResult(type: Int, result: ScanResult) = add(result.device, result.scanRecord?.deviceName)
          override fun onScanFailed(code: Int) { failed = code }
        }
        scanner.startScan(
          listOf(ScanFilter.Builder().setServiceUuid(MIDI_SERVICE).build()),
          ScanSettings.Builder().setScanMode(ScanSettings.SCAN_MODE_LOW_LATENCY).build(),
          callback
        )
        main.postDelayed({
          try {
            scanner.stopScan(callback)
          } catch (_: Exception) {
            // Bluetooth was switched off, or the permission taken away, meanwhile
          }
          if (failed != 0 && found.isEmpty()) return@postDelayed invoke.reject("The Bluetooth scan failed ($failed)")
          val list = JSArray()
          names.putAll(found)
          found.forEach { (address, name) -> list.put(entry(address, name)) }
          seek() // the permission may be new
          invoke.resolve(JSObject().apply { put("controllers", list) })
        }, SCAN_MS)
      } catch (e: SecurityException) {
        invoke.reject("Bluetooth is not allowed")
      }
    }
  }

  /** Connect one and keep it, then say what went wrong (null: nothing). A second request joins one under way. */
  private fun link(address: String, done: (String?) -> Unit) {
    val manager = manager() ?: return done("This device has no MIDI support")
    if (address in bluetooth) return done(null)
    linking[address]?.let { return it.plusAssign(done) }
    linking[address] = mutableListOf(done)
    fun finish(problem: String?) {
      linking.remove(address)?.forEach { it(problem) }
      // The user may have pressed Forget meanwhile.
      if (!known.contains(address)) bluetooth.remove(address)?.let(::shut)
      seek()
    }
    try {
      val device = adapter()?.getRemoteDevice(address) ?: return finish("Bluetooth is off")
      watch(manager)
      manager.openBluetoothDevice(device, { opened ->
        if (opened == null) finish("The controller did not connect")
        else whenLinked(device, SystemClock.elapsedRealtime() + CONNECT_MS) { linked ->
          if (linked) bluetooth.put(address, opened)?.let(::shut) else shut(opened)
          finish(if (linked) null else "The controller did not answer")
        }
      }, main)
    } catch (e: SecurityException) {
      finish("Bluetooth is not allowed")
    } catch (e: IllegalArgumentException) {
      finish("Not a Bluetooth address")
    }
  }

  @Command
  fun connect(invoke: Invoke) {
    val address = invoke.parseArgs(MidiBluetoothArgs::class.java).id
    main.post {
      link(address) { problem ->
        if (problem != null) return@link invoke.reject(problem)
        known.edit().putString(address, names[address] ?: "Bluetooth MIDI").apply()
        invoke.resolve()
      }
    }
  }

  /** Disconnect one and forget it, so it does not come back by itself. */
  @Command
  fun disconnect(invoke: Invoke) {
    val address = invoke.parseArgs(MidiBluetoothArgs::class.java).id
    main.post {
      known.edit().remove(address).apply()
      bluetooth.remove(address)?.let(::shut)
      seek()
      invoke.resolve()
    }
  }

  /** The remembered controllers, without a scan. */
  @Command
  fun known(invoke: Invoke) {
    main.post {
      val list = JSArray()
      known.all.entries.sortedBy { it.value.toString() }.forEach { list.put(entry(it.key, it.value.toString())) }
      invoke.resolve(JSObject().apply { put("controllers", list) })
    }
  }

  private fun entry(address: String, name: String) = JSObject().apply {
    put("id", address)
    put("name", name)
    put("connected", address in bluetooth)
    put("known", known.contains(address))
  }

  // Reconnecting. A controller the user connected is remembered by its address (never by its name: someone else's of the
  // same model may be in the room). While one is missing and the app is in front, a low-power scan listens for it.
  private val known by lazy { activity.getSharedPreferences("bluetooth-midi", Context.MODE_PRIVATE) }
  private val names = HashMap<String, String>()
  private val linking = HashMap<String, MutableList<(String?) -> Unit>>()
  private var inFront = true
  private var seeking: ScanCallback? = null
  private var lastSeek = -SEEK_GAP_MS
  private var notBefore = 0L
  private val seekAgain = Runnable { seek() }

  private fun missing() = known.all.keys.filter { it !in bluetooth && it !in linking }

  private fun allowed() = Build.VERSION.SDK_INT < Build.VERSION_CODES.S ||
    activity.checkSelfPermission(Manifest.permission.BLUETOOTH_SCAN) == PackageManager.PERMISSION_GRANTED &&
    activity.checkSelfPermission(Manifest.permission.BLUETOOTH_CONNECT) == PackageManager.PERMISSION_GRANTED

  @SuppressLint("MissingPermission")
  private fun stopSeeking() {
    val callback = seeking ?: return
    seeking = null
    try {
      adapter()?.bluetoothLeScanner?.stopScan(callback)
    } catch (_: Exception) {
      // Bluetooth is off or no longer allowed: the scan ended with it
    }
  }

  /** Start or stop listening for missing controllers. Never asks for a permission. */
  @SuppressLint("MissingPermission")
  private fun seek() {
    main.removeCallbacks(seekAgain)
    val scanner = if (inFront && linking.isEmpty() && missing().isNotEmpty() && allowed()) adapter()?.bluetoothLeScanner else null
    if (scanner == null) return stopSeeking()
    if (seeking != null) return
    // Scan starts are limited, and the pedal needs them too (ble.rs keeps one free for this).
    val wait = maxOf(lastSeek + SEEK_GAP_MS, notBefore) - SystemClock.elapsedRealtime()
    if (wait > 0) {
      main.postDelayed(seekAgain, wait)
      return
    }
    lastSeek = SystemClock.elapsedRealtime()
    val callback = object : ScanCallback() {
      override fun onScanResult(type: Int, result: ScanResult) {
        val address = result.device.address
        if (seeking !== this || address !in missing()) return
        stopSeeking()
        link(address) {}
      }

      override fun onScanFailed(code: Int) {
        if (seeking !== this) return
        seeking = null
        main.postDelayed(seekAgain, SEEK_GAP_MS)
      }
    }
    try {
      scanner.startScan(
        listOf(ScanFilter.Builder().setServiceUuid(MIDI_SERVICE).build()),
        ScanSettings.Builder().setScanMode(ScanSettings.SCAN_MODE_LOW_POWER).build(),
        callback
      )
      seeking = callback
    } catch (_: Exception) {
      main.postDelayed(seekAgain, SEEK_GAP_MS)
    }
  }

  private val radio = object : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
      if (intent.action == BluetoothDevice.ACTION_ACL_DISCONNECTED) {
        @Suppress("DEPRECATION")
        val gone = intent.getParcelableExtra<BluetoothDevice>(BluetoothDevice.EXTRA_DEVICE)?.address
        if (gone != null && gone in bluetooth) lost(gone)
        return
      }
      when (intent.getIntExtra(BluetoothAdapter.EXTRA_STATE, 0)) {
        BluetoothAdapter.STATE_TURNING_OFF, BluetoothAdapter.STATE_OFF -> {
          stopSeeking() // the scan ends without a word
          bluetooth.keys.toList().forEach(::lost)
        }
        BluetoothAdapter.STATE_ON -> seek()
      }
    }
  }

  override fun load(webView: WebView) {
    super.load(webView)
    activity.registerReceiver(radio, IntentFilter(BluetoothAdapter.ACTION_STATE_CHANGED).apply {
      addAction(BluetoothDevice.ACTION_ACL_DISCONNECTED)
    })
    main.post { seek() }
  }

  override fun onPause(activity: AppCompatActivity) {
    inFront = false
    main.post { seek() }
  }

  override fun onResume(activity: AppCompatActivity) {
    inFront = true
    main.post { seek() }
  }

  override fun onDestroy(activity: AppCompatActivity) {
    try {
      activity.unregisterReceiver(radio)
    } catch (_: IllegalArgumentException) {
      // was not registered
    }
  }

  @Command
  fun close(invoke: Invoke) {
    val args = invoke.parseArgs(MidiCloseArgs::class.java)
    synchronized(open) { open.remove(args.id) }?.let(::shut)
    invoke.resolve()
  }
}
