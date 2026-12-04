package com.dalilacom.app.ui.pricing

import com.dalilacom.app.ui.common.AppButton
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Button
import androidx.compose.material.icons.rounded.CheckCircle
import androidx.compose.material.icons.rounded.RemoveCircleOutline
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.unit.dp
import com.dalilacom.app.R
import com.dalilacom.app.data.network.CatalogPlanDto

/** What a plan costs, in US dollars. */
@Composable
fun planPriceText(plan: CatalogPlanDto, creditName: String): String = when (plan.priceCredits) {
    null -> stringResource(R.string.pricing_not_priced)
    0 -> stringResource(R.string.pricing_free)
    else -> stringResource(R.string.pricing_usd, com.dalilacom.app.data.network.Usd.num(plan.priceCredits))
}

/** A plan length for people: 30 days is "month", 365 is "year", anything else stays in days. */
@Composable
fun planPeriodLabel(days: Int): String = when (days) {
    30 -> stringResource(R.string.pricing_month)
    365 -> stringResource(R.string.pricing_year)
    else -> stringResource(R.string.pricing_days, days)
}

@Composable
fun planEveryLabel(days: Int): String = when (days) {
    30 -> stringResource(R.string.pricing_every_month)
    365 -> stringResource(R.string.pricing_every_year)
    else -> stringResource(R.string.pricing_every_days, days)
}

/** One plan: name, price, length, free period, what it includes — and a button when it can be bought. */
@Composable
fun PlanCard(plan: CatalogPlanDto, creditName: String, actionLabel: String?, busy: Boolean, onAction: () -> Unit) {
    // the length goes under the price; the other facts are a short line under the description
    val facts = buildList {
        if (plan.trialDays > 0) add(stringResource(R.string.pricing_trial, plan.trialDays))
        if (plan.priceFrom == "country") add(stringResource(R.string.pricing_your_country))
        plan.monthlyBroadcastLimit?.takeIf { it > 0 }?.let { add(stringResource(R.string.pricing_broadcasts, it)) }
        plan.monthlyPostLimit?.takeIf { it > 0 }?.let { add(stringResource(R.string.pricing_posts, it)) }
    }
    val primary = MaterialTheme.colorScheme.primary
    Surface(shape = RoundedCornerShape(20.dp), border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant), color = MaterialTheme.colorScheme.surface, modifier = Modifier.fillMaxWidth()) {
        Column(Modifier.padding(18.dp)) {
            Row(Modifier.fillMaxWidth(), verticalAlignment = androidx.compose.ui.Alignment.Top) {
                Column(Modifier.weight(1f)) {
                    Text(plan.name, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
                    if (plan.discountPercent > 0) {
                        Text(
                            stringResource(R.string.pricing_discount_off, plan.discountPercent) + (plan.discountEndsAt?.let { " • " + stringResource(R.string.pricing_offer_until, it.take(10)) } ?: ""),
                            style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.secondary, fontWeight = FontWeight.Bold, modifier = Modifier.padding(top = 2.dp),
                        )
                    }
                }
                Spacer(Modifier.width(12.dp))
                Column(horizontalAlignment = androidx.compose.ui.Alignment.End) {
                    if (plan.discountPercent > 0 && (plan.originalPriceCredits ?: 0) > 0) {
                        Text(stringResource(R.string.pricing_usd, com.dalilacom.app.data.network.Usd.num(plan.originalPriceCredits!!)), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant, textDecoration = TextDecoration.LineThrough)
                    }
                    Text(planPriceText(plan, creditName), style = MaterialTheme.typography.titleLarge, color = primary, fontWeight = FontWeight.ExtraBold)
                    Text(planPeriodLabel(plan.durationDays), style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
            }
            plan.description?.takeIf { it.isNotBlank() }?.let {
                Spacer(Modifier.height(8.dp))
                Text(it, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
            if (facts.isNotEmpty()) Text(facts.joinToString(" • "), style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.padding(top = 6.dp))
            if (plan.features.isNotEmpty()) {
                Spacer(Modifier.height(12.dp))
                androidx.compose.material3.HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant.copy(alpha = 0.6f))
                Spacer(Modifier.height(10.dp))
                Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    plan.features.forEach { feature ->
                        Row(verticalAlignment = androidx.compose.ui.Alignment.CenterVertically) {
                            androidx.compose.material3.Icon(
                                if (feature.included) androidx.compose.material.icons.Icons.Rounded.CheckCircle else androidx.compose.material.icons.Icons.Rounded.RemoveCircleOutline,
                                contentDescription = null,
                                tint = if (feature.included) primary else MaterialTheme.colorScheme.outline,
                                modifier = Modifier.size(18.dp),
                            )
                            Spacer(Modifier.width(8.dp))
                            Text(
                                feature.text,
                                style = MaterialTheme.typography.bodyMedium,
                                color = if (feature.included) MaterialTheme.colorScheme.onSurface else MaterialTheme.colorScheme.onSurfaceVariant,
                                textDecoration = if (feature.included) null else TextDecoration.LineThrough,
                            )
                        }
                    }
                }
            }
            if (actionLabel != null) {
                Spacer(Modifier.height(16.dp))
                AppButton(onClick = onAction, enabled = !busy, modifier = Modifier.fillMaxWidth()) { Text(actionLabel, fontWeight = FontWeight.Bold) }
            }
        }
    }
}

/** The service's own welcome: what it is, the free period and the price after it, and that continuing starts the free period. */
@Composable
fun ServiceWelcome(title: String, body: String, trialDays: Int, price: String, periodDays: Int) {
    Surface(shape = RoundedCornerShape(18.dp), color = MaterialTheme.colorScheme.surfaceVariant, modifier = Modifier.fillMaxWidth()) {
        Column(Modifier.padding(16.dp)) {
            Text(title, style = MaterialTheme.typography.titleLarge, color = MaterialTheme.colorScheme.primary)
            Spacer(Modifier.height(6.dp))
            Text(body, style = MaterialTheme.typography.bodyMedium)
            Spacer(Modifier.height(8.dp))
            Text(
                if (trialDays > 0) stringResource(R.string.intro_trial, trialDays, price, planEveryLabel(periodDays)) else stringResource(R.string.intro_no_trial, price, planEveryLabel(periodDays)),
                style = MaterialTheme.typography.bodyMedium,
                fontWeight = FontWeight.Bold,
            )
            if (trialDays > 0) {
                Spacer(Modifier.height(4.dp))
                Text(stringResource(R.string.intro_after_continue), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
        }
    }
}
