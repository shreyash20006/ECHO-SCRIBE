package com.example.model

enum class DeliveryStage(
    val title: String,
    val description: String,
    val defaultNote: String,
) {
    PICKUP_PENDING(
        title = "Pickup pending",
        description = "Blank manual pickup scheduled on campus.",
        defaultNote = "Pickup slot confirmed at campus desk.",
    ),
    COLLECTED(
        title = "Collected",
        description = "Student \u2192 Runner handover verified.",
        defaultNote = "Blank manual logged by campus runner.",
    ),
    HANDED_TO_WRITER(
        title = "Handed to writer",
        description = "Runner \u2192 Writer handover verified. Preparation active.",
        defaultNote = "Writer verified page count and diagrams.",
    ),
    MANUAL_READY(
        title = "Manual ready",
        description = "Writer marks manual ready for pickup.",
        defaultNote = "Completed manual passed quality check.",
    ),
    COLLECTED_FROM_WRITER(
        title = "Collected from writer",
        description = "Writer \u2192 Runner handover verified.",
        defaultNote = "Sealed sleeve handed to campus runner.",
    ),
    OUT_FOR_DELIVERY(
        title = "Out for delivery",
        description = "Runner en route to campus drop-off point.",
        defaultNote = "ETA under 15 mins to handover desk.",
    ),
    DELIVERED(
        title = "Delivered",
        description = "Runner \u2192 Student handover verified.",
        defaultNote = "Handover PIN matched and signed off.",
    ),
}

enum class OrderFilter {
    ALL,
    IN_PROGRESS,
    DELIVERED,
}

data class OrderAssignment(
    val roleLabel: String,
    val assigneeName: String,
    val statusBadge: String,
    val badgeCode: String,
)

data class ManualOrder(
    val id: String,
    val subtitle: String,
    val title: String,
    val handoverLocation: String,
    val expectedCompletion: String,
    val currentStageIndex: Int,
    val writer: OrderAssignment,
    val runner: OrderAssignment,
    val handoverCode: String,
    val stageTimestamps: Map<Int, String> = emptyMap(),
) {
    val isDelivered: Boolean
        get() = currentStageIndex >= DeliveryStage.entries.lastIndex

    val currentStage: DeliveryStage
        get() = DeliveryStage.entries[currentStageIndex.coerceIn(0, DeliveryStage.entries.lastIndex)]
}

object SampleOrders {
    val campusLocations = listOf(
        "Main Campus Desk",
        "Engineering Library Porch",
        "Science Block Atrium",
        "Hostel B Reception",
    )

    val initialOrders: List<ManualOrder> = listOf(
        ManualOrder(
            id = "DEMO-ORD-01",
            subtitle = "Sample demonstration order",
            title = "Sample Engineering Lab Manual",
            handoverLocation = "Main Campus Desk",
            expectedCompletion = "Scheduled per quote",
            currentStageIndex = 2,
            writer = OrderAssignment(
                roleLabel = "Writer",
                assigneeName = "Verified Writer",
                statusBadge = "Assigned (Demo)",
                badgeCode = "WR-409",
            ),
            runner = OrderAssignment(
                roleLabel = "Runner",
                assigneeName = "Campus Runner",
                statusBadge = "Assigned (Demo)",
                badgeCode = "RN-118",
            ),
            handoverCode = "ES-742",
            stageTimestamps = mapOf(
                0 to "Today, 09:15 AM",
                1 to "Today, 10:02 AM",
                2 to "Today, 10:34 AM",
            ),
        ),
        ManualOrder(
            id = "ORD-204",
            subtitle = "Lab record \u00b7 64 pages",
            title = "Organic Chemistry Practical Record",
            handoverLocation = "Science Block Atrium",
            expectedCompletion = "Today, 5:30 PM",
            currentStageIndex = 5,
            writer = OrderAssignment(
                roleLabel = "Writer",
                assigneeName = "Aarav M.",
                statusBadge = "Completed",
                badgeCode = "WR-214",
            ),
            runner = OrderAssignment(
                roleLabel = "Runner",
                assigneeName = "Rohan K.",
                statusBadge = "En Route",
                badgeCode = "RN-083",
            ),
            handoverCode = "ES-519",
            stageTimestamps = mapOf(
                0 to "Yesterday, 04:10 PM",
                1 to "Yesterday, 04:45 PM",
                2 to "Yesterday, 05:20 PM",
                3 to "Today, 01:15 PM",
                4 to "Today, 02:40 PM",
                5 to "Today, 03:05 PM",
            ),
        ),
        ManualOrder(
            id = "ORD-198",
            subtitle = "Workbook \u00b7 40 pages",
            title = "Microprocessor Lab Workbook",
            handoverLocation = "Engineering Library Porch",
            expectedCompletion = "Delivered",
            currentStageIndex = 6,
            writer = OrderAssignment(
                roleLabel = "Writer",
                assigneeName = "Neha S.",
                statusBadge = "Verified",
                badgeCode = "WR-107",
            ),
            runner = OrderAssignment(
                roleLabel = "Runner",
                assigneeName = "Vikram P.",
                statusBadge = "Handed Over",
                badgeCode = "RN-041",
            ),
            handoverCode = "ES-308",
            stageTimestamps = mapOf(
                0 to "Mon, 10:00 AM",
                1 to "Mon, 10:30 AM",
                2 to "Mon, 11:05 AM",
                3 to "Tue, 02:00 PM",
                4 to "Tue, 03:10 PM",
                5 to "Tue, 03:35 PM",
                6 to "Tue, 03:52 PM",
            ),
        ),
    )
}
