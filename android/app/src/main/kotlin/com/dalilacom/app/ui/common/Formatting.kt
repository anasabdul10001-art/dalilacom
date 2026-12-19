package com.dalilacom.app.ui.common

import com.dalilacom.app.R
import com.dalilacom.app.ui.i18n.AppStrings
import androidx.compose.runtime.getValue
import androidx.compose.runtime.setValue
import androidx.compose.ui.graphics.Color

/** The money of the shopper's country (from the server: dollars in Syria for now); a state, so every price on screen follows a change. */
object Market {
    var currency by androidx.compose.runtime.mutableStateOf("EUR")
}

private val SYMBOLS = mapOf("USD" to "$", "EUR" to "€", "GBP" to "£", "TRY" to "₺")

fun formatCents(cents: Int): String {
    val amount = "%.2f".format(java.util.Locale.US, cents / 100.0)
    val code = Market.currency
    val symbol = SYMBOLS[code] ?: return "$amount $code"
    return if (AppStrings.language == "en") "$symbol$amount" else "$amount $symbol"
}

fun orderStatusLabel(status: String): String = when (status) {
    "PENDING" -> AppStrings.get(R.string.s_8aed060f)
    "CONFIRMED" -> AppStrings.get(R.string.s_44048fac)
    "PREPARING" -> AppStrings.get(R.string.s_a6a44b5b)
    "SHIPPED" -> AppStrings.get(R.string.s_f79140d3)
    "DELIVERED" -> AppStrings.get(R.string.s_ea16c0e6)
    "CANCELLED" -> AppStrings.get(R.string.s_5f05466a)
    else -> status
}

@androidx.compose.runtime.Composable
fun orderStatusColor(status: String): Color = when (status) {
    "DELIVERED" -> com.dalilacom.app.ui.theme.Tone.success
    "CANCELLED" -> com.dalilacom.app.ui.theme.Tone.danger
    "SHIPPED" -> com.dalilacom.app.ui.theme.Tone.info
    "PREPARING" -> com.dalilacom.app.ui.theme.Tone.accent
    else -> com.dalilacom.app.ui.theme.Tone.warning
}

/** Mirrors the server's ALLOWED_TRANSITIONS in order.routes.ts — the server enforces this for
 * real, this copy only decides which buttons make sense to show. */
val ORDER_STATUS_TRANSITIONS: Map<String, List<String>> = mapOf(
    "PENDING" to listOf("CONFIRMED", "CANCELLED"),
    "CONFIRMED" to listOf("PREPARING", "CANCELLED"),
    "PREPARING" to listOf("SHIPPED", "CANCELLED"),
    "SHIPPED" to listOf("DELIVERED"),
    "DELIVERED" to emptyList(),
    "CANCELLED" to emptyList(),
)

fun orderActionLabel(nextStatus: String): String = when (nextStatus) {
    "CONFIRMED" -> AppStrings.get(R.string.s_d1feb875)
    "PREPARING" -> AppStrings.get(R.string.s_8a3cd750)
    "SHIPPED" -> AppStrings.get(R.string.s_f79140d3)
    "DELIVERED" -> AppStrings.get(R.string.s_ea16c0e6)
    "CANCELLED" -> AppStrings.get(R.string.s_e776b020)
    else -> nextStatus
}
