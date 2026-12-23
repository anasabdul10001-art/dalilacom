package com.dalilacom.app.ui.nav

import android.content.Intent
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.remember
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch
import androidx.navigation.NavType
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.rememberNavController
import androidx.navigation.compose.currentBackStackEntryAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.setValue
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.isImeVisible
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.foundation.layout.statusBars
import androidx.compose.foundation.layout.consumeWindowInsets
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.ui.Alignment
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import com.dalilacom.app.ui.common.FloatingButtons
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.DarkMode
import androidx.compose.material.icons.filled.LightMode
import androidx.compose.runtime.collectAsState
import androidx.navigation.navArgument
import androidx.navigation.navDeepLink
import com.dalilacom.app.data.AppContainer
import com.dalilacom.app.ui.ViewModelFactory
import com.dalilacom.app.ui.account.AccountSettingsScreen
import com.dalilacom.app.ui.admin.ReviewScreen
import com.dalilacom.app.ui.auth.LoginScreen
import com.dalilacom.app.ui.auth.RegisterScreen
import com.dalilacom.app.ui.auth.SocialReturnScreen
import com.dalilacom.app.ui.auth.SplashScreen
import com.dalilacom.app.data.RouteTarget
import com.dalilacom.app.ui.merchant.MerchantDetailScreen
import com.dalilacom.app.ui.merchant.OfferDetailScreen
import com.dalilacom.app.ui.merchant.MerchantProfileScreen
import com.dalilacom.app.ui.merchant.MerchantRegisterScreen
import com.dalilacom.app.ui.merchantmode.DiscountsScreen
import com.dalilacom.app.ui.merchantmode.MerchantModeShell
import com.dalilacom.app.ui.merchantmode.ProductEditScreen
import com.dalilacom.app.ui.notifications.NotificationsScreen
import com.dalilacom.app.ui.orders.OrderDetailScreen
import com.dalilacom.app.ui.orders.OrdersScreen
import com.dalilacom.app.ui.places.FavoritesScreen
import com.dalilacom.app.ui.places.HoursScreen
import com.dalilacom.app.ui.pricing.PricingScreen
import com.dalilacom.app.ui.store.StoreProductScreen
import com.dalilacom.app.ui.store.AdBookScreen
import com.dalilacom.app.ui.store.ProductWizardScreen
import com.dalilacom.app.ui.store.MyAdsScreen
import com.dalilacom.app.ui.store.StoreScreen
import com.dalilacom.app.ui.store.MarketplaceScreen
import com.dalilacom.app.ui.store.MarketplaceStoreScreen
import com.dalilacom.app.ui.profile.ProfileEditScreen
import com.dalilacom.app.ui.responder.ResponderScreen
import com.dalilacom.app.ui.responder.WalletScreen

@OptIn(androidx.compose.foundation.layout.ExperimentalLayoutApi::class)
@Composable
fun DalilacomNavGraph(
    container: AppContainer,
    deepLinkIntent: Intent? = null,
    notificationRoute: String? = null,
    onNotificationRouteConsumed: () -> Unit = {},
    socialReturn: SocialReturn? = null,
    onSocialReturnConsumed: () -> Unit = {},
    shareRoute: String? = null,
    onShareRouteConsumed: () -> Unit = {},
) {
    val navController = rememberNavController()
    val tabs = androidx.compose.runtime.saveable.rememberSaveable(saver = MainTabs.Saver) { MainTabs() } // the page of the home shell, shared with the bar on every screen
    val factory = remember { ViewModelFactory(container) }
    fun finishAuthentication(registeringAsMerchant: Boolean = false) {
        val bookingDoctorId = container.pendingDoctorBooking.value
        container.pendingDoctorBooking.value = null
        navController.navigate("home") { popUpTo(0) }
        if (bookingDoctorId != null) navController.navigate("doctorAppointments/$bookingDoctorId")
        else if (registeringAsMerchant) navController.navigate("merchantRegister")
    }

    // Back from the Facebook login browser (dalilacom://responder/meta...). Only useful once the
    // merchant is signed in — on a cold start from the browser there is no session yet, so we skip it
    // and let the normal splash flow run; the connection itself is already saved on the server.
    LaunchedEffect(deepLinkIntent) {
        val incoming = deepLinkIntent ?: return@LaunchedEffect
        if (container.tokenStore.getToken() != null) navController.handleDeepLink(incoming)
    }

    // A push tapped in the tray: wait only until the start-up screen is gone (the app may be resting on any other page, which used
    // to leave the tap without effect), then open what the notification is about. Orders are private, so they need a signed-in
    // account; products, shops and prices are open to everyone.
    LaunchedEffect(notificationRoute) {
        val route = notificationRoute ?: return@LaunchedEffect
        navController.currentBackStackEntryFlow.first { it.destination.route != null && it.destination.route != "splash" }
        val needsAccount = route.startsWith("order/") || route.startsWith("merchantMode") || route == "responder" || route == "adminReview" || route == "doctorAppointments" || route == NotificationRoutes.INBOX
        if (route != "home" && (!needsAccount || container.tokenStore.getToken() != null)) navController.navigate(route)
        onNotificationRouteConsumed()
    }

    // Back from a Google/Facebook sign-in: trade the ticket for a session as soon as the start-up screen is gone, wherever the
    // person was (the login page included): waiting for the map left him on the login page until he walked back to it by hand.
    LaunchedEffect(socialReturn) {
        val back = socialReturn ?: return@LaunchedEffect
        navController.currentBackStackEntryFlow.first { it.destination.route != null && it.destination.route != "splash" }
        navController.navigate("socialReturn?ticket=${android.net.Uri.encode(back.ticket.orEmpty())}&error=${android.net.Uri.encode(back.error.orEmpty())}&pending=${android.net.Uri.encode(back.pending.orEmpty())}")
        onSocialReturnConsumed()
    }

    // A shared shop/offer/product link: open it once the start-up screen is gone (guests too —
    // shops, offers and products are public). Home goes underneath so back lands in the app.
    LaunchedEffect(shareRoute) {
        val route = shareRoute ?: return@LaunchedEffect
        navController.currentBackStackEntryFlow.first { it.destination.route != null && it.destination.route != "splash" }
        if (navController.currentDestination?.route == "home" || navController.popBackStack("home", inclusive = false)) {
            navController.navigate(route)
        } else {
            navController.navigate("home") { popUpTo(0) }
            navController.navigate(route)
        }
        onShareRouteConsumed()
    }

    // The server stopped accepting this session (signed out elsewhere, password changed...): say so and go back to the start.
    val expiredContext = androidx.compose.ui.platform.LocalContext.current
    LaunchedEffect(Unit) {
        container.sessionExpired.collect {
            android.widget.Toast.makeText(expiredContext, com.dalilacom.app.ui.i18n.AppStrings.get(com.dalilacom.app.R.string.session_expired), android.widget.Toast.LENGTH_LONG).show()
            navController.navigate("home") { popUpTo(0) }
        }
    }

    // a tab of the home shell, opened from any screen: what was open above the home page is closed, like on the website
    fun openTab(tab: HomeTab) {
        if (tab == HomeTab.Discover) tabs.dealsOnMap = false
        if (navController.popBackStack("home", inclusive = false)) tabs.current = tab
        else { tabs.openWhenHome(tab); navController.navigate("home") { popUpTo(0) } }
    }

    val currentRoute = navController.currentBackStackEntryAsState().value?.destination?.route
    val isMerchant = container.sessionStore.roleFlow.collectAsState(initial = null).value == "MERCHANT"
    // Android 15+ draws edge to edge and ignores "adjustResize": the whole app lifts above the keyboard here, so the field being typed in is always in sight
    androidx.compose.foundation.layout.Column(Modifier.fillMaxSize().imePadding()) {
    // the Dalilacom logo stays at the top of every page, so people always know whose app this is
    // the landing carries its own single logo; the orange top bar would duplicate it (owner screenshot, 2026-12-21)
    val onLanding = currentRoute == "home" && tabs.current == HomeTab.Landing
    if (!onLanding && currentRoute != null && listOf("splash", "login", "register", "socialReturn").none { currentRoute.startsWith(it) }) {
        Box(Modifier.fillMaxWidth().background(androidx.compose.ui.graphics.Brush.horizontalGradient(listOf(androidx.compose.ui.graphics.Color(0xFFC4552B), androidx.compose.ui.graphics.Color(0xFFE0653A)))).statusBarsPadding().padding(horizontal = 16.dp, vertical = 5.dp)) {
            com.dalilacom.app.ui.common.BrandMark(Modifier.height(28.dp).align(Alignment.CenterStart))
            // light/dark toggle outside the account, before sign-in (owner, 2026-12-21);
            // it lived on the landing, which is now hidden, so it sits in the top bar
            val savedThemeTop by container.sessionStore.themeFlow.collectAsState(initial = null)
            val darkTop = savedThemeTop == "dark"
            val topScope = androidx.compose.runtime.rememberCoroutineScope()
            androidx.compose.material3.IconButton(
                onClick = { topScope.launch { container.sessionStore.saveTheme(if (darkTop) "light" else "dark") } },
                modifier = Modifier.align(Alignment.CenterEnd),
            ) {
                androidx.compose.material3.Icon(
                    if (darkTop) Icons.Filled.LightMode else Icons.Filled.DarkMode,
                    contentDescription = androidx.compose.ui.res.stringResource(com.dalilacom.app.R.string.theme_toggle),
                    tint = androidx.compose.ui.graphics.Color.White,
                )
            }
        }
    }
    // the main bar is on every screen (the shop's dashboard has its own); while the person types, the keyboard takes its place
    val mainBar = showMainBar(currentRoute) && !WindowInsets.isImeVisible
    Box(Modifier.weight(1f).fillMaxWidth().then(if (mainBar) Modifier.consumeWindowInsets(WindowInsets.navigationBars) else Modifier).then(if (currentRoute != null && listOf("splash", "login", "register", "socialReturn").none { currentRoute.startsWith(it) }) Modifier.consumeWindowInsets(WindowInsets.statusBars) else Modifier)) {
    // paid plan buttons anywhere in the app ask for the payment page here
    androidx.compose.runtime.LaunchedEffect(navController) {
        com.dalilacom.app.ui.common.PayPage.isPaid = { (container.accountingRepository.payOptions(it).getOrNull()?.amountCents ?: 0) > 0 }
        com.dalilacom.app.ui.common.PayPage.requests.collect { navController.navigate("planPay/$it") }
    }

    NavHost(navController = navController, startDestination = "splash") {
        composable("splash") {
            SplashScreen(
                authRepository = container.authRepository,
                onHasSession = { navController.navigate("home") { popUpTo(0) } },
                onNoSession = { navController.navigate("home") { popUpTo(0) } }, // guests land on the map/directory
            )
        }
        composable(
            "socialReturn?ticket={ticket}&error={error}&pending={pending}",
            arguments = listOf(
                navArgument("ticket") { type = NavType.StringType; defaultValue = "" },
                navArgument("error") { type = NavType.StringType; defaultValue = "" },
                navArgument("pending") { type = NavType.StringType; defaultValue = "" },
            ),
        ) { entry ->
            SocialReturnScreen(
                factory = factory,
                ticket = entry.arguments?.getString("ticket")?.takeIf { it.isNotBlank() },
                error = entry.arguments?.getString("error")?.takeIf { it.isNotBlank() },
                pending = entry.arguments?.getString("pending")?.takeIf { it.isNotBlank() },
                onSignedIn = { navController.navigate("home") { popUpTo(0) } },
                onBack = { navController.navigate("login") { popUpTo(0) } },
            )
        }
        composable("login") {
            LoginScreen(
                factory = factory,
                onLoginSuccess = { finishAuthentication() },
                onNavigateToRegister = { navController.navigate("register") },
                onBrowseAsGuest = { navController.navigate("home") { popUpTo(0) } },
            )
        }
        composable("register") {
            RegisterScreen(
                factory = factory,
                onRegisterSuccess = { registeringAsMerchant ->
                    finishAuthentication(registeringAsMerchant)
                },
                onNavigateToLogin = { navController.popBackStack() },
            )
        }
        composable("card") {
            CardRoute(rootNavController = navController, container = container)
        }
        composable("home") {
            HomeShell(rootNavController = navController, container = container, tabs = tabs)
        }
        composable("merchant/{merchantId}") { backStackEntry ->
            val merchantId = backStackEntry.arguments?.getString("merchantId").orEmpty()
            MerchantDetailScreen(
                container = container,
                merchantId = merchantId,
                onProductClick = { productId -> navController.navigate("product/$productId") },
                onOfferClick = { offerId -> navController.navigate("merchant/$merchantId/offers/$offerId") },
                onDirections = { m ->
                    // Hand the destination to the map screen, which draws the route in-app.
                    val lat = m.latitude
                    val lng = m.longitude
                    if (lat != null && lng != null) {
                        container.pendingRoute.value = RouteTarget(m.id, m.businessName, lat, lng)
                        navController.popBackStack("home", inclusive = false)
                    }
                },
                onBack = { navController.popBackStack() },
                onLogin = { navController.navigate("login") },
                onBookAppointment = { id -> navController.navigate("doctorAppointments/$id") },
            )
        }
        composable("merchant/{merchantId}/offers") { backStackEntry ->
            val merchantId = backStackEntry.arguments?.getString("merchantId").orEmpty()
            MerchantDetailScreen(
                container = container,
                merchantId = merchantId,
                initialTab = "offers",
                onProductClick = { productId -> navController.navigate("product/$productId") },
                onOfferClick = { offerId -> navController.navigate("merchant/$merchantId/offers/$offerId") },
                onDirections = { m ->
                    val lat = m.latitude
                    val lng = m.longitude
                    if (lat != null && lng != null) {
                        container.pendingRoute.value = RouteTarget(m.id, m.businessName, lat, lng)
                        navController.popBackStack("home", inclusive = false)
                    }
                },
                onBack = { navController.popBackStack() },
                onLogin = { navController.navigate("login") },
                onBookAppointment = { id -> navController.navigate("doctorAppointments/$id") },
            )
        }
        composable("merchant/{merchantId}/offers/{discountId}") { backStackEntry ->
            val merchantId = backStackEntry.arguments?.getString("merchantId").orEmpty()
            OfferDetailScreen(
                container = container,
                merchantId = merchantId,
                offerId = backStackEntry.arguments?.getString("discountId").orEmpty(),
                onBack = { navController.popBackStack() },
                onOpenMerchant = { id -> navController.navigate("merchant/$id") },
            )
        }
        composable("product/{productId}") { backStackEntry ->
            val productId = backStackEntry.arguments?.getString("productId").orEmpty()
            StoreProductScreen(
                container = container,
                productId = productId,
                onBack = { navController.popBackStack() },
                onGoToCart = { openTab(HomeTab.Cart) },
                onOpenProduct = { id -> navController.navigate("product/$id") },
                onOpenMerchant = { id -> navController.navigate("merchant/$id") },
                onLogin = { navController.navigate("login") },
                onBrowse = { openTab(HomeTab.Store) },
            )
        }
        composable("aiPlans") {
            com.dalilacom.app.ui.store.AiPlansScreen(container = container, onBack = { navController.popBackStack() }, onWallet = { navController.navigate("wallet") })
        }
        composable("discountHistory/{mode}") { backStackEntry ->
            com.dalilacom.app.ui.profile.DiscountHistoryScreen(container = container, shop = backStackEntry.arguments?.getString("mode") == "shop", onBack = { navController.popBackStack() })
        }
        composable("marketing") {
            com.dalilacom.app.ui.profile.MarketingScreen(container = container, onBack = { navController.popBackStack() })
        }
        composable("marketingTeam") {
            com.dalilacom.app.ui.merchantmode.MarketingTeamScreen(container = container, onBack = { navController.popBackStack() })
        }
        composable("storePlans") {
            com.dalilacom.app.ui.merchantmode.StorePlansScreen(
                container = container,
                onBack = { navController.popBackStack() },
                onOpenStore = { navController.navigate("merchantMode/shop") { popUpTo("home") } },
            )
        }
        composable("accountingPlans") {
            com.dalilacom.app.ui.accounting.AccountingPlansScreen(container = container, onBack = { navController.popBackStack() }, onPay = { navController.navigate("planPay/$it") })
        }
        composable("hrPlans") {
            com.dalilacom.app.ui.accounting.AccountingPlansScreen(container = container, onBack = { navController.popBackStack() }, service = "HR", hint = com.dalilacom.app.R.string.hr_plan_required, onPay = { navController.navigate("planPay/$it") })
        }
        composable("planPay/{planId}") { entry ->
            com.dalilacom.app.ui.accounting.PlanPayScreen(container = container, planId = entry.arguments?.getString("planId").orEmpty(), onBack = { navController.popBackStack() }, onTopUp = { navController.navigate("wallet") })
        }
        composable("branches") {
            com.dalilacom.app.ui.merchantmode.BranchesScreen(container = container, onBack = { navController.popBackStack() })
        }
        composable("shipping") {
            com.dalilacom.app.ui.merchantmode.ShippingScreen(container = container, onBack = { navController.popBackStack() })
        }
        composable("discounts") {
            DiscountsScreen(factory = ViewModelFactory(container), onBack = { navController.popBackStack() })
        }
        composable("store") {
            StoreScreen(
                container = container,
                onBack = { navController.popBackStack() },
                onOpenProduct = { id -> navController.navigate("product/$id") },
                onOpenCart = { openTab(HomeTab.Cart) },
                onLogin = { navController.navigate("login") },
                onOpenMerchant = { id -> navController.navigate("merchant/$id") },
                onBookAd = { kind -> navController.navigate("adBook?kind=$kind") },
                onStartSelling = { navController.navigate("merchantRegister/store") },
            )
        }
        composable("marketplace") {
            MarketplaceScreen(container = container, onBack = { navController.popBackStack() }, onLogin = { navController.navigate("login") }, onOpenStore = { id -> navController.navigate("marketplaceStore/$id") })
        }
        composable("marketplaceStore/{storeId}") { entry -> MarketplaceStoreScreen(container = container, storeId = entry.arguments?.getString("storeId").orEmpty(), onBack = { navController.popBackStack() }) }
        composable("productWizardAuction") {
            ProductWizardScreen(container = container, startAuction = true, onBack = { navController.popBackStack() }, onManual = { navController.navigate("merchantProduct") }, onOpenProduct = { id -> navController.navigate("product/$id") }, onOpenShipping = { navController.navigate("shipping") }, onOpenAiPlans = { navController.navigate("aiPlans") }, onBackToShop = { navController.popBackStack("merchantMode", inclusive = false) }, onBackToAccount = { navController.popBackStack("home", inclusive = false) })
        }
        composable("productWizard") {
            ProductWizardScreen(container = container, onBack = { navController.popBackStack() }, onManual = { navController.navigate("merchantProduct") }, onOpenProduct = { id -> navController.navigate("product/$id") }, onOpenShipping = { navController.navigate("shipping") }, onOpenAiPlans = { navController.navigate("aiPlans") }, onBackToShop = { navController.popBackStack("merchantMode", inclusive = false) }, onBackToAccount = { navController.popBackStack("home", inclusive = false) })
        }
        composable("adBook?kind={kind}", arguments = listOf(androidx.navigation.navArgument("kind") { defaultValue = "space" })) { entry ->
            AdBookScreen(container = container, kind = entry.arguments?.getString("kind") ?: "space", onBack = { navController.popBackStack() }, onWallet = { navController.navigate("wallet") }, onMyAds = { navController.navigate("myAds") })
        }
        composable("myAds") {
            MyAdsScreen(container = container, onBack = { navController.popBackStack() }, onBook = { navController.navigate("adBook") })
        }
        composable("order/{orderId}") { backStackEntry ->
            val orderId = backStackEntry.arguments?.getString("orderId").orEmpty()
            OrderDetailScreen(
                container = container,
                orderId = orderId,
                onBack = { navController.popBackStack() },
            )
        }
        composable("landmarkClaim/{id}") { backStackEntry ->
            com.dalilacom.app.ui.landmark.LandmarkClaimScreen(
                container = container,
                landmarkId = backStackEntry.arguments?.getString("id").orEmpty(),
                onBack = { navController.popBackStack() },
            )
        }
        composable("merchantRegister") {
            MerchantRegisterScreen(
                factory = factory,
                onRegistered = { navController.popBackStack(); navController.navigate("merchantMode/shop") { launchSingleTop = true } },
                onBack = { navController.popBackStack() },
                onClaimLandmark = { id -> navController.navigate("landmarkClaim/$id") },
            )
        }
        composable("merchantRegister/{mode}") { entry ->
            MerchantRegisterScreen(
                factory = factory,
                onRegistered = { navController.popBackStack(); navController.navigate("merchantMode/shop") { launchSingleTop = true } },
                onBack = { navController.popBackStack() },
                onClaimLandmark = { id -> navController.navigate("landmarkClaim/$id") },
                storeOnly = entry.arguments?.getString("mode") == "store",
            )
        }
        composable("favorites") {
            FavoritesScreen(factory = factory, onBack = { navController.popBackStack() }, onMerchantClick = { id -> navController.navigate("merchant/$id") })
        }
        composable(
            "notifications",
            deepLinks = listOf(navDeepLink { uriPattern = "dalilacom://app/notifications" }),
        ) {
            NotificationsScreen(factory = factory, onBack = { navController.popBackStack() }, onOpen = { navController.navigate(it) })
        }
        composable("pricing") {
            PricingScreen(
                factory = factory,
                isSignedIn = { container.authRepository.hasStoredSession() },
                onLogin = { navController.navigate("login") },
                onBack = { navController.popBackStack() },
            )
        }
        composable("adminReview") {
            ReviewScreen(factory = factory, onBack = { navController.popBackStack() })
        }
        composable("accountSettings") {
            val savedTheme by container.sessionStore.themeFlow.collectAsState(initial = null)
            val dark = when (savedTheme) { "dark" -> true; "light" -> false; else -> false }
            val settingsScope = androidx.compose.runtime.rememberCoroutineScope()
            AccountSettingsScreen(
                factory = factory,
                onBack = { navController.popBackStack() },
                isDark = dark,
                onToggleTheme = { settingsScope.launch { container.sessionStore.saveTheme(if (dark) "light" else "dark") } },
                onSetLanguage = { code -> settingsScope.launch { container.sessionStore.saveLanguage(code) } },
                isShop = isMerchant,
                tipsOn = !container.sessionStore.fabTipsOffFlow.collectAsState(initial = false).value,
                onToggleTips = { on -> settingsScope.launch { container.sessionStore.saveFabTipsOff(!on) } },
            )
        }
        composable("profileEdit") {
            ProfileEditScreen(factory = factory, onBack = { navController.popBackStack() })
        }
        composable("fitnessProfile") {
            com.dalilacom.app.ui.profile.FitnessProfileScreen(container = container, onBack = { navController.popBackStack() })
        }
        composable("fitnessPlans") {
            com.dalilacom.app.ui.profile.FitnessPlansScreen(container = container, onBack = { navController.popBackStack() })
        }
        composable("doctorCare") {
            com.dalilacom.app.ui.profile.DoctorCareScreen(container = container, onBack = { navController.popBackStack() })
        }
        composable("doctorAppointments/{doctorId}") { entry ->
            com.dalilacom.app.ui.profile.DoctorAppointmentsScreen(container, entry.arguments?.getString("doctorId"), onBack = { navController.popBackStack() }, onLogin = { navController.navigate("login") }, onManageHours = { navController.navigate("merchantHours") })
        }
        composable("myAppointments") {
            com.dalilacom.app.ui.profile.DoctorAppointmentsScreen(container, onBack = { navController.popBackStack() }, onLogin = { navController.navigate("login") }, onManageHours = { navController.navigate("merchantHours") })
        }
        composable("merchantProfile") {
            MerchantProfileScreen(factory = factory, onBack = { navController.popBackStack() })
        }
        composable("merchantHours") {
            HoursScreen(factory = factory, onBack = { navController.popBackStack() })
        }
        composable(
            "responder",
            // Three shapes, matching exactly what the server's appDeepLink() can send: a connected
            // Page, a failure, or a session for the in-app picker. Listed separately so a missing
            // query parameter never stops the link from matching.
            deepLinks = listOf(
                navDeepLink { uriPattern = "dalilacom://responder/meta?ok={ok}&connectionId={connectionId}&channel={channel}" },
                navDeepLink { uriPattern = "dalilacom://responder/meta?ok={ok}&channel={channel}" },
                navDeepLink { uriPattern = "dalilacom://responder/meta?ok={ok}&connectionId={connectionId}" },
                navDeepLink { uriPattern = "dalilacom://responder/meta?ok={ok}" },
                navDeepLink { uriPattern = "dalilacom://responder/meta?session={session}" },
            ),
            arguments = listOf(
                navArgument("ok") { type = NavType.StringType; nullable = true; defaultValue = null },
                navArgument("connectionId") { type = NavType.StringType; nullable = true; defaultValue = null },
                navArgument("channel") { type = NavType.StringType; nullable = true; defaultValue = null },
                navArgument("session") { type = NavType.StringType; nullable = true; defaultValue = null },
            ),
        ) { entry ->
            if (com.dalilacom.app.ui.common.ComingSoon.RESPONDER) {
                androidx.compose.foundation.layout.Box(androidx.compose.ui.Modifier.fillMaxSize().padding(24.dp), contentAlignment = androidx.compose.ui.Alignment.Center) {
                    androidx.compose.material3.Text(androidx.compose.ui.res.stringResource(com.dalilacom.app.R.string.soon_responder), textAlign = androidx.compose.ui.text.style.TextAlign.Center)
                }
                return@composable
            }
            // the section is a small site of its own: its home page is always there, and the tool is the other tab
            var signedIn by androidx.compose.runtime.remember { androidx.compose.runtime.mutableStateOf<Boolean?>(null) }
            androidx.compose.runtime.LaunchedEffect(Unit) { signedIn = container.authRepository.hasStoredSession() }
            val hasMetaReturn = entry.arguments?.getString("ok") != null || entry.arguments?.getString("session") != null
            if (signedIn == null) androidx.compose.foundation.layout.Box(androidx.compose.ui.Modifier.fillMaxSize())
            else com.dalilacom.app.ui.common.SectionSite(
                kind = com.dalilacom.app.ui.common.SiteKind.Responder,
                signedIn = signedIn == true,
                onLogin = { navController.navigate("login") },
                onRegister = { navController.navigate("register") },
                onBack = { navController.popBackStack() },
                startOnApp = hasMetaReturn,
                loadCatalog = { container.membershipRepository.getCatalog() },
                appContent = {
                    ResponderScreen(
                        factory = factory,
                        onOpenWallet = { navController.navigate("wallet") },
                        onPayPlan = { navController.navigate("planPay/$it") },
                        metaOk = entry.arguments?.getString("ok")?.let { it == "1" },
                        metaConnectionId = entry.arguments?.getString("connectionId"),
                        metaSessionId = entry.arguments?.getString("session"),
                        linkedYoutube = entry.arguments?.getString("channel") == "youtube",
                    )
                },
            )
        }
        composable("subscriptions") {
            com.dalilacom.app.ui.profile.SubscriptionsScreen(container = container, onBack = { navController.popBackStack() })
        }
        composable("wallet") {
            WalletScreen(factory = factory, onBack = { navController.popBackStack() })
        }
        composable("orders") {
            androidx.compose.foundation.layout.Column {
                com.dalilacom.app.ui.common.AppTextButton(onClick = { navController.popBackStack() }) { androidx.compose.material3.Text(androidx.compose.ui.res.stringResource(com.dalilacom.app.R.string.back)) }
                OrdersScreen(factory = factory, onOrderClick = { id -> navController.navigate("order/$id") }, won = { container.storeRepository.wonAuctions() }, onOpenProduct = { id -> navController.navigate("product/$id") })
            }
        }
        composable("merchantMode") {
            MerchantModeShell(rootNavController = navController, container = container)
        }
        composable("merchantMode/shop") {
            MerchantModeShell(rootNavController = navController, container = container, startOnCatalog = true)
        }
        composable("merchantMode/redeem") {
            MerchantModeShell(rootNavController = navController, container = container, startOnRedeem = true)
        }
        composable(
            "merchantProduct?productId={productId}",
            arguments = listOf(navArgument("productId") { type = NavType.StringType; nullable = true; defaultValue = null }),
        ) { backStackEntry ->
            ProductEditScreen(
                container = container,
                productId = backStackEntry.arguments?.getString("productId"),
                onSaved = { navController.popBackStack() },
                onBack = { navController.popBackStack() },
                onOpenShipping = { navController.navigate("shipping") },
                onOpenAiPlans = { navController.navigate("aiPlans") },
            )
        }
    }
    val tipsOff by container.sessionStore.fabTipsOffFlow.collectAsState(initial = false)
    val tipsScope = androidx.compose.runtime.rememberCoroutineScope()
    FloatingButtons(
        route = currentRoute,
        merchant = false, // the discount button lives in the deals section only (owner, 2026-12-04)
        tipsOff = tipsOff,
        onTipsOff = { tipsScope.launch { container.sessionStore.saveFabTipsOff(true) } },
        onCard = { navController.navigate("card") },
        onAddDiscount = { navController.navigate("discounts") },
        onGiveDiscount = { navController.navigate("merchantMode/redeem") }, // opens on the tab where a member's code is scanned
    )
    }
    if (mainBar) {
        val soonResponder = androidx.compose.ui.res.stringResource(com.dalilacom.app.R.string.soon_responder)
        MainBar(selected = mainBarTab(currentRoute, tabs.current)) { tab ->
            when {
                tab != HomeTab.Responder -> openTab(tab)
                com.dalilacom.app.ui.common.ComingSoon.RESPONDER -> com.dalilacom.app.ui.common.ComingSoon.say(expiredContext, soonResponder)
                currentRoute != "responder" -> { navController.popBackStack("home", inclusive = false); navController.navigate("responder") { launchSingleTop = true } }
            }
        }
    }
    }
}
