package com.dalilacom.app.ui.merchant

import com.dalilacom.app.ui.common.AppButton
import com.dalilacom.app.ui.common.AppTextButton
import com.dalilacom.app.ui.common.Hint

import com.dalilacom.app.R
import com.dalilacom.app.ui.i18n.AppStrings
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.FilterChip
import androidx.compose.material3.MaterialTheme
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.LocalTextStyle
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextDirection
import androidx.compose.ui.unit.dp
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import androidx.lifecycle.viewmodel.compose.viewModel
import com.dalilacom.app.data.network.UpdateMerchantRequest
import com.dalilacom.app.data.repository.DiscoverRepository
import com.dalilacom.app.data.repository.MerchantRepository
import com.dalilacom.app.ui.ViewModelFactory
import com.dalilacom.app.data.network.CategoryDto
import androidx.compose.ui.res.stringResource
import com.dalilacom.app.ui.common.ProfessionPicker
import com.dalilacom.app.ui.common.isOnlineCategory
import com.dalilacom.app.data.network.CategorySuggestionDto
import com.dalilacom.app.ui.common.LocationPicker
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

data class MerchantProfileUiState(
    val isLoading: Boolean = true,
    val isSaving: Boolean = false,
    val categories: List<CategoryDto> = emptyList(),
    val businessName: String = "",
    val categoryId: String? = null,
    val address: String = "",
    val phone: String = "",
    val whatsapp: String = "",
    val social: Map<String, String> = emptyMap(),
    val location: Pair<Double, Double>? = null,
    val suggestion: String = "",
    val categorySuggestion: CategorySuggestionDto? = null,
    val message: String? = null,
    val isError: Boolean = false,
)

class MerchantProfileViewModel(
    private val merchants: MerchantRepository,
    private val discover: DiscoverRepository,
) : ViewModel() {
    private val _uiState = MutableStateFlow(MerchantProfileUiState())
    val uiState: StateFlow<MerchantProfileUiState> = _uiState.asStateFlow()

    init {
        viewModelScope.launch {
            val categories = discover.getCategories()
            val me = merchants.getMerchantMe()
            _uiState.value = MerchantProfileUiState(
                isLoading = false,
                categories = categories,
                businessName = me?.businessName.orEmpty(),
                categoryId = me?.categoryId,
                address = me?.address.orEmpty(),
                phone = me?.phone.orEmpty(),
                whatsapp = me?.whatsapp.orEmpty(),
                social = me?.socialLinks.orEmpty(),
                location = if (me?.latitude != null && me.longitude != null) me.latitude to me.longitude else null,
                categorySuggestion = me?.categorySuggestion,
            )
        }
    }

    fun onName(value: String) = _uiState.update { it.copy(businessName = value, message = null) }
    suspend fun searchCategories(query: String) = discover.searchCategories(query)
    fun onSuggestion(value: String) = _uiState.update { it.copy(suggestion = value, message = null) }

    fun sendSuggestion() {
        val name = _uiState.value.suggestion.trim()
        if (name.length < 2) return
        viewModelScope.launch {
            val result = merchants.suggestCategory(name)
            val fresh = if (result.isSuccess) merchants.getMerchantMe()?.categorySuggestion else null
            _uiState.update {
                it.copy(
                    isError = result.isFailure,
                    message = result.exceptionOrNull()?.message ?: AppStrings.get(R.string.cat_sug_sent),
                    suggestion = if (result.isSuccess) "" else it.suggestion,
                    categorySuggestion = fresh ?: it.categorySuggestion,
                )
            }
        }
    }

    fun onCategory(id: String?) = _uiState.update { it.copy(categoryId = id, message = null) }
    fun onAddress(value: String) = _uiState.update { it.copy(address = value, message = null) }
    fun onPhone(value: String) = _uiState.update { it.copy(phone = value, message = null) }
    fun onWhatsapp(value: String) = _uiState.update { it.copy(whatsapp = value, message = null) }
    fun onSocial(platform: String, value: String) = _uiState.update { it.copy(social = it.social + (platform to value), message = null) }
    private var autoAddress = ""
    fun onLocation(value: Pair<Double, Double>) {
        _uiState.update { it.copy(location = value, message = null) }
        // the pinned place in words replaces the address, whatever was typed
        viewModelScope.launch {
            val place = discover.addressFor(value.first, value.second)?.address ?: return@launch
            _uiState.update { autoAddress = place; it.copy(address = place) }
        }
    }

    fun save() {
        val s = _uiState.value
        if (s.businessName.trim().length < 2) {
            _uiState.update { it.copy(message = AppStrings.get(R.string.s_f835f24d), isError = true) }
            return
        }
        if (!isOnlineCategory(s.categories, s.categoryId) && s.location == null && s.address.isBlank()) {
            _uiState.update { it.copy(message = AppStrings.get(R.string.addr_need), isError = true) }
            return
        }
        viewModelScope.launch {
            _uiState.update { it.copy(isSaving = true, message = null) }
            val result = merchants.updateListing(
                UpdateMerchantRequest(
                    businessName = s.businessName.trim(),
                    categoryId = s.categoryId,
                    address = s.address.trim(),
                    phone = s.phone.trim(),
                    whatsapp = s.whatsapp.filter { it.isDigit() },
                    socialLinks = SHOP_SOCIAL.associate { it.key to s.social[it.key].orEmpty().trim() },
                    latitude = if (isOnlineCategory(s.categories, s.categoryId)) null else s.location?.first,
                    longitude = if (isOnlineCategory(s.categories, s.categoryId)) null else s.location?.second,
                ),
            )
            _uiState.update {
                it.copy(
                    isSaving = false,
                    isError = result.isFailure,
                    message = result.exceptionOrNull()?.message ?: AppStrings.get(R.string.s_997f9752),
                    // a user name comes back as the whole link
                    social = result.getOrNull()?.let { me -> me.socialLinks.orEmpty() } ?: it.social,
                )
            }
        }
    }
}

/** A merchant edits what customers see on the map and on the shop's page. */
@Composable
fun MerchantProfileScreen(factory: ViewModelFactory, onBack: () -> Unit) {
    val viewModel: MerchantProfileViewModel = viewModel(factory = factory)
    val state by viewModel.uiState.collectAsState()

    Column(Modifier.fillMaxSize()) {
        Row(Modifier.fillMaxWidth().padding(horizontal = 8.dp), verticalAlignment = Alignment.CenterVertically) {
            AppTextButton(onClick = onBack) { Text(AppStrings.get(R.string.s_69c86923)) }
            Text(AppStrings.get(R.string.s_e2e9f99a), style = MaterialTheme.typography.titleLarge, color = MaterialTheme.colorScheme.primary)
        }
        if (state.isLoading) {
            Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) { CircularProgressIndicator() }
            return@Column
        }
        Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp)) {
            Text(stringResource(R.string.mp_sec_name), style = MaterialTheme.typography.titleMedium, color = MaterialTheme.colorScheme.primary)
            Spacer(Modifier.height(6.dp))
            OutlinedTextField(
                value = state.businessName,
                onValueChange = viewModel::onName,
                label = { Text(AppStrings.get(R.string.s_59539fc9)) },
                modifier = Modifier.fillMaxWidth(),
            placeholder = { Hint(stringResource(R.string.ph_shop)) },
        )
            Spacer(Modifier.height(12.dp))
            Text(stringResource(R.string.mp_sec_profession), style = MaterialTheme.typography.titleMedium, color = MaterialTheme.colorScheme.primary)
            Spacer(Modifier.height(6.dp))
            state.categorySuggestion?.let {
                when (it.status) {
                    "PENDING" -> Text(stringResource(R.string.cat_sug_pending, it.name), color = MaterialTheme.colorScheme.primary, style = MaterialTheme.typography.bodyMedium)
                    "REJECTED" -> Text(stringResource(R.string.cat_sug_rejected, it.name) + (it.note?.takeIf { n -> n.isNotBlank() }?.let { n -> " — $n" } ?: ""), color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodyMedium)
                }
                Spacer(Modifier.height(8.dp))
            }
            ProfessionPicker(
                tree = state.categories, selectedId = state.categoryId, onSelect = viewModel::onCategory,
                search = viewModel::searchCategories, suggestion = state.suggestion, onSuggestion = viewModel::onSuggestion,
                onSendSuggestion = viewModel::sendSuggestion,
            )
            Spacer(Modifier.height(12.dp))
            Text(stringResource(R.string.mp_sec_contact), style = MaterialTheme.typography.titleMedium, color = MaterialTheme.colorScheme.primary)
            Spacer(Modifier.height(6.dp))
            OutlinedTextField(value = state.address, onValueChange = viewModel::onAddress, label = { Text(AppStrings.get(R.string.s_baffa49c)) }, placeholder = { Hint(stringResource(R.string.mp_address_ph)) }, modifier = Modifier.fillMaxWidth())
            Spacer(Modifier.height(16.dp))
            Text(stringResource(R.string.mp_sec_map), style = MaterialTheme.typography.titleMedium, color = MaterialTheme.colorScheme.primary)
            Spacer(Modifier.height(6.dp))
            if (isOnlineCategory(state.categories, state.categoryId)) {
                Text(stringResource(R.string.cat_online_note), style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.primary)
            } else {
                LocationPicker(value = state.location, onChange = viewModel::onLocation)
            }
            Spacer(Modifier.height(4.dp))
            Spacer(Modifier.height(12.dp))
            OutlinedTextField(value = state.phone, onValueChange = viewModel::onPhone, label = { Text(AppStrings.get(R.string.s_760c65a1)) }, modifier = Modifier.fillMaxWidth(), placeholder = { Hint(stringResource(R.string.ph_phone)) })
            Spacer(Modifier.height(12.dp))
            OutlinedTextField(
                value = state.whatsapp,
                onValueChange = viewModel::onWhatsapp,
                label = { Text(AppStrings.get(R.string.s_1bef7f7d)) },
                modifier = Modifier.fillMaxWidth(),
            placeholder = { Hint(stringResource(R.string.ph_whatsapp)) },
        )
            Spacer(Modifier.height(16.dp))
            Text(stringResource(R.string.mp_sec_social), style = MaterialTheme.typography.titleMedium, color = MaterialTheme.colorScheme.primary)
            Text(stringResource(R.string.mp_social_hint), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            SHOP_SOCIAL.forEach { platform ->
                Spacer(Modifier.height(10.dp))
                OutlinedTextField(
                    value = state.social[platform.key].orEmpty(),
                    onValueChange = { viewModel.onSocial(platform.key, it.take(300)) },
                    label = { Text(stringResource(platform.label)) },
                    placeholder = { Hint(platform.example) },
                    singleLine = true,
                    textStyle = LocalTextStyle.current.copy(textDirection = TextDirection.Ltr),
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Uri, autoCorrect = false),
                    modifier = Modifier.fillMaxWidth(),
                )
            }
            Spacer(Modifier.height(16.dp))
            AppButton(onClick = viewModel::save, enabled = !state.isSaving, shape = RoundedCornerShape(14.dp), modifier = Modifier.fillMaxWidth()) {
                Text(AppStrings.get(R.string.s_56ee6e0d))
            }
            state.message?.let {
                Spacer(Modifier.height(8.dp))
                Text(it, color = if (state.isError) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.primary)
            }
            Spacer(Modifier.height(24.dp))
        }
    }
}
