package com.example.model

enum class RunnerOfferStatus {
    OFFERED,
    ACCEPTED,
    REJECTED,
    EXPIRED,
    CANCELLED,
}

data class RunnerProfile(
    val id: String,
    val userId: String,
    val fullName: String,
    val phone: String,
    val isAvailable: Boolean = true,
    val isPaused: Boolean = false,
    val completedTodayCount: Int = 0,
    val cooldownEndsAtEpochSec: Long? = null,
    val lastOfferedAtEpochSec: Long? = null,
) {
    val isEligible: Boolean
        get() = isAvailable && !isPaused && completedTodayCount < 5 &&
            (cooldownEndsAtEpochSec == null || System.currentTimeMillis() / 1000L >= cooldownEndsAtEpochSec)

    fun remainingCooldownSeconds(nowEpochSec: Long = System.currentTimeMillis() / 1000L): Int {
        val ends = cooldownEndsAtEpochSec ?: return 0
        return (ends - nowEpochSec).coerceAtLeast(0L).toInt()
    }
}

data class RunnerJobOffer(
    val id: String,
    val orderId: String,
    val orderTitle: String,
    val pickupLocation: String,
    val deliveryLocation: String,
    val taskType: String,
    val deadlineText: String,
    val offeredToRunnerId: String,
    val offeredToRunnerName: String,
    val status: RunnerOfferStatus = RunnerOfferStatus.OFFERED,
    val offeredAtEpochSec: Long = System.currentTimeMillis() / 1000L,
    val offerExpiresAtEpochSec: Long = offeredAtEpochSec + 60L,
) {
    fun isExpired(nowEpochSec: Long = System.currentTimeMillis() / 1000L): Boolean {
        return status == RunnerOfferStatus.OFFERED && nowEpochSec >= offerExpiresAtEpochSec
    }

    fun remainingOfferSeconds(nowEpochSec: Long = System.currentTimeMillis() / 1000L): Int {
        return (offerExpiresAtEpochSec - nowEpochSec).coerceAtLeast(0L).toInt()
    }
}

object SampleRunners {
    val sampleProfiles = listOf(
        RunnerProfile(
            id = "RN-101",
            userId = "usr-rn-01",
            fullName = "Rohan K. (Hostel B Desk)",
            phone = "+91 98765-43210",
            completedTodayCount = 2,
            lastOfferedAtEpochSec = 1000L,
        ),
        RunnerProfile(
            id = "RN-102",
            userId = "usr-rn-02",
            fullName = "Vikram P. (Library Gate)",
            phone = "+91 98765-43211",
            completedTodayCount = 1,
            lastOfferedAtEpochSec = 500L,
        ),
        RunnerProfile(
            id = "RN-103",
            userId = "usr-rn-03",
            fullName = "Aman S. (Science Block)",
            phone = "+91 98765-43212",
            completedTodayCount = 0,
            lastOfferedAtEpochSec = 0L,
        ),
    )
}
