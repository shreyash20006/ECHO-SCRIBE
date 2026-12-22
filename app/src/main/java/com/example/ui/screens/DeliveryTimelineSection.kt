package com.example.ui.screens

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.expandVertically
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.shrinkVertically
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Bolt
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.outlined.ErrorOutline
import androidx.compose.material.icons.outlined.Lock
import androidx.compose.material.icons.outlined.MarkEmailRead
import androidx.compose.material.icons.outlined.Refresh
import androidx.compose.material.icons.outlined.Timer
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.minimumInteractiveComponentSize
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.unit.dp
import com.example.R
import com.example.model.DeliveryStage
import com.example.model.ManualOrder
import com.example.ui.HandoverVerificationState
import com.example.ui.theme.EchoMonoTextStyle

@Composable
internal fun DeliveryTimelineSection(
    order: ManualOrder,
    expandedStageIndex: Int?,
    handoverDialogState: HandoverVerificationState? = null,
    onStageClick: (Int) -> Unit,
    onAdvanceStage: () -> Unit,
    onResetOrder: () -> Unit,
    onOtpChange: (String) -> Unit = {},
    onResendOtp: () -> Unit = {},
    onConfirmOtp: () -> Unit = {},
    onDismissOtp: () -> Unit = {},
) {
    val stages = DeliveryStage.entries

    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        Text(
            text = stringResource(R.string.section_delivery_timeline),
            style = MaterialTheme.typography.titleMedium,
            color = MaterialTheme.colorScheme.onSurface,
        )

        Surface(
            modifier = Modifier
                .fillMaxWidth()
                .testTag("delivery_timeline_card"),
            shape = MaterialTheme.shapes.large,
            color = MaterialTheme.colorScheme.surfaceContainer,
            border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
        ) {
            Column(modifier = Modifier.padding(16.dp)) {
                stages.forEachIndexed { index, stage ->
                    val isCompleted = index < order.currentStageIndex ||
                        (order.isDelivered && index == stages.lastIndex)
                    val isActive = index == order.currentStageIndex && !order.isDelivered
                    val isLast = index == stages.lastIndex
                    val isExpanded = expandedStageIndex == index

                    TimelineStageRow(
                        stage = stage,
                        index = index,
                        isCompleted = isCompleted,
                        isActive = isActive,
                        isLast = isLast,
                        isExpanded = isExpanded,
                        timestamp = order.stageTimestamps[index],
                        handoverCode = order.handoverCode,
                        canAdvance = isActive || (order.isDelivered && isLast),
                        isDelivered = order.isDelivered,
                        onClick = { onStageClick(index) },
                        onAdvanceStage = onAdvanceStage,
                        onResetOrder = onResetOrder,
                    )
                }
            }
        }
    }

    if (handoverDialogState != null) {
        HandoverOtpVerificationDialog(
            state = handoverDialogState,
            onOtpChange = onOtpChange,
            onResendOtp = onResendOtp,
            onConfirmOtp = onConfirmOtp,
            onDismiss = onDismissOtp,
        )
    }
}

@Composable
private fun TimelineStageRow(
    stage: DeliveryStage,
    index: Int,
    isCompleted: Boolean,
    isActive: Boolean,
    isLast: Boolean,
    isExpanded: Boolean,
    timestamp: String?,
    handoverCode: String,
    canAdvance: Boolean,
    isDelivered: Boolean,
    onClick: () -> Unit,
    onAdvanceStage: () -> Unit,
    onResetOrder: () -> Unit,
) {
    val stateLabel = when {
        isCompleted -> stringResource(R.string.cd_stage_completed)
        isActive -> stringResource(R.string.cd_stage_active)
        else -> stringResource(R.string.cd_stage_pending)
    }

    Column(modifier = Modifier.fillMaxWidth()) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .clip(MaterialTheme.shapes.small)
                .clickable(onClick = onClick)
                .padding(vertical = 4.dp)
                .semantics(mergeDescendants = true) {
                    stateDescription = "$stateLabel, ${stage.title}"
                }
                .testTag("timeline_stage_$index"),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Row(
                modifier = Modifier.width(36.dp),
                horizontalArrangement = Arrangement.Center,
            ) {
                StageNodeIndicator(
                    isCompleted = isCompleted,
                    isActive = isActive,
                )
            }

            Column(
                modifier = Modifier
                    .weight(1f)
                    .padding(start = 8.dp),
            ) {
                Text(
                    text = stage.title,
                    style = MaterialTheme.typography.titleSmall,
                    color = if (isCompleted || isActive) {
                        MaterialTheme.colorScheme.onSurface
                    } else {
                        MaterialTheme.colorScheme.onSurfaceVariant.copy(alpha = 0.6f)
                    },
                )
                Text(
                    text = stage.description,
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
        }

        if (!isLast) {
            Row(
                modifier = Modifier
                    .height(IntrinsicSize.Min)
                    .padding(start = 17.dp),
            ) {
                Box(
                    modifier = Modifier
                        .width(2.dp)
                        .fillMaxHeight()
                        .height(16.dp)
                        .background(
                            if (isCompleted) {
                                MaterialTheme.colorScheme.primary
                            } else {
                                MaterialTheme.colorScheme.outlineVariant
                            },
                        ),
                )

                AnimatedVisibility(
                    visible = isExpanded,
                    enter = fadeIn() + expandVertically(),
                    exit = fadeOut() + shrinkVertically(),
                ) {
                    StageExpandedDetails(
                        timestamp = timestamp,
                        handoverCode = handoverCode,
                        note = stage.defaultNote,
                        canAdvance = canAdvance,
                        isDelivered = isDelivered,
                        onAdvanceStage = onAdvanceStage,
                        onResetOrder = onResetOrder,
                    )
                }
            }
        } else if (isExpanded) {
            Box(modifier = Modifier.padding(start = 36.dp, top = 4.dp)) {
                StageExpandedDetails(
                    timestamp = timestamp,
                    handoverCode = handoverCode,
                    note = stage.defaultNote,
                    canAdvance = canAdvance,
                    isDelivered = isDelivered,
                    onAdvanceStage = onAdvanceStage,
                    onResetOrder = onResetOrder,
                )
            }
        }
    }
}

@Composable
private fun StageExpandedDetails(
    timestamp: String?,
    handoverCode: String,
    note: String,
    canAdvance: Boolean,
    isDelivered: Boolean,
    onAdvanceStage: () -> Unit,
    onResetOrder: () -> Unit,
) {
    Surface(
        modifier = Modifier
            .fillMaxWidth()
            .padding(top = 10.dp),
        shape = MaterialTheme.shapes.medium,
        color = MaterialTheme.colorScheme.surfaceContainerHigh,
        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
    ) {
        Column(
            modifier = Modifier.padding(12.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text(
                    text = timestamp ?: stringResource(R.string.status_scheduled),
                    style = EchoMonoTextStyle,
                    color = MaterialTheme.colorScheme.primary,
                )
                Text(
                    text = "${stringResource(R.string.label_handover_code)}: $handoverCode",
                    style = EchoMonoTextStyle,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }

            Text(
                text = note,
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )

            if (canAdvance) {
                Row(
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    if (!isDelivered) {
                        Surface(
                            onClick = onAdvanceStage,
                            modifier = Modifier
                                .minimumInteractiveComponentSize()
                                .testTag("advance_stage_button"),
                            shape = CircleShape,
                            color = MaterialTheme.colorScheme.primary,
                        ) {
                            Text(
                                text = "Verify OTP & Advance Stage",
                                style = MaterialTheme.typography.labelSmall,
                                color = MaterialTheme.colorScheme.onPrimary,
                                modifier = Modifier.padding(horizontal = 14.dp, vertical = 8.dp),
                            )
                        }
                    }
                    Surface(
                        onClick = onResetOrder,
                        modifier = Modifier
                            .minimumInteractiveComponentSize()
                            .testTag("reset_stage_button"),
                        shape = CircleShape,
                        color = MaterialTheme.colorScheme.surfaceContainer,
                        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
                    ) {
                        Row(
                            modifier = Modifier.padding(horizontal = 12.dp, vertical = 8.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(4.dp),
                        ) {
                            Icon(
                                imageVector = Icons.Outlined.Refresh,
                                contentDescription = null,
                                tint = MaterialTheme.colorScheme.onSurface,
                                modifier = Modifier.size(14.dp),
                            )
                            Text(
                                text = stringResource(R.string.action_reset_demo),
                                style = MaterialTheme.typography.labelSmall,
                                color = MaterialTheme.colorScheme.onSurface,
                            )
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun StageNodeIndicator(
    isCompleted: Boolean,
    isActive: Boolean,
    modifier: Modifier = Modifier,
) {
    when {
        isCompleted -> {
            Box(
                modifier = modifier
                    .size(24.dp)
                    .clip(CircleShape)
                    .background(MaterialTheme.colorScheme.primary),
                contentAlignment = Alignment.Center,
            ) {
                Icon(
                    imageVector = Icons.Filled.Check,
                    contentDescription = stringResource(R.string.cd_stage_completed),
                    tint = MaterialTheme.colorScheme.onPrimary,
                    modifier = Modifier.size(14.dp),
                )
            }
        }

        isActive -> {
            Box(
                modifier = modifier
                    .size(28.dp)
                    .clip(CircleShape)
                    .background(MaterialTheme.colorScheme.primary.copy(alpha = 0.22f)),
                contentAlignment = Alignment.Center,
            ) {
                Box(
                    modifier = Modifier
                        .size(24.dp)
                        .clip(CircleShape)
                        .background(MaterialTheme.colorScheme.primary),
                    contentAlignment = Alignment.Center,
                ) {
                    Icon(
                        imageVector = Icons.Filled.Bolt,
                        contentDescription = stringResource(R.string.cd_stage_active),
                        tint = MaterialTheme.colorScheme.onPrimary,
                        modifier = Modifier.size(14.dp),
                    )
                }
            }
        }

        else -> {
            Box(
                modifier = modifier
                    .size(24.dp)
                    .clip(CircleShape)
                    .background(MaterialTheme.colorScheme.surfaceContainerHigh)
                    .border(1.dp, MaterialTheme.colorScheme.outlineVariant, CircleShape),
                contentAlignment = Alignment.Center,
            ) {
                Box(
                    modifier = Modifier
                        .size(8.dp)
                        .clip(CircleShape)
                        .background(MaterialTheme.colorScheme.outline),
                )
            }
        }
    }
}

@Composable
private fun HandoverOtpVerificationDialog(
    state: HandoverVerificationState,
    onOtpChange: (String) -> Unit,
    onResendOtp: () -> Unit,
    onConfirmOtp: () -> Unit,
    onDismiss: () -> Unit,
) {
    AlertDialog(
        onDismissRequest = onDismiss,
        title = {
            Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Text(
                    text = "HANDOVER OTP VERIFICATION",
                    style = EchoMonoTextStyle,
                    color = MaterialTheme.colorScheme.primary,
                )
                Text(
                    text = state.transitionLabel,
                    style = MaterialTheme.typography.titleMedium,
                    color = MaterialTheme.colorScheme.onSurface,
                )
            }
        },
        text = {
            Column(
                modifier = Modifier.fillMaxWidth(),
                verticalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                Surface(
                    shape = MaterialTheme.shapes.medium,
                    color = MaterialTheme.colorScheme.surfaceContainerHigh,
                    border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    Column(
                        modifier = Modifier.padding(12.dp),
                        verticalArrangement = Arrangement.spacedBy(6.dp),
                    ) {
                        Text(
                            text = state.orderTitle,
                            style = MaterialTheme.typography.labelMedium,
                            color = MaterialTheme.colorScheme.onSurface,
                        )
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(6.dp),
                        ) {
                            Icon(
                                imageVector = Icons.Outlined.MarkEmailRead,
                                contentDescription = null,
                                tint = MaterialTheme.colorScheme.primary,
                                modifier = Modifier.size(16.dp),
                            )
                            Text(
                                text = "OTP Sent to: ${state.recipientContact}",
                                style = MaterialTheme.typography.bodySmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                            )
                        }
                        Surface(
                            shape = CircleShape,
                            color = MaterialTheme.colorScheme.primaryContainer,
                            modifier = Modifier.padding(top = 2.dp),
                        ) {
                            Text(
                                text = state.deliveryStatus,
                                style = MaterialTheme.typography.labelSmall,
                                color = MaterialTheme.colorScheme.onPrimaryContainer,
                                modifier = Modifier.padding(horizontal = 8.dp, vertical = 4.dp),
                            )
                        }
                    }
                }

                OutlinedTextField(
                    value = state.otpInput,
                    onValueChange = onOtpChange,
                    modifier = Modifier
                        .fillMaxWidth()
                        .testTag("handover_otp_input_field"),
                    label = { Text("Enter Handover OTP Code") },
                    placeholder = { Text("6-digit code e.g. ${state.expectedCode}") },
                    singleLine = true,
                    textStyle = EchoMonoTextStyle.copy(color = MaterialTheme.colorScheme.onSurface),
                    leadingIcon = {
                        Icon(
                            imageVector = Icons.Outlined.Lock,
                            contentDescription = null,
                            tint = MaterialTheme.colorScheme.primary,
                        )
                    },
                )

                if (state.errorMessage != null) {
                    Surface(
                        shape = MaterialTheme.shapes.small,
                        color = MaterialTheme.colorScheme.errorContainer,
                        modifier = Modifier.fillMaxWidth(),
                    ) {
                        Row(
                            modifier = Modifier.padding(10.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(8.dp),
                        ) {
                            Icon(
                                imageVector = Icons.Outlined.ErrorOutline,
                                contentDescription = null,
                                tint = MaterialTheme.colorScheme.error,
                                modifier = Modifier.size(18.dp),
                            )
                            Text(
                                text = state.errorMessage,
                                style = MaterialTheme.typography.bodySmall,
                                color = MaterialTheme.colorScheme.onErrorContainer,
                            )
                        }
                    }
                }

                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text(
                        text = if (state.resendCount > 0) "Resent ${state.resendCount} times" else "Didn't receive code?",
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                    TextButton(
                        onClick = onResendOtp,
                        enabled = state.cooldownSeconds == 0,
                    ) {
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(4.dp),
                        ) {
                            if (state.cooldownSeconds > 0) {
                                Icon(
                                    imageVector = Icons.Outlined.Timer,
                                    contentDescription = null,
                                    modifier = Modifier.size(14.dp),
                                )
                                Text("Resend (${state.cooldownSeconds}s)")
                            } else {
                                Text("Resend OTP")
                            }
                        }
                    }
                }
            }
        },
        confirmButton = {
            Button(
                onClick = onConfirmOtp,
                modifier = Modifier.testTag("verify_otp_confirm_button"),
            ) {
                Text("Verify OTP & Confirm")
            }
        },
        dismissButton = {
            TextButton(onClick = onDismiss) {
                Text("Cancel")
            }
        },
    )
}
