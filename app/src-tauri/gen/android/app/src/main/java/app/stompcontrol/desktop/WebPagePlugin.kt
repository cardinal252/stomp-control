package app.stompcontrol.desktop

import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import androidx.appcompat.app.AppCompatActivity
import app.tauri.annotation.Command
import app.tauri.annotation.InvokeArg
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Channel
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin

@InvokeArg
class WebPageArgs {
  var url: String = ""
  /** For a sign-in: gets `{"url": …}` when the page comes back to the app, or `{"closed": true}`. */
  var channel: Channel? = null
}

/** The scheme of the sign-in's way back, as in AndroidManifest.xml and `APP_REDIRECT` (tone3000/mod.rs). */
private const val SCHEME = "stompcontrol"
private const val SETTLE_MS = 700L

/**
 * TONE3000's pages in a browser tab over the app (a Custom Tab): the user's own browser, so the app never sees what is
 * typed and "sign in with" works. A browser without Custom Tabs opens as itself (tone3000/android.rs).
 */
@TauriPlugin
class WebPagePlugin(private val activity: Activity) : Plugin(activity) {
  private val main = Handler(Looper.getMainLooper())

  // Main thread only.
  private var waiting: Channel? = null
  private var inTab = false
  private var left = false

  /** The default browser, if it can show a tab over the app. */
  private fun tabBrowser(): String? {
    val browser = activity.packageManager
      .resolveActivity(Intent(Intent.ACTION_VIEW, Uri.parse("https://example.com")), 0)?.activityInfo?.packageName
    val service = Intent("android.support.customtabs.action.CustomTabsService").setPackage(browser ?: return null)
    return if (activity.packageManager.resolveService(service, 0) != null) browser else null
  }

  @Command
  fun open(invoke: Invoke) {
    val args = invoke.parseArgs(WebPageArgs::class.java)
    main.post {
      val browser = tabBrowser()
      val page = Intent(Intent.ACTION_VIEW, Uri.parse(args.url)).setPackage(browser)
        .putExtras(Bundle().apply { putBinder("android.support.customtabs.extra.SESSION", null) })
      try {
        waiting = args.channel
        inTab = browser != null
        left = false
        activity.startActivity(page)
        invoke.resolve()
      } catch (_: ActivityNotFoundException) {
        waiting = null
        invoke.reject("This device has no web browser")
      }
    }
  }

  /** The app itself stopped waiting (cancelled or timed out). */
  @Command
  fun forget(invoke: Invoke) {
    main.post {
      waiting = null
      invoke.resolve()
    }
  }

  private fun tell(key: String, value: Any) {
    waiting?.send(JSObject().apply { put(key, value) })
    if (key == "closed") waiting = null
  }

  // Any page can open this link, so what it says is checked against the sign-in's own `state` in Rust, and a link that
  // does not match leaves the sign-in waiting.
  override fun onNewIntent(intent: Intent) {
    val url = intent.data ?: return
    if (url.scheme == SCHEME) main.post {
      left = false
      tell("url", url.toString())
    }
  }

  override fun onPause(activity: AppCompatActivity) {
    left = true
  }

  /** Back in front without the link: the tab was closed. A separate browser may still be in the middle of it. */
  override fun onResume(activity: AppCompatActivity) {
    if (waiting == null || !inTab || !left) return
    val mine = waiting
    main.postDelayed({ if (waiting === mine && left) tell("closed", true) }, SETTLE_MS)
  }
}
