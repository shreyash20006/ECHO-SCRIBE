package com.example.ui.screens

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.net.Uri
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.expandVertically
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.shrinkVertically
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.dp
import com.example.R
import com.example.model.ManualOrder
import com.example.model.SampleOrders
import com.example.ui.HandoverVerificationState
import com.example.ui.theme.EchoScribeTheme
import kotlinx.coroutines.launch

@Composable
fun OrderTrackingScreen(
    order: ManualOrder,
    isSupportSheetVisible: Boolean,
    expandedStageIndex: Int?,
    handoverDialogState: HandoverVerificationState? = null,
    onBackClick: () -> Unit,
    onToggleSupport: () -> Unit,
    onCloseSupport: () -> Unit,
    onStageClick: (Int) -> Unit,
    onAdvanceStage: () -> Unit,
    onResetOrder: () -> Unit,
    onOtpChange: (String) -> Unit = {},
    onResendOtp: () -> Unit = {},
    onConfirmOtp: () -> Unit = {},
    onDismissOtp: () -> Unit = {},
    modifier: Modifier = Modifier,
) {
    val context = LocalContext.current
    val scrollState = rememberScrollState()
    val snackbarHostState = remember { SnackbarHostState() }
    val coroutineScope = rememberCoroutineScope()
    val copiedFeedback = stringResource(R.string.copied_order_id_feedback)

    LaunchedEffect(isSupportSheetVisible) {
        if (isSupportSheetVisible) {
            scrollState.animateScrollTo(scrollState.maxValue)
        }
    }

    Scaffold(
        modifier = modifier.fillMaxSize(),
        containerColor = MaterialTheme.colorScheme.background,
        contentWindowInsets = WindowInsets.safeDrawing,
        snackbarHost = { SnackbarHost(hostState = snackbarHostState) },
    ) { innerPadding ->
        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(innerPadding),
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            OrderTrackingHeader(
                orderId = order.id,
                isSupportActive = isSupportSheetVisible,
                onBackClick = onBackClick,
                onSupportClick = onToggleSupport,
                modifier = Modifier.widthIn(max = 600.dp),
            )

            Column(
                modifier = Modifier
                    .widthIn(max = 600.dp)
                    .fillMaxWidth()
                    .weight(1f)
                    .verticalScroll(scrollState)
                    .padding(horizontal = 16.dp, vertical = 20.dp),
                verticalArrangement = Arrangement.spacedBy(24.dp),
            ) {
                OrderSummaryCard(order = order)

                AssignmentRow(
                    writer = order.writer,
                    runner = order.runner,
                )

                DeliveryTimelineSection(
                    order = order,
                    expandedStageIndex = expandedStageIndex,
                    handoverDialogState = handoverDialogState,
                    onStageClick = onStageClick,
                    onAdvanceStage = onAdvanceStage,
                    onResetOrder = onResetOrder,
                    onOtpChange = onOtpChange,
                    onResendOtp = onResendOtp,
                    onConfirmOtp = onConfirmOtp,
                    onDismissOtp = onDismissOtp,
                )

                AnimatedVisibility(
                    visible = isSupportSheetVisible,
                    enter = fadeIn() + expandVertically(),
                    exit = fadeOut() + shrinkVertically(),
                ) {
                    SupportNoticeSheet(
                        orderId = order.id,
                        onClose = onCloseSupport,
                        onCopyOrderId = {
                            copyToClipboard(context, order.id)
                            coroutineScope.launch {
                                snackbarHostState.showSnackbar("$copiedFeedback: ${order.id}")
                            }
                        },
                        onEmailSupport = {
                            openSupportEmail(context, order.id)
                        },
                    )
                }

                Spacer(modifier = Modifier.height(12.dp))
            }
        }
    }
}

private fun copyToClipboard(context: Context, text: String) {
    val clipboard = context.getSystemService(Context.CLIPBOARD_SERVICE) as? ClipboardManager
    clipboard?.setPrimaryClip(ClipData.newPlainText("Order ID", text))
}

private fun openSupportEmail(context: Context, orderId: String) {
    val intent = Intent(Intent.ACTION_SENDTO).apply {
        data = Uri.parse("mailto:support@echoscribe.shop")
        putExtra(Intent.EXTRA_SUBJECT, "EchoScribe Order Support: $orderId")
    }
    runCatching { context.startActivity(intent) }
}

@Preview(showBackground = true, backgroundColor = 0xFF0A0A0A)
@Composable
private fun OrderTrackingScreenDarkPreview() {
    EchoScribeTheme(darkTheme = true) {
        OrderTrackingScreen(
            order = SampleOrders.initialOrders.first(),
            isSupportSheetVisible = true,
            expandedStageIndex = null,
            onBackClick = {},
            onToggleSupport = {},
            onCloseSupport = {},
            onStageClick = {},
            onAdvanceStage = {},
            onResetOrder = {},
        )
    }
}

@Preview(showBackground = true, backgroundColor = 0xFFF5F5F0)
@Composable
private fun OrderTrackingScreenLightPreview() {
    EchoScribeTheme(darkTheme = false) {
        OrderTrackingScreen(
            order = SampleOrders.initialOrders.first(),
            isSupportSheetVisible = false,
            expandedStageIndex = null,
            onBackClick = {},
            onToggleSupport = {},
            onCloseSupport = {},
            onStageClick = {},
            onAdvanceStage = {},
            onResetOrder = {},
        )
    }
}
