package com.example.data

import android.util.Log
import java.io.IOException
import java.util.UUID
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONObject

data class CashfreeSessionResponse(
    val paymentId: String,
    val cashfreeOrderId: String,
    val paymentSessionId: String,
    val environment: String,
    val amountPaise: Long,
    val currency: String,
)

class PaymentRepository(
    private val httpClient: OkHttpClient = OkHttpClient(),
) {
    suspend fun createCashfreeOrderSession(
        session: SupabaseSession,
        orderId: String,
        paymentType: String = "full",
    ): Result<CashfreeSessionResponse> = withContext(Dispatchers.IO) {
        if (!SupabaseConfig.isConfigured()) {
            return@withContext Result.failure(IllegalStateException("Supabase is not configured."))
        }
        val functionUrl = "${SupabaseConfig.supabaseUrl}/functions/v1/create-cashfree-order"
        val idempotencyKey = "echo_pay_${UUID.randomUUID().toString().replace("-", "")}"

        val payload = JSONObject().apply {
            put("order_id", orderId)
            put("payment_type", paymentType)
            put("idempotency_key", idempotencyKey)
        }.toString()

        try {
            val request = Request.Builder()
                .url(functionUrl)
                .post(payload.toRequestBody("application/json; charset=utf-8".toMediaType()))
                .header("apikey", SupabaseConfig.publishableKey)
                .header("Authorization", "Bearer ${session.accessToken}")
                .header("Content-Type", "application/json")
                .build()

            httpClient.newCall(request).execute().use { response ->
                val body = response.body?.string().orEmpty()
                if (!response.isSuccessful) {
                    val errorMsg = extractError(body, "Payment session creation failed (${response.code})")
                    Log.e("PaymentRepository", "Failed to create Cashfree session: ${response.code} $body")
                    return@withContext Result.failure(IOException(errorMsg))
                }
                val json = JSONObject(body)
                val paymentId = json.optString("payment_id")
                val cashfreeOrderId = json.optString("cashfree_order_id")
                val paymentSessionId = json.optString("payment_session_id")
                val environment = json.optString("environment", "SANDBOX")
                val amountPaise = json.optLong("amount_paise", 0L)
                val currency = json.optString("currency", "INR")

                if (paymentSessionId.isBlank()) {
                    return@withContext Result.failure(IOException("Invalid payment session returned by Cashfree edge function."))
                }
                Result.success(
                    CashfreeSessionResponse(
                        paymentId = paymentId,
                        cashfreeOrderId = cashfreeOrderId,
                        paymentSessionId = paymentSessionId,
                        environment = environment,
                        amountPaise = amountPaise,
                        currency = currency,
                    ),
                )
            }
        } catch (e: Exception) {
            Log.e("PaymentRepository", "Error creating Cashfree session", e)
            Result.failure(e)
        }
    }

    private fun extractError(body: String, fallback: String): String {
        return try {
            val json = JSONObject(body)
            json.optString("error").takeIf { it.isNotBlank() } ?: fallback
        } catch (_: Exception) {
            fallback
        }
    }
}
