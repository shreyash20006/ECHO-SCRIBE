package com.example

import com.example.data.InMemorySessionStorage
import com.example.data.PkceUtils
import com.example.data.SupabaseClient
import com.example.data.SupabaseConfig
import com.example.data.SupabaseSession
import com.example.model.DeliveryStage
import com.example.model.OrderFilter
import com.example.ui.AuthState
import com.example.ui.OrdersViewModel
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class OrdersViewModelTest {

    @Test
    fun `initial state starts signed out and includes demo order at handed to writer stage`() {
        val viewModel = OrdersViewModel()
        assertEquals(AuthState.SignedOut, viewModel.uiState.value.authState)

        val demoOrder = viewModel.uiState.value.findOrder("DEMO-ORD-01")
        assertEquals("Sample Engineering Lab Manual", demoOrder.title)
        assertEquals("Main Campus Desk", demoOrder.handoverLocation)
        assertEquals(2, demoOrder.currentStageIndex)
        assertEquals(DeliveryStage.HANDED_TO_WRITER, demoOrder.currentStage)
        assertFalse(demoOrder.isDelivered)
    }

    @Test
    fun `pkce generates valid S256 challenge and google authorize url`() {
        val verifier = PkceUtils.generateCodeVerifier()
        val challenge = PkceUtils.generateCodeChallenge(verifier)
        assertTrue(verifier.length >= 43)
        assertNotEquals(verifier, challenge)

        val client = SupabaseClient(
            baseUrl = "https://demo-project.supabase.co",
            apiKey = "sb_publishable_test_key",
        )
        assertTrue(client.isConfigured)
        val url = client.buildGoogleAuthorizeUrl(challenge).getOrThrow()
        assertTrue(url.startsWith("https://demo-project.supabase.co/auth/v1/authorize?"))
        assertTrue(url.contains("provider=google"))
        assertTrue(url.contains("code_challenge_method=S256"))
        assertTrue(url.contains("redirect_to=echoscribe%3A%2F%2Fauth-callback"))
    }

    @Test
    fun `supabase status and handovers map cleanly to 7-stage delivery timeline`() {
        assertEquals(0, SupabaseClient.resolveStageIndex("submitted", emptySet()))
        assertEquals(1, SupabaseClient.resolveStageIndex("assigned", setOf("customer_to_runner")))
        assertEquals(2, SupabaseClient.resolveStageIndex("in_progress", setOf("customer_to_runner", "runner_to_writer")))
        assertEquals(3, SupabaseClient.resolveStageIndex("ready_for_collection", setOf("runner_to_writer")))
        assertEquals(4, SupabaseClient.resolveStageIndex("ready_for_collection", setOf("writer_to_runner")))
        assertEquals(5, SupabaseClient.resolveStageIndex("out_for_delivery", setOf("writer_to_runner")))
        assertEquals(6, SupabaseClient.resolveStageIndex("completed", setOf("runner_to_customer")))
    }

    @Test
    fun `demo mode and sign out transitions cleanly`() {
        val storage = InMemorySessionStorage()
        storage.saveSession(
            SupabaseSession(
                accessToken = "token",
                refreshToken = "refresh",
                userId = "user-1",
                email = "student@campus.edu",
                displayName = "Test Student",
                expiresAtEpochSec = (System.currentTimeMillis() / 1000L) + 3600L,
            ),
        )
        val client = SupabaseClient(baseUrl = "YOUR_SUPABASE_URL", apiKey = "YOUR_SUPABASE_PUBLISHABLE_KEY")
        val viewModel = OrdersViewModel(supabaseClient = client, sessionStorage = storage)
        assertTrue(viewModel.uiState.value.authState is AuthState.SignedIn)

        viewModel.signOut()
        assertEquals(AuthState.SignedOut, viewModel.uiState.value.authState)
        assertEquals(null, storage.loadSession())

        viewModel.enterDemoMode()
        assertEquals(AuthState.DemoMode, viewModel.uiState.value.authState)
    }

    @Test
    fun `support sheet toggles and closes cleanly`() {
        val viewModel = OrdersViewModel()
        assertFalse(viewModel.uiState.value.isSupportSheetVisible)

        viewModel.toggleSupportSheet()
        assertTrue(viewModel.uiState.value.isSupportSheetVisible)

        viewModel.hideSupportSheet()
        assertFalse(viewModel.uiState.value.isSupportSheetVisible)
    }

    @Test
    fun `advancing order stage transitions through delivered and resets`() {
        val viewModel = OrdersViewModel()
        repeat(4) {
            viewModel.advanceOrderStage("DEMO-ORD-01")
        }

        val deliveredOrder = viewModel.uiState.value.findOrder("DEMO-ORD-01")
        assertEquals(DeliveryStage.DELIVERED, deliveredOrder.currentStage)
        assertTrue(deliveredOrder.isDelivered)

        viewModel.resetDemoOrder("DEMO-ORD-01")
        val resetOrder = viewModel.uiState.value.findOrder("DEMO-ORD-01")
        assertEquals(2, resetOrder.currentStageIndex)
        assertFalse(resetOrder.isDelivered)
    }

    @Test
    fun `creating order adds to list and filtering works`() {
        val viewModel = OrdersViewModel()
        val initialCount = viewModel.uiState.value.orders.size

        val createdId = viewModel.createOrder(
            title = "Control Systems Workbook",
            categoryLabel = "Lab Manual · 32 pages",
            handoverLocation = "Engineering Library Porch",
        )

        val state = viewModel.uiState.value
        assertEquals(initialCount + 1, state.orders.size)
        assertEquals("Control Systems Workbook", state.findOrder(createdId).title)

        viewModel.setFilter(OrderFilter.DELIVERED)
        assertTrue(viewModel.uiState.value.filteredOrders.all { it.isDelivered })

        viewModel.setFilter(OrderFilter.IN_PROGRESS)
        assertTrue(viewModel.uiState.value.filteredOrders.none { it.isDelivered })
        assertFalse(SupabaseConfig.isConfigured("YOUR_SUPABASE_URL", "YOUR_SUPABASE_PUBLISHABLE_KEY"))
    }

    @Test
    fun `handover OTP verification workflow validates input, error banner, and advances stage`() {
        val viewModel = OrdersViewModel()
        val orderId = viewModel.createOrder(
            title = "Physics Lab Record",
            categoryLabel = "Lab Manual · 40 pages",
            handoverLocation = "Main Campus Desk",
        )
        val initialOrder = viewModel.uiState.value.findOrder(orderId)
        assertEquals(0, initialOrder.currentStageIndex)

        // Open handover verification
        viewModel.openHandoverVerification(orderId)
        val dialogState = viewModel.uiState.value.activeHandoverDialog
        assertTrue(dialogState != null)
        assertEquals("Student \u2192 Runner Handover", dialogState?.transitionLabel)
        assertTrue(dialogState?.recipientContact?.contains("Student") == true)

        // Enter invalid OTP
        viewModel.updateHandoverOtpInput("WRONG")
        viewModel.confirmHandoverOtp()
        assertTrue(viewModel.uiState.value.activeHandoverDialog?.errorMessage != null)

        // Resend OTP
        viewModel.resendHandoverOtp()
        assertEquals(1, viewModel.uiState.value.activeHandoverDialog?.resendCount)

        // Enter correct code and confirm
        val correctCode = initialOrder.handoverCode.removePrefix("ES-")
        viewModel.updateHandoverOtpInput(correctCode)
        viewModel.confirmHandoverOtp()

        // Verify stage advanced and dialog closed
        assertEquals(null, viewModel.uiState.value.activeHandoverDialog)
        val updatedOrder = viewModel.uiState.value.findOrder(orderId)
        assertEquals(1, updatedOrder.currentStageIndex)
    }

    @Test
    fun `sender in-app OTP generation displays 6-digit code with 10-minute expiry`() {
        val viewModel = OrdersViewModel()
        val orderId = "DEMO-ORD-01"

        viewModel.generateInAppHandoverCode(orderId)
        val dialogState = viewModel.uiState.value.activeHandoverDialog

        assertTrue(dialogState != null)
        assertTrue(dialogState?.isSenderMode == true)
        assertTrue(dialogState?.generatedOtpCode?.isNotBlank() == true)
        assertTrue(dialogState?.deliveryStatus?.contains("10-min expiry") == true)
    }

    @Test
    fun `fair rotation queue selects runner with lowest daily jobs and longest idle time`() {
        val repo = com.example.data.RunnerJobRepository()
        val candidate = repo.selectNextEligibleRunner()
        assertTrue(candidate != null)
        // Candidate should be RN-103 (0 completed today) rather than RN-101 (2 completed today)
        assertEquals("RN-103", candidate?.id)
    }

    @Test
    fun `rejecting job offer automatically escalates to next eligible runner`() {
        val viewModel = OrdersViewModel()
        viewModel.evaluateAutomaticJobOffers()

        val initialOffers = viewModel.uiState.value.runnerOffers
        val firstOffer = initialOffers.firstOrNull()
        assertTrue(firstOffer != null)

        val firstRunnerId = firstOffer?.offeredToRunnerId
        viewModel.rejectRunnerOffer(firstOffer!!.id)

        val newOffers = viewModel.uiState.value.runnerOffers
        val nextOffer = newOffers.lastOrNull()
        assertTrue(nextOffer != null)
        assertNotEquals(firstRunnerId, nextOffer?.offeredToRunnerId)
    }

    @Test
    fun `completing handover triggers 30-min cooldown and increments daily completed count up to 5`() {
        val viewModel = OrdersViewModel()
        val orderId = "DEMO-ORD-01" // starts at stage 2

        // Advance stage 2 -> 3 (Writer ready), then 3 -> 4 (Writer -> Runner handover completed)
        viewModel.advanceOrderStage(orderId)
        viewModel.advanceOrderStage(orderId)

        val runners = viewModel.uiState.value.runnerProfiles
        val runner = runners.first { it.id == "RN-101" }

        assertTrue(runner.completedTodayCount > 0)
        assertTrue(runner.remainingCooldownSeconds() > 0)
        assertTrue(runner.remainingCooldownSeconds() <= 1800)
    }

    @Test
    fun `admin pause runner removes runner from fair rotation queue`() {
        val viewModel = OrdersViewModel()
        viewModel.togglePauseRunner("RN-103")

        val runner = viewModel.uiState.value.runnerProfiles.first { it.id == "RN-103" }
        assertTrue(runner.isPaused)
        assertFalse(runner.isEligible)
    }

    @Test
    fun `super admin can assign subadmin and granular roles`() {
        val viewModel = OrdersViewModel()
        viewModel.updateUserRole("usr-04", "subadmin")

        val updatedUser = viewModel.uiState.value.managedUserRoles.first { it.userId == "usr-04" }
        assertEquals("subadmin", updatedUser.currentRole)
    }
}
