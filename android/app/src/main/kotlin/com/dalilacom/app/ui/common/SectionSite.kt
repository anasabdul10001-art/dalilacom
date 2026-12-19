package com.dalilacom.app.ui.common

import androidx.annotation.StringRes
import androidx.compose.animation.Crossfade
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material.icons.rounded.Check
import androidx.compose.material3.Tab
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.dalilacom.app.R
import kotlinx.coroutines.delay

/** The three sections that work like small sites of their own: a home page that is always there, and (for two of them) a tool behind a tab. */
enum class SiteKind(
    val key: String,
    val icon: String,
    @StringRes val kicker: Int,
    @StringRes val appTab: Int,
    val slideT: List<Int>, val slideD: List<Int>,
    val statN: List<Int>, val statL: List<Int>,
    val featureIcons: List<String>, val featureT: List<Int>, val featureD: List<Int>,
    val stepT: List<Int>, val stepD: List<Int>,
    val faqQ: List<Int>, val faqA: List<Int>,
    val art: List<String>,
    /** The "in detail" cards (a title and three lines each); empty for a section that has none yet. */
    val detailT: List<Int> = emptyList(), val detailB: List<List<Int>> = emptyList(),
) {
    Accounting(
        key = "accounting", icon = "🧮", kicker = R.string.sec_acc_kicker, appTab = R.string.site_accounting_tab_summary,
        slideT = listOf(R.string.site_accounting_slide1_t, R.string.site_accounting_slide2_t, R.string.site_accounting_slide3_t),
        slideD = listOf(R.string.site_accounting_slide1_d, R.string.site_accounting_slide2_d, R.string.site_accounting_slide3_d),
        statN = listOf(R.string.site_accounting_st1_n, R.string.site_accounting_st2_n, R.string.site_accounting_st3_n), statL = listOf(R.string.site_accounting_st1_l, R.string.site_accounting_st2_l, R.string.site_accounting_st3_l),
        featureIcons = listOf("📒", "📦", "🧾", "📊"),
        featureT = listOf(R.string.sec_acc_f1t, R.string.sec_acc_f2t, R.string.sec_acc_f3t, R.string.sec_acc_f4t), featureD = listOf(R.string.sec_acc_f1d, R.string.sec_acc_f2d, R.string.sec_acc_f3d, R.string.sec_acc_f4d),
        stepT = listOf(R.string.sec_acc_s1, R.string.sec_acc_s2, R.string.sec_acc_s3), stepD = listOf(R.string.site_accounting_s1_d, R.string.site_accounting_s2_d, R.string.site_accounting_s3_d),
        faqQ = listOf(R.string.site_accounting_faq1_q, R.string.site_accounting_faq2_q, R.string.site_accounting_faq3_q, R.string.site_accounting_faq4_q), faqA = listOf(R.string.site_accounting_faq1_a, R.string.site_accounting_faq2_a, R.string.site_accounting_faq3_a, R.string.site_accounting_faq4_a),
        art = listOf("bars", "receipt", "stock"),
        detailT = listOf(R.string.site_accounting_d1_t, R.string.site_accounting_d2_t, R.string.site_accounting_d3_t, R.string.site_accounting_d4_t),
        detailB = listOf(
            listOf(R.string.site_accounting_d1_b1, R.string.site_accounting_d1_b2, R.string.site_accounting_d1_b3),
            listOf(R.string.site_accounting_d2_b1, R.string.site_accounting_d2_b2, R.string.site_accounting_d2_b3),
            listOf(R.string.site_accounting_d3_b1, R.string.site_accounting_d3_b2, R.string.site_accounting_d3_b3),
            listOf(R.string.site_accounting_d4_b1, R.string.site_accounting_d4_b2, R.string.site_accounting_d4_b3),
        ),
    ),
    Responder(
        key = "responder", icon = "🤖", kicker = R.string.sec_resp_kicker, appTab = R.string.site_responder_tab_overview,
        slideT = listOf(R.string.site_responder_slide1_t, R.string.site_responder_slide2_t, R.string.site_responder_slide3_t),
        slideD = listOf(R.string.site_responder_slide1_d, R.string.site_responder_slide2_d, R.string.site_responder_slide3_d),
        statN = listOf(R.string.site_responder_st1_n, R.string.site_responder_st2_n, R.string.site_responder_st3_n), statL = listOf(R.string.site_responder_st1_l, R.string.site_responder_st2_l, R.string.site_responder_st3_l),
        featureIcons = listOf("💬", "⚙️", "✨", "📥"),
        featureT = listOf(R.string.sec_resp_f1t, R.string.sec_resp_f2t, R.string.sec_resp_f3t, R.string.sec_resp_f4t), featureD = listOf(R.string.sec_resp_f1d, R.string.sec_resp_f2d, R.string.sec_resp_f3d, R.string.sec_resp_f4d),
        stepT = listOf(R.string.sec_resp_s1, R.string.sec_resp_s2, R.string.sec_resp_s3), stepD = listOf(R.string.site_responder_s1_d, R.string.site_responder_s2_d, R.string.site_responder_s3_d),
        faqQ = listOf(R.string.site_responder_faq1_q, R.string.site_responder_faq2_q, R.string.site_responder_faq3_q, R.string.site_responder_faq4_q), faqA = listOf(R.string.site_responder_faq1_a, R.string.site_responder_faq2_a, R.string.site_responder_faq3_a, R.string.site_responder_faq4_a),
        art = listOf("chat", "orbit", "ai"),
        detailT = listOf(R.string.site_responder_d1_t, R.string.site_responder_d2_t, R.string.site_responder_d3_t, R.string.site_responder_d4_t),
        detailB = listOf(
            listOf(R.string.site_responder_d1_b1, R.string.site_responder_d1_b2, R.string.site_responder_d1_b3),
            listOf(R.string.site_responder_d2_b1, R.string.site_responder_d2_b2, R.string.site_responder_d2_b3),
            listOf(R.string.site_responder_d3_b1, R.string.site_responder_d3_b2, R.string.site_responder_d3_b3),
            listOf(R.string.site_responder_d4_b1, R.string.site_responder_d4_b2, R.string.site_responder_d4_b3),
        ),
    ),
    Hr(
        key = "hr", icon = "👥", kicker = R.string.sec_hr_kicker, appTab = R.string.site_hr_tab,
        slideT = listOf(R.string.site_hr_slide1_t, R.string.site_hr_slide2_t, R.string.site_hr_slide3_t),
        slideD = listOf(R.string.site_hr_slide1_d, R.string.site_hr_slide2_d, R.string.site_hr_slide3_d),
        statN = listOf(R.string.site_hr_st1_n, R.string.site_hr_st2_n, R.string.site_hr_st3_n), statL = listOf(R.string.site_hr_st1_l, R.string.site_hr_st2_l, R.string.site_hr_st3_l),
        featureIcons = listOf("🕒", "🏖️", "💵", "🤝"),
        featureT = listOf(R.string.sec_hr_f1t, R.string.sec_hr_f2t, R.string.sec_hr_f3t, R.string.sec_hr_f4t), featureD = listOf(R.string.sec_hr_f1d, R.string.sec_hr_f2d, R.string.sec_hr_f3d, R.string.sec_hr_f4d),
        stepT = listOf(R.string.sec_hr_s1, R.string.sec_hr_s2, R.string.sec_hr_s3), stepD = listOf(R.string.site_hr_s1_d, R.string.site_hr_s2_d, R.string.site_hr_s3_d),
        faqQ = listOf(R.string.site_hr_faq1_q, R.string.site_hr_faq2_q, R.string.site_hr_faq3_q, R.string.site_hr_faq4_q), faqA = listOf(R.string.site_hr_faq1_a, R.string.site_hr_faq2_a, R.string.site_hr_faq3_a, R.string.site_hr_faq4_a),
        art = listOf("team", "payslip", "calendar"),
    );
}

private val Ink = Color(0xFF1C1C20)

/**
 * A section as a small site: a title, a tab bar (Home, and the tool when there is one and the person is signed in), and the home page
 * with moving slides, figures, features, steps and questions. [appContent] is the tool; [onOpenExternal] replaces it with a button
 * that opens another site (the HR system).
 */
@Composable
fun SectionSite(
    kind: SiteKind,
    signedIn: Boolean,
    onLogin: () -> Unit,
    onRegister: () -> Unit,
    onBack: (() -> Unit)? = null,
    startOnApp: Boolean = false,
    onOpenExternal: (() -> Unit)? = null,
    /** The plans for the prices tab (the public catalogue). */
    loadCatalog: suspend () -> com.dalilacom.app.data.network.CatalogDto? = { null },
    /** A signed-in person picked a plan; null = open the section's own tool, where its plans are bought. */
    onPickPlan: ((com.dalilacom.app.data.network.CatalogPlanDto) -> Unit)? = null,
    /** Something of the section's own at the end of its home page (the invitation-code box of the accounting section); it is given the way to open the tool. */
    homeEnd: (@Composable (openApp: () -> Unit) -> Unit)? = null,
    appContent: (@Composable () -> Unit)? = null,
) {
    // tabs: 0 the home page, 1 the prices (always there, for guests too), 2 the tool when the person is signed in
    val hasApp = appContent != null && signedIn
    var tab by rememberSaveable(kind.key) { mutableStateOf(if (startOnApp && hasApp) 2 else 0) }
    if (!hasApp && tab == 2) tab = 0
    Column(Modifier.fillMaxSize()) {
        if (onBack != null) AppTextButton(onClick = onBack) { Text("‹ " + stringResource(R.string.sec_back)) }
        Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 4.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            Box(Modifier.size(40.dp).clip(RoundedCornerShape(14.dp)).background(MaterialTheme.colorScheme.primary), contentAlignment = Alignment.Center) { SymbolIcon(kind.icon, 22.dp, tint = MaterialTheme.colorScheme.onPrimary) }
            Text(stringResource(kind.kicker), fontWeight = FontWeight.ExtraBold, fontSize = 19.sp)
        }
        // the tabs share the full width, so the line under them runs edge to edge
        androidx.compose.material3.TabRow(selectedTabIndex = tab, containerColor = Color.Transparent) {
            Tab(selected = tab == 0, onClick = { tab = 0 }, text = { Text(stringResource(R.string.site_tab_home), fontWeight = FontWeight.Bold, maxLines = 1) })
            Tab(selected = tab == 1, onClick = { tab = 1 }, text = { Text(stringResource(R.string.site_tab_prices), fontWeight = FontWeight.Bold, maxLines = 1) })
            if (hasApp) Tab(selected = tab == 2, onClick = { tab = 2 }, text = { Text(stringResource(kind.appTab), fontWeight = FontWeight.Bold, maxLines = 1, overflow = androidx.compose.ui.text.style.TextOverflow.Ellipsis) })
        }
        Box(Modifier.weight(1f).fillMaxWidth()) {
            when {
                tab == 1 -> com.dalilacom.app.ui.pricing.SectionPrices(kind, signedIn, loadCatalog, onFree = { if (!signedIn) onRegister() else if (hasApp) tab = 2 }) { plan ->
                    when {
                        !signedIn -> onRegister()
                        onPickPlan != null -> onPickPlan(plan)
                        hasApp -> tab = 2
                    }
                }
                tab == 0 || !hasApp -> SiteHome(kind, signedIn, onLogin, onRegister, onOpenExternal, openPrices = { tab = 1 }, homeEnd = homeEnd) { tab = 2 }
                else -> appContent?.invoke()
            }
        }
    }
}

@Composable
private fun SiteHome(kind: SiteKind, signedIn: Boolean, onLogin: () -> Unit, onRegister: () -> Unit, onOpenExternal: (() -> Unit)?, openPrices: () -> Unit, homeEnd: (@Composable (openApp: () -> Unit) -> Unit)?, openApp: () -> Unit) {
    val primaryLabel = when {
        onOpenExternal != null -> stringResource(R.string.sec_hr_open)
        !signedIn -> stringResource(R.string.site_login)
        else -> stringResource(when (kind) { SiteKind.Responder -> R.string.site_open_responder; SiteKind.Hr -> R.string.sec_hr_open; else -> R.string.site_open_accounting })
    }
    val primary: () -> Unit = { if (onOpenExternal != null) onOpenExternal() else if (!signedIn) onLogin() else openApp() }
    val secondaryLabel = if (onOpenExternal == null && !signedIn) stringResource(R.string.site_register) else null
    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(start = 16.dp, end = 16.dp, top = 10.dp, bottom = 120.dp), verticalArrangement = Arrangement.spacedBy(14.dp)) {
        SiteSlider(kind, primaryLabel, primary, secondaryLabel, onRegister)
        // every paid section has a free plan that never ends (owner 2026-12-04: no free trial months any more)
        Row(
            Modifier.fillMaxWidth().clip(RoundedCornerShape(20.dp)).background(MaterialTheme.colorScheme.primary.copy(alpha = 0.12f)).border(1.dp, MaterialTheme.colorScheme.primary.copy(alpha = 0.35f), RoundedCornerShape(20.dp)).clickable(onClick = openPrices).padding(14.dp),
            verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            SymbolIcon("🎁", 30.dp, tint = MaterialTheme.colorScheme.primary)
            Column(Modifier.weight(1f)) {
                Text(
                    stringResource(R.string.site_offerTitle),
                    fontWeight = FontWeight.ExtraBold, fontSize = 15.sp,
                )
                Text(stringResource(R.string.site_offerSub), color = MaterialTheme.colorScheme.onSurfaceVariant, fontSize = 12.5.sp, lineHeight = 19.sp)
            }
            Text(stringResource(R.string.prices_see) + " ‹", color = com.dalilacom.app.ui.theme.Tone.accent, fontWeight = FontWeight.ExtraBold, fontSize = 14.sp, maxLines = 1, softWrap = false)
        }
        // the three figures are one height, whichever of their labels wraps to two lines
        Row(Modifier.fillMaxWidth().height(androidx.compose.foundation.layout.IntrinsicSize.Min), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            for (i in 0..2) Column(
                Modifier.weight(1f).fillMaxHeight().clip(RoundedCornerShape(20.dp)).background(MaterialTheme.colorScheme.surface).border(1.dp, MaterialTheme.colorScheme.outlineVariant, RoundedCornerShape(20.dp)).padding(vertical = 14.dp, horizontal = 6.dp),
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.spacedBy(6.dp, Alignment.CenterVertically),
            ) {
                val figure = stringResource(kind.statN[i])
                // no figure (we never invent numbers): a small tick in a soft circle stands in its place, so the tile never looks empty
                if (figure.isBlank()) Box(Modifier.size(32.dp).clip(androidx.compose.foundation.shape.CircleShape).background(MaterialTheme.colorScheme.primary.copy(alpha = 0.12f)), contentAlignment = Alignment.Center) {
                    androidx.compose.material3.Icon(androidx.compose.material.icons.Icons.Rounded.Check, contentDescription = null, tint = MaterialTheme.colorScheme.primary, modifier = Modifier.size(18.dp))
                } else Text(figure, fontWeight = FontWeight.ExtraBold, fontSize = 22.sp, color = MaterialTheme.colorScheme.secondary)
                Text(stringResource(kind.statL[i]), fontSize = 12.sp, lineHeight = 17.sp, fontWeight = if (figure.isBlank()) FontWeight.SemiBold else FontWeight.Normal, color = if (figure.isBlank()) MaterialTheme.colorScheme.onSurface else MaterialTheme.colorScheme.onSurfaceVariant, textAlign = TextAlign.Center)
            }
        }
        Text(stringResource(R.string.site_featuresTitle), style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.ExtraBold)
        // the four features as one panel with hairline dividers (the same as the website), not four floating cards
        Card(Modifier.fillMaxWidth(), shape = RoundedCornerShape(18.dp), colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface), border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant)) {
            for (i in 0..3) {
                if (i > 0) androidx.compose.material3.HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
                Row(Modifier.padding(16.dp), horizontalArrangement = Arrangement.spacedBy(14.dp), verticalAlignment = Alignment.Top) {
                    Box(Modifier.size(42.dp).clip(RoundedCornerShape(12.dp)).background(MaterialTheme.colorScheme.primary.copy(alpha = 0.10f)), contentAlignment = Alignment.Center) { SymbolIcon(kind.featureIcons[i], 22.dp, tint = androidx.compose.ui.graphics.Color(0xFFC4552B)) }
                    Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                        Text(stringResource(kind.featureT[i]), fontWeight = FontWeight.Bold)
                        Text(stringResource(kind.featureD[i]), color = MaterialTheme.colorScheme.onSurfaceVariant, fontSize = 13.sp, lineHeight = 20.sp)
                    }
                }
            }
        }
        if (kind.detailT.isNotEmpty()) {
            Text(stringResource(R.string.site_detailsTitle), style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.ExtraBold)
            for (i in kind.detailT.indices) Card(Modifier.fillMaxWidth(), shape = RoundedCornerShape(22.dp), colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface), border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant)) {
                Row(Modifier.padding(14.dp), horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.Top) {
                    Box(Modifier.size(46.dp).clip(RoundedCornerShape(15.dp)).background(MaterialTheme.colorScheme.surfaceVariant), contentAlignment = Alignment.Center) { SymbolIcon(kind.featureIcons[i], 24.dp, tint = MaterialTheme.colorScheme.primary) }
                    Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                        Text(stringResource(kind.detailT[i]), fontWeight = FontWeight.Bold)
                        for (line in kind.detailB[i]) Text("• " + stringResource(line), color = MaterialTheme.colorScheme.onSurfaceVariant, fontSize = 13.sp, lineHeight = 20.sp)
                    }
                }
            }
        }
        Text(stringResource(R.string.site_stepsTitle), style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.ExtraBold)
        for (i in 0..2) Card(Modifier.fillMaxWidth(), shape = RoundedCornerShape(20.dp), colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface), border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant)) {
            Row(Modifier.padding(14.dp), horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.Top) {
                Box(Modifier.size(34.dp).clip(CircleShape).background(MaterialTheme.colorScheme.primary), contentAlignment = Alignment.Center) { Text("${i + 1}", fontWeight = FontWeight.ExtraBold, color = MaterialTheme.colorScheme.onPrimary) }
                Column {
                    Text(stringResource(kind.stepT[i]), fontWeight = FontWeight.Bold)
                    Text(stringResource(kind.stepD[i]), color = MaterialTheme.colorScheme.onSurfaceVariant, fontSize = 13.sp, lineHeight = 20.sp)
                }
            }
        }
        Text(stringResource(R.string.site_faq), style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.ExtraBold)
        var open by rememberSaveable(kind.key) { mutableStateOf(-1) }
        for (i in 0..3) Column(
            Modifier.fillMaxWidth().clip(RoundedCornerShape(18.dp)).background(MaterialTheme.colorScheme.surface).border(1.dp, MaterialTheme.colorScheme.outlineVariant, RoundedCornerShape(18.dp))
                .clickable { open = if (open == i) -1 else i }.padding(horizontal = 16.dp, vertical = 14.dp),
        ) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(stringResource(kind.faqQ[i]), fontWeight = FontWeight.Bold, modifier = Modifier.weight(1f))
                Text(if (open == i) "−" else "+", fontSize = 22.sp, color = MaterialTheme.colorScheme.secondary)
            }
            if (open == i) Text(stringResource(kind.faqA[i]), color = MaterialTheme.colorScheme.onSurfaceVariant, fontSize = 14.sp, lineHeight = 22.sp, modifier = Modifier.padding(top = 8.dp))
        }
        Column(
            Modifier.fillMaxWidth().clip(RoundedCornerShape(28.dp)).background(Color(0xFFB84C24)).padding(22.dp),
            horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            Text(stringResource(R.string.site_ctaTitle), color = Color.White, fontWeight = FontWeight.ExtraBold, fontSize = 22.sp)
            Text(stringResource(R.string.site_ctaSub), color = Color.White.copy(alpha = 0.92f), textAlign = TextAlign.Center)
            AppButton(onClick = primary, shape = RoundedCornerShape(999.dp), colors = androidx.compose.material3.ButtonDefaults.buttonColors(containerColor = Color.White, contentColor = Ink)) { Text(primaryLabel, fontWeight = FontWeight.Bold) }
        }
        homeEnd?.invoke(openApp)
        Spacer(Modifier.height(10.dp))
    }
}

/** How many seconds each slide of a section's intro page stays (the super admin sets it; read once at start). */
object SiteSlides {
    val seconds = kotlinx.coroutines.flow.MutableStateFlow(11)
}

/** Three slides with moving pictures; they change by themselves every few seconds, and the dots jump to one. */
@Composable
private fun SiteSlider(kind: SiteKind, primaryLabel: String, onPrimary: () -> Unit, secondaryLabel: String?, onSecondary: () -> Unit) {
    var page by remember { mutableStateOf(0) }
    val seconds by SiteSlides.seconds.collectAsState()
    LaunchedEffect(page, seconds) { delay(seconds * 1000L); page = (page + 1) % 3 }
    Box(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(30.dp)).border(1.dp, MaterialTheme.colorScheme.outlineVariant, RoundedCornerShape(30.dp))
            .background(MaterialTheme.colorScheme.surface).background(MaterialTheme.colorScheme.primary.copy(alpha = 0.09f)),
    ) {
        Crossfade(targetState = page, animationSpec = tween(500), label = "slide") { i ->
            Column(Modifier.fillMaxWidth().padding(start = 20.dp, end = 20.dp, top = 22.dp, bottom = 52.dp), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Box(Modifier.fillMaxWidth().height(220.dp), contentAlignment = Alignment.Center) { SiteArt(kind.art[i]) }
                Text(stringResource(kind.slideT[i]), fontWeight = FontWeight.ExtraBold, fontSize = 24.sp, lineHeight = 30.sp, textAlign = TextAlign.Center, color = MaterialTheme.colorScheme.onSurface)
                Text(stringResource(kind.slideD[i]), color = MaterialTheme.colorScheme.onSurfaceVariant, textAlign = TextAlign.Center, lineHeight = 22.sp)
                Spacer(Modifier.height(2.dp))
                AppButton(onClick = onPrimary, shape = RoundedCornerShape(999.dp), modifier = Modifier.fillMaxWidth()) { Text(primaryLabel, fontWeight = FontWeight.Bold) }
                if (secondaryLabel != null) AppOutlinedButton(onClick = onSecondary, shape = RoundedCornerShape(999.dp), border = BorderStroke(1.dp, MaterialTheme.colorScheme.primary), modifier = Modifier.fillMaxWidth()) { Text(secondaryLabel, color = MaterialTheme.colorScheme.secondary) }
            }
        }
        Row(Modifier.align(Alignment.BottomCenter).padding(bottom = 18.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            for (i in 0..2) Box(Modifier.height(9.dp).width(if (i == page) 28.dp else 9.dp).clip(CircleShape).background(if (i == page) MaterialTheme.colorScheme.secondary else MaterialTheme.colorScheme.onSurface.copy(alpha = 0.3f)).clickable { page = i })
        }
    }
}

@Composable private fun appear(delayMs: Int): Float {
    val a = remember { Animatable(0f) }
    LaunchedEffect(Unit) { delay(delayMs.toLong()); a.animateTo(1f, tween(500)) }
    return a.value
}
@Composable private fun wave(from: Float, to: Float, ms: Int): Float {
    val t = rememberInfiniteTransition(label = "wave")
    return t.animateFloat(from, to, infiniteRepeatable(tween(ms, easing = LinearEasing), RepeatMode.Reverse), label = "w").value
}
@Composable private fun card(modifier: Modifier = Modifier, content: @Composable () -> Unit) {
    Box(modifier.clip(RoundedCornerShape(22.dp)).background(Color.White).padding(14.dp)) { content() }
}

/** The pictures: small scenes drawn with boxes and text, moving while their slide is on. */
@Composable
private fun SiteArt(name: String) {
    when (name) {
        "chat" -> Box(Modifier.width(310.dp), contentAlignment = Alignment.BottomCenter) {
            val a = appear(150)
            androidx.compose.foundation.Image(
                painter = androidx.compose.ui.res.painterResource(R.drawable.responder_night_photo), contentDescription = null, contentScale = androidx.compose.ui.layout.ContentScale.Crop,
                modifier = Modifier.fillMaxWidth().aspectRatio(1.5f).graphicsLayer { alpha = a }.clip(RoundedCornerShape(24.dp)),
            )
            Column(Modifier.align(Alignment.TopStart).padding(12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text(stringResource(R.string.site_art_chat1), fontWeight = FontWeight.ExtraBold, fontSize = 13.sp, color = Ink, modifier = Modifier.clip(RoundedCornerShape(999.dp)).background(Color.White).padding(horizontal = 14.dp, vertical = 6.dp))
            }
            Box(Modifier.align(Alignment.BottomEnd).padding(12.dp)) { Text(stringResource(R.string.site_art_chat2), fontWeight = FontWeight.ExtraBold, fontSize = 13.sp, color = MaterialTheme.colorScheme.onPrimary, modifier = Modifier.clip(RoundedCornerShape(999.dp)).background(MaterialTheme.colorScheme.primary).padding(horizontal = 14.dp, vertical = 6.dp)) }
        }
        "orbit" -> Box(Modifier.width(310.dp), contentAlignment = Alignment.BottomCenter) {
            val a = appear(150)
            androidx.compose.foundation.Image(
                painter = androidx.compose.ui.res.painterResource(R.drawable.responder_devices_photo), contentDescription = null, contentScale = androidx.compose.ui.layout.ContentScale.Crop,
                modifier = Modifier.fillMaxWidth().aspectRatio(1.5f).graphicsLayer { alpha = a }.clip(RoundedCornerShape(24.dp)),
            )
        }
        "ai" -> Box(Modifier.width(310.dp), contentAlignment = Alignment.BottomCenter) {
            val a = appear(150)
            androidx.compose.foundation.Image(
                painter = androidx.compose.ui.res.painterResource(R.drawable.responder_owner_photo), contentDescription = null, contentScale = androidx.compose.ui.layout.ContentScale.Crop,
                modifier = Modifier.fillMaxWidth().aspectRatio(1.5f).graphicsLayer { alpha = a }.clip(RoundedCornerShape(24.dp)),
            )
            Row(Modifier.align(Alignment.BottomCenter).padding(12.dp), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                Text(stringResource(R.string.site_art_kw1), fontWeight = FontWeight.Bold, fontSize = 13.sp, color = Ink, modifier = Modifier.clip(RoundedCornerShape(999.dp)).background(Color.White).padding(horizontal = 14.dp, vertical = 6.dp))
                Text(stringResource(R.string.site_art_kw2), fontWeight = FontWeight.Bold, fontSize = 13.sp, color = Ink, modifier = Modifier.clip(RoundedCornerShape(999.dp)).background(Color.White).padding(horizontal = 14.dp, vertical = 6.dp))
                Text(stringResource(R.string.site_art_kw3), fontWeight = FontWeight.Bold, fontSize = 13.sp, color = Ink, modifier = Modifier.clip(RoundedCornerShape(999.dp)).background(Color.White).padding(horizontal = 14.dp, vertical = 6.dp))
            }
        }
        "bars" -> Box(Modifier.width(310.dp), contentAlignment = Alignment.BottomCenter) {
            val a = appear(150)
            androidx.compose.foundation.Image(
                painter = androidx.compose.ui.res.painterResource(R.drawable.accounting_exec_photo), contentDescription = null, contentScale = androidx.compose.ui.layout.ContentScale.Crop,
                modifier = Modifier.fillMaxWidth().aspectRatio(1.5f).graphicsLayer { alpha = a }.clip(RoundedCornerShape(24.dp)),
            )
            Box(Modifier.align(Alignment.TopStart).padding(12.dp)) { Text(stringResource(R.string.site_art_net) + "  + 1,250", fontWeight = FontWeight.ExtraBold, fontSize = 14.sp, color = Color(0xFF1E7E34), modifier = Modifier.clip(RoundedCornerShape(999.dp)).background(Color.White).padding(horizontal = 16.dp, vertical = 7.dp)) }
        }
        "receipt" -> Box(Modifier.width(310.dp), contentAlignment = Alignment.BottomCenter) {
            val a = appear(150)
            androidx.compose.foundation.Image(
                painter = androidx.compose.ui.res.painterResource(R.drawable.accounting_scan_photo), contentDescription = null, contentScale = androidx.compose.ui.layout.ContentScale.Crop,
                modifier = Modifier.fillMaxWidth().aspectRatio(1.5f).graphicsLayer { alpha = a }.clip(RoundedCornerShape(24.dp)),
            )
            // the scanning line moves over the paper, as when the app reads the invoice
            val y = wave(0f, 1f, 2200)
            Box(Modifier.fillMaxWidth(0.86f).padding(bottom = 18.dp).graphicsLayer { translationY = -(y * 70.dp.toPx()) }.height(3.dp).background(MaterialTheme.colorScheme.primary))
            Box(Modifier.align(Alignment.TopStart).padding(12.dp)) { Text(stringResource(R.string.site_art_invoice) + "  86.40", fontWeight = FontWeight.ExtraBold, fontSize = 14.sp, color = Ink, modifier = Modifier.clip(RoundedCornerShape(999.dp)).background(Color.White).padding(horizontal = 14.dp, vertical = 6.dp)) }
        }
        "stock" -> Box(Modifier.width(310.dp), contentAlignment = Alignment.BottomCenter) {
            val a = appear(150)
            androidx.compose.foundation.Image(
                painter = androidx.compose.ui.res.painterResource(R.drawable.accounting_stock_photo), contentDescription = null, contentScale = androidx.compose.ui.layout.ContentScale.Crop,
                modifier = Modifier.fillMaxWidth().aspectRatio(1.5f).graphicsLayer { alpha = a }.clip(RoundedCornerShape(24.dp)),
            )
            Box(Modifier.align(Alignment.TopStart).padding(12.dp)) { Text(stringResource(R.string.site_art_item3) + "  ·  " + stringResource(R.string.site_art_low), fontWeight = FontWeight.ExtraBold, fontSize = 13.sp, color = Color(0xFFB71C1C), modifier = Modifier.clip(RoundedCornerShape(999.dp)).background(Color(0xFFFDECEA)).padding(horizontal = 14.dp, vertical = 6.dp)) }
        }
        "team" -> Box(Modifier.width(310.dp), contentAlignment = Alignment.BottomCenter) {
            val a = appear(150)
            androidx.compose.foundation.Image(
                painter = androidx.compose.ui.res.painterResource(R.drawable.hr_team_photo), contentDescription = null, contentScale = androidx.compose.ui.layout.ContentScale.Crop,
                modifier = Modifier.fillMaxWidth().aspectRatio(1.5f).graphicsLayer { alpha = a }.clip(RoundedCornerShape(24.dp)),
            )
            Box(Modifier.align(Alignment.TopStart).padding(12.dp)) { Text("✓ " + stringResource(R.string.site_art_present) + " 5/5", fontWeight = FontWeight.ExtraBold, color = Color(0xFF1E7E34), modifier = Modifier.clip(RoundedCornerShape(999.dp)).background(Color.White).padding(horizontal = 18.dp, vertical = 7.dp)) }
        }
        "payslip" -> Box(Modifier.width(310.dp), contentAlignment = Alignment.BottomCenter) {
            val a = appear(150)
            androidx.compose.foundation.Image(
                painter = androidx.compose.ui.res.painterResource(R.drawable.hr_payroll_photo), contentDescription = null, contentScale = androidx.compose.ui.layout.ContentScale.Crop,
                modifier = Modifier.fillMaxWidth().aspectRatio(1.5f).graphicsLayer { alpha = a }.clip(RoundedCornerShape(24.dp)),
            )
            Box(Modifier.align(Alignment.TopStart).padding(12.dp)) { Text(stringResource(R.string.site_art_netpay) + "  1,840", fontWeight = FontWeight.ExtraBold, fontSize = 13.sp, color = Color(0xFF1E7E34), modifier = Modifier.clip(RoundedCornerShape(999.dp)).background(Color.White).padding(horizontal = 14.dp, vertical = 6.dp)) }
        }
        else -> Box(Modifier.width(310.dp), contentAlignment = Alignment.BottomCenter) {
            val a = appear(150)
            androidx.compose.foundation.Image(
                painter = androidx.compose.ui.res.painterResource(R.drawable.hr_leave_photo), contentDescription = null, contentScale = androidx.compose.ui.layout.ContentScale.Crop,
                modifier = Modifier.fillMaxWidth().aspectRatio(1.5f).graphicsLayer { alpha = a }.clip(RoundedCornerShape(24.dp)),
            )
            Box(Modifier.align(Alignment.TopStart).padding(12.dp)) { Text(stringResource(R.string.site_art_leave) + "  ✓", fontWeight = FontWeight.ExtraBold, fontSize = 13.sp, color = Color(0xFF1E7E34), modifier = Modifier.clip(RoundedCornerShape(999.dp)).background(Color.White).padding(horizontal = 14.dp, vertical = 6.dp)) }
        }

    }
}
