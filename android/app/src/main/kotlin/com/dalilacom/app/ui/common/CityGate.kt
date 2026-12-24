package com.dalilacom.app.ui.common

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Check
import androidx.compose.material.icons.rounded.KeyboardArrowDown
import androidx.compose.material.icons.rounded.LocationOn
import androidx.compose.material.icons.rounded.Place
import androidx.compose.material.icons.rounded.Public
import androidx.compose.material.icons.rounded.Search
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.Surface
import androidx.compose.ui.Alignment
import androidx.compose.ui.draw.clip
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.DpOffset
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.platform.LocalContext
import com.dalilacom.app.ui.discover.LocationHelper
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import com.dalilacom.app.R
import com.dalilacom.app.data.AppContainer
import com.dalilacom.app.data.network.CityGateRequest
import com.dalilacom.app.data.network.GeoUnitDto
import com.dalilacom.app.data.network.PlaceDto
import com.dalilacom.app.data.network.ViewerCountry
import com.dalilacom.app.ui.i18n.AppStrings
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

/**
 * The person's country and city, asked once: the first time the app is used, or the first sign-in. The place is guessed from the
 * connection (one tap to confirm); otherwise they pick any country of the world and search their city. Without it area announcements
 * cannot reach them. A signed-in person's city lives on the account (a choice made before signing in is copied there); a visitor's stays on the phone.
 */
@Composable
fun CityGate(container: AppContainer, signedInKey: Boolean, enabled: Boolean = true, onCityChosen: () -> Unit = {}) {
    val scope = rememberCoroutineScope()
    var countries by remember { mutableStateOf<List<GeoUnitDto>>(emptyList()) }
    var country by remember { mutableStateOf<GeoUnitDto?>(null) }
    var detected by remember { mutableStateOf<PlaceDto?>(null) }
    var searching by remember { mutableStateOf(false) }
    var searched by remember { mutableStateOf(false) }
    var query by remember { mutableStateOf("") }
    var results by remember { mutableStateOf<List<PlaceDto>>(emptyList()) }
    var open by remember { mutableStateOf(false) }
    var menu by remember { mutableStateOf(false) }
    var busy by remember { mutableStateOf(false) }
    var failed by remember { mutableStateOf(false) }
    val again = CityGateRequest.count
    val context = LocalContext.current
    var gpsFailed by remember { mutableStateOf(false) }
    val permTick = LocationAsk.tick // the position is asked on launch (LocationPermissionOnLaunch); its answer makes a better guess

    LaunchedEffect(signedInKey, again, permTick, enabled) {
        if (!enabled) return@LaunchedEffect // the landing story shows first; the gate arms when content is asked for
        val store = container.sessionStore
        val mine = store.getCityId()
        var profileCountry: String? = null
        if (again == 0) { // the question again (from the account screen) skips the "already answered" checks
            if (container.authRepository.hasStoredSession()) {
                val p = container.accountRepository.profile()
                if (p?.cityId != null) {
                    if (mine != p.cityId) store.saveCity(p.cityId, p.countryCode.orEmpty())
                    onCityChosen()
                    return@LaunchedEffect
                }
                if (mine != null) {
                    container.accountRepository.update(countryCode = store.getCityCountry(), cityId = mine)
                    onCityChosen()
                    return@LaunchedEffect
                }
                profileCountry = p?.countryCode
            } else if (mine != null) {
                onCityChosen()
                return@LaunchedEffect
            }
            // Owner decision 2026-12-21: no content before the city is chosen. The gate is
            // mandatory on first use (no Later); a saved city enters directly.
        }
        val list = container.accountRepository.countries()
        if (list.isEmpty()) return@LaunchedEffect
        // the phone's own position is the default guess; the connection is the fallback
        val pos = LocationHelper.current(context)
        val guess = (pos?.let { container.accountRepository.detectPlace(it.first, it.second) }?.takeIf { it.city != null }) ?: container.accountRepository.detectPlace()
        val code = profileCountry ?: "SY" // Syria is the default country; the guess only confirms a Syrian city
        val c = list.firstOrNull { it.isoCode2 == code } ?: list.firstOrNull { it.isoCode2 == "SY" } ?: list.first() // Syria first when nothing is detected
        countries = list.sortedBy { if (AppStrings.language == "ar") (it.nameArabic ?: it.name) else (it.nameEnglish ?: it.name) }
        country = c
        detected = guess?.city?.takeIf { it.country == c.isoCode2 }
        query = if (detected == null && c.isoCode2 == "SY") AppStrings.get(com.dalilacom.app.R.string.city_suggest) else ""; results = emptyList(); searched = false; failed = false // Aleppo suggested, never forced
        if (LocationAsk.asking) return@LaunchedEffect // the location question is open: this window would cover it; its answer runs this again
        open = true
    }

    // search while typing (a short pause first, so a word being typed is not asked letter by letter)
    LaunchedEffect(query, country?.isoCode2) {
        val iso = country?.isoCode2 ?: return@LaunchedEffect
        if (query.trim().length < 2) { results = emptyList(); searched = false; searching = false; return@LaunchedEffect }
        delay(450)
        searching = true
        results = container.accountRepository.searchCities(iso, query.trim())
        searching = false
        searched = true
    }

    if (!open) return
    fun name(u: GeoUnitDto) = if (AppStrings.language == "ar") (u.nameArabic ?: u.name) else (u.nameEnglish ?: u.name)

    fun pick(place: PlaceDto) {
        busy = true; failed = false
        scope.launch {
            val picked = container.accountRepository.pickCity(place.token)
            if (picked == null) { busy = false; failed = true; return@launch }
            val code = picked.country.isoCode2.orEmpty()
            val saved = if (container.authRepository.hasStoredSession()) container.accountRepository.update(countryCode = code, cityId = picked.city.id).isSuccess else true
            busy = false
            if (saved) {
                container.sessionStore.saveCity(picked.city.id, code)
                ViewerCountry.code = code.takeIf { it.length == 2 } // the shops and the money follow the chosen country
                open = false
                onCityChosen()
            } else failed = true
        }
    }

    val askGps = rememberLocationPermission(
        onGranted = {
            scope.launch {
                busy = true; gpsFailed = false
                val pos = LocationHelper.current(context)
                val place = pos?.let { container.accountRepository.detectPlace(it.first, it.second)?.city }
                busy = false
                if (place != null) pick(place) else gpsFailed = true
            }
        },
        onDenied = { gpsFailed = true },
    )
    val guess = detected
    Dialog(onDismissRequest = {}, properties = DialogProperties(usePlatformDefaultWidth = false, dismissOnClickOutside = false)) {
        Surface(
            color = MaterialTheme.colorScheme.background,
            modifier = Modifier.fillMaxSize(),
        ) {
            Column(
                Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(horizontal = 22.dp, vertical = 24.dp),
                horizontalAlignment = Alignment.CenterHorizontally,
            ) {
                // the head: a soft round mark, the title and one short line, all centred
                Box(
                    Modifier.size(56.dp).clip(CircleShape).background(MaterialTheme.colorScheme.primary.copy(alpha = 0.12f)),
                    contentAlignment = Alignment.Center,
                ) { Icon(Icons.Rounded.LocationOn, contentDescription = null, tint = MaterialTheme.colorScheme.primary, modifier = Modifier.size(30.dp)) }
                Spacer(Modifier.height(14.dp))
                Text(stringResource(R.string.city_title), style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Bold, textAlign = TextAlign.Center)
                Spacer(Modifier.height(6.dp))
                Text(
                    stringResource(R.string.city_sub), style = MaterialTheme.typography.bodyMedium, textAlign = TextAlign.Center,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
                Spacer(Modifier.height(18.dp))
                LanguageChips(fill = true, modifier = Modifier.fillMaxWidth())
                Spacer(Modifier.height(18.dp))
                if (guess != null) {
                    // the guessed place in its own soft card: the question small, the place big
                    Surface(
                        shape = RoundedCornerShape(18.dp),
                        color = MaterialTheme.colorScheme.primary.copy(alpha = 0.07f),
                        border = BorderStroke(1.dp, MaterialTheme.colorScheme.primary.copy(alpha = 0.22f)),
                        modifier = Modifier.fillMaxWidth(),
                    ) {
                        Row(Modifier.padding(horizontal = 16.dp, vertical = 14.dp), verticalAlignment = Alignment.CenterVertically) {
                            Icon(Icons.Rounded.Place, contentDescription = null, tint = MaterialTheme.colorScheme.primary, modifier = Modifier.size(26.dp))
                            Spacer(Modifier.width(12.dp))
                            Column(Modifier.weight(1f)) {
                                Text(stringResource(R.string.city_here), style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.onSurfaceVariant)
                                Spacer(Modifier.height(2.dp))
                                Text(guess.name, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
                                country?.let { Text(name(it), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant) }
                            }
                        }
                    }
                    Spacer(Modifier.height(18.dp))
                    AppButton(onClick = { pick(guess) }, enabled = !busy, modifier = Modifier.fillMaxWidth().height(50.dp)) { Text(stringResource(R.string.city_yes), fontWeight = FontWeight.SemiBold) }
                    Spacer(Modifier.height(10.dp))
                    AppOutlinedButton(
                        onClick = { detected = null }, modifier = Modifier.fillMaxWidth().height(50.dp),
                        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
                        colors = ButtonDefaults.outlinedButtonColors(contentColor = MaterialTheme.colorScheme.onSurface),
                    ) { Text(stringResource(R.string.city_change)) }
                } else {
                    Text(
                        stringResource(R.string.city_country), style = MaterialTheme.typography.labelLarge,
                        color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.fillMaxWidth().padding(bottom = 6.dp),
                    )
                    Box(Modifier.fillMaxWidth()) {
                        Surface(
                            onClick = { menu = true },
                            shape = RoundedCornerShape(14.dp),
                            color = MaterialTheme.colorScheme.surface,
                            border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
                            modifier = Modifier.fillMaxWidth().height(50.dp),
                        ) {
                            Row(Modifier.padding(horizontal = 14.dp), verticalAlignment = Alignment.CenterVertically) {
                                Icon(Icons.Rounded.Public, contentDescription = null, tint = MaterialTheme.colorScheme.primary, modifier = Modifier.size(20.dp))
                                Spacer(Modifier.width(10.dp))
                                Text(country?.let { name(it) } ?: "", fontWeight = FontWeight.SemiBold, modifier = Modifier.weight(1f))
                                Icon(Icons.Rounded.KeyboardArrowDown, contentDescription = null, tint = MaterialTheme.colorScheme.onSurfaceVariant)
                            }
                        }
                        MaterialTheme(shapes = MaterialTheme.shapes.copy(extraSmall = RoundedCornerShape(18.dp))) {
                            DropdownMenu(
                                expanded = menu, onDismissRequest = { menu = false }, offset = DpOffset(0.dp, 6.dp),
                                modifier = Modifier.heightIn(max = 360.dp).background(MaterialTheme.colorScheme.surface),
                            ) {
                                countries.forEach { c ->
                                    val chosen = c.isoCode2 == country?.isoCode2
                                    DropdownMenuItem(
                                        text = { Text(name(c), fontWeight = if (chosen) FontWeight.Bold else FontWeight.Normal, color = if (chosen) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.onSurface) },
                                        trailingIcon = if (chosen) ({ Icon(Icons.Rounded.Check, contentDescription = null, tint = MaterialTheme.colorScheme.primary) }) else null,
                                        onClick = { country = c; query = ""; menu = false },
                                    )
                                }
                            }
                        }
                    }
                    Spacer(Modifier.height(12.dp))
                    OutlinedTextField(
                        value = query,
                        onValueChange = { query = it },
                        placeholder = { Text(stringResource(R.string.city_search)) },
                        leadingIcon = { Icon(Icons.Rounded.Search, contentDescription = null) },
                        singleLine = true,
                        shape = RoundedCornerShape(14.dp),
                        modifier = Modifier.fillMaxWidth(),
                    )
                    Column(Modifier.fillMaxWidth().heightIn(max = 240.dp).verticalScroll(rememberScrollState())) {
                        if (searching) Text(stringResource(R.string.city_searching), style = MaterialTheme.typography.bodySmall, modifier = Modifier.padding(top = 10.dp))
                        else if (results.isNotEmpty()) results.forEach { r ->
                            Row(
                                Modifier.fillMaxWidth().padding(top = 8.dp).clip(RoundedCornerShape(14.dp))
                                    .background(MaterialTheme.colorScheme.surfaceVariant.copy(alpha = 0.5f))
                                    .clickable(enabled = !busy) { pick(r) }
                                    .padding(horizontal = 14.dp, vertical = 12.dp),
                                verticalAlignment = Alignment.CenterVertically,
                            ) {
                                Icon(Icons.Rounded.Place, contentDescription = null, tint = MaterialTheme.colorScheme.primary, modifier = Modifier.size(20.dp))
                                Spacer(Modifier.width(10.dp))
                                Column(Modifier.weight(1f)) {
                                    Text(r.name, fontWeight = FontWeight.SemiBold)
                                    r.detail?.let { Text(it, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant) }
                                }
                            }
                        } else if (searched) Text(stringResource(R.string.city_none), style = MaterialTheme.typography.bodySmall, modifier = Modifier.padding(top = 10.dp))
                    }
                }
                Spacer(Modifier.height(14.dp))
                AppOutlinedButton(onClick = { askGps() }, enabled = !busy, modifier = Modifier.fillMaxWidth().height(50.dp)) {
                    Icon(Icons.Rounded.LocationOn, contentDescription = null, tint = MaterialTheme.colorScheme.primary, modifier = Modifier.size(20.dp))
                    Spacer(Modifier.width(8.dp))
                    Text(stringResource(R.string.city_use_gps), fontWeight = FontWeight.SemiBold)
                }
                if (gpsFailed) Text(
                    stringResource(R.string.city_gps_failed), color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodySmall,
                    textAlign = TextAlign.Center, modifier = Modifier.padding(top = 10.dp),
                )
                if (failed) Text(
                    stringResource(R.string.city_failed), color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodySmall,
                    textAlign = TextAlign.Center, modifier = Modifier.padding(top = 10.dp),
                )
                if (again > 0) {
                    Spacer(Modifier.height(8.dp))
                    AppTextButton(onClick = { open = false }) {
                        Text(stringResource(R.string.city_later), color = MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                }
            }
        }
    }
}
