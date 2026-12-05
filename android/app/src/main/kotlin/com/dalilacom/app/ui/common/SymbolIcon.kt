package com.dalilacom.app.ui.common

import androidx.compose.foundation.layout.size
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.AccountBalanceWallet
import androidx.compose.material.icons.outlined.Add
import androidx.compose.material.icons.outlined.Agriculture
import androidx.compose.material.icons.outlined.Assignment
import androidx.compose.material.icons.outlined.AutoAwesome
import androidx.compose.material.icons.outlined.AutoStories
import androidx.compose.material.icons.outlined.Balance
import androidx.compose.material.icons.outlined.BarChart
import androidx.compose.material.icons.outlined.BeachAccess
import androidx.compose.material.icons.outlined.Block
import androidx.compose.material.icons.outlined.Build
import androidx.compose.material.icons.outlined.Business
import androidx.compose.material.icons.outlined.Calculate
import androidx.compose.material.icons.outlined.Campaign
import androidx.compose.material.icons.outlined.CardGiftcard
import androidx.compose.material.icons.outlined.Celebration
import androidx.compose.material.icons.outlined.Chair
import androidx.compose.material.icons.outlined.Chat
import androidx.compose.material.icons.outlined.CheckCircle
import androidx.compose.material.icons.outlined.Checkroom
import androidx.compose.material.icons.outlined.Close
import androidx.compose.material.icons.outlined.Computer
import androidx.compose.material.icons.outlined.ConfirmationNumber
import androidx.compose.material.icons.outlined.ContentCut
import androidx.compose.material.icons.outlined.CreditCard
import androidx.compose.material.icons.outlined.Description
import androidx.compose.material.icons.outlined.Diamond
import androidx.compose.material.icons.outlined.DirectionsCar
import androidx.compose.material.icons.outlined.DirectionsWalk
import androidx.compose.material.icons.outlined.Download
import androidx.compose.material.icons.outlined.Edit
import androidx.compose.material.icons.outlined.ElectricalServices
import androidx.compose.material.icons.outlined.EmojiEvents
import androidx.compose.material.icons.outlined.Event
import androidx.compose.material.icons.outlined.Explore
import androidx.compose.material.icons.outlined.Factory
import androidx.compose.material.icons.outlined.Favorite
import androidx.compose.material.icons.outlined.Fingerprint
import androidx.compose.material.icons.outlined.FitnessCenter
import androidx.compose.material.icons.outlined.Flag
import androidx.compose.material.icons.outlined.Flight
import androidx.compose.material.icons.outlined.Folder
import androidx.compose.material.icons.outlined.Gavel
import androidx.compose.material.icons.outlined.Groups
import androidx.compose.material.icons.outlined.Handshake
import androidx.compose.material.icons.outlined.Handyman
import androidx.compose.material.icons.outlined.HelpOutline
import androidx.compose.material.icons.outlined.Home
import androidx.compose.material.icons.outlined.HourglassEmpty
import androidx.compose.material.icons.outlined.Image
import androidx.compose.material.icons.outlined.Inbox
import androidx.compose.material.icons.outlined.Inventory2
import androidx.compose.material.icons.outlined.Language
import androidx.compose.material.icons.outlined.LocalCafe
import androidx.compose.material.icons.outlined.LocalHospital
import androidx.compose.material.icons.outlined.LocalShipping
import androidx.compose.material.icons.outlined.Lock
import androidx.compose.material.icons.outlined.Mail
import androidx.compose.material.icons.outlined.Map
import androidx.compose.material.icons.outlined.MedicalServices
import androidx.compose.material.icons.outlined.MenuBook
import androidx.compose.material.icons.outlined.MilitaryTech
import androidx.compose.material.icons.outlined.Movie
import androidx.compose.material.icons.outlined.MyLocation
import androidx.compose.material.icons.outlined.Navigation
import androidx.compose.material.icons.outlined.Notifications
import androidx.compose.material.icons.outlined.Payments
import androidx.compose.material.icons.outlined.Person
import androidx.compose.material.icons.outlined.Pets
import androidx.compose.material.icons.outlined.Phone
import androidx.compose.material.icons.outlined.PhoneAndroid
import androidx.compose.material.icons.outlined.PhotoCamera
import androidx.compose.material.icons.outlined.Place
import androidx.compose.material.icons.outlined.Public
import androidx.compose.material.icons.outlined.Receipt
import androidx.compose.material.icons.outlined.Restaurant
import androidx.compose.material.icons.outlined.Schedule
import androidx.compose.material.icons.outlined.School
import androidx.compose.material.icons.outlined.Search
import androidx.compose.material.icons.outlined.Sell
import androidx.compose.material.icons.outlined.Settings
import androidx.compose.material.icons.outlined.ShoppingBag
import androidx.compose.material.icons.outlined.ShoppingCart
import androidx.compose.material.icons.outlined.SmartToy
import androidx.compose.material.icons.outlined.Star
import androidx.compose.material.icons.outlined.Storefront
import androidx.compose.material.icons.outlined.Toys
import androidx.compose.material.icons.outlined.VolumeOff
import androidx.compose.material.icons.outlined.VolumeUp
import androidx.compose.material.icons.outlined.Warning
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
    "📊" to Icons.Outlined.BarChart, "🤖" to Icons.Outlined.SmartToy, "💬" to Icons.Outlined.Chat, "⚙️" to Icons.Outlined.Settings, "🔔" to Icons.Outlined.Notifications, "⬇️" to Icons.Outlined.Download,
    "✨" to Icons.Outlined.AutoAwesome, "📥" to Icons.Outlined.Inbox, "👥" to Icons.Outlined.Groups, "🕒" to Icons.Outlined.Schedule,
    "🏖️" to Icons.Outlined.BeachAccess, "💵" to Icons.Outlined.Payments, "🤝" to Icons.Outlined.Handshake, "🏷️" to Icons.Outlined.Sell,
    "🖐️" to Icons.Outlined.Fingerprint, "🗺️" to Icons.Outlined.Map, "💳" to Icons.Outlined.CreditCard, "🔨" to Icons.Outlined.Gavel, "🛍️" to Icons.Outlined.ShoppingBag, "📢" to Icons.Outlined.Campaign, "🎁" to Icons.Outlined.CardGiftcard,
    "🏪" to Icons.Outlined.Storefront, "👤" to Icons.Outlined.Person, "🛒" to Icons.Outlined.ShoppingCart, "👛" to Icons.Outlined.AccountBalanceWallet, "♥" to Icons.Outlined.Favorite, "❤️" to Icons.Outlined.Favorite, "🏬" to Icons.Outlined.Business, "🚚" to Icons.Outlined.LocalShipping, "📷" to Icons.Outlined.PhotoCamera, "✍️" to Icons.Outlined.Edit, "✏️" to Icons.Outlined.Edit, "📋" to Icons.Outlined.Assignment, "🏋️" to Icons.Outlined.FitnessCenter, "🎉" to Icons.Outlined.Celebration, "🎟️" to Icons.Outlined.ConfirmationNumber, "📍" to Icons.Outlined.Place, "📞" to Icons.Outlined.Phone, "📅" to Icons.Outlined.Event, "🎯" to Icons.Outlined.MyLocation, "🧭" to Icons.Outlined.Navigation, "🚗" to Icons.Outlined.DirectionsCar, "🚶" to Icons.Outlined.DirectionsWalk, "🚩" to Icons.Outlined.Flag, "🔊" to Icons.Outlined.VolumeUp, "🔇" to Icons.Outlined.VolumeOff, "⚠️" to Icons.Outlined.Warning, "⚠" to Icons.Outlined.Warning, "❓" to Icons.Outlined.HelpOutline, "➕" to Icons.Outlined.Add, "⛔" to Icons.Outlined.Block, "⏳" to Icons.Outlined.HourglassEmpty, "✅" to Icons.Outlined.CheckCircle, "⭐" to Icons.Outlined.Star, "🏆" to Icons.Outlined.EmojiEvents, "📜" to Icons.Outlined.Description, "💻" to Icons.Outlined.Computer, "🖼️" to Icons.Outlined.Image, "🏥" to Icons.Outlined.LocalHospital, "🕘" to Icons.Outlined.Schedule, "🗂️" to Icons.Outlined.Folder, "📣" to Icons.Outlined.Campaign, "💰" to Icons.Outlined.Payments, "🧼" to Icons.Outlined.AutoAwesome, "🕌" to Icons.Outlined.Place, "🔍" to Icons.Outlined.Search, "🔎" to Icons.Outlined.Search, "🔒" to Icons.Outlined.Lock, "✉️" to Icons.Outlined.Mail, "🌍" to Icons.Outlined.Public, "📱" to Icons.Outlined.PhoneAndroid,
    // the shop sections on the map's filter row
    "🩺" to Icons.Outlined.MedicalServices, "🏅" to Icons.Outlined.MilitaryTech, "🔌" to Icons.Outlined.ElectricalServices, "🏭" to Icons.Outlined.Factory, "🏢" to Icons.Outlined.Business,
    "🍽️" to Icons.Outlined.Restaurant, "☕" to Icons.Outlined.LocalCafe, "👗" to Icons.Outlined.Checkroom, "👔" to Icons.Outlined.Checkroom, "💇" to Icons.Outlined.ContentCut, "💇‍♀️" to Icons.Outlined.ContentCut, "💈" to Icons.Outlined.ContentCut,
    "🌐" to Icons.Outlined.Language, "🛠️" to Icons.Outlined.Handyman, "🎓" to Icons.Outlined.School, "🏠" to Icons.Outlined.Home, "⚖️" to Icons.Outlined.Balance, "🛋️" to Icons.Outlined.Chair,
    "🧰" to Icons.Outlined.Build, "✈️" to Icons.Outlined.Flight, "🧸" to Icons.Outlined.Toys, "🐾" to Icons.Outlined.Pets, "🌾" to Icons.Outlined.Agriculture, "🧵" to Icons.Outlined.ContentCut,
    "💍" to Icons.Outlined.Diamond, "📚" to Icons.Outlined.AutoStories, "🎬" to Icons.Outlined.Movie,
    "👩‍💼" to Icons.Outlined.Person, "👨‍💼" to Icons.Outlined.Person, "🧑‍💻" to Icons.Outlined.Person, "👩‍🔧" to Icons.Outlined.Person, "👨‍🏭" to Icons.Outlined.Person,
)

/** The drawn icon for an old emoji, or null when there is none (the caller then shows the text as it was). */
fun symbolVector(symbol: String?): ImageVector? = symbol?.let { symbols[it] }

@Composable
fun SymbolIcon(symbol: String, size: Dp = 24.dp, tint: Color = LocalContentColor.current, modifier: Modifier = Modifier) {
    val vector = symbols[symbol]
    if (vector != null) Icon(vector, contentDescription = null, tint = tint, modifier = modifier.size(size))
    else Text(symbol, fontSize = (size.value * 0.9f).sp, modifier = modifier)
}
