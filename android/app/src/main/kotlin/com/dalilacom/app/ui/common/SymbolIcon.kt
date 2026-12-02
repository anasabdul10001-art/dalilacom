package com.dalilacom.app.ui.common

import androidx.compose.foundation.layout.size
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.AutoAwesome
import androidx.compose.material.icons.outlined.BarChart
import androidx.compose.material.icons.outlined.BeachAccess
import androidx.compose.material.icons.outlined.Calculate
import androidx.compose.material.icons.outlined.CardGiftcard
import androidx.compose.material.icons.outlined.Chat
import androidx.compose.material.icons.outlined.Fingerprint
import androidx.compose.material.icons.outlined.Groups
import androidx.compose.material.icons.outlined.Handshake
import androidx.compose.material.icons.outlined.Inbox
import androidx.compose.material.icons.outlined.CreditCard
import androidx.compose.material.icons.outlined.Inventory2
import androidx.compose.material.icons.outlined.Map
import androidx.compose.material.icons.outlined.Gavel
import androidx.compose.material.icons.outlined.ShoppingBag
import androidx.compose.material.icons.outlined.Campaign
import androidx.compose.material.icons.outlined.MenuBook
import androidx.compose.material.icons.outlined.Payments
import androidx.compose.material.icons.outlined.Person
import androidx.compose.material.icons.outlined.Receipt
import androidx.compose.material.icons.outlined.Schedule
import androidx.compose.material.icons.outlined.Sell
import androidx.compose.material.icons.outlined.Settings
import androidx.compose.material.icons.outlined.SmartToy
import androidx.compose.material3.Icon
import androidx.compose.material3.LocalContentColor
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

/*
 * Screens used to write a small picture as an emoji in a text. Emoji look different on every phone and give the app a toy-like look,
 * so the pictures of the accounting and HR sections are drawn from one icon set instead. The old texts are still accepted (the key
 * is the emoji that used to be there), and anything not listed here is drawn as the text it was.
 */
private val symbols: Map<String, ImageVector> = mapOf(
    "🧮" to Icons.Outlined.Calculate, "📒" to Icons.Outlined.MenuBook, "📦" to Icons.Outlined.Inventory2, "🧾" to Icons.Outlined.Receipt,
    "📊" to Icons.Outlined.BarChart, "🤖" to Icons.Outlined.SmartToy, "💬" to Icons.Outlined.Chat, "⚙️" to Icons.Outlined.Settings,
    "✨" to Icons.Outlined.AutoAwesome, "📥" to Icons.Outlined.Inbox, "👥" to Icons.Outlined.Groups, "🕒" to Icons.Outlined.Schedule,
    "🏖️" to Icons.Outlined.BeachAccess, "💵" to Icons.Outlined.Payments, "🤝" to Icons.Outlined.Handshake, "🏷️" to Icons.Outlined.Sell,
    "🖐️" to Icons.Outlined.Fingerprint, "🗺️" to Icons.Outlined.Map, "💳" to Icons.Outlined.CreditCard, "🔨" to Icons.Outlined.Gavel, "🛍️" to Icons.Outlined.ShoppingBag, "📢" to Icons.Outlined.Campaign, "🎁" to Icons.Outlined.CardGiftcard,
    "👩‍💼" to Icons.Outlined.Person, "👨‍💼" to Icons.Outlined.Person, "🧑‍💻" to Icons.Outlined.Person, "👩‍🔧" to Icons.Outlined.Person, "👨‍🏭" to Icons.Outlined.Person,
)

@Composable
fun SymbolIcon(symbol: String, size: Dp = 24.dp, tint: Color = LocalContentColor.current, modifier: Modifier = Modifier) {
    val vector = symbols[symbol]
    if (vector != null) Icon(vector, contentDescription = null, tint = tint, modifier = modifier.size(size))
    else Text(symbol, fontSize = (size.value * 0.9f).sp, modifier = modifier)
}
