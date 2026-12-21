package com.dalilacom.app.ui.theme

import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Shapes
import androidx.compose.material3.Typography
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.ReadOnlyComposable
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import androidx.compose.ui.platform.LocalLayoutDirection
import com.dalilacom.app.R

// Brand colors: coral orange on cream, white cards, near-black text (taken from the reference page)
val BrandOrange = Color(0xFFF48050)
val BrandOrangeDeep = Color(0xFFC4552B)
val BrandBlack = Color(0xFF000000)
val BrandWhite = Color(0xFFFFFFFF)
val BrandPeach = Color(0xFFFDE6D6)
val BrandInk = Color(0xFF1C1C20)
val BrandCream = Color(0xFFF9F0E7)

private val LightColors = lightColorScheme(
    primary = BrandOrange,
    onPrimary = BrandInk, // dark text on the coral: white would be too faint
    primaryContainer = BrandPeach,
    onPrimaryContainer = Color(0xFF5A2410),
    secondary = BrandOrangeDeep,
    onSecondary = BrandWhite,
    secondaryContainer = BrandPeach,
    onSecondaryContainer = Color(0xFF5A2410),
    background = BrandCream,
    onBackground = BrandInk,
    surface = BrandWhite,
    onSurface = BrandInk,
    surfaceVariant = Color(0xFFF1F1F3),
    onSurfaceVariant = Color(0xFF6B6B70),
    outline = Color(0xFFC9C9CF),
    outlineVariant = Color(0xFFE6E6EA),
    // the "container" surfaces and the third colour are set here on purpose: left out, Material fills them
    // with its own lilac default, and cards that use them come out purple. The ground is neutral, not cream (2026-12-05): the warm cream ground with an orange accent is the commonest tell of a generated design
    tertiary = Color(0xFFB7791F),
    onTertiary = BrandWhite,
    tertiaryContainer = Color(0xFFFFF1D6),
    onTertiaryContainer = Color(0xFF5C3B00),
    surfaceTint = BrandOrange,
    surfaceContainerLowest = BrandWhite,
    surfaceContainerLow = Color(0xFFFBFBFC),
    surfaceContainer = Color(0xFFF6F6F7),
    surfaceContainerHigh = Color(0xFFF1F1F3),
    surfaceContainerHighest = Color(0xFFEAEAED),
    surfaceBright = BrandWhite,
    surfaceDim = Color(0xFFE9E9EC),
    inverseSurface = Color(0xFF242427),
    inverseOnSurface = Color(0xFFF1F1F3),
    inversePrimary = Color(0xFFFFB594),
)

private val DarkColors = darkColorScheme(
    primary = BrandOrange,
    onPrimary = BrandInk,
    primaryContainer = Color(0xFF5A2A14),
    onPrimaryContainer = Color(0xFFFFDCCB),
    secondary = Color(0xFFFFB594),
    secondaryContainer = Color(0xFF5A2A14),
    onSecondaryContainer = Color(0xFFFFDCCB),
    background = Color(0xFF0E0E10),
    surface = Color(0xFF18181B),
    onBackground = BrandWhite,
    onSurface = BrandWhite,
    surfaceVariant = Color(0xFF26262A),
    onSurfaceVariant = Color(0xFFB3B3BB),
    outline = Color(0xFF7C7C85),
    outlineVariant = Color(0xFF34343A),
    tertiary = Color(0xFFF2C06B),
    onTertiary = Color(0xFF3A2600),
    tertiaryContainer = Color(0xFF4A3510),
    onTertiaryContainer = Color(0xFFFFE2B0),
    surfaceTint = BrandOrange,
    surfaceContainerLowest = Color(0xFF0B0B0D),
    surfaceContainerLow = Color(0xFF151517),
    surfaceContainer = Color(0xFF1C1C1F),
    surfaceContainerHigh = Color(0xFF26262A),
    surfaceContainerHighest = Color(0xFF303034),
    surfaceBright = Color(0xFF3A3A40),
    surfaceDim = Color(0xFF0E0E10),
)

private val Tajawal = FontFamily(
    Font(R.font.tajawal_regular, FontWeight.Normal),
    Font(R.font.tajawal_medium, FontWeight.Medium),
    Font(R.font.tajawal_bold, FontWeight.Bold),
)

private val base = Typography()
private val AppTypography = Typography(
    displayLarge = base.displayLarge.copy(fontFamily = Tajawal, fontWeight = FontWeight.Bold),
    displayMedium = base.displayMedium.copy(fontFamily = Tajawal, fontWeight = FontWeight.Bold),
    displaySmall = base.displaySmall.copy(fontFamily = Tajawal, fontWeight = FontWeight.Bold),
    headlineLarge = base.headlineLarge.copy(fontFamily = Tajawal, fontWeight = FontWeight.Bold),
    headlineMedium = base.headlineMedium.copy(fontFamily = Tajawal, fontWeight = FontWeight.Bold),
    headlineSmall = base.headlineSmall.copy(fontFamily = Tajawal, fontWeight = FontWeight.Bold),
    titleLarge = base.titleLarge.copy(fontFamily = Tajawal, fontWeight = FontWeight.Bold),
    titleMedium = base.titleMedium.copy(fontFamily = Tajawal, fontWeight = FontWeight.Bold),
    titleSmall = base.titleSmall.copy(fontFamily = Tajawal, fontWeight = FontWeight.Medium),
    bodyLarge = base.bodyLarge.copy(fontFamily = Tajawal),
    bodyMedium = base.bodyMedium.copy(fontFamily = Tajawal),
    bodySmall = base.bodySmall.copy(fontFamily = Tajawal),
    labelLarge = base.labelLarge.copy(fontFamily = Tajawal, fontWeight = FontWeight.Medium),
    labelMedium = base.labelMedium.copy(fontFamily = Tajawal, fontWeight = FontWeight.Medium),
    labelSmall = base.labelSmall.copy(fontFamily = Tajawal, fontWeight = FontWeight.Medium),
)

private val AppShapes = Shapes(
    extraSmall = RoundedCornerShape(12.dp),
    small = RoundedCornerShape(12.dp),
    medium = RoundedCornerShape(16.dp),
    large = RoundedCornerShape(20.dp),
    extraLarge = RoundedCornerShape(28.dp),
)

private const val MAX_FONT_SCALE = 1.2f

/** Whether the app is showing its dark look right now (screens that paint their own page colour read it, not the phone's setting). */
val LocalDarkTheme = staticCompositionLocalOf { false }

/**
 * The meaning colours (success, warning, danger, info) and the coral used as words, each in a light and a dark shade
 * that can be read on that look's cards. Use these and never a fixed colour for words: a fixed dark green or ink
 * disappears on the dark cards. The same values are the website's tokens in styles.css.
 */
object Tone {
    val success: Color @Composable @ReadOnlyComposable get() = pick(0xFF1E7E34, 0xFF4CAF6D)
    val successBg: Color @Composable @ReadOnlyComposable get() = pick(0xFFE6F4EA, 0xFF16281C)
    val warning: Color @Composable @ReadOnlyComposable get() = pick(0xFF8A6300, 0xFFE0B23D)
    val warningBg: Color @Composable @ReadOnlyComposable get() = pick(0xFFFFF3CD, 0xFF2C2410)
    val danger: Color @Composable @ReadOnlyComposable get() = pick(0xFFB71C1C, 0xFFFF6B78)
    val dangerBg: Color @Composable @ReadOnlyComposable get() = pick(0xFFFDECEA, 0xFF2A1417)
    val info: Color @Composable @ReadOnlyComposable get() = pick(0xFF1565C0, 0xFF6FA8E0)
    /** The brand coral as words or a small sign. */
    val accent: Color @Composable @ReadOnlyComposable get() = pick(0xFFB84C24, 0xFFF48050)

    @Composable @ReadOnlyComposable
    private fun pick(light: Long, dark: Long) = Color(if (LocalDarkTheme.current) dark else light)
}

@Composable
fun DalilacomTheme(
    darkTheme: Boolean = false, // light is the main look; dark only when the user turns it on in the account settings
    rtl: Boolean = true,
    content: @Composable () -> Unit,
) {
    val colors = if (darkTheme) DarkColors else LightColors
    // All screens are Arabic today, so the whole UI is laid out right-to-left regardless of the
    // phone's language (a later localization pass will make this follow the device locale).
    // The phone's font size is followed only up to 1.2x: beyond it the bars and buttons are too narrow and words break letter by letter.
    val density = androidx.compose.ui.platform.LocalDensity.current
    val capped = androidx.compose.ui.unit.Density(density.density, fontScale = density.fontScale.coerceAtMost(MAX_FONT_SCALE))
    CompositionLocalProvider(
        LocalLayoutDirection provides if (rtl) LayoutDirection.Rtl else LayoutDirection.Ltr,
        androidx.compose.ui.platform.LocalDensity provides capped,
        LocalDarkTheme provides darkTheme,
    ) {
        MaterialTheme(colorScheme = colors, typography = AppTypography, shapes = AppShapes, content = content)
    }
}
