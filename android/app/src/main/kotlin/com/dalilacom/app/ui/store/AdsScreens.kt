package com.dalilacom.app.ui.store

import com.dalilacom.app.ui.common.AppButton
import com.dalilacom.app.ui.common.AppOutlinedButton
import com.dalilacom.app.ui.common.AppTextButton
import com.dalilacom.app.ui.common.Hint

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.draw.clip
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.background
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.lifecycle.viewmodel.initializer
import androidx.lifecycle.viewmodel.viewModelFactory
import com.dalilacom.app.R
import com.dalilacom.app.data.AppContainer
import com.dalilacom.app.data.network.AdPackageDto
import com.dalilacom.app.data.network.MyAdDto
import com.dalilacom.app.data.network.ProductDto
import com.dalilacom.app.data.repository.ProductRepository
import com.dalilacom.app.data.repository.StoreRepository
import com.dalilacom.app.ui.i18n.AppStrings
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import java.time.LocalDate
import java.time.ZoneId

/* ---------------- renting a space ---------------- */

data class AdBookUi(
    val loading: Boolean = true,
    val kind: String = "space",
    val bannerPackages: List<AdPackageDto> = emptyList(),
    val bannerDays: Int = 0,
    val phone: String = "",
    val whatsapp: String = "",
    val note: String = "",
    val bannerDone: Boolean = false,
    val packages: List<AdPackageDto> = emptyList(),
    val creditName: String = "",
    val balance: Int = 0,
    val autoApprove: Boolean = false,
    val products: List<ProductDto> = emptyList(),
    val productId: String = "",
    val days: Int = 0,
    val avail: List<com.dalilacom.app.data.network.AdDayDto> = emptyList(),
    val startDate: String? = null,
    val startDay: Int = 0, // 0 = now, 1 = tomorrow ...
    val busy: Boolean = false,
    val error: String? = null,
    val done: Boolean = false,
    val sizes: com.dalilacom.app.data.network.AdSizesDto = com.dalilacom.app.data.network.AdSizesDto(),
    /** The booking was made but its picture did not go up (it can be sent from "my ads"). */
    val pictureProblem: Boolean = false,
)

class AdBookViewModel(private val store: StoreRepository, private val products: ProductRepository, private val merchants: com.dalilacom.app.data.repository.MerchantRepository, initialKind: String) : ViewModel() {
    private val _ui = MutableStateFlow(AdBookUi(kind = initialKind))
    val ui: StateFlow<AdBookUi> = _ui.asStateFlow()

    init {
        viewModelScope.launch {
            val pk = store.adPackages()
            val mine = products.getMyProducts().filter { it.isActive && it.stock > 0 }
            val me = merchants.getMerchantMe()
            _ui.value = AdBookUi(
                loading = false,
                kind = initialKind,
                bannerPackages = pk?.bannerPackages?.sortedBy { it.days }.orEmpty(),
                bannerDays = pk?.bannerPackages?.minByOrNull { it.days }?.days ?: 0,
                phone = me?.phone.orEmpty(),
                whatsapp = me?.whatsapp.orEmpty(),
                packages = pk?.packages?.sortedBy { it.days }.orEmpty(),
                creditName = pk?.creditName.orEmpty(),
                balance = pk?.balance ?: 0,
                autoApprove = pk?.autoApprove ?: false,
                products = mine,
                days = pk?.packages?.minByOrNull { it.days }?.days ?: 0,
                sizes = pk?.sizes ?: com.dalilacom.app.data.network.AdSizesDto(),
            )
            loadAvail()
        }
    }

    fun setKind(k: String) = _ui.update { it.copy(kind = k, error = null) }
    fun pickBannerDays(d: Int) = _ui.update { it.copy(bannerDays = d) }
    fun setPhone(v: String) = _ui.update { it.copy(phone = v) }
    fun setWhatsapp(v: String) = _ui.update { it.copy(whatsapp = v) }
    fun setNote(v: String) = _ui.update { it.copy(note = v) }

    fun bookBanner(picture: ByteArray? = null) {
        val s = _ui.value
        if (s.bannerDays == 0 || s.phone.isBlank() || s.busy) return
        _ui.update { it.copy(busy = true, error = null) }
        val start = if (s.startDay == 0) null else LocalDate.now().plusDays(s.startDay.toLong()).atStartOfDay(ZoneId.systemDefault()).toInstant().toString()
        viewModelScope.launch {
            store.bookBanner(s.bannerDays, s.phone.trim(), start, s.whatsapp.trim(), s.note.trim())
                .onSuccess { booking ->
                    val problem = picture != null && store.uploadAdPicture("banner", booking.id, picture).isFailure
                    _ui.update { it.copy(busy = false, bannerDone = true, pictureProblem = problem) }
                }
                .onFailure { e -> _ui.update { it.copy(busy = false, error = e.message) } }
        }
    }

    fun pickProduct(id: String) = _ui.update { it.copy(productId = id) }
    fun pickDays(days: Int) { _ui.update { it.copy(days = days, avail = emptyList()) }; loadAvail() }
    fun pickStart(day: Int) = _ui.update { it.copy(startDay = day) }
    /** A day chosen on the calendar (today means "now"). */
    fun pickStartDate(date: String?) = _ui.update { it.copy(startDate = date, error = null) }

    fun loadAvail() {
        val days = _ui.value.days
        if (days == 0) return
        viewModelScope.launch {
            val list = store.adAvailability(days)
            _ui.update { if (it.days == days) it.copy(avail = list) else it }
        }
    }

    fun book(picture: ByteArray? = null) {
        val s = _ui.value
        if (s.productId.isBlank() || s.days == 0 || s.busy) return
        _ui.update { it.copy(busy = true, error = null) }
        val start = s.startDate // a date (YYYY-MM-DD) from the calendar, or null = now
        viewModelScope.launch {
            store.bookAd(s.productId, s.days, start)
                .onSuccess { booking ->
                    val problem = picture != null && store.uploadAdPicture("space", booking.id, picture).isFailure
                    // a picture sent with it waits to be looked at, even when the booking was approved by itself
                    _ui.update { it.copy(busy = false, done = true, pictureProblem = problem, autoApprove = it.autoApprove && picture == null) }
                }
                .onFailure { e -> _ui.update { it.copy(busy = false, error = e.message) } }
        }
    }
}

@Composable
fun AdBookScreen(container: AppContainer, kind: String = "space", onBack: () -> Unit, onWallet: () -> Unit, onMyAds: () -> Unit) {
    val vm: AdBookViewModel = viewModel(factory = viewModelFactory { initializer { AdBookViewModel(container.storeRepository, container.productRepository, container.merchantRepository, kind) } })
    val ui by vm.ui.collectAsState()
    var spacePicture by remember { mutableStateOf<AdPicture?>(null) }
    var bannerPicture by remember { mutableStateOf<AdPicture?>(null) }
    Column(Modifier.fillMaxSize()) {
        AppTextButton(onClick = onBack, modifier = Modifier.padding(start = 8.dp, top = 8.dp)) { Text("‹  " + stringResource(R.string.store_back)) }
        if (ui.loading) { Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) { CircularProgressIndicator() }; return@Column }
        Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(horizontal = 16.dp).padding(bottom = 24.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            Text(stringResource(R.string.ads_book_title), style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.ExtraBold)
            if (!ui.done && !ui.bannerDone) Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                listOf("space" to R.string.ads_kind_space, "banner" to R.string.ads_kind_banner).forEach { (k, label) ->
                    val on = ui.kind == k
                    Surface(onClick = { vm.setKind(k) }, modifier = Modifier.weight(1f), shape = RoundedCornerShape(12.dp), border = BorderStroke(2.dp, if (on) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.outlineVariant), color = if (on) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.surface, contentColor = if (on) MaterialTheme.colorScheme.onPrimary else MaterialTheme.colorScheme.onSurface) {
                        Box(Modifier.padding(vertical = 12.dp), contentAlignment = Alignment.Center) { Text(stringResource(label), fontWeight = FontWeight.ExtraBold) }
                    }
                }
            }
            if (ui.kind == "banner") { BannerBookingForm(ui, vm, bannerPicture, { bannerPicture = it }, onWallet, onMyAds); return@Column }
            if (ui.done) {
                Surface(shape = RoundedCornerShape(10.dp), color = MaterialTheme.colorScheme.primaryContainer) {
                    Text(stringResource(if (ui.autoApprove) R.string.ads_done_live else R.string.ads_done_waiting), modifier = Modifier.padding(14.dp), color = MaterialTheme.colorScheme.onPrimaryContainer)
                }
                if (ui.pictureProblem) Text(stringResource(R.string.ads_img_later), color = MaterialTheme.colorScheme.error)
                AppButton(onClick = onMyAds, shape = RoundedCornerShape(4.dp), modifier = Modifier.fillMaxWidth()) { Text(stringResource(R.string.profile_my_ads)) }
                return@Column
            }
            Text(stringResource(R.string.ads_book_sub), color = MaterialTheme.colorScheme.onSurfaceVariant)
            if (ui.products.isEmpty()) { Text(stringResource(R.string.ads_no_products), color = MaterialTheme.colorScheme.error); return@Column }

            Text(stringResource(R.string.ads_pick_product), fontWeight = FontWeight.Bold)
            var productOpen by remember { mutableStateOf(false) }
            Box {
                AppOutlinedButton(onClick = { productOpen = true }, shape = RoundedCornerShape(8.dp), modifier = Modifier.fillMaxWidth()) {
                    Text(ui.products.firstOrNull { it.id == ui.productId }?.name ?: "—", maxLines = 1, overflow = TextOverflow.Ellipsis)
                }
                DropdownMenu(expanded = productOpen, onDismissRequest = { productOpen = false }) {
                    ui.products.forEach { p -> DropdownMenuItem(text = { Text(p.name) }, onClick = { vm.pickProduct(p.id); productOpen = false }) }
                }
            }

            Text(stringResource(R.string.ads_pick_days), fontWeight = FontWeight.Bold)
            LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                items(ui.packages, key = { it.days }) { p ->
                    val on = ui.days == p.days
                    Surface(
                        onClick = { vm.pickDays(p.days) },
                        shape = RoundedCornerShape(10.dp),
                        border = BorderStroke(2.dp, if (on) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.outlineVariant),
                        color = if (on) MaterialTheme.colorScheme.primary.copy(alpha = 0.08f) else MaterialTheme.colorScheme.surface,
                    ) {
                        Column(Modifier.padding(horizontal = 18.dp, vertical = 12.dp), horizontalAlignment = Alignment.CenterHorizontally) {
                            Text(stringResource(R.string.ads_days_n, p.days), fontWeight = FontWeight.ExtraBold)
                            Text(com.dalilacom.app.data.network.Usd.text(p.credits), fontSize = 12.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        }
                    }
                }
            }

            Text(stringResource(R.string.ads_pick_start), fontWeight = FontWeight.Bold)
            AdCalendar(ui.avail, ui.startDate, onPick = vm::pickStartDate)
            AdPicturePicker(ui.sizes.space.width, ui.sizes.space.height, spacePicture) { spacePicture = it }

            val chosen = ui.packages.firstOrNull { it.days == ui.days }
            val enough = chosen == null || ui.balance >= chosen.credits
            Surface(shape = RoundedCornerShape(10.dp), color = MaterialTheme.colorScheme.surface, border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant)) {
                Column(Modifier.fillMaxWidth().padding(14.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    Row { Text(stringResource(R.string.ads_your_balance), Modifier.weight(1f)); Text(com.dalilacom.app.data.network.Usd.text(ui.balance), fontWeight = FontWeight.Bold) }
                    if (chosen != null) Row { Text(stringResource(R.string.ads_price), Modifier.weight(1f)); Text(com.dalilacom.app.data.network.Usd.text(chosen.credits), fontWeight = FontWeight.ExtraBold, color = MaterialTheme.colorScheme.primary) }
                    if (!ui.autoApprove) Text(stringResource(R.string.ads_review_note), fontSize = 12.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
            }
            ui.error?.let { Text(it, color = MaterialTheme.colorScheme.error) }
            if (!enough) AppOutlinedButton(onClick = onWallet, shape = RoundedCornerShape(4.dp), modifier = Modifier.fillMaxWidth()) { Text(stringResource(R.string.ads_top_up)) }
            AppButton(
                onClick = { vm.book(spacePicture?.bytes) },
                enabled = ui.productId.isNotBlank() && ui.days != 0 && !ui.busy && enough,
                shape = RoundedCornerShape(4.dp),
                modifier = Modifier.fillMaxWidth(),
            ) { Text(stringResource(if (ui.busy) R.string.ads_booking else R.string.ads_book)) }
        }
    }
}

/** A big banner: choose the length, leave a number, pay; the team calls to agree what the banner says. */
@Composable
private fun BannerBookingForm(ui: AdBookUi, vm: AdBookViewModel, picture: AdPicture?, onPicture: (AdPicture?) -> Unit, onWallet: () -> Unit, onMyAds: () -> Unit) {
    if (ui.bannerDone) {
        Surface(shape = RoundedCornerShape(10.dp), color = MaterialTheme.colorScheme.primaryContainer) {
            Text(stringResource(R.string.ads_banner_done), modifier = Modifier.padding(14.dp), color = MaterialTheme.colorScheme.onPrimaryContainer)
        }
        if (ui.pictureProblem) Text(stringResource(R.string.ads_img_later), color = MaterialTheme.colorScheme.error)
        AppButton(onClick = onMyAds, shape = RoundedCornerShape(4.dp), modifier = Modifier.fillMaxWidth()) { Text(stringResource(R.string.profile_my_ads)) }
        return
    }
    if (ui.bannerPackages.isEmpty()) { Text(stringResource(R.string.ads_no_banner_packs), color = MaterialTheme.colorScheme.error); return }
    Text(stringResource(R.string.ads_banner_sub), color = MaterialTheme.colorScheme.onSurfaceVariant)
    Text(stringResource(R.string.ads_pick_days), fontWeight = FontWeight.Bold)
    LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        items(ui.bannerPackages, key = { it.days }) { p ->
            val on = ui.bannerDays == p.days
            Surface(
                onClick = { vm.pickBannerDays(p.days) },
                shape = RoundedCornerShape(10.dp),
                border = BorderStroke(2.dp, if (on) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.outlineVariant),
                color = if (on) MaterialTheme.colorScheme.primary.copy(alpha = 0.08f) else MaterialTheme.colorScheme.surface,
            ) {
                Column(Modifier.padding(horizontal = 18.dp, vertical = 12.dp), horizontalAlignment = Alignment.CenterHorizontally) {
                    Text(stringResource(R.string.ads_days_n, p.days), fontWeight = FontWeight.ExtraBold)
                    Text(com.dalilacom.app.data.network.Usd.text(p.credits), fontSize = 12.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
            }
        }
    }
    Text(stringResource(R.string.ads_pick_start), fontWeight = FontWeight.Bold)
    var startOpen by remember { mutableStateOf(false) }
    Box {
        AppOutlinedButton(onClick = { startOpen = true }, shape = RoundedCornerShape(8.dp), modifier = Modifier.fillMaxWidth()) { Text(startLabel(ui.startDay)) }
        DropdownMenu(expanded = startOpen, onDismissRequest = { startOpen = false }) {
            (0..14).forEach { d -> DropdownMenuItem(text = { Text(startLabel(d)) }, onClick = { vm.pickStart(d); startOpen = false }) }
        }
    }
    Text(stringResource(R.string.ads_phone) + " *", fontWeight = FontWeight.Bold)
    androidx.compose.material3.OutlinedTextField(value = ui.phone, onValueChange = vm::setPhone, singleLine = true, keyboardOptions = androidx.compose.foundation.text.KeyboardOptions(keyboardType = androidx.compose.ui.text.input.KeyboardType.Phone), shape = RoundedCornerShape(10.dp), modifier = Modifier.fillMaxWidth(), placeholder = { Hint(stringResource(R.string.ph_phone)) })
    Text(stringResource(R.string.ads_whatsapp), fontWeight = FontWeight.Bold)
    androidx.compose.material3.OutlinedTextField(value = ui.whatsapp, onValueChange = vm::setWhatsapp, singleLine = true, keyboardOptions = androidx.compose.foundation.text.KeyboardOptions(keyboardType = androidx.compose.ui.text.input.KeyboardType.Phone), shape = RoundedCornerShape(10.dp), modifier = Modifier.fillMaxWidth(), placeholder = { Hint(stringResource(R.string.ph_phone)) })
    AdPicturePicker(ui.sizes.banner.width, ui.sizes.banner.height, picture, onPicture)
    Text(stringResource(R.string.ads_note), fontWeight = FontWeight.Bold)
    androidx.compose.material3.OutlinedTextField(value = ui.note, onValueChange = { vm.setNote(it.take(600)) }, placeholder = { Hint(stringResource(R.string.ads_note_ph)) }, minLines = 3, shape = RoundedCornerShape(10.dp), modifier = Modifier.fillMaxWidth())

    val chosen = ui.bannerPackages.firstOrNull { it.days == ui.bannerDays }
    val enough = chosen == null || ui.balance >= chosen.credits
    Surface(shape = RoundedCornerShape(10.dp), color = MaterialTheme.colorScheme.surface, border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant)) {
        Column(Modifier.fillMaxWidth().padding(14.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Row { Text(stringResource(R.string.ads_your_balance), Modifier.weight(1f)); Text(com.dalilacom.app.data.network.Usd.text(ui.balance), fontWeight = FontWeight.Bold) }
            if (chosen != null) Row { Text(stringResource(R.string.ads_price), Modifier.weight(1f)); Text(com.dalilacom.app.data.network.Usd.text(chosen.credits), fontWeight = FontWeight.ExtraBold, color = MaterialTheme.colorScheme.primary) }
            Text(stringResource(R.string.ads_banner_note), fontSize = 12.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
    }
    ui.error?.let { Text(it, color = MaterialTheme.colorScheme.error) }
    if (!enough) AppOutlinedButton(onClick = onWallet, shape = RoundedCornerShape(4.dp), modifier = Modifier.fillMaxWidth()) { Text(stringResource(R.string.ads_top_up)) }
    AppButton(onClick = { vm.bookBanner(picture?.bytes) }, enabled = ui.bannerDays != 0 && ui.phone.isNotBlank() && !ui.busy && enough, shape = RoundedCornerShape(4.dp), modifier = Modifier.fillMaxWidth()) {
        Text(stringResource(if (ui.busy) R.string.ads_booking else R.string.ads_book))
    }
}

@Composable
private fun startLabel(day: Int): String = when (day) {
    0 -> stringResource(R.string.ads_start_now)
    1 -> stringResource(R.string.ads_tomorrow)
    else -> LocalDate.now().plusDays(day.toLong()).let { d -> d.dayOfWeek.getDisplayName(java.time.format.TextStyle.FULL, java.util.Locale(AppStrings.language)) + " " + d.dayOfMonth + "/" + d.monthValue }
}

/* ---------------- my ads ---------------- */

data class MyAdsUi(val pictureFor: Pair<String, String>? = null, val sizes: com.dalilacom.app.data.network.AdSizesDto = com.dalilacom.app.data.network.AdSizesDto(), val loading: Boolean = true, val ads: List<MyAdDto> = emptyList(), val banners: List<com.dalilacom.app.data.network.BannerBookingDto> = emptyList(), val message: String? = null)

class MyAdsViewModel(private val store: StoreRepository) : ViewModel() {
    private val _ui = MutableStateFlow(MyAdsUi())
    val ui: StateFlow<MyAdsUi> = _ui.asStateFlow()

    init { load() }

    fun load() {
        viewModelScope.launch { _ui.value = MyAdsUi(loading = false, ads = store.myAds(), banners = store.myBannerBookings(), sizes = store.adPackages()?.sizes ?: com.dalilacom.app.data.network.AdSizesDto()) }
    }

    /** Opens the picture window of a booking that is still waiting (kind: banner | space). */
    fun askPicture(kind: String, id: String) = _ui.update { it.copy(pictureFor = kind to id, message = null) }
    fun closePicture() = _ui.update { it.copy(pictureFor = null) }

    fun sendPicture(jpeg: ByteArray) {
        val (kind, id) = _ui.value.pictureFor ?: return
        viewModelScope.launch {
            store.uploadAdPicture(kind, id, jpeg).onFailure { e -> _ui.update { it.copy(message = e.message) } }
            _ui.update { it.copy(pictureFor = null) }
            load()
        }
    }

    fun cancelBanner(id: String) {
        viewModelScope.launch {
            store.cancelBannerBooking(id).onFailure { e -> _ui.update { it.copy(message = e.message) } }
            load()
        }
    }

    fun cancel(id: String) {
        viewModelScope.launch {
            store.cancelAd(id).onFailure { e -> _ui.update { it.copy(message = e.message) } }
            load()
        }
    }
}

@Composable
fun MyAdsScreen(container: AppContainer, onBack: () -> Unit, onBook: () -> Unit) {
    val vm: MyAdsViewModel = viewModel(factory = viewModelFactory { initializer { MyAdsViewModel(container.storeRepository) } })
    val ui by vm.ui.collectAsState()
    Column(Modifier.fillMaxSize()) {
        AppTextButton(onClick = onBack, modifier = Modifier.padding(start = 8.dp, top = 8.dp)) { Text("‹  " + stringResource(R.string.store_back)) }
        Text(stringResource(R.string.profile_my_ads), style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.ExtraBold, modifier = Modifier.padding(horizontal = 16.dp))
        AppButton(onClick = onBook, shape = RoundedCornerShape(4.dp), modifier = Modifier.padding(16.dp).fillMaxWidth()) { Text(stringResource(R.string.ads_book_cta)) }
        if (ui.loading) { Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) { CircularProgressIndicator() }; return@Column }
        ui.message?.let { Text(it, color = MaterialTheme.colorScheme.error, modifier = Modifier.padding(horizontal = 16.dp)) }
        ui.pictureFor?.let { (kind, _) ->
            var picked by remember(ui.pictureFor) { mutableStateOf<AdPicture?>(null) }
            val size = if (kind == "banner") ui.sizes.banner else ui.sizes.space
            androidx.compose.material3.AlertDialog(
                onDismissRequest = vm::closePicture,
                title = { Text(stringResource(R.string.ads_img_label)) },
                text = { AdPicturePicker(size.width, size.height, picked) { picked = it } },
                confirmButton = { AppTextButton(enabled = picked != null, onClick = { picked?.let { vm.sendPicture(it.bytes) } }) { Text(stringResource(R.string.ads_img_send)) } },
                dismissButton = { AppTextButton(onClick = vm::closePicture) { Text(stringResource(R.string.browse_close)) } },
            )
        }
        if (ui.banners.isNotEmpty()) {
            Text(stringResource(R.string.ads_my_banners), fontWeight = FontWeight.Bold, modifier = Modifier.padding(horizontal = 16.dp, vertical = 6.dp))
            ui.banners.forEach { b ->
                Surface(shape = RoundedCornerShape(12.dp), border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant), modifier = Modifier.padding(horizontal = 16.dp, vertical = 5.dp)) {
                    Column(Modifier.fillMaxWidth().padding(14.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Text(stringResource(R.string.ads_days_n, b.days), fontWeight = FontWeight.Bold, modifier = Modifier.weight(1f))
                            Text(stringResource(when (b.status) { "CONTACTED" -> R.string.ads_bb_contacted; "SCHEDULED" -> R.string.ads_bb_scheduled; "REJECTED" -> R.string.ads_state_rejected; "CANCELLED" -> R.string.ads_state_cancelled; else -> R.string.ads_bb_pending }), fontSize = 12.sp, fontWeight = FontWeight.Bold, color = if (b.status == "SCHEDULED") com.dalilacom.app.ui.theme.Tone.success else MaterialTheme.colorScheme.onSurfaceVariant)
                        }
                        Text(b.requestedStart.take(10) + " · ${com.dalilacom.app.data.network.Usd.text(b.credits)} · ${b.phone}", fontSize = 12.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        b.rejectionReason?.let { Text(it, fontSize = 12.sp) }
                        if (b.status == "PENDING" || b.status == "CONTACTED") AppOutlinedButton(onClick = { vm.askPicture("banner", b.id) }, shape = RoundedCornerShape(4.dp)) { Text(stringResource(if (b.hasImage) R.string.ads_img_change else R.string.ads_img_add)) }
                        if (b.hasImage) Text("✓ " + stringResource(R.string.ads_img_sent), fontSize = 12.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        if (b.status == "PENDING") AppOutlinedButton(onClick = { vm.cancelBanner(b.id) }, shape = RoundedCornerShape(4.dp)) { Text(stringResource(R.string.ads_cancel)) }
                    }
                }
            }
            Text(stringResource(R.string.ads_my_spaces), fontWeight = FontWeight.Bold, modifier = Modifier.padding(horizontal = 16.dp, vertical = 6.dp))
        }
        if (ui.ads.isEmpty()) Text(stringResource(R.string.ads_none), color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.padding(16.dp))
        LazyColumn(contentPadding = androidx.compose.foundation.layout.PaddingValues(horizontal = 16.dp, vertical = 4.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            items(ui.ads, key = { it.id }) { ad ->
                Surface(shape = RoundedCornerShape(12.dp), border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant)) {
                    Column(Modifier.fillMaxWidth().padding(14.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Text(ad.product.name, fontWeight = FontWeight.Bold, modifier = Modifier.weight(1f), maxLines = 1, overflow = TextOverflow.Ellipsis)
                            Text(adStateLabel(ad.state), fontSize = 12.sp, fontWeight = FontWeight.Bold, color = if (ad.state == "LIVE") com.dalilacom.app.ui.theme.Tone.success else MaterialTheme.colorScheme.onSurfaceVariant)
                        }
                        Text(stringResource(R.string.ads_days_n, ad.days) + " · " + ad.startsAt.take(10) + " → " + ad.endsAt.take(10) + " · ${com.dalilacom.app.data.network.Usd.text(ad.credits)}", fontSize = 12.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        Text("${ad.impressions}   👆 ${ad.clicks}", fontSize = 12.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        ad.rejectionReason?.let { Text(it, fontSize = 12.sp) }
                        if (ad.state == "PENDING") AppOutlinedButton(onClick = { vm.askPicture("space", ad.id) }, shape = RoundedCornerShape(4.dp)) { Text(stringResource(if (ad.hasImage) R.string.ads_img_change else R.string.ads_img_add)) }
                        if (ad.hasImage) Text("✓ " + stringResource(R.string.ads_img_sent), fontSize = 12.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        if (ad.state == "PENDING") AppOutlinedButton(onClick = { vm.cancel(ad.id) }, shape = RoundedCornerShape(4.dp)) { Text(stringResource(R.string.ads_cancel)) }
                    }
                }
            }
        }
    }
}

@Composable
private fun adStateLabel(state: String): String = stringResource(
    when (state) {
        "LIVE" -> R.string.ads_state_live
        "SCHEDULED" -> R.string.ads_state_scheduled
        "ENDED" -> R.string.ads_state_ended
        "REJECTED" -> R.string.ads_state_rejected
        "CANCELLED" -> R.string.ads_state_cancelled
        else -> R.string.ads_state_pending
    },
)

/** The store's advertising calendar: green = free, yellow = nearly full, red = full, grey = the chosen length does not fit. */
@Composable
private fun AdCalendar(days: List<com.dalilacom.app.data.network.AdDayDto>, selected: String?, onPick: (String?) -> Unit) {
    if (days.isEmpty()) { Text(stringResource(R.string.ads_cal_loading), color = MaterialTheme.colorScheme.onSurfaceVariant); return }
    val first = LocalDate.parse(days.first().date)
    val weekStart = if (com.dalilacom.app.ui.i18n.AppStrings.language == "ar") java.time.DayOfWeek.SATURDAY else java.time.DayOfWeek.SUNDAY
    val lead = (first.dayOfWeek.value - weekStart.value + 7) % 7
    val sel = selected ?: days.first().date
    val cells: List<com.dalilacom.app.data.network.AdDayDto?> = List(lead) { null } + days
    val locale = java.util.Locale.forLanguageTag(com.dalilacom.app.ui.i18n.AppStrings.language)
    Column(verticalArrangement = Arrangement.spacedBy(5.dp)) {
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(5.dp)) {
            (0 until 7).forEach { i ->
                val d = weekStart.plus(i.toLong())
                Text(d.getDisplayName(java.time.format.TextStyle.NARROW, locale), modifier = Modifier.weight(1f), fontSize = 12.sp, color = MaterialTheme.colorScheme.onSurfaceVariant, textAlign = androidx.compose.ui.text.style.TextAlign.Center)
            }
        }
        cells.chunked(7).forEach { week ->
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(5.dp)) {
                week.forEach { d ->
                    if (d == null) { Spacer(Modifier.weight(1f)) } else {
                        val color = when { !d.canStart -> Color(0xFFC9C9C9); d.free == 0 -> Color(0xFFC8283A); d.free <= 2 -> Color(0xFFE0A21C); else -> Color(0xFF1F7A43) }
                        val date = LocalDate.parse(d.date)
                        Surface(
                            onClick = { onPick(if (d.date == days.first().date) null else d.date) },
                            enabled = d.canStart,
                            shape = RoundedCornerShape(10.dp),
                            color = color,
                            contentColor = when { !d.canStart -> Color(0xFF3A3A3F); d.free in 1..2 -> Color(0xFF1C1C20); else -> Color.White },
                            border = if (sel == d.date) BorderStroke(3.dp, MaterialTheme.colorScheme.onSurface) else null,
                            modifier = Modifier.weight(1f).aspectRatio(1f),
                        ) {
                            Box(contentAlignment = Alignment.Center) {
                                if (date.dayOfMonth == 1 || d.date == days.first().date) Text(date.month.getDisplayName(java.time.format.TextStyle.SHORT, locale), fontSize = 9.sp, modifier = Modifier.align(Alignment.TopStart).padding(start = 3.dp, top = 1.dp))
                                Text(date.dayOfMonth.toString(), fontWeight = FontWeight.Bold, fontSize = 14.sp)
                            }
                        }
                    }
                }
                repeat(7 - week.size) { Spacer(Modifier.weight(1f)) }
            }
        }
        Row(Modifier.fillMaxWidth().padding(top = 6.dp), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            listOf(Color(0xFF1F7A43) to R.string.ads_cal_ok, Color(0xFFE0A21C) to R.string.ads_cal_few, Color(0xFFC8283A) to R.string.ads_cal_full, Color(0xFFC9C9C9) to R.string.ads_cal_blocked).forEach { (c, label) ->
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Box(Modifier.size(12.dp).clip(RoundedCornerShape(3.dp)).background(c))
                    Spacer(Modifier.width(4.dp))
                    Text(stringResource(label), fontSize = 11.sp)
                }
            }
        }
    }
}
