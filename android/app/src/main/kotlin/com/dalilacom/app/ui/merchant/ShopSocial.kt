package com.dalilacom.app.ui.merchant

import android.content.Intent
import android.net.Uri
import android.widget.Toast
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import com.dalilacom.app.R

/** A page a shop can put on its profile; [example] is what the empty field shows. The server checks the address. */
data class ShopSocialPlatform(val key: String, val label: Int, val icon: Int, val example: String)

val SHOP_SOCIAL = listOf(
    ShopSocialPlatform("facebook", R.string.shop_social_facebook, R.drawable.ic_facebook_f, "facebook.com/myshop"),
    ShopSocialPlatform("instagram", R.string.shop_social_instagram, R.drawable.ic_social_instagram, "instagram.com/myshop"),
    ShopSocialPlatform("tiktok", R.string.shop_social_tiktok, R.drawable.ic_social_tiktok, "tiktok.com/@myshop"),
    ShopSocialPlatform("youtube", R.string.shop_social_youtube, R.drawable.ic_social_youtube, "youtube.com/@myshop"),
    ShopSocialPlatform("telegram", R.string.shop_social_telegram, R.drawable.ic_social_telegram, "t.me/myshop"),
    ShopSocialPlatform("website", R.string.shop_social_website, R.drawable.ic_social_website, "myshop.com"),
)

/** The pages the shop filled in, in their fixed order; only web addresses. */
fun shownSocial(links: Map<String, String>?): List<Pair<ShopSocialPlatform, String>> =
    SHOP_SOCIAL.mapNotNull { p -> links?.get(p.key)?.takeIf { it.startsWith("https://") || it.startsWith("http://") }?.let { p to it } }

/** Round icons to the shop's own pages (its app opens when the phone has it); draws nothing when the shop filled in none. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun ShopSocialRow(links: Map<String, String>?, modifier: Modifier = Modifier) {
    val shown = shownSocial(links)
    if (shown.isEmpty()) return
    val context = LocalContext.current
    FlowRow(modifier, horizontalArrangement = Arrangement.spacedBy(10.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        shown.forEach { (platform, url) ->
            Box(
                Modifier.size(48.dp).clip(CircleShape).background(Color(0xFFF48050)).clickable {
                    runCatching { context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url))) }
                        .onFailure { Toast.makeText(context, url, Toast.LENGTH_LONG).show() }
                },
                contentAlignment = Alignment.Center,
            ) {
                Image(painterResource(platform.icon), contentDescription = stringResource(platform.label), modifier = Modifier.size(26.dp))
            }
        }
    }
}
