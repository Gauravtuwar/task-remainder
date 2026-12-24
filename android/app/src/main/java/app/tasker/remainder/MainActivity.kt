package app.tasker.remainder

import android.Manifest
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.ConnectivityManager
import android.net.Network
import android.os.Build
import android.os.Bundle
import android.webkit.CookieManager
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.content.ContextCompat
import com.getcapacitor.BridgeActivity
import org.json.JSONObject

class MainActivity : BridgeActivity() {

    private var pendingDeepLinkPath: String? = null
    private var networkCallback: ConnectivityManager.NetworkCallback? = null

    private val notificationPermissionLauncher =
        registerForActivityResult(ActivityResultContracts.RequestPermission()) { _ ->
            notifyCapabilitiesChanged()
        }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        TaskerNotificationChannels.ensureAllChannels(this)
        extractDeepLink(intent)?.let { pendingDeepLinkPath = it }

        // Persistent session cookies for WebView + background AlarmSyncWorker parity
        val cookieManager = CookieManager.getInstance()
        cookieManager.setAcceptCookie(true)
        bridge?.webView?.let { webView ->
            cookieManager.setAcceptThirdPartyCookies(webView, true)
            webView.addJavascriptInterface(TaskerJsBridge(this), "TaskerAndroid")
        }

        // Hardware Back button navigates browser history before closing
        onBackPressedDispatcher.addCallback(
            this,
            object : OnBackPressedCallback(true) {
                override fun handleOnBackPressed() {
                    val webView = bridge?.webView
                    if (webView != null && webView.canGoBack()) {
                        webView.goBack()
                    } else {
                        isEnabled = false
                        onBackPressedDispatcher.onBackPressed()
                    }
                }
            },
        )

        registerConnectivitySync()
        dispatchPendingDeepLinkDelayed()
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        extractDeepLink(intent)?.let { path ->
            pendingDeepLinkPath = path
            dispatchPendingDeepLinkDelayed()
        }
    }

    override fun onResume() {
        super.onResume()
        notifyCapabilitiesChanged()
        AlarmSyncWorker.enqueueOneTime(this)
        dispatchPendingDeepLinkDelayed()
    }

    override fun onPause() {
        super.onPause()
        try {
            CookieManager.getInstance().flush()
        } catch (_: Exception) {
        }
    }

    override fun onDestroy() {
        unregisterConnectivitySync()
        super.onDestroy()
    }

    fun requestPostNotificationsPermissionFromBridge() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            if (ContextCompat.checkSelfPermission(
                    this,
                    Manifest.permission.POST_NOTIFICATIONS,
                ) != PackageManager.PERMISSION_GRANTED
            ) {
                notificationPermissionLauncher.launch(Manifest.permission.POST_NOTIFICATIONS)
                return
            }
        }
        notifyCapabilitiesChanged()
    }

    private fun extractDeepLink(intent: Intent?): String? {
        if (intent == null) return null
        val extra = intent.getStringExtra("tasker_deep_link")
        if (!extra.isNullOrBlank()) {
            return AlarmScheduleCalculator.sanitizeDeepLinkPath(extra)
        }
        val data = intent.data?.toString()
        if (!data.isNullOrBlank()) {
            return AlarmScheduleCalculator.sanitizeDeepLinkPath(data)
        }
        return null
    }

    private fun dispatchPendingDeepLinkDelayed() {
        val path = pendingDeepLinkPath ?: return
        val webView = bridge?.webView ?: return
        webView.postDelayed({
            val safeLiteral = JSONObject.quote(path)
            webView.evaluateJavascript(
                "if(typeof window.__taskerHandleNativeDeepLink==='function'){window.__taskerHandleNativeDeepLink($safeLiteral);}else{window.dispatchEvent(new CustomEvent('tasker-native-deeplink',{detail:{path:$safeLiteral}}));}",
                null,
            )
            pendingDeepLinkPath = null
        }, 700L)
    }

    private fun notifyCapabilitiesChanged() {
        val webView = bridge?.webView ?: return
        webView.post {
            webView.evaluateJavascript(
                "window.dispatchEvent(new CustomEvent('tasker-native-capabilities-changed'));if(typeof window.__taskerHandleNativeAlarmSynced==='function'){window.__taskerHandleNativeAlarmSynced();}",
                null,
            )
        }
    }

    private fun registerConnectivitySync() {
        val cm = getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
        val callback = object : ConnectivityManager.NetworkCallback() {
            override fun onAvailable(network: Network) {
                AlarmSyncWorker.enqueueOneTime(applicationContext)
            }
        }
        networkCallback = callback
        try {
            cm.registerDefaultNetworkCallback(callback)
        } catch (_: Exception) {
        }
    }

    private fun unregisterConnectivitySync() {
        val callback = networkCallback ?: return
        val cm = getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
        try {
            cm.unregisterNetworkCallback(callback)
        } catch (_: Exception) {
        }
        networkCallback = null
    }
}
