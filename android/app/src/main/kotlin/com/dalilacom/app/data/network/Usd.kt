package com.dalilacom.app.data.network

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableDoubleStateOf
import androidx.compose.runtime.setValue
import com.dalilacom.app.R
import com.dalilacom.app.ui.i18n.AppStrings
import kotlinx.serialization.Serializable
import java.util.Locale

/**
 * Everything DALILACOM itself sells is priced and shown in US dollars. The wallet keeps its own internal unit
 * (`creditsPerUsd` of them make one dollar, set by the super admin, read from `GET /wallet/rate` at start);
 * the unit itself is never shown to anyone.
 */
object Usd {
    var creditsPerUsd by mutableDoubleStateOf(100.0)

    /** A wallet amount as a dollar figure: "2", "2.50". */
    fun num(credits: Int): String {
        val v = credits / creditsPerUsd
        return if (v == Math.floor(v)) v.toLong().toString() else String.format(Locale.US, "%.2f", v)
    }

    /** A wallet amount as dollars, in the language on screen: "2 دولار" / "$2". */
    fun text(credits: Int): String = AppStrings.get(R.string.pricing_usd, num(credits))
}

@Serializable
data class WalletRateDto(val creditsPerUsd: Double = 100.0)
