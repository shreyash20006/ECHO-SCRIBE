package com.example

import android.content.Intent
import android.graphics.Color as AndroidColor
import android.net.Uri
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.SystemBarStyle
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.getValue
import androidx.compose.ui.platform.LocalContext
import androidx.lifecycle.ViewModelProvider.AndroidViewModelFactory.Companion.APPLICATION_KEY
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.lifecycle.viewmodel.initializer
import androidx.lifecycle.viewmodel.viewModelFactory
import androidx.navigation.NavType
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.rememberNavController
import androidx.navigation.navArgument
import com.example.data.SharedPrefsSessionStorage
import com.example.data.SupabaseClient
import com.example.data.SupabaseConfig
import com.example.ui.AuthState
import com.example.ui.OrdersViewModel
import com.example.ui.screens.LoginScreen
import com.example.ui.screens.OrderTrackingScreen
import com.example.ui.screens.StudentHomeScreen
import com.example.ui.theme.EchoScribeTheme
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow

object EchoRoutes {
    const val STUDENT_HOME = "student_home"
    const val ORDER_TRACKING_BASE = "order_tracking"
    const val ORDER_TRACKING_PATTERN = "order_tracking/{orderId}"
    const val DEFAULT_DEMO_ORDER_ID = "DEMO-ORD-01"

    fun orderTracking(orderId: String): String = "$ORDER_TRACKING_BASE/$orderId"
}

class MainActivity : ComponentActivity() {

    private val pendingAuthUriFlow = MutableStateFlow<Uri?>(null)

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge(
            statusBarStyle = SystemBarStyle.dark(AndroidColor.TRANSPARENT),
            navigationBarStyle = SystemBarStyle.dark(AndroidColor.TRANSPARENT),
        )
        captureAuthCallback(intent)

        setContent {
            val viewModel: OrdersViewModel = viewModel(
                factory = viewModelFactory {
                    initializer {
                        val app = checkNotNull(this[APPLICATION_KEY])
                        OrdersViewModel(
                            supabaseClient = SupabaseClient(),
                            sessionStorage = SharedPrefsSessionStorage(app),
                        )
                    }
                },
            )
            val uiState by viewModel.uiState.collectAsStateWithLifecycle()

            SideEffect {
                val barStyle = if (uiState.isDarkTheme) {
                    SystemBarStyle.dark(AndroidColor.TRANSPARENT)
                } else {
                    SystemBarStyle.light(AndroidColor.TRANSPARENT, AndroidColor.TRANSPARENT)
                }
                enableEdgeToEdge(
                    statusBarStyle = barStyle,
                    navigationBarStyle = barStyle,
                )
            }

            EchoScribeTheme(darkTheme = uiState.isDarkTheme) {
                EchoScribeApp(
                    viewModel = viewModel,
                    pendingAuthUriFlow = pendingAuthUriFlow.asStateFlow(),
                    onAuthUriConsumed = { pendingAuthUriFlow.value = null },
                )
            }
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        captureAuthCallback(intent)
    }

    private fun captureAuthCallback(intent: Intent?) {
        val data = intent?.data ?: return
        if (data.scheme.equals(SupabaseConfig.REDIRECT_SCHEME, ignoreCase = true) &&
            data.host.equals(SupabaseConfig.REDIRECT_HOST, ignoreCase = true)
        ) {
            pendingAuthUriFlow.value = data
        }
    }
}

@Composable
fun EchoScribeApp(
    viewModel: OrdersViewModel,
    pendingAuthUriFlow: StateFlow<Uri?> = MutableStateFlow(null),
    onAuthUriConsumed: () -> Unit = {},
) {
    val context = LocalContext.current
    val uiState by viewModel.uiState.collectAsStateWithLifecycle()
    val pendingUri by pendingAuthUriFlow.collectAsStateWithLifecycle()

    LaunchedEffect(pendingUri) {
        val uri = pendingUri ?: return@LaunchedEffect
        viewModel.handleAuthCallbackUri(uri)
        onAuthUriConsumed()
    }

    when (val authState = uiState.authState) {
        AuthState.SignedOut, AuthState.SigningIn -> {
            LoginScreen(
                isSigningIn = authState is AuthState.SigningIn,
                isSupabaseConfigured = uiState.isSupabaseConfigured,
                errorMessage = uiState.authError,
                isDarkTheme = uiState.isDarkTheme,
                onGoogleSignInClick = {
                    viewModel.prepareGoogleSignInUrl().onSuccess { authorizeUrl ->
                        val browserIntent = Intent(Intent.ACTION_VIEW, Uri.parse(authorizeUrl))
                        runCatching { context.startActivity(browserIntent) }.onFailure {
                            viewModel.cancelPendingSignIn()
                        }
                    }
                },
                onOpenWebLoginClick = {
                    val webIntent = Intent(Intent.ACTION_VIEW, Uri.parse(SupabaseConfig.WEB_LOGIN_URL))
                    runCatching { context.startActivity(webIntent) }
                },
                onPreviewDemoClick = viewModel::enterDemoMode,
                onToggleTheme = viewModel::toggleTheme,
            )
        }

        AuthState.DemoMode, is AuthState.SignedIn -> {
            val signedInSession = (authState as? AuthState.SignedIn)?.session
            val navController = rememberNavController()
            val startDestination = if (signedInSession != null) {
                EchoRoutes.STUDENT_HOME
            } else {
                EchoRoutes.orderTracking(EchoRoutes.DEFAULT_DEMO_ORDER_ID)
            }

            NavHost(
                navController = navController,
                startDestination = startDestination,
            ) {
                composable(route = EchoRoutes.STUDENT_HOME) {
                    StudentHomeScreen(
                        orders = uiState.filteredOrders,
                        activeFilter = uiState.activeFilter,
                        isDarkTheme = uiState.isDarkTheme,
                        isNewRequestSheetOpen = uiState.isNewRequestSheetOpen,
                        signedInSession = signedInSession,
                        isSyncingOrders = uiState.isSyncingOrders,
                        syncNotice = uiState.syncNotice,
                        onSelectFilter = viewModel::setFilter,
                        onOrderClick = { orderId ->
                            viewModel.hideSupportSheet()
                            viewModel.clearStageDetail()
                            navController.navigate(EchoRoutes.orderTracking(orderId))
                        },
                        onToggleTheme = viewModel::toggleTheme,
                        onOpenNewRequest = viewModel::openNewRequestSheet,
                        onCloseNewRequest = viewModel::closeNewRequestSheet,
                        onSubmitNewRequest = { title, label, location ->
                            val newOrderId = viewModel.createOrder(title, label, location)
                            navController.navigate(EchoRoutes.orderTracking(newOrderId))
                        },
                        onRefreshOrders = viewModel::refreshSupabaseOrders,
                        onSignOutOrLoginClick = {
                            if (signedInSession != null) {
                                viewModel.signOut()
                            } else {
                                viewModel.returnToLogin()
                            }
                        },
                    )
                }

                composable(
                    route = EchoRoutes.ORDER_TRACKING_PATTERN,
                    arguments = listOf(
                        navArgument("orderId") {
                            type = NavType.StringType
                            defaultValue = EchoRoutes.DEFAULT_DEMO_ORDER_ID
                        },
                    ),
                ) { backStackEntry ->
                    val orderId = backStackEntry.arguments?.getString("orderId")
                        ?: EchoRoutes.DEFAULT_DEMO_ORDER_ID
                    val order = uiState.findOrder(orderId)

                    OrderTrackingScreen(
                        order = order,
                        isSupportSheetVisible = uiState.isSupportSheetVisible,
                        expandedStageIndex = uiState.expandedStageIndex,
                        handoverDialogState = uiState.activeHandoverDialog,
                        onBackClick = {
                            viewModel.hideSupportSheet()
                            viewModel.clearStageDetail()
                            val popped = navController.popBackStack(
                                route = EchoRoutes.STUDENT_HOME,
                                inclusive = false,
                            )
                            if (!popped) {
                                navController.navigate(EchoRoutes.STUDENT_HOME) {
                                    popUpTo(0) { inclusive = true }
                                    launchSingleTop = true
                                }
                            }
                        },
                        onToggleSupport = viewModel::toggleSupportSheet,
                        onCloseSupport = viewModel::hideSupportSheet,
                        onStageClick = viewModel::toggleStageDetail,
                        onAdvanceStage = { viewModel.openHandoverVerification(order.id) },
                        onResetOrder = { viewModel.resetDemoOrder(order.id) },
                        onOtpChange = viewModel::updateHandoverOtpInput,
                        onResendOtp = viewModel::resendHandoverOtp,
                        onConfirmOtp = viewModel::confirmHandoverOtp,
                        onDismissOtp = viewModel::closeHandoverDialog,
                    )
                }
            }
        }
    }
}
