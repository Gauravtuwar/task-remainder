package app.tasker.remainder

import android.content.Context
import android.webkit.CookieManager
import androidx.work.BackoffPolicy
import androidx.work.Constraints
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.Worker
import androidx.work.WorkerParameters
import org.json.JSONObject
import java.io.OutputStreamWriter
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.TimeUnit

class AlarmSyncWorker(
    appContext: Context,
    workerParams: WorkerParameters,
) : Worker(appContext, workerParams) {

    companion object {
        private const val WORK_NAME = "tasker_alarm_action_sync"

        fun enqueueOneTime(context: Context) {
            val constraints = Constraints.Builder()
                .setRequiredNetworkType(NetworkType.CONNECTED)
                .build()
            val req = OneTimeWorkRequestBuilder<AlarmSyncWorker>()
                .setConstraints(constraints)
                .setBackoffCriteria(BackoffPolicy.EXPONENTIAL, 15, TimeUnit.SECONDS)
                .build()
            WorkManager.getInstance(context.applicationContext)
                .enqueueUniqueWork(WORK_NAME, ExistingWorkPolicy.REPLACE, req)
        }
    }

    override fun doWork(): Result {
        val pending = AlarmStore.drainPendingActions(applicationContext)
        if (pending.isEmpty()) return Result.success()

        val baseUrl = AlarmStore.getApiBaseUrl(applicationContext).trimEnd('/')
        val cookieHeader = try {
            CookieManager.getInstance().getCookie(baseUrl)
        } catch (_: Exception) {
            null
        }
        if (cookieHeader.isNullOrBlank()) {
            // Keep pending items queued until user logs in again or session cookie exists
            return Result.success()
        }

        val remaining = mutableListOf<JSONObject>()
        var shouldRetry = false

        for (item in pending) {
            val alarmId = item.optString("alarmId", "")
            val action = item.optString("action", "")
            val occurrenceKey = item.optString("occurrenceKey", "")
            if (alarmId.isBlank() || action.isBlank()) continue

            val ok = postAlarmAction(baseUrl, cookieHeader, alarmId, action, occurrenceKey)
            if (!ok.first) {
                remaining.add(item)
                if (ok.second) shouldRetry = true
            }
        }

        AlarmStore.replacePendingActions(applicationContext, remaining)
        return if (shouldRetry) Result.retry() else Result.success()
    }

    /**
     * Returns Pair(succeededOrTerminalDrop, shouldRetry).
     */
    private fun postAlarmAction(
        baseUrl: String,
        cookieHeader: String,
        alarmId: String,
        action: String,
        occurrenceKey: String,
    ): Pair<Boolean, Boolean> {
        var conn: HttpURLConnection? = null
        return try {
            val url = URL("$baseUrl/api/alarms/$alarmId/action")
            conn = (url.openConnection() as HttpURLConnection).apply {
                requestMethod = "POST"
                connectTimeout = 10_000
                readTimeout = 10_000
                doOutput = true
                setRequestProperty("Content-Type", "application/json")
                setRequestProperty("Cookie", cookieHeader)
            }
            val payload = JSONObject().put("action", action)
            if (occurrenceKey.isNotBlank()) {
                payload.put("occurrenceKey", occurrenceKey)
            }
            OutputStreamWriter(conn.outputStream, Charsets.UTF_8).use { writer ->
                writer.write(payload.toString())
            }
            val status = conn.responseCode
            when {
                status in 200..299 -> Pair(true, false)
                status == 404 || status == 400 -> Pair(true, false) // terminal, drop stale action
                status == 401 || status == 403 -> Pair(false, false) // wait until WebView re-authenticates
                else -> Pair(false, true) // 5xx / 429 retry
            }
        } catch (_: Exception) {
            Pair(false, true)
        } finally {
            conn?.disconnect()
        }
    }
}
