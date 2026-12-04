package com.dalilacom.app.ui.common

import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Check
import androidx.compose.material.icons.rounded.KeyboardArrowDown
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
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
import androidx.compose.ui.draw.rotate
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.DpOffset
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.dalilacom.app.R
import com.dalilacom.app.data.network.GeoUnitDto
import com.dalilacom.app.ui.i18n.AppStrings

fun GeoUnitDto.title(): String = nameArabic?.takeIf { AppStrings.language == "ar" } ?: nameEnglish ?: name

/**
 * A drop-down of places (country, governorate, city, area). It looks like a form field (the choice at the start,
 * an arrow at the end), not like a button, and the list matches the language list: round corners and a tick on the choice.
 */
@Composable
fun PlaceDropdown(label: String, options: List<GeoUnitDto>, selectedId: String?, onSelect: (GeoUnitDto) -> Unit) {
    var open by remember { mutableStateOf(false) }
    val chosen = options.firstOrNull { it.id == selectedId }
    val turn by animateFloatAsState(if (open) 180f else 0f, label = "place-arrow")
    val primary = MaterialTheme.colorScheme.primary
    Column {
        Text(label, style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
        Spacer(Modifier.height(4.dp))
        Box {
            Surface(
                onClick = { open = true },
                shape = RoundedCornerShape(14.dp),
                color = MaterialTheme.colorScheme.surface,
                border = BorderStroke(1.dp, if (open) primary else MaterialTheme.colorScheme.outlineVariant),
                modifier = Modifier.fillMaxWidth().height(52.dp),
            ) {
                Row(Modifier.padding(horizontal = 16.dp), verticalAlignment = Alignment.CenterVertically) {
                    Text(
                        chosen?.title() ?: AppStrings.get(R.string.account_choose),
                        modifier = Modifier.weight(1f), fontSize = 15.sp, maxLines = 1, overflow = TextOverflow.Ellipsis,
                        fontWeight = if (chosen != null) FontWeight.SemiBold else FontWeight.Normal,
                        color = if (chosen != null) MaterialTheme.colorScheme.onSurface else MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                    Icon(Icons.Rounded.KeyboardArrowDown, contentDescription = null, tint = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.size(22.dp).rotate(turn))
                }
            }
            MaterialTheme(shapes = MaterialTheme.shapes.copy(extraSmall = RoundedCornerShape(18.dp))) {
                DropdownMenu(
                    expanded = open,
                    onDismissRequest = { open = false },
                    offset = DpOffset(0.dp, 6.dp),
                    modifier = Modifier.widthIn(min = 240.dp).heightIn(max = 380.dp).background(MaterialTheme.colorScheme.surface).padding(horizontal = 6.dp),
                ) {
                    options.forEach { unit ->
                        val on = unit.id == selectedId
                        Row(
                            Modifier
                                .fillMaxWidth()
                                .padding(vertical = 2.dp)
                                .clip(RoundedCornerShape(12.dp))
                                .background(if (on) primary.copy(alpha = 0.10f) else Color.Transparent)
                                .clickable { onSelect(unit); open = false }
                                .padding(horizontal = 12.dp, vertical = 12.dp),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Text(
                                unit.title(), modifier = Modifier.weight(1f), fontSize = 15.sp,
                                fontWeight = if (on) FontWeight.Bold else FontWeight.Medium,
                                color = if (on) primary else MaterialTheme.colorScheme.onSurface,
                            )
                            if (on) {
                                Spacer(Modifier.width(8.dp))
                                Icon(Icons.Rounded.Check, contentDescription = null, tint = primary, modifier = Modifier.size(20.dp))
                            }
                        }
                    }
                }
            }
        }
    }
}
