package com.dalilacom.app.ui.merchant

import android.content.Intent
import android.net.Uri
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.Call
import androidx.compose.material.icons.filled.Share
import androidx.compose.material.icons.filled.Storefront
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import coil.compose.AsyncImage
import com.dalilacom.app.R
import com.dalilacom.app.data.AppContainer
import com.dalilacom.app.data.network.DiscountDto
import com.dalilacom.app.data.network.MerchantDto
import com.dalilacom.app.data.network.StoreProductDto
import com.dalilacom.app.data.network.absoluteUrl
import com.dalilacom.app.ui.common.AppButton
import com.dalilacom.app.ui.common.AppOutlinedButton
import com.dalilacom.app.ui.common.Avatar
import com.dalilacom.app.ui.common.DeepLinks
import com.dalilacom.app.ui.common.OpenBadge
import com.dalilacom.app.ui.common.formatCents
import com.dalilacom.app.ui.store.StorePrice
import com.dalilacom.app.ui.theme.BrandInk
import com.dalilacom.app.ui.theme.BrandOrange
import com.dalilacom.app.ui.theme.BrandOrangeDeep

/**
 * A real detail page for one offer (design phase 3): image/cover, discount, expiry,
 * description, the shop, and call / share / open-shop actions. Opened from offer cards
 * and from a shared link (merchant/{id}/offers/{discountId}) — never the about tab.
 * When the offer is gone it says so plainly and keeps the way to the shop.
 */
@Composable
fun OfferDetailScreen(
    container: AppContainer,
    merchantId: String,
    offerId: String,
    onBack: () -> Unit,
    onOpenMerchant: (String) -> Unit,
) {
    var loading by remember(merchantId, offerId) { mutableStateOf(true) }
    var merchant by remember(merchantId, offerId) { mutableStateOf<MerchantDto?>(null) }
    LaunchedEffect(merchantId, offerId) {
        merchant = container.discoverRepository.getMerchant(merchantId)
        loading = false
    }
    val offer = merchant?.discounts?.firstOrNull { it.id == offerId }
    DetailScaffold(onBack = onBack, title = offer?.title ?: stringResource(R.string.shop_tab_offers)) {
        when {
            loading -> Box(Modifier.fillMaxWidth().padding(48.dp), contentAlignment = Alignment.Center) { CircularProgressIndicator() }
            merchant == null -> EmptyDetail(stringResource(R.string.place_not_found), onBack)
            offer == null -> Column {
                EmptyDetail(stringResource(R.string.offer_not_found), onBack)
                ShopRow(merchant!!) { onOpenMerchant(merchant!!.id) }
            }
            else -> OfferBody(merchant!!, offer, onOpenMerchant)
        }
    }
}

/**
 * The same detail page for one product, for shared product links and product cards
 * that only need the offer view; the full buying page stays StoreProductScreen,
 * reached through [onOpenFullProduct] when the caller provides it.
 */
@Composable
fun OfferProductDetailScreen(
    container: AppContainer,
    productId: String,
    onBack: () -> Unit,
    onOpenMerchant: (String) -> Unit,
    onOpenFullProduct: ((String) -> Unit)? = null,
) {
    var loading by remember(productId) { mutableStateOf(true) }
    var product by remember(productId) { mutableStateOf<StoreProductDto?>(null) }
    var merchant by remember(productId) { mutableStateOf<MerchantDto?>(null) }
    LaunchedEffect(productId) {
        product = container.storeRepository.product(productId)
        merchant = product?.merchant?.id?.let { container.discoverRepository.getMerchant(it) }
        loading = false
    }
    DetailScaffold(onBack = onBack, title = product?.name ?: stringResource(R.string.tab_store)) {
        when {
            loading -> Box(Modifier.fillMaxWidth().padding(48.dp), contentAlignment = Alignment.Center) { CircularProgressIndicator() }
            product == null -> EmptyDetail(stringResource(R.string.store_not_found), onBack)
            else -> ProductBody(product!!, merchant, onOpenMerchant, onOpenFullProduct)
        }
    }
}

@Composable
private fun DetailScaffold(onBack: () -> Unit, title: String, content: @Composable () -> Unit) {
    val page = if (com.dalilacom.app.ui.theme.LocalDarkTheme.current) Color(0xFF0E0E10) else Color(0xFFF9F0E7)
    Column(Modifier.fillMaxSize().background(page)) {
        // dark header with the orange glow, the same identity as the home hero
        Box(
            Modifier.fillMaxWidth()
                .background(Brush.radialGradient(listOf(BrandOrangeDeep.copy(alpha = 0.85f), BrandInk), radius = 900f))
                .padding(horizontal = 4.dp, vertical = 8.dp),
        ) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                IconButton(onClick = onBack) { Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = null, tint = Color.White) }
                Text(title, color = Color.White, fontWeight = FontWeight.Black, fontSize = 17.sp, maxLines = 1)
            }
        }
        Column(
            Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(start = 16.dp, end = 16.dp, top = 16.dp, bottom = 32.dp),
            verticalArrangement = Arrangement.spacedBy(14.dp),
        ) { content() }
    }
}

@Composable
private fun OfferBody(merchant: MerchantDto, offer: DiscountDto, onOpenMerchant: (String) -> Unit) {

    // hero cover: the shop's own picture when it has one, otherwise the dark brand cover
    Box(Modifier.fillMaxWidth().aspectRatio(1.9f).clip(RoundedCornerShape(24.dp))) {
        val image = merchant.avatarUrl?.takeIf { it.isNotBlank() }
        if (image != null) {
            AsyncImage(
                model = if (image.startsWith("/")) absoluteUrl(image) else image,
                contentDescription = offer.title,
                contentScale = ContentScale.Crop,
                modifier = Modifier.fillMaxSize(),
            )
            Box(Modifier.fillMaxSize().background(Brush.verticalGradient(listOf(Color.Transparent, BrandInk.copy(alpha = 0.55f)))))
        } else {
            Box(Modifier.fillMaxSize().background(Brush.radialGradient(listOf(BrandOrange, BrandInk), radius = 1000f)))
        }
        Surface(shape = RoundedCornerShape(16.dp), color = BrandOrange, modifier = Modifier.align(Alignment.BottomStart).padding(16.dp)) {
            Text("-${offer.percent}%", Modifier.padding(horizontal = 14.dp, vertical = 8.dp), color = BrandInk, fontWeight = FontWeight.Black, fontSize = 22.sp)
        }
    }
    Text(offer.title, style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.Black)
    Text(
        com.dalilacom.app.ui.merchantmode.discountScopeText(offer.scope, offer.section, offer.productNames),
        color = MaterialTheme.colorScheme.onSurfaceVariant,
        style = MaterialTheme.typography.bodyMedium,
    )
    offer.endDate?.let { end ->
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
            Surface(shape = RoundedCornerShape(12.dp), color = MaterialTheme.colorScheme.primaryContainer) {
                Text(stringResource(R.string.disc_until, end.take(10)), Modifier.padding(horizontal = 10.dp, vertical = 5.dp), color = MaterialTheme.colorScheme.onPrimaryContainer, fontWeight = FontWeight.Bold, fontSize = 13.sp)
            }
            com.dalilacom.app.ui.common.countdownText(end)?.let {
                Text(stringResource(R.string.cd_ends_in) + " " + it, color = BrandOrangeDeep, fontWeight = FontWeight.ExtraBold, fontSize = 13.sp)
            }
        }
    }
    if (offer.maxCustomers != null && offer.peopleLeft != null) {
        Text(stringResource(R.string.disc_places_left, offer.peopleLeft, offer.maxCustomers), style = MaterialTheme.typography.bodySmall, fontWeight = FontWeight.Bold)
    }
    offer.description?.takeIf { it.isNotBlank() }?.let {
        Surface(shape = RoundedCornerShape(20.dp), color = MaterialTheme.colorScheme.surface, modifier = Modifier.fillMaxWidth()) {
            Text(it, Modifier.padding(16.dp), style = MaterialTheme.typography.bodyMedium)
        }
    }
    ShopRow(merchant) { onOpenMerchant(merchant.id) }
    ActionButtons(
        phone = merchant.phone,
        shareText = stringResource(R.string.place_share_text, offer.title + " — " + merchant.businessName, DeepLinks.offer(merchant.id, offer.id)),
    )
}

@Composable
private fun ProductBody(
    product: StoreProductDto,
    merchant: MerchantDto?,
    onOpenMerchant: (String) -> Unit,
    onOpenFullProduct: ((String) -> Unit)?,
) {
    val image = product.imageUrl?.takeIf { it.isNotBlank() } ?: product.images.firstOrNull()
    Box(Modifier.fillMaxWidth().aspectRatio(1.4f).clip(RoundedCornerShape(24.dp)).background(MaterialTheme.colorScheme.surfaceVariant)) {
        if (image != null) {
            AsyncImage(
                model = if (image.startsWith("/")) absoluteUrl(image) else image,
                contentDescription = product.name,
                contentScale = ContentScale.Crop,
                modifier = Modifier.fillMaxSize(),
            )
        } else {
            Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                Text(product.icon, fontSize = 72.sp)
            }
        }
        val member = product.memberPriceCents
        if (product.memberDiscountEnabled && member != null && product.priceCents > 0 && member < product.priceCents) {
            val pct = ((product.priceCents - member) * 100) / product.priceCents
            if (pct > 0) Surface(shape = RoundedCornerShape(16.dp), color = BrandOrange, modifier = Modifier.align(Alignment.BottomStart).padding(16.dp)) {
                Text("-$pct%", Modifier.padding(horizontal = 14.dp, vertical = 8.dp), color = BrandInk, fontWeight = FontWeight.Black, fontSize = 20.sp)
            }
        }
    }
    Text(product.name, style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.Black)
    StorePrice(product, big = true)
    if (product.memberDiscountEnabled && product.memberPriceCents != null && product.memberPriceCents < product.priceCents) {
        Text(formatCents(product.priceCents), color = MaterialTheme.colorScheme.onSurfaceVariant, textDecoration = TextDecoration.LineThrough, fontSize = 14.sp)
    }
    product.description?.takeIf { it.isNotBlank() }?.let {
        Surface(shape = RoundedCornerShape(20.dp), color = MaterialTheme.colorScheme.surface, modifier = Modifier.fillMaxWidth()) {
            Text(it, Modifier.padding(16.dp), style = MaterialTheme.typography.bodyMedium)
        }
    }
    if (merchant != null) ShopRow(merchant) { onOpenMerchant(merchant.id) }
    else Surface(shape = RoundedCornerShape(20.dp), color = MaterialTheme.colorScheme.surface, modifier = Modifier.fillMaxWidth().clickable { onOpenMerchant(product.merchant.id) }) {
        Row(Modifier.padding(14.dp), verticalAlignment = Alignment.CenterVertically) {
            Avatar(product.merchant.name, size = 48.dp, imageUrl = product.merchant.avatarUrl)
            Spacer(Modifier.width(12.dp))
            Text(product.merchant.name, fontWeight = FontWeight.Bold, modifier = Modifier.weight(1f))
            Icon(Icons.Filled.Storefront, contentDescription = null, tint = BrandOrangeDeep)
        }
    }
    ActionButtons(
        phone = merchant?.phone,
        shareText = stringResource(R.string.place_share_text, product.name + " — " + product.merchant.name, DeepLinks.product(product.id, product.merchant.id)),
    )
    if (onOpenFullProduct != null) {
        AppButton(onClick = { onOpenFullProduct(product.id) }, modifier = Modifier.fillMaxWidth()) {
            Text(stringResource(R.string.offer_open_product), fontWeight = FontWeight.Bold)
        }
    }
}

@Composable
private fun ShopRow(merchant: MerchantDto, onClick: () -> Unit) {
    Surface(shape = RoundedCornerShape(20.dp), color = MaterialTheme.colorScheme.surface, modifier = Modifier.fillMaxWidth().clickable(onClick = onClick)) {
        Row(Modifier.padding(14.dp), verticalAlignment = Alignment.CenterVertically) {
            Avatar(merchant.businessName, size = 52.dp, imageUrl = merchant.avatarUrl)
            Spacer(Modifier.width(12.dp))
            Column(Modifier.weight(1f)) {
                Text(merchant.businessName, fontWeight = FontWeight.ExtraBold, style = MaterialTheme.typography.titleMedium)
                val sub = listOfNotNull(merchant.category?.name, merchant.address?.takeIf { it.isNotBlank() }).joinToString(" · ")
                if (sub.isNotBlank()) Text(sub, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 2)
                if (merchant.openStatus?.hasHours == true) {
                    Spacer(Modifier.height(4.dp))
                    OpenBadge(merchant.openStatus)
                }
            }
            Box(Modifier.size(36.dp).clip(CircleShape).background(BrandOrange.copy(alpha = 0.16f)), contentAlignment = Alignment.Center) {
                Icon(Icons.Filled.Storefront, contentDescription = null, tint = BrandOrangeDeep, modifier = Modifier.size(20.dp))
            }
        }
    }
}

@Composable
private fun ActionButtons(phone: String?, shareText: String) {
    val context = LocalContext.current
    val chooser = stringResource(R.string.place_share_chooser)
    Row(horizontalArrangement = Arrangement.spacedBy(10.dp), modifier = Modifier.fillMaxWidth()) {
        if (!phone.isNullOrBlank()) {
            AppButton(
                onClick = { runCatching { context.startActivity(Intent(Intent.ACTION_DIAL, Uri.parse("tel:" + phone.trim()))) } },
                modifier = Modifier.weight(1f),
            ) {
                Icon(Icons.Filled.Call, contentDescription = null, modifier = Modifier.size(18.dp))
                Spacer(Modifier.width(6.dp))
                Text(stringResource(R.string.place_call), fontWeight = FontWeight.Bold)
            }
        }
        AppOutlinedButton(
            onClick = {
                runCatching {
                    context.startActivity(Intent.createChooser(Intent(Intent.ACTION_SEND).apply { type = "text/plain"; putExtra(Intent.EXTRA_TEXT, shareText) }, chooser))
                }
            },
            modifier = Modifier.weight(1f),
        ) {
            Icon(Icons.Filled.Share, contentDescription = null, modifier = Modifier.size(18.dp))
            Spacer(Modifier.width(6.dp))
            Text(stringResource(R.string.place_share), fontWeight = FontWeight.Bold)
        }
    }
}

@Composable
private fun EmptyDetail(text: String, onBack: () -> Unit) {
    Column(Modifier.fillMaxWidth().padding(vertical = 32.dp), horizontalAlignment = Alignment.CenterHorizontally) {
        Text(text, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
        Spacer(Modifier.height(14.dp))
        AppButton(onClick = onBack) { Text(stringResource(R.string.place_go_back)) }
    }
}
