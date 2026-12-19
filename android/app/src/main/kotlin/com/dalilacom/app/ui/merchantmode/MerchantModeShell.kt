package com.dalilacom.app.ui.merchantmode

import com.dalilacom.app.ui.common.AppTextButton
import com.dalilacom.app.R
import com.dalilacom.app.ui.i18n.AppStrings
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.clickable
import androidx.compose.ui.draw.clip
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.ListAlt
import androidx.compose.material.icons.outlined.Campaign
import androidx.compose.material.icons.outlined.Home
import androidx.compose.material.icons.outlined.Inventory2
import androidx.compose.material.icons.outlined.QrCodeScanner
import androidx.compose.material.icons.filled.Campaign
import androidx.compose.material.icons.filled.Inventory2
import androidx.compose.material.icons.automirrored.filled.ListAlt
import androidx.compose.material.icons.filled.QrCodeScanner
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.ui.unit.dp
import com.dalilacom.app.data.network.OnboardingDto
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.navigation.NavHostController
import com.dalilacom.app.data.AppContainer
import com.dalilacom.app.ui.ViewModelFactory
import com.dalilacom.app.ui.common.DocumentPrinter
import android.Manifest
import android.content.pm.PackageManager
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.filled.Home
import androidx.compose.ui.graphics.Color
import androidx.compose.material3.FloatingActionButton
import androidx.compose.ui.Alignment
import androidx.core.content.ContextCompat
import androidx.lifecycle.viewmodel.compose.viewModel
import com.journeyapps.barcodescanner.ScanContract
import com.journeyapps.barcodescanner.ScanOptions
import kotlinx.coroutines.launch

private enum class MerchantTab(@androidx.annotation.StringRes val labelRes: Int, val icon: ImageVector, val openIcon: ImageVector) {
    Home(R.string.ms_tab_home, Icons.Outlined.Home, Icons.Filled.Home),
    Redeem(R.string.s_d9724d06, Icons.Outlined.QrCodeScanner, Icons.Filled.QrCodeScanner), // not in the bar: the camera button and "give a discount" open it
    Orders(R.string.s_c5ffc332, Icons.AutoMirrored.Outlined.ListAlt, Icons.AutoMirrored.Filled.ListAlt),
    Catalog(R.string.merchant_manage_tab, Icons.Outlined.Inventory2, Icons.Filled.Inventory2),
    Promo(R.string.promo_tab, Icons.Outlined.Campaign, Icons.Filled.Campaign),
}

@Composable
fun MerchantModeShell(rootNavController: NavHostController, container: AppContainer, startOnRedeem: Boolean = false, startOnCatalog: Boolean = false) {
    var selectedTab by rememberSaveable { mutableStateOf(if (startOnRedeem) MerchantTab.Redeem else if (startOnCatalog) MerchantTab.Catalog else MerchantTab.Home) }
    val factory = remember { ViewModelFactory(container) }
    val context = androidx.compose.ui.platform.LocalContext.current
    val scope = androidx.compose.runtime.rememberCoroutineScope()
    var onboarding by remember { mutableStateOf<OnboardingDto?>(null) }
    var me by remember { mutableStateOf<com.dalilacom.app.data.network.MerchantMeDto?>(null) }
    var meLoaded by remember { mutableStateOf(false) }
    var meTick by remember { mutableStateOf(0) }
    // Re-read when the tab changes (a discount or product may just have been added); coming back from the
    // hours/listing screens recomposes this shell, which reloads it too.
    LaunchedEffect(selectedTab, meTick) {
        val m = container.merchantRepository.getMerchantMe()
        if (m != null) me = m
        onboarding = m?.onboarding ?: onboarding
        meLoaded = true
    }

    // The camera button floats over every tab: a scanned member code lands in the Redeem tab, already checked.
    val redeemViewModel: RedeemViewModel = viewModel(factory = factory)
    val scanLauncher = rememberLauncherForActivityResult(ScanContract()) { result ->
        result.contents?.let { text ->
            selectedTab = MerchantTab.Redeem
            redeemViewModel.scanAndVerify(text)
        }
    }
    val cameraPermission = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        if (granted) scanLauncher.launch(com.dalilacom.app.ui.common.qrScanOptions())
    }
    fun openScanner() {
        if (ContextCompat.checkSelfPermission(context, Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) {
            scanLauncher.launch(com.dalilacom.app.ui.common.qrScanOptions())
        } else {
            cameraPermission.launch(Manifest.permission.CAMERA)
        }
    }

    // merchant mode opens only once the admin has approved the shop
    if (!meLoaded) {
        Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) { androidx.compose.material3.CircularProgressIndicator() }
        return
    }
    if (me == null) {
        // a business account with no shop registered (for example made so by the admin): the form is the way forward
        androidx.compose.foundation.layout.Column(Modifier.fillMaxSize().padding(24.dp), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.Center) {
            com.dalilacom.app.ui.common.SymbolIcon("🏪", 44.dp, tint = MaterialTheme.colorScheme.primary)
            Spacer(Modifier.height(12.dp))
            androidx.compose.material3.Text(androidx.compose.ui.res.stringResource(R.string.shop_none_title), style = MaterialTheme.typography.headlineSmall, textAlign = androidx.compose.ui.text.style.TextAlign.Center)
            Spacer(Modifier.height(8.dp))
            androidx.compose.material3.Text(androidx.compose.ui.res.stringResource(R.string.shop_none_sub), color = MaterialTheme.colorScheme.onSurfaceVariant, textAlign = androidx.compose.ui.text.style.TextAlign.Center)
            Spacer(Modifier.height(20.dp))
            com.dalilacom.app.ui.common.AppButton(onClick = { rootNavController.navigate("merchantRegister") }, modifier = Modifier.fillMaxWidth()) { androidx.compose.material3.Text(androidx.compose.ui.res.stringResource(R.string.shop_none_button)) }
            Spacer(Modifier.height(8.dp))
            com.dalilacom.app.ui.common.AppOutlinedButton(onClick = { meLoaded = false; meTick++ }, modifier = Modifier.fillMaxWidth()) { androidx.compose.material3.Text(androidx.compose.ui.res.stringResource(R.string.shop_refresh)) }
            Spacer(Modifier.height(8.dp))
            com.dalilacom.app.ui.common.AppOutlinedButton(onClick = { rootNavController.popBackStack() }, modifier = Modifier.fillMaxWidth()) { androidx.compose.material3.Text(androidx.compose.ui.res.stringResource(R.string.shop_back_to_account)) }
        }
        return
    }
    if (me?.approvalStatus != "APPROVED") {
        PendingApproval(refused = me?.approvalStatus == "REJECTED", reason = me?.rejectionReason, onRefresh = { meLoaded = false; meTick++ }, onBack = { rootNavController.popBackStack() })
        return
    }

    Scaffold(
        bottomBar = {
            val shown = MerchantTab.values().filter { it != MerchantTab.Redeem }
            com.dalilacom.app.ui.common.GlassTabBar(
                tabs = shown.map { com.dalilacom.app.ui.common.GlassTab(androidx.compose.ui.res.stringResource(it.labelRes), it.icon, it.openIcon) },
                selected = shown.indexOf(selectedTab),
                onTab = { selectedTab = shown[it] },
            )
        },
    ) { padding ->
      Box(Modifier.padding(padding).fillMaxSize()) {
        Column(Modifier.fillMaxSize()) {
            AppTextButton(onClick = { rootNavController.popBackStack() }) { Text(AppStrings.get(R.string.s_a24110f8)) }
            onboarding?.takeUnless { it.complete || selectedTab == MerchantTab.Home }?.let { steps ->
                SetupChecklist(
                    steps = steps,
                    onLocation = { rootNavController.navigate("merchantProfile") },
                    onHours = { rootNavController.navigate("merchantHours") },
                    onCatalog = { selectedTab = MerchantTab.Catalog },
                )
            }
            when (selectedTab) {
                MerchantTab.Home -> MerchantHome(
                    steps = onboarding,
                    isFitnessProvider = me?.isFitnessProvider == true,
                    onLocation = { rootNavController.navigate("merchantProfile") },
                    onHours = { rootNavController.navigate("merchantHours") },
                    onDiscount = { rootNavController.navigate("discounts") },
                    onProduct = { rootNavController.navigate("productWizard") },
                    onOrders = { selectedTab = MerchantTab.Orders },
                    onAds = { selectedTab = MerchantTab.Promo },
                    onShop = { rootNavController.navigate("merchantProfile") },
                    onFitnessProfile = { rootNavController.navigate("fitnessProfile") },
                    onFitnessPlans = { rootNavController.navigate("fitnessPlans") },
                )
                MerchantTab.Redeem -> RedeemScreen(factory, onOpenHistory = { rootNavController.navigate("discountHistory/shop") }, onExportReceipt = { ref ->
                    scope.launch { DocumentPrinter.export(context, container.tokenStore, "/invoices/discount/$ref", AppStrings.get(R.string.s_153612e1)) }
                })
                MerchantTab.Orders -> MerchantOrdersScreen(factory)
                MerchantTab.Promo -> PromoScreen(factory)
                MerchantTab.Catalog -> CatalogScreen(
                    factory = factory,
                    onProductClick = { id -> rootNavController.navigate("merchantProduct?productId=$id") },
                    onAddProduct = { rootNavController.navigate("merchantProduct") },
                    onAddByPhoto = { rootNavController.navigate("productWizard") },
                    onOpenHours = { rootNavController.navigate("merchantHours") },
                    onOpenProfile = { rootNavController.navigate("merchantProfile") },
                    onOpenDiscounts = { rootNavController.navigate("discounts") },
                    onOpenShipping = { rootNavController.navigate("shipping") },
                    onOpenBranches = { rootNavController.navigate("branches") },
                    onOpenStore = { rootNavController.navigate("storePlans") },
                    onOpenAiPlans = { rootNavController.navigate("aiPlans") },
                )
            }
        }
        if (selectedTab != MerchantTab.Redeem) {
            FloatingActionButton(
                onClick = ::openScanner,
                containerColor = MaterialTheme.colorScheme.primary.copy(alpha = 0.72f),
                contentColor = MaterialTheme.colorScheme.onPrimary,
                modifier = Modifier.align(Alignment.BottomEnd).padding(16.dp),
            ) { Icon(Icons.Filled.QrCodeScanner, contentDescription = androidx.compose.ui.res.stringResource(R.string.scan_fab_desc)) }
        }
      }
    }
}


/** The home of the shop: what is left to set up (always open, with a progress ring) and the quick ways in. */
@Composable
private fun MerchantHome(
    steps: OnboardingDto?,
    isFitnessProvider: Boolean,
    onLocation: () -> Unit, onHours: () -> Unit, onDiscount: () -> Unit, onProduct: () -> Unit,
    onOrders: () -> Unit, onAds: () -> Unit, onShop: () -> Unit,
    onFitnessProfile: () -> Unit, onFitnessPlans: () -> Unit,
) {
    Column(Modifier.fillMaxWidth().verticalScroll(androidx.compose.foundation.rememberScrollState()).padding(horizontal = 16.dp, vertical = 8.dp)) {
        if (steps == null) {
            Box(Modifier.fillMaxWidth().padding(24.dp), contentAlignment = Alignment.Center) { androidx.compose.material3.CircularProgressIndicator() }
        } else if (steps.complete) {
            Surface(shape = RoundedCornerShape(20.dp), color = MaterialTheme.colorScheme.primaryContainer.copy(alpha = 0.35f), modifier = Modifier.fillMaxWidth()) {
                Row(Modifier.padding(16.dp), verticalAlignment = Alignment.CenterVertically) {
                    com.dalilacom.app.ui.common.SymbolIcon("🎉", 28.dp, tint = MaterialTheme.colorScheme.primary)
                    Spacer(Modifier.padding(horizontal = 6.dp))
                    Column {
                        Text(androidx.compose.ui.res.stringResource(R.string.ms_all_done), style = MaterialTheme.typography.titleMedium)
                        Text(androidx.compose.ui.res.stringResource(R.string.ms_all_done_sub), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                }
            }
        } else {
            Surface(
                shape = RoundedCornerShape(20.dp),
                color = MaterialTheme.colorScheme.surface,
                border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
                modifier = Modifier.fillMaxWidth(),
            ) {
                Column(Modifier.padding(16.dp)) {
                    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                        Column(Modifier.weight(1f)) {
                            Text(androidx.compose.ui.res.stringResource(R.string.ms_setup_title), style = MaterialTheme.typography.titleLarge)
                            Text(androidx.compose.ui.res.stringResource(R.string.ms_setup_sub), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        }
                        Spacer(Modifier.padding(horizontal = 8.dp))
                        Box(Modifier.size(64.dp), contentAlignment = Alignment.Center) {
                            androidx.compose.material3.CircularProgressIndicator(
                                progress = { steps.doneCount / 5f },
                                modifier = Modifier.fillMaxSize(),
                                strokeWidth = 6.dp,
                                trackColor = MaterialTheme.colorScheme.outlineVariant.copy(alpha = 0.5f),
                            )
                            Column(horizontalAlignment = Alignment.CenterHorizontally) {
                                Text("${steps.doneCount}", style = MaterialTheme.typography.titleLarge, color = MaterialTheme.colorScheme.primary)
                                Text(androidx.compose.ui.res.stringResource(R.string.ms_of_n, 5), style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                            }
                        }
                    }
                    if (!steps.approved) {
                        Surface(shape = RoundedCornerShape(12.dp), color = Color(0x29F0AD4E), modifier = Modifier.fillMaxWidth().padding(top = 12.dp)) {
                            Text("⏳ " + androidx.compose.ui.res.stringResource(R.string.ms_wait_admin), style = MaterialTheme.typography.bodySmall, modifier = Modifier.padding(horizontal = 12.dp, vertical = 8.dp))
                        }
                    }
                    Spacer(Modifier.height(10.dp))
                    // the steps as one list split by hairlines (the same as the website), not cards inside a card
                    Surface(shape = RoundedCornerShape(14.dp), border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant), color = MaterialTheme.colorScheme.surface, modifier = Modifier.fillMaxWidth()) {
                        Column {
                            SetupStep(1, steps.location, R.string.ms_s_location, R.string.ms_h_location, onLocation)
                            androidx.compose.material3.HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
                            SetupStep(2, steps.hours, R.string.ms_s_hours, R.string.ms_h_hours, onHours)
                            androidx.compose.material3.HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
                            SetupStep(3, steps.discount, R.string.ms_s_discount, R.string.ms_h_discount, onDiscount)
                            androidx.compose.material3.HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
                            SetupStep(4, steps.product, R.string.ms_s_product, R.string.ms_h_product, onProduct)
                            androidx.compose.material3.HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
                            SetupStep(5, steps.approved, R.string.ms_s_approved, R.string.ms_h_approved, null)
                        }
                    }
                }
            }
        }
        Spacer(Modifier.height(16.dp))
        Text(androidx.compose.ui.res.stringResource(R.string.ms_quick), style = MaterialTheme.typography.titleSmall, color = MaterialTheme.colorScheme.primary)
        Spacer(Modifier.height(8.dp))
        val quick = listOf(
            Triple("📦", R.string.ms_q_product, onProduct),
            Triple("🏷️", R.string.ms_q_discount, onDiscount),
            Triple("🕒", R.string.ms_q_hours, onHours),
            Triple("📍", R.string.ms_q_shop, onShop),
            Triple("📣", R.string.ms_q_ads, onAds),
            Triple("🧾", R.string.ms_q_orders, onOrders),
        ) + if (isFitnessProvider) listOf(
            Triple("🏋️", R.string.fitness_profile, onFitnessProfile),
            Triple("📋", R.string.fitness_plans_title, onFitnessPlans),
        ) else emptyList()
        quick.chunked(2).forEach { pair ->
            Row(Modifier.fillMaxWidth().padding(bottom = 10.dp), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                pair.forEach { (icon, label, action) ->
                    Surface(
                        shape = RoundedCornerShape(16.dp),
                        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
                        modifier = Modifier.weight(1f).clip(RoundedCornerShape(16.dp)).clickable(onClick = action),
                    ) {
                        Row(Modifier.padding(horizontal = 12.dp, vertical = 13.dp), verticalAlignment = Alignment.CenterVertically) {
                            Surface(shape = RoundedCornerShape(12.dp), color = MaterialTheme.colorScheme.primary.copy(alpha = 0.10f), modifier = Modifier.size(36.dp)) {
                                Box(contentAlignment = Alignment.Center) { com.dalilacom.app.ui.common.SymbolIcon(icon, 22.dp, tint = MaterialTheme.colorScheme.primary) }
                            }
                            Spacer(Modifier.padding(horizontal = 5.dp))
                            Text(androidx.compose.ui.res.stringResource(label), style = MaterialTheme.typography.labelLarge, maxLines = 2)
                        }
                    }
                }
                if (pair.size == 1) Spacer(Modifier.weight(1f))
            }
        }
        Spacer(Modifier.height(72.dp))
    }
}

@Composable
private fun SetupStep(number: Int, done: Boolean, @androidx.annotation.StringRes title: Int, @androidx.annotation.StringRes hint: Int, onClick: (() -> Unit)?) {
    val clickable = !done && onClick != null
    Surface(
        color = MaterialTheme.colorScheme.surface,
        modifier = Modifier.fillMaxWidth().let { if (clickable) it.clickable(onClick = onClick!!) else it },
    ) {
        Row(Modifier.padding(horizontal = 14.dp, vertical = 13.dp), verticalAlignment = Alignment.CenterVertically) {
            Surface(shape = androidx.compose.foundation.shape.CircleShape, color = if (done) com.dalilacom.app.ui.theme.Tone.success.copy(alpha = 0.14f) else MaterialTheme.colorScheme.primary.copy(alpha = 0.12f), modifier = Modifier.size(30.dp)) {
                Box(contentAlignment = Alignment.Center) {
                    Text(if (done) "✓" else "$number", color = if (done) com.dalilacom.app.ui.theme.Tone.success else MaterialTheme.colorScheme.primary, style = MaterialTheme.typography.labelLarge)
                }
            }
            Spacer(Modifier.padding(horizontal = 6.dp))
            Column(Modifier.weight(1f)) {
                Text(
                    androidx.compose.ui.res.stringResource(title),
                    style = MaterialTheme.typography.bodyMedium,
                    color = if (done) MaterialTheme.colorScheme.onSurfaceVariant else MaterialTheme.colorScheme.onSurface,
                    textDecoration = if (done) androidx.compose.ui.text.style.TextDecoration.LineThrough else null,
                )
                Text(androidx.compose.ui.res.stringResource(hint), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
            if (clickable) Text("‹", style = MaterialTheme.typography.titleLarge, color = MaterialTheme.colorScheme.primary)
        }
    }
}

/** What's left before the shop shows up for customers — each open item jumps to where it's done. */
@Composable
private fun SetupChecklist(steps: OnboardingDto, onLocation: () -> Unit, onHours: () -> Unit, onCatalog: () -> Unit) {
    var open by androidx.compose.runtime.remember { androidx.compose.runtime.mutableStateOf(false) }
    Surface(
        shape = RoundedCornerShape(14.dp),
        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
        modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 4.dp),
    ) {
        Column(Modifier.clickable { open = !open }.padding(horizontal = 14.dp, vertical = 10.dp)) {
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                Text(AppStrings.get(R.string.s_0c6c1d53), style = MaterialTheme.typography.titleSmall)
                Text("${steps.doneCount}/5", style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.primary)
                androidx.compose.foundation.layout.Spacer(Modifier.width(6.dp))
                com.dalilacom.app.ui.common.FoldArrow(open, Modifier.size(24.dp))
            }
            androidx.compose.material3.LinearProgressIndicator(
                progress = { steps.doneCount / 5f },
                modifier = Modifier.fillMaxWidth().padding(top = 6.dp).height(4.dp).clip(RoundedCornerShape(4.dp)),
            )
            if (open) {
                if (!steps.approved) {
                    Text(
                        AppStrings.get(R.string.s_79e32d1f),
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        modifier = Modifier.padding(top = 6.dp),
                    )
                }
                Spacer(Modifier.height(4.dp))
                ChecklistItem(steps.location, AppStrings.get(R.string.s_04c5e56f), onLocation)
                ChecklistItem(steps.hours, AppStrings.get(R.string.s_004f489c), onHours)
                ChecklistItem(steps.discount, AppStrings.get(R.string.s_9855a904), onCatalog)
                ChecklistItem(steps.product, AppStrings.get(R.string.s_47352f90), onCatalog)
                ChecklistItem(steps.approved, AppStrings.get(R.string.s_ab03953f), null)
            }
        }
    }
}

@Composable
private fun ChecklistItem(done: Boolean, label: String, onClick: (() -> Unit)?) {
    Row(
        modifier = Modifier.fillMaxWidth().let { if (!done && onClick != null) it.clickable(onClick = onClick) else it }.padding(vertical = 7.dp),
    ) {
        com.dalilacom.app.ui.common.SymbolIcon(if (done) "✅" else "🔲", 22.dp, tint = MaterialTheme.colorScheme.primary)
        Spacer(Modifier.padding(horizontal = 5.dp))
        Text(
            label,
            style = MaterialTheme.typography.bodyMedium,
            color = if (done) MaterialTheme.colorScheme.onSurfaceVariant else MaterialTheme.colorScheme.onSurface,
        )
    }
}


/** What a shop owner sees until the admin approves the shop: merchant mode stays closed. */
@Composable
private fun PendingApproval(refused: Boolean, reason: String?, onRefresh: () -> Unit, onBack: () -> Unit) {
    Column(Modifier.fillMaxSize().padding(24.dp), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.Center) {
        com.dalilacom.app.ui.common.SymbolIcon(if (refused) "⛔" else "⏳", 44.dp, tint = MaterialTheme.colorScheme.primary)
        Spacer(Modifier.height(12.dp))
        androidx.compose.material3.Text(androidx.compose.ui.res.stringResource(if (refused) R.string.shop_refused_title else R.string.shop_pending_title), style = MaterialTheme.typography.headlineSmall, textAlign = androidx.compose.ui.text.style.TextAlign.Center)
        Spacer(Modifier.height(8.dp))
        androidx.compose.material3.Text(androidx.compose.ui.res.stringResource(if (refused) R.string.shop_refused_sub else R.string.shop_pending_sub), color = MaterialTheme.colorScheme.onSurfaceVariant, textAlign = androidx.compose.ui.text.style.TextAlign.Center)
        if (refused && !reason.isNullOrBlank()) {
            Spacer(Modifier.height(8.dp))
            androidx.compose.material3.Text(reason, color = MaterialTheme.colorScheme.error, textAlign = androidx.compose.ui.text.style.TextAlign.Center)
        }
        Spacer(Modifier.height(20.dp))
        com.dalilacom.app.ui.common.AppButton(onClick = onRefresh, modifier = Modifier.fillMaxWidth()) { androidx.compose.material3.Text(androidx.compose.ui.res.stringResource(R.string.shop_refresh)) }
        Spacer(Modifier.height(8.dp))
        com.dalilacom.app.ui.common.AppOutlinedButton(onClick = onBack, modifier = Modifier.fillMaxWidth()) { androidx.compose.material3.Text(androidx.compose.ui.res.stringResource(R.string.shop_back_to_account)) }
    }
}
