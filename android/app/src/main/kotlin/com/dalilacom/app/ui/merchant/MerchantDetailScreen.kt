package com.dalilacom.app.ui.merchant

import com.dalilacom.app.ui.common.AppButton
import com.dalilacom.app.ui.common.AppOutlinedButton
import android.content.Context
import com.dalilacom.app.ui.store.StoreProductGrid
import androidx.compose.ui.unit.sp
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.draw.clip
import androidx.compose.runtime.setValue
import androidx.compose.runtime.remember
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.IconButton
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.DropdownMenu
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.background
import android.content.Intent
import android.net.Uri
import android.widget.Toast
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.clickable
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
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Call
import androidx.compose.material.icons.filled.Chat
import androidx.compose.material.icons.filled.Directions
import androidx.compose.material.icons.filled.Favorite
import androidx.compose.material.icons.filled.FavoriteBorder
import androidx.compose.material.icons.filled.Share
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.Button
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.lifecycle.viewmodel.initializer
import androidx.lifecycle.viewmodel.viewModelFactory
import androidx.compose.ui.res.stringResource
import kotlinx.coroutines.launch
import com.dalilacom.app.R
import com.dalilacom.app.data.AppContainer
import com.dalilacom.app.ui.i18n.AppStrings
import com.dalilacom.app.data.network.MerchantDto
import com.dalilacom.app.data.network.ProductDto
import com.dalilacom.app.ui.common.Avatar
import com.dalilacom.app.ui.common.DAY_LABEL
import com.dalilacom.app.ui.common.DAY_ORDER
import com.dalilacom.app.ui.common.OpenBadge
import com.dalilacom.app.ui.common.formatCents
import com.dalilacom.app.ui.common.formatClock
import java.time.DayOfWeek
import java.time.ZoneId
import java.time.ZonedDateTime

// share links: com.dalilacom.app.ui.common.DeepLinks (merchant / offer / product)

@Composable
fun MerchantDetailScreen(
    container: AppContainer,
    merchantId: String,
    initialTab: String = "home",
    targetDiscountId: String? = null,
    onProductClick: (String) -> Unit,
    onOfferClick: (String) -> Unit = {},
    onDirections: (MerchantDto) -> Unit,
    onBack: () -> Unit,
    onLogin: () -> Unit = {},
    onBookAppointment: (String) -> Unit = {},
) {
    val viewModel: MerchantDetailViewModel = viewModel(
        factory = viewModelFactory {
            initializer {
                MerchantDetailViewModel(container.discoverRepository, container.storeRepository, container.cartRepository, container.authRepository, container.reviewsRepository, container.placesRepository, merchantId, initialTab)
            }
        },
    )
    val state by viewModel.uiState.collectAsState()
    val context = LocalContext.current
    val role by container.sessionStore.roleFlow.collectAsState(initial = null)
    val scope = rememberCoroutineScope()
    var requestedFitnessOffers by remember { mutableStateOf<Map<String, String>>(emptyMap()) }

    LaunchedEffect(state.merchant?.id, role) {
        if (role == "CUSTOMER" && state.merchant?.isFitnessProvider == true) {
            container.fitnessPlansRepository.myEnrollments().onSuccess { items ->
                requestedFitnessOffers = items.filter { it.status == "REQUESTED" || it.status == "ACCEPTED" }.mapNotNull { item -> item.offer?.id?.let { it to item.status } }.toMap()
            }
        }
    }

    LaunchedEffect(state.message) {
        state.message?.let {
            Toast.makeText(context, it, Toast.LENGTH_SHORT).show()
            viewModel.clearMessage()
        }
    }
    state.reviewTarget?.let { target -> com.dalilacom.app.ui.common.ReviewDialog(target, state.reviewBusy, state.reviewError, viewModel::sendReview, viewModel::closeReview) }
    LaunchedEffect(state.needLogin) {
        if (state.needLogin) {
            Toast.makeText(context, context.getString(R.string.rv_need_account_follow), Toast.LENGTH_SHORT).show()
            viewModel.consumeNeedLogin()
            onLogin()
        }
    }

    val page = if (com.dalilacom.app.ui.theme.LocalDarkTheme.current) Color(0xFF0E0E10) else Color(0xFFF9F0E7)
    Column(modifier = Modifier.fillMaxSize().background(page)) {
        // the black top, like the store's
        Row(Modifier.fillMaxWidth().background(androidx.compose.ui.graphics.Brush.radialGradient(listOf(Color(0xFFC4552B), Color(0xFF1C1C20)), radius = 900f)).padding(horizontal = 4.dp, vertical = 8.dp), verticalAlignment = Alignment.CenterVertically) {
            IconButton(onClick = onBack) { Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = null, tint = Color.White) }
            Text(state.merchant?.businessName ?: stringResource(R.string.tab_store), color = Color.White, fontWeight = FontWeight.Black, fontSize = 17.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
        }

        when {
            state.isLoading -> Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) { CircularProgressIndicator() }
            // a shop that is not there: a calm message with the way out, not a bare red line
            state.error != null -> Column(Modifier.fillMaxWidth().padding(24.dp), horizontalAlignment = Alignment.CenterHorizontally) {
                com.dalilacom.app.ui.common.EmptyHint("🏪", state.error!!)
                Text(stringResource(R.string.place_not_found_hint), color = MaterialTheme.colorScheme.onSurfaceVariant, fontSize = 13.sp, textAlign = androidx.compose.ui.text.style.TextAlign.Center)
                Spacer(Modifier.height(14.dp))
                com.dalilacom.app.ui.common.AppButton(onClick = onBack) { Text(stringResource(R.string.place_go_back)) }
            }
            else -> {
                val merchant = state.merchant!!
                val products = state.products
                val votes = merchant.ratingCount // the shop's own rating, from the people it delivered to
                val avg = merchant.rating
                val sold = products.sumOf { it.soldCount }
                val sorted = when (state.sort) {
                    "rating" -> products.sortedByDescending { it.rating }
                    "price_asc" -> products.sortedBy { it.priceCents }
                    "price_desc" -> products.sortedByDescending { it.priceCents }
                    else -> products.sortedByDescending { it.soldCount }
                }
                LazyColumn(contentPadding = androidx.compose.foundation.layout.PaddingValues(bottom = 24.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    // the cover: logo, name, figures and the follow button
                    item {
                        Box(
                            Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 0.dp).clip(RoundedCornerShape(24.dp))
                                .background(androidx.compose.ui.graphics.Brush.radialGradient(listOf(Color(0xFFF48050), Color(0xFF1C1C20)), radius = 1100f)) // dark cover, orange glow — same identity for every shop
                                .padding(18.dp),
                        ) {
                            Column {
                                Row(verticalAlignment = Alignment.CenterVertically) {
                                    Avatar(merchant.businessName, size = 68.dp, imageUrl = merchant.avatarUrl)
                                    Spacer(Modifier.width(12.dp))
                                    Column(Modifier.weight(1f)) {
                                        Row(verticalAlignment = Alignment.CenterVertically) {
                                            Text(merchant.fitnessProfile?.displayName?.takeIf { merchant.isFitnessProvider && it.isNotBlank() } ?: merchant.businessName, color = Color.White, fontWeight = FontWeight.ExtraBold, fontSize = 20.sp, maxLines = 2, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f, fill = false))
                                            Spacer(Modifier.width(6.dp))
                                            Box(Modifier.size(18.dp).clip(CircleShape).background(Color.White), contentAlignment = Alignment.Center) { Text("✓", color = Color(0xFFC4552B), fontSize = 11.sp, fontWeight = FontWeight.ExtraBold) }
                                        }
                                        val sub = listOfNotNull(merchant.category?.name, merchant.distanceKm?.let { "%.1f ".format(java.util.Locale.US, it) + AppStrings.get(R.string.unit_km_short) }).joinToString(" · ")
                                        if (sub.isNotBlank()) Text(sub, color = Color.White, fontSize = 13.sp)
                                    }
                                }
                                Spacer(Modifier.height(10.dp))
                                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(14.dp)) {
                                    if (avg > 0) Text("★ %.1f (%d)".format(java.util.Locale.US, avg, votes), color = Color(0xFFFFF3CF), fontWeight = FontWeight.Bold, fontSize = 12.5.sp)
                                    if (state.followers > 0) Text("${state.followers} " + stringResource(R.string.shop_followers), color = Color.White, fontSize = 12.5.sp, fontWeight = FontWeight.Bold)
                                    if (products.isNotEmpty()) Text("${products.size} " + stringResource(R.string.shop_products), color = Color.White, fontSize = 12.5.sp)
                                    if (sold > 0) Text(stringResource(R.string.store_sold_short, if (sold >= 1000) "%.1fk+".format(java.util.Locale.US, sold / 1000.0) else sold.toString()), color = Color.White, fontSize = 12.5.sp)
                                    Spacer(Modifier.weight(1f))
                                    Surface(
                                        onClick = viewModel::toggleSaved,
                                        shape = RoundedCornerShape(4.dp),
                                        color = if (state.saved) Color.White else Color.Transparent,
                                        contentColor = if (state.saved) Color(0xFF111111) else Color.White,
                                        border = BorderStroke(1.5.dp, Color.White),
                                    ) {
                                        Text((if (state.saved) "✓ " + stringResource(R.string.place_saved) else "+ " + stringResource(R.string.shop_follow)), fontWeight = FontWeight.ExtraBold, fontSize = 13.sp, modifier = Modifier.padding(horizontal = 16.dp, vertical = 7.dp))
                                    }
                                }
                                Spacer(Modifier.height(6.dp))
                                OpenBadge(merchant.openStatus)
                                merchant.address?.takeIf { it.isNotBlank() }?.let {
                                    Spacer(Modifier.height(6.dp))
                                    Text(it, color = Color.White.copy(alpha = 0.88f), fontSize = 13.sp, maxLines = 2, overflow = TextOverflow.Ellipsis)
                                }
                            }
                        }
                    }
                    // hero offer: the shop's strongest running offer, above the fold, opens its detail page
                    merchant.discounts.maxByOrNull { it.percent }?.let { hero ->
                        item {
                            Surface(
                                shape = RoundedCornerShape(20.dp),
                                color = Color(0xFFF48050),
                                shadowElevation = 8.dp,
                                modifier = Modifier.fillMaxWidth().padding(horizontal = 12.dp).clickable { onOfferClick(hero.id) },
                            ) {
                                Row(Modifier.padding(16.dp), verticalAlignment = Alignment.CenterVertically) {
                                    Column(Modifier.weight(1f)) {
                                        Text(hero.title, color = Color(0xFF1C1C20), fontWeight = FontWeight.Black, fontSize = 17.sp, maxLines = 2, overflow = TextOverflow.Ellipsis)
                                        hero.endDate?.let { Text(stringResource(R.string.disc_until, it.take(10)), color = Color(0xFF1C1C20).copy(alpha = 0.75f), fontSize = 13.sp, fontWeight = FontWeight.Bold) }
                                        Text(stringResource(R.string.offer_details) + " ›", color = Color(0xFF1C1C20), fontSize = 13.sp, fontWeight = FontWeight.ExtraBold)
                                    }
                                    Text("-${hero.percent}%", color = Color(0xFF1C1C20), fontWeight = FontWeight.Black, fontSize = 30.sp)
                                }
                            }
                        }
                    }
                    item {
                        Surface(shape = RoundedCornerShape(20.dp), color = MaterialTheme.colorScheme.surface, shadowElevation = 4.dp, modifier = Modifier.fillMaxWidth().padding(horizontal = 12.dp)) {
                            Box(Modifier.padding(10.dp)) { ActionRow(context, merchant, onDirections) }
                        }
                    }
                    if (shownSocial(merchant.socialLinks).isNotEmpty()) item { ShopSocialRow(merchant.socialLinks, Modifier.padding(horizontal = 10.dp)) }
                    if (merchant.appointmentBookingEnabled) item {
                        AppButton(onClick = { onBookAppointment(merchant.id) }, modifier = Modifier.fillMaxWidth().padding(horizontal = 10.dp)) {
                            Text(stringResource(R.string.appointment_book))
                        }
                    }
                    // tabs
                    item {
                        Row(Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()).background(Color(0xFF1C1C20)).padding(horizontal = 16.dp), horizontalArrangement = Arrangement.spacedBy(22.dp)) {
                            listOf("home" to R.string.shop_tab_home, "all" to R.string.shop_tab_all, "offers" to R.string.shop_tab_offers, "reviews" to R.string.rv_title, "about" to R.string.shop_tab_about).filter { (id, _) -> id == "home" || id == "about" || (id == "all" && products.isNotEmpty()) || (id == "offers" && merchant.discounts.isNotEmpty()) || (id == "reviews" && votes > 0) }.forEach { (id, label) ->
                                // the underline is as wide as the word (IntrinsicSize.Max): without it the first tab took the whole row and squeezed the others into a tall black column of letters
                                Column(Modifier.width(androidx.compose.foundation.layout.IntrinsicSize.Max).clickable { viewModel.setTab(id) }.padding(top = 12.dp)) {
                                    Text(stringResource(label), color = if (state.tab == id) Color.White else Color.White.copy(alpha = 0.75f), fontWeight = if (state.tab == id) FontWeight.ExtraBold else FontWeight.SemiBold, fontSize = 14.sp)
                                    Spacer(Modifier.height(9.dp))
                                    Box(Modifier.height(2.dp).fillMaxWidth().background(if (state.tab == id) Color.White else Color.Transparent))
                                }
                            }
                        }
                    }
                    when (state.tab) {
                        "reviews" -> item {
                            ShopCard {
                                state.reviews?.let { rv ->
                                    com.dalilacom.app.ui.common.ReviewSummaryView(rv.summary)
                                    com.dalilacom.app.ui.common.ReviewActionView(rv.canReview, rv.mine != null) { viewModel.openReview(merchant.businessName) }
                                    com.dalilacom.app.ui.common.ReviewListView(rv.items)
                                }
                            }
                        }
                        "about" -> item {
                            ShopCard {
                                merchant.fitnessProfile?.let { fp ->
                                    SectionTitle(stringResource(R.string.fitness_profile))
                                    if (fp.displayName != null && fp.displayName != merchant.businessName) Text(merchant.businessName, style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                                    fp.headline?.takeIf { it.isNotBlank() }?.let { Text(it, style = MaterialTheme.typography.bodyMedium) }
                                    fp.yearsExperience?.let { Text(stringResource(R.string.fitness_years_value, it), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant) }
                                    if (fp.specialties.isNotEmpty()) { SectionTitle(stringResource(R.string.fitness_specialties)); Text(fp.specialties.joinToString(" · "), style = MaterialTheme.typography.bodyMedium) }
                                    if (fp.achievements.isNotEmpty()) { SectionTitle(stringResource(R.string.fitness_achievements)); fp.achievements.forEach { Text("$it", style = MaterialTheme.typography.bodyMedium, modifier = Modifier.padding(bottom = 4.dp)) } }
                                    if (fp.certifications.isNotEmpty()) {
                                        SectionTitle(stringResource(R.string.fitness_certifications))
                                        fp.certifications.forEach { Text("$it", style = MaterialTheme.typography.bodyMedium, modifier = Modifier.padding(bottom = 4.dp)) }
                                        Text(stringResource(R.string.fitness_unverified), style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                                    }
                                    fp.certificationPhotoIds.forEach { photoId ->
                                        coil.compose.AsyncImage(model = com.dalilacom.app.data.network.absoluteUrl("/store/photos/" + photoId), contentDescription = stringResource(R.string.fit_auto_fd107e2a), contentScale = androidx.compose.ui.layout.ContentScale.Crop, modifier = Modifier.fillMaxWidth().height(190.dp).clip(RoundedCornerShape(12.dp)).padding(vertical = 5.dp))
                                    }
                                    if (fp.certificationPhotoIds.isNotEmpty()) Text(stringResource(R.string.fitness_unverified), style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                                    HorizontalDivider(Modifier.padding(vertical = 10.dp))
                                    val paymentMethods = listOf(stringResource(R.string.fit_auto_31d9b741) to fp.syriatelCash, stringResource(R.string.fit_auto_d79941c7) to fp.mtnCash, stringResource(R.string.fit_auto_098683e9) to fp.shamCash).filter { !it.second.isNullOrBlank() }
                                    if (paymentMethods.isNotEmpty()) {
                                        SectionTitle(stringResource(R.string.fit_auto_13595e7a))
                                        Text(stringResource(R.string.fit_auto_5b0421bf), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                                        fp.paymentAccountName?.takeIf { it.isNotBlank() }?.let { Text(stringResource(R.string.fit_auto_7a73da43, it), style = MaterialTheme.typography.bodySmall) }
                                        paymentMethods.forEach { (label, account) -> Text("$label: $account", style = MaterialTheme.typography.bodyMedium) }
                                    }
                                }
                                if (merchant.isFitnessProvider && merchant.fitnessOffers.isNotEmpty()) {
                                    SectionTitle(stringResource(R.string.fit_auto_27503bf2))
                                    merchant.fitnessOffers.forEach { offer ->
                                        Text(offer.title, style = MaterialTheme.typography.titleSmall)
                                        Text(offer.durationMonths.toString() + stringResource(R.string.fit_auto_4a0b14c3) + String.format("%,.2f", offer.priceCents / 100.0) + " " + offer.currency, style = MaterialTheme.typography.bodyMedium)
                                        offer.description?.takeIf { it.isNotBlank() }?.let { Text(it, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant) }
                                        if (role == "CUSTOMER") {
                                            AppButton(enabled = requestedFitnessOffers[offer.id].isNullOrBlank(), onClick = {
                                                scope.launch {
                                                    container.fitnessPlansRepository.requestEnrollment(offer.id).onSuccess {
                                                        requestedFitnessOffers = requestedFitnessOffers + (offer.id to "REQUESTED")
                                                        Toast.makeText(context, context.getString(R.string.fit_auto_8e0d8542), Toast.LENGTH_SHORT).show()
                                                    }.onFailure { Toast.makeText(context, it.message ?: context.getString(R.string.fit_auto_aa2fb742), Toast.LENGTH_LONG).show() }
                                                }
                                            }) { Text(when (requestedFitnessOffers[offer.id]) { "REQUESTED" -> stringResource(R.string.fit_auto_0c38fd67); "ACCEPTED" -> stringResource(R.string.fit_auto_19837e3e); else -> stringResource(R.string.fit_auto_58d8f68d) }) }
                                        } else if (role == null) {
                                            AppOutlinedButton(onClick = onLogin) { Text(stringResource(R.string.fit_auto_1eaa192f)) }
                                        }
                                        Spacer(Modifier.height(8.dp))
                                    }
                                    Text(stringResource(R.string.fit_auto_514b56ff), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                                    HorizontalDivider(Modifier.padding(vertical = 10.dp))
                                }
                                if (merchant.isFitnessProvider && merchant.discounts.isNotEmpty()) {
                                    SectionTitle(stringResource(R.string.fitness_current_offers))
                                    merchant.discounts.forEach { offer ->
                                        Text("${offer.percent}% · ${offer.title}", style = MaterialTheme.typography.titleSmall)
                                        offer.description?.takeIf { it.isNotBlank() }?.let { Text(it, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant) }
                                        Spacer(Modifier.height(8.dp))
                                    }
                                    HorizontalDivider(Modifier.padding(vertical = 10.dp))
                                }
                                merchant.bio?.takeIf { it.isNotBlank() }?.let { Text(it, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant); Spacer(Modifier.height(10.dp)) }
                                merchant.address?.let { Text("$it", style = MaterialTheme.typography.bodyMedium) }
                                merchant.phone?.takeIf { it.isNotBlank() }?.let { Spacer(Modifier.height(6.dp)); Text("$it", style = MaterialTheme.typography.bodyMedium) }
                                if (merchant.branches.isNotEmpty()) {
                                    SectionTitle(stringResource(R.string.br_shop_branches, merchant.branches.size + (if (merchant.latitude != null) 1 else 0)))
                                    merchant.branches.forEach { b ->
                                        val where = listOfNotNull(b.city, b.address).filter { it.isNotBlank() }.joinToString(" - ")
                                        Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.padding(bottom = 6.dp)) {
                                            Column(Modifier.weight(1f)) {
                                                Text(b.name, style = MaterialTheme.typography.bodyMedium, fontWeight = FontWeight.Bold)
                                                if (where.isNotBlank()) Text(where, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                                                b.phone?.takeIf { it.isNotBlank() }?.let { Text("$it", style = MaterialTheme.typography.bodySmall) }
                                            }
                                            val ctx = androidx.compose.ui.platform.LocalContext.current
                                            AppOutlinedButton(onClick = {
                                                val uri = android.net.Uri.parse("geo:${b.latitude},${b.longitude}?q=${b.latitude},${b.longitude}(${android.net.Uri.encode(b.name)})")
                                                runCatching { ctx.startActivity(android.content.Intent(android.content.Intent.ACTION_VIEW, uri)) }
                                            }, shape = RoundedCornerShape(10.dp)) { Text(stringResource(R.string.place_directions), fontSize = 12.sp) }
                                        }
                                    }
                                }
                                if (merchant.openStatus?.hasHours == true) HoursSection(merchant)
                            }
                        }
                        "offers" -> item {
                            ShopCard {
                                Text(stringResource(R.string.shop_tab_offers), style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.ExtraBold)
                                Spacer(Modifier.height(10.dp))
                                if (merchant.discounts.isEmpty()) Text(stringResource(R.string.shop_no_offers), color = MaterialTheme.colorScheme.onSurfaceVariant)
                                val visibleOffers = targetDiscountId?.let { id -> merchant.discounts.filter { it.id == id } }?.ifEmpty { merchant.discounts } ?: merchant.discounts
                                visibleOffers.forEach { discount ->
                                    Surface(shape = RoundedCornerShape(16.dp), color = MaterialTheme.colorScheme.primaryContainer, modifier = Modifier.fillMaxWidth().padding(bottom = 8.dp).clickable { onOfferClick(discount.id) }) {
                                        Column(Modifier.padding(horizontal = 12.dp, vertical = 10.dp)) {
                                            Text("${discount.title} — ${discount.percent}%", color = MaterialTheme.colorScheme.onPrimaryContainer, style = MaterialTheme.typography.bodyMedium, fontWeight = FontWeight.Bold)
                                            Text(com.dalilacom.app.ui.merchantmode.discountScopeText(discount.scope, discount.section, discount.productNames), color = MaterialTheme.colorScheme.onPrimaryContainer, style = MaterialTheme.typography.bodySmall)
                                            discount.endDate?.let { Text(stringResource(R.string.disc_until, it.take(10)), color = MaterialTheme.colorScheme.onPrimaryContainer, style = MaterialTheme.typography.bodySmall) }
                                            com.dalilacom.app.ui.common.countdownText(discount.endDate)?.let { Text("⏳ " + stringResource(R.string.cd_ends_in) + " " + it, color = MaterialTheme.colorScheme.onPrimaryContainer, style = MaterialTheme.typography.bodyMedium, fontWeight = FontWeight.ExtraBold) }
                                            discount.myTimesLeft?.let { Text(stringResource(R.string.disc_times_left, it), color = MaterialTheme.colorScheme.onPrimaryContainer, style = MaterialTheme.typography.bodySmall, fontWeight = FontWeight.Bold) }
                                            if (discount.maxCustomers != null && discount.peopleLeft != null && discount.maxCustomers > 0) androidx.compose.material3.LinearProgressIndicator(progress = { (discount.peopleLeft.toFloat() / discount.maxCustomers).coerceIn(0f, 1f) }, modifier = Modifier.fillMaxWidth().padding(vertical = 4.dp).height(5.dp))
                                            if (discount.maxCustomers != null && discount.peopleLeft != null) Text(stringResource(R.string.disc_places_left, discount.peopleLeft, discount.maxCustomers), color = MaterialTheme.colorScheme.onPrimaryContainer, style = MaterialTheme.typography.bodySmall, fontWeight = FontWeight.Bold)
                                            if (!discount.description.isNullOrBlank()) Text(discount.description, color = MaterialTheme.colorScheme.onPrimaryContainer, style = MaterialTheme.typography.bodySmall)
                                        }
                                    }
                                }
                            }
                        }
                        "all" -> item {
                            ShopCard {
                                Row(verticalAlignment = Alignment.CenterVertically) {
                                    Text(stringResource(R.string.shop_all_products) + "  ${sorted.size}", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.ExtraBold, modifier = Modifier.weight(1f))
                                    var open by remember { mutableStateOf(false) }
                                    Box {
                                        AppOutlinedButton(onClick = { open = true }, shape = RoundedCornerShape(6.dp)) {
                                            Text(stringResource(when (state.sort) { "rating" -> R.string.store_sort_rating; "price_asc" -> R.string.store_sort_price_asc; "price_desc" -> R.string.store_sort_price_desc; else -> R.string.store_sort_popular }), fontSize = 12.sp)
                                        }
                                        DropdownMenu(expanded = open, onDismissRequest = { open = false }) {
                                            listOf("popular" to R.string.store_sort_popular, "rating" to R.string.store_sort_rating, "price_asc" to R.string.store_sort_price_asc, "price_desc" to R.string.store_sort_price_desc).forEach { (k, r) ->
                                                DropdownMenuItem(text = { Text(stringResource(r)) }, onClick = { viewModel.setSort(k); open = false })
                                            }
                                        }
                                    }
                                }
                                Spacer(Modifier.height(12.dp))
                                if (sorted.isEmpty()) Text(stringResource(R.string.place_no_products), color = MaterialTheme.colorScheme.onSurfaceVariant)
                                else StoreProductGrid(sorted, state.justAdded, onProductClick, viewModel::addToCart)
                            }
                        }
                        else -> {
                            if (products.isEmpty() && merchant.discounts.isNotEmpty()) item {
                                ShopCard {
                                    Text(stringResource(R.string.shop_tab_offers), style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.ExtraBold)
                                    Spacer(Modifier.height(10.dp))
                                    merchant.discounts.forEach { discount ->
                                        Surface(shape = RoundedCornerShape(16.dp), color = MaterialTheme.colorScheme.primaryContainer, modifier = Modifier.fillMaxWidth().padding(bottom = 8.dp).clickable { onOfferClick(discount.id) }) {
                                            Column(Modifier.padding(horizontal = 12.dp, vertical = 10.dp)) {
                                                Text("${discount.title} — ${discount.percent}%", color = MaterialTheme.colorScheme.onPrimaryContainer, style = MaterialTheme.typography.bodyMedium, fontWeight = FontWeight.Bold)
                                                discount.endDate?.let { Text(stringResource(R.string.disc_until, it.take(10)), color = MaterialTheme.colorScheme.onPrimaryContainer, style = MaterialTheme.typography.bodySmall) }
                                                if (!discount.description.isNullOrBlank()) Text(discount.description, color = MaterialTheme.colorScheme.onPrimaryContainer, style = MaterialTheme.typography.bodySmall)
                                            }
                                        }
                                    }
                                }
                            }
                            else if (products.isEmpty()) item {
                                ShopCard {
                                    merchant.bio?.takeIf { it.isNotBlank() }?.let { Text(it, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant); Spacer(Modifier.height(10.dp)) }
                                    merchant.address?.let { Text("$it", style = MaterialTheme.typography.bodyMedium) }
                                    merchant.phone?.takeIf { it.isNotBlank() }?.let { Spacer(Modifier.height(6.dp)); Text("$it", style = MaterialTheme.typography.bodyMedium) }
                                    if (merchant.openStatus?.hasHours == true) HoursSection(merchant)
                                }
                            }
                            else {
                                val deals = products.filter { it.memberDiscountEnabled }
                                if (deals.isNotEmpty()) item {
                                    ShopCard {
                                        Text(stringResource(R.string.store_deals), style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.ExtraBold)
                                        Spacer(Modifier.height(12.dp))
                                        StoreProductGrid(deals.take(4), state.justAdded, onProductClick, viewModel::addToCart)
                                    }
                                }
                                item {
                                    ShopCard {
                                        Row(verticalAlignment = Alignment.CenterVertically) {
                                            Text(stringResource(R.string.shop_best_in_shop), style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.ExtraBold, modifier = Modifier.weight(1f))
                                            Text(stringResource(R.string.store_see_all) + " ›", color = MaterialTheme.colorScheme.onSurfaceVariant, fontSize = 13.sp, modifier = Modifier.clickable { viewModel.setTab("all") })
                                        }
                                        Spacer(Modifier.height(12.dp))
                                        StoreProductGrid(products.sortedByDescending { it.soldCount }.take(6), state.justAdded, onProductClick, viewModel::addToCart)
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun ShopCard(content: @Composable () -> Unit) {
    Surface(modifier = Modifier.fillMaxWidth().padding(horizontal = 12.dp), shape = RoundedCornerShape(20.dp), shadowElevation = 2.dp, color = MaterialTheme.colorScheme.surface) {
        Column(Modifier.padding(14.dp)) { content() }
    }
}

@Composable
private fun SectionTitle(text: String) {
    Spacer(Modifier.height(18.dp))
    Text(text, style = MaterialTheme.typography.titleMedium)
    Spacer(Modifier.height(8.dp))
}

@Composable
private fun ActionRow(context: Context, merchant: MerchantDto, onDirections: (MerchantDto) -> Unit) {
    val phone = merchant.phone?.trim().orEmpty()
    val whatsapp = merchant.whatsapp.orEmpty().filter { it.isDigit() }
    val hasLocation = merchant.latitude != null && merchant.longitude != null
    val shareText = stringResource(R.string.place_share_text, merchant.businessName, com.dalilacom.app.ui.common.DeepLinks.merchant(merchant.id))
    val shareChooser = stringResource(R.string.place_share_chooser)
    Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
        if (phone.isNotEmpty()) PlaceAction(Icons.Filled.Call, stringResource(R.string.place_call), Modifier.weight(1f)) { launch(context, Intent(Intent.ACTION_DIAL, Uri.parse("tel:$phone"))) }
        if (whatsapp.isNotEmpty()) PlaceAction(Icons.Filled.Chat, stringResource(R.string.place_whatsapp), Modifier.weight(1f)) { launch(context, Intent(Intent.ACTION_VIEW, Uri.parse("https://wa.me/$whatsapp"))) }
        if (hasLocation) PlaceAction(Icons.Filled.Directions, stringResource(R.string.place_directions), Modifier.weight(1f)) { onDirections(merchant) }
        PlaceAction(Icons.Filled.Share, stringResource(R.string.place_share), Modifier.weight(1f)) {
            val text = shareText
            launch(context, Intent.createChooser(Intent(Intent.ACTION_SEND).apply { type = "text/plain"; putExtra(Intent.EXTRA_TEXT, text) }, shareChooser))
        }
    }
}

private fun launch(context: Context, intent: Intent) {
    runCatching { context.startActivity(intent) }
}

@Composable
private fun PlaceAction(icon: ImageVector, label: String, modifier: Modifier, highlighted: Boolean = false, onClick: () -> Unit) {
    Surface(
        onClick = onClick,
        modifier = modifier,
        shape = RoundedCornerShape(14.dp),
        color = if (highlighted) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.surface,
        contentColor = if (highlighted) MaterialTheme.colorScheme.onPrimary else MaterialTheme.colorScheme.primary,
        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
    ) {
        Column(Modifier.padding(vertical = 10.dp), horizontalAlignment = Alignment.CenterHorizontally) {
            Icon(icon, contentDescription = label, modifier = Modifier.size(22.dp))
            Spacer(Modifier.height(2.dp))
            Text(label, style = MaterialTheme.typography.labelSmall)
        }
    }
}

@Composable
private fun HoursSection(merchant: MerchantDto) {
    // "Today" is the platform's day (Damascus) — the same clock the server uses for open/closed.
    val today = when (ZonedDateTime.now(ZoneId.of("Asia/Damascus")).dayOfWeek) {
        DayOfWeek.SATURDAY -> "sat"
        DayOfWeek.SUNDAY -> "sun"
        DayOfWeek.MONDAY -> "mon"
        DayOfWeek.TUESDAY -> "tue"
        DayOfWeek.WEDNESDAY -> "wed"
        DayOfWeek.THURSDAY -> "thu"
        else -> "fri"
    }
    SectionTitle(stringResource(R.string.hours_title))
    Surface(shape = RoundedCornerShape(16.dp), border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant)) {
        Column(Modifier.padding(horizontal = 14.dp, vertical = 6.dp)) {
            DAY_ORDER.forEach { day ->
                val ranges = merchant.openingHours?.get(day).orEmpty()
                val text = if (ranges.isEmpty()) AppStrings.get(R.string.hours_closed) else ranges.joinToString(AppStrings.get(R.string.hours_separator)) { if (it.open == it.close) AppStrings.get(R.string.hours_all_day) else "${formatClock(it.open)} – ${formatClock(it.close)}" }
                Row(Modifier.fillMaxWidth().padding(vertical = 7.dp), horizontalArrangement = Arrangement.SpaceBetween) {
                    Text(DAY_LABEL[day].orEmpty(), fontWeight = if (day == today) FontWeight.Bold else FontWeight.Normal, color = if (day == today) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.onSurface)
                    Text(text, fontWeight = if (day == today) FontWeight.Bold else FontWeight.Normal, color = if (ranges.isEmpty()) MaterialTheme.colorScheme.onSurfaceVariant else if (day == today) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.onSurface)
                }
            }
        }
    }
}
