package com.dalilacom.app.ui.nav

import androidx.annotation.StringRes
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.wrapContentWidth
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.CreditCard
import androidx.compose.material.icons.filled.Groups
import androidx.compose.material.icons.filled.LocalOffer
import androidx.compose.material.icons.filled.Map
import androidx.compose.material.icons.filled.Person
import androidx.compose.material.icons.filled.ShoppingCart
import androidx.compose.material.icons.filled.SmartToy
import androidx.compose.material.icons.filled.Storefront
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.NavigationBarItemDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.Saver
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.dalilacom.app.R
import com.dalilacom.app.ui.theme.BrandOrange
import com.dalilacom.app.ui.theme.BrandOrangeDeep

internal enum class HomeTab(@StringRes val labelRes: Int, val icon: ImageVector) {
    /** The online store (open to guests too). */
    Store(R.string.tab_store, Icons.Filled.Storefront),
    Discover(R.string.tab_map, Icons.Filled.Map),
    /** The discount map; the membership card lives behind a button on it. */
    Deals(R.string.tab_deals, Icons.Filled.LocalOffer),
    /** Not a page of the home shell: the middle button opens the auto-responder screen. */
    Responder(R.string.tab_responder, Icons.Filled.SmartToy),
    /** Not in the bar any more: the cart is opened from the account page (and from the store's bag). */
    Cart(R.string.tab_cart, Icons.Filled.ShoppingCart),
    /** Human resources lives inside DALILACOM: the home page is always there, the tools are the tabs the account's own records allow. */
    Hr(R.string.tab_hr, Icons.Filled.Groups),
    Accounting(R.string.tab_accounting, Icons.Filled.CreditCard),
    Profile(R.string.tab_account, Icons.Filled.Person),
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
        current = asked ?: HomeTab.Discover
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
    NavigationBar(containerColor = MaterialTheme.colorScheme.surface, tonalElevation = 8.dp) {
        HomeTab.values().filter { it != HomeTab.Cart }.forEach { tab ->
            if (tab == HomeTab.Responder) {
                // The one button that stands out: a coloured disc, opening the auto-responder (guests see its intro page first).
                NavigationBarItem(
                    selected = false,
                    onClick = { onTab(tab) },
                    icon = {
                        Box(
                            modifier = Modifier.size(44.dp).clip(CircleShape).background(BrandOrangeDeep),
                            contentAlignment = Alignment.Center,
                        ) { Icon(tab.icon, contentDescription = stringResource(tab.labelRes), tint = Color.White) }
                    },
                    // two words may take two lines, but a single word (English "Responder") must never be cut in the middle
                    label = { val text = stringResource(tab.labelRes); Text(text, style = MaterialTheme.typography.labelSmall, color = BrandOrange, fontSize = 10.sp, lineHeight = 12.sp, letterSpacing = 0.sp, maxLines = 2, softWrap = text.contains(' '), textAlign = TextAlign.Center, modifier = Modifier.wrapContentWidth(unbounded = true)) },
                )
            } else {
                NavigationBarItem(
                    selected = selected == tab,
                    onClick = { onTab(tab) },
                    // Material's own mark behind the open page is wider than a seventh of a phone and was cut at the screen's edge: this one fits
                    icon = {
                        Box(
                            modifier = Modifier.size(width = 46.dp, height = 30.dp).clip(CircleShape).background(if (selected == tab) MaterialTheme.colorScheme.secondaryContainer else Color.Transparent),
                            contentAlignment = Alignment.Center,
                        ) { Icon(tab.icon, contentDescription = stringResource(tab.labelRes)) }
                    },
                    colors = NavigationBarItemDefaults.colors(indicatorColor = Color.Transparent),
                    // one word per button on one line, even if it is wider than its slot (the middle button's two words may take two lines)
                    label = { Text(stringResource(tab.labelRes), style = MaterialTheme.typography.labelSmall, fontSize = 10.sp, lineHeight = 12.sp, letterSpacing = 0.sp, maxLines = 1, softWrap = false, textAlign = TextAlign.Center, modifier = Modifier.wrapContentWidth(unbounded = true)) },
                )
            }
        }
    }
}
