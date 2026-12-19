package com.dalilacom.app.ui.common

import android.content.res.Resources
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import androidx.annotation.DrawableRes
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxScope
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.material3.LocalTextStyle
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.composed
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.geometry.RoundRect
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.FilterQuality
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.Shadow
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.clipPath
import androidx.compose.ui.graphics.drawscope.translate
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.layout.LayoutCoordinates
import androidx.compose.ui.layout.onPlaced
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalInspectionMode
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import coil.compose.AsyncImage
import java.util.concurrent.ConcurrentHashMap
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlin.math.max

/** The dark ink of words on a glass panel, and the deeper brand colour of its links (the same as the website). */
val GlassInk = Color(0xFF120B08)
val GlassLink = Color(0xFF5A1F08)

/** The soft white glow behind words on glass: it keeps them readable over the darker parts of a photo. */
val GlassGlow: TextStyle
    @Composable get() = LocalTextStyle.current.merge(TextStyle(shadow = Shadow(Color.White.copy(alpha = 0.85f), Offset.Zero, blurRadius = 24f), letterSpacing = 0.sp)) // the app's own letters

/** Tiny, blurred copies of the app's photos, kept in memory: they are what shows through a glass panel. */
private val softCopies = ConcurrentHashMap<Int, ImageBitmap>()

/**
 * Compose blurs only on Android 12 and later, so the blur is made here for every phone: the photo is read very small
 * (about 60 points wide), its neighbours are averaged twice, and drawing it large again gives a smooth frosted picture.
 */
private fun softCopy(resources: Resources, @DrawableRes id: Int): ImageBitmap? = softCopies[id] ?: runCatching {
    val size = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    BitmapFactory.decodeResource(resources, id, size)
    val small = BitmapFactory.decodeResource(resources, id, BitmapFactory.Options().apply {
        inScaled = false
        inSampleSize = Integer.highestOneBit(max(1, size.outWidth / 50))
        inPreferredConfig = Bitmap.Config.ARGB_8888
    })
    val w = small.width
    val h = small.height
    var px = IntArray(w * h).also { small.getPixels(it, 0, w, 0, 0, w, h) }
    repeat(2) {
        val out = IntArray(px.size)
        for (y in 0 until h) for (x in 0 until w) {
            var r = 0; var g = 0; var b = 0; var n = 0
            for (dy in -1..1) for (dx in -1..1) {
                val c = px[(y + dy).coerceIn(0, h - 1) * w + (x + dx).coerceIn(0, w - 1)]
                r += c shr 16 and 0xFF; g += c shr 8 and 0xFF; b += c and 0xFF; n++
            }
            out[y * w + x] = (0xFF shl 24) or (r / n shl 16) or (g / n shl 8) or (b / n)
        }
        px = out
    }
    Bitmap.createBitmap(px, w, h, Bitmap.Config.ARGB_8888).asImageBitmap().also { softCopies[id] = it }
}.getOrNull()

/** Lays words on a photo: [glass] makes a see-through, frosted panel out of any part of it. */
class GlassPhotoScope internal constructor(box: BoxScope, private val soft: () -> ImageBitmap?, private val photo: () -> LayoutCoordinates?) : BoxScope by box {
    /** A frosted panel: the photo behind it blurred, a thin veil of [tint] over it, and a light edge. */
    fun Modifier.glass(radius: Dp, tint: Color, edge: Color = Color.Transparent): Modifier = composed {
        var place by remember { mutableStateOf<Pair<Offset, Size>?>(null) }
        onPlaced { me ->
            val root = photo()?.takeIf { it.isAttached && me.isAttached } ?: return@onPlaced
            place = root.localPositionOf(me, Offset.Zero) to Size(root.size.width.toFloat(), root.size.height.toFloat())
        }.drawBehind {
            val shape = Path().apply { addRoundRect(RoundRect(Rect(Offset.Zero, size), CornerRadius(radius.toPx()))) }
            clipPath(shape) {
                val image = soft()
                val (at, whole) = place ?: (Offset.Zero to size)
                if (image != null && whole.width > 0f && whole.height > 0f) {
                    // the same crop as the sharp photo, so the blur is exactly what lies under the panel
                    val scale = max(whole.width / image.width, whole.height / image.height)
                    val w = (image.width * scale).toInt() + 1
                    val h = (image.height * scale).toInt() + 1
                    translate(-at.x, -at.y) {
                        drawImage(image, dstOffset = IntOffset(((whole.width - w) / 2).toInt(), ((whole.height - h) / 2).toInt()), dstSize = IntSize(w, h), filterQuality = FilterQuality.High)
                    }
                }
                drawRect(tint)
            }
            if (edge != Color.Transparent) drawPath(shape, edge, style = Stroke(1.dp.toPx()))
        }
    }
}

/** One of the app's own photos filling the box, with words on frosted glass over it (the look of the website's store). */
@Composable
fun GlassPhoto(@DrawableRes photo: Int, modifier: Modifier = Modifier, content: @Composable GlassPhotoScope.() -> Unit) {
    val context = LocalContext.current
    val drawnByStudio = LocalInspectionMode.current // the design preview loads nothing later: there the pictures are read at once
    val soft by produceState(if (drawnByStudio) softCopy(context.resources, photo) else softCopies[photo], photo) { if (value == null) value = withContext(Dispatchers.Default) { softCopy(context.resources, photo) } }
    val root = remember { arrayOfNulls<LayoutCoordinates>(1) }
    Box(modifier.background(Color(0xFF2A1D17)).onPlaced { root[0] = it }, contentAlignment = Alignment.Center) {
        if (drawnByStudio) Image(painterResource(photo), contentDescription = null, contentScale = ContentScale.Crop, modifier = Modifier.fillMaxSize())
        else AsyncImage(model = photo, contentDescription = null, contentScale = ContentScale.Crop, modifier = Modifier.fillMaxSize())
        GlassPhotoScope(this, { soft }, { root[0] }).content()
    }
}
