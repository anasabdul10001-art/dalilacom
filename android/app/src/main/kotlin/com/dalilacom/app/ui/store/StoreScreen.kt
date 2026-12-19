package com.dalilacom.app.ui.store

import com.dalilacom.app.ui.common.AppButton
import com.dalilacom.app.ui.common.AppOutlinedButton
import android.widget.Toast
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.Search
import androidx.compose.material.icons.outlined.ShoppingBag
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.animation.core.animateFloat
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.rotate
import androidx.compose.material.icons.rounded.KeyboardArrowDown
import androidx.compose.material.icons.rounded.Tune
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.TextUnit
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.viewmodel.compose.viewModel
import coil.compose.AsyncImage
import com.dalilacom.app.R
import com.dalilacom.app.data.AppContainer
import com.dalilacom.app.data.network.StoreProductDto
import com.dalilacom.app.data.network.StoreSectionDto
import com.dalilacom.app.data.network.absoluteUrl
import com.dalilacom.app.ui.ViewModelFactory
import com.dalilacom.app.ui.common.formatCents
import com.dalilacom.app.ui.common.title
import com.dalilacom.app.ui.discover.LocationHelper
import com.dalilacom.app.ui.i18n.AppStrings
import kotlinx.coroutines.launch

/** The store's own palette: black bars, white cards on a light-grey page, orange sale prices. */
val StoreSale = Color(0xFFFA6338)
val StoreTag = Color(0xFF7B4FD6)

@Composable
private fun storePage(): Color = if (com.dalilacom.app.ui.theme.LocalDarkTheme.current) Color(0xFF0E0A0A) else Color(0xFFF5F5F5)

fun StoreSectionDto.label(): String = if (AppStrings.language == "ar") name else nameEn.ifBlank { name }

/** The percentage off when the member price applies (0 when there is none). */
fun StoreProductDto.offPercent(): Int =
    if (memberDiscountEnabled && memberPriceCents != null && priceCents > 0) Math.round((1 - memberPriceCents.toDouble() / priceCents) * 100).toInt() else 0

private fun countLabel(n: Int): String = if (n >= 1000) "%.1fk+".format(java.util.Locale.US, n / 1000.0).replace(".0k", "k") else n.toString()

/** The product picture: its photo when it has one, otherwise a soft tile with its icon (the shops' own photos replace it). */
@Composable
fun StorePic(product: StoreProductDto, modifier: Modifier = Modifier, emojiSize: TextUnit = 56.sp) {
    Box(
        modifier = modifier.background(MaterialTheme.colorScheme.surfaceVariant),
        contentAlignment = Alignment.Center,
    ) {
        val photo = product.imageUrl
        if (photo != null) AsyncImage(
            model = if (photo.startsWith("/")) absoluteUrl(photo) else photo,
            contentDescription = product.name,
            contentScale = ContentScale.Crop,
            modifier = Modifier.fillMaxSize(),
        ) else Icon( // a quiet outline (its section's icon, or a bag), the same as on the website
            com.dalilacom.app.ui.common.symbolVector(product.icon) ?: Icons.Outlined.ShoppingBag, contentDescription = null,
            tint = MaterialTheme.colorScheme.onSurface.copy(alpha = 0.45f), modifier = Modifier.size((emojiSize.value * 0.85f).dp),
        )
    }
}

@Composable
fun StoreStars(product: StoreProductDto) {
    if (product.ratingCount == 0) return
    val full = Math.round(product.rating).toInt().coerceIn(0, 5)
    Row(verticalAlignment = Alignment.CenterVertically) {
        Text("★".repeat(full) + "☆".repeat(5 - full), color = Color(0xFFE6A100), fontSize = 14.sp)
        Text("  %.1f".format(product.rating), fontWeight = FontWeight.Bold, fontSize = 13.sp)
        Text("  " + stringResource(R.string.store_sold_short, countLabel(product.soldCount)), color = MaterialTheme.colorScheme.onSurfaceVariant, fontSize = 13.sp)
    }
}

@Composable
fun StorePrice(product: StoreProductDto, big: Boolean = false) {
    val size = if (big) 28.sp else 16.sp
    product.auction?.let { a ->
        Column {
            Text(com.dalilacom.app.ui.common.formatCents(a.currentBidCents), fontWeight = FontWeight.ExtraBold, fontSize = size)
            Text(stringResource(R.string.auc_badge) + " · " + stringResource(R.string.auc_bids, a.bidCount), color = StoreSale, fontSize = if (big) 14.sp else 12.sp)
        }
        return
    }
    if (product.memberDiscountEnabled && product.memberPriceCents != null) {
        Column {
            Row(verticalAlignment = Alignment.Bottom) {
                Text(com.dalilacom.app.ui.common.storePrice(product, true), fontWeight = FontWeight.ExtraBold, fontSize = size, color = StoreSale)
                Spacer(Modifier.width(7.dp))
                Text(com.dalilacom.app.ui.common.storePrice(product, false), textDecoration = TextDecoration.LineThrough, color = MaterialTheme.colorScheme.onSurfaceVariant, fontSize = if (big) 15.sp else 12.sp)
            }
            Text(stringResource(R.string.store_off_label, product.offPercent()), color = StoreSale, fontSize = if (big) 14.sp else 12.sp)
        }
    } else Text(com.dalilacom.app.ui.common.storePrice(product, false), fontWeight = FontWeight.ExtraBold, fontSize = size)
}

@Composable
fun StoreProductCard(product: StoreProductDto, added: Boolean, onOpen: () -> Unit, onAdd: () -> Unit, modifier: Modifier = Modifier) {
    Column(modifier.clickable(onClick = onOpen)) {
        Box(Modifier.fillMaxWidth().aspectRatio(1f).clip(RoundedCornerShape(4.dp))) {
            StorePic(product, Modifier.fillMaxSize(), emojiSize = 64.sp)
            if (product.soldCount >= 8000) Text(
                stringResource(R.string.store_best),
                color = Color.White, fontSize = 11.sp, fontWeight = FontWeight.Bold,
                modifier = Modifier.align(Alignment.TopStart).padding(8.dp).background(Color.Black, RoundedCornerShape(3.dp)).padding(horizontal = 7.dp, vertical = 3.dp),
            )
            if (product.auction != null) Text(
                stringResource(R.string.auc_badge),
                color = Color.White, fontSize = 11.sp, fontWeight = FontWeight.Bold,
                modifier = Modifier.align(Alignment.BottomEnd).padding(8.dp).background(StoreSale, RoundedCornerShape(3.dp)).padding(horizontal = 7.dp, vertical = 3.dp),
            ) else Surface(
                onClick = onAdd,
                shape = CircleShape,
                color = if (added) Color(0xFF1E8A3A) else Color.White,
                contentColor = if (added) Color.White else Color(0xFF111111),
                shadowElevation = 3.dp,
                modifier = Modifier.align(Alignment.BottomEnd).padding(8.dp).size(36.dp),
            ) {
                Box(contentAlignment = Alignment.Center) {
                    if (added) Text("✓", fontWeight = FontWeight.ExtraBold) else Icon(Icons.Outlined.ShoppingBag, contentDescription = stringResource(R.string.store_add), modifier = Modifier.size(20.dp))
                }
            }
        }
        Column(Modifier.padding(top = 8.dp, start = 2.dp, end = 2.dp), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Text(product.name, fontSize = 13.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
            StorePrice(product)
            product.section?.let { Text(it.label(), color = MaterialTheme.colorScheme.onSurfaceVariant, fontSize = 12.sp) }
            if (product.ratingCount > 0) Row {
                Text("★ %.1f".format(product.rating), color = Color(0xFFE6A100), fontSize = 11.5.sp)
                Spacer(Modifier.width(10.dp))
                Text(stringResource(R.string.store_sold_short, countLabel(product.soldCount)), color = MaterialTheme.colorScheme.onSurfaceVariant, fontSize = 11.5.sp)
            }
        }
    }
}

/** Products two to a row. */
@Composable
fun StoreProductGrid(items: List<StoreProductDto>, justAdded: String?, onOpen: (String) -> Unit, onAdd: (String) -> Unit) {
    Column(verticalArrangement = Arrangement.spacedBy(16.dp)) {
        items.chunked(2).forEach { pair ->
            Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                pair.forEach { p -> StoreProductCard(p, p.id == justAdded, { onOpen(p.id) }, { onAdd(p.id) }, Modifier.weight(1f)) }
                if (pair.size == 1) Spacer(Modifier.weight(1f))
            }
        }
    }
}

@Composable
fun StoreProductRow(title: String, items: List<StoreProductDto>, justAdded: String?, onOpen: (String) -> Unit, onAdd: (String) -> Unit) {
    if (items.isEmpty()) return
    StoreCard {
        Text(title, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.ExtraBold)
        Spacer(Modifier.height(12.dp))
        StoreProductGrid(items.take(6), justAdded, onOpen, onAdd)
    }
}

@Composable
private fun StoreCard(modifier: Modifier = Modifier, content: @Composable () -> Unit) {
    Surface(modifier = modifier.fillMaxWidth().padding(horizontal = 10.dp), shape = RoundedCornerShape(8.dp), color = MaterialTheme.colorScheme.surface) {
        Column(Modifier.padding(14.dp)) { content() }
    }
}

private val SORTS = listOf(
    "popular" to R.string.store_sort_popular,
    "new" to R.string.store_sort_new,
    "rating" to R.string.store_sort_rating,
    "price_asc" to R.string.store_sort_price_asc,
    "price_desc" to R.string.store_sort_price_desc,
    "ending" to R.string.auc_sort_ending,
)

@Composable
fun StoreScreen(
    container: AppContainer,
    onBack: () -> Unit,
    onOpenProduct: (String) -> Unit,
    onOpenCart: () -> Unit,
    onLogin: () -> Unit,
    onOpenMerchant: (String) -> Unit = {},
    onBookAd: (String) -> Unit = {},
    /** A tile that introduces one of the app's sections was tapped: "map", "deals", "card", "accounting", "hr" or "responder". */
    onPromo: (String) -> Unit = {},
    onStartSelling: () -> Unit = {},
    /** The account became a personal seller: open the add-product steps with the auction chosen. */
    onAuctionSale: () -> Unit = {},
    /** False when the store is a tab of the home page: there is no page behind it to go back to. */
    showBack: Boolean = true,
) {
    androidx.compose.runtime.LaunchedEffect(Unit) { container.responderRepository.offerDays()?.let { com.dalilacom.app.data.network.ResponderOffer.days = it } }
    val vm: StoreViewModel = viewModel(factory = ViewModelFactory(container))
    val ui by vm.ui.collectAsState()
    val context = LocalContext.current
    val role by container.sessionStore.roleFlow.collectAsState(initial = null)
    val scope = rememberCoroutineScope()
    var query by rememberSaveable { mutableStateOf("") }
    var sortOpen by remember { mutableStateOf(false) }
    var whereOpen by remember { mutableStateOf(false) }
    var advOpen by remember { mutableStateOf(false) }
    var advShop by rememberSaveable { mutableStateOf("") }
    var advFrom by rememberSaveable { mutableStateOf("") }
    var advTo by rememberSaveable { mutableStateOf("") }
    var advSold by rememberSaveable { mutableStateOf("") }

    fun locate() {
        scope.launch { vm.setPosition(LocationHelper.current(context)) }
    }
    val askLocation = com.dalilacom.app.ui.common.rememberLocationPermission(onGranted = { locate() }, onDenied = { vm.setPosition(null) })
    fun chooseAroundMe() {
        vm.setScope("radius")
        askLocation()
    }
    fun goBack() {
        if (vm.clearFilters()) { query = ""; advShop = ""; advFrom = ""; advTo = ""; advSold = "" } else onBack()
    }

    BackHandler { goBack() }
    LaunchedEffect(ui.error) { ui.error?.let { Toast.makeText(context, it, Toast.LENGTH_LONG).show() } }
    LaunchedEffect(ui.needLogin) {
        if (ui.needLogin) {
            Toast.makeText(context, context.getString(R.string.store_login_needed), Toast.LENGTH_SHORT).show()
            vm.consumeNeedLogin()
            onLogin()
        }
    }

    Column(Modifier.fillMaxSize().background(storePage())) {
        // the black top: back, name, a white search pill, the bag
        Row(Modifier.fillMaxWidth().background(MaterialTheme.colorScheme.surfaceVariant).padding(start = 4.dp, end = 4.dp, top = 6.dp, bottom = 2.dp), verticalAlignment = Alignment.CenterVertically) {
            if (showBack) IconButton(onClick = { goBack() }) { Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = null, tint = MaterialTheme.colorScheme.onSurface) } else Spacer(Modifier.width(6.dp))
            Text(stringResource(R.string.tab_store), color = MaterialTheme.colorScheme.onSurface, fontWeight = FontWeight.Black, fontSize = 19.sp)
            Spacer(Modifier.width(10.dp))
            Row(
                Modifier.weight(1f).height(40.dp).clip(RoundedCornerShape(20.dp)).background(MaterialTheme.colorScheme.surface).padding(start = 16.dp, end = 4.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Box(Modifier.weight(1f)) {
                    if (query.isEmpty()) Text(stringResource(R.string.store_search), color = MaterialTheme.colorScheme.onSurfaceVariant, fontSize = 14.sp, maxLines = 1)
                    BasicTextField(
                        value = query,
                        onValueChange = { query = it },
                        singleLine = true,
                        textStyle = TextStyle(color = MaterialTheme.colorScheme.onSurface, fontSize = 14.sp),
                        cursorBrush = androidx.compose.ui.graphics.SolidColor(MaterialTheme.colorScheme.primary),
                        keyboardOptions = KeyboardOptions(imeAction = ImeAction.Search),
                        keyboardActions = KeyboardActions(onSearch = { vm.search(query) }),
                        modifier = Modifier.fillMaxWidth(),
                    )
                }
                IconButton(onClick = { vm.search(query) }, modifier = Modifier.size(36.dp)) { Icon(Icons.Filled.Search, contentDescription = null, tint = MaterialTheme.colorScheme.onSurface, modifier = Modifier.size(20.dp)) }
            }
            Box {
                IconButton(onClick = onOpenCart) { Icon(Icons.Outlined.ShoppingBag, contentDescription = null, tint = MaterialTheme.colorScheme.onSurface) }
                if (ui.cartCount > 0) Box(
                    Modifier.align(Alignment.TopEnd).padding(top = 4.dp, end = 2.dp).size(18.dp).clip(CircleShape).background(StoreSale),
                    contentAlignment = Alignment.Center,
                ) { Text("${ui.cartCount}", color = Color.White, fontSize = 10.sp, fontWeight = FontWeight.Bold) }
            }
        }
        // the departments as a black strip with an underline on the chosen one
        LazyRow(Modifier.fillMaxWidth().background(MaterialTheme.colorScheme.surfaceVariant), contentPadding = PaddingValues(horizontal = 10.dp), horizontalArrangement = Arrangement.spacedBy(20.dp)) {
            item { StoreTab(stringResource(R.string.store_all), ui.section.isBlank() && !ui.dealsOnly && !ui.auctionsOnly) { vm.pickSection("") } }
            item { StoreTab(stringResource(R.string.auc_filter), ui.auctionsOnly) { vm.pickAuctions() } }
            items(ui.sections, key = { it.id }) { s -> StoreTab(s.label(), ui.section == s.id) { vm.pickSection(s.id) } }
        }

        LazyColumn(contentPadding = PaddingValues(top = 2.dp, bottom = 24.dp), verticalArrangement = Arrangement.spacedBy(10.dp), modifier = Modifier.fillMaxSize()) {
            // one slim line: where (the whole country, one city, or around me) and the filter beside it; each opens its choices under the line
            item {
                val where = when (ui.scope) {
                    "city" -> (ui.countryName.ifBlank { stringResource(R.string.store_country) }) + " · " + (ui.cities.firstOrNull { it.id == ui.cityId }?.title() ?: ui.regions.firstOrNull { it.id == ui.regionId }?.title() ?: stringResource(R.string.store_city_scope))
                    "radius" -> stringResource(R.string.store_around_me) + " · " + stringResource(R.string.store_km, ui.radiusKm)
                    else -> ui.countryName.ifBlank { stringResource(R.string.store_country) }
                }
                Column(Modifier.padding(horizontal = 10.dp)) {
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                        StoreToolPill(onClick = { whereOpen = !whereOpen; advOpen = false }, active = false, modifier = Modifier.weight(1f, fill = false)) {
                            Text(where, fontSize = 13.sp, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f, fill = false))
                            Icon(Icons.Rounded.KeyboardArrowDown, contentDescription = null, modifier = Modifier.size(18.dp).rotate(if (whereOpen) 180f else 0f))
                        }
                        StoreToolPill(onClick = { advOpen = !advOpen; whereOpen = false }, active = ui.advancedOn) {
                            Icon(Icons.Rounded.Tune, contentDescription = null, modifier = Modifier.size(16.dp))
                            Text(stringResource(R.string.store_f_open) + if (ui.advancedOn) " •" else "", fontSize = 13.sp, maxLines = 1)
                        }
                    }
                    if (whereOpen) Surface(Modifier.padding(top = 4.dp).fillMaxWidth(), shape = RoundedCornerShape(8.dp), color = MaterialTheme.colorScheme.surface) {
                        Column(Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                            LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                item { FilterChip(selected = ui.scope == "country", onClick = { vm.setScope("country") }, label = { Text(ui.countryName.ifBlank { stringResource(R.string.store_country) }) }) }
                                item { FilterChip(selected = ui.scope == "city", onClick = { vm.setScope("city") }, label = { Text(stringResource(R.string.store_city_scope)) }) }
                                item { FilterChip(selected = ui.scope == "radius", onClick = { chooseAroundMe() }, label = { Text(stringResource(R.string.store_around_me)) }) }
                            }
                            if (ui.scope == "city") Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                if (ui.regions.isNotEmpty()) UnitPicker(stringResource(R.string.store_all_governorates), ui.regions.map { it.id to it.title() }, ui.regionId, vm::pickRegion, Modifier.weight(1f))
                                if (ui.cities.isNotEmpty()) UnitPicker(stringResource(R.string.store_all_cities), ui.cities.map { it.id to it.title() }, ui.cityId, vm::pickCity, Modifier.weight(1f))
                            }
                            if (ui.scope == "radius") {
                                LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                    items(listOf(5, 10, 25, 50, 100)) { km -> FilterChip(selected = ui.radiusKm == km, onClick = { vm.setRadius(km) }, label = { Text(stringResource(R.string.store_km, km)) }) }
                                }
                                if (ui.needLocation) Text(stringResource(R.string.store_need_location), color = MaterialTheme.colorScheme.error, fontSize = 12.sp)
                            }
                        }
                    }
                    // the shop name, listing dates and sales filter
                    if (advOpen) Surface(Modifier.padding(top = 4.dp).fillMaxWidth(), shape = RoundedCornerShape(8.dp), color = MaterialTheme.colorScheme.surface) {
                        Column(Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                            androidx.compose.material3.OutlinedTextField(value = advShop, onValueChange = { advShop = it.take(80) }, label = { Text(stringResource(R.string.store_f_merchant)) }, singleLine = true, modifier = Modifier.fillMaxWidth())
                            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                androidx.compose.material3.OutlinedTextField(value = advFrom, onValueChange = { advFrom = it.take(10) }, label = { Text(stringResource(R.string.store_f_from)) }, placeholder = { Text("2026-01-31") }, singleLine = true, keyboardOptions = KeyboardOptions(keyboardType = androidx.compose.ui.text.input.KeyboardType.Text), modifier = Modifier.weight(1f))
                                androidx.compose.material3.OutlinedTextField(value = advTo, onValueChange = { advTo = it.take(10) }, label = { Text(stringResource(R.string.store_f_to)) }, placeholder = { Text("2026-12-31") }, singleLine = true, keyboardOptions = KeyboardOptions(keyboardType = androidx.compose.ui.text.input.KeyboardType.Text), modifier = Modifier.weight(1f))
                            }
                            androidx.compose.material3.OutlinedTextField(value = advSold, onValueChange = { advSold = it.filter { c -> c.isDigit() }.take(7) }, label = { Text(stringResource(R.string.store_f_min_sold)) }, singleLine = true, keyboardOptions = KeyboardOptions(keyboardType = androidx.compose.ui.text.input.KeyboardType.Number), modifier = Modifier.fillMaxWidth())
                            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                com.dalilacom.app.ui.common.AppButton(onClick = { vm.setAdvanced(advShop, advFrom, advTo, advSold.toIntOrNull() ?: 0); advOpen = false }, modifier = Modifier.weight(1f)) { Text(stringResource(R.string.store_f_apply)) }
                                if (ui.advancedOn) AppOutlinedButton(onClick = { advShop = ""; advFrom = ""; advTo = ""; advSold = ""; vm.setAdvanced("", "", "", 0); advOpen = false }, modifier = Modifier.weight(1f)) { Text(stringResource(R.string.store_f_clear)) }
                            }
                        }
                    }
                }
            }

            if (ui.loading) item { Box(Modifier.fillMaxWidth().padding(60.dp), contentAlignment = Alignment.Center) { CircularProgressIndicator() } }
            else if (ui.filtering) {
                item {
                    StoreCard {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            val title = when {
                                ui.byPhoto != null -> stringResource(R.string.photo_results_for, ui.byPhoto!!.title)
                                ui.query.isNotBlank() -> stringResource(R.string.store_results_for, ui.query)
                                ui.shopName.isNotBlank() -> stringResource(R.string.store_results_for, ui.shopName)
                                ui.auctionsOnly -> stringResource(R.string.auc_filter)
                                ui.dealsOnly -> stringResource(R.string.store_deals)
                                else -> ui.sections.firstOrNull { it.id == ui.section }?.label().orEmpty()
                            }
                            Text(title + if (ui.total > 0) "  ${ui.total}" else "", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.ExtraBold, modifier = Modifier.weight(1f))
                            if (ui.byPhoto == null) Box {
                                AppOutlinedButton(onClick = { sortOpen = true }, shape = RoundedCornerShape(6.dp)) { Text(stringResource(SORTS.first { it.first == ui.sort }.second), fontSize = 12.sp) }
                                DropdownMenu(expanded = sortOpen, onDismissRequest = { sortOpen = false }) {
                                    SORTS.forEach { (key, res) -> DropdownMenuItem(text = { Text(stringResource(res)) }, onClick = { vm.setSort(key); sortOpen = false }) }
                                }
                            }
                        }
                        Spacer(Modifier.height(12.dp))
                        ui.byPhoto?.let { seen ->
                            val bmp = remember(seen.bytes.size) { android.graphics.BitmapFactory.decodeByteArray(seen.bytes, 0, seen.bytes.size)?.asImageBitmap() }
                            Row(verticalAlignment = Alignment.CenterVertically) {
                                if (bmp != null) androidx.compose.foundation.Image(bitmap = bmp, contentDescription = null, contentScale = ContentScale.Crop, modifier = Modifier.size(52.dp).clip(RoundedCornerShape(8.dp)))
                                Spacer(Modifier.width(10.dp))
                                Text(stringResource(R.string.photo_seen) + ": " + seen.title, fontWeight = FontWeight.Bold)
                            }
                            Spacer(Modifier.height(12.dp))
                        }
                        if (ui.busy && ui.items.isEmpty()) Box(Modifier.fillMaxWidth().padding(40.dp), contentAlignment = Alignment.Center) { CircularProgressIndicator() }
                        else if (ui.items.isEmpty()) Text(stringResource(R.string.store_no_results), color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.fillMaxWidth().padding(40.dp))
                        else StoreProductGrid(ui.items, ui.justAdded, onOpenProduct, vm::addToCart)
                        if (ui.items.isNotEmpty() && ui.items.size < ui.total) {
                            Spacer(Modifier.height(16.dp))
                            AppOutlinedButton(onClick = vm::loadMore, enabled = !ui.busy, shape = RoundedCornerShape(4.dp), modifier = Modifier.fillMaxWidth()) { Text(stringResource(R.string.store_more)) }
                        }
                    }
                }
            } else {
                item {
                    StoreTop(
                        ui.banners, ui.bannerSeconds, ui.slots,
                        dealsUp = ui.deals.maxOfOrNull { it.offPercent() } ?: 0,
                        onDeals = { vm.seeAll("deals") },
                        onBookAd = onBookAd,
                        onPromo = onPromo,
                        onSlot = { sl -> if (sl.adId != null) vm.adClick(sl.adId); onOpenProduct(sl.product.id) },
                        onAdd = { vm.addToCart(it) },
                    ) { b ->
                        vm.bannerClick(b.id)
                        val value = b.target.value.orEmpty()
                        when (b.target.type) {
                            "product" -> if (value.isNotBlank()) onOpenProduct(value)
                            "section" -> if (value.isNotBlank()) vm.pickSection(value)
                            "shop" -> if (value.isNotBlank()) onOpenMerchant(value)
                            "deals" -> vm.seeAll("deals")
                            "url" -> if (value.startsWith("https://")) com.dalilacom.app.ui.common.ExternalBrowser.open(context, value)
                        }
                    }
                }
                item {
                    val offer = ui.adOffer
                    // the pitch on top, then the two choices side by side with the same size: the main one filled, the other outlined
                    Column(
                        Modifier.fillMaxWidth().padding(horizontal = 10.dp).clip(RoundedCornerShape(18.dp)).background(MaterialTheme.colorScheme.surfaceVariant).border(1.dp, MaterialTheme.colorScheme.outlineVariant, RoundedCornerShape(18.dp)).padding(16.dp),
                    ) {
                        Text(
                            if (offer != null) stringResource(R.string.ads_pitch, com.dalilacom.app.data.network.Usd.num(offer.fromCredits), offer.days) else stringResource(R.string.ads_pitch_generic),
                            color = MaterialTheme.colorScheme.onSurface, fontSize = 14.sp, lineHeight = 21.sp,
                        )
                        Spacer(Modifier.height(12.dp))
                        Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                            com.dalilacom.app.ui.common.AppButton(onClick = { onBookAd("space") }, modifier = Modifier.weight(1f)) {
                                Text(stringResource(R.string.ads_book_cta), fontWeight = FontWeight.Bold, maxLines = 1)
                            }
                            com.dalilacom.app.ui.common.AppOutlinedButton(onClick = { onBookAd("banner") }, modifier = Modifier.weight(1f)) {
                                Text(stringResource(R.string.ads_book_banner), fontWeight = FontWeight.Bold, maxLines = 1)
                            }
                        }
                    }
                }
                // departments as rounded tiles
                if (ui.sections.isNotEmpty()) item {
                    StoreCard {
                        LazyRow(horizontalArrangement = Arrangement.spacedBy(14.dp)) {
                            items(ui.sections, key = { it.id }) { s ->
                                Column(Modifier.width(72.dp).clickable { vm.pickSection(s.id) }, horizontalAlignment = Alignment.CenterHorizontally) {
                                    Box(Modifier.size(68.dp).clip(CircleShape).background(MaterialTheme.colorScheme.onSurface.copy(alpha = 0.06f)), contentAlignment = Alignment.Center) {
                                        if (s.image.isNotBlank()) AsyncImage(model = absoluteUrl(s.image), contentDescription = s.label(), contentScale = ContentScale.Crop, modifier = Modifier.fillMaxSize())
                                        else Text(s.icon, fontSize = 30.sp)
                                    }
                                    Spacer(Modifier.height(6.dp))
                                    Text(s.label(), fontSize = 12.sp, maxLines = 2, lineHeight = 14.sp, textAlign = androidx.compose.ui.text.style.TextAlign.Center)
                                }
                            }
                        }
                    }
                }
                if (ui.bestSellers.isEmpty() && ui.newest.isEmpty()) item {
                    StoreEmpty(onOpenStore = if (role == "MERCHANT") null else ({ scope.launch { if (container.authRepository.hasStoredSession()) onStartSelling() else onLogin() } }))
                }
                item { HomeSection(stringResource(R.string.store_best), "best", ui.bestSellers, ui.justAdded, onOpenProduct, vm::addToCart, vm::seeAll) }
                item { HomeSection(stringResource(R.string.store_deals), "deals", ui.deals, ui.justAdded, onOpenProduct, vm::addToCart, vm::seeAll) }
                item { HomeSection(stringResource(R.string.store_newest), "new", ui.newest, ui.justAdded, onOpenProduct, vm::addToCart, vm::seeAll) }
    // the invitations to sell sit below the products (2026-12-05): the store opens on things to buy, not on pitches to sellers
            item {
                StoreCard {
                    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        Text(stringResource(R.string.auc_sell_cta), fontWeight = FontWeight.ExtraBold)
                        Text(stringResource(R.string.auc_sell_cta_sub), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        com.dalilacom.app.ui.common.AppOutlinedButton(onClick = {
                            scope.launch {
                                if (!container.authRepository.hasStoredSession()) { onLogin(); return@launch }
                                container.merchantRepository.becomePersonalSeller().onSuccess { onAuctionSale() }.onFailure { e -> android.widget.Toast.makeText(context, e.message ?: "", android.widget.Toast.LENGTH_LONG).show() }
                            }
                        }, modifier = Modifier.fillMaxWidth()) { Text(stringResource(R.string.auc_sell_cta_btn)) }
                    }
                }
            }
            if (role == "CUSTOMER") item {
                StoreCard {
                    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        Text(stringResource(R.string.store_start_selling), fontWeight = FontWeight.ExtraBold)
                        Text(stringResource(R.string.profile_start_selling_sub), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        com.dalilacom.app.ui.common.AppOutlinedButton(onClick = onStartSelling, modifier = Modifier.fillMaxWidth()) { Text(stringResource(R.string.profile_register_merchant)) }
                    }
                }
            }
                item { com.dalilacom.app.ui.common.FollowUsButton(showNote = false, modifier = Modifier.fillMaxWidth().padding(vertical = 8.dp)) }
                item { com.dalilacom.app.ui.common.LegalLinks(Modifier.padding(bottom = 80.dp)) } // clear of the floating card button
            }
        }
    }
}

@Composable
private fun HomeSection(title: String, kind: String, items: List<StoreProductDto>, justAdded: String?, onOpen: (String) -> Unit, onAdd: (String) -> Unit, onSeeAll: (String) -> Unit) {
    if (items.isEmpty()) return
    StoreCard {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text(title, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.ExtraBold, modifier = Modifier.weight(1f))
            Text(stringResource(R.string.store_see_all) + " ›", color = MaterialTheme.colorScheme.onSurfaceVariant, fontSize = 13.sp, modifier = Modifier.clickable { onSeeAll(kind) })
        }
        Spacer(Modifier.height(12.dp))
        StoreProductGrid(items.take(6), justAdded, onOpen, onAdd)
    }
}

/** One of the small buttons above the slides: all the same height and shape, with the full touch area around them. */
@Composable
private fun StoreToolPill(onClick: () -> Unit, active: Boolean, modifier: Modifier = Modifier, content: @Composable androidx.compose.foundation.layout.RowScope.() -> Unit) {
    Surface(
        onClick = onClick, modifier = modifier, shape = RoundedCornerShape(18.dp), color = MaterialTheme.colorScheme.surface,
        border = BorderStroke(1.dp, if (active) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.outlineVariant),
    ) {
        Row(Modifier.heightIn(min = 36.dp).padding(horizontal = 12.dp), horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically, content = content)
    }
}

@Composable
private fun StoreTab(label: String, selected: Boolean, onClick: () -> Unit) {
    Column(Modifier.clickable(onClick = onClick).padding(top = 10.dp), horizontalAlignment = Alignment.CenterHorizontally) {
        Text(label, color = if (selected) MaterialTheme.colorScheme.onSurface else MaterialTheme.colorScheme.onSurfaceVariant, fontWeight = if (selected) FontWeight.ExtraBold else FontWeight.SemiBold, fontSize = 14.sp, maxLines = 1)
        Spacer(Modifier.height(7.dp))
        Box(Modifier.height(2.dp).fillMaxWidth().background(if (selected) MaterialTheme.colorScheme.primary else Color.Transparent))
    }
}

/** A drop-down of places with an "all" first entry. */
@Composable
private fun UnitPicker(allLabel: String, options: List<Pair<String, String>>, selectedId: String?, onSelect: (String?) -> Unit, modifier: Modifier = Modifier) {
    var open by remember { mutableStateOf(false) }
    Box(modifier) {
        AppOutlinedButton(onClick = { open = true }, shape = RoundedCornerShape(8.dp), modifier = Modifier.fillMaxWidth()) {
            Text(options.firstOrNull { it.first == selectedId }?.second ?: allLabel, maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
        DropdownMenu(expanded = open, onDismissRequest = { open = false }) {
            DropdownMenuItem(text = { Text(allLabel) }, onClick = { onSelect(null); open = false })
            options.forEach { (id, name) -> DropdownMenuItem(text = { Text(name) }, onClick = { onSelect(id); open = false }) }
        }
    }
}

/**
 * The top of the store: the big slides with the six spaces, which stand under them in two columns on a phone and at their two sides on a
 * wide screen, the same as on the website. A space is a shop's paid product or, while nobody rents it, introduces a section of the app.
 */
@Composable
internal fun StoreTop(
    banners: List<com.dalilacom.app.data.network.StoreBannerDto>,
    seconds: Int,
    slots: List<com.dalilacom.app.data.network.StoreSlotDto>,
    dealsUp: Int,
    onDeals: () -> Unit,
    onBookAd: (String) -> Unit,
    onPromo: (String) -> Unit,
    onSlot: (com.dalilacom.app.data.network.StoreSlotDto) -> Unit,
    onAdd: (String) -> Unit,
    onBanner: (com.dalilacom.app.data.network.StoreBannerDto) -> Unit,
) {
    val rented = slots.filter { it.ad } // only what a shop rents; every other space introduces a section of the app
    val side: @Composable (Modifier, IntRange) -> Unit = { m, range ->
        Column(m, verticalArrangement = Arrangement.spacedBy(10.dp)) {
            for (i in range) {
                val sl = rented.getOrNull(i)
                if (sl != null) AdSlot(sl, onOpen = { onSlot(sl) }, onAdvertise = { onBookAd("space") }, onAdd = { onAdd(sl.product.id) })
                else PromoTile(i, onClick = { onPromo(STORE_PROMOS[i % STORE_PROMOS.size].key) })
            }
        }
    }
    val slides: @Composable (Modifier) -> Unit = { m -> BannerPager(m, banners, seconds, dealsUp, onDeals, onInvite = { onBookAd("banner") }, onPromo = onPromo, onClick = onBanner) }
    androidx.compose.foundation.layout.BoxWithConstraints(Modifier.fillMaxWidth().padding(horizontal = 10.dp)) {
        if (maxWidth >= 840.dp) {
            val sideWidth = (maxWidth - 20.dp) / 5.2f
            Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                side(Modifier.width(sideWidth), 0..2)
                slides(Modifier.weight(1f).height(sideWidth / SPACE_RATIO * 3 + 20.dp))
                side(Modifier.width(sideWidth), 3..5)
            }
        } else Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
            // larger letters (the phone's own setting) get a little more room, so no word is cut
            slides(Modifier.fillMaxWidth().height(232.dp * androidx.compose.ui.platform.LocalDensity.current.fontScale.coerceIn(1f, 1.35f)))
            Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                side(Modifier.weight(1f), 0..2)
                side(Modifier.weight(1f), 3..5)
            }
        }
    }
}

/**
 * The big slides: the Dalilacom brand slide first (the logo drifts in and floats), then the admin's banners, or the deals
 * invitation while there are none. They change by themselves every few seconds; swipe to change by hand.
 */
@OptIn(androidx.compose.foundation.ExperimentalFoundationApi::class)
@Composable
private fun BannerPager(modifier: Modifier, banners: List<com.dalilacom.app.data.network.StoreBannerDto>, seconds: Int, dealsUp: Int, onDeals: () -> Unit, onInvite: () -> Unit, onPromo: (String) -> Unit, onClick: (com.dalilacom.app.data.network.StoreBannerDto) -> Unit) {
    val middle = banners.size
    val promoKeys = listOf("accounting", "hr", "responder", "map", "card")
    val invite = banners.size < 3 // the last slide invites people to the big banner space
    val count = 1 + middle + promoKeys.size + (if (invite) 1 else 0)
    val pager = androidx.compose.foundation.pager.rememberPagerState { count }
    LaunchedEffect(count, seconds) {
        while (true) {
            kotlinx.coroutines.delay(maxOf(2, seconds) * 1000L)
            pager.animateScrollToPage((pager.currentPage + 1) % count)
        }
    }
    Box(modifier.clip(RoundedCornerShape(8.dp))) {
        androidx.compose.foundation.pager.HorizontalPager(state = pager, modifier = Modifier.fillMaxSize()) { page ->
            if (page == 0) BrandSlide(active = pager.currentPage == 0, onClick = onDeals)
            else if (invite && page == count - 1) InviteSlide(onInvite)
            else if (page <= middle) BannerSlide(banners[page - 1], onClick)
            else PromoSlide(promoKeys[page - 1 - middle]) { onPromo(promoKeys[page - 1 - middle]) }
        }
        Row(Modifier.align(Alignment.BottomCenter).padding(bottom = 8.dp), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            repeat(count) { i ->
                Box(Modifier.height(7.dp).width(if (i == pager.currentPage) 20.dp else 7.dp).background(Color.White.copy(alpha = if (i == pager.currentPage) 1f else 0.55f), RoundedCornerShape(4.dp)))
            }
        }
    }
}

/** One of the admin's banners: the picture (or the colour) and the words. */
@Composable
private fun BannerSlide(b: com.dalilacom.app.data.network.StoreBannerDto, onClick: (com.dalilacom.app.data.network.StoreBannerDto) -> Unit) {
    val colors = when (b.bg) {
        "black" -> listOf(Color(0xFF111111), Color(0xFF3A3A3A))
        "blue" -> listOf(Color(0xFF1E6FE0), Color(0xFF12B3D6))
        "green" -> listOf(Color(0xFF1E8A3A), Color(0xFF7BCF5A))
        "purple" -> listOf(Color(0xFF5B2BD6), Color(0xFFC04BD6))
        "gold" -> listOf(Color(0xFFD98A00), Color(0xFFF5C542))
        else -> listOf(Color(0xFFF48050), Color(0xFFE0653A), Color(0xFFC4552B))
    }
    val ink = if (b.bg == "gold") Color(0xFF1B1200) else Color.White
    Box(Modifier.fillMaxSize().clickable { onClick(b) }.background(Brush.linearGradient(colors))) {
        b.imageUrl?.let { url ->
            AsyncImage(model = if (url.startsWith("/")) absoluteUrl(url) else url, contentDescription = b.title, contentScale = ContentScale.Crop, modifier = Modifier.fillMaxSize())
            Box(Modifier.fillMaxSize().background(Brush.horizontalGradient(listOf(Color(0x00000000), Color(0x8C000000)))))
        }
        Column(Modifier.align(Alignment.CenterStart).padding(horizontal = 20.dp).fillMaxWidth(0.72f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
            Text(b.title, color = if (b.imageUrl != null) Color.White else ink, fontWeight = FontWeight.Black, fontSize = 24.sp, lineHeight = 28.sp)
            b.subtitle?.takeIf { it.isNotBlank() }?.let { Text(it, color = if (b.imageUrl != null) Color.White else ink, fontWeight = FontWeight.Bold, fontSize = 14.sp) }
            b.buttonText?.takeIf { it.isNotBlank() }?.let { Text(it, color = Color.White, fontWeight = FontWeight.Bold, fontSize = 13.sp, modifier = Modifier.padding(top = 6.dp).background(Color.Black, RoundedCornerShape(3.dp)).padding(horizontal = 18.dp, vertical = 8.dp)) }
        }
    }
}

/** The frosted panel of a slide's words, at the side the reading starts. */
@Composable
private fun com.dalilacom.app.ui.common.GlassPhotoScope.slideGlass(): Modifier =
    Modifier.glass(16.dp, tint = Color.White.copy(alpha = if (com.dalilacom.app.ui.theme.LocalDarkTheme.current) 0.5f else 0.26f), edge = Color.White.copy(alpha = 0.5f)).padding(start = 16.dp, end = 16.dp, top = 12.dp, bottom = 14.dp)

/** The heading, the line under it and the button of a slide, dark on the glass. */
@Composable
private fun SlideWords(title: String, sub: String, button: String, badge: String? = null, narrow: Boolean = false, titleMod: Modifier = Modifier, buttonMod: Modifier = Modifier) {
    val small = narrow && AppStrings.language != "ar" // beside the logo the other languages say it in longer words: slightly smaller letters, as on the website
    val glow = com.dalilacom.app.ui.common.GlassGlow
    val ink = com.dalilacom.app.ui.common.GlassInk
    if (badge != null) Text(badge, color = Color.White, fontWeight = FontWeight.ExtraBold, fontSize = 11.sp, lineHeight = 16.sp, maxLines = 1, modifier = Modifier.padding(bottom = 4.dp).background(StoreBrand, RoundedCornerShape(50)).padding(horizontal = 10.dp, vertical = 2.dp))
    Column(titleMod) {
        // a long word with a hyphen ("Dalilacom-Mitgliedskarte") goes on to the next line there, not at its last letter
        Text(title.replace("-", "-\u200B"), color = ink, fontWeight = FontWeight.Black, fontSize = if (small) 17.sp else 19.sp, lineHeight = if (small) 22.sp else 24.sp, maxLines = 3, overflow = TextOverflow.Ellipsis, style = glow)
        Text(sub, color = ink, fontWeight = FontWeight.Black, fontSize = if (small) 12.5.sp else 13.5.sp, lineHeight = if (small) 17.sp else 19.sp, maxLines = 4, overflow = TextOverflow.Ellipsis, style = glow)
    }
    Text(button, color = Color.White, fontWeight = FontWeight.Bold, fontSize = 13.sp, lineHeight = 17.sp, maxLines = 2, textAlign = androidx.compose.ui.text.style.TextAlign.Center, modifier = Modifier.padding(top = 10.dp).then(buttonMod).background(StoreBrand, RoundedCornerShape(50)).padding(horizontal = 20.dp, vertical = 7.dp))
}

/** The white logo on its own darker glass, so it reads on any photo. */
@Composable
private fun com.dalilacom.app.ui.common.GlassPhotoScope.SlideLogo(description: String?, motion: Modifier = Modifier) {
    // the Arabic logo stands tall, the other languages' one is a wide line: each keeps its own shape within the same width
    Box(Modifier.glass(16.dp, tint = Color(0xFF1C100B).copy(alpha = 0.45f)).padding(10.dp)) {
        androidx.compose.foundation.Image(painterResource(R.drawable.brand_logo_full_white), contentDescription = description, contentScale = ContentScale.Fit, modifier = Modifier.width(78.dp).then(motion))
    }
}

/** The Dalilacom slide: the logo drifting in and floating, the line rising (replays every time it comes back). */
@Composable
private fun BrandSlide(active: Boolean, onClick: () -> Unit) {
    var shown by remember { mutableStateOf(false) }
    LaunchedEffect(active) { shown = active }
    val ease = androidx.compose.animation.core.FastOutSlowInEasing
    val logoIn by androidx.compose.animation.core.animateFloatAsState(if (shown) 1f else 0f, androidx.compose.animation.core.tween(900, easing = ease), label = "logoIn")
    val textIn by androidx.compose.animation.core.animateFloatAsState(if (shown) 1f else 0f, androidx.compose.animation.core.tween(800, delayMillis = if (shown) 250 else 0, easing = ease), label = "textIn")
    val btnIn by androidx.compose.animation.core.animateFloatAsState(if (shown) 1f else 0f, androidx.compose.animation.core.tween(800, delayMillis = if (shown) 550 else 0, easing = ease), label = "btnIn")
    val loop = androidx.compose.animation.core.rememberInfiniteTransition(label = "brandLoop")
    val float by loop.animateFloat(0f, 1f, androidx.compose.animation.core.infiniteRepeatable(androidx.compose.animation.core.tween(4200, easing = ease), androidx.compose.animation.core.RepeatMode.Reverse), label = "float")
    com.dalilacom.app.ui.common.GlassPhoto(R.drawable.store_boutique_photo, Modifier.fillMaxSize().clickable(onClick = onClick)) {
        Row(Modifier.align(Alignment.CenterStart).padding(start = 12.dp, end = 12.dp, bottom = 12.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            this@GlassPhoto.SlideLogo("DALILACOM", Modifier.graphicsLayer {
                alpha = logoIn
                val sc = 0.86f + 0.14f * logoIn
                scaleX = sc; scaleY = sc
                translationY = (1f - logoIn) * 18.dp.toPx() - float * 5.dp.toPx()
            })
            Column(Modifier.weight(1f, fill = false).then(this@GlassPhoto.slideGlass())) {
                SlideWords(
                    stringResource(R.string.store_brand_tag1), stringResource(R.string.store_brand_tag2), stringResource(R.string.store_shop_now), narrow = true,
                    titleMod = Modifier.graphicsLayer { alpha = textIn; translationY = (1f - textIn) * 14.dp.toPx() },
                    buttonMod = Modifier.graphicsLayer { alpha = btnIn; translationY = (1f - btnIn) * 14.dp.toPx() },
                )
            }
        }
    }
}

/** A big slide that introduces one section of the app; the paid ones say they have a free plan. */
@Composable
internal fun PromoSlide(key: String, onClick: () -> Unit) {
    val promo = STORE_PROMOS.first { it.key == key }
    val badge = promoBadge(key)
    com.dalilacom.app.ui.common.GlassPhoto(promo.photo, Modifier.fillMaxSize().clickable(onClick = onClick)) {
        Box(Modifier.align(Alignment.CenterStart).fillMaxWidth(0.74f).padding(start = 12.dp, bottom = 12.dp)) {
            Column(this@GlassPhoto.slideGlass()) {
                SlideWords(stringResource(promo.title), stringResource(promo.sub), stringResource(if (badge != null) R.string.promo_start else R.string.promo_open), badge)
            }
        }
    }
}

/** The last hero slide: an invitation to the big banner space. */
@Composable
internal fun InviteSlide(onClick: () -> Unit) {
    com.dalilacom.app.ui.common.GlassPhoto(R.drawable.promo_invite_photo, Modifier.fillMaxSize().clickable(onClick = onClick)) {
        Row(Modifier.align(Alignment.CenterStart).padding(start = 12.dp, end = 12.dp, bottom = 12.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            this@GlassPhoto.SlideLogo(null)
            Column(Modifier.weight(1f, fill = false).then(this@GlassPhoto.slideGlass())) {
                SlideWords(stringResource(R.string.ads_invite_t), stringResource(R.string.ads_invite_s), stringResource(R.string.ads_book_banner), narrow = true)
            }
        }
    }
}

/** "A month free", "14 days free"... for a number of free days. */
@Composable
internal fun freeDaysText(days: Int): String = when {
    days == 30 -> stringResource(R.string.promo_free_1m)
    days == 60 -> stringResource(R.string.promo_free_2m)
    days > 0 && days % 30 == 0 -> stringResource(R.string.promo_free_months, days / 30)
    else -> stringResource(R.string.promo_free_days, days)
}

/** The badge of a section's tile: the free period of the offer, or null when there is none. */
@Composable
private fun promoBadge(key: String): String? = when (key) {
    "accounting", "hr", "responder" -> stringResource(R.string.promo_free3)
    else -> null
}

private class StorePromo(val key: String, @androidx.annotation.DrawableRes val photo: Int, @androidx.annotation.StringRes val title: Int, @androidx.annotation.StringRes val sub: Int)

/** What the spaces nobody rents show: the app's own sections, so the store is never empty. */
private val STORE_PROMOS = listOf(
    StorePromo("map", R.drawable.store_boutique_photo, R.string.promo_map_t, R.string.promo_map_s),
    StorePromo("deals", R.drawable.promo_deals_photo, R.string.promo_deals_t, R.string.promo_deals_s),
    StorePromo("card", R.drawable.promo_card_photo, R.string.promo_card_t, R.string.promo_card_s),
    StorePromo("accounting", R.drawable.accounting_exec_photo, R.string.promo_accounting_t, R.string.promo_accounting_s),
    StorePromo("hr", R.drawable.hr_team_photo, R.string.promo_hr_t, R.string.promo_hr_s),
    StorePromo("responder", R.drawable.responder_owner_photo, R.string.promo_responder_t, R.string.promo_responder_s),
)

/** The shape of the six spaces beside (or under) the slides: the same as on the website. */
private const val SPACE_RATIO = 16f / 9.4f

/** The brand colour of the buttons and badges on the photos. */
private val StoreBrand = Color(0xFFC4552B)

/** A space nobody rents: a photo that shows one section of the app, with its name on a strip of glass; it opens the section. */
@Composable
private fun PromoTile(i: Int, onClick: () -> Unit) {
    val promo = STORE_PROMOS[i % STORE_PROMOS.size]
    val badge = promoBadge(promo.key)
    com.dalilacom.app.ui.common.GlassPhoto(promo.photo, Modifier.fillMaxWidth().aspectRatio(SPACE_RATIO).clip(RoundedCornerShape(8.dp)).clickable(onClick = onClick)) {
        // the paid sections say on the tile that they have a free plan
        if (badge != null) Text(badge, color = Color.White, fontWeight = FontWeight.ExtraBold, fontSize = 10.sp, lineHeight = 15.sp, maxLines = 1, modifier = Modifier.align(Alignment.TopEnd).padding(6.dp).background(StoreBrand, RoundedCornerShape(50)).padding(horizontal = 8.dp, vertical = 2.dp))
        Column(Modifier.align(Alignment.BottomCenter).fillMaxWidth().glass(0.dp, tint = Color.White.copy(alpha = if (com.dalilacom.app.ui.theme.LocalDarkTheme.current) 0.66f else 0.46f), edge = Color.White.copy(alpha = 0.5f)).padding(horizontal = 10.dp, vertical = 5.dp)) {
            Text(stringResource(promo.title), color = com.dalilacom.app.ui.common.GlassInk, fontWeight = FontWeight.ExtraBold, fontSize = 12.5.sp, lineHeight = 16.sp, maxLines = 2, overflow = TextOverflow.Ellipsis, style = com.dalilacom.app.ui.common.GlassGlow)
            Text(stringResource(if (badge != null) R.string.promo_start else R.string.promo_open), color = com.dalilacom.app.ui.common.GlassLink, fontWeight = FontWeight.Black, fontSize = 11.5.sp, lineHeight = 15.sp, maxLines = 1, style = com.dalilacom.app.ui.common.GlassGlow, modifier = Modifier.align(Alignment.End))
        }
    }
}

/** One advertising space. */
@Composable
private fun AdSlot(sl: com.dalilacom.app.data.network.StoreSlotDto, onOpen: () -> Unit, onAdvertise: () -> Unit, onAdd: () -> Unit) {
    val p = sl.product
    Box(Modifier.fillMaxWidth().aspectRatio(SPACE_RATIO).clip(RoundedCornerShape(8.dp)).clickable(onClick = onOpen)) {
        if (sl.creativeUrl != null) AsyncImage(model = com.dalilacom.app.data.network.absoluteUrl(sl.creativeUrl), contentDescription = p.name, contentScale = ContentScale.Crop, modifier = Modifier.fillMaxSize())
        else StorePic(p, Modifier.fillMaxSize(), emojiSize = 44.sp)
        if (sl.ad) Text(stringResource(R.string.ads_tag), color = Color.White, fontSize = 10.5.sp, fontWeight = FontWeight.Bold, modifier = Modifier.align(Alignment.TopStart).padding(6.dp).background(Color(0xC7000000), RoundedCornerShape(3.dp)).padding(horizontal = 7.dp, vertical = 2.dp))
        else Text(stringResource(R.string.ads_here), color = Color(0xFF111111), fontSize = 10.5.sp, fontWeight = FontWeight.Bold, modifier = Modifier.align(Alignment.TopStart).padding(6.dp).background(Color(0xEBFFFFFF), RoundedCornerShape(3.dp)).clickable(onClick = onAdvertise).padding(horizontal = 7.dp, vertical = 2.dp))
        Column(Modifier.align(Alignment.BottomStart).fillMaxWidth().background(Brush.verticalGradient(listOf(Color(0x00000000), Color(0xB8000000)))).padding(start = 8.dp, end = 40.dp, top = 16.dp, bottom = 6.dp)) {
            Row(verticalAlignment = Alignment.Bottom) {
                Text(com.dalilacom.app.ui.common.storePrice(p, p.memberDiscountEnabled && p.memberPriceCents != null), color = Color.White, fontWeight = FontWeight.ExtraBold, fontSize = 14.sp)
                if (p.offPercent() > 0) Text("  -${p.offPercent()}%", color = StoreSale, fontWeight = FontWeight.ExtraBold, fontSize = 11.sp)
            }
            Text(p.name, color = Color.White.copy(alpha = 0.92f), fontSize = 11.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
        Surface(onClick = onAdd, shape = CircleShape, color = Color.White, contentColor = Color(0xFF111111), shadowElevation = 3.dp, modifier = Modifier.align(Alignment.BottomEnd).padding(6.dp).size(28.dp)) {
            Box(contentAlignment = Alignment.Center) { Icon(Icons.Outlined.ShoppingBag, contentDescription = null, modifier = Modifier.size(16.dp)) }
        }
    }
}

/** The store with nothing to show in this country yet: an icon, one line on why, one line on what to do, and the way to do it. */
@Composable
internal fun StoreEmpty(onOpenStore: (() -> Unit)?) {
    val scheme = MaterialTheme.colorScheme
    val shape = RoundedCornerShape(12.dp)
    Column(
        Modifier.fillMaxWidth().padding(horizontal = 10.dp).clip(shape).background(scheme.surface).border(1.dp, scheme.outlineVariant, shape).padding(horizontal = 20.dp, vertical = 36.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Box(Modifier.size(56.dp).background(scheme.primary.copy(alpha = 0.10f), RoundedCornerShape(16.dp)), contentAlignment = Alignment.Center) {
            Icon(Icons.Outlined.ShoppingBag, contentDescription = null, tint = Color(0xFFC4552B), modifier = Modifier.size(28.dp))
        }
        Spacer(Modifier.height(12.dp))
        Text(stringResource(R.string.store_empty_t), color = scheme.onSurface, fontWeight = FontWeight.ExtraBold, fontSize = 16.sp, textAlign = androidx.compose.ui.text.style.TextAlign.Center)
        Spacer(Modifier.height(6.dp))
        Text(stringResource(R.string.store_empty_s), color = scheme.onSurfaceVariant, fontSize = 13.sp, lineHeight = 20.sp, textAlign = androidx.compose.ui.text.style.TextAlign.Center)
        // whoever has no shop yet can be the first one here (the same button as on the website)
        if (onOpenStore != null) {
            Spacer(Modifier.height(16.dp))
            AppButton(onClick = onOpenStore) { Text(stringResource(R.string.profile_open_online_store), fontWeight = FontWeight.Bold) }
        }
    }
}
