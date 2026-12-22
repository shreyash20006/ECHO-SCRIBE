package com.example.data

import com.example.model.ManualOrder
import com.example.model.RunnerJobOffer
import com.example.model.RunnerOfferStatus
import com.example.model.RunnerProfile
import com.example.model.SampleRunners

class RunnerJobRepository {

    private val runners = SampleRunners.sampleProfiles.toMutableList()
    private val activeOffers = mutableListOf<RunnerJobOffer>()

    fun getRunners(): List<RunnerProfile> = runners.toList()

    fun getOffers(): List<RunnerJobOffer> = activeOffers.toList()

    fun findActiveOfferForRunner(runnerId: String): RunnerJobOffer? {
        val now = System.currentTimeMillis() / 1000L
        return activeOffers.firstOrNull { offer ->
            offer.offeredToRunnerId == runnerId &&
                offer.status == RunnerOfferStatus.OFFERED &&
                !offer.isExpired(now)
        }
    }

    fun findAcceptedJobForRunner(runnerId: String, orders: List<ManualOrder>): ManualOrder? {
        val acceptedOffer = activeOffers.firstOrNull {
            it.offeredToRunnerId == runnerId && it.status == RunnerOfferStatus.ACCEPTED
        } ?: return null
        return orders.firstOrNull { it.id == acceptedOffer.orderId }
    }

    /**
     * Fair Rotation Queue Selection:
     * 1. Filters eligible runners (isAvailable=true, isPaused=false, completedTodayCount < 5, cooldown expired).
     * 2. Sorts by: completedTodayCount (ascending) -> lastOfferedAtEpochSec (ascending, longest idle).
     */
    fun selectNextEligibleRunner(excludedRunnerIds: Set<String> = emptySet()): RunnerProfile? {
        val now = System.currentTimeMillis() / 1000L
        return runners.filter { runner ->
            runner.id !in excludedRunnerIds && runner.isEligible
        }.minWithOrNull(
            compareBy<RunnerProfile> { it.completedTodayCount }
                .thenBy { it.lastOfferedAtEpochSec ?: 0L },
        )
    }

    fun createAutomaticJobOffer(order: ManualOrder): RunnerJobOffer? {
        val existingOffer = activeOffers.firstOrNull {
            it.orderId == order.id && (it.status == RunnerOfferStatus.OFFERED || it.status == RunnerOfferStatus.ACCEPTED)
        }
        if (existingOffer != null) return existingOffer

        val rejectedRunnerIds = activeOffers.filter {
            it.orderId == order.id && (it.status == RunnerOfferStatus.REJECTED || it.status == RunnerOfferStatus.EXPIRED)
        }.map { it.offeredToRunnerId }.toSet()

        val candidate = selectNextEligibleRunner(rejectedRunnerIds) ?: return null

        val taskType = when (order.currentStageIndex) {
            0 -> "Student \u2192 Runner Pickup"
            1 -> "Runner \u2192 Writer Handover"
            3 -> "Writer \u2192 Runner Pickup"
            5 -> "Runner \u2192 Student Delivery"
            else -> "Campus Relay Task"
        }

        val offer = RunnerJobOffer(
            id = "OFFER-${System.currentTimeMillis() % 10000}",
            orderId = order.id,
            orderTitle = order.title,
            pickupLocation = order.handoverLocation,
            deliveryLocation = "Campus Handover Desk",
            taskType = taskType,
            deadlineText = order.expectedCompletion,
            offeredToRunnerId = candidate.id,
            offeredToRunnerName = candidate.fullName,
        )

        activeOffers.add(offer)

        val idx = runners.indexOfFirst { it.id == candidate.id }
        if (idx >= 0) {
            runners[idx] = runners[idx].copy(lastOfferedAtEpochSec = offer.offeredAtEpochSec)
        }

        return offer
    }

    fun acceptOffer(offerId: String): Boolean {
        val idx = activeOffers.indexOfFirst { it.id == offerId }
        if (idx < 0) return false
        val offer = activeOffers[idx]
        if (offer.isExpired()) {
            activeOffers[idx] = offer.copy(status = RunnerOfferStatus.EXPIRED)
            return false
        }

        activeOffers[idx] = offer.copy(status = RunnerOfferStatus.ACCEPTED)
        return true
    }

    fun rejectOffer(offerId: String): RunnerJobOffer? {
        val idx = activeOffers.indexOfFirst { it.id == offerId }
        if (idx < 0) return null
        val offer = activeOffers[idx]
        activeOffers[idx] = offer.copy(status = RunnerOfferStatus.REJECTED)
        return activeOffers[idx]
    }

    fun markJobCompleted(runnerId: String) {
        val idx = runners.indexOfFirst { it.id == runnerId }
        if (idx < 0) return
        val current = runners[idx]
        val now = System.currentTimeMillis() / 1000L
        val cooldownEnds = now + 1800L // 30-minute cooldown (1800 seconds)

        runners[idx] = current.copy(
            completedTodayCount = (current.completedTodayCount + 1).coerceAtMost(5),
            cooldownEndsAtEpochSec = cooldownEnds,
        )
    }

    fun adminSetRunnerPaused(runnerId: String, isPaused: Boolean) {
        val idx = runners.indexOfFirst { it.id == runnerId }
        if (idx >= 0) {
            runners[idx] = runners[idx].copy(isPaused = isPaused)
        }
    }
}
