package com.example.data

import android.util.Log
import java.io.IOException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONObject

data class InAppNotification(
    val id: String,
    val orderId: String,
    val title: String,
    val message: String,
    val timestamp: String = "Just now",
    val isRead: Boolean = false,
)

class HandoverEmailNotifier(
    private val httpClient: OkHttpClient = OkHttpClient(),
) {
    suspend fun triggerHandoverOutboxEmails(
        session: SupabaseSession,
        orderId: String,
        stage: String,
    ): Result<Boolean> = withContext(Dispatchers.IO) {
        if (!SupabaseConfig.isConfigured()) {
            return@withContext Result.failure(IllegalStateException("Supabase is not configured."))
        }
        val url = "${SupabaseConfig.supabaseUrl}/rest/v1/rpc/queue_handover_transactional_email"
        val payload = JSONObject().apply {
            put("p_order_id", orderId)
            put("p_stage", stage)
        }.toString()

        try {
            val request = Request.Builder()
                .url(url)
                .post(payload.toRequestBody("application/json; charset=utf-8".toMediaType()))
                .header("apikey", SupabaseConfig.publishableKey)
                .header("Authorization", "Bearer ${session.accessToken}")
                .header("Content-Type", "application/json")
                .build()

            httpClient.newCall(request).execute().use { response ->
                if (!response.isSuccessful) {
                    Log.e("HandoverEmailNotifier", "Outbox queueing RPC returned code ${response.code}")
                    return@withContext Result.failure(IOException("Failed to queue handover emails (${response.code})"))
                }
                Result.success(true)
            }
        } catch (e: Exception) {
            Log.e("HandoverEmailNotifier", "Error queueing handover email outbox", e)
            Result.failure(e)
        }
    }

    fun buildInAppNotification(orderId: String, stage: String): InAppNotification {
        val (title, msg) = when (stage) {
            "customer_to_runner" -> "Pickup Confirmed" to "Your ECHO SCRIBE blank manual pickup has been logged."
            "runner_to_writer" -> "Writer Received Manual" to "Runner successfully handed over your manual to the assigned writer."
            "writer_to_runner" -> "Manual Collected from Writer" to "Writing is completed! Runner has collected your manual."
            "runner_to_customer" -> "Order Delivered!" to "Your manual has been delivered! Tap to view your receipt and rate your experience."
            else -> "Handover Update" to "Order #$orderId progress updated."
        }
        return InAppNotification(
            id = "NOTIF-${System.currentTimeMillis() % 100000}",
            orderId = orderId,
            title = title,
            message = msg,
        )
    }
}
