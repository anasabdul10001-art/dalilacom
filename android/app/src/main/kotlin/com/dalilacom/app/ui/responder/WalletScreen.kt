package com.dalilacom.app.ui.responder

import com.dalilacom.app.ui.common.AppButton
import com.dalilacom.app.ui.common.AppTextButton
import androidx.compose.ui.res.stringResource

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
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import androidx.lifecycle.viewmodel.compose.viewModel
import com.dalilacom.app.data.network.LocalWalletDto
import com.dalilacom.app.ui.ViewModelFactory

private fun txLabel(type: String) = when (type) {
    "TOPUP" -> AppStrings.get(R.string.s_621e568d)
    "SUBSCRIPTION" -> AppStrings.get(R.string.s_c5822564)
    else -> AppStrings.get(R.string.s_b4f76c3a)
}

@Composable
fun WalletScreen(factory: ViewModelFactory, onBack: () -> Unit) {
    val viewModel: WalletViewModel = viewModel(factory = factory)
    val state by viewModel.uiState.collectAsState()
    // back from the payment page in the browser: show the new balance
    val owner = androidx.compose.ui.platform.LocalLifecycleOwner.current
    androidx.compose.runtime.DisposableEffect(owner) {
        val observer = androidx.lifecycle.LifecycleEventObserver { _, event -> if (event == androidx.lifecycle.Lifecycle.Event.ON_RESUME) viewModel.refresh() }
        owner.lifecycle.addObserver(observer)
        onDispose { owner.lifecycle.removeObserver(observer) }
    }

    Column(modifier = Modifier.fillMaxSize()) {
        Row(
            modifier = Modifier.fillMaxWidth().padding(horizontal = 8.dp, vertical = 4.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            AppTextButton(onClick = onBack) { Text(AppStrings.get(R.string.s_328ddce5)) }
            Text(AppStrings.get(R.string.s_c31663d5), style = MaterialTheme.typography.titleLarge, color = MaterialTheme.colorScheme.primary)
        }

        if (state.isLoading && state.wallet == null) {
            Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) { CircularProgressIndicator() }
            return@Column
        }

        val wallet = state.wallet
        val methods = state.methods
        var method by remember { mutableStateOf("") }
        var reference by remember { mutableStateOf("") }
        var amount by remember { mutableStateOf("") }

        Column(modifier = Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp)) {
            state.error?.let { Text(it, color = MaterialTheme.colorScheme.error) }
            state.info?.let { Text(it, color = MaterialTheme.colorScheme.primary) }

            Card(modifier = Modifier.fillMaxWidth()) {
                Column(Modifier.padding(16.dp)) {
                    Text(AppStrings.get(R.string.s_f96a754e), style = MaterialTheme.typography.bodyMedium)
                    Text(com.dalilacom.app.data.network.Usd.text(wallet?.balance ?: 0), style = MaterialTheme.typography.headlineMedium, color = MaterialTheme.colorScheme.primary)
                }
            }

            Spacer(Modifier.height(16.dp))
            Text(AppStrings.get(R.string.s_da1e9875), style = MaterialTheme.typography.titleMedium)
            val online = methods?.online
            if (online != null && (online.card || online.paypal)) {
                var usd by remember { mutableStateOf("") }
                val context = androidx.compose.ui.platform.LocalContext.current
                val open = { url: String -> context.startActivity(android.content.Intent(android.content.Intent.ACTION_VIEW, android.net.Uri.parse(url))) }
                OutlinedTextField(usd, { usd = it }, label = { Text(stringResource(R.string.wallet_amount_usd)) }, modifier = Modifier.fillMaxWidth(), singleLine = true)
                Spacer(Modifier.height(8.dp))
                if (online.card) AppButton(onClick = { viewModel.payOnline("STRIPE", usd, open) }, enabled = !state.isBusy, modifier = Modifier.fillMaxWidth()) { Text(stringResource(R.string.wallet_by_card)) }
                if (online.paypal) com.dalilacom.app.ui.common.AppOutlinedButton(onClick = { viewModel.payOnline("PAYPAL", usd, open) }, enabled = !state.isBusy, modifier = Modifier.fillMaxWidth().padding(top = 8.dp)) { Text(stringResource(R.string.wallet_by_paypal)) }
                Text(stringResource(R.string.wallet_online_hint), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.outline, modifier = Modifier.padding(vertical = 6.dp))
                Text(stringResource(R.string.wallet_transfer_title), style = MaterialTheme.typography.titleSmall, modifier = Modifier.padding(top = 10.dp))
            }
            val options = buildList {
                if (!methods?.usdtTrc20Address.isNullOrBlank()) add("USDT_TRC20" to "USDT (TRC20)")
                methods?.localWallets?.forEach { add(it.key to (it.label + if (it.auto) " — " + AppStrings.get(R.string.wallet_auto) else "")) }
            }
            if (options.isEmpty()) {
                Text(AppStrings.get(R.string.s_8f2679b1), color = MaterialTheme.colorScheme.outline)
            } else {
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.padding(vertical = 6.dp)) {
                    options.forEach { (key, label) ->
                        FilterChip(selected = method == key, onClick = { method = key }, label = { Text(label) })
                    }
                }
                if (method == "USDT_TRC20") {
                    Text(AppStrings.get(R.string.s_2e3f9ed4), style = MaterialTheme.typography.bodySmall)
                    Text(methods?.usdtTrc20Address.orEmpty(), style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.primary)
                } else {
                    methods?.localWallets?.firstOrNull { it.key == method }?.let {
                        Text(AppStrings.get(R.string.fmt_transfer_to, it.accountNumber), style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.primary)
                        it.instructions?.takeIf { text -> text.isNotBlank() }?.let { text -> Text(text, style = MaterialTheme.typography.bodySmall) }
                    }
                }
                if (method.isNotEmpty()) {
                    OutlinedTextField(reference, { reference = it }, label = { Text(if (method == "USDT_TRC20") AppStrings.get(R.string.s_4d977cf7) else AppStrings.get(R.string.s_b6066a1e)) }, modifier = Modifier.fillMaxWidth(), singleLine = true, placeholder = { Hint(stringResource(R.string.ph_txn)) })
                    if (method != "USDT_TRC20") {
                        OutlinedTextField(amount, { amount = it }, label = { Text(AppStrings.get(R.string.s_e50b0785)) }, modifier = Modifier.fillMaxWidth(), singleLine = true, placeholder = { Hint(stringResource(R.string.ph_amount)) })
                        methods?.localWallets?.firstOrNull { it.key == method }?.let { w -> TopUpConversion(w, amount) }
                    }
                    Spacer(Modifier.height(8.dp))
                    AppButton(
                        onClick = { viewModel.submitTopUp(method, reference, amount); reference = "" },
                        enabled = !state.isBusy,
                    ) { Text(AppStrings.get(R.string.s_67636cc3)) }
                }
            }

            Spacer(Modifier.height(20.dp))
            Text(AppStrings.get(R.string.s_fe29f439), style = MaterialTheme.typography.titleMedium)
            if (wallet?.transactions.isNullOrEmpty()) Text(AppStrings.get(R.string.s_9cb17c57), color = MaterialTheme.colorScheme.outline)
            wallet?.transactions?.forEach { tx ->
                Row(Modifier.fillMaxWidth().padding(vertical = 4.dp), horizontalArrangement = Arrangement.SpaceBetween) {
                    Text(txLabel(tx.type))
                    Text(
                        (if (tx.amount > 0) "+" else if (tx.amount < 0) "-" else "") + com.dalilacom.app.data.network.Usd.text(kotlin.math.abs(tx.amount)),
                        color = if (tx.amount > 0) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.error,
                    )
                }
            }
        }
    }
}

/** Under the amount: the currency this account is paid in and, when the team set its rate, about how many dollars it makes. */
@Composable
private fun TopUpConversion(wallet: LocalWalletDto, amountText: String) {
    val code = wallet.currency.uppercase()
    val name = runCatching { java.util.Currency.getInstance(code).getDisplayName(java.util.Locale(AppStrings.language)) }.getOrDefault(code)
    Text(stringResource(R.string.wallet_paid_in, name), style = MaterialTheme.typography.bodySmall)
    val amount = amountText.replace(',', '.').toDoubleOrNull() ?: 0.0
    if (amount > 0 && code != "USD") {
        val line = if (wallet.usdRate > 0) {
            val usd = Math.floor(amount / wallet.usdRate * 100 + 1e-6) / 100
            stringResource(R.string.wallet_will_get, if (usd == Math.floor(usd)) usd.toLong().toString() else String.format(java.util.Locale.US, "%.2f", usd))
        } else stringResource(R.string.wallet_by_team)
        Text(line, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.primary)
    }
}
