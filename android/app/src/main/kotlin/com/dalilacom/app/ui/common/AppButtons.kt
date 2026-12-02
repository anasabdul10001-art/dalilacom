package com.dalilacom.app.ui.common

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.defaultMinSize
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonColors
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.ButtonElevation
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.layout.Layout
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.Constraints
import androidx.compose.ui.unit.dp
import kotlin.math.max
import kotlin.math.min

/*
 * One look for every button in the app: the same corner radius, the same minimum height and width, the same padding.
 * Screens call these instead of the plain Material buttons. A `shape` passed by a screen is ignored on purpose, so that
 * nothing can bring back a button that is rounder, squarer or taller than the others.
 */

private val ButtonShape = RoundedCornerShape(14.dp)
private val ButtonPadding = PaddingValues(horizontal = 20.dp, vertical = 10.dp)
private val TextButtonPadding = PaddingValues(horizontal = 14.dp, vertical = 8.dp)
private val MinHeight = 48.dp
private val MinWidth = 96.dp

@Composable
fun AppButton(
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
    @Suppress("UNUSED_PARAMETER") shape: androidx.compose.ui.graphics.Shape = ButtonShape,
    colors: ButtonColors = ButtonDefaults.buttonColors(),
    elevation: ButtonElevation? = ButtonDefaults.buttonElevation(),
    border: BorderStroke? = null,
    contentPadding: PaddingValues = ButtonPadding,
    interactionSource: MutableInteractionSource = remember { MutableInteractionSource() },
    content: @Composable RowScope.() -> Unit,
) = Button(
    onClick = onClick, modifier = Modifier.defaultMinSize(minWidth = MinWidth, minHeight = MinHeight).then(modifier), enabled = enabled, shape = ButtonShape,
    colors = colors, elevation = elevation, border = border, contentPadding = ButtonPadding, interactionSource = interactionSource, content = content,
)

@Composable
fun AppOutlinedButton(
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
    @Suppress("UNUSED_PARAMETER") shape: androidx.compose.ui.graphics.Shape = ButtonShape,
    colors: ButtonColors = ButtonDefaults.outlinedButtonColors(),
    elevation: ButtonElevation? = null,
    border: BorderStroke? = ButtonDefaults.outlinedButtonBorder,
    contentPadding: PaddingValues = ButtonPadding,
    interactionSource: MutableInteractionSource = remember { MutableInteractionSource() },
    content: @Composable RowScope.() -> Unit,
) = OutlinedButton(
    onClick = onClick, modifier = Modifier.defaultMinSize(minWidth = MinWidth, minHeight = MinHeight).then(modifier), enabled = enabled, shape = ButtonShape,
    colors = colors, elevation = elevation, border = border, contentPadding = ButtonPadding, interactionSource = interactionSource, content = content,
)

@Composable
fun AppTonalButton(
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
    @Suppress("UNUSED_PARAMETER") shape: androidx.compose.ui.graphics.Shape = ButtonShape,
    colors: ButtonColors = ButtonDefaults.filledTonalButtonColors(),
    elevation: ButtonElevation? = ButtonDefaults.filledTonalButtonElevation(),
    border: BorderStroke? = null,
    contentPadding: PaddingValues = ButtonPadding,
    interactionSource: MutableInteractionSource = remember { MutableInteractionSource() },
    content: @Composable RowScope.() -> Unit,
) = FilledTonalButton(
    onClick = onClick, modifier = Modifier.defaultMinSize(minWidth = MinWidth, minHeight = MinHeight).then(modifier), enabled = enabled, shape = ButtonShape,
    colors = colors, elevation = elevation, border = border, contentPadding = ButtonPadding, interactionSource = interactionSource, content = content,
)

/** A text-only button (a link-like action): same height rhythm as the others, no frame. */
@Composable
fun AppTextButton(
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
    @Suppress("UNUSED_PARAMETER") shape: androidx.compose.ui.graphics.Shape = ButtonShape,
    colors: ButtonColors = ButtonDefaults.textButtonColors(),
    elevation: ButtonElevation? = null,
    border: BorderStroke? = null,
    contentPadding: PaddingValues = TextButtonPadding,
    interactionSource: MutableInteractionSource = remember { MutableInteractionSource() },
    content: @Composable RowScope.() -> Unit,
) = TextButton(
    onClick = onClick, modifier = Modifier.heightIn(min = 44.dp).then(modifier), enabled = enabled, shape = ButtonShape,
    colors = colors, elevation = elevation, border = border, contentPadding = TextButtonPadding, interactionSource = interactionSource, content = content,
)

/**
 * Buttons that sit together and may need several lines: every button gets the same width (as many columns as fit the widest
 * label, at least one) and the same height inside a line, so a group never ends up with a big button next to a small one.
 */
@Composable
fun ButtonFlow(
    modifier: Modifier = Modifier,
    horizontalArrangement: Arrangement.Horizontal = Arrangement.spacedBy(8.dp),
    verticalArrangement: Arrangement.Vertical = Arrangement.spacedBy(8.dp),
    content: @Composable () -> Unit,
) {
    Layout(content = content, modifier = modifier) { measurables, constraints ->
        val gapX = 8.dp.roundToPx()
        val gapY = 8.dp.roundToPx()
        val available = if (constraints.hasBoundedWidth) constraints.maxWidth else 600.dp.roundToPx()
        if (measurables.isEmpty()) return@Layout layout(0, 0) {}
        // the natural width of the widest button decides how many fit on a line
        val widest = measurables.maxOf { min(it.maxIntrinsicWidth(Constraints.Infinity), available) }
        val columns = max(1, min(measurables.size, (available + gapX) / (widest + gapX)))
        val cell = (available - gapX * (columns - 1)) / columns
        val placeables = measurables.map { it.measure(Constraints(minWidth = cell, maxWidth = cell)) }
        val rows = placeables.chunked(columns)
        val rowHeights = rows.map { r -> r.maxOf { it.height } }
        val height = rowHeights.sum() + gapY * (rows.size - 1)
        layout(available, height) {
            var y = 0
            rows.forEachIndexed { ri, row ->
                // placeRelative mirrors by itself on right-to-left screens
                row.forEachIndexed { ci, p -> p.placeRelative(ci * (cell + gapX), y) }
                y += rowHeights[ri] + gapY
            }
        }
    }
}
