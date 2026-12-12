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
import androidx.compose.foundation.layout.wrapContentWidth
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
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.OutlinedButton
import com.dalilacom.app.ui.common.SocialDock
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.annotation.StringRes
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
import com.dalilacom.app.ui.theme.BrandOrangeDeep
import com.dalilacom.app.ui.theme.BrandOrange
import androidx.compose.material.icons.filled.SmartToy

private enum class HomeTab(@StringRes val labelRes: Int, val icon: ImageVector) {
    /** The online store (open to guests too). */
    Store(R.string.tab_store, Icons.Filled.Storefront),
    Discover(R.string.tab_map, Icons.Filled.Map),
    /** The discount map; the membership card lives behind a button on it. */
    Deals(R.string.tab_deals, Icons.Filled.LocalOffer),
    /** Not a page of this shell: the middle button opens the auto-responder screen. */
    Responder(R.string.tab_responder, Icons.Filled.SmartToy),
    /** Not in the bar any more: the cart is opened from the account page (and from the store's bag). */
    Cart(R.string.tab_cart, Icons.Filled.ShoppingCart),
    /** Human resources lives inside DALILACOM: the home page is always there, the tools are the tabs the account's own records allow. */
    Hr(R.string.tab_hr, Icons.Filled.Groups),
    Accounting(R.string.tab_accounting, Icons.Filled.CreditCard),
    Profile(R.string.tab_account, Icons.Filled.Person),
}


@Composable
fun HomeShell(rootNavController: NavHostController, container: AppContainer) {
    // The app opens on the map; an account with an active subscription opens on that service instead (decided once, kept across a language change)
    var selectedTab by rememberSaveable { mutableStateOf(HomeTab.Discover) }
    var landingChosen by rememberSaveable { mutableStateOf(false) }
    var showDealsOnMap by rememberSaveable { mutableStateOf(false) }
    val isMerchant = container.sessionStore.roleFlow.collectAsState(initial = null).value == "MERCHANT"
    val factory = remember { ViewModelFactory(container) }
    com.dalilacom.app.ui.common.UpdatePrompt(container.storeRepository)
    var isGuest by remember { mutableStateOf(false) }
    com.dalilacom.app.ui.common.LocationPermissionOnLaunch()
    com.dalilacom.app.ui.common.CityGate(container, signedInKey = isGuest)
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
    Scaffold(
        bottomBar = {
            NavigationBar(containerColor = MaterialTheme.colorScheme.surface, tonalElevation = 8.dp) {
                HomeTab.values().filter { it != HomeTab.Cart }.forEach { tab ->
                    if (tab == HomeTab.Responder) {
                        // The one button that stands out: a red disc, opening the auto-responder (guests sign in first).
                        NavigationBarItem(
                            selected = false,
                            onClick = { if (com.dalilacom.app.ui.common.ComingSoon.RESPONDER) com.dalilacom.app.ui.common.ComingSoon.say(context, soonResponder) else rootNavController.navigate("responder") }, // guests see the section's intro page first, with a sign-in button
                            icon = {
                                Box(
                                    modifier = Modifier.size(44.dp).clip(CircleShape).background(BrandOrangeDeep),
                                    contentAlignment = Alignment.Center,
                                ) { Icon(tab.icon, contentDescription = stringResource(tab.labelRes), tint = Color.White) }
                            },
                            // two words may take two lines, but a single word (English "Responder") must never be cut in the middle
                            label = { val text = stringResource(tab.labelRes); Text(text, style = MaterialTheme.typography.labelSmall, color = BrandOrange, fontSize = 10.sp, lineHeight = 12.sp, maxLines = 2, softWrap = text.contains(' '), textAlign = androidx.compose.ui.text.style.TextAlign.Center, modifier = Modifier.wrapContentWidth(unbounded = true)) },
                        )
                    } else {
                        NavigationBarItem(
                            selected = selectedTab == tab || (tab == HomeTab.Profile && selectedTab == HomeTab.Cart),
                            onClick = {
                                if (tab == HomeTab.Discover) showDealsOnMap = false
                                selectedTab = tab
                            },
                            icon = { Icon(tab.icon, contentDescription = stringResource(tab.labelRes)) },
                            // one word per button on one line, even if it is wider than its slot (the middle button's two words may take two lines)
                            label = { Text(stringResource(tab.labelRes), style = MaterialTheme.typography.labelSmall, fontSize = 10.sp, lineHeight = 12.sp, maxLines = 1, softWrap = false, textAlign = androidx.compose.ui.text.style.TextAlign.Center, modifier = Modifier.wrapContentWidth(unbounded = true)) },
                        )
                    }
                }
            }
        },
    ) { padding ->
        Box(Modifier.padding(padding).fillMaxSize()) {
        Column(Modifier.fillMaxSize()) {
            when (selectedTab) {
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
        if (selectedTab != HomeTab.Discover && selectedTab != HomeTab.Accounting && selectedTab != HomeTab.Hr) homeButtons(this, 16.dp)
        SocialDock()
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
