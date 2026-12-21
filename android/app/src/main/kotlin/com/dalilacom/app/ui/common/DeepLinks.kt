package com.dalilacom.app.ui.common

import android.content.Intent
import android.net.Uri

/**
 * Shareable deep links (design phase 3). One format everywhere — app, website, messages:
 *   https://dalilacom.com/app/?merchant=ID
 *   https://dalilacom.com/app/?merchant=ID&offer=ID
 *   https://dalilacom.com/app/?merchant=ID&product=ID   (merchant optional for products)
 * The website opens the same link in the browser; the app claims it through the
 * intent-filter in AndroidManifest and [routeFrom] turns it into a nav route.
 * Note: without assetlinks.json on the domain Android shows the app chooser for
 * https links — that file is a server-side step, not an app change.
 */
object DeepLinks {
    private const val BASE = "https://dalilacom.com/app/"

    fun merchant(id: String): String = BASE + "?merchant=" + Uri.encode(id)

    fun offer(merchantId: String, offerId: String): String =
        BASE + "?merchant=" + Uri.encode(merchantId) + "&offer=" + Uri.encode(offerId)

    fun product(productId: String, merchantId: String? = null): String =
        if (merchantId.isNullOrBlank()) BASE + "?product=" + Uri.encode(productId)
        else BASE + "?merchant=" + Uri.encode(merchantId) + "&product=" + Uri.encode(productId)

    /** The nav route an incoming VIEW intent asks for, or null when it is not one of ours. */
    fun routeFrom(intent: Intent?): String? {
        val uri = intent?.data ?: return null
        if (uri.scheme != "https" && uri.scheme != "http") return null
        val host = uri.host?.lowercase() ?: return null
        if (host != "dalilacom.com" && host != "www.dalilacom.com") return null
        if (!uri.path.orEmpty().startsWith("/app")) return null
        val merchant = uri.getQueryParameter("merchant")?.takeIf { it.isNotBlank() }
        val offer = uri.getQueryParameter("offer")?.takeIf { it.isNotBlank() }
        val product = uri.getQueryParameter("product")?.takeIf { it.isNotBlank() }
        return when {
            merchant != null && offer != null -> "merchant/$merchant/offers/$offer"
            product != null -> "product/$product"
            merchant != null -> "merchant/$merchant"
            else -> null
        }
    }
}
