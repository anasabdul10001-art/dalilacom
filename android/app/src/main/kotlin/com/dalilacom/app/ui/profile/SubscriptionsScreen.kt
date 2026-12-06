package com.dalilacom.app.ui.profile

import android.widget.Toast
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Card
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import com.dalilacom.app.R
import com.dalilacom.app.data.AppContainer
import com.dalilacom.app.data.network.MySubscriptionDto
import com.dalilacom.app.ui.common.AppOutlinedButton
import com.dalilacom.app.ui.common.AppTextButton
import kotlinx.coroutines.launch

/** The person's subscriptions in every section, and the way to stop the ones that renew by themselves. */
@Composable
fun SubscriptionsScreen(container: AppContainer, onBack: () -> Unit) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var list by remember { mutableStateOf<List<MySubscriptionDto>?>(null) }
    var names by remember { mutableStateOf<Map<String, String>>(emptyMap()) }
    var loading by remember { mutableStateOf(true) }
    var asking by remember { mutableStateOf<MySubscriptionDto?>(null) }
    var busy by remember { mutableStateOf(false) }
    var reload by remember { mutableStateOf(0) }

    LaunchedEffect(reload) {
        list = container.accountingRepository.mySubscriptions()
        loading = false
        // the catalogue carries the plan names in the reader's language
        names = container.accountingRepository.planCatalog()?.services?.flatMap { it.plans }?.associate { it.id to it.name }.orEmpty()
    }

    Column(
        Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        Text(stringResource(R.string.subs_title), style = MaterialTheme.typography.headlineSmall)
        if (loading) CircularProgressIndicator()
        else if (list == null) Text(stringResource(R.string.billing_failed), color = MaterialTheme.colorScheme.error)
        list.orEmpty().forEach { sub ->
            Card(Modifier.fillMaxWidth()) {
                Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    Text(names[sub.planId] ?: sub.plan?.name.orEmpty(), style = MaterialTheme.typography.titleMedium)
                    statusLabel(sub.status)?.let { Text(stringResource(it), style = MaterialTheme.typography.bodyMedium) }
                    val date = shortDate(sub.currentPeriodEnd)
                    val whenText = when {
                        date == null -> null
                        sub.renews -> stringResource(R.string.subs_renews_on, date)
                        sub.cancelAtPeriodEnd -> stringResource(R.string.subs_renewal_stopped, date)
                        sub.status == "ACTIVE" -> stringResource(R.string.subs_ends_on, date)
                        else -> null
                    }
                    whenText?.let { Text(it, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant) }
                    if (sub.renews) AppOutlinedButton(onClick = { asking = sub }, enabled = !busy, modifier = Modifier.fillMaxWidth()) { Text(stringResource(R.string.subs_stop)) }
                }
            }
        }
        AppTextButton(onClick = onBack, modifier = Modifier.fillMaxWidth()) { Text(stringResource(R.string.back)) }
    }

    asking?.let { sub ->
        AlertDialog(
            onDismissRequest = { asking = null },
            title = { Text(stringResource(R.string.subs_stop)) },
            text = { Text(stringResource(R.string.subs_stop_confirm)) },
            confirmButton = {
                AppTextButton(onClick = {
                    asking = null
                    busy = true
                    scope.launch {
                        container.accountingRepository.stopRenewal(sub.id).fold(
                            { Toast.makeText(context, context.getString(R.string.subs_stopped_toast), Toast.LENGTH_SHORT).show(); reload++ },
                            { Toast.makeText(context, it.message ?: context.getString(R.string.billing_failed), Toast.LENGTH_LONG).show() },
                        )
                        busy = false
                    }
                }) { Text(stringResource(R.string.subs_stop)) }
            },
            dismissButton = { AppTextButton(onClick = { asking = null }) { Text(stringResource(R.string.back)) } },
        )
    }
}

private fun statusLabel(status: String): Int? = when (status) {
    "ACTIVE" -> R.string.subs_status_active
    "PENDING" -> R.string.subs_status_pending
    "PAST_DUE" -> R.string.subs_status_past_due
    "CANCELLED" -> R.string.subs_status_cancelled
    "FAILED" -> R.string.subs_status_failed
    else -> null
}

private fun shortDate(iso: String?): String? = iso?.let {
    runCatching {
        java.time.Instant.parse(it).atZone(java.time.ZoneId.systemDefault()).toLocalDate()
            .format(java.time.format.DateTimeFormatter.ofLocalizedDate(java.time.format.FormatStyle.MEDIUM))
    }.getOrNull()
}
