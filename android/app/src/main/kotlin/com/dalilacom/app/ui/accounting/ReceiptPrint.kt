package com.dalilacom.app.ui.accounting

import android.content.Context
import android.graphics.Bitmap
import android.print.PrintAttributes
import android.print.PrintManager
import android.util.Base64
import android.webkit.WebView
import android.webkit.WebViewClient
import com.dalilacom.app.R
import com.dalilacom.app.data.network.AccountingSaleDto
import com.google.zxing.BarcodeFormat
import com.google.zxing.qrcode.QRCodeWriter
import java.io.ByteArrayOutputStream

/** Thermal receipt width (58 or 80 mm), remembered between sales. */
fun receiptWidthMm(context: Context): Int =
    if (context.getSharedPreferences("dalilacom_receipt", Context.MODE_PRIVATE).getInt("width_mm", 80) == 58) 58 else 80

fun setReceiptWidthMm(context: Context, mm: Int) {
    context.getSharedPreferences("dalilacom_receipt", Context.MODE_PRIVATE).edit().putInt("width_mm", if (mm == 58) 58 else 80).apply()
}

private var receiptWebView: WebView? = null // kept alive until the system print dialog has taken the page

private fun esc(s: String): String = s.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;").replace("\"", "&quot;")

private fun money(cents: Long): String = "%.2f".format(cents / 100.0)

/** A QR of the invoice summary as a PNG data URI, or "" when it cannot be made. */
private fun qrDataUri(text: String): String = try {
    val size = 240
    val matrix = QRCodeWriter().encode(text, BarcodeFormat.QR_CODE, size, size)
    val bmp = Bitmap.createBitmap(size, size, Bitmap.Config.RGB_565)
    for (x in 0 until size) for (y in 0 until size) {
        bmp.setPixel(x, y, if (matrix.get(x, y)) 0xFF000000.toInt() else 0xFFFFFFFF.toInt())
    }
    val out = ByteArrayOutputStream()
    bmp.compress(Bitmap.CompressFormat.PNG, 100, out)
    "data:image/png;base64," + Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP)
} catch (e: Exception) {
    ""
}

/**
 * Prints a sale as a thermal receipt (58/80 mm) through the system print dialog,
 * where the shop picks its printer. This is not a direct Bluetooth ESC/POS link.
 */
fun printSaleReceipt(context: Context, sale: AccountingSaleDto, businessName: String?, taxNumber: String?, widthMm: Int) {
    val w = if (widthMm == 58) 58 else 80
    val paid = if (sale.paidCents > 0) sale.paidCents else sale.totalCents
    val remaining = (sale.totalCents - paid).coerceAtLeast(0)
    val qr = qrDataUri(
        listOfNotNull(
            businessName?.takeIf { it.isNotBlank() },
            context.getString(R.string.accounting_sale_number, sale.number),
            sale.occurredAt.take(16).replace('T', ' '),
            money(sale.totalCents) + " " + sale.currency,
        ).joinToString("\n")
    )
    val rows = sale.lines.joinToString("") { l ->
        "<tr><td>${esc(l.name)}</td><td class=n>${l.quantity}</td><td class=n>${money(l.unitPriceCents)}</td><td class=n>${money(l.lineTotalCents)}</td></tr>"
    }
    fun line(label: String, cents: Long, bold: Boolean = false): String =
        "<div class=\"r${if (bold) " b" else ""}\"><span>${esc(label)}</span><span>${money(cents)} ${esc(sale.currency)}</span></div>"
    val html = """<!doctype html><html dir="rtl" lang="ar"><meta charset="utf-8">
<style>@page{size:${w}mm auto;margin:2mm}body{font-family:sans-serif;width:${w - 4}mm;margin:0 auto;color:#000;font-size:${if (w == 58) 11 else 13}px}
h1{font-size:${if (w == 58) 15 else 18}px;text-align:center;margin:2px 0}.c{text-align:center}.muted{color:#333;font-size:90%}
table{width:100%;border-collapse:collapse;margin:6px 0}th,td{border-bottom:1px dashed #999;padding:3px 1px;text-align:right}
.n{text-align:left;direction:ltr}.r{display:flex;justify-content:space-between;padding:2px 0}.b{font-weight:bold;font-size:115%}
hr{border:none;border-top:1px dashed #999;margin:6px 0}img.qr{display:block;margin:6px auto;width:28mm;height:28mm}</style>
${if (!businessName.isNullOrBlank()) "<h1>${esc(businessName)}</h1>" else ""}
${if (!taxNumber.isNullOrBlank()) "<div class=\"c muted\">${esc(taxNumber)}</div>" else ""}
<div class="c b">${esc(context.getString(R.string.accounting_sale_number, sale.number))}</div>
<div class="c muted">${esc(sale.occurredAt.take(16).replace('T', ' '))}${sale.customerName?.let { " · " + esc(it) } ?: ""}</div>
<table><tr><th>${esc(context.getString(R.string.accounting_sale_item))}</th><th class=n>${esc(context.getString(R.string.accounting_sale_qty))}</th><th class=n>${esc(context.getString(R.string.accounting_sale_unit_price))}</th><th class=n>${esc(context.getString(R.string.accounting_sale_total))}</th></tr>$rows</table>
${line(context.getString(R.string.accounting_sale_subtotal), sale.subtotalCents)}
${if (sale.discountCents > 0) line(context.getString(R.string.accounting_sale_discount), -sale.discountCents) else ""}
${if (sale.taxCents > 0) line(context.getString(if (sale.pricesIncludeTax) R.string.accounting_tax_in_invoice else R.string.accounting_tax_on_top), sale.taxCents) else ""}
<hr>
${line(context.getString(R.string.accounting_sale_total), sale.totalCents, bold = true)}
${line(context.getString(R.string.accounting_sale_paid), paid)}
${if (remaining > 0) line(context.getString(R.string.accounting_sale_remaining), remaining) else ""}
${if (qr.isNotEmpty()) "<img class=qr src=\"$qr\">" else ""}
<div class="c muted">دليلكم · Dalilacom</div></html>"""
    val webView = WebView(context)
    receiptWebView = webView
    webView.webViewClient = object : WebViewClient() {
        override fun onPageFinished(view: WebView, url: String?) {
            val pm = context.getSystemService(Context.PRINT_SERVICE) as? PrintManager ?: return
            val attrs = PrintAttributes.Builder()
                .setMediaSize(PrintAttributes.MediaSize("receipt_$w", "Receipt $w mm", (w * 1000 / 25.4).toInt(), 297000))
                .setMinMargins(PrintAttributes.Margins(0, 0, 0, 0))
                .build()
            pm.print(
                context.getString(R.string.accounting_sale_number, sale.number),
                view.createPrintDocumentAdapter(context.getString(R.string.accounting_sale_number, sale.number)),
                attrs,
            )
        }
    }
    webView.loadDataWithBaseURL(null, html, "text/html", "utf-8", null)
}
