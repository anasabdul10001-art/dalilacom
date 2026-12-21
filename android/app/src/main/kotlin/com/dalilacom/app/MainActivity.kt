package com.dalilacom.app

import android.content.Intent
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.material3.Surface
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalContext
import com.dalilacom.app.ui.i18n.AppLanguages
import com.dalilacom.app.ui.i18n.AppStrings
import com.dalilacom.app.ui.i18n.LocalizedContext
import com.dalilacom.app.ui.nav.DalilacomNavGraph
import com.dalilacom.app.ui.nav.NotificationRoutes
import com.dalilacom.app.ui.nav.SocialReturn
import com.dalilacom.app.ui.theme.DalilacomTheme
import kotlinx.coroutines.runBlocking

class MainActivity : ComponentActivity() {
    /** Set when the Facebook login browser sends the merchant back through dalilacom://responder/meta. */
    private val deepLink = mutableStateOf<Intent?>(null)

    /** Set when a push was tapped: the screen it is about (see NotificationRoutes). */
    private val notificationRoute = mutableStateOf<String?>(null)

    /** Set when the browser comes back from a Google/Facebook sign-in through dalilacom://auth/social. */
    private val socialReturn = mutableStateOf<SocialReturn?>(null)

    /** Set when a shared shop/offer/product link (https://dalilacom.com/app/?merchant=…) opens the app. */
    private val shareRoute = mutableStateOf<String?>(null)

    /** The language the activity's own context was built with (see attachBaseContext). */
    private var attachedLanguage: String? = null

    /**
     * Dialogs, menus and system pickers take their texts from the activity's own context, not from the one the screens provide.
     * So the activity itself speaks the saved language (otherwise they followed the phone's language, not the app's).
     */
    override fun attachBaseContext(newBase: android.content.Context) {
        val container = (newBase.applicationContext as? DalilacomApp)?.container
        val code = container?.let { runCatching { runBlocking { it.sessionStore.getLanguage() } }.getOrNull() }
        val language = AppLanguages.find(code)
        attachedLanguage = language.code
        super.attachBaseContext(LocalizedContext(newBase, language))
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        if (savedInstanceState == null) com.dalilacom.app.ui.common.LocationAsk.askedThisLaunch = false // the position is asked again on every launch while it is not allowed
        deepLink.value = metaReturnIntent(intent)
        notificationRoute.value = NotificationRoutes.fromIntent(intent)
        socialReturn.value = SocialReturn.from(intent)
        shareRoute.value = com.dalilacom.app.ui.common.DeepLinks.routeFrom(intent)
        val container = (application as DalilacomApp).container
        // Read the saved language before the first frame so the app never flashes in the wrong one.
        val initialLanguage = runBlocking { container.sessionStore.getLanguage() }

        setContent {
            val savedTheme by container.sessionStore.themeFlow.collectAsState(initial = null)
            val dark = when (savedTheme) {
                "dark" -> true
                "light" -> false
                else -> false // light until the user turns dark mode on in the account settings
            }

            val savedLanguage by container.sessionStore.languageFlow.collectAsState(initial = initialLanguage)
            val language = AppLanguages.find(savedLanguage)
            val baseContext = LocalContext.current
            val localized = remember(language.code) { LocalizedContext(baseContext, language) }
            AppStrings.resources = localized.resources
            AppStrings.language = language.code
            // a language chosen while the app is open: rebuild the activity so its own context (dialogs, menus) speaks it too
            androidx.compose.runtime.LaunchedEffect(language.code) { if (language.code != attachedLanguage) recreate() }

            // Switching language rebuilds the UI tree (key) so every screen and helper picks up the new texts and direction.
            key(language.code) {
                CompositionLocalProvider(LocalContext provides localized, LocalConfiguration provides localized.configuration) {
                    DalilacomTheme(darkTheme = dark, rtl = language.rtl) {
                        Surface(modifier = Modifier.fillMaxSize()) {
                            DalilacomNavGraph(
                                container,
                                deepLink.value,
                                notificationRoute = notificationRoute.value,
                                socialReturn = socialReturn.value,
                                onSocialReturnConsumed = {
                                    socialReturn.value = null
                                    this@MainActivity.intent.data = null
                                },
                                shareRoute = shareRoute.value,
                                onShareRouteConsumed = {
                                    shareRoute.value = null
                                    this@MainActivity.intent.data = null
                                },
                                onNotificationRouteConsumed = {
                                    notificationRoute.value = null
                                    NotificationRoutes.consume(this@MainActivity.intent)
                                },
                            )
                        }
                    }
                }
            }
        }
    }

    /** singleTask: returning from the browser reuses this activity instead of creating a second one. */
    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        deepLink.value = metaReturnIntent(intent)
        notificationRoute.value = NotificationRoutes.fromIntent(intent)
        socialReturn.value = SocialReturn.from(intent)
        shareRoute.value = com.dalilacom.app.ui.common.DeepLinks.routeFrom(intent)
    }

    private fun metaReturnIntent(intent: Intent?): Intent? = intent?.takeIf {
        val uri = it.data
        uri?.scheme == "dalilacom" && uri.host == "responder" && uri.path == "/meta"
    }
}
