package com.dalilacom.app.ui.responder

import com.dalilacom.app.ui.common.AppButton
import com.dalilacom.app.ui.common.AppOutlinedButton
import com.dalilacom.app.ui.common.AppTextButton
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.FilterChip
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.dalilacom.app.R
import com.dalilacom.app.data.network.FlowSaveRequest
import com.dalilacom.app.data.network.FlowStepDto
import com.dalilacom.app.ui.i18n.AppStrings

private data class StepDraft(val question: String = "", val kind: String = "TEXT", val options: String = "")

private val KIND_LABELS = listOf(
    "TEXT" to R.string.responder_flow_kind_text,
    "NAME" to R.string.responder_flow_kind_name,
    "PHONE" to R.string.responder_flow_kind_phone,
    "EMAIL" to R.string.responder_flow_kind_email,
    "CHOICE" to R.string.responder_flow_kind_choice,
)

private fun split(text: String) = text.split(",", "\u060C").map { it.trim() }.filter { it.isNotEmpty() }

/** Conversations with several steps: the owner writes the questions, the customer answers them one after the other. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun FlowsSection(state: ResponderUiState, viewModel: ResponderViewModel) {
    var editing by remember { mutableStateOf(false) }
    var editingId by remember { mutableStateOf<String?>(null) }
    var name by remember { mutableStateOf("") }
    var keys by remember { mutableStateOf("") }
    var done by remember { mutableStateOf("") }
    var invalid by remember { mutableStateOf(false) }
    val steps = remember { mutableStateListOf(StepDraft()) }
    val separator = stringResource(R.string.list_separator)
    val busy = state.isBusy

    fun open(id: String?) {
        val flow = state.flows.firstOrNull { it.id == id }
        editingId = id
        name = flow?.name.orEmpty(); keys = flow?.keywords?.joinToString(separator).orEmpty(); done = flow?.doneMessage.orEmpty(); invalid = false
        steps.clear()
        steps.addAll(flow?.steps?.map { StepDraft(it.question, it.kind, it.options.joinToString(separator)) } ?: listOf(StepDraft()))
        editing = true
    }

    Card(Modifier.fillMaxWidth()) {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Text(stringResource(R.string.responder_flow_title), style = MaterialTheme.typography.titleSmall)
            if (!editing) {
                Text(stringResource(R.string.responder_flow_help), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.outline)
                state.flows.forEach { flow ->
                    Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                        Text(flow.name + if (flow.isActive) "" else " · " + stringResource(R.string.responder_flow_stopped), fontWeight = FontWeight.Bold)
                        Text(flow.keywords.joinToString(separator), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.outline)
                        flow.steps.forEach { Text("• " + it.question, style = MaterialTheme.typography.bodySmall) }
                        Row {
                            AppTextButton(onClick = { open(flow.id) }) { Text(stringResource(R.string.rule_edit)) }
                            AppTextButton(onClick = { viewModel.toggleFlow(flow.id, !flow.isActive) }, enabled = !busy) { Text(stringResource(if (flow.isActive) R.string.responder_flow_turn_off else R.string.responder_flow_turn_on)) }
                            AppTextButton(onClick = { viewModel.deleteFlow(flow.id) }, enabled = !busy) { Text(AppStrings.get(R.string.s_2d2bbdc2), color = MaterialTheme.colorScheme.error) }
                        }
                    }
                }
                AppButton(onClick = { open(null) }) { Text(stringResource(R.string.responder_flow_new)) }
                if (state.flowRequests.isNotEmpty()) {
                    Text(stringResource(R.string.responder_flow_requests), fontWeight = FontWeight.Bold)
                    state.flowRequests.take(10).forEach { request ->
                        Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                            Text("${request.authorName} · ${request.flow}", style = MaterialTheme.typography.bodyMedium, fontWeight = FontWeight.Bold)
                            request.answers.forEach { Text("${it.question}: ${it.answer}", style = MaterialTheme.typography.bodySmall) }
                        }
                    }
                }
            } else {
                OutlinedTextField(name, { name = it.take(80) }, label = { Text(stringResource(R.string.responder_flow_name)) }, singleLine = true, modifier = Modifier.fillMaxWidth())
                OutlinedTextField(keys, { keys = it }, label = { Text(stringResource(R.string.responder_flow_keys)) }, modifier = Modifier.fillMaxWidth())
                Text(stringResource(R.string.responder_flow_steps), fontWeight = FontWeight.Bold)
                steps.forEachIndexed { index, step ->
                    Card(Modifier.fillMaxWidth()) {
                        Column(Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                            OutlinedTextField(step.question, { steps[index] = step.copy(question = it.take(500)) }, label = { Text(stringResource(R.string.responder_flow_question)) }, modifier = Modifier.fillMaxWidth())
                            Text(stringResource(R.string.responder_flow_kind), style = MaterialTheme.typography.bodySmall)
                            FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                KIND_LABELS.forEach { (kind, label) -> FilterChip(selected = step.kind == kind, onClick = { steps[index] = step.copy(kind = kind) }, label = { Text(stringResource(label)) }) }
                            }
                            if (step.kind == "CHOICE") OutlinedTextField(step.options, { steps[index] = step.copy(options = it) }, label = { Text(stringResource(R.string.responder_flow_options)) }, modifier = Modifier.fillMaxWidth())
                            if (steps.size > 1) AppTextButton(onClick = { steps.removeAt(index) }) { Text(stringResource(R.string.responder_flow_remove_step)) }
                        }
                    }
                }
                if (steps.size < 8) AppOutlinedButton(onClick = { steps.add(StepDraft()) }) { Text(stringResource(R.string.responder_flow_add_step)) }
                OutlinedTextField(done, { done = it.take(900) }, label = { Text(stringResource(R.string.responder_flow_done)) }, modifier = Modifier.fillMaxWidth(), minLines = 2)
                if (invalid) Text(stringResource(R.string.responder_flow_invalid), color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodySmall)
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    AppButton(
                        enabled = !busy,
                        onClick = {
                            val words = split(keys)
                            val prepared = steps.map { FlowStepDto(it.question.trim(), it.kind, if (it.kind == "CHOICE") split(it.options) else emptyList()) }
                            if (name.isBlank() || words.isEmpty() || prepared.any { it.question.isBlank() || (it.kind == "CHOICE" && it.options.size < 2) }) { invalid = true; return@AppButton }
                            invalid = false
                            viewModel.saveFlow(editingId, FlowSaveRequest(name.trim(), words, prepared, done.trim())) { editing = false }
                        },
                    ) { Text(stringResource(R.string.responder_flow_save)) }
                    AppOutlinedButton(onClick = { editing = false }) { Text(stringResource(R.string.responder_bc_cancel)) }
                }
            }
        }
    }
}
