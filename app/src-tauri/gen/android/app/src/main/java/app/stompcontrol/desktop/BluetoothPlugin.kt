package app.stompcontrol.desktop

import android.Manifest
import android.app.Activity
import android.bluetooth.BluetoothManager
import android.content.Context
import android.content.pm.PackageManager
import android.location.LocationManager
import android.os.Build
import androidx.core.content.ContextCompat
import androidx.core.location.LocationManagerCompat
import app.tauri.annotation.Command
import app.tauri.annotation.InvokeArg
import app.tauri.annotation.Permission
import app.tauri.annotation.PermissionCallback
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin

@InvokeArg
class PrepareArgs {
  var ask: Boolean = false
}

/** Asks for the Bluetooth permission, says why Bluetooth cannot be used, and starts btleplug's Java half (bluetooth.rs). */
@TauriPlugin(
  permissions = [
    Permission(strings = [Manifest.permission.BLUETOOTH_SCAN, Manifest.permission.BLUETOOTH_CONNECT], alias = "nearby"),
    Permission(strings = [Manifest.permission.ACCESS_FINE_LOCATION], alias = "location"),
  ]
)
class BluetoothPlugin(private val activity: Activity) : Plugin(activity) {
  // Android 12 split Bluetooth out of the location permission; asking for the wrong one is always refused.
  private val modern = Build.VERSION.SDK_INT >= Build.VERSION_CODES.S
  private val alias = if (modern) "nearby" else "location"
  private val needed =
    if (modern) listOf(Manifest.permission.BLUETOOTH_SCAN, Manifest.permission.BLUETOOTH_CONNECT)
    else listOf(Manifest.permission.ACCESS_FINE_LOCATION)

  private external fun start(): Boolean

  @Command
  fun prepare(invoke: Invoke) {
    val ask = invoke.parseArgs(PrepareArgs::class.java).ask
    if (ask && !allowed() && hasBluetoothLe()) requestPermissionForAlias(alias, invoke, "asked")
    else answer(invoke)
  }

  @PermissionCallback
  fun asked(invoke: Invoke) = answer(invoke)

  private fun answer(invoke: Invoke) {
    invoke.resolve(JSObject().apply { put("state", state()) })
  }

  private fun allowed() =
    needed.all { ContextCompat.checkSelfPermission(activity, it) == PackageManager.PERMISSION_GRANTED }

  private fun hasBluetoothLe() = activity.packageManager.hasSystemFeature(PackageManager.FEATURE_BLUETOOTH_LE)

  private fun state(): String {
    val adapter = (activity.getSystemService(Context.BLUETOOTH_SERVICE) as? BluetoothManager)?.adapter
    if (adapter == null || !hasBluetoothLe()) return "missing"
    if (!allowed()) return "denied"
    if (!adapter.isEnabled) return "off"
    if (!modern) {
      val location = activity.getSystemService(Context.LOCATION_SERVICE) as LocationManager
      if (!LocationManagerCompat.isLocationEnabled(location)) return "location-off"
    }
    return if (start()) "ready" else "failed"
  }
}
