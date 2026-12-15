package com.example

import android.content.Context
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.test.core.app.ApplicationProvider
import com.example.ui.OrdersViewModel
import com.example.ui.theme.EchoScribeTheme
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [36])
class ExampleRobolectricTest {

    @get:Rule
    val composeRule = createComposeRule()

    @Test
    fun `read string from context`() {
        val context = ApplicationProvider.getApplicationContext<Context>()
        val appName = context.getString(R.string.app_name)
        assertEquals("EchoScribe", appName)
    }

    @Test
    fun `login screen enters demo order tracking and toggles support sheet`() {
        val viewModel = OrdersViewModel()
        composeRule.setContent {
            EchoScribeTheme {
                EchoScribeApp(viewModel = viewModel)
            }
        }

        composeRule.onNodeWithTag("google_sign_in_button").assertIsDisplayed()
        composeRule.onNodeWithTag("preview_demo_button").performClick()

        composeRule.onNodeWithText("Order Tracking").assertIsDisplayed()
        composeRule.onNodeWithText("DEMO-ORD-01").assertIsDisplayed()
        composeRule.onNodeWithText("Sample Engineering Lab Manual").assertIsDisplayed()

        composeRule.onNodeWithTag("support_button").performClick()
        composeRule.onNodeWithTag("support_sheet").assertIsDisplayed()

        composeRule.onNodeWithTag("close_support_button").performClick()
        composeRule.onNodeWithTag("support_sheet").assertDoesNotExist()
    }
}
