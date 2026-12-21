package com.dalilacom.app.ui.nav

import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInVertically
import androidx.compose.animation.slideOutVertically
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.clickable
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.background
import androidx.compose.foundation.border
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
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.lerp
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.dalilacom.app.R
import com.dalilacom.app.ui.common.AppButton
import com.dalilacom.app.ui.common.AppOutlinedButton
import kotlin.math.abs
import kotlin.math.cos
import kotlin.math.roundToInt
import kotlin.math.sin

private data class Chapter(val titleRes: Int, val descRes: Int)

private val chapters = listOf(
    Chapter(R.string.landing_c1_t, R.string.landing_c1_d),
    Chapter(R.string.landing_c2_t, R.string.landing_c2_d),
    Chapter(R.string.landing_c3_t, R.string.landing_c3_d),
    Chapter(R.string.landing_c4_t, R.string.landing_c4_d),
)

private val Ink = Color(0xFF171009)
private val Cream = Color(0xFFF9F0E7)
private val Orange = Color(0xFFF97F4E)
private val OrangeDeep = Color(0xFFC4552B)
private val Peach = Color(0xFFFFB38F)

/**
 * The main landing, rebuilt after the owner tried 0.1.63 and rejected it
 * ("no distinctive motion", "the pictures are all failed icons", buttons over
 * the slides, clipped title): ONE giant hero phone that transforms
 * continuously with the swipe itself (3D tilt, arc, scale), its screen a real
 * detailed mini-interface per chapter — shop page, accounting, auto-reply
 * chat, city map — never an icon. Layout is fixed zones: logo row, hero,
 * title, progress, CTAs; nothing floats over anything.
 */
@OptIn(ExperimentalFoundationApi::class)
@Composable
internal fun LandingScreen(onRegister: () -> Unit, onBrowse: () -> Unit) {
    val pages = chapters.size + 1
    val pager = rememberPagerState { pages }
    // tapping a chapter scene opens its explanation sheet (owner, 2026-12-21)
    var detailPage by remember { mutableStateOf<Int?>(null) }
    // continuous swipe progress 0..4 — every motion below is driven by the finger
    val progress = (pager.currentPage + pager.currentPageOffsetFraction).coerceIn(0f, (pages - 1).toFloat())
    val loop = rememberInfiniteTransition(label = "landing")
    val float by loop.animateFloat(0f, 1f, infiniteRepeatable(tween(3400, easing = LinearEasing), RepeatMode.Reverse), label = "float")
    val pulse by loop.animateFloat(0.88f, 1.14f, infiniteRepeatable(tween(2600, easing = LinearEasing), RepeatMode.Reverse), label = "pulse")
    val drift by loop.animateFloat(0f, 1f, infiniteRepeatable(tween(14000, easing = LinearEasing), RepeatMode.Reverse), label = "drift")

    // each chapter re-themes the whole scene (owner's @webspry model): background,
    // ambient light and glow cross-blend continuously with the swipe, never jump
    val themes = listOf(
        Color(0xFF2E1608), // intro: warm amber
        Color(0xFF33150A), // shop: deep orange
        Color(0xFF14201A), // accounting: dark emerald
        Color(0xFF1B1426), // auto-reply: dark violet
        Color(0xFF0F1D26), // city map: dark teal-night
    )
    val glows = listOf(Orange, Orange, Color(0xFF3FA97C), Color(0xFF8B6FD8), Color(0xFF3E9BC4))
    val seg = progress.toInt().coerceIn(0, pages - 2)
    val segFrac = (progress - seg).coerceIn(0f, 1f)
    val bgTop = lerp(themes[seg], themes[seg + 1], segFrac)
    val glowColor = lerp(glows[seg], glows[seg + 1], segFrac)
    Box(Modifier.fillMaxSize().background(Brush.verticalGradient(listOf(bgTop, Ink, Color(0xFF241209))))) {
        // drifting warm glow that follows the chapter
        Box(
            Modifier.align(Alignment.TopCenter)
                .offset(x = ((progress - 2f) * 46f).dp, y = 64.dp)
                .size(360.dp)
                .graphicsLayer { scaleX = pulse; scaleY = pulse; alpha = 0.9f }
                .clip(CircleShape)
                .background(Brush.radialGradient(listOf(glowColor.copy(alpha = 0.46f), glowColor.copy(alpha = 0.14f), Color.Transparent)))
        )
        // rising ember particles, always alive
        Canvas(Modifier.fillMaxSize()) {
            for (i in 0 until 26) {
                val seed = (i * 137 % 100) / 100f
                val x = size.width * ((seed + drift * 0.06f * (if (i % 2 == 0) 1 else -1)) % 1f)
                val y = size.height * (1f - ((seed * 1.7f + drift * (0.25f + seed * 0.4f)) % 1f))
                drawCircle(
                    color = glowColor.copy(alpha = 0.10f + seed * 0.22f),
                    radius = 1.6f + seed * 3.4f,
                    center = Offset(x, y),
                )
            }
        }

        Column(Modifier.fillMaxSize().padding(horizontal = 24.dp)) {
            Spacer(Modifier.height(18.dp))
            Row(verticalAlignment = Alignment.CenterVertically) {
                com.dalilacom.app.ui.common.BrandMark(Modifier.height(32.dp)) // the original full logo, once, never redrawn
                Spacer(Modifier.width(10.dp))
                Surface(shape = RoundedCornerShape(999.dp), color = Orange.copy(alpha = 0.16f)) {
                    Text(stringResource(R.string.landing_kicker), color = Peach, fontSize = 12.sp, fontWeight = FontWeight.Bold, modifier = Modifier.padding(horizontal = 12.dp, vertical = 6.dp))
                }
            }

            // hero + swipe layer share one fixed zone; the pager is transparent
            Box(Modifier.fillMaxWidth().weight(1f)) {
                HeroPhone(progress = progress, float = float, modifier = Modifier.align(Alignment.Center))
                HorizontalPager(state = pager, modifier = Modifier.fillMaxSize()) { page ->
                    Box(Modifier.fillMaxSize().clickable { detailPage = page })
                }
            }

            // title zone: fixed height, slides/fades with the swipe, never clipped
            Box(Modifier.fillMaxWidth().height(158.dp), contentAlignment = Alignment.TopCenter) {
                for (page in 0 until pages) {
                    val d = progress - page
                    if (abs(d) > 1f) continue
                    Column(
                        Modifier.fillMaxWidth().graphicsLayer {
                            alpha = (1f - abs(d)).coerceIn(0f, 1f)
                            translationX = d * 130f
                            translationY = abs(d) * 26f
                        },
                        horizontalAlignment = Alignment.CenterHorizontally,
                    ) {
                        if (page > 0) {
                            Text("$page / ${chapters.size}", color = Orange, fontSize = 13.sp, fontWeight = FontWeight.Black, letterSpacing = 3.sp)
                            Spacer(Modifier.height(6.dp))
                        }
                        Text(
                            stringResource(if (page == 0) R.string.landing_title else chapters[page - 1].titleRes),
                            color = Cream, fontSize = if (page == 0) 37.sp else 34.sp, lineHeight = 45.sp,
                            fontWeight = FontWeight.Black, textAlign = TextAlign.Center, maxLines = 2, overflow = TextOverflow.Ellipsis,
                        )
                        Spacer(Modifier.height(8.dp))
                        Text(
                            stringResource(if (page == 0) R.string.landing_sub else chapters[page - 1].descRes),
                            color = Cream.copy(alpha = 0.78f), fontSize = 15.sp, lineHeight = 23.sp,
                            textAlign = TextAlign.Center, maxLines = 3, overflow = TextOverflow.Ellipsis,
                        )
                    }
                }
            }

            // animated chapter progress: a filling bar + morphing dots
            Column(horizontalAlignment = Alignment.CenterHorizontally, modifier = Modifier.fillMaxWidth()) {
                Box(Modifier.width(168.dp).height(4.dp).clip(RoundedCornerShape(99.dp)).background(Cream.copy(alpha = 0.16f))) {
                    Box(
                        Modifier.fillMaxWidth((progress + 1f) / pages).height(4.dp)
                            .clip(RoundedCornerShape(99.dp))
                            .background(Brush.horizontalGradient(listOf(OrangeDeep, Orange, Peach)))
                    )
                }
                Spacer(Modifier.height(10.dp))
                Row(horizontalArrangement = Arrangement.Center) {
                    repeat(pages) { i ->
                        val closeness = (1f - abs(progress - i)).coerceIn(0f, 1f)
                        Box(
                            Modifier.padding(horizontal = 3.dp).height(5.dp)
                                .width((8f + closeness * 18f).dp)
                                .clip(RoundedCornerShape(99.dp))
                                .background(lerp(Cream.copy(alpha = 0.28f), Orange, closeness))
                        )
                    }
                }
            }
            Spacer(Modifier.height(8.dp))
            Text(stringResource(R.string.landing_detail_hint), color = Cream.copy(alpha = 0.5f), fontSize = 11.5.sp, textAlign = TextAlign.Center, modifier = Modifier.fillMaxWidth())
            Spacer(Modifier.height(12.dp))

            // CTAs: fixed clean zone at the bottom, above the main bar, over nothing
            AppButton(onClick = onRegister, modifier = Modifier.fillMaxWidth().height(56.dp), shape = RoundedCornerShape(18.dp)) {
                Text(stringResource(R.string.landing_register), fontSize = 17.sp, fontWeight = FontWeight.Black)
            }
            Spacer(Modifier.height(10.dp))
            AppOutlinedButton(onClick = onBrowse, modifier = Modifier.fillMaxWidth().height(52.dp), shape = RoundedCornerShape(18.dp)) {
                Text(stringResource(R.string.landing_browse), color = Cream, fontSize = 16.sp, fontWeight = FontWeight.Bold)
            }
            Spacer(Modifier.height(10.dp))
            Text(stringResource(R.string.landing_free), color = Cream.copy(alpha = 0.62f), fontSize = 12.5.sp, textAlign = TextAlign.Center, modifier = Modifier.fillMaxWidth())
            Spacer(Modifier.height(92.dp)) // clear of the bottom bar
        }

        // chapter explanation sheet: slides up over the landing, close + action inside
        AnimatedVisibility(
            visible = detailPage != null,
            enter = fadeIn(tween(220)),
            exit = fadeOut(tween(180)),
        ) {
            Box(
                Modifier.fillMaxSize().background(Color.Black.copy(alpha = 0.55f))
                    .clickable { detailPage = null },
                contentAlignment = Alignment.BottomCenter,
            ) {
                AnimatedVisibility(
                    visible = detailPage != null,
                    enter = slideInVertically(tween(380)) { it },
                    exit = slideOutVertically(tween(260)) { it },
                ) {
                    val page = detailPage ?: 0
                    Surface(
                        shape = RoundedCornerShape(topStart = 30.dp, topEnd = 30.dp),
                        color = Color(0xFF241209),
                        shadowElevation = 24.dp,
                        modifier = Modifier.fillMaxWidth().clickable { },
                    ) {
                        Column(Modifier.padding(horizontal = 26.dp, vertical = 22.dp)) {
                            Box(Modifier.align(Alignment.CenterHorizontally).width(46.dp).height(5.dp).clip(RoundedCornerShape(99.dp)).background(Cream.copy(alpha = 0.35f)))
                            Spacer(Modifier.height(18.dp))
                            if (page > 0) {
                                Text("$page / ${chapters.size}", color = Orange, fontSize = 13.sp, fontWeight = FontWeight.Black, letterSpacing = 3.sp)
                                Spacer(Modifier.height(6.dp))
                            }
                            Text(
                                stringResource(if (page == 0) R.string.landing_title else chapters[page - 1].titleRes),
                                color = Cream, fontSize = 28.sp, lineHeight = 36.sp, fontWeight = FontWeight.Black,
                            )
                            Spacer(Modifier.height(12.dp))
                            Text(
                                stringResource(
                                    when (page) {
                                        0 -> R.string.landing_d0; 1 -> R.string.landing_d1; 2 -> R.string.landing_d2
                                        3 -> R.string.landing_d3; else -> R.string.landing_d4
                                    }
                                ),
                                color = Cream.copy(alpha = 0.85f), fontSize = 16.sp, lineHeight = 27.sp,
                            )
                            Spacer(Modifier.height(22.dp))
                            AppButton(onClick = { detailPage = null; onRegister() }, modifier = Modifier.fillMaxWidth().height(54.dp), shape = RoundedCornerShape(18.dp)) {
                                Text(stringResource(R.string.landing_register), fontSize = 16.sp, fontWeight = FontWeight.Black)
                            }
                            Spacer(Modifier.height(10.dp))
                            AppOutlinedButton(onClick = { detailPage = null }, modifier = Modifier.fillMaxWidth().height(50.dp), shape = RoundedCornerShape(18.dp)) {
                                Text(stringResource(R.string.landing_detail_close), color = Cream, fontSize = 15.sp, fontWeight = FontWeight.Bold)
                            }
                            Spacer(Modifier.height(84.dp)) // clear of the bottom bar
                        }
                    }
                }
            }
        }
    }
}

/**
 * The one giant hero: a phone that arcs, tilts in 3D and breathes as the
 * finger swipes, its screen cross-transforming between real mini-interfaces.
 * Small floating UI cards orbit at parallax speeds — pictures, not icons.
 */
@Composable
private fun HeroPhone(progress: Float, float: Float, modifier: Modifier = Modifier) {
    val frac = progress - progress.toInt()
    val sway = sin(progress * Math.PI).toFloat() // peaks mid-swipe
    Box(modifier.size(320.dp), contentAlignment = Alignment.Center) {
        // orbiting mini UI cards (parallax: each at its own radius/speed)
        OrbitCard(progress, float, angle0 = -38f, radius = 138f, speed = 26f, label = "متجرك", sub = "10 منتجات مجاناً")
        OrbitCard(progress, float, angle0 = 142f, radius = 146f, speed = -20f, label = "محاسبة", sub = "مبيعات اليوم")
        OrbitCard(progress, float, angle0 = 96f, radius = 132f, speed = 32f, label = "رد آلي", sub = "تم الرد على الزبون")

        // soft floor shadow that reacts to the float
        Box(
            Modifier.align(Alignment.BottomCenter).offset(y = (-6).dp)
                .width((150f + float * 26f).dp).height(22.dp)
                .clip(CircleShape)
                .background(Brush.radialGradient(listOf(Color.Black.copy(alpha = 0.55f - float * 0.14f), Color.Transparent)))
        )

        // the phone itself
        Box(
            Modifier.width(176.dp).height(308.dp)
                .graphicsLayer {
                    translationX = sway * -34f
                    translationY = (float - 0.5f) * 18f - sway * 22f
                    rotationY = (frac - 0.5f) * -38f + (float - 0.5f) * 8f
                    rotationX = sway * 7f
                    rotationZ = sway * -4f + (float - 0.5f) * 2f
                    scaleX = 1f + sway * 0.045f
                    scaleY = 1f + sway * 0.045f
                    cameraDistance = 14f * density
                }
                .shadow(36.dp, RoundedCornerShape(34.dp), ambientColor = OrangeDeep, spotColor = OrangeDeep)
                .clip(RoundedCornerShape(34.dp))
                .background(Brush.verticalGradient(listOf(Color(0xFF40200E), Color(0xFF1D1008))))
                .border(1.dp, Cream.copy(alpha = 0.22f), RoundedCornerShape(34.dp))
                .padding(9.dp),
        ) {
            Box(
                Modifier.fillMaxSize().clip(RoundedCornerShape(27.dp))
                    .background(Brush.verticalGradient(listOf(Color(0xFF2A170B), Color(0xFF170D06)))),
            ) {
                // screen scenes cross-transform with the swipe
                for (page in 0..4) {
                    val d = progress - page
                    if (abs(d) > 1f) continue
                    Box(
                        Modifier.fillMaxSize().graphicsLayer {
                            alpha = (1f - abs(d)).coerceIn(0f, 1f)
                            translationX = d * -90f
                            scaleX = 1f - abs(d) * 0.10f
                            scaleY = 1f - abs(d) * 0.10f
                        }
                    ) { Scene(page) }
                }
                // glass sheen sweeping with the tilt
                Box(
                    Modifier.fillMaxSize().graphicsLayer { translationX = (frac - 0.5f) * 260f }
                        .background(
                            Brush.horizontalGradient(
                                listOf(Color.Transparent, Color.White.copy(alpha = 0.13f), Color.Transparent)
                            )
                        )
                )
                Box(
                    Modifier.align(Alignment.TopCenter).padding(top = 7.dp)
                        .width(46.dp).height(5.dp).clip(RoundedCornerShape(99.dp))
                        .background(Cream.copy(alpha = 0.4f))
                )
            }
        }
    }
}

@Composable
private fun OrbitCard(progress: Float, float: Float, angle0: Float, radius: Float, speed: Float, label: String, sub: String) {
    val angle = Math.toRadians((angle0 + progress * speed + (float - 0.5f) * 9f).toDouble())
    Surface(
        shape = RoundedCornerShape(16.dp),
        color = Color(0xFF2E1A0D).copy(alpha = 0.92f),
        shadowElevation = 14.dp,
        modifier = Modifier.offset(
            x = (cos(angle) * radius).dp,
            y = (sin(angle) * radius * 0.86f + (float - 0.5f) * 12f).dp,
        ).border(1.dp, Orange.copy(alpha = 0.35f), RoundedCornerShape(16.dp)),
    ) {
        Column(Modifier.padding(horizontal = 12.dp, vertical = 8.dp)) {
            Text(label, color = Cream, fontSize = 12.5.sp, fontWeight = FontWeight.Black)
            Text(sub, color = Peach, fontSize = 10.5.sp, fontWeight = FontWeight.Bold)
        }
    }
}

/** Real detailed mini-interfaces inside the hero phone — pictures, not icons. */
@Composable
private fun Scene(page: Int) {
    when (page) {
        0 -> SceneIntro()
        1 -> SceneShop()
        2 -> SceneAccounting()
        3 -> SceneChat()
        else -> SceneMap()
    }
}

@Composable
private fun SceneIntro() {
    Column(Modifier.fillMaxSize().padding(14.dp)) {
        Spacer(Modifier.height(16.dp))
        com.dalilacom.app.ui.common.BrandMark(Modifier.height(26.dp))
        Spacer(Modifier.height(14.dp))
        // a drawn shopfront scene: awning, window, door, warm light
        Canvas(Modifier.fillMaxWidth().height(118.dp).clip(RoundedCornerShape(16.dp))) {
            drawRect(Brush.verticalGradient(listOf(Color(0xFF4A2410), Color(0xFF2A1408))))
            val w = size.width; val h = size.height
            // awning stripes
            for (i in 0 until 6) {
                drawRect(
                    if (i % 2 == 0) Orange else Cream,
                    topLeft = Offset(w * 0.10f + i * w * 0.133f, h * 0.16f),
                    size = Size(w * 0.133f, h * 0.16f),
                )
            }
            // lit window with shelves of goods
            drawRoundRect(Color(0xFFFFD9A8), Offset(w * 0.13f, h * 0.40f), Size(w * 0.44f, h * 0.48f), CornerRadius(8f, 8f))
            for (r in 0 until 3) for (c in 0 until 4) {
                drawRoundRect(
                    listOf(OrangeDeep, Color(0xFF7A4A21), Color(0xFFB85C33), Color(0xFF5C3A1E))[(r + c) % 4],
                    Offset(w * (0.17f + c * 0.10f), h * (0.47f + r * 0.14f)),
                    Size(w * 0.07f, h * 0.10f), CornerRadius(4f, 4f),
                )
            }
            // door
            drawRoundRect(Color(0xFF1D1008), Offset(w * 0.66f, h * 0.40f), Size(w * 0.20f, h * 0.52f), CornerRadius(8f, 8f))
            drawCircle(Peach, 4f, Offset(w * 0.70f, h * 0.68f))
            // ground glow
            drawRect(Brush.verticalGradient(listOf(Color.Transparent, Orange.copy(alpha = 0.35f))), Offset(0f, h * 0.88f), Size(w, h * 0.12f))
        }
        Spacer(Modifier.height(14.dp))
        Text("مشروعك على الإنترنت", color = Cream, fontSize = 17.sp, fontWeight = FontWeight.Black)
        Spacer(Modifier.height(6.dp))
        Text("متجر · محاسبة · موظفون · مجيب آلي", color = Peach, fontSize = 12.sp, fontWeight = FontWeight.Bold)
        Spacer(Modifier.weight(1f))
        Surface(shape = RoundedCornerShape(999.dp), color = Orange, modifier = Modifier.fillMaxWidth()) {
            Text("ابدأ مجاناً", color = Color(0xFF2A1408), fontSize = 13.sp, fontWeight = FontWeight.Black, textAlign = TextAlign.Center, modifier = Modifier.padding(vertical = 9.dp))
        }
    }
}

@Composable
private fun SceneShop() {
    Column(Modifier.fillMaxSize().padding(14.dp)) {
        Spacer(Modifier.height(16.dp))
        Row(verticalAlignment = Alignment.CenterVertically) {
            Box(Modifier.size(34.dp).clip(CircleShape).background(Brush.linearGradient(listOf(Orange, OrangeDeep))), contentAlignment = Alignment.Center) {
                Text("ر", color = Color.White, fontSize = 16.sp, fontWeight = FontWeight.Black)
            }
            Spacer(Modifier.width(8.dp))
            Column {
                Text("محلك على دليلكم", color = Cream, fontSize = 13.5.sp, fontWeight = FontWeight.Black)
                Text("الفرقان · مفتوح الآن", color = Peach, fontSize = 10.5.sp, fontWeight = FontWeight.Bold)
            }
        }
        Spacer(Modifier.height(12.dp))
        // product cards with drawn "photos"
        val products = listOf(
            Triple(Color(0xFF8A4B2A), Color(0xFFD98E5F), "كفر أورجينال"),
            Triple(Color(0xFF3E4A5A), Color(0xFF7E93AC), "سماعات بلوتوث"),
            Triple(Color(0xFF5A3E5E), Color(0xFFA67EAC), "شاحن سريع"),
            Triple(Color(0xFF2E5A4A), Color(0xFF6FA98E), "ساعة ذكية"),
        )
        for (row in 0 until 2) {
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(9.dp)) {
                for (col in 0 until 2) {
                    val (dark, light, name) = products[row * 2 + col]
                    Column(
                        Modifier.weight(1f).clip(RoundedCornerShape(14.dp))
                            .background(Color(0xFF2E1A0D)).padding(7.dp)
                    ) {
                        Canvas(Modifier.fillMaxWidth().height(52.dp).clip(RoundedCornerShape(10.dp))) {
                            drawRect(Brush.diagonalGradient(listOf(light, dark)))
                            drawCircle(Color.White.copy(alpha = 0.85f), size.minDimension * 0.20f, Offset(size.width * 0.5f, size.height * 0.46f))
                            drawRoundRect(dark, Offset(size.width * 0.38f, size.height * 0.30f), Size(size.width * 0.24f, size.height * 0.42f), CornerRadius(6f, 6f))
                            drawCircle(Peach, 5f, Offset(size.width * 0.82f, size.height * 0.22f))
                        }
                        Spacer(Modifier.height(6.dp))
                        Text(name, color = Cream, fontSize = 11.sp, fontWeight = FontWeight.Bold, maxLines = 1)
                        Text("عرض اليوم", color = Orange, fontSize = 10.sp, fontWeight = FontWeight.Black)
                    }
                }
            }
            Spacer(Modifier.height(9.dp))
        }
        Surface(shape = RoundedCornerShape(999.dp), color = Orange.copy(alpha = 0.18f), modifier = Modifier.fillMaxWidth()) {
            Text("صوّر المنتج والذكاء الاصطناعي يكتب عنه", color = Peach, fontSize = 10.5.sp, fontWeight = FontWeight.Bold, textAlign = TextAlign.Center, modifier = Modifier.padding(vertical = 7.dp, horizontal = 6.dp))
        }
    }
}

@Composable
private fun SceneAccounting() {
    Column(Modifier.fillMaxSize().padding(14.dp)) {
        Spacer(Modifier.height(16.dp))
        Text("محاسبة مشروعك", color = Cream, fontSize = 15.sp, fontWeight = FontWeight.Black)
        Spacer(Modifier.height(4.dp))
        Text("مبيعات هذا الأسبوع", color = Peach, fontSize = 11.sp, fontWeight = FontWeight.Bold)
        Spacer(Modifier.height(12.dp))
        // rising sales chart
        Canvas(Modifier.fillMaxWidth().height(104.dp).clip(RoundedCornerShape(14.dp))) {
            drawRect(Color(0xFF241209))
            val bars = listOf(0.35f, 0.5f, 0.42f, 0.66f, 0.58f, 0.85f, 1f)
            val bw = size.width / (bars.size * 1.7f)
            bars.forEachIndexed { i, v ->
                val x = size.width * 0.07f + i * bw * 1.7f
                val bh = size.height * 0.78f * v
                drawRoundRect(
                    Brush.verticalGradient(listOf(Peach, OrangeDeep)),
                    Offset(x, size.height * 0.9f - bh), Size(bw, bh), CornerRadius(6f, 6f),
                )
            }
            val pts = bars.mapIndexed { i, v ->
                Offset(size.width * 0.07f + i * bw * 1.7f + bw / 2, size.height * 0.9f - size.height * 0.78f * v - 8f)
            }
            val path = Path().apply { moveTo(pts[0].x, pts[0].y); pts.drop(1).forEach { lineTo(it.x, it.y) } }
            drawPath(path, Cream, style = Stroke(width = 3f, cap = StrokeCap.Round))
            pts.forEach { drawCircle(Cream, 4f, it) }
        }
        Spacer(Modifier.height(12.dp))
        val rows = listOf("مبيعات اليوم" to "↑", "حضور الموظفين" to "✓", "رواتب وإجازات" to "✓")
        rows.forEach { (label, mark) ->
            Row(
                Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).background(Color(0xFF2E1A0D))
                    .padding(horizontal = 11.dp, vertical = 9.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text(label, color = Cream, fontSize = 12.sp, fontWeight = FontWeight.Bold, modifier = Modifier.weight(1f))
                Text(mark, color = Orange, fontSize = 13.sp, fontWeight = FontWeight.Black)
            }
            Spacer(Modifier.height(7.dp))
        }
    }
}

@Composable
private fun SceneChat() {
    Column(Modifier.fillMaxSize().padding(14.dp)) {
        Spacer(Modifier.height(16.dp))
        Text("المجيب الآلي", color = Cream, fontSize = 15.sp, fontWeight = FontWeight.Black)
        Spacer(Modifier.height(4.dp))
        Text("يرد على زبائنك وأنت مشغول", color = Peach, fontSize = 11.sp, fontWeight = FontWeight.Bold)
        Spacer(Modifier.height(14.dp))
        ChatBubble("مرحبا، عندكم كفر لآيفون 15؟", mine = false)
        Spacer(Modifier.height(9.dp))
        ChatBubble("أهلاً فيك! موجود، وسعره بالعرض اليوم. العنوان: الفرقان، ونفتح حتى 12 ليلاً.", mine = true)
        Spacer(Modifier.height(9.dp))
        ChatBubble("تمام، جاي آخذه اليوم", mine = false)
        Spacer(Modifier.height(9.dp))
        ChatBubble("ناطرينك، أهلاً وسهلاً فيك", mine = true)
        Spacer(Modifier.weight(1f))
        Surface(shape = RoundedCornerShape(999.dp), color = Orange.copy(alpha = 0.18f), modifier = Modifier.fillMaxWidth()) {
            Text("رسائل وإشعارات لزبائنك بعروضك", color = Peach, fontSize = 10.5.sp, fontWeight = FontWeight.Bold, textAlign = TextAlign.Center, modifier = Modifier.padding(vertical = 7.dp, horizontal = 6.dp))
        }
    }
}

@Composable
private fun ChatBubble(text: String, mine: Boolean) {
    Row(Modifier.fillMaxWidth(), horizontalArrangement = if (mine) Arrangement.Start else Arrangement.End) {
        Surface(
            shape = RoundedCornerShape(
                topStart = 16.dp, topEnd = 16.dp,
                bottomStart = if (mine) 16.dp else 4.dp,
                bottomEnd = if (mine) 4.dp else 16.dp,
            ),
            color = if (mine) Orange else Color(0xFF3A2415),
            modifier = Modifier.fillMaxWidth(0.84f),
        ) {
            Text(
                text,
                color = if (mine) Color(0xFF2A1408) else Cream,
                fontSize = 11.5.sp, lineHeight = 17.sp, fontWeight = FontWeight.Bold,
                modifier = Modifier.padding(horizontal = 11.dp, vertical = 8.dp),
            )
        }
    }
}

@Composable
private fun SceneMap() {
    Column(Modifier.fillMaxSize().padding(14.dp)) {
        Spacer(Modifier.height(16.dp))
        Text("زبائن مدينتك", color = Cream, fontSize = 15.sp, fontWeight = FontWeight.Black)
        Spacer(Modifier.height(4.dp))
        Text("محلات وعروض قريبة منهم", color = Peach, fontSize = 11.sp, fontWeight = FontWeight.Bold)
        Spacer(Modifier.height(12.dp))
        // drawn city map: streets, blocks, pulsing shop pins, route to your shop
        Canvas(Modifier.fillMaxWidth().height(168.dp).clip(RoundedCornerShape(16.dp))) {
            drawRect(Color(0xFF20130A))
            val w = size.width; val h = size.height
            // city blocks
            for (r in 0 until 4) for (c in 0 until 4) {
                drawRoundRect(
                    Color(0xFF2E1C0E),
                    Offset(w * (0.04f + c * 0.25f), h * (0.05f + r * 0.24f)),
                    Size(w * 0.19f, h * 0.17f), CornerRadius(7f, 7f),
                )
            }
            // streets
            for (i in 1 until 4) {
                drawLine(Color(0xFF4A2E18), Offset(w * i * 0.25f, 0f), Offset(w * i * 0.25f, h), strokeWidth = 5f)
                drawLine(Color(0xFF4A2E18), Offset(0f, h * i * 0.24f), Offset(w, h * i * 0.24f), strokeWidth = 5f)
            }
            // route to your shop
            val route = Path().apply {
                moveTo(w * 0.14f, h * 0.86f); lineTo(w * 0.38f, h * 0.86f)
                lineTo(w * 0.38f, h * 0.52f); lineTo(w * 0.66f, h * 0.52f); lineTo(w * 0.66f, h * 0.30f)
            }
            drawPath(route, Orange, style = Stroke(width = 5f, cap = StrokeCap.Round))
            drawCircle(Cream, 7f, Offset(w * 0.14f, h * 0.86f))
            // neighbouring shop pins
            listOf(0.20f to 0.22f, 0.84f to 0.66f, 0.52f to 0.80f).forEach { (x, y) ->
                drawCircle(Peach.copy(alpha = 0.35f), 15f, Offset(w * x, h * y))
                drawCircle(Peach, 6f, Offset(w * x, h * y))
            }
            // your shop: the giant pin
            val px = w * 0.66f; val py = h * 0.30f
            drawCircle(Orange.copy(alpha = 0.30f), 34f, Offset(px, py))
            val pin = Path().apply {
                moveTo(px, py + 30f)
                cubicTo(px - 20f, py + 6f, px - 17f, py - 20f, px, py - 20f)
                cubicTo(px + 17f, py - 20f, px + 20f, py + 6f, px, py + 30f)
                close()
            }
            drawPath(pin, Brush.verticalGradient(listOf(Orange, OrangeDeep)))
            drawCircle(Color.White, 7.5f, Offset(px, py - 4f))
        }
        Spacer(Modifier.height(12.dp))
        Surface(shape = RoundedCornerShape(999.dp), color = Orange, modifier = Modifier.fillMaxWidth()) {
            Text("مشروعك قدام زبائن مدينتك", color = Color(0xFF2A1408), fontSize = 12.sp, fontWeight = FontWeight.Black, textAlign = TextAlign.Center, modifier = Modifier.padding(vertical = 9.dp, horizontal = 6.dp))
        }
    }
}
