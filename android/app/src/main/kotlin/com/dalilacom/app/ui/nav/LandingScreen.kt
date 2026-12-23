package com.dalilacom.app.ui.nav

import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import android.graphics.BitmapFactory
import android.util.Base64
import androidx.compose.foundation.Image
import androidx.compose.foundation.clickable
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.dalilacom.app.R
import com.dalilacom.app.ui.common.AppButton
import com.dalilacom.app.ui.common.AppOutlinedButton
import com.dalilacom.app.ui.common.BrandMark

private data class Section(val photo: Int, val titleRes: Int, val bodyRes: Int, val tint: Color)

private val sections = listOf(
    Section(R.raw.landing_store, R.string.landing_c1_t, R.string.landing_d1, Color(0xFF2A1508)),
    Section(R.raw.landing_accounting, R.string.landing_c2_t, R.string.landing_d2, Color(0xFF0C2018)),
    Section(R.raw.landing_chat, R.string.landing_c3_t, R.string.landing_d3, Color(0xFF1D1230)),
    Section(R.raw.landing_city, R.string.landing_c4_t, R.string.landing_d4, Color(0xFF0D1830)),
)

private val Ink = Color(0xFF140D08)
private val Cream = Color(0xFFF9F0E7)
private val Orange = Color(0xFFF97F4E)

/**
 * Main landing (owner, 2026-12-21): real photographic scenes, vertical scroll,
 * every photo with its explanation directly underneath — no tapping to reveal.
 */
@Composable
internal fun LandingScreen(
    onRegister: () -> Unit,
    onBrowse: () -> Unit,
    isDark: Boolean = false,
    onToggleTheme: () -> Unit = {},
) {
    // Light (normal) is the default; the toggle lives out here on the landing,
    // before login, and the choice is saved by the caller (owner, 2026-12-21).
    val pageBg = if (isDark) Ink else Color(0xFFF9F0E7)
    val heading = if (isDark) Cream else Color(0xFF1C1C20)
    val body = if (isDark) Color(0xFFDCCFC2) else Color(0xFF4A423A)
    val listState = rememberLazyListState()
    val firstVisible = listState.firstVisibleItemIndex
    val scrollOffset = listState.firstVisibleItemScrollOffset

    LazyColumn(
        state = listState,
        modifier = Modifier.fillMaxSize().background(pageBg),
    ) {
        item {
            Box(Modifier.fillMaxWidth().height(560.dp)) {
                PhotoImage(
                    rawRes = R.raw.landing_store,
                    contentDescription = null,
                    contentScale = ContentScale.Crop,
                    modifier = Modifier.fillMaxSize().graphicsLayer {
                        translationY = if (firstVisible == 0) scrollOffset * 0.35f else 0f
                        val s = 1f + (if (firstVisible == 0) scrollOffset else 0) / 4000f
                        scaleX = s; scaleY = s
                    },
                )
                Box(
                    Modifier.fillMaxSize().background(
                        Brush.verticalGradient(
                            listOf(Color(0x66000000), Color.Transparent, Color(0xE6140D08)),
                        ),
                    ),
                )
                Column(Modifier.fillMaxSize().padding(22.dp)) {
                    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                        BrandMark(Modifier.height(34.dp))
                        Spacer(Modifier.weight(1f))
                        Text(
                            stringResource(if (isDark) R.string.theme_light else R.string.theme_dark),
                            color = Cream, fontSize = 14.sp, fontWeight = FontWeight.Bold,
                            modifier = Modifier.clip(RoundedCornerShape(999.dp))
                                .background(Color(0x8C140D08))
                                .clickable { onToggleTheme() }
                                .padding(horizontal = 14.dp, vertical = 8.dp),
                        )
                    }
                    Spacer(Modifier.weight(1f))
                    Text(
                        stringResource(R.string.landing_kicker),
                        color = Orange, fontSize = 15.sp, fontWeight = FontWeight.Bold,
                    )
                    Spacer(Modifier.height(8.dp))
                    Text(
                        stringResource(R.string.landing_title),
                        color = Cream, fontSize = 42.sp, lineHeight = 52.sp,
                        fontWeight = FontWeight.ExtraBold,
                    )
                    Spacer(Modifier.height(10.dp))
                    Text(
                        stringResource(R.string.landing_sub),
                        color = Color(0xFFE8DCCF), fontSize = 16.sp, lineHeight = 25.sp,
                    )
                }
            }
        }

        itemsIndexed(sections) { index, section ->
            val visible = firstVisible >= index
            val reveal by animateFloatAsState(
                targetValue = if (visible) 1f else 0f,
                animationSpec = tween(700),
                label = "reveal$index",
            )
            Column(
                Modifier.fillMaxWidth()
                    .background(Brush.verticalGradient(listOf(if (isDark) section.tint else Color(0xFFFFF7EE), pageBg)))
                    .padding(horizontal = 18.dp, vertical = 26.dp)
                    .graphicsLayer {
                        alpha = 0.25f + 0.75f * reveal
                        translationY = (1f - reveal) * 60f
                    },
            ) {
                Text(
                    "0${index + 1}",
                    color = Orange, fontSize = 15.sp, fontWeight = FontWeight.ExtraBold,
                )
                Spacer(Modifier.height(10.dp))
                PhotoImage(
                    rawRes = section.photo,
                    contentDescription = stringResource(section.titleRes),
                    contentScale = ContentScale.Crop,
                    modifier = Modifier.fillMaxWidth().height(420.dp)
                        .clip(RoundedCornerShape(26.dp))
                        .graphicsLayer {
                            val s = 1.08f - 0.08f * reveal
                            scaleX = s; scaleY = s
                        },
                )
                Spacer(Modifier.height(18.dp))
                Text(
                    stringResource(section.titleRes),
                    color = heading, fontSize = 30.sp, fontWeight = FontWeight.ExtraBold,
                )
                Spacer(Modifier.height(8.dp))
                Text(
                    stringResource(section.bodyRes),
                    color = body, fontSize = 16.sp, lineHeight = 26.sp,
                )
            }
        }

        item {
            Column(Modifier.fillMaxWidth().padding(horizontal = 22.dp, vertical = 30.dp)) {
                Text(
                    stringResource(R.string.landing_d0),
                    color = body, fontSize = 16.sp, lineHeight = 26.sp,
                )
                Spacer(Modifier.height(22.dp))
                AppButton(
                    onClick = onRegister,
                    modifier = Modifier.fillMaxWidth().height(56.dp),
                    shape = RoundedCornerShape(18.dp),
                ) { Text(stringResource(R.string.landing_register), fontWeight = FontWeight.Bold) }
                Spacer(Modifier.height(12.dp))
                AppOutlinedButton(
                    onClick = onBrowse,
                    modifier = Modifier.fillMaxWidth().height(52.dp),
                    shape = RoundedCornerShape(18.dp),
                ) { Text(stringResource(R.string.landing_browse), fontWeight = FontWeight.Bold) }
                Spacer(Modifier.height(14.dp))
                Text(
                    stringResource(R.string.landing_free),
                    color = Orange, fontSize = 14.sp, fontWeight = FontWeight.Bold,
                )
                Spacer(Modifier.height(30.dp))
            }
        }
    }
}

/** Real photographic scene stored as base64 text (repo tooling is text-only). */
@Composable
private fun PhotoImage(rawRes: Int, contentDescription: String?, contentScale: ContentScale, modifier: Modifier = Modifier) {
    val context = LocalContext.current
    val bitmap = remember(rawRes) {
        runCatching {
            val txt = context.resources.openRawResource(rawRes).bufferedReader().use { it.readText() }
            val bytes = Base64.decode(txt.trim(), Base64.DEFAULT)
            BitmapFactory.decodeByteArray(bytes, 0, bytes.size)?.asImageBitmap()
        }.getOrNull()
    }
    if (bitmap != null) {
        Image(bitmap = bitmap, contentDescription = contentDescription, contentScale = contentScale, modifier = modifier)
    } else {
        Box(modifier.background(Color(0xFF2A1508)))
    }
}
