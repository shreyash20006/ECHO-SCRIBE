package com.example.data

import android.content.Context

data class SupabaseSession(
    val accessToken: String,
    val refreshToken: String,
    val userId: String,
    val email: String,
    val displayName: String,
    val expiresAtEpochSec: Long,
) {
    fun isExpiredOrExpiringSoon(nowEpochSec: Long = System.currentTimeMillis() / 1000L): Boolean {
        return expiresAtEpochSec > 0L && nowEpochSec >= (expiresAtEpochSec - 60L)
    }
}

interface SessionStorage {
    fun loadSession(): SupabaseSession?
    fun saveSession(session: SupabaseSession)
    fun clearSession()
    fun savePendingPkceVerifier(verifier: String)
    fun consumePendingPkceVerifier(): String?
}

class SharedPrefsSessionStorage(context: Context) : SessionStorage {
    private val prefs = context.applicationContext.getSharedPreferences(
        PREFS_NAME,
        Context.MODE_PRIVATE,
    )

    override fun loadSession(): SupabaseSession? {
        val accessToken = prefs.getString(KEY_ACCESS_TOKEN, null)?.takeIf { it.isNotBlank() } ?: return null
        val refreshToken = prefs.getString(KEY_REFRESH_TOKEN, null).orEmpty()
        val userId = prefs.getString(KEY_USER_ID, null)?.takeIf { it.isNotBlank() } ?: return null
        val email = prefs.getString(KEY_EMAIL, null).orEmpty()
        val displayName = prefs.getString(KEY_DISPLAY_NAME, null).orEmpty()
        val expiresAt = prefs.getLong(KEY_EXPIRES_AT, 0L)
        return SupabaseSession(
            accessToken = accessToken,
            refreshToken = refreshToken,
            userId = userId,
            email = email,
            displayName = displayName,
            expiresAtEpochSec = expiresAt,
        )
    }

    override fun saveSession(session: SupabaseSession) {
        prefs.edit()
            .putString(KEY_ACCESS_TOKEN, session.accessToken)
            .putString(KEY_REFRESH_TOKEN, session.refreshToken)
            .putString(KEY_USER_ID, session.userId)
            .putString(KEY_EMAIL, session.email)
            .putString(KEY_DISPLAY_NAME, session.displayName)
            .putLong(KEY_EXPIRES_AT, session.expiresAtEpochSec)
            .apply()
    }

    override fun clearSession() {
        prefs.edit()
            .remove(KEY_ACCESS_TOKEN)
            .remove(KEY_REFRESH_TOKEN)
            .remove(KEY_USER_ID)
            .remove(KEY_EMAIL)
            .remove(KEY_DISPLAY_NAME)
            .remove(KEY_EXPIRES_AT)
            .remove(KEY_PKCE_VERIFIER)
            .apply()
    }

    override fun savePendingPkceVerifier(verifier: String) {
        prefs.edit().putString(KEY_PKCE_VERIFIER, verifier).apply()
    }

    override fun consumePendingPkceVerifier(): String? {
        val verifier = prefs.getString(KEY_PKCE_VERIFIER, null)
        prefs.edit().remove(KEY_PKCE_VERIFIER).apply()
        return verifier
    }

    private companion object {
        const val PREFS_NAME = "echoscribe_supabase_session"
        const val KEY_ACCESS_TOKEN = "access_token"
        const val KEY_REFRESH_TOKEN = "refresh_token"
        const val KEY_USER_ID = "user_id"
        const val KEY_EMAIL = "email"
        const val KEY_DISPLAY_NAME = "display_name"
        const val KEY_EXPIRES_AT = "expires_at"
        const val KEY_PKCE_VERIFIER = "pending_pkce_verifier"
    }
}

class InMemorySessionStorage : SessionStorage {
    private var session: SupabaseSession? = null
    private var pendingVerifier: String? = null

    override fun loadSession(): SupabaseSession? = session
    override fun saveSession(session: SupabaseSession) {
        this.session = session
    }

    override fun clearSession() {
        session = null
        pendingVerifier = null
    }

    override fun savePendingPkceVerifier(verifier: String) {
        pendingVerifier = verifier
    }

    override fun consumePendingPkceVerifier(): String? {
        val current = pendingVerifier
        pendingVerifier = null
        return current
    }
}
