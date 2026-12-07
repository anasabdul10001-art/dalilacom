package com.dalilacom.app.ui.cart

import com.dalilacom.app.ui.common.AppButton
import com.dalilacom.app.ui.common.AppOutlinedButton
import com.dalilacom.app.ui.common.AppTextButton
import com.dalilacom.app.R
import com.dalilacom.app.ui.i18n.AppStrings
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.ui.res.stringResource
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.unit.dp
import androidx.lifecycle.viewmodel.compose.viewModel
import com.dalilacom.app.data.network.CartItemDto
import com.dalilacom.app.ui.ViewModelFactory
import com.dalilacom.app.ui.common.formatCents

@Composable
fun CartScreen(factory: ViewModelFactory, onCheckoutSuccess: () -> Unit, onBrowse: () -> Unit = {}) {
    val viewModel: CartViewModel = viewModel(factory = factory)
    val state by viewModel.uiState.collectAsState()

    LaunchedEffect(state.checkoutOrders) {
        if (state.checkoutOrders != null) {
            viewModel.consumeCheckoutSuccess()
            onCheckoutSuccess()
        }
    }

    Column(modifier = Modifier.fillMaxSize().padding(16.dp)) {
        Text(AppStrings.get(R.string.s_3fc7c056), style = MaterialTheme.typography.headlineSmall, color = MaterialTheme.colorScheme.primary)
        Spacer(Modifier.height(12.dp))

        when {
            state.isLoading -> Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                CircularProgressIndicator()
            }
            // an empty cart: a centred icon, the line, and a way back to the store, not a bare line
            state.items.isEmpty() -> Column(Modifier.fillMaxWidth().padding(top = 40.dp), horizontalAlignment = Alignment.CenterHorizontally) {
                com.dalilacom.app.ui.common.EmptyHint("🛒", AppStrings.get(R.string.s_dc26b57d))
                AppButton(onClick = onBrowse, modifier = Modifier.widthIn(min = 220.dp).height(50.dp)) { Text(stringResource(R.string.cart_browse)) }
            }
            else -> {
                LazyColumn(modifier = Modifier.weight(1f, fill = false)) {
                    items(state.items, key = { it.id }) { item ->
                        CartItemRow(
                            item = item,
                            onIncrement = { viewModel.increment(item) },
                            onDecrement = { viewModel.decrement(item) },
                            onRemove = { viewModel.remove(item) },
                        )
                    }
                }
                state.shipping.filter { it.methods.isNotEmpty() }.forEach { group ->
                    val shop = state.items.firstOrNull { it.product.merchant.id == group.merchantId }?.product?.merchant?.businessName.orEmpty()
                    Card(modifier = Modifier.fillMaxWidth().padding(top = 6.dp)) {
                        Column(Modifier.padding(12.dp)) {
                            Text(stringResource(R.string.ship_choose_for, shop), style = MaterialTheme.typography.titleSmall)
                            group.methods.forEach { m ->
                                Row(
                                    Modifier.fillMaxWidth().clickable { viewModel.pick(group.merchantId, m.id) }.padding(vertical = 2.dp),
                                    verticalAlignment = Alignment.CenterVertically,
                                ) {
                                    androidx.compose.material3.RadioButton(selected = state.picks[group.merchantId] == m.id, onClick = { viewModel.pick(group.merchantId, m.id) })
                                    Text(m.name + if (m.kind == "PICKUP") "  \uD83C\uDFEA" else "", Modifier.weight(1f))
                                    Text(if (m.costCents > 0) formatCents(m.costCents) else stringResource(R.string.ship_free), fontWeight = androidx.compose.ui.text.font.FontWeight.Bold)
                                }
                            }
                        }
                    }
                }
                state.payments.forEach { group ->
                    val shop = state.items.firstOrNull { it.product.merchant.id == group.merchantId }?.product?.merchant?.businessName.orEmpty()
                    val labels = mapOf("COD" to AppStrings.get(R.string.pay_cod), "BANK_ALSHAM" to AppStrings.get(R.string.s_20f44d7f), "SYRIATEL" to AppStrings.get(R.string.fit_auto_31d9b741), "MTN" to AppStrings.get(R.string.fit_auto_d79941c7)) + com.dalilacom.app.ui.common.directPaymentLabels()
                    Card(modifier = Modifier.fillMaxWidth().padding(top = 6.dp)) {
                        Column(Modifier.padding(12.dp)) {
                            Text(AppStrings.get(R.string.s_11bc7d18, shop), style = MaterialTheme.typography.titleSmall)
                            group.methods.forEach { method ->
                                Row(Modifier.fillMaxWidth().clickable { viewModel.pickPayment(group.merchantId, method) }.padding(vertical = 2.dp), verticalAlignment = Alignment.CenterVertically) {
                                    androidx.compose.material3.RadioButton(selected = state.paymentPicks[group.merchantId] == method, onClick = { viewModel.pickPayment(group.merchantId, method) })
                                    Text(labels[method] ?: method)
                                }
                            }
                        }
                    }
                }
                if (viewModel.needsAddress(state)) {
                    Card(modifier = Modifier.fillMaxWidth().padding(top = 6.dp)) {
                        Column(Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                            Text("\uD83D\uDCCD " + stringResource(R.string.addr_title), style = MaterialTheme.typography.titleSmall)
                            androidx.compose.material3.OutlinedTextField(value = state.address, onValueChange = viewModel::setAddress, placeholder = { Text(stringResource(R.string.addr_ph)) }, minLines = 2, modifier = Modifier.fillMaxWidth())
                            androidx.compose.material3.OutlinedTextField(value = state.phone, onValueChange = viewModel::setPhone, singleLine = true, placeholder = { Text(stringResource(R.string.addr_phone)) }, keyboardOptions = androidx.compose.foundation.text.KeyboardOptions(keyboardType = androidx.compose.ui.text.input.KeyboardType.Phone), modifier = Modifier.fillMaxWidth())
                        }
                    }
                }
                Spacer(Modifier.height(12.dp))
                val shippingCost = viewModel.shippingTotal(state)
                if (shippingCost > 0) {
                    Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                        Text(stringResource(R.string.ship_title))
                        Text(formatCents(shippingCost))
                    }
                }
                Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                    Text(AppStrings.get(R.string.s_413c51af), style = MaterialTheme.typography.titleMedium)
                    Text(
                        formatCents(state.totalCents + shippingCost),
                        style = MaterialTheme.typography.titleMedium,
                        color = MaterialTheme.colorScheme.primary,
                    )
                }
                Text(AppStrings.get(R.string.s_66c40d1d), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                Spacer(Modifier.height(12.dp))
                AppButton(onClick = viewModel::checkout, modifier = Modifier.fillMaxWidth()) {
                    Text(AppStrings.get(R.string.s_9a40a38b))
                }
            }
        }

        state.error?.let {
            Spacer(Modifier.height(8.dp))
            Text(it, color = MaterialTheme.colorScheme.error)
        }
    }
}

@Composable
private fun CartItemRow(
    item: CartItemDto,
    onIncrement: () -> Unit,
    onDecrement: () -> Unit,
    onRemove: () -> Unit,
) {
    Card(modifier = Modifier.fillMaxWidth().padding(vertical = 6.dp)) {
        Column(Modifier.padding(16.dp)) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text(item.product.name, style = MaterialTheme.typography.titleMedium)
                AppTextButton(onClick = onRemove) { Text(AppStrings.get(R.string.s_2d2bbdc2)) }
            }
            Text(item.product.merchant.businessName, style = MaterialTheme.typography.bodySmall)

            if (item.unitPriceCents < item.regularPriceCents) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text(
                        formatCents(item.regularPriceCents),
                        style = MaterialTheme.typography.bodySmall,
                        textDecoration = TextDecoration.LineThrough,
                    )
                    Spacer(Modifier.width(8.dp))
                    Text(
                        formatCents(item.unitPriceCents),
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.primary,
                    )
                }
            } else {
                Text(formatCents(item.unitPriceCents), style = MaterialTheme.typography.bodySmall)
            }

            Spacer(Modifier.height(8.dp))
            Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.fillMaxWidth()) {
                AppOutlinedButton(onClick = onDecrement) { Text("-") }
                Text("${item.quantity}", modifier = Modifier.padding(horizontal = 12.dp))
                AppOutlinedButton(onClick = onIncrement) { Text("+") }
                Spacer(Modifier.weight(1f))
                Text(formatCents(item.lineTotalCents), style = MaterialTheme.typography.titleSmall)
            }
        }
    }
}
