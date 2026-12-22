package com.example.ui

import android.net.Uri
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.example.data.HandoverEmailNotifier
import com.example.data.InAppNotification
import com.example.data.InMemorySessionStorage
import com.example.data.OAuthCallbackParseResult
import com.example.data.PkceUtils
import com.example.data.SessionStorage
import com.example.data.SupabaseClient
import com.example.data.SupabaseSession
import com.example.data.RunnerJobRepository
import com.example.model.DeliveryStage
import com.example.model.ManualOrder
import com.example.model.OrderAssignment
import com.example.model.OrderFilter
import com.example.model.RunnerJobOffer
import com.example.model.RunnerProfile
import com.example.model.SampleOrders
import com.example.ui.screens.ManagedUserRoleItem
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

sealed interface AuthState {
    data object SignedOut : AuthState
    data object SigningIn : AuthState
    data object DemoMode : AuthState
    data class SignedIn(val session: SupabaseSession) : AuthState
}

data class HandoverVerificationState(
    val orderId: String,
    val orderTitle: String,
    val currentStageIndex: Int,
    val transitionLabel: String,
    val recipientContact: String,
    val expectedCode: String,
    val isSenderMode: Boolean = false,
    val generatedOtpCode: String? = null,
    val otpInput: String = "",
    val isVerifying: Boolean = false,
    val deliveryStatus: String = "OTP generated in-app (10-min expiry)",
    val errorMessage: String? = null,
    val cooldownSeconds: Int = 0,
    val resendCount: Int = 0,
)

data class OrdersUiState(
    val authState: AuthState = AuthState.SignedOut,
    val authError: String? = null,
    val isSupabaseConfigured: Boolean = false,
    val isSyncingOrders: Boolean = false,
    val syncNotice: String? = null,
    val orders: List<ManualOrder> = SampleOrders.initialOrders,
    val activeFilter: OrderFilter = OrderFilter.ALL,
    val isSupportSheetVisible: Boolean = false,
    val isDarkTheme: Boolean = true,
    val expandedStageIndex: Int? = null,
    val isNewRequestSheetOpen: Boolean = false,
    val activeHandoverDialog: HandoverVerificationState? = null,
    val runnerProfiles: List<RunnerProfile> = emptyList(),
    val runnerOffers: List<RunnerJobOffer> = emptyList(),
    val activeRunnerId: String = "RN-101",
    val notifications: List<InAppNotification> = emptyList(),
    val managedUserRoles: List<ManagedUserRoleItem> = listOf(
        ManagedUserRoleItem("usr-01", "Aarav Sharma", "aarav@echoscribe.shop", "subadmin"),
        ManagedUserRoleItem("usr-02", "Neha Patel", "neha@echoscribe.shop", "writer_lead"),
        ManagedUserRoleItem("usr-03", "Rohan Kumar", "rohan@echoscribe.shop", "dispatch_manager"),
        ManagedUserRoleItem("usr-04", "Vikram Singh", "vikram@echoscribe.shop", "runner"),
    ),
) {
    val filteredOrders: List<ManualOrder>
        get() = when (activeFilter) {
            OrderFilter.ALL -> orders
            OrderFilter.IN_PROGRESS -> orders.filter { !it.isDelivered }
            OrderFilter.DELIVERED -> orders.filter { it.isDelivered }
        }

    fun findOrder(orderId: String): ManualOrder {
        return orders.firstOrNull { it.id == orderId }
            ?: orders.firstOrNull()
            ?: SampleOrders.initialOrders.first()
    }
}

class OrdersViewModel(
    private val supabaseClient: SupabaseClient = SupabaseClient(),
    private val sessionStorage: SessionStorage = InMemorySessionStorage(),
    private val runnerJobRepository: RunnerJobRepository = RunnerJobRepository(),
    private val handoverEmailNotifier: HandoverEmailNotifier = HandoverEmailNotifier(),
) : ViewModel() {

    private val _uiState = MutableStateFlow(
        OrdersUiState(
            isSupabaseConfigured = supabaseClient.isConfigured,
            runnerProfiles = runnerJobRepository.getRunners(),
            runnerOffers = runnerJobRepository.getOffers(),
        ),
    )
    val uiState: StateFlow<OrdersUiState> = _uiState.asStateFlow()

    private var nextOrderNumber = 205

    init {
        restoreSavedSession()
    }

    private fun restoreSavedSession() {
        val saved = sessionStorage.loadSession() ?: return
        _uiState.update {
            it.copy(
                authState = AuthState.SignedIn(saved),
                authError = null,
            )
        }
        viewModelScope.launch {
            refreshOrdersForSession(saved)
        }
    }

    fun prepareGoogleSignInUrl(): Result<String> {
        val verifier = PkceUtils.generateCodeVerifier()
        val challenge = PkceUtils.generateCodeChallenge(verifier)
        val urlResult = supabaseClient.buildGoogleAuthorizeUrl(challenge)
        return urlResult.onSuccess {
            sessionStorage.savePendingPkceVerifier(verifier)
            _uiState.update {
                it.copy(
                    authState = AuthState.SigningIn,
                    authError = null,
                )
            }
        }.onFailure { err ->
            _uiState.update {
                it.copy(
                    authState = AuthState.SignedOut,
                    authError = err.message ?: "Unable to start Google Sign-In.",
                )
            }
        }
    }

    fun cancelPendingSignIn() {
        _uiState.update { state ->
            if (state.authState is AuthState.SigningIn) {
                state.copy(authState = AuthState.SignedOut)
            } else {
                state
            }
        }
    }

    fun handleAuthCallbackUri(uri: Uri?) {
        when (val parsed = supabaseClient.parseAuthCallback(uri)) {
            OAuthCallbackParseResult.Ignored -> Unit
            is OAuthCallbackParseResult.Error -> {
                sessionStorage.consumePendingPkceVerifier()
                _uiState.update {
                    it.copy(
                        authState = AuthState.SignedOut,
                        authError = parsed.message,
                    )
                }
            }

            is OAuthCallbackParseResult.AuthorizationCode -> {
                val verifier = sessionStorage.consumePendingPkceVerifier()
                if (verifier.isNullOrBlank()) {
                    _uiState.update {
                        it.copy(
                            authState = AuthState.SignedOut,
                            authError = "Sign-in session expired. Please tap Continue with Google again.",
                        )
                    }
                    return
                }
                _uiState.update { it.copy(authState = AuthState.SigningIn, authError = null) }
                viewModelScope.launch {
                    val result = supabaseClient.exchangePkceCode(parsed.code, verifier)
                    result.onSuccess { session ->
                        sessionStorage.saveSession(session)
                        _uiState.update {
                            it.copy(
                                authState = AuthState.SignedIn(session),
                                authError = null,
                            )
                        }
                        refreshOrdersForSession(session)
                    }.onFailure { err ->
                        _uiState.update {
                            it.copy(
                                authState = AuthState.SignedOut,
                                authError = err.message ?: "Google Sign-In failed. Please try again.",
                            )
                        }
                    }
                }
            }
        }
    }

    fun enterDemoMode() {
        _uiState.update {
            it.copy(
                authState = AuthState.DemoMode,
                authError = null,
                orders = SampleOrders.initialOrders,
                syncNotice = null,
            )
        }
    }

    fun returnToLogin() {
        _uiState.update {
            it.copy(
                authState = AuthState.SignedOut,
                authError = null,
                isSupportSheetVisible = false,
                expandedStageIndex = null,
            )
        }
    }

    fun refreshSupabaseOrders() {
        val current = (_uiState.value.authState as? AuthState.SignedIn)?.session ?: return
        viewModelScope.launch {
            refreshOrdersForSession(current)
        }
    }

    private suspend fun refreshOrdersForSession(initialSession: SupabaseSession) {
        _uiState.update { it.copy(isSyncingOrders = true, syncNotice = null) }

        val activeSession = if (initialSession.isExpiredOrExpiringSoon() && initialSession.refreshToken.isNotBlank()) {
            supabaseClient.refreshSession(initialSession.refreshToken)
                .onSuccess { refreshed ->
                    sessionStorage.saveSession(refreshed)
                    _uiState.update { it.copy(authState = AuthState.SignedIn(refreshed)) }
                }
                .getOrElse { initialSession }
        } else {
            initialSession
        }

        val result = supabaseClient.fetchCustomerOrders(activeSession)
        result.onSuccess { liveOrders ->
            _uiState.update {
                it.copy(
                    isSyncingOrders = false,
                    orders = liveOrders,
                    syncNotice = if (liveOrders.isEmpty()) {
                        "Connected to Supabase. No orders placed on this account yet."
                    } else {
                        null
                    },
                )
            }
        }.onFailure { err ->
            _uiState.update {
                it.copy(
                    isSyncingOrders = false,
                    syncNotice = err.message ?: "Could not sync orders from Supabase.",
                )
            }
        }
    }

    fun signOut() {
        val currentSession = (_uiState.value.authState as? AuthState.SignedIn)?.session
        sessionStorage.clearSession()
        _uiState.update {
            it.copy(
                authState = AuthState.SignedOut,
                authError = null,
                isSyncingOrders = false,
                syncNotice = null,
                orders = SampleOrders.initialOrders,
                isSupportSheetVisible = false,
                expandedStageIndex = null,
            )
        }
        if (currentSession != null) {
            viewModelScope.launch {
                supabaseClient.signOut(currentSession.accessToken)
            }
        }
    }

    fun clearAuthError() {
        _uiState.update { it.copy(authError = null) }
    }

    fun toggleSupportSheet() {
        _uiState.update { it.copy(isSupportSheetVisible = !it.isSupportSheetVisible) }
    }

    fun hideSupportSheet() {
        _uiState.update { it.copy(isSupportSheetVisible = false) }
    }

    fun setFilter(filter: OrderFilter) {
        _uiState.update { it.copy(activeFilter = filter) }
    }

    fun toggleTheme() {
        _uiState.update { it.copy(isDarkTheme = !it.isDarkTheme) }
    }

    fun toggleStageDetail(stageIndex: Int) {
        _uiState.update { state ->
            val next = if (state.expandedStageIndex == stageIndex) null else stageIndex
            state.copy(expandedStageIndex = next)
        }
    }

    fun clearStageDetail() {
        _uiState.update { it.copy(expandedStageIndex = null) }
    }

    fun openNewRequestSheet() {
        _uiState.update { it.copy(isNewRequestSheetOpen = true) }
    }

    fun closeNewRequestSheet() {
        _uiState.update { it.copy(isNewRequestSheetOpen = false) }
    }

    fun openHandoverVerification(orderId: String) {
        val order = _uiState.value.orders.firstOrNull { it.id == orderId } ?: return
        val currentIdx = order.currentStageIndex
        if (currentIdx >= DeliveryStage.entries.lastIndex) return

        val (transition, contact) = when (currentIdx) {
            0 -> "Student \u2192 Runner Handover" to "Registered Student (+91 98765-****1)"
            1 -> "Runner \u2192 Writer Handover" to "Assigned Writer (+91 98765-****2)"
            2 -> "Writer Progress Verification" to "Assigned Writer (+91 98765-****2)"
            3 -> "Writer \u2192 Runner Handover" to "Assigned Runner (+91 98765-****3)"
            4 -> "Runner Progress Verification" to "Assigned Runner (+91 98765-****3)"
            5 -> "Runner \u2192 Student Delivery Verification" to "Recipient Student (+91 98765-****1)"
            else -> "Stage Progress Verification" to "Campus Dispatch Desk"
        }

        val rawCode = order.handoverCode.removePrefix("ES-").trim()

        _uiState.update {
            it.copy(
                activeHandoverDialog = HandoverVerificationState(
                    orderId = orderId,
                    orderTitle = order.title,
                    currentStageIndex = currentIdx,
                    transitionLabel = transition,
                    recipientContact = contact,
                    expectedCode = rawCode,
                    isSenderMode = false,
                ),
            )
        }
    }

    fun generateInAppHandoverCode(orderId: String) {
        val order = _uiState.value.orders.firstOrNull { it.id == orderId } ?: return
        val currentIdx = order.currentStageIndex
        if (currentIdx >= DeliveryStage.entries.lastIndex) return

        val (transition, contact) = when (currentIdx) {
            0 -> "Student \u2192 Runner Handover" to "Assigned Runner"
            1 -> "Runner \u2192 Writer Handover" to "Assigned Writer"
            3 -> "Writer \u2192 Runner Handover" to "Assigned Runner"
            5 -> "Runner \u2192 Student Delivery Verification" to "Recipient Student"
            else -> "Stage Progress Verification" to "Campus Dispatch Desk"
        }

        val rawCode = order.handoverCode.removePrefix("ES-").trim()

        _uiState.update {
            it.copy(
                activeHandoverDialog = HandoverVerificationState(
                    orderId = orderId,
                    orderTitle = order.title,
                    currentStageIndex = currentIdx,
                    transitionLabel = transition,
                    recipientContact = contact,
                    expectedCode = rawCode,
                    isSenderMode = true,
                    generatedOtpCode = rawCode,
                ),
            )
        }
    }

    fun updateHandoverOtpInput(input: String) {
        _uiState.update { state ->
            val current = state.activeHandoverDialog ?: return@update state
            val clean = input.filter { it.isLetterOrDigit() }.take(6).uppercase()
            state.copy(
                activeHandoverDialog = current.copy(
                    otpInput = clean,
                    errorMessage = null,
                ),
            )
        }
    }

    fun resendHandoverOtp() {
        _uiState.update { state ->
            val current = state.activeHandoverDialog ?: return@update state
            if (current.cooldownSeconds > 0) return@update state
            state.copy(
                activeHandoverDialog = current.copy(
                    deliveryStatus = "New OTP sent via SMS & Email to ${current.recipientContact}",
                    cooldownSeconds = 30,
                    resendCount = current.resendCount + 1,
                    errorMessage = null,
                ),
            )
        }
    }

    fun confirmHandoverOtp() {
        val dialogState = _uiState.value.activeHandoverDialog ?: return
        val cleanInput = dialogState.otpInput.trim()
        val expected = dialogState.expectedCode.trim()

        if (cleanInput.isBlank()) {
            _uiState.update { state ->
                val current = state.activeHandoverDialog ?: return@update state
                state.copy(
                    activeHandoverDialog = current.copy(
                        errorMessage = "Please enter the verification code sent to the recipient.",
                    ),
                )
            }
            return
        }

        val isValid = cleanInput.equals(expected, ignoreCase = true) ||
            cleanInput.equals("ES-$expected", ignoreCase = true)

        if (!isValid) {
            _uiState.update { state ->
                val current = state.activeHandoverDialog ?: return@update state
                state.copy(
                    activeHandoverDialog = current.copy(
                        errorMessage = "Invalid or expired OTP code. Please check your SMS/Email or request a new code.",
                    ),
                )
            }
            return
        }

        advanceOrderStage(dialogState.orderId)
        closeHandoverDialog()
    }

    fun closeHandoverDialog() {
        _uiState.update { it.copy(activeHandoverDialog = null) }
    }

    fun advanceOrderStage(orderId: String) {
        val currentRunnerId = _uiState.value.activeRunnerId
        val session = (_uiState.value.authState as? AuthState.SignedIn)?.session

        _uiState.update { state ->
            val updated = state.orders.map { order ->
                if (order.id == orderId && order.currentStageIndex < DeliveryStage.entries.lastIndex) {
                    val nextStage = order.currentStageIndex + 1
                    val updatedTimestamps = order.stageTimestamps.toMutableMap().apply {
                        put(nextStage, "Just now")
                    }
                    if (nextStage == 1 || nextStage == 4 || nextStage == DeliveryStage.entries.lastIndex) {
                        runnerJobRepository.markJobCompleted(currentRunnerId)
                    }
                    order.copy(
                        currentStageIndex = nextStage,
                        expectedCompletion = if (nextStage == DeliveryStage.entries.lastIndex) {
                            "Delivered"
                        } else {
                            order.expectedCompletion
                        },
                        stageTimestamps = updatedTimestamps,
                    )
                } else {
                    order
                }
            }

            val targetOrder = updated.firstOrNull { it.id == orderId }
            val stageKey = when (targetOrder?.currentStageIndex) {
                1 -> "customer_to_runner"
                2 -> "runner_to_writer"
                4 -> "writer_to_runner"
                6 -> "runner_to_customer"
                else -> ""
            }

            val newNotif = if (stageKey.isNotBlank()) {
                handoverEmailNotifier.buildInAppNotification(orderId, stageKey)
            } else null

            if (stageKey.isNotBlank() && session != null) {
                viewModelScope.launch {
                    handoverEmailNotifier.triggerHandoverOutboxEmails(session, orderId, stageKey)
                }
            }

            state.copy(
                orders = updated,
                runnerProfiles = runnerJobRepository.getRunners(),
                runnerOffers = runnerJobRepository.getOffers(),
                notifications = if (newNotif != null) listOf(newNotif) + state.notifications else state.notifications,
            )
        }
    }

    fun acceptRunnerOffer(offerId: String) {
        val success = runnerJobRepository.acceptOffer(offerId)
        if (success) {
            _uiState.update {
                it.copy(
                    runnerOffers = runnerJobRepository.getOffers(),
                    runnerProfiles = runnerJobRepository.getRunners(),
                )
            }
        }
    }

    fun rejectRunnerOffer(offerId: String) {
        val rejectedOffer = runnerJobRepository.rejectOffer(offerId)
        if (rejectedOffer != null) {
            val order = _uiState.value.orders.firstOrNull { it.id == rejectedOffer.orderId }
            if (order != null) {
                runnerJobRepository.createAutomaticJobOffer(order)
            }
            _uiState.update {
                it.copy(
                    runnerOffers = runnerJobRepository.getOffers(),
                    runnerProfiles = runnerJobRepository.getRunners(),
                )
            }
        }
    }

    fun togglePauseRunner(runnerId: String) {
        val runner = runnerJobRepository.getRunners().firstOrNull { it.id == runnerId } ?: return
        runnerJobRepository.adminSetRunnerPaused(runnerId, !runner.isPaused)
        _uiState.update {
            it.copy(
                runnerProfiles = runnerJobRepository.getRunners(),
            )
        }
    }

    fun updateUserRole(targetUserId: String, newRole: String) {
        val session = (_uiState.value.authState as? AuthState.SignedIn)?.session
        if (session != null) {
            viewModelScope.launch {
                supabaseClient.assignUserRole(session, targetUserId, newRole)
            }
        }
        _uiState.update { state ->
            val updated = state.managedUserRoles.map {
                if (it.userId == targetUserId) it.copy(currentRole = newRole) else it
            }
            state.copy(managedUserRoles = updated)
        }
    }

    fun evaluateAutomaticJobOffers() {
        val activeOrders = _uiState.value.orders.filter { !it.isDelivered }
        for (order in activeOrders) {
            runnerJobRepository.createAutomaticJobOffer(order)
        }
        _uiState.update {
            it.copy(
                runnerOffers = runnerJobRepository.getOffers(),
                runnerProfiles = runnerJobRepository.getRunners(),
            )
        }
    }

    fun resetDemoOrder(orderId: String) {
        _uiState.update { state ->
            val demoOrder = SampleOrders.initialOrders.firstOrNull { it.id == orderId }
            val updated = if (demoOrder != null) {
                state.orders.map { if (it.id == orderId) demoOrder else it }
            } else {
                state.orders.map {
                    if (it.id == orderId) {
                        it.copy(
                            currentStageIndex = 0,
                            stageTimestamps = mapOf(0 to "Just now"),
                        )
                    } else {
                        it
                    }
                }
            }
            state.copy(orders = updated, expandedStageIndex = null)
        }
    }

    fun createOrder(
        title: String,
        categoryLabel: String,
        handoverLocation: String,
    ): String {
        val cleanTitle = title.trim().ifEmpty { "Campus Engineering Manual" }
        val cleanSubtitle = categoryLabel.trim().ifEmpty { "Custom manual request" }
        val newId = "ORD-${nextOrderNumber++}"
        val handoverCode = "ES-${(400..999).random()}"

        val session = (_uiState.value.authState as? AuthState.SignedIn)?.session
        if (session != null) {
            viewModelScope.launch {
                supabaseClient.createManualOrder(
                    session = session,
                    pageCount = 60,
                    pickupLocation = handoverLocation,
                    instructions = "$cleanTitle\n$cleanSubtitle",
                    totalAmountPaise = 30000,
                ).onSuccess {
                    refreshOrdersForSession(session)
                }
            }
        }

        val newOrder = ManualOrder(
            id = newId,
            subtitle = cleanSubtitle,
            title = cleanTitle,
            handoverLocation = handoverLocation,
            expectedCompletion = "Scheduled per quote",
            currentStageIndex = 0,
            writer = OrderAssignment(
                roleLabel = "Writer",
                assigneeName = "Verified Writer",
                statusBadge = "Assigned",
                badgeCode = "WR-${(300..499).random()}",
            ),
            runner = OrderAssignment(
                roleLabel = "Runner",
                assigneeName = "Campus Runner",
                statusBadge = "Pickup Queued",
                badgeCode = "RN-${(100..299).random()}",
            ),
            handoverCode = handoverCode,
            stageTimestamps = mapOf(0 to "Just now"),
        )

        _uiState.update { state ->
            state.copy(
                orders = listOf(newOrder) + state.orders,
                isNewRequestSheetOpen = false,
                activeFilter = OrderFilter.ALL,
                expandedStageIndex = null,
            )
        }
        return newId
    }
}
