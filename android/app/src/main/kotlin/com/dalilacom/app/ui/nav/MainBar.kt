package com.dalilacom.app.ui.nav

import androidx.annotation.StringRes
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Calculate
import androidx.compose.material.icons.filled.Home
import androidx.compose.material.icons.filled.Groups
import androidx.compose.material.icons.filled.LocalOffer
import androidx.compose.material.icons.filled.Map
import androidx.compose.material.icons.filled.Person
import androidx.compose.material.icons.filled.ShoppingCart
import androidx.compose.material.icons.filled.SmartToy
import androidx.compose.material.icons.filled.Storefront
import androidx.compose.material.icons.outlined.Calculate
import androidx.compose.material.icons.outlined.Home
import androidx.compose.material.icons.outlined.Groups
import androidx.compose.material.icons.outlined.LocalOffer
import androidx.compose.material.icons.outlined.Map
import androidx.compose.material.icons.outlined.Person
import androidx.compose.material.icons.outlined.ShoppingCart
import androidx.compose.material.icons.outlined.SmartToy
import androidx.compose.material.icons.outlined.Storefront
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.Saver
import androidx.compose.runtime.setValue
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.res.stringResource
import com.dalilacom.app.R
import com.dalilacom.app.ui.common.GlassTab
import com.dalilacom.app.ui.common.GlassTabBar

/** Owner decision 2026-12-21: the «الرئيسية» landing is hidden until it is ready;
 * its code stays dormant to return later as a sub-section. Flip to true to show it again. */
internal const val LANDING_VISIBLE = false

internal enum class HomeTab(@StringRes val labelRes: Int, val icon: ImageVector, val openIcon: ImageVector) {
    /** The main landing story: what Dalilacom is, before any section (owner, 2026-12-21). */
    Landing(R.string.tab_home, Icons.Outlined.Home, Icons.Filled.Home),
    /** The online store (open to guests too). */
    Store(R.string.tab_store, Icons.Outlined.Storefront, Icons.Filled.Storefront),
    Discover(R.string.tab_map, Icons.Outlined.Map, Icons.Filled.Map),
    /** The discount map; the membership card lives behind a button on it. */
    Deals(R.string.tab_deals, Icons.Outlined.LocalOffer, Icons.Filled.LocalOffer),
    /** Not a page of the home shell: the middle button opens the auto-responder screen. */
    Responder(R.string.tab_responder, Icons.Outlined.SmartToy, Icons.Filled.SmartToy),
    /** Not in the bar any more: the cart is opened from the account page (and from the store's bag). */
    Cart(R.string.tab_cart, Icons.Outlined.ShoppingCart, Icons.Filled.ShoppingCart),
    /** Human resources lives inside DALILACOM: the home page is always there, the tools are the tabs the account's own records allow. */
    Hr(R.string.tab_hr, Icons.Outlined.Groups, Icons.Filled.Groups),
    Accounting(R.string.tab_accounting, Icons.Outlined.Calculate, Icons.Filled.Calculate),
    Profile(R.string.tab_account, Icons.Outlined.Person, Icons.Filled.Person),
}

/** Which page of the home shell is open. It lives above the shell, because the bar stays in sight on every other screen too. */
internal class MainTabs(start: HomeTab = HomeTab.Discover) {
    var current by mutableStateOf(start)

    /** The map is showing the discounts (asked for from the deals page), not all the shops. */
    var dealsOnMap by mutableStateOf(false)

    /** A tab asked for while the home shell was not open yet. */
    private var wanted: HomeTab? = null

    fun openWhenHome(tab: HomeTab) { wanted = tab }

    /** A new home shell opens on the map, or on the tab that was asked for; true when one was. */
    fun start(): Boolean {
        val asked = wanted
        wanted = null
        current = (asked ?: HomeTab.Discover).let { if (it == HomeTab.Landing && !LANDING_VISIBLE) HomeTab.Discover else it }
        dealsOnMap = false
        return asked != null
    }

    companion object {
        val Saver: Saver<MainTabs, String> = Saver({ it.current.name }, { MainTabs(HomeTab.valueOf(it)) })
    }
}

/** The shop's own dashboard has its own bar in the same place, and the two start-up screens have nothing to leave to. */
internal fun showMainBar(route: String?): Boolean = route != null && listOf("splash", "socialReturn", "merchantMode").none { route.startsWith(it) }

/** The button that stands for the open screen (the same rule as `mainNavActiveTab` on the website); none when no section owns it. */
internal fun mainBarTab(route: String?, home: HomeTab): HomeTab? = when {
    route == null -> null
    route == "home" -> if (home == HomeTab.Cart) HomeTab.Profile else home
    route == "responder" -> HomeTab.Responder
    route == "accountingPlans" -> HomeTab.Accounting
    route == "hrPlans" -> HomeTab.Hr
    listOf("store", "marketplace", "product/", "merchant/").any { route.startsWith(it) } && route != "storePlans" -> HomeTab.Store
    listOf("accountSettings", "profileEdit", "wallet", "favorites", "order", "subscriptions", "notifications").any { route.startsWith(it) } -> HomeTab.Profile
    else -> null
}

/** The main bar: Store, Map, Deals, the auto-responder, HR, Accounting, Account. The same on every screen, like the website. */
@Composable
internal fun MainBar(selected: HomeTab?, onTab: (HomeTab) -> Unit) {
    val shown = HomeTab.values().filter { it != HomeTab.Cart && (LANDING_VISIBLE || it != HomeTab.Landing) }
    GlassTabBar(
        tabs = shown.map { GlassTab(stringResource(it.labelRes), it.icon, it.openIcon, strong = it == HomeTab.Responder) },
        selected = shown.indexOf(selected),
        onTab = { onTab(shown[it]) },
    )
}
