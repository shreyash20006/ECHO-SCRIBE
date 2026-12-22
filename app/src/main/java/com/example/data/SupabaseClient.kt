package com.example.data

import android.net.Uri
import android.util.Base64
import com.example.BuildConfig
import com.example.model.ManualOrder
import com.example.model.OrderAssignment
import java.io.IOException
import java.security.MessageDigest
import java.security.SecureRandom
import java.util.concurrent.TimeUnit
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.HttpUrl
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONArray
import org.json.JSONObject

object SupabaseConfig {
    const val REDIRECT_SCHEME = "echoscribe"
    const val REDIRECT_HOST = "auth-callback"
    const val REDIRECT_URI = "$REDIRECT_SCHEME://$REDIRECT_HOST"
    const val WEB_LOGIN_URL = "https://www.echoscribe.shop/login"

    val supabaseUrl: String
        get() = BuildConfig.SUPABASE_URL.trim().trimEnd('/')

    val publishableKey: String
        get() = BuildConfig.SUPABASE_PUBLISHABLE_KEY.trim()

    fun isConfigured(url: String = supabaseUrl, key: String = publishableKey): Boolean {
        val parsed = url.toHttpUrlOrNull() ?: return false
        return parsed.scheme == "https" &&
            !url.contains("YOUR_SUPABASE", ignoreCase = true) &&
            key.isNotBlank() &&
            !key.contains("YOUR_SUPABASE", ignoreCase = true)
    }
}

sealed interface OAuthCallbackParseResult {
    data class AuthorizationCode(val code: String) : OAuthCallbackParseResult
    data class Error(val message: String) : OAuthCallbackParseResult
    data object Ignored : OAuthCallbackParseResult
}

object PkceUtils {
    private val secureRandom = SecureRandom()
    private val safeIdRegex = Regex("^[a-zA-Z0-9_-]{4,64}$")

    fun generateCodeVerifier(): String {
        val bytes = ByteArray(32)
        secureRandom.nextBytes(bytes)
        return encodeBase64Url(bytes)
    }

    fun generateCodeChallenge(verifier: String): String {
        val digest = MessageDigest.getInstance("SHA-256")
            .digest(verifier.toByteArray(Charsets.US_ASCII))
        return encodeBase64Url(digest)
    }

    private fun encodeBase64Url(bytes: ByteArray): String {
        return try {
            Base64.encodeToString(
                bytes,
                Base64.URL_SAFE or Base64.NO_WRAP or Base64.NO_PADDING,
            )
        } catch (_: RuntimeException) {
            java.util.Base64.getUrlEncoder().withoutPadding().encodeToString(bytes)
        }
    }

    fun isSafeIdentifier(value: String): Boolean = safeIdRegex.matches(value)
}

class SupabaseClient(
    private val baseUrl: String = SupabaseConfig.supabaseUrl,
    private val apiKey: String = SupabaseConfig.publishableKey,
    private val httpClient: OkHttpClient = defaultHttpClient(),
) {
    val isConfigured: Boolean
        get() = SupabaseConfig.isConfigured(baseUrl, apiKey)

    fun buildGoogleAuthorizeUrl(codeChallenge: String): Result<String> {
        if (!isConfigured) {
            return Result.failure(
                IllegalStateException(
                    "Supabase credentials not configured yet. Add SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY in AI Studio Secrets.",
                ),
            )
        }
        val parsedBase = baseUrl.toHttpUrlOrNull()
            ?: return Result.failure(IllegalArgumentException("Invalid SUPABASE_URL."))
        val url = parsedBase.newBuilder()
            .addPathSegments("auth/v1/authorize")
            .addQueryParameter("provider", "google")
            .addQueryParameter("redirect_to", SupabaseConfig.REDIRECT_URI)
            .addQueryParameter("code_challenge", codeChallenge)
            .addQueryParameter("code_challenge_method", "S256")
            .build()
        return Result.success(url.toString())
    }

    fun parseAuthCallback(uri: Uri?): OAuthCallbackParseResult {
        if (uri == null) return OAuthCallbackParseResult.Ignored
        if (!uri.scheme.equals(SupabaseConfig.REDIRECT_SCHEME, ignoreCase = true)) {
            return OAuthCallbackParseResult.Ignored
        }
        if (!uri.host.equals(SupabaseConfig.REDIRECT_HOST, ignoreCase = true)) {
            return OAuthCallbackParseResult.Ignored
        }

        val errorDescription = uri.getQueryParameter("error_description")
            ?: uri.getQueryParameter("error")
        if (!errorDescription.isNullOrBlank()) {
            return OAuthCallbackParseResult.Error(errorDescription)
        }

        val code = uri.getQueryParameter("code")?.trim()
        if (!code.isNullOrBlank()) {
            return OAuthCallbackParseResult.AuthorizationCode(code)
        }

        return OAuthCallbackParseResult.Error("Google sign-in callback did not include an authorization code.")
    }

    suspend fun exchangePkceCode(
        authCode: String,
        codeVerifier: String,
    ): Result<SupabaseSession> = withContext(Dispatchers.IO) {
        if (!isConfigured) {
            return@withContext Result.failure(IllegalStateException("Supabase is not configured."))
        }
        val url = buildUrl("auth/v1/token") {
            addQueryParameter("grant_type", "pkce")
        } ?: return@withContext Result.failure(IllegalArgumentException("Invalid Supabase URL."))

        val payload = JSONObject().apply {
            put("auth_code", authCode)
            put("code_verifier", codeVerifier)
        }.toString()

        executeAuthTokenRequest(url, payload)
    }

    suspend fun refreshSession(refreshToken: String): Result<SupabaseSession> = withContext(Dispatchers.IO) {
        if (!isConfigured || refreshToken.isBlank()) {
            return@withContext Result.failure(IllegalStateException("Cannot refresh Supabase session."))
        }
        val url = buildUrl("auth/v1/token") {
            addQueryParameter("grant_type", "refresh_token")
        } ?: return@withContext Result.failure(IllegalArgumentException("Invalid Supabase URL."))

        val payload = JSONObject().apply {
            put("refresh_token", refreshToken)
        }.toString()

        executeAuthTokenRequest(url, payload)
    }

    suspend fun signOut(accessToken: String): Result<Unit> = withContext(Dispatchers.IO) {
        if (!isConfigured || accessToken.isBlank()) {
            return@withContext Result.success(Unit)
        }
        val url = buildUrl("auth/v1/logout") {}
            ?: return@withContext Result.success(Unit)
        try {
            val request = Request.Builder()
                .url(url)
                .post("{}".toRequestBody(JSON_MEDIA_TYPE))
                .header("apikey", apiKey)
                .header("Authorization", "Bearer $accessToken")
                .build()
            httpClient.newCall(request).execute().use {
                Result.success(Unit)
            }
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            Result.failure(e)
        }
    }

    suspend fun fetchCustomerOrders(session: SupabaseSession): Result<List<ManualOrder>> =
        withContext(Dispatchers.IO) {
            if (!isConfigured) {
                return@withContext Result.failure(IllegalStateException("Supabase is not configured."))
            }
            val ordersUrl = buildUrl("rest/v1/orders") {
                addQueryParameter(
                    "select",
                    "id,status,page_count,deadline_at,final_quote,total_amount_paise,advance_percent,payment_mode,pickup_location,instructions,created_at",
                )
                addQueryParameter("order", "created_at.desc")
            } ?: return@withContext Result.failure(IllegalArgumentException("Invalid Supabase URL."))

            try {
                val request = Request.Builder()
                    .url(ordersUrl)
                    .get()
                    .header("apikey", apiKey)
                    .header("Authorization", "Bearer ${session.accessToken}")
                    .header("Accept", "application/json")
                    .build()

                val rawOrders = httpClient.newCall(request).execute().use { response ->
                    val body = response.body?.string().orEmpty()
                    if (!response.isSuccessful) {
                        return@withContext Result.failure(
                            IOException(extractErrorMessage(body, "Failed to load orders (${response.code})")),
                        )
                    }
                    JSONArray(body.ifBlank { "[]" })
                }

                val orderIds = buildList {
                    for (i in 0 until rawOrders.length()) {
                        val id = rawOrders.optJSONObject(i)?.optString("id").orEmpty()
                        if (PkceUtils.isSafeIdentifier(id)) add(id)
                    }
                }
                val handoversByOrder = fetchHandoverStages(session, orderIds)

                val mapped = buildList {
                    for (i in 0 until rawOrders.length()) {
                        val obj = rawOrders.optJSONObject(i) ?: continue
                        val id = obj.optString("id")
                        if (id.isBlank()) continue
                        val stages = handoversByOrder[id].orEmpty()
                        add(mapOrderJson(obj, stages))
                    }
                }
                Result.success(mapped)
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                Result.failure(e)
            }
        }

    suspend fun createManualOrder(
        session: SupabaseSession,
        pageCount: Int,
        pickupLocation: String,
        instructions: String,
        totalAmountPaise: Int,
    ): Result<String> = withContext(Dispatchers.IO) {
        if (!isConfigured) {
            return@withContext Result.failure(IllegalStateException("Supabase is not configured."))
        }
        val url = buildUrl("rest/v1/orders") {}
            ?: return@withContext Result.failure(IllegalArgumentException("Invalid Supabase URL."))

        val payload = JSONObject().apply {
            put("customer_id", session.userId)
            put("page_count", pageCount)
            put("pickup_location", pickupLocation)
            put("instructions", instructions)
            put("total_amount_paise", totalAmountPaise)
            put("status", "submitted")
            put("payment_mode", "cashfree")
        }.toString()

        try {
            val request = Request.Builder()
                .url(url)
                .post(payload.toRequestBody(JSON_MEDIA_TYPE))
                .header("apikey", apiKey)
                .header("Authorization", "Bearer ${session.accessToken}")
                .header("Content-Type", "application/json")
                .header("Prefer", "return=representation")
                .build()

            httpClient.newCall(request).execute().use { response ->
                val body = response.body?.string().orEmpty()
                if (!response.isSuccessful) {
                    return@withContext Result.failure(
                        IOException(extractErrorMessage(body, "Failed to create order (${response.code})")),
                    )
                }
                val arr = JSONArray(body.ifBlank { "[]" })
                val createdId = arr.optJSONObject(0)?.optString("id").orEmpty()
                Result.success(createdId.ifBlank { "success" })
            }
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            Result.failure(e)
        }
    }

    suspend fun generateInAppOtp(
        session: SupabaseSession,
        orderId: String,
        stage: String,
    ): Result<String> = withContext(Dispatchers.IO) {
        if (!isConfigured) {
            return@withContext Result.failure(IllegalStateException("Supabase is not configured."))
        }
        val url = buildUrl("rest/v1/rpc/generate_in_app_handover_otp") {}
            ?: return@withContext Result.failure(IllegalArgumentException("Invalid Supabase URL."))

        val payload = JSONObject().apply {
            put("p_order_id", orderId)
            put("p_stage", stage)
        }.toString()

        try {
            val request = Request.Builder()
                .url(url)
                .post(payload.toRequestBody(JSON_MEDIA_TYPE))
                .header("apikey", apiKey)
                .header("Authorization", "Bearer ${session.accessToken}")
                .header("Content-Type", "application/json")
                .build()

            httpClient.newCall(request).execute().use { response ->
                val body = response.body?.string().orEmpty()
                if (!response.isSuccessful) {
                    return@withContext Result.failure(
                        IOException(extractErrorMessage(body, "Failed to generate handover OTP (${response.code})")),
                    )
                }
                val generatedCode = body.trim().removeSurrounding("\"")
                Result.success(generatedCode)
            }
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            Result.failure(e)
        }
    }

    suspend fun verifyInAppOtp(
        session: SupabaseSession,
        orderId: String,
        stage: String,
        code: String,
    ): Result<Boolean> = withContext(Dispatchers.IO) {
        if (!isConfigured) {
            return@withContext Result.failure(IllegalStateException("Supabase is not configured."))
        }
        val url = buildUrl("rest/v1/rpc/verify_in_app_handover_otp") {}
            ?: return@withContext Result.failure(IllegalArgumentException("Invalid Supabase URL."))

        val payload = JSONObject().apply {
            put("p_order_id", orderId)
            put("p_stage", stage)
            put("p_code", code.trim())
        }.toString()

        try {
            val request = Request.Builder()
                .url(url)
                .post(payload.toRequestBody(JSON_MEDIA_TYPE))
                .header("apikey", apiKey)
                .header("Authorization", "Bearer ${session.accessToken}")
                .header("Content-Type", "application/json")
                .build()

            httpClient.newCall(request).execute().use { response ->
                val body = response.body?.string().orEmpty()
                if (!response.isSuccessful) {
                    return@withContext Result.failure(
                        IOException(extractErrorMessage(body, "Invalid or expired OTP code (${response.code})")),
                    )
                }
                Result.success(body.contains("true"))
            }
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            Result.failure(e)
        }
    }

    suspend fun assignUserRole(
        session: SupabaseSession,
        targetUserId: String,
        role: String,
    ): Result<Boolean> = withContext(Dispatchers.IO) {
        if (!isConfigured) return@withContext Result.failure(IllegalStateException("Supabase is not configured."))
        val url = buildUrl("rest/v1/rpc/assign_user_role") {}
            ?: return@withContext Result.failure(IllegalArgumentException("Invalid Supabase URL."))

        val payload = JSONObject().apply {
            put("p_target_user_id", targetUserId)
            put("p_role", role)
        }.toString()

        try {
            val request = Request.Builder()
                .url(url)
                .post(payload.toRequestBody(JSON_MEDIA_TYPE))
                .header("apikey", apiKey)
                .header("Authorization", "Bearer ${session.accessToken}")
                .header("Content-Type", "application/json")
                .build()

            httpClient.newCall(request).execute().use { response ->
                if (!response.isSuccessful) {
                    return@withContext Result.failure(IOException("Failed to assign role (${response.code})"))
                }
                Result.success(true)
            }
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            Result.failure(e)
        }
    }

    private fun fetchHandoverStages(
        session: SupabaseSession,
        orderIds: List<String>,
    ): Map<String, Set<String>> {
        if (orderIds.isEmpty()) return emptyMap()
        val url = buildUrl("rest/v1/handover_events") {
            addQueryParameter("select", "order_id,stage,created_at")
            addQueryParameter("order_id", "in.(${orderIds.joinToString(",")})")
        } ?: return emptyMap()

        return try {
            val request = Request.Builder()
                .url(url)
                .get()
                .header("apikey", apiKey)
                .header("Authorization", "Bearer ${session.accessToken}")
                .header("Accept", "application/json")
                .build()
            httpClient.newCall(request).execute().use { response ->
                if (!response.isSuccessful) return emptyMap()
                val arr = JSONArray(response.body?.string().orEmpty().ifBlank { "[]" })
                val grouped = mutableMapOf<String, MutableSet<String>>()
                for (i in 0 until arr.length()) {
                    val item = arr.optJSONObject(i) ?: continue
                    val oid = item.optString("order_id")
                    val stage = item.optString("stage")
                    if (oid.isNotBlank() && stage.isNotBlank()) {
                        grouped.getOrPut(oid) { mutableSetOf() }.add(stage)
                    }
                }
                grouped
            }
        } catch (_: Exception) {
            emptyMap()
        }
    }

    private fun executeAuthTokenRequest(url: HttpUrl, payload: String): Result<SupabaseSession> {
        return try {
            val request = Request.Builder()
                .url(url)
                .post(payload.toRequestBody(JSON_MEDIA_TYPE))
                .header("apikey", apiKey)
                .header("Content-Type", "application/json")
                .build()

            httpClient.newCall(request).execute().use { response ->
                val body = response.body?.string().orEmpty()
                if (!response.isSuccessful) {
                    return Result.failure(
                        IOException(extractErrorMessage(body, "Google Sign-In failed (${response.code})")),
                    )
                }
                val json = JSONObject(body)
                val accessToken = json.optString("access_token")
                val refreshToken = json.optString("refresh_token")
                val expiresIn = json.optLong("expires_in", 3600L)
                val expiresAt = json.optLong(
                    "expires_at",
                    (System.currentTimeMillis() / 1000L) + expiresIn,
                )
                val userObj = json.optJSONObject("user")
                val userId = userObj?.optString("id").orEmpty()
                val email = userObj?.optString("email").orEmpty()
                val metadata = userObj?.optJSONObject("user_metadata")
                val displayName = metadata?.optString("full_name")?.takeIf { it.isNotBlank() }
                    ?: metadata?.optString("name")?.takeIf { it.isNotBlank() }
                    ?: email.substringBefore("@").ifBlank { "EchoScribe Student" }

                if (accessToken.isBlank() || userId.isBlank()) {
                    return Result.failure(IOException("Incomplete session returned by Supabase."))
                }

                Result.success(
                    SupabaseSession(
                        accessToken = accessToken,
                        refreshToken = refreshToken,
                        userId = userId,
                        email = email,
                        displayName = displayName,
                        expiresAtEpochSec = expiresAt,
                    ),
                )
            }
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            Result.failure(e)
        }
    }

    private fun buildUrl(
        pathSegments: String,
        configure: HttpUrl.Builder.() -> Unit,
    ): HttpUrl? {
        val parsed = baseUrl.toHttpUrlOrNull() ?: return null
        if (parsed.scheme != "https") return null
        return parsed.newBuilder()
            .addPathSegments(pathSegments)
            .apply(configure)
            .build()
    }

    private fun extractErrorMessage(rawBody: String, fallback: String): String {
        return try {
            val json = JSONObject(rawBody)
            json.optString("error_description").takeIf { it.isNotBlank() }
                ?: json.optString("msg").takeIf { it.isNotBlank() }
                ?: json.optString("message").takeIf { it.isNotBlank() }
                ?: fallback
        } catch (_: Exception) {
            fallback
        }
    }

    companion object {
        private val JSON_MEDIA_TYPE = "application/json; charset=utf-8".toMediaType()

        private fun defaultHttpClient(): OkHttpClient {
            return OkHttpClient.Builder()
                .connectTimeout(15, TimeUnit.SECONDS)
                .readTimeout(20, TimeUnit.SECONDS)
                .writeTimeout(20, TimeUnit.SECONDS)
                .build()
        }

        internal fun resolveStageIndex(status: String, verifiedStages: Set<String>): Int {
            return when {
                status == "completed" || "runner_to_customer" in verifiedStages -> 6
                status == "out_for_delivery" -> 5
                "writer_to_runner" in verifiedStages -> 4
                status == "ready_for_collection" -> 3
                status == "in_progress" || "runner_to_writer" in verifiedStages -> 2
                "customer_to_runner" in verifiedStages -> 1
                else -> 0
            }
        }

        internal fun mapOrderJson(obj: JSONObject, verifiedStages: Set<String>): ManualOrder {
            val rawId = obj.optString("id")
            val shortId = rawId.take(12).uppercase()
            val status = obj.optString("status", "submitted")
            val pageCount = obj.optInt("page_count", 0)
            val location = obj.optString("pickup_location").ifBlank { "Main Campus Desk" }
            val deadlineRaw = obj.optString("deadline_at")
            val expectedCompletion = if (status == "completed") {
                "Delivered"
            } else if (deadlineRaw.length >= 10) {
                deadlineRaw.substring(0, 10)
            } else {
                "Scheduled per quote"
            }
            val instructions = obj.optString("instructions").trim()
            val title = instructions.lineSequence().firstOrNull()?.take(48)?.takeIf { it.isNotBlank() }
                ?: "Campus Manual Order"
            val subtitle = if (pageCount > 0) {
                "Manual \u00b7 $pageCount pages"
            } else {
                status.replace('_', ' ').replaceFirstChar { it.uppercase() }
            }
            val stageIndex = resolveStageIndex(status, verifiedStages)
            val writerStatus = when {
                stageIndex >= 6 -> "Completed"
                stageIndex >= 3 -> "Manual Ready"
                stageIndex >= 2 -> "In Progress"
                status == "assigned" -> "Assigned"
                else -> "Matching"
            }
            val runnerStatus = when {
                stageIndex >= 6 -> "Handed Over"
                stageIndex == 5 -> "En Route"
                stageIndex >= 1 -> "Assigned"
                else -> "Pickup Queued"
            }

            return ManualOrder(
                id = shortId,
                subtitle = subtitle,
                title = title,
                handoverLocation = location,
                expectedCompletion = expectedCompletion,
                currentStageIndex = stageIndex,
                writer = OrderAssignment(
                    roleLabel = "Writer",
                    assigneeName = "Verified Writer",
                    statusBadge = writerStatus,
                    badgeCode = "WR",
                ),
                runner = OrderAssignment(
                    roleLabel = "Runner",
                    assigneeName = "Campus Runner",
                    statusBadge = runnerStatus,
                    badgeCode = "RN",
                ),
                handoverCode = "ES-${rawId.takeLast(3).uppercase()}",
            )
        }
    }
}
