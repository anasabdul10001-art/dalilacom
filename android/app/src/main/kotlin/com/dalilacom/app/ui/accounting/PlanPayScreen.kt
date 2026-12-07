package com.dalilacom.app.ui.accounting

import android.content.Intent
import android.net.Uri
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalClipboardManager
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.style.TextDirection
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.dalilacom.app.R
import com.dalilacom.app.data.AppContainer
import com.dalilacom.app.data.network.BankStartDto
import com.dalilacom.app.data.network.PayOptionsDto
import com.dalilacom.app.ui.common.AppButton
import com.dalilacom.app.ui.common.AppOutlinedButton
import kotlinx.coroutines.launch

/**
 * The payment page of one plan: every way to pay that is switched on (card, PayPal, a bank transfer to the owner's
 * account). A bank transfer shows the account and a reference code, then takes the transfer number and a receipt photo;
 * the plan starts when the owner confirms the money arrived.
 */
@Composable
fun PlanPayScreen(container: AppContainer, planId: String, onBack: () -> Unit, onTopUp: () -> Unit) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var options by remember { mutableStateOf<PayOptionsDto?>(null) }
    var loadError by remember { mutableStateOf<String?>(null) }
    var bank by remember { mutableStateOf<BankStartDto?>(null) }
    var busy by remember { mutableStateOf(false) }
    var message by remember { mutableStateOf("") }
    var confirmWallet by remember { mutableStateOf(false) }
    LaunchedEffect(planId) {
        container.accountingRepository.payOptions(planId).fold({ options = it }, { loadError = it.message })
    }
    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        Text(stringResource(if (bank != null) R.string.bank_title else R.string.planpay_title), style = MaterialTheme.typography.headlineSmall, color = MaterialTheme.colorScheme.primary)
        val o = options
        when {
            o == null && loadError == null -> CircularProgressIndicator()
            o == null -> Text(loadError ?: stringResource(R.string.planpay_failed), color = MaterialTheme.colorScheme.error)
            else -> {
                Card(Modifier.fillMaxWidth()) {
                    Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        Text(o.plan.name, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
                        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                            Text(stringResource(R.string.planpay_amount), color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.weight(1f))
                            Text(money(o.amountCents, o.currency), style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Bold)
                        }
                        Text(com.dalilacom.app.ui.pricing.planPeriodLabel(o.plan.durationDays), color = MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                }
                val b = bank
                if (b != null) {
                    BankTransferContent(container, b, busy, onBusy = { busy = it }, onUpdated = { bank = it }, onMessage = { message = it })
                } else {
                    val w = o.wallet
                    val none = !o.methods.card && !o.methods.paypal && !o.methods.bank && w == null
                    if (none) Text(stringResource(R.string.planpay_none), color = MaterialTheme.colorScheme.onSurfaceVariant)
                    else Text(stringResource(R.string.planpay_choose), style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.ExtraBold, modifier = Modifier.padding(top = 8.dp))
                    fun online(provider: String) {
                        busy = true; message = ""
                        scope.launch {
                            container.accountingRepository.checkout(planId, provider).fold(
                                { context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(it.checkoutUrl))) },
                                { message = it.message ?: context.getString(R.string.billing_failed) },
                            )
                            busy = false
                        }
                    }
                    if (w != null) {
                        val price = com.dalilacom.app.data.network.Usd.text(w.price)
                        val have = com.dalilacom.app.data.network.Usd.text(w.balance)
                        val enough = w.balance >= w.price
                        PayMethodRow(stringResource(R.string.pay_wallet), stringResource(if (enough) R.string.pay_wallet_hint else R.string.pay_wallet_short, price, have), !busy) {
                            if (enough) confirmWallet = true else onTopUp()
                        }
                        if (confirmWallet) androidx.compose.material3.AlertDialog(
                            onDismissRequest = { confirmWallet = false },
                            text = { Text(stringResource(R.string.pay_wallet_confirm, price, o.plan.name)) },
                            confirmButton = {
                                TextButton(onClick = {
                                    confirmWallet = false; busy = true; message = ""
                                    scope.launch {
                                        container.accountingRepository.payFromWallet(planId).fold(
                                            { android.widget.Toast.makeText(context, R.string.pay_wallet_done, android.widget.Toast.LENGTH_LONG).show(); onBack() },
                                            { message = it.message ?: context.getString(R.string.billing_failed) },
                                        )
                                        busy = false
                                    }
                                }) { Text(stringResource(R.string.pay_wallet_yes)) }
                            },
                            dismissButton = { TextButton(onClick = { confirmWallet = false }) { Text(stringResource(R.string.back)) } },
                        )
                    }
                    if (o.methods.card) PayMethodRow(stringResource(R.string.planpay_card), stringResource(R.string.planpay_card_hint), !busy) { online("STRIPE") }
                    if (o.methods.paypal) PayMethodRow(stringResource(R.string.planpay_paypal), stringResource(R.string.planpay_paypal_hint), !busy) { online("PAYPAL") }
                    if (o.methods.bank) PayMethodRow(stringResource(R.string.planpay_bank), stringResource(R.string.planpay_bank_hint), !busy) {
                        busy = true; message = ""
                        scope.launch {
                            container.accountingRepository.startBank(planId).fold({ bank = it }, { message = it.message ?: context.getString(R.string.planpay_failed) })
                            busy = false
                        }
                    }
                    Text(stringResource(R.string.pay_renew_note), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
            }
        }
        if (message.isNotBlank()) Text(message, color = MaterialTheme.colorScheme.primary)
        AppOutlinedButton(onClick = onBack, modifier = Modifier.fillMaxWidth()) { Text(stringResource(R.string.back)) }
    }
}

@Composable
private fun PayMethodRow(title: String, hint: String, enabled: Boolean, onClick: () -> Unit) {
    Surface(
        shape = RoundedCornerShape(14.dp),
        border = BorderStroke(1.5.dp, MaterialTheme.colorScheme.outlineVariant),
        color = MaterialTheme.colorScheme.surface,
        modifier = Modifier.fillMaxWidth().clickable(enabled = enabled, onClick = onClick),
    ) {
        Row(Modifier.padding(horizontal = 16.dp, vertical = 14.dp), verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(3.dp)) {
                Text(title, style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.Bold)
                Text(hint, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
            Text("‹", color = MaterialTheme.colorScheme.primary, fontSize = 22.sp)
        }
    }
}

@Composable
private fun BankTransferContent(
    container: AppContainer,
    start: BankStartDto,
    busy: Boolean,
    onBusy: (Boolean) -> Unit,
    onUpdated: (BankStartDto) -> Unit,
    onMessage: (String) -> Unit,
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val clipboard = LocalClipboardManager.current
    val acc = start.bank
    val p = start.payment
    var number by remember(p.id) { mutableStateOf(p.transferNumber.orEmpty()) }
    var payer by remember(p.id) { mutableStateOf(p.payerName.orEmpty()) }
    var receipt by remember(p.id) { mutableStateOf<Pair<ByteArray, String>?>(null) }
    val picker = rememberLauncherForActivityResult(ActivityResultContracts.GetContent()) { uri ->
        if (uri != null) {
            val bytes = runCatching { context.contentResolver.openInputStream(uri)?.use { it.readBytes() } }.getOrNull()
            if (bytes != null) receipt = bytes to (context.contentResolver.getType(uri) ?: "image/jpeg")
        }
    }
    fun copy(value: String) { clipboard.setText(AnnotatedString(value)); onMessage(context.getString(R.string.bank_copied)) }

    Card(Modifier.fillMaxWidth()) {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
            Text(stringResource(R.string.bank_step1), style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.Bold)
            BankRow(stringResource(R.string.bank_account_name), acc.accountName) { copy(acc.accountName) }
            BankRow(stringResource(R.string.bank_bank_name), acc.bankName, null)
            BankRow(stringResource(R.string.bank_iban), acc.iban) { copy(acc.iban) }
            BankRow(stringResource(R.string.bank_swift), acc.swift) { copy(acc.swift) }
            BankRow(stringResource(R.string.planpay_amount), money(p.amountCents, p.currency), null)
            Surface(
                shape = RoundedCornerShape(12.dp),
                color = MaterialTheme.colorScheme.primaryContainer.copy(alpha = 0.35f),
                border = BorderStroke(1.5.dp, MaterialTheme.colorScheme.primary),
                modifier = Modifier.fillMaxWidth().padding(top = 8.dp),
            ) {
                Row(Modifier.padding(horizontal = 14.dp, vertical = 10.dp), verticalAlignment = Alignment.CenterVertically) {
                    Text(stringResource(R.string.bank_code), color = MaterialTheme.colorScheme.onSurfaceVariant)
                    Text(p.code, fontWeight = FontWeight.Bold, fontSize = 20.sp, letterSpacing = 2.sp, modifier = Modifier.weight(1f).padding(horizontal = 10.dp), style = MaterialTheme.typography.titleLarge.copy(textDirection = TextDirection.Ltr))
                    TextButton(onClick = { copy(p.code) }) { Text(stringResource(R.string.bank_copy)) }
                }
            }
            Text(stringResource(R.string.bank_code_hint), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            if (acc.currency.isNotBlank() && acc.currency != p.currency) Text(stringResource(R.string.bank_currency_note, acc.currency), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            if (acc.instructions.isNotBlank()) Text(acc.instructions, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
    }
    val waiting = p.status == "SUBMITTED"
    Card(Modifier.fillMaxWidth()) {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Text(stringResource(R.string.bank_step2), style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.Bold)
            if (waiting) Surface(shape = RoundedCornerShape(10.dp), color = MaterialTheme.colorScheme.tertiaryContainer, modifier = Modifier.fillMaxWidth()) {
                Text(stringResource(R.string.bank_waiting), modifier = Modifier.padding(12.dp), color = MaterialTheme.colorScheme.onTertiaryContainer)
            }
            OutlinedTextField(number, { number = it.take(80) }, label = { Text(stringResource(R.string.bank_transfer_number)) }, singleLine = true, modifier = Modifier.fillMaxWidth(), keyboardOptions = KeyboardOptions(imeAction = ImeAction.Next))
            OutlinedTextField(payer, { payer = it.take(120) }, label = { Text(stringResource(R.string.bank_payer_name)) }, singleLine = true, modifier = Modifier.fillMaxWidth())
            AppOutlinedButton(onClick = { picker.launch("image/*") }, modifier = Modifier.fillMaxWidth()) {
                Text(stringResource(if (receipt != null || p.hasReceipt) R.string.bank_receipt_added else R.string.bank_receipt))
            }
            AppButton(onClick = {
                val num = number.trim()
                if (num.length < 3) { onMessage(context.getString(R.string.bank_need_number)); return@AppButton }
                onBusy(true); onMessage("")
                scope.launch {
                    val photo = receipt
                    val photoOk = photo == null || container.accountingRepository.bankReceipt(p.id, photo.first, photo.second).fold({ true }, { onMessage(it.message ?: context.getString(R.string.planpay_failed)); false })
                    if (photoOk) container.accountingRepository.submitBank(p.id, num, payer.trim().ifBlank { null }).fold({
                        onUpdated(start.copy(payment = it.copy(hasReceipt = it.hasReceipt || photo != null)))
                        receipt = null
                        onMessage(context.getString(R.string.bank_sent))
                    }, { onMessage(it.message ?: context.getString(R.string.planpay_failed)) })
                    onBusy(false)
                }
            }, enabled = !busy, modifier = Modifier.fillMaxWidth()) {
                Text(stringResource(if (waiting) R.string.bank_update else R.string.bank_send))
            }
        }
    }
}

@Composable
private fun BankRow(label: String, value: String, onCopy: (() -> Unit)?) {
    if (value.isBlank()) return
    Row(Modifier.fillMaxWidth().padding(vertical = 4.dp), verticalAlignment = Alignment.CenterVertically) {
        Text(label, color = MaterialTheme.colorScheme.onSurfaceVariant, style = MaterialTheme.typography.bodySmall, modifier = Modifier.weight(0.38f))
        Text(value, fontWeight = FontWeight.SemiBold, modifier = Modifier.weight(0.62f).padding(horizontal = 6.dp), style = MaterialTheme.typography.bodyMedium.copy(textDirection = TextDirection.Content))
        if (onCopy != null) TextButton(onClick = onCopy) { Text(stringResource(R.string.bank_copy)) }
    }
}

private fun money(cents: Int, currency: String) = "%.2f %s".format(cents / 100.0, currency)
