package com.dalilacom.app.ui.merchant

import com.dalilacom.app.ui.common.AppButton
import com.dalilacom.app.ui.common.AppTextButton
import com.dalilacom.app.ui.common.Hint

import com.dalilacom.app.R
import com.dalilacom.app.ui.i18n.AppStrings
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.FilterChip
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import kotlinx.coroutines.launch
import androidx.compose.ui.unit.dp
import androidx.lifecycle.viewmodel.compose.viewModel
import com.dalilacom.app.ui.ViewModelFactory
import com.dalilacom.app.ui.common.ProfessionPicker
import com.dalilacom.app.ui.common.isOnlineCategory
import androidx.compose.ui.res.stringResource
import com.dalilacom.app.ui.common.LocationPicker
import com.dalilacom.app.data.network.CategoryHitDto
import com.dalilacom.app.data.network.AddressSuggestionDto
import kotlinx.coroutines.delay

@Composable
fun MerchantRegisterScreen(factory: ViewModelFactory, onRegistered: () -> Unit, onBack: () -> Unit, onClaimLandmark: (String) -> Unit = {}, storeOnly: Boolean = false) {
    val viewModel: MerchantRegisterViewModel = viewModel(factory = factory)
    val state by viewModel.uiState.collectAsState()

    var businessName by remember { mutableStateOf("") }
    var address by remember { mutableStateOf("") }
    var addressSuggestions by remember { mutableStateOf<List<AddressSuggestionDto>>(emptyList()) }
    var phone by remember { mutableStateOf("") }
    var whatsapp by remember { mutableStateOf("") }
    var selectedCategoryId by remember { mutableStateOf<String?>(null) }
    var guess by remember { mutableStateOf<List<CategoryHitDto>>(emptyList()) } // what the shop's name points to
    var categoryAuto by remember { mutableStateOf(false) } // the profession was chosen for the person (until they choose themselves)
    var categoryManual by remember { mutableStateOf(false) }
    var location by remember { mutableStateOf<Pair<Double, Double>?>(null) }
    var suggestion by remember { mutableStateOf("") }
    var autoAddress by remember { mutableStateOf("") } // what the map filled in
    var localError by remember { mutableStateOf<String?>(null) }
    val addressNeeded = stringResource(R.string.addr_need)
    val scope = androidx.compose.runtime.rememberCoroutineScope()
    val online = isOnlineCategory(state.categories, selectedCategoryId)

    LaunchedEffect(address, autoAddress) {
        val query = address.trim()
        if (query.length < 3 || query == autoAddress) { addressSuggestions = emptyList(); return@LaunchedEffect }
        delay(500)
        addressSuggestions = viewModel.searchAddresses(query)
    }

    val context = androidx.compose.ui.platform.LocalContext.current
    val shopApproved = stringResource(if (storeOnly) R.string.merchant_store_registration_approved else R.string.merchant_map_registration_approved)
    val shopRejected = stringResource(R.string.shop_rejected)
    val shopPending = stringResource(if (storeOnly) R.string.merchant_store_registration_pending else R.string.shop_pending)
    LaunchedEffect(state.result) {
        val result = state.result ?: return@LaunchedEffect
        // what the automatic review decided: live, refused (with the reason), or waiting for an admin
        val text = when (result.approvalStatus) {
            "APPROVED" -> shopApproved
            "REJECTED" -> shopRejected + " " + (result.reason ?: "")
            else -> shopPending
        }
        android.widget.Toast.makeText(context, text, android.widget.Toast.LENGTH_LONG).show()
        onRegistered()
    }

    // while the name is typed: the profession it points to is suggested (and chosen, unless the person already chose one)
    LaunchedEffect(businessName) {
        val name = businessName.trim()
        if (name.length < 3) {
            guess = emptyList()
            if (categoryAuto) { selectedCategoryId = null; categoryAuto = false }
            return@LaunchedEffect
        }
        delay(600)
        val found = viewModel.guessCategory(name)
        guess = found
        if (found.isNotEmpty() && !categoryManual) { selectedCategoryId = found.first().id; categoryAuto = true }
        else if (found.isEmpty() && categoryAuto) { selectedCategoryId = null; categoryAuto = false }
    }

    if (state.similar.isNotEmpty()) {
        androidx.compose.material3.AlertDialog(
            onDismissRequest = viewModel::dismissSimilar,
            title = { Text(state.similar.first().kind.icon + "  " + stringResource(R.string.lm_similar_title)) },
            text = {
                Column {
                    Text(stringResource(R.string.lm_similar_text))
                    state.similar.take(3).forEach { Text("• " + it.name + (it.address?.let { a -> " — $a" } ?: ""), fontWeight = androidx.compose.ui.text.font.FontWeight.Bold) }
                }
            },
            confirmButton = { AppTextButton(onClick = { val id = state.similar.first().id; viewModel.dismissSimilar(); onClaimLandmark(id) }) { Text(stringResource(R.string.lm_claim_it)) } },
            dismissButton = {
                AppTextButton(onClick = {
                    viewModel.dismissSimilar()
                    viewModel.register(businessName.trim(), selectedCategoryId, address.trim(), phone.trim(), whatsapp, if (online) null else location, suggestion, skipSimilar = true)
                }) { Text(stringResource(R.string.lm_not_same)) }
            },
        )
    }

    Column(modifier = Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(24.dp)) {
        AppTextButton(onClick = onBack) { Text(AppStrings.get(R.string.s_69c86923)) }
        Text(if (storeOnly) stringResource(R.string.merchant_store_only_title) else AppStrings.get(R.string.s_749f9cfe), style = MaterialTheme.typography.headlineSmall, color = MaterialTheme.colorScheme.primary)
        Text(if (storeOnly) stringResource(R.string.merchant_store_only_intro) else AppStrings.get(R.string.s_c03965c6), style = MaterialTheme.typography.bodyMedium)
        Spacer(Modifier.height(20.dp))

        Text(stringResource(R.string.mp_sec_name), style = MaterialTheme.typography.titleMedium, color = MaterialTheme.colorScheme.primary)
        Spacer(Modifier.height(6.dp))
        OutlinedTextField(
            value = businessName,
            onValueChange = { businessName = it },
            label = { Text(AppStrings.get(R.string.s_59539fc9)) },
            modifier = Modifier.fillMaxWidth(),
        placeholder = { Hint(stringResource(R.string.ph_shop)) },
    )
        if (guess.isNotEmpty()) {
            Spacer(Modifier.height(8.dp))
            Text("✨ " + stringResource(R.string.mr_guess_title), style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.primary)
            LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                items(guess, key = { it.id }) { g ->
                    FilterChip(
                        selected = selectedCategoryId == g.id,
                        onClick = { selectedCategoryId = g.id; categoryAuto = false; categoryManual = true },
                        label = { Text((g.icon?.let { "$it " } ?: "") + g.name) },
                    )
                }
            }
            if (categoryAuto) guess.firstOrNull { it.id == selectedCategoryId }?.let {
                Text(stringResource(R.string.mr_guess_auto, it.name), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
        }
        Spacer(Modifier.height(12.dp))

        Text(stringResource(R.string.mp_sec_profession), style = MaterialTheme.typography.titleMedium, color = MaterialTheme.colorScheme.primary)
        Spacer(Modifier.height(6.dp))
        ProfessionPicker(
            tree = state.categories, selectedId = selectedCategoryId, onSelect = { selectedCategoryId = it; categoryAuto = false; categoryManual = true },
            search = viewModel::searchCategories, suggestion = suggestion, onSuggestion = { suggestion = it },
        )
        Spacer(Modifier.height(12.dp))

        Text(stringResource(R.string.mp_sec_contact), style = MaterialTheme.typography.titleMedium, color = MaterialTheme.colorScheme.primary)
        Spacer(Modifier.height(6.dp))
        if (storeOnly) {
            Text(stringResource(R.string.merchant_store_only_note), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.primary)
        } else OutlinedTextField(
            value = address,
            onValueChange = { address = it },
            label = { Text(AppStrings.get(R.string.s_ddb9dbdc)) },
            placeholder = { Hint(stringResource(R.string.mp_address_ph)) },
            modifier = Modifier.fillMaxWidth(),
        )
        if (addressSuggestions.isNotEmpty()) {
            Card(Modifier.fillMaxWidth().padding(top = 4.dp)) {
                Column(Modifier.padding(4.dp)) {
                    addressSuggestions.forEach { item ->
                        AppTextButton(onClick = {
                            address = item.address.ifBlank { item.label }
                            autoAddress = address
                            addressSuggestions = emptyList()
                            location = item.latitude to item.longitude
                        }, modifier = Modifier.fillMaxWidth()) {
                            Column(Modifier.fillMaxWidth()) {
                                Text(item.label, style = MaterialTheme.typography.bodyMedium)
                                item.city?.let { Text(it, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant) }
                            }
                        }
                    }
                    Text("© OpenStreetMap contributors", style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.padding(horizontal = 10.dp, vertical = 4.dp))
                }
            }
        }
        if (!storeOnly) {
            Spacer(Modifier.height(16.dp))
            Text(stringResource(R.string.mp_sec_map), style = MaterialTheme.typography.titleMedium, color = MaterialTheme.colorScheme.primary)
            Spacer(Modifier.height(6.dp))
        }
        if (!storeOnly && online) {
            Text(stringResource(R.string.cat_online_note), style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.primary)
        } else if (!storeOnly) {
            LocationPicker(value = location, onChange = { picked ->
                location = picked
                scope.launch {
                    viewModel.addressFor(picked.first, picked.second)?.let { place ->
                        // placing the pin always replaces the address with the pinned place's
                        address = place.address.orEmpty(); autoAddress = address
                    }
                }
            })
        }
        Spacer(Modifier.height(12.dp))
        OutlinedTextField(
            value = phone,
            onValueChange = { phone = it },
            label = { Text(AppStrings.get(R.string.s_073f5f4b)) },
            modifier = Modifier.fillMaxWidth(),
        placeholder = { Hint(stringResource(R.string.ph_phone)) },
    )
        Spacer(Modifier.height(12.dp))
        OutlinedTextField(
            value = whatsapp,
            onValueChange = { whatsapp = it },
            label = { Text(AppStrings.get(R.string.s_5059c36f)) },
            modifier = Modifier.fillMaxWidth(),
        placeholder = { Hint(stringResource(R.string.ph_whatsapp)) },
    )
        Spacer(Modifier.height(20.dp))

        if (state.isSubmitting) {
            CircularProgressIndicator()
        } else {
            AppButton(
                onClick = {
                    if (!storeOnly && !online && location == null && address.isBlank()) { localError = addressNeeded }
                    else { localError = null; viewModel.register(businessName.trim(), selectedCategoryId, if (storeOnly) "" else address.trim(), phone.trim(), whatsapp, if (storeOnly || online) null else location, suggestion, storeOnly = storeOnly) }
                },
                modifier = Modifier.fillMaxWidth(),
            ) { Text(AppStrings.get(R.string.s_41066d88)) }
        }

        (localError ?: state.error)?.let {
            Spacer(Modifier.height(8.dp))
            Text(it, color = MaterialTheme.colorScheme.error)
        }
    }
}
