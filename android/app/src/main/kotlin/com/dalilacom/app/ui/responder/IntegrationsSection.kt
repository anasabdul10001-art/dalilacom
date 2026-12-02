package com.dalilacom.app.ui.responder

import com.dalilacom.app.ui.common.AppButton
import com.dalilacom.app.ui.common.AppTextButton
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.FilterChip
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.dalilacom.app.R
import com.dalilacom.app.ui.i18n.AppStrings

private val EVENT_LABELS = listOf(
    "contact.created" to R.string.responder_integ_ev_contact,
    "flow.completed" to R.string.responder_integ_ev_flow,
    "needs_person" to R.string.responder_integ_ev_person,
)

/** The owner's own programs (a Google Sheet, Zapier, Make, their server) that hear about what happens in the responder. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun IntegrationsSection(state: ResponderUiState, viewModel: ResponderViewModel) {
    var name by remember { mutableStateOf("") }
    var url by remember { mutableStateOf("") }
    var events by remember { mutableStateOf(EVENT_LABELS.map { it.first }.toSet()) }
    var showScript by remember { mutableStateOf(false) }
    val busy = state.isBusy
    Card(Modifier.fillMaxWidth()) {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Text(stringResource(R.string.responder_integ_title), style = MaterialTheme.typography.titleSmall)
            Text(stringResource(R.string.responder_integ_help), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.outline)
            state.integrationSecret?.let {
                Text(stringResource(R.string.responder_integ_secret), style = MaterialTheme.typography.bodySmall)
                SelectionContainer { Text(it, fontWeight = FontWeight.Bold) }
            }
            state.integrations.forEach { item ->
                Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                    Text(item.name + if (item.isActive) "" else " · " + stringResource(R.string.responder_flow_stopped), fontWeight = FontWeight.Bold)
                    Text(item.url, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.outline, maxLines = 2)
                    item.lastStatus?.let { Text(stringResource(R.string.responder_integ_last, it), style = MaterialTheme.typography.bodySmall) }
                    Row {
                        AppTextButton(onClick = { viewModel.testIntegration(item.id) }, enabled = !busy) { Text(stringResource(R.string.responder_integ_test)) }
                        AppTextButton(onClick = { viewModel.toggleIntegration(item.id, !item.isActive) }, enabled = !busy) { Text(stringResource(if (item.isActive) R.string.responder_flow_turn_off else R.string.responder_flow_turn_on)) }
                        AppTextButton(onClick = { viewModel.deleteIntegration(item.id) }, enabled = !busy) { Text(AppStrings.get(R.string.s_2d2bbdc2), color = MaterialTheme.colorScheme.error) }
                    }
                }
            }
            OutlinedTextField(name, { name = it.take(60) }, label = { Text(stringResource(R.string.responder_integ_name)) }, singleLine = true, modifier = Modifier.fillMaxWidth())
            OutlinedTextField(url, { url = it.take(500) }, label = { Text(stringResource(R.string.responder_integ_url)) }, singleLine = true, modifier = Modifier.fillMaxWidth())
            Text(stringResource(R.string.responder_integ_events), style = MaterialTheme.typography.bodySmall)
            FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                EVENT_LABELS.forEach { (event, label) ->
                    FilterChip(selected = event in events, onClick = { events = if (event in events) events - event else events + event }, label = { Text(stringResource(label)) })
                }
            }
            AppButton(onClick = { viewModel.addIntegration(name, url, events.toList()) { name = ""; url = "" } }, enabled = !busy && name.isNotBlank() && url.isNotBlank() && events.isNotEmpty()) { Text(stringResource(R.string.responder_integ_add)) }
            AppTextButton(onClick = { showScript = !showScript }) { Text(stringResource(R.string.responder_integ_sheets)) }
            if (showScript) {
                Text(stringResource(R.string.responder_integ_step1), style = MaterialTheme.typography.bodySmall)
                Text(stringResource(R.string.responder_integ_step2), style = MaterialTheme.typography.bodySmall)
                SelectionContainer { Text(state.sheetsScript, style = MaterialTheme.typography.bodySmall) }
                Text(stringResource(R.string.responder_integ_step3), style = MaterialTheme.typography.bodySmall)
                Text(stringResource(R.string.responder_integ_step4), style = MaterialTheme.typography.bodySmall)
            }
        }
    }
}
