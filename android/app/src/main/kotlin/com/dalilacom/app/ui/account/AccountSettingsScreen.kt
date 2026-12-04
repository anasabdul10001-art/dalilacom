package com.dalilacom.app.ui.account

import com.dalilacom.app.ui.common.AppButton
import com.dalilacom.app.ui.common.AppOutlinedButton
import com.dalilacom.app.ui.common.AppTextButton
import com.dalilacom.app.ui.common.Hint

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Button
import androidx.compose.material3.Checkbox
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.FilterChip
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.size
import androidx.compose.material.icons.rounded.CheckCircle
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import androidx.lifecycle.viewmodel.compose.viewModel
import com.dalilacom.app.R
import com.dalilacom.app.data.network.AddressDto
import com.dalilacom.app.data.network.AddressRequest
import com.dalilacom.app.data.network.GeoUnitDto
import com.dalilacom.app.data.network.ProfileDto
import com.dalilacom.app.data.repository.AccountRepository
import com.dalilacom.app.ui.ViewModelFactory
import com.dalilacom.app.ui.common.PlaceDropdown
import com.dalilacom.app.ui.common.title
import com.dalilacom.app.ui.i18n.AppStrings
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

data class AddressForm(
    val label: String = "HOME",
    val country: GeoUnitDto? = null,
    val regions: List<GeoUnitDto> = emptyList(),
    val cities: List<GeoUnitDto> = emptyList(),
    val areas: List<GeoUnitDto> = emptyList(),
    val regionId: String? = null,
    val cityId: String? = null,
    val areaId: String? = null,
    val street: String = "",
    val building: String = "",
    val postal: String = "",
    val isDefault: Boolean = false,
)

data class AccountUiState(
    val isLoading: Boolean = true,
    val profile: ProfileDto? = null,
    val emailDelivery: Boolean = false,
    val countries: List<GeoUnitDto> = emptyList(),
    val profileRegions: List<GeoUnitDto> = emptyList(),
    val profileRegionId: String? = null,
    val profileCities: List<GeoUnitDto> = emptyList(),
    /** Every city of the country, kept so the governorate of the saved city can be found and the list narrowed without another request. */
    val allProfileCities: List<GeoUnitDto> = emptyList(),
    val addresses: List<AddressDto> = emptyList(),
    val form: AddressForm? = null,
    val info: String? = null,
    val error: String? = null,
)

class AccountSettingsViewModel(private val repository: AccountRepository) : ViewModel() {
    private val _uiState = MutableStateFlow(AccountUiState())
    val uiState: StateFlow<AccountUiState> = _uiState.asStateFlow()

    init {
        viewModelScope.launch {
            val profile = repository.profile()
            val countries = repository.countries()
            _uiState.update { it.copy(isLoading = false, profile = profile, countries = countries, addresses = repository.addresses(), emailDelivery = repository.emailDelivery()) }
            profile?.countryCode?.let { code -> loadProfileCities(code) }
        }
    }

    private fun done(message: String?, error: String? = null) = _uiState.update { it.copy(info = message, error = error) }

    /** The governorates of the country first; the cities of the saved city's governorate (all of them for a country without governorates). */
    private suspend fun loadProfileCities(isoCode: String?) {
        val country = _uiState.value.countries.firstOrNull { it.isoCode2 == isoCode }
        _uiState.update { it.copy(profileRegions = emptyList(), profileRegionId = null, profileCities = emptyList(), allProfileCities = emptyList()) }
        if (country == null) return
        val regions = repository.units(countryId = country.id, level = "REGION")
        val cities = repository.units(countryId = country.id, level = "CITY")
        val savedCity = cities.firstOrNull { it.id == _uiState.value.profile?.cityId }
        val regionId = if (regions.isEmpty()) null else savedCity?.parentId
        _uiState.update {
            it.copy(
                profileRegions = regions,
                profileRegionId = regionId,
                allProfileCities = cities,
                profileCities = if (regions.isEmpty()) cities else cities.filter { c -> c.parentId == regionId },
            )
        }
    }

    fun pickProfileRegion(id: String) = _uiState.update { st ->
        st.copy(profileRegionId = id, profile = st.profile?.copy(cityId = null), profileCities = st.allProfileCities.filter { it.parentId == id })
    }

    fun changeEmail(newEmail: String, password: String) = viewModelScope.launch {
        if (newEmail.isBlank()) return@launch done(null, AppStrings.get(R.string.account_email_enter))
        repository.changeEmail(newEmail, password)
            .onSuccess { message -> done(message) }
            .onFailure { e -> done(null, e.message) }
    }

    fun savePhone(phone: String) = viewModelScope.launch {
        repository.update(phone = phone.trim())
            .onSuccess { p -> _uiState.update { it.copy(profile = p) }; done(AppStrings.get(R.string.account_saved)) }
            .onFailure { e -> done(null, e.message) }
    }

    fun pickProfileCountry(isoCode: String?) = viewModelScope.launch {
        _uiState.update { it.copy(profile = it.profile?.copy(countryCode = isoCode, cityId = null)) }
        loadProfileCities(isoCode)
    }

    fun pickProfileCity(id: String?) = _uiState.update { it.copy(profile = it.profile?.copy(cityId = id)) }

    fun saveLocation(vat: String) = viewModelScope.launch {
        val p = _uiState.value.profile ?: return@launch
        repository.update(countryCode = p.countryCode, cityId = p.cityId, vatNumber = vat.trim())
            .onSuccess { updated -> _uiState.update { it.copy(profile = updated) }; done(AppStrings.get(R.string.account_saved)) }
            .onFailure { e -> done(null, e.message) }
    }

    fun changePassword(current: String, new: String, again: String) = viewModelScope.launch {
        when {
            current.isBlank() || new.isBlank() -> done(null, AppStrings.get(R.string.account_pw_enter_both))
            new.length < 8 -> done(null, AppStrings.get(R.string.account_pw_short))
            new != again -> done(null, AppStrings.get(R.string.account_pw_mismatch))
            else -> repository.changePassword(current, new)
                .onSuccess { done(AppStrings.get(R.string.account_pw_changed)) }
                .onFailure { e -> done(null, e.message) }
        }
    }

    /* ---- addresses ---- */

    fun newAddress() = _uiState.update { it.copy(form = AddressForm(isDefault = it.addresses.isEmpty()), info = null, error = null) }
    fun cancelAddress() = _uiState.update { it.copy(form = null) }
    fun editForm(change: (AddressForm) -> AddressForm) = _uiState.update { it.copy(form = it.form?.let(change)) }

    fun pickAddressCountry(country: GeoUnitDto) = viewModelScope.launch {
        val regions = repository.units(countryId = country.id, level = "REGION")
        editForm { it.copy(country = country, regions = regions, cities = emptyList(), areas = emptyList(), regionId = null, cityId = null, areaId = null) }
    }

    fun pickAddressRegion(id: String) = viewModelScope.launch {
        val cities = repository.units(parentId = id)
        editForm { it.copy(regionId = id, cities = cities, areas = emptyList(), cityId = null, areaId = null) }
    }

    fun pickAddressCity(id: String) = viewModelScope.launch {
        val areas = repository.units(parentId = id)
        editForm { it.copy(cityId = id, areas = areas, areaId = null) }
    }

    fun saveAddress() = viewModelScope.launch {
        val f = _uiState.value.form ?: return@launch
        val country = f.country ?: return@launch done(null, AppStrings.get(R.string.account_choose_country))
        repository.addAddress(
            AddressRequest(
                countryId = country.id,
                regionId = f.regionId,
                cityId = f.cityId,
                areaId = f.areaId,
                street = f.street.trim().ifBlank { null },
                buildingNumber = f.building.trim().ifBlank { null },
                postalCode = f.postal.trim().ifBlank { null },
                label = f.label,
                isDefault = f.isDefault,
            ),
        )
            .onSuccess { _uiState.update { it.copy(form = null, addresses = emptyList()) }; refreshAddresses(AppStrings.get(R.string.account_address_saved)) }
            .onFailure { e -> done(null, e.message) }
    }

    fun makeDefault(id: String) = viewModelScope.launch {
        repository.makeDefault(id).onSuccess { refreshAddresses(AppStrings.get(R.string.account_saved)) }.onFailure { e -> done(null, e.message) }
    }

    fun deleteAddress(id: String) = viewModelScope.launch {
        repository.deleteAddress(id).onSuccess { refreshAddresses(AppStrings.get(R.string.account_deleted)) }.onFailure { e -> done(null, e.message) }
    }

    private suspend fun refreshAddresses(message: String) {
        _uiState.update { it.copy(addresses = emptyList()) }
        val list = repository.addresses()
        _uiState.update { it.copy(addresses = list, info = message, error = null) }
    }
}

@Composable
private fun SectionCard(title: String, content: @Composable () -> Unit) {
    Surface(shape = RoundedCornerShape(18.dp), border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant), modifier = Modifier.fillMaxWidth()) {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Text(title, style = MaterialTheme.typography.titleMedium)
            content()
        }
    }
}

@Composable
fun AccountSettingsScreen(factory: ViewModelFactory, onBack: () -> Unit, isDark: Boolean = false, onToggleTheme: () -> Unit = {}, onSetLanguage: (String) -> Unit = {}, isShop: Boolean = false, tipsOn: Boolean = true, onToggleTips: (Boolean) -> Unit = {}) {
    val viewModel: AccountSettingsViewModel = viewModel(factory = factory)
    val state by viewModel.uiState.collectAsState()
    val profile = state.profile

    Column(Modifier.fillMaxSize()) {
        Row(Modifier.fillMaxWidth().padding(horizontal = 8.dp), verticalAlignment = Alignment.CenterVertically) {
            AppTextButton(onClick = onBack) { Text(AppStrings.get(R.string.back)) }
            Text(AppStrings.get(R.string.account_title), style = MaterialTheme.typography.titleLarge, color = MaterialTheme.colorScheme.primary)
        }
        if (state.isLoading || profile == null) {
            Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) { CircularProgressIndicator() }
            return@Column
        }
        var phone by remember(profile.phone) { mutableStateOf(profile.phone.orEmpty()) }
        var vat by remember(profile.vatNumber) { mutableStateOf(profile.vatNumber.orEmpty()) }
        var newEmail by remember { mutableStateOf("") }
        var emailPw by remember { mutableStateOf("") }
        var pwOld by remember { mutableStateOf("") }
        var pwNew by remember { mutableStateOf("") }
        var pwAgain by remember { mutableStateOf("") }

        LazyColumn(contentPadding = androidx.compose.foundation.layout.PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            item {
                state.info?.let { Text(it, color = MaterialTheme.colorScheme.primary) }
                state.error?.let { Text(it, color = MaterialTheme.colorScheme.error) }
            }
            item {
                SectionCard(stringResource(R.string.account_look)) {
                    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                        Text(stringResource(R.string.account_dark), modifier = Modifier.weight(1f))
                        androidx.compose.material3.Switch(checked = isDark, onCheckedChange = { onToggleTheme() }, colors = androidx.compose.material3.SwitchDefaults.colors(checkedThumbColor = androidx.compose.ui.graphics.Color.White))
                    }
                    Spacer(Modifier.height(8.dp))
                    Text(stringResource(R.string.account_language), style = MaterialTheme.typography.labelLarge)
                    // one dropdown, the same one the sign-in page and the city question use
                    Spacer(Modifier.height(6.dp))
                    com.dalilacom.app.ui.common.LanguageChips(fill = true)
                    if (isShop) {
                        Spacer(Modifier.height(8.dp))
                        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                            Text(stringResource(R.string.account_fab_tips), modifier = Modifier.weight(1f))
                            androidx.compose.material3.Switch(checked = tipsOn, onCheckedChange = { onToggleTips(it) }, colors = androidx.compose.material3.SwitchDefaults.colors(checkedThumbColor = androidx.compose.ui.graphics.Color.White))
                        }
                    }
                }
            }
            item {
                SectionCard(AppStrings.get(R.string.account_email)) {
                    Text(profile.email, style = MaterialTheme.typography.bodyLarge)
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        if (profile.emailVerified) {
                            androidx.compose.material3.Icon(androidx.compose.material.icons.Icons.Rounded.CheckCircle, contentDescription = null, tint = androidx.compose.ui.graphics.Color(0xFF2E7D32), modifier = Modifier.size(16.dp))
                            Spacer(Modifier.width(6.dp))
                        }
                        Text(
                            AppStrings.get(if (profile.emailVerified) R.string.account_email_verified else R.string.account_email_unverified),
                            style = MaterialTheme.typography.bodySmall,
                            color = if (profile.emailVerified) androidx.compose.ui.graphics.Color(0xFF2E7D32) else MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                    }
                    if (state.emailDelivery) {
                        OutlinedTextField(newEmail, { newEmail = it }, label = { Text(AppStrings.get(R.string.account_new_email)) }, singleLine = true, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Email), modifier = Modifier.fillMaxWidth(), placeholder = { Hint(stringResource(R.string.ph_email)) })
                        com.dalilacom.app.ui.common.PasswordField(emailPw, { emailPw = it }, label = { Text(AppStrings.get(R.string.account_email_pw)) }, modifier = Modifier.fillMaxWidth())
                        Text(AppStrings.get(R.string.account_email_hint), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        AppButton(onClick = { viewModel.changeEmail(newEmail, emailPw); emailPw = "" }, modifier = Modifier.fillMaxWidth().height(50.dp)) { Text(AppStrings.get(R.string.account_email_change)) }
                    } else {
                        Text(AppStrings.get(R.string.account_email_unavailable), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                }
            }
            item {
                SectionCard(AppStrings.get(R.string.account_password)) {
                    com.dalilacom.app.ui.common.PasswordField(pwOld, { pwOld = it }, label = { Text(AppStrings.get(R.string.account_pw_current)) }, modifier = Modifier.fillMaxWidth())
                    com.dalilacom.app.ui.common.PasswordField(pwNew, { pwNew = it }, label = { Text(AppStrings.get(R.string.account_pw_new)) }, modifier = Modifier.fillMaxWidth())
                    com.dalilacom.app.ui.common.PasswordField(pwAgain, { pwAgain = it }, label = { Text(AppStrings.get(R.string.account_pw_again)) }, modifier = Modifier.fillMaxWidth())
                    AppButton(onClick = { viewModel.changePassword(pwOld, pwNew, pwAgain); pwOld = ""; pwNew = ""; pwAgain = "" }, modifier = Modifier.fillMaxWidth().height(50.dp)) { Text(AppStrings.get(R.string.account_pw_change)) }
                }
            }
            item {
                SectionCard(AppStrings.get(R.string.account_phone)) {
                    OutlinedTextField(phone, { phone = it }, singleLine = true, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Phone), modifier = Modifier.fillMaxWidth(), placeholder = { Hint(stringResource(R.string.ph_phone)) })
                    AppButton(onClick = { viewModel.savePhone(phone) }, modifier = Modifier.fillMaxWidth().height(50.dp)) { Text(AppStrings.get(R.string.account_save)) }
                }
            }
            item {
                SectionCard(AppStrings.get(R.string.account_place)) {
                    Text(AppStrings.get(R.string.account_place_hint), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    val countryId = state.countries.firstOrNull { it.isoCode2 == profile.countryCode }?.id
                    PlaceDropdown(AppStrings.get(R.string.account_country), state.countries, countryId) { viewModel.pickProfileCountry(it.isoCode2) }
                    if (state.profileRegions.isNotEmpty()) PlaceDropdown(AppStrings.get(R.string.account_region), state.profileRegions, state.profileRegionId) { viewModel.pickProfileRegion(it.id) }
                    PlaceDropdown(AppStrings.get(R.string.account_city), state.profileCities, profile.cityId) { viewModel.pickProfileCity(it.id) }
                    AppOutlinedButton(onClick = { com.dalilacom.app.data.network.CityGateRequest.ask() }, modifier = Modifier.fillMaxWidth().height(50.dp)) { Text(AppStrings.get(R.string.city_search)) }
                    OutlinedTextField(vat, { vat = it }, label = { Text(AppStrings.get(R.string.account_vat)) }, singleLine = true, modifier = Modifier.fillMaxWidth(), placeholder = { Hint(stringResource(R.string.ph_vat)) })
                    AppButton(onClick = { viewModel.saveLocation(vat) }, modifier = Modifier.fillMaxWidth().height(50.dp)) { Text(AppStrings.get(R.string.account_save)) }
                }
            }
            item {
                SectionCard(AppStrings.get(R.string.account_addresses)) {
                    if (state.addresses.isEmpty()) Text(AppStrings.get(R.string.account_no_addresses), color = MaterialTheme.colorScheme.onSurfaceVariant)
                    state.addresses.forEach { address ->
                        Column(Modifier.fillMaxWidth().padding(vertical = 4.dp)) {
                            Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                                Text(
                                    AppStrings.get(when (address.label) { "HOME" -> R.string.account_label_home; "WORK" -> R.string.account_label_work; else -> R.string.account_label_other }),
                                    style = MaterialTheme.typography.titleSmall,
                                )
                                if (address.isDefault) Text(AppStrings.get(R.string.account_default), color = MaterialTheme.colorScheme.primary, style = MaterialTheme.typography.labelMedium)
                            }
                            val line = listOfNotNull(address.street, address.buildingNumber, address.area?.title(), address.city?.title(), address.region?.title(), address.country.title()).joinToString(", ")
                            Text(line, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                if (!address.isDefault) AppTextButton(onClick = { viewModel.makeDefault(address.id) }) { Text(AppStrings.get(R.string.account_make_default)) }
                                AppTextButton(onClick = { viewModel.deleteAddress(address.id) }) { Text(AppStrings.get(R.string.account_delete), color = MaterialTheme.colorScheme.error) }
                            }
                        }
                    }
                    val form = state.form
                    if (form == null) {
                        AppButton(onClick = viewModel::newAddress, modifier = Modifier.fillMaxWidth().height(50.dp)) { Text(AppStrings.get(R.string.account_add_address)) }
                    } else {
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            listOf("HOME" to R.string.account_label_home, "WORK" to R.string.account_label_work, "OTHER" to R.string.account_label_other).forEach { (key, label) ->
                                FilterChip(selected = form.label == key, onClick = { viewModel.editForm { it.copy(label = key) } }, label = { Text(AppStrings.get(label)) })
                            }
                        }
                        PlaceDropdown(AppStrings.get(R.string.account_country), state.countries, form.country?.id) { viewModel.pickAddressCountry(it) }
                        if (form.regions.isNotEmpty()) PlaceDropdown(AppStrings.get(R.string.account_region), form.regions, form.regionId) { viewModel.pickAddressRegion(it.id) }
                        if (form.cities.isNotEmpty()) PlaceDropdown(AppStrings.get(R.string.account_city), form.cities, form.cityId) { viewModel.pickAddressCity(it.id) }
                        if (form.areas.isNotEmpty()) PlaceDropdown(AppStrings.get(R.string.account_area), form.areas, form.areaId) { unit -> viewModel.editForm { it.copy(areaId = unit.id) } }
                        OutlinedTextField(form.street, { v -> viewModel.editForm { it.copy(street = v) } }, label = { Text(AppStrings.get(R.string.account_street)) }, singleLine = true, modifier = Modifier.fillMaxWidth(), placeholder = { Hint(stringResource(R.string.ph_street)) })
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            OutlinedTextField(form.building, { v -> viewModel.editForm { it.copy(building = v) } }, label = { Text(AppStrings.get(R.string.account_building)) }, singleLine = true, modifier = Modifier.weight(1f), placeholder = { Hint(stringResource(R.string.ph_building)) })
                            OutlinedTextField(form.postal, { v -> viewModel.editForm { it.copy(postal = v) } }, label = { Text(AppStrings.get(R.string.account_postal)) }, singleLine = true, modifier = Modifier.weight(1f), placeholder = { Hint(stringResource(R.string.ph_postal)) })
                        }
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Checkbox(checked = form.isDefault, onCheckedChange = { c -> viewModel.editForm { it.copy(isDefault = c) } })
                            Text(AppStrings.get(R.string.account_make_primary))
                        }
                        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                            AppButton(onClick = viewModel::saveAddress, modifier = Modifier.weight(1f).height(50.dp)) { Text(AppStrings.get(R.string.account_save_address)) }
                            AppOutlinedButton(onClick = viewModel::cancelAddress, modifier = Modifier.weight(1f).height(50.dp)) { Text(AppStrings.get(R.string.account_cancel)) }
                        }
                    }
                }
            }
            item { Spacer(Modifier.height(24.dp)) }
        }
    }
}
