package com.dalilacom.app.ui.nav

import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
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
import androidx.compose.foundation.pager.HorizontalPager
import androidx.compose.foundation.pager.rememberPagerState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Calculate
import androidx.compose.material.icons.filled.Groups
import androidx.compose.material.icons.filled.LocalOffer
import androidx.compose.material.icons.filled.Map
import androidx.compose.material.icons.filled.Place
import androidx.compose.material.icons.filled.SmartToy
import androidx.compose.material.icons.filled.Storefront
import androidx.compose.material3.Icon
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.rotate
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.dalilacom.app.R
import com.dalilacom.app.ui.common.AppButton
import com.dalilacom.app.ui.common.AppOutlinedButton
import kotlin.math.abs
import kotlin.math.cos
import kotlin.math.sin

private data class Chapter(val titleRes: Int, val descRes: Int, val icon: ImageVector, val chip: String)

private val chapters = listOf(
    Chapter(R.string.landing_c1_t, R.string.landing_c1_d, Icons.Filled.Storefront, "10 مجاناً"),
    Chapter(R.string.landing_c2_t, R.string.landing_c2_d, Icons.Filled.Calculate, "محاسبة"),
    Chapter(R.string.landing_c3_t, R.string.landing_c3_d, Icons.Filled.SmartToy, "رد آلي"),
    Chapter(R.string.landing_c4_t, R.string.landing_c4_d, Icons.Filled.Map, "قريب منك"),
)

private val Ink = Color(0xFF171009)
private val Cream = Color(0xFFF9F0E7)
private val Orange = Color(0xFFF97F4E)
private val OrangeDeep = Color(0xFFC4552B)

/**
 * The main landing: one giant hero (the Dalilacom phone/pin) that transforms through
 * numbered story chapters as the person swipes. No card grid, lots of warm space.
 * Content itself stays behind the mandatory city choice (owner, 2026-12-21).
 */
@Composable
internal fun LandingScreen(onRegister: () -> Unit, onBrowse: () -> Unit) {
    val pager = rememberPagerState { chapters.size + 1 }
    val loop = rememberInfiniteTransition(label = "landing")
    val float by loop.animateFloat(0f, 1f, infiniteRepeatable(tween(3600, easing = LinearEasing), RepeatMode.Reverse), label = "float")
    val spin by loop.animateFloat(0f, 360f, infiniteRepeatable(tween(26000, easing = LinearEasing), RepeatMode.Restart), label = "spin")
    val pulse by loop.animateFloat(0.85f, 1.12f, infiniteRepeatable(tween(2800, easing = LinearEasing), RepeatMode.Reverse), label = "pulse")

    Box(
        Modifier.fillMaxSize().background(
            Brush.verticalGradient(listOf(Color(0xFF241209), Ink, Color(0xFF2B1408)))
        )
    ) {
        // warm cinematic glow behind the hero
        Box(
            Modifier.align(Alignment.TopCenter).offset(y = 90.dp).size(340.dp)
                .graphicsLayer { scaleX = pulse; scaleY = pulse }
                .clip(CircleShape)
                .background(Brush.radialGradient(listOf(Orange.copy(alpha = 0.42f), OrangeDeep.copy(alpha = 0.10f), Color.Transparent)))
        )
        Column(Modifier.fillMaxSize().padding(horizontal = 24.dp)) {
            Spacer(Modifier.height(22.dp))
            Row(verticalAlignment = Alignment.CenterVertically) {
                Box(Modifier.size(38.dp).clip(RoundedCornerShape(11.dp)).background(Brush.linearGradient(listOf(Orange, OrangeDeep))), contentAlignment = Alignment.Center) {
                    Text("D", color = Color.White, fontSize = 22.sp, fontWeight = FontWeight.Black)
                }
                Spacer(Modifier.width(10.dp))
                Surface(shape = RoundedCornerShape(999.dp), color = Orange.copy(alpha = 0.16f)) {
                    Text(stringResource(R.string.landing_kicker), color = Color(0xFFFFB38F), fontSize = 12.sp, fontWeight = FontWeight.Bold, modifier = Modifier.padding(horizontal = 12.dp, vertical = 6.dp))
                }
            }

            HorizontalPager(state = pager, modifier = Modifier.weight(1f).fillMaxWidth()) { page ->
                val offset = abs(pager.getOffsetDistanceInPages(page)).coerceIn(0f, 1f)
                Column(
                    Modifier.fillMaxSize().graphicsLayer {
                        alpha = 1f - offset * 0.45f
                        translationX = offset * 60f
                    },
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.Center,
                ) {
                    HeroPhone(
                        chapter = if (page == 0) null else chapters[page - 1],
                        float = float, spin = spin,
                    )
                    Spacer(Modifier.height(26.dp))
                    if (page == 0) {
                        Text(
                            stringResource(R.string.landing_title), color = Cream, fontSize = 40.sp, lineHeight = 48.sp,
                            fontWeight = FontWeight.Black, textAlign = TextAlign.Center,
                        )
                        Spacer(Modifier.height(12.dp))
                        Text(
                            stringResource(R.string.landing_sub), color = Cream.copy(alpha = 0.78f), fontSize = 16.sp, lineHeight = 25.sp,
                            textAlign = TextAlign.Center,
                        )
                    } else {
                        val c = chapters[page - 1]
                        Text("$page / ${chapters.size}", color = Orange, fontSize = 14.sp, fontWeight = FontWeight.Black, letterSpacing = 3.sp)
                        Spacer(Modifier.height(8.dp))
                        Text(stringResource(c.titleRes), color = Cream, fontSize = 36.sp, lineHeight = 43.sp, fontWeight = FontWeight.Black, textAlign = TextAlign.Center)
                        Spacer(Modifier.height(12.dp))
                        Text(stringResource(c.descRes), color = Cream.copy(alpha = 0.78f), fontSize = 16.sp, lineHeight = 25.sp, textAlign = TextAlign.Center)
                    }
                }
            }

            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.Center) {
                repeat(chapters.size + 1) { i ->
                    Box(
                        Modifier.padding(horizontal = 3.dp).height(5.dp)
                            .width(if (pager.currentPage == i) 24.dp else 8.dp)
                            .clip(RoundedCornerShape(99.dp))
                            .background(if (pager.currentPage == i) Orange else Cream.copy(alpha = 0.28f))
                    )
                }
            }
            Spacer(Modifier.height(16.dp))
            AppButton(onClick = onRegister, modifier = Modifier.fillMaxWidth().height(56.dp), shape = RoundedCornerShape(18.dp)) {
                Text(stringResource(R.string.landing_register), fontSize = 17.sp, fontWeight = FontWeight.Black)
            }
            Spacer(Modifier.height(10.dp))
            AppOutlinedButton(onClick = onBrowse, modifier = Modifier.fillMaxWidth().height(52.dp), shape = RoundedCornerShape(18.dp)) {
                Text(stringResource(R.string.landing_browse), color = Cream, fontSize = 16.sp, fontWeight = FontWeight.Bold)
            }
            Spacer(Modifier.height(10.dp))
            Text(stringResource(R.string.landing_free), color = Cream.copy(alpha = 0.62f), fontSize = 12.5.sp, textAlign = TextAlign.Center, modifier = Modifier.fillMaxWidth())
            Spacer(Modifier.height(86.dp)) // room for the bottom bar
        }
    }
}

/** One giant hero: a floating phone whose face transforms chapter by chapter, service chips orbiting it. */
@Composable
private fun HeroPhone(chapter: Chapter?, float: Float, spin: Float) {
    Box(Modifier.size(270.dp), contentAlignment = Alignment.Center) {
        // orbiting service chips
        val orbitIcons = listOf(Icons.Filled.Storefront, Icons.Filled.Calculate, Icons.Filled.Groups, Icons.Filled.SmartToy, Icons.Filled.LocalOffer)
        orbitIcons.forEachIndexed { i, icon ->
            val angle = Math.toRadians((spin + i * 72f).toDouble())
            val r = 118f
            Box(
                Modifier.offset(x = (cos(angle) * r).dp, y = (sin(angle) * r * 0.82f).dp)
                    .size(44.dp).clip(CircleShape)
                    .background(Cream.copy(alpha = 0.10f)),
                contentAlignment = Alignment.Center,
            ) { Icon(icon, contentDescription = null, tint = Color(0xFFFFB38F), modifier = Modifier.size(22.dp)) }
        }
        // the phone
        Box(
            Modifier.width(148.dp).height(248.dp)
                .offset(y = ((float - 0.5f) * 16f).dp)
                .graphicsLayer { rotationY = (float - 0.5f) * 14f; rotationZ = (float - 0.5f) * 3f; cameraDistance = 18f * density }
                .clip(RoundedCornerShape(30.dp))
                .background(Brush.verticalGradient(listOf(Color(0xFF3A1C0C), Color(0xFF1D1008)))),
            contentAlignment = Alignment.Center,
        ) {
            Column(Modifier.fillMaxSize().padding(16.dp), horizontalAlignment = Alignment.CenterHorizontally) {
                Box(Modifier.width(46.dp).height(5.dp).clip(RoundedCornerShape(99.dp)).background(Cream.copy(alpha = 0.35f)))
                Spacer(Modifier.height(26.dp))
                Box(
                    Modifier.size(92.dp).clip(CircleShape)
                        .background(Brush.linearGradient(listOf(Orange, OrangeDeep))),
                    contentAlignment = Alignment.Center,
                ) {
                    Icon(chapter?.icon ?: Icons.Filled.Place, contentDescription = null, tint = Color.White, modifier = Modifier.size(50.dp))
                }
                Spacer(Modifier.height(20.dp))
                Box(Modifier.fillMaxWidth(0.82f).height(10.dp).clip(RoundedCornerShape(99.dp)).background(Cream.copy(alpha = 0.85f)))
                Spacer(Modifier.height(9.dp))
                Box(Modifier.fillMaxWidth(0.58f).height(10.dp).clip(RoundedCornerShape(99.dp)).background(Cream.copy(alpha = 0.38f)))
                Spacer(Modifier.height(18.dp))
                Surface(shape = RoundedCornerShape(999.dp), color = Orange) {
                    Text(chapter?.chip ?: "دليلكم", color = Color(0xFF2A1408), fontSize = 13.sp, fontWeight = FontWeight.Black, modifier = Modifier.padding(horizontal = 14.dp, vertical = 6.dp))
                }
            }
        }
        // giant pin badge riding the phone's shoulder
        Box(
            Modifier.align(Alignment.TopEnd).offset(x = (-18).dp, y = 6.dp + ((0.5f - float) * 10f).dp)
                .size(58.dp).rotate((float - 0.5f) * 10f).clip(CircleShape)
                .background(Brush.linearGradient(listOf(Orange, OrangeDeep))),
            contentAlignment = Alignment.Center,
        ) { Icon(Icons.Filled.Place, contentDescription = null, tint = Color.White, modifier = Modifier.size(32.dp)) }
    }
}
