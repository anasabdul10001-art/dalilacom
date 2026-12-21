package com.dalilacom.app.ui.pricing

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Check
import androidx.compose.material.icons.rounded.Remove
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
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
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.dalilacom.app.R
import com.dalilacom.app.data.network.CatalogDto
import com.dalilacom.app.data.network.CatalogPlanDto
import com.dalilacom.app.data.network.PlanFeatureDto
import com.dalilacom.app.data.network.Usd
import com.dalilacom.app.ui.common.AppButton
import com.dalilacom.app.ui.common.AppOutlinedButton
import com.dalilacom.app.ui.common.SiteKind

private val Success @Composable get() = com.dalilacom.app.ui.theme.Tone.success
private val SuccessBg @Composable get() = com.dalilacom.app.ui.theme.Tone.successBg
private val Deep = Color(0xFFC4552B) // the ribbon's ground, under white letters

/** Which catalogue groups hold a section's plans, first match wins (the responder's unified plans come first). */
private fun servicesOf(kind: SiteKind) = when (kind) {
    SiteKind.Accounting -> listOf("ACCOUNTING")
    SiteKind.Hr -> listOf("HR")
    SiteKind.Responder -> listOf("RESPONDER_BASIC", "RESPONDER_MERCHANT", "RESPONDER_CUSTOMER")
}

private fun CatalogPlanDto.yearly() = durationDays >= 360
// "monthly" and "yearly" at the end of a plan name; the Arabic words are built from their letter codes
private val periodWords = listOf(intArrayOf(0x634, 0x647, 0x631, 0x64A), intArrayOf(0x633, 0x646, 0x648, 0x64A)).map { String(it, 0, it.size) } + listOf("monthly", "yearly", "annual")
private val periodSuffix = Regex("""\s*[(\-—–]\s*(""" + periodWords.joinToString("|") + """)\s*\)?\s*$""", RegexOption.IGNORE_CASE)

/**
 * A section's own prices page, the same on the website: the plans side by side (monthly or yearly when both have several),
 * the plan people pick most marked (the admin's pick, else the middle of three or more; with only a month and a year, the year as the better deal).
 */
@Composable
fun SectionPrices(kind: SiteKind, signedIn: Boolean, loadCatalog: suspend () -> CatalogDto?, onFree: () -> Unit = {}, onPick: (CatalogPlanDto) -> Unit) {
    var loading by remember { mutableStateOf(true) }
    var catalog by remember { mutableStateOf<CatalogDto?>(null) }
    LaunchedEffect(kind) { catalog = loadCatalog(); loading = false }
    if (loading) { Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) { CircularProgressIndicator() }; return }
    val groups = catalog?.services.orEmpty()
    val all = servicesOf(kind).firstNotNullOfOrNull { s -> groups.firstOrNull { it.service == s }?.plans?.takeIf { it.isNotEmpty() } }.orEmpty()
    if (all.isEmpty()) {
        Text(stringResource(R.string.pricing_empty), modifier = Modifier.padding(24.dp).fillMaxWidth(), textAlign = TextAlign.Center, color = MaterialTheme.colorScheme.onSurfaceVariant)
        return
    }
    val monthly = all.filterNot { it.yearly() }
    val yearly = all.filter { it.yearly() }
    // how much a year saves against twelve months of the plan at the same place in the price list
    val saving = run {
        val m = monthly.sortedBy { it.priceCredits ?: 0 }
        yearly.sortedBy { it.priceCredits ?: 0 }.mapIndexedNotNull { i, y ->
            val per = m.getOrNull(i)?.priceCredits ?: return@mapIndexedNotNull null
            val price = y.priceCredits ?: return@mapIndexedNotNull null
            if (per <= 0) null else Math.round((1 - price.toDouble() / (per * 12)) * 100).toInt()
        }.maxOrNull() ?: 0
    }
    val toggle = monthly.size > 1 && yearly.size > 1
    var yearlyOn by rememberSaveable(kind.key + "period") { mutableStateOf(false) }
    val shown = if (!toggle) all else if (yearlyOn) yearly else monthly
    val marked = shown.firstOrNull { it.featured } ?: if (shown.size >= 3) shown.sortedBy { it.priceCredits ?: 0 }[shown.size / 2] else null
    val bestValue = if (marked == null && saving > 0) shown.firstOrNull { it.yearly() } else null
    val hotId = (marked ?: bestValue)?.id
    val trial = all.maxOf { it.trialDays }
    val bare: (CatalogPlanDto) -> String = { periodSuffix.replace(it.name, "").trim() }
    val sameNames = shown.map(bare).toSet().size < shown.size
    val monthlyName = stringResource(R.string.prices_monthly)
    val yearlyName = stringResource(R.string.prices_yearly)
    val sectionFeats = kind.featureT.map { PlanFeatureDto(stringResource(it), true) }

    Column(
        Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(start = 16.dp, end = 16.dp, top = 14.dp, bottom = 120.dp),
        verticalArrangement = Arrangement.spacedBy(18.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Text(stringResource(R.string.prices_title), fontWeight = FontWeight.ExtraBold, fontSize = 22.sp, textAlign = TextAlign.Center)
        Text(
            if (trial > 0) stringResource(R.string.prices_sub_trial, trial) else stringResource(R.string.prices_sub),
            color = MaterialTheme.colorScheme.onSurfaceVariant, textAlign = TextAlign.Center,
        )
        if (toggle) {
            Row(
                Modifier.clip(CircleShape).background(MaterialTheme.colorScheme.surfaceVariant).padding(4.dp),
                horizontalArrangement = Arrangement.spacedBy(4.dp),
            ) {
                PeriodChip(monthlyName, null, !yearlyOn) { yearlyOn = false }
                PeriodChip(yearlyName, if (saving > 0) stringResource(R.string.prices_save, saving) else null, yearlyOn) { yearlyOn = true }
            }
        } else if (saving > 0) {
            Text(stringResource(R.string.prices_year_saves, saving), color = Success, fontWeight = FontWeight.Bold)
        }
        FreeCard(kind, catalog, stringResource(if (!signedIn) R.string.prices_start_now else R.string.prices_free_start), onFree)
        shown.forEach { plan ->
            val hot = plan.id == hotId
            PriceCard(
                plan = plan,
                name = if (sameNames) (if (plan.yearly()) yearlyName else monthlyName) else bare(plan),
                ribbon = if (!hot) null else stringResource(if (plan == bestValue) R.string.prices_best_value else R.string.prices_popular),
                features = plan.features.ifEmpty { sectionFeats },
                actionLabel = stringResource(if (!signedIn) R.string.prices_start_now else if (plan.trialDays > 0) R.string.prices_start_trial else R.string.prices_choose),
                onPick = { onPick(plan) },
            )
        }
        Text(stringResource(R.string.prices_foot), color = MaterialTheme.colorScheme.onSurfaceVariant, style = MaterialTheme.typography.bodySmall, textAlign = TextAlign.Center)
    }
}

/** A section's free plan that never ends (owner 2026-12-04): small limits, nothing to buy. An account without a paid plan is on it. */
@Composable
private fun FreeCard(kind: SiteKind, catalog: CatalogDto?, actionLabel: String, onClick: () -> Unit) {
    val included = mutableListOf<String>()
    val excluded = mutableListOf<String>()
    val description: String
    when (kind) {
        SiteKind.Responder -> {
            val free = catalog?.responderFree ?: return
            val l = free.limits
            description = stringResource(R.string.prices_free_desc)
            included += when (val n = free.maxConnections) { 1 -> stringResource(R.string.prices_free_one_connection); null -> stringResource(R.string.prices_free_any_connections); else -> stringResource(R.string.prices_free_connections, n) }
            included += l.repliesPerMonth?.let { stringResource(R.string.prices_free_replies, it) } ?: stringResource(R.string.prices_free_replies_any)
            included += l.rules?.let { stringResource(R.string.prices_free_rules, it) } ?: stringResource(R.string.prices_free_rules_any)
            included += l.posts?.let { stringResource(R.string.prices_free_posts, it) } ?: stringResource(R.string.prices_free_posts_any)
            if (l.welcome) included += stringResource(R.string.prices_free_welcome)
            excluded += stringResource(R.string.prices_free_no_ai)
            if (!l.broadcasts) excluded += stringResource(R.string.prices_free_no_broadcasts)
            if ((l.flows ?: 1) == 0) excluded += stringResource(R.string.prices_free_no_flows)
        }
        SiteKind.Accounting -> {
            val free = catalog?.accountingFree ?: return
            description = stringResource(R.string.prices_free_acc_desc)
            included += free.operationsPerMonth?.let { stringResource(R.string.prices_free_ops, it) } ?: stringResource(R.string.prices_free_ops_any)
            included += stringResource(R.string.prices_free_acc_basics)
            if (!free.invoiceScan) excluded += stringResource(R.string.prices_free_no_scan)
            if (!free.export) excluded += stringResource(R.string.prices_free_no_export)
            excluded += stringResource(R.string.prices_free_no_staff)
        }
        SiteKind.Hr -> {
            val free = catalog?.hrFree ?: return
            description = stringResource(R.string.prices_free_hr_desc)
            included += free.maxEmployees?.let { stringResource(R.string.prices_free_employees, it) } ?: stringResource(R.string.prices_free_employees_any)
            included += stringResource(R.string.prices_free_hr_basics)
        }
    }
    included += stringResource(R.string.prices_free_no_end)
    CardFrame(
        name = stringResource(R.string.prices_free_name),
        description = description,
        price = stringResource(R.string.pricing_usd, "0"),
        period = stringResource(R.string.prices_free_forever),
        actionLabel = actionLabel,
        onClick = onClick,
        features = included.map { PlanFeatureDto(it, true) } + excluded.map { PlanFeatureDto(it, false) },
    )
}

@Composable
private fun CardFrame(name: String, description: String, price: String, period: String, actionLabel: String, onClick: () -> Unit, features: List<PlanFeatureDto>) {
    Surface(
        shape = RoundedCornerShape(22.dp),
        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
        color = MaterialTheme.colorScheme.surface,
        modifier = Modifier.fillMaxWidth(),
    ) {
        Column(Modifier.padding(start = 20.dp, end = 20.dp, top = 24.dp, bottom = 20.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Text(name, fontWeight = FontWeight.Bold, fontSize = 19.sp)
            Text(description, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            Row(verticalAlignment = Alignment.Bottom, modifier = Modifier.padding(top = 4.dp)) {
                Text(price, fontWeight = FontWeight.ExtraBold, fontSize = 32.sp)
                Spacer(Modifier.width(6.dp))
                Text("/ $period", color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.padding(bottom = 6.dp))
            }
            Spacer(Modifier.height(4.dp))
            AppOutlinedButton(onClick = onClick, modifier = Modifier.fillMaxWidth()) { Text(actionLabel, fontWeight = FontWeight.Bold) }
            Spacer(Modifier.height(6.dp))
            HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
            Spacer(Modifier.height(6.dp))
            features.forEach { FeatureRow(it) }
        }
    }
}

@Composable
private fun FeatureRow(f: PlanFeatureDto) {
    Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.padding(vertical = 3.dp)) {
        Box(
            Modifier.size(20.dp).clip(CircleShape).background(if (f.included) SuccessBg else MaterialTheme.colorScheme.surfaceVariant),
            contentAlignment = Alignment.Center,
        ) {
            Icon(if (f.included) Icons.Rounded.Check else Icons.Rounded.Remove, null, tint = if (f.included) Success else MaterialTheme.colorScheme.outline, modifier = Modifier.size(14.dp))
        }
        Spacer(Modifier.width(10.dp))
        Text(f.text, style = MaterialTheme.typography.bodyMedium, color = if (f.included) MaterialTheme.colorScheme.onSurface else MaterialTheme.colorScheme.onSurfaceVariant)
    }
}

@Composable
private fun PeriodChip(label: String, badge: String?, on: Boolean, onClick: () -> Unit) {
    Row(
        Modifier.clip(CircleShape).background(if (on) MaterialTheme.colorScheme.surface else Color.Transparent).clickable(onClick = onClick).padding(horizontal = 18.dp, vertical = 9.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(label, fontWeight = FontWeight.Bold, color = if (on) com.dalilacom.app.ui.theme.Tone.accent else MaterialTheme.colorScheme.onSurface)
        if (badge != null) {
            Spacer(Modifier.width(6.dp))
            Text(badge, fontSize = 11.sp, fontWeight = FontWeight.Bold, color = Success, modifier = Modifier.clip(CircleShape).background(SuccessBg).padding(horizontal = 7.dp, vertical = 2.dp))
        }
    }
}

@Composable
private fun PriceCard(plan: CatalogPlanDto, name: String, ribbon: String?, features: List<PlanFeatureDto>, actionLabel: String, onPick: () -> Unit) {
    val primary = MaterialTheme.colorScheme.primary
    val hot = ribbon != null
    Box(Modifier.fillMaxWidth().padding(top = if (hot) 12.dp else 0.dp)) {
        Surface(
            shape = RoundedCornerShape(22.dp),
            border = if (hot) BorderStroke(2.dp, primary) else BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
            color = MaterialTheme.colorScheme.surface,
            modifier = Modifier.fillMaxWidth().then(if (hot) Modifier.shadow(14.dp, RoundedCornerShape(22.dp), ambientColor = primary, spotColor = primary) else Modifier),
        ) {
            Column(Modifier.padding(start = 20.dp, end = 20.dp, top = 24.dp, bottom = 20.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                Text(name, fontWeight = FontWeight.Bold, fontSize = 19.sp)
                plan.description?.takeIf { it.isNotBlank() }?.let { Text(it, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant) }
                Row(verticalAlignment = Alignment.Bottom, modifier = Modifier.padding(top = 4.dp)) {
                    if (plan.discountPercent > 0 && (plan.originalPriceCredits ?: 0) > 0) {
                        Text(stringResource(R.string.pricing_usd, Usd.num(plan.originalPriceCredits!!)), color = MaterialTheme.colorScheme.onSurfaceVariant, textDecoration = TextDecoration.LineThrough)
                        Spacer(Modifier.width(6.dp))
                    }
                    Text(planPriceText(plan, ""), fontWeight = FontWeight.ExtraBold, fontSize = 32.sp)
                    Spacer(Modifier.width(6.dp))
                    Text("/ " + stringResource(if (plan.yearly()) R.string.pricing_year else R.string.pricing_month), color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.padding(bottom = 6.dp))
                }
                if (plan.yearly() && (plan.priceCredits ?: 0) > 0) {
                    Text(stringResource(R.string.prices_per_month, stringResource(R.string.pricing_usd, Usd.num(Math.round(plan.priceCredits!! / 12.0).toInt()))), color = Success, fontWeight = FontWeight.Bold, fontSize = 13.sp)
                }
                if (plan.discountPercent > 0) Text(stringResource(R.string.pricing_discount_off, plan.discountPercent), color = Success, fontWeight = FontWeight.Bold, fontSize = 13.sp)
                if (plan.trialDays > 0) Text(stringResource(R.string.pricing_trial, plan.trialDays), color = com.dalilacom.app.ui.theme.Tone.accent, fontWeight = FontWeight.Bold, fontSize = 13.sp)
                Spacer(Modifier.height(4.dp))
                if (hot) AppButton(onClick = onPick, enabled = plan.priceCredits != null, modifier = Modifier.fillMaxWidth()) { Text(actionLabel, fontWeight = FontWeight.Bold) }
                else AppOutlinedButton(onClick = onPick, enabled = plan.priceCredits != null, modifier = Modifier.fillMaxWidth()) { Text(actionLabel, fontWeight = FontWeight.Bold) }
                if (features.isNotEmpty()) {
                    Spacer(Modifier.height(6.dp))
                    HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
                    Spacer(Modifier.height(6.dp))
                    (features.filter { it.included } + features.filterNot { it.included }).forEach { f ->
                        Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.padding(vertical = 3.dp)) {
                            Box(
                                Modifier.size(20.dp).clip(CircleShape).background(if (f.included) SuccessBg else MaterialTheme.colorScheme.surfaceVariant),
                                contentAlignment = Alignment.Center,
                            ) {
                                Icon(if (f.included) Icons.Rounded.Check else Icons.Rounded.Remove, null, tint = if (f.included) Success else MaterialTheme.colorScheme.outline, modifier = Modifier.size(14.dp))
                            }
                            Spacer(Modifier.width(10.dp))
                            Text(f.text, style = MaterialTheme.typography.bodyMedium, color = if (f.included) MaterialTheme.colorScheme.onSurface else MaterialTheme.colorScheme.onSurfaceVariant)
                        }
                    }
                }
            }
        }
        if (ribbon != null) {
            Text(
                ribbon,
                color = Color.White, fontWeight = FontWeight.ExtraBold, fontSize = 12.5.sp,
                modifier = Modifier.align(Alignment.TopCenter).offset(y = (-12).dp)
                    .clip(CircleShape).background(Deep).padding(horizontal = 16.dp, vertical = 5.dp),
            )
        }
    }
}
