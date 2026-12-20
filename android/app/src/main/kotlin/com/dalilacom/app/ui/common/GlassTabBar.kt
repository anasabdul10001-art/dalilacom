package com.dalilacom.app.ui.common

import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.animateDpAsState
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.spring
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.wrapContentWidth
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.dalilacom.app.ui.theme.BrandOrangeDeep
import com.dalilacom.app.ui.theme.LocalDarkTheme

/** One button of the bar: a line icon, and its filled form while its page is open. [strong] keeps a coloured disc behind the icon. */
class GlassTab(val label: String, val icon: ImageVector, val openIcon: ImageVector, val strong: Boolean = false)

/** The bar's colours: light glass with dark names in the light look, dark glass with light names in the dark one (the same values are the --bar-… ones in the website's ui.css). */
private class BarLook(val top: Color, val bottom: Color, val edgeTop: Color, val edgeBottom: Color, val ink: Color, val inkOpen: Color, val glow: Color, val hill: Float)

private val LightBar = BarLook(Color.White, Color(0xFFFDEEE5), Color(0x141C1C20), Color(0x1F1C1C20), Color(0xFF55555B), Color(0xFF1C1C20), Color(0xFFEC6630), 0.30f)
private val DarkBar = BarLook(Color(0xFF3D2C24), Color(0xFF1C100B), Color.White.copy(alpha = 0.34f), Color.White.copy(alpha = 0.10f), Color.White.copy(alpha = 0.78f), Color.White, Color(0xFFFF8A57), 0.42f)
private val BarRadius = 26.dp
private const val STRONG_WEIGHT = 1.3f // the auto-responder's name is two words

/**
 * The app's bottom bar: a glass pill, light or dark like the page, with a lit line along its lower edge. The line rises like a hill around the open page's
 * icon and travels to the next one when another is tapped. The website draws the same one (`syncTabGlow` in app.js).
 * [selected] is the open page's place in [tabs], or -1 when none of them is open: then the line lies flat.
 */
@Composable
fun GlassTabBar(tabs: List<GlassTab>, selected: Int, onTab: (Int) -> Unit, modifier: Modifier = Modifier) {
    val look = if (LocalDarkTheme.current) DarkBar else LightBar
    val density = LocalDensity.current
    val rtl = LocalLayoutDirection.current == LayoutDirection.Rtl
    val shape = RoundedCornerShape(BarRadius)
    val weights = tabs.map { if (it.strong) STRONG_WEIGHT else 1f }
    // the middle of each button, as a share of the row
    val middles = remember(weights) { var before = 0f; weights.map { w -> ((before + w / 2) / weights.sum()).also { before += w } } }

    val at = remember { Animatable(middles.getOrElse(selected) { 0.5f }) }
    val up by animateFloatAsState(if (selected >= 0) 1f else 0f, tween(260), label = "tabHill")
    LaunchedEffect(selected, middles) {
        val target = middles.getOrNull(selected) ?: return@LaunchedEffect
        if (up == 0f) at.snapTo(target) else at.animateTo(target, spring(dampingRatio = 0.78f, stiffness = 320f))
    }

    Box(modifier.fillMaxWidth().background(MaterialTheme.colorScheme.background).navigationBarsPadding().padding(start = 8.dp, end = 8.dp, top = 4.dp, bottom = 8.dp)) {
        val letters = MaterialTheme.typography.labelSmall.copy(fontSize = 10.sp, lineHeight = 12.sp, letterSpacing = 0.sp, fontWeight = FontWeight.Medium)
        val measurer = rememberTextMeasurer()
        val widths = remember(tabs.map { it.label }, letters, density) { tabs.map { with(density) { measurer.measure(it.label, letters, softWrap = false).size.width.toDp() } } }
        // a wide name gets a wider hill, so the line runs around the word and not across it
        val half by animateDpAsState(maxOf(34.dp, widths.getOrElse(selected) { 0.dp } * 0.75f + 5.dp), tween(260), label = "tabHillWidth")
        BoxWithConstraints(
            Modifier.fillMaxWidth().height(62.dp * density.fontScale.coerceIn(1f, 1.2f)).shadow(10.dp, shape).clip(shape)
                .background(Brush.verticalGradient(listOf(look.top, look.bottom)))
                .border(1.dp, Brush.verticalGradient(listOf(look.edgeTop, look.edgeBottom)), shape)
                .drawBehind {
                    val side = 6.dp.toPx()
                    val share = side + at.value * (size.width - 2 * side)
                    val middle = if (rtl) size.width - share else share
                    drawHill(middle, half = half.toPx(), up = up, radius = BarRadius.toPx(), look = look)
                },
        ) {
            val row = maxWidth - 12.dp
            // a language with long words gets slightly smaller letters, so two neighbours never touch
            val fit = remember(widths, row) {
                (1 until tabs.size).minOfOrNull { i -> (row * (middles[i] - middles[i - 1]) - 4.dp) / ((widths[i] + widths[i - 1]) / 2) }?.coerceIn(0.8f, 1f) ?: 1f
            }
            Row(Modifier.fillMaxSize().padding(horizontal = 6.dp), verticalAlignment = Alignment.CenterVertically) {
                tabs.forEachIndexed { i, tab ->
                    val open = i == selected
                    val ink by animateColorAsState(if (open) look.inkOpen else look.ink, tween(220), label = "tabInk")
                    Column(
                        Modifier.weight(weights[i]).fillMaxHeight().selectable(selected = open, interactionSource = remember { MutableInteractionSource() }, indication = null, role = Role.Tab, onClick = { onTab(i) }),
                        horizontalAlignment = Alignment.CenterHorizontally,
                        verticalArrangement = Arrangement.spacedBy(2.dp, Alignment.CenterVertically),
                    ) {
                        Box(Modifier.size(30.dp).then(if (tab.strong && !open) Modifier.background(BrandOrangeDeep, CircleShape) else Modifier), contentAlignment = Alignment.Center) {
                            Icon(if (open) tab.openIcon else tab.icon, contentDescription = null, tint = if (tab.strong && !open) Color.White else ink, modifier = Modifier.size(if (tab.strong && !open) 20.dp else 22.dp))
                        }
                        Text(tab.label, style = letters, fontSize = 10.sp * fit, color = ink, maxLines = 1, softWrap = false, modifier = Modifier.wrapContentWidth(unbounded = true))
                    }
                }
            }
        }
    }
}

/** The lit line along the lower edge, with its hill around [middle] (the glow is drawn in soft layers: it works on every Android version). */
private fun androidx.compose.ui.graphics.drawscope.DrawScope.drawHill(middle: Float, half: Float, up: Float, radius: Float, look: BarLook) {
    val glow = look.glow
    val base = size.height - 1.dp.toPx()
    val top = base - (base - 4.dp.toPx()) * up
    val left = middle - half
    val right = middle + half
    val hill = Path().apply {
        moveTo(left, base)
        cubicTo(middle - half * 0.5f, base, middle - half * 0.8f, top, middle, top)
        cubicTo(middle + half * 0.8f, top, middle + half * 0.5f, base, right, base)
    }
    val line = Path().apply {
        // it comes out of the rounded corner, or straight out of the hill when the hill stands in the corner
        if (left > radius) { moveTo(radius * 0.29f, base - radius * 0.29f); quadraticBezierTo(radius * 0.55f, base, radius, base); lineTo(left, base) } else moveTo(left, base)
        cubicTo(middle - half * 0.5f, base, middle - half * 0.8f, top, middle, top)
        cubicTo(middle + half * 0.8f, top, middle + half * 0.5f, base, right, base)
        if (right < size.width - radius) { lineTo(size.width - radius, base); quadraticBezierTo(size.width - radius * 0.55f, base, size.width - radius * 0.29f, base - radius * 0.29f) }
    }
    drawPath(Path().apply { addPath(hill); close() }, Brush.verticalGradient(listOf(glow.copy(alpha = look.hill), glow.copy(alpha = 0.06f)), startY = top, endY = size.height))
    fun along(alpha: Float) = Brush.horizontalGradient(0f to glow.copy(alpha = 0f), 0.05f to glow.copy(alpha = alpha), 0.95f to glow.copy(alpha = alpha), 1f to glow.copy(alpha = 0f))
    for ((width, alpha) in listOf(11f to 0.08f, 7f to 0.13f, 4f to 0.24f)) drawPath(line, along(alpha), style = Stroke(width.dp.toPx(), cap = StrokeCap.Round))
    drawPath(line, along(1f), style = Stroke(2.dp.toPx(), cap = StrokeCap.Round))
}
