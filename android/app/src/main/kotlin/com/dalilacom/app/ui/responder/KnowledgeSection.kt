package com.dalilacom.app.ui.responder

import com.dalilacom.app.ui.common.AppButton
import com.dalilacom.app.ui.common.AppOutlinedButton
import com.dalilacom.app.ui.common.AppTextButton
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.dalilacom.app.R
import com.dalilacom.app.ui.i18n.AppStrings

private const val MAX_CHARS = 20_000

/** What the owner teaches the AI: typed notes, a plain text file, or the text of a page of their website. */
@Composable
internal fun KnowledgeSection(state: ResponderUiState, viewModel: ResponderViewModel) {
    var title by remember { mutableStateOf("") }
    var text by remember { mutableStateOf("") }
    var url by remember { mutableStateOf("") }
    val busy = state.isBusy
    val context = LocalContext.current
    val pickFile = rememberLauncherForActivityResult(ActivityResultContracts.GetContent()) { uri ->
        if (uri != null) {
            val content = runCatching { context.contentResolver.openInputStream(uri)?.use { it.readBytes().take(MAX_CHARS * 4).toByteArray().toString(Charsets.UTF_8) } }.getOrNull()
            if (!content.isNullOrBlank()) text = content.take(MAX_CHARS)
            if (title.isBlank()) title = (uri.lastPathSegment ?: "").substringAfterLast('/').substringBeforeLast('.').take(80)
        }
    }
    Card(Modifier.fillMaxWidth()) {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Text(stringResource(R.string.responder_know_title), style = MaterialTheme.typography.titleSmall)
            Text(stringResource(R.string.responder_know_help), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.outline)
            state.knowledge.forEach { item ->
                Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                    Text(item.title, fontWeight = FontWeight.Bold)
                    Text(if (item.kind == "URL") item.url.orEmpty() else item.preview, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.outline, maxLines = 2)
                    androidx.compose.foundation.layout.Row {
                        if (item.kind == "URL") AppTextButton(onClick = { viewModel.refreshKnowledge(item.id) }, enabled = !busy) { Text(stringResource(R.string.responder_know_refresh)) }
                        AppTextButton(onClick = { viewModel.deleteKnowledge(item.id) }, enabled = !busy) { Text(AppStrings.get(R.string.s_2d2bbdc2), color = MaterialTheme.colorScheme.error) }
                    }
                }
            }
            OutlinedTextField(title, { title = it.take(80) }, label = { Text(stringResource(R.string.responder_know_note_title)) }, singleLine = true, modifier = Modifier.fillMaxWidth())
            OutlinedTextField(text, { text = it.take(MAX_CHARS) }, label = { Text(stringResource(R.string.responder_know_text)) }, modifier = Modifier.fillMaxWidth(), minLines = 3)
            Text(stringResource(R.string.responder_know_file_help), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.outline)
            androidx.compose.foundation.layout.Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                AppOutlinedButton(onClick = { pickFile.launch("text/*") }, enabled = !busy) { Text(stringResource(R.string.responder_know_pick)) }
                AppButton(onClick = { viewModel.addKnowledgeText(title, text) { title = ""; text = "" } }, enabled = !busy && title.isNotBlank() && text.isNotBlank()) { Text(stringResource(R.string.responder_know_save)) }
            }
            OutlinedTextField(url, { url = it.take(500) }, label = { Text(stringResource(R.string.responder_know_url)) }, singleLine = true, modifier = Modifier.fillMaxWidth())
            AppOutlinedButton(onClick = { viewModel.addKnowledgeUrl(url) { url = "" } }, enabled = !busy && url.isNotBlank()) { Text(stringResource(R.string.responder_know_read_button)) }
        }
    }
}
