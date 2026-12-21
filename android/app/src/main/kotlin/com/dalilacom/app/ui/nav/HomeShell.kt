package com.dalilacom.app.ui.nav

import com.dalilacom.app.ui.common.AppButton
import com.dalilacom.app.ui.common.AppOutlinedButton
import com.dalilacom.app.ui.common.AppTextButton
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ListAlt
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material.icons.filled.CreditCard
import androidx.compose.material.icons.filled.Groups
import androidx.compose.material.icons.filled.LocalOffer
import androidx.compose.material.icons.filled.Map
import androidx.compose.material.icons.filled.Storefront
import androidx.compose.material.icons.filled.Person
import androidx.compose.material.icons.filled.ShoppingCart
import androidx.compose.material3.Button
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import com.dalilacom.app.ui.common.SocialDock
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.ui.res.stringResource
import com.dalilacom.app.R
import com.dalilacom.app.ui.store.StoreScreen
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import com.dalilacom.app.ui.common.FloatingButtons
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.luminance
import kotlinx.coroutines.launch
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.navigation.NavHostController
import com.dalilacom.app.data.AppContainer
import com.dalilacom.app.ui.ViewModelFactory
import com.dalilacom.app.ui.card.CardScreen
import com.dalilacom.app.ui.cart.CartScreen
import com.dalilacom.app.ui.discover.DiscoverScreen
import com.dalilacom.app.ui.discover.DealsScreen
import com.dalilacom.app.data.RouteTarget
import kotlinx.coroutines.flow.MutableStateFlow
import androidx.compose.foundation.clickable
import com.dalilacom.app.ui.orders.OrdersScreen
import com.dalilacom.app.ui.accounting.AccountingScreen
import com.dalilacom.app.ui.profile.ProfileScreen
import com.dalilacom.app.ui.theme.BrandOrange
import com.dalilacom.app.ui.theme.BrandOrangeDeep

@Composable
internal fun HomeShell(rootNavController: NavHostController, container: AppContainer, tabs: MainTabs) {
    // The app opens on the map; an account with an active subscription opens on that service instead (decided once, kept across a language change)
    // (the open tab itself is kept by the navigation, because the bar is on every screen; a tab asked for by hand counts as decided)
    var landingChosen by rememberSaveable { mutableStateOf(tabs.start()) }
    var selectedTab by tabs::current
    var showDealsOnMap by tabs::dealsOnMap
    val isMerchant = container.sessionStore.roleFlow.collectAsState(initial = null).value == "MERCHANT"
    val factory = remember { ViewModelFactory(container) }
    com.dalilacom.app.ui.common.UpdatePrompt(container.storeRepository)
    var isGuest by remember { mutableStateOf(false) }
    // Owner decision 2026-12-21: no content before the city is chosen. Until a saved/account
    // city is confirmed, only the city gate renders. GPS stays on explicit near-me taps only.
    var cityChosen by remember { mutableStateOf(false) }
    // The landing story opens first; the mandatory city gate arms only when content
    // (browse/register or any section tab) is asked for (owner, 2026-12-21).
    var gateArmed by rememberSaveable { mutableStateOf(false) }
    var pendingRegister by rememberSaveable { mutableStateOf(false) }
    LaunchedEffect(selectedTab) { if (selectedTab != HomeTab.Landing) gateArmed = true }
    com.dalilacom.app.ui.common.CityGate(container, signedInKey = isGuest, enabled = gateArmed, onCityChosen = {
        cityChosen = true
        if (pendingRegister) { pendingRegister = false; rootNavController.navigate("register") }
    })
    LaunchedEffect(Unit) {
        isGuest = !container.authRepository.hasStoredSession()
        if (!isGuest) container.profileRepository.me() // fetched ahead, so the profile tab already has the name and photo
    }
    LaunchedEffect(Unit) {
        if (landingChosen) return@LaunchedEffect
        landingChosen = true
        if (!container.authRepository.hasStoredSession()) return@LaunchedEffect
        val firstTab = selectedTab
        when (container.accountingRepository.landingService()) {
            "ACCOUNTING" -> if (selectedTab == firstTab) selectedTab = HomeTab.Accounting
            "HR" -> if (selectedTab == firstTab) selectedTab = HomeTab.Hr
            "MERCHANT_ACCOUNT" -> if (selectedTab == firstTab) selectedTab = HomeTab.Profile
            "MEMBERSHIP" -> if (selectedTab == firstTab) rootNavController.navigate("card")
            "RESPONDER_BASIC", "RESPONDER_MERCHANT", "RESPONDER_CUSTOMER" ->
                if (selectedTab == firstTab && !com.dalilacom.app.ui.common.ComingSoon.RESPONDER) rootNavController.navigate("responder")
        }
    }
    // the deals tab opens with an encouraging message, until the person asks never to see it again
    val tipsOffHome by container.sessionStore.fabTipsOffFlow.collectAsState(initial = false)
    val homeScope = androidx.compose.runtime.rememberCoroutineScope()
    val homeButtons: @Composable androidx.compose.foundation.layout.BoxScope.(androidx.compose.ui.unit.Dp) -> Unit = { bottom ->
        FloatingButtons(
            route = "home", inHome = true, bottomPadding = bottom, merchant = isMerchant && selectedTab == HomeTab.Deals, // the discount button lives in the deals section only (owner, 2026-12-04)
            onCard = { rootNavController.navigate("card") },
            onAddDiscount = { rootNavController.navigate("discounts") },
            onGiveDiscount = { rootNavController.navigate("merchantMode/redeem") },
            tipsOff = tipsOffHome,
            onTipsOff = { homeScope.launch { container.sessionStore.saveFabTipsOff(true) } },
        )
    }
    // every price is shown in the money of the shopper's country
    LaunchedEffect(isGuest, selectedTab) { container.storeRepository.market()?.let { com.dalilacom.app.ui.common.Market.currency = it } }

    // Push notifications: ask Android 13+ for permission once signed in, then tell the server this phone's token.
    val context = androidx.compose.ui.platform.LocalContext.current
    val notificationPermission = androidx.activity.compose.rememberLauncherForActivityResult(androidx.activity.result.contract.ActivityResultContracts.RequestPermission()) { }
    LaunchedEffect(isGuest) {
        if (!container.authRepository.hasStoredSession()) return@LaunchedEffect
        if (android.os.Build.VERSION.SDK_INT >= 33 &&
            androidx.core.content.ContextCompat.checkSelfPermission(context, android.Manifest.permission.POST_NOTIFICATIONS) != android.content.pm.PackageManager.PERMISSION_GRANTED
        ) {
            notificationPermission.launch(android.Manifest.permission.POST_NOTIFICATIONS)
        }
        container.notificationRepository.registerCurrentDevice()
        container.profileRepository.setLanguage(com.dalilacom.app.ui.i18n.AppStrings.language)
    }
    val pendingRoute by container.pendingRoute.collectAsState()
    val scope = androidx.compose.runtime.rememberCoroutineScope()
    val isDark = MaterialTheme.colorScheme.surface.luminance() < 0.5f
    LaunchedEffect(pendingRoute) { if (pendingRoute != null) selectedTab = HomeTab.Discover }

    val goLogin = { rootNavController.navigate("login") }
    val goRegister = { rootNavController.navigate("register") }


    val soonResponder = stringResource(R.string.soon_responder)
    if (!cityChosen && selectedTab != HomeTab.Landing) {
        Surface(Modifier.fillMaxSize(), color = MaterialTheme.colorScheme.background) {}
        return
    }
    Surface(Modifier.fillMaxSize(), color = MaterialTheme.colorScheme.background) {
        Box(Modifier.fillMaxSize()) {
        Column(Modifier.fillMaxSize()) {
            when (selectedTab) {
                HomeTab.Landing -> LandingScreen(
                    onRegister = { if (cityChosen) rootNavController.navigate("register") else { pendingRegister = true; gateArmed = true } },
                    onBrowse = { selectedTab = HomeTab.Discover },
                    isDark = isDark,
                    onToggleTheme = { scope.launch { container.sessionStore.saveTheme(if (isDark) "light" else "dark") } },
                )
                HomeTab.Discover -> DiscoverScreen(
                    factory = factory,
                    isGuest = isGuest,
                    dealsMode = showDealsOnMap,
                    pendingRoute = container.pendingRoute,
                    isDark = isDark,
                    onSetLanguage = { code -> scope.launch { container.sessionStore.saveLanguage(code) } },
                    onToggleTheme = { scope.launch { container.sessionStore.saveTheme(if (isDark) "light" else "dark") } },
                    onLogin = { goLogin() },
                    onMerchantClick = { id -> rootNavController.navigate("merchant/$id") },
                    onOfferClick = { merchantId, offerId -> rootNavController.navigate("merchant/$merchantId/offers/$offerId") },
                    onClaimLandmark = { id -> rootNavController.navigate("landmarkClaim/$id") },
                    floatingButtons = homeButtons,
                )
                HomeTab.Store -> StoreScreen(
                    container = container,
                    onBack = { (context as? android.app.Activity)?.finish() }, // the first page: back leaves the app
                    onOpenProduct = { id -> rootNavController.navigate("product/$id") },
                    onOpenCart = { selectedTab = HomeTab.Cart },
                    onLogin = { goLogin() },
                    onOpenMerchant = { id -> rootNavController.navigate("merchant/$id") },
                    onBookAd = { kind -> rootNavController.navigate("adBook?kind=$kind") },
                    onPromo = { key ->
                        when (key) {
                            "map" -> { showDealsOnMap = false; selectedTab = HomeTab.Discover }
                            "deals" -> selectedTab = HomeTab.Deals
                            "card" -> rootNavController.navigate("card")
                            "accounting" -> selectedTab = HomeTab.Accounting
                            "hr" -> selectedTab = HomeTab.Hr
                            "responder" -> if (com.dalilacom.app.ui.common.ComingSoon.RESPONDER) com.dalilacom.app.ui.common.ComingSoon.say(context, soonResponder) else rootNavController.navigate("responder")
                        }
                    },
                    onStartSelling = { rootNavController.navigate("merchantRegister/store") },
                    onAuctionSale = { rootNavController.navigate("productWizardAuction") },
                    showBack = false,
                )
                HomeTab.Responder -> Unit // never selected: its button opens its own screen
                HomeTab.Deals -> DealsScreen(
                    container = container,
                    onMap = { showDealsOnMap = true; selectedTab = HomeTab.Discover },
                    onMerchant = { id -> rootNavController.navigate("merchant/$id") },
                    onProduct = { id -> rootNavController.navigate("product/$id") },
                    onOffer = { merchantId, offerId -> rootNavController.navigate("merchant/$merchantId/offers/$offerId") },
                )
                HomeTab.Cart ->
                    if (isGuest) AccountPrompt(
                        icon = Icons.Filled.ShoppingCart,
                        title = stringResource(R.string.guest_cart_title),
                        subtitle = stringResource(R.string.guest_cart_sub),
                        perks = listOf(stringResource(R.string.guest_cart_p1), stringResource(R.string.guest_cart_p2)),
                        onLogin = { goLogin() },
                        onRegister = { goRegister() },
                    ) else CartScreen(factory, onCheckoutSuccess = { rootNavController.navigate("orders") }, onBrowse = { selectedTab = HomeTab.Store })
                HomeTab.Hr -> com.dalilacom.app.ui.common.SectionSite(
                    kind = com.dalilacom.app.ui.common.SiteKind.Hr,
                    signedIn = !isGuest,
                    onLogin = { goLogin() },
                    onRegister = { goRegister() },
                    loadCatalog = { container.membershipRepository.getCatalog() },
                    onPickPlan = { rootNavController.navigate("hrPlans") },
                    appContent = { com.dalilacom.app.ui.hr.HrScreen(container) { rootNavController.navigate("hrPlans") } },
                )
                HomeTab.Accounting -> com.dalilacom.app.ui.common.SectionSite(
                    kind = com.dalilacom.app.ui.common.SiteKind.Accounting,
                    signedIn = !isGuest,
                    onLogin = { goLogin() },
                    onRegister = { goRegister() },
                    loadCatalog = { container.membershipRepository.getCatalog() },
                    onPickPlan = { rootNavController.navigate("accountingPlans") },
                    // whoever was invited to work in a shop types the code here, on the section's home page (the same as on the website)
                    homeEnd = if (isGuest) null else ({ openApp -> com.dalilacom.app.ui.accounting.StaffJoinCard(container) { id -> com.dalilacom.app.data.network.ActingBusiness.set(id); openApp() } }),
                    appContent = { AccountingScreen(container) { rootNavController.navigate("accountingPlans") } },
                )
                HomeTab.Profile ->
                    if (isGuest) AccountPrompt(
                        icon = Icons.Filled.Person,
                        title = stringResource(R.string.guest_profile_title),
                        subtitle = stringResource(R.string.guest_profile_sub),
                        perks = listOf(stringResource(R.string.guest_profile_p1), stringResource(R.string.guest_profile_p2), stringResource(R.string.guest_profile_p3)),
                        onLogin = { goLogin() },
                        onRegister = { goRegister() },
                    ) else ProfileScreen(
                        container = container,
                        onLoggedOut = { rootNavController.navigate("home") { popUpTo(0) } },
                        onRegisterMerchant = { rootNavController.navigate("merchantRegister") },
                        onOpenOnlineStore = { rootNavController.navigate("merchantRegister/store") },
                        onOpenMapListing = { rootNavController.navigate("merchantProfile") },
                        onOpenMarketingTeam = { rootNavController.navigate("marketingTeam") },
                        onOpenMerchantMode = { rootNavController.navigate("merchantMode/shop") },
                        onOpenStore = { rootNavController.navigate("storePlans") },
                        onEditProfile = { rootNavController.navigate("profileEdit") },
                        onOpenAccount = { rootNavController.navigate("accountSettings") },
                        onOpenReview = { rootNavController.navigate("adminReview") },
                        onOpenNotifications = { rootNavController.navigate("notifications") },
                        onOpenMyAds = { rootNavController.navigate("myAds") },
                        onOpenWallet = { rootNavController.navigate("wallet") },
                        onOpenSubscriptions = { rootNavController.navigate("subscriptions") },
                        onOpenFavorites = { rootNavController.navigate("favorites") },
                        onOpenOrders = { rootNavController.navigate("orders") },
                        onOpenCart = { selectedTab = HomeTab.Cart },
                        onOpenMarketing = { rootNavController.navigate("marketing") },
                        onOpenHistory = { rootNavController.navigate("discountHistory/mine") },
                        onOpenMarketplace = { rootNavController.navigate("marketplace") },
onOpenDoctorCare = { rootNavController.navigate("doctorCare") },
                        onOpenAppointments = { rootNavController.navigate("myAppointments") },
                        onOpenFitnessProfile = { rootNavController.navigate("fitnessProfile") },
                        onOpenFitnessPlans = { rootNavController.navigate("fitnessPlans") },

                    )
            }
        }
        // the other tabs: the buttons stand in the corner (the map tabs draw theirs above the locate button)
        // the work tools (accounting, HR) are dense forms and lists: the round buttons would sit on top of their fields and buttons, so they are not drawn there
        if (selectedTab != HomeTab.Landing && selectedTab != HomeTab.Discover && selectedTab != HomeTab.Accounting && selectedTab != HomeTab.Hr) homeButtons(this, 16.dp)
        if (selectedTab != HomeTab.Landing) SocialDock() // no side tab over the landing (owner screenshot, 2026-12-21)
        }
    }
}

@Composable
private fun AccountPrompt(
    icon: ImageVector,
    title: String,
    subtitle: String,
    perks: List<String>,
    onLogin: () -> Unit,
    onRegister: () -> Unit,
    extraLabel: String? = null,
    onExtra: () -> Unit = {},
) {
    Column(
        modifier = Modifier.fillMaxSize().padding(28.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.Center,
    ) {
        Box(
            modifier = Modifier.size(84.dp).clip(CircleShape).background(BrandOrangeDeep),
            contentAlignment = Alignment.Center,
        ) { Icon(icon, contentDescription = null, tint = Color.White, modifier = Modifier.size(40.dp)) }
        Spacer(Modifier.height(20.dp))
        Text(title, style = MaterialTheme.typography.headlineSmall)
        Spacer(Modifier.height(8.dp))
        Text(subtitle, style = MaterialTheme.typography.bodyMedium, textAlign = TextAlign.Center, color = MaterialTheme.colorScheme.onSurfaceVariant)
        Spacer(Modifier.height(20.dp))
        perks.forEach { perk ->
            Row(Modifier.fillMaxWidth().padding(vertical = 4.dp), verticalAlignment = Alignment.CenterVertically) {
                Icon(Icons.Filled.CheckCircle, contentDescription = null, tint = MaterialTheme.colorScheme.primary, modifier = Modifier.size(20.dp))
                Spacer(Modifier.width(10.dp))
                Text(perk, style = MaterialTheme.typography.bodyMedium)
            }
        }
        Spacer(Modifier.height(28.dp))
        AppButton(onClick = onLogin, shape = RoundedCornerShape(14.dp), modifier = Modifier.fillMaxWidth()) { Text(stringResource(R.string.guest_login)) }
        Spacer(Modifier.height(10.dp))
        AppOutlinedButton(onClick = onRegister, shape = RoundedCornerShape(14.dp), modifier = Modifier.fillMaxWidth()) { Text(stringResource(R.string.guest_register)) }
        if (extraLabel != null) {
            Spacer(Modifier.height(10.dp))
            AppTextButton(onClick = onExtra, modifier = Modifier.fillMaxWidth()) { Text(extraLabel, fontWeight = androidx.compose.ui.text.font.FontWeight.Bold) }
        }
    }
}

/** The message over the deals tab: the card is free now, so use it and visit the shops with discounts. */
@Composable
private fun DealsIntro(onDismiss: () -> Unit, onNever: () -> Unit) {
    androidx.compose.ui.window.Dialog(
        onDismissRequest = onDismiss,
        properties = androidx.compose.ui.window.DialogProperties(usePlatformDefaultWidth = false, decorFitsSystemWindows = false),
    ) {
        Box(
            Modifier.fillMaxSize().background(Color.Black.copy(alpha = 0.45f)).clickable(indication = null, interactionSource = remember { androidx.compose.foundation.interaction.MutableInteractionSource() }) { onDismiss() },
            contentAlignment = Alignment.Center,
        ) {
            androidx.compose.material3.Surface(
                shape = androidx.compose.foundation.shape.RoundedCornerShape(24.dp),
                color = MaterialTheme.colorScheme.surface.copy(alpha = 0.92f),
                shadowElevation = 12.dp,
                modifier = Modifier.padding(28.dp).fillMaxWidth().clickable(indication = null, interactionSource = remember { androidx.compose.foundation.interaction.MutableInteractionSource() }) { },
            ) {
                Column(Modifier.padding(horizontal = 22.dp, vertical = 24.dp), horizontalAlignment = Alignment.CenterHorizontally) {
                    com.dalilacom.app.ui.common.SymbolIcon("🎁", 28.dp, tint = MaterialTheme.colorScheme.primary)
                    Spacer(Modifier.height(6.dp))
                    // the texts come from the language chosen in the app (a dialog is a window of its own and may not carry it)
                    Text(com.dalilacom.app.ui.i18n.AppStrings.get(R.string.deals_intro_title), style = MaterialTheme.typography.titleLarge, fontWeight = androidx.compose.ui.text.font.FontWeight.ExtraBold, textAlign = androidx.compose.ui.text.style.TextAlign.Center)
                    Spacer(Modifier.height(8.dp))
                    Text(com.dalilacom.app.ui.i18n.AppStrings.get(R.string.deals_intro_text), style = MaterialTheme.typography.bodyMedium, textAlign = androidx.compose.ui.text.style.TextAlign.Center, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    Spacer(Modifier.height(18.dp))
                    com.dalilacom.app.ui.common.AppButton(onClick = onDismiss, modifier = Modifier.fillMaxWidth(), shape = androidx.compose.foundation.shape.RoundedCornerShape(14.dp)) {
                        Text(com.dalilacom.app.ui.i18n.AppStrings.get(R.string.deals_ok), fontWeight = androidx.compose.ui.text.font.FontWeight.ExtraBold)
                    }
                    com.dalilacom.app.ui.common.AppTextButton(onClick = onNever) { Text(com.dalilacom.app.ui.i18n.AppStrings.get(R.string.deals_never), color = MaterialTheme.colorScheme.onSurfaceVariant) }
                }
            }
        }
    }
}

/** The member card as a page of its own: the floating button opens it from any screen. */
@Composable
fun CardRoute(rootNavController: NavHostController, container: AppContainer) {
    val factory = remember { ViewModelFactory(container) }
    var isGuest by remember { mutableStateOf<Boolean?>(null) }
    LaunchedEffect(Unit) { isGuest = !container.authRepository.hasStoredSession() }
    Column(Modifier.fillMaxSize()) {
        com.dalilacom.app.ui.common.AppTextButton(onClick = { rootNavController.popBackStack() }) { Text("\u2039 " + stringResource(R.string.deals_back)) }
        when (isGuest) {
            null -> Unit
            true -> AccountPrompt(
                icon = Icons.Filled.CreditCard,
                title = stringResource(R.string.guest_card_title),
                subtitle = stringResource(R.string.guest_card_sub),
                perks = listOf(stringResource(R.string.guest_card_p1), stringResource(R.string.guest_card_p2), stringResource(R.string.guest_card_p3)),
                onLogin = { rootNavController.navigate("login") },
                onRegister = { rootNavController.navigate("register") },
            )
            false -> CardScreen(factory, onRenew = { rootNavController.navigate("pricing") })
        }
    }
}
