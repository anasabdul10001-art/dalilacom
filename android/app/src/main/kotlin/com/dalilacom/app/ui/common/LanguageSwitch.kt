package com.dalilacom.app.ui.common

import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Check
import androidx.compose.material.icons.rounded.KeyboardArrowDown
import androidx.compose.material.icons.rounded.Language
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.rotate
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.DpOffset
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.dalilacom.app.DalilacomApp
import com.dalilacom.app.ui.i18n.AppLanguage
import com.dalilacom.app.ui.i18n.AppLanguages
import kotlinx.coroutines.launch

/**
 * The language as one button that opens a list, for the places where a visitor starts (sign-in, register, the city question).
 * The choice is kept on the phone, so it works without an account; a signed-in person also finds it in the account settings.
 * [onColor] is for a coloured header (the sign-in page), where the button is white on the colour.
 */
@Composable
fun LanguageChips(modifier: Modifier = Modifier, onColor: Boolean = false, fill: Boolean = false) {
    val container = (LocalContext.current.applicationContext as DalilacomApp).container
    val scope = rememberCoroutineScope()
    val saved by container.sessionStore.languageFlow.collectAsState(initial = null)
    LanguageDropdown(AppLanguages.find(saved), { scope.launch { container.sessionStore.saveLanguage(it.code) } }, modifier, onColor, fill)
}

/** The button and its list alone: [onPick] decides what the chosen language is for (the app itself, the words of a product...). */
@Composable
fun LanguageDropdown(current: AppLanguage, onPick: (AppLanguage) -> Unit, modifier: Modifier = Modifier, onColor: Boolean = false, fill: Boolean = false) {
    var open by remember { mutableStateOf(false) }
    val screen = LocalConfiguration.current.locales[0]
    val turn by animateFloatAsState(if (open) 180f else 0f, label = "lang-arrow")
    val primary = MaterialTheme.colorScheme.primary
    val ink = if (onColor) Color.White else MaterialTheme.colorScheme.onSurface

    Box(modifier) {
        Surface(
            onClick = { open = true },
            shape = RoundedCornerShape(14.dp),
            color = if (onColor) Color.White.copy(alpha = 0.16f) else MaterialTheme.colorScheme.surface,
            border = BorderStroke(1.dp, if (onColor) Color.White.copy(alpha = 0.55f) else MaterialTheme.colorScheme.outlineVariant),
            modifier = (if (fill) Modifier.fillMaxWidth() else Modifier.widthIn(min = 170.dp)).height(46.dp),
        ) {
            Row(Modifier.padding(horizontal = 14.dp), verticalAlignment = Alignment.CenterVertically) {
                Icon(Icons.Rounded.Language, contentDescription = null, tint = if (onColor) Color.White else primary, modifier = Modifier.size(20.dp))
                Spacer(Modifier.width(10.dp))
                Text(current.nameIn(screen), color = ink, fontWeight = FontWeight.SemiBold, fontSize = 15.sp, modifier = Modifier.weight(1f))
                Spacer(Modifier.width(8.dp))
                Icon(Icons.Rounded.KeyboardArrowDown, contentDescription = null, tint = ink.copy(alpha = 0.7f), modifier = Modifier.size(22.dp).rotate(turn))
            }
        }
        // the menu takes the shape of the cards (round corners), not the square default
        MaterialTheme(shapes = MaterialTheme.shapes.copy(extraSmall = RoundedCornerShape(18.dp))) {
            DropdownMenu(
                expanded = open,
                onDismissRequest = { open = false },
                offset = DpOffset(0.dp, 6.dp),
                modifier = Modifier.widthIn(min = 220.dp).background(MaterialTheme.colorScheme.surface).padding(horizontal = 6.dp),
            ) {
                AppLanguages.all.forEach { language ->
                    val chosen = language.code == current.code
                    Row(
                        Modifier
                            .fillMaxWidth()
                            .padding(vertical = 2.dp)
                            .clip(RoundedCornerShape(12.dp))
                            .background(if (chosen) primary.copy(alpha = 0.10f) else Color.Transparent)
                            .clickable {
                                open = false
                                onPick(language)
                            }
                            .padding(horizontal = 10.dp, vertical = 10.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        // a small round badge with the language's letters, so the list reads at a glance in any script
                        Box(
                            Modifier.size(32.dp).clip(CircleShape).background(if (chosen) primary else MaterialTheme.colorScheme.surfaceVariant),
                            contentAlignment = Alignment.Center,
                        ) {
                            Text(
                                language.code.uppercase(), fontSize = 11.sp, fontWeight = FontWeight.Bold,
                                color = if (chosen) MaterialTheme.colorScheme.onPrimary else MaterialTheme.colorScheme.onSurfaceVariant,
                            )
                        }
                        Spacer(Modifier.width(12.dp))
                        Text(
                            language.nameIn(screen), modifier = Modifier.weight(1f), fontSize = 15.sp,
                            fontWeight = if (chosen) FontWeight.Bold else FontWeight.Medium,
                            color = if (chosen) primary else MaterialTheme.colorScheme.onSurface,
                        )
                        if (chosen) Icon(Icons.Rounded.Check, contentDescription = null, tint = primary, modifier = Modifier.size(20.dp))
                    }
                }
            }
        }
    }
}
