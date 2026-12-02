package com.dalilacom.app.ui.responder

import com.dalilacom.app.ui.common.AppButton
import com.dalilacom.app.ui.common.AppTextButton
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.dalilacom.app.R

/** The owner's team: staff who answer the customers (they see the conversations only). */
@Composable
internal fun TeamSection(state: ResponderUiState, viewModel: ResponderViewModel) {
    var name by remember { mutableStateOf("") }
    val busy = state.isBusy
    Card(Modifier.fillMaxWidth()) {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Text(stringResource(R.string.responder_team_title), style = MaterialTheme.typography.titleSmall)
            Text(stringResource(R.string.responder_team_help), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.outline)
            state.teamCode?.let {
                Text(stringResource(R.string.responder_team_code_help), style = MaterialTheme.typography.bodySmall)
                Text(it, fontWeight = FontWeight.Bold)
            }
            state.teamStaff.forEach { member ->
                Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                    Text(member.name, fontWeight = FontWeight.Bold)
                    Text(stringResource(if (member.inviteState == "LINKED") R.string.responder_team_linked else R.string.responder_team_pending), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.outline)
                    Row {
                        if (member.inviteState != "LINKED") AppTextButton(onClick = { viewModel.inviteTeamMember(member.id) }, enabled = !busy) { Text(stringResource(R.string.responder_team_new_code)) }
                        AppTextButton(onClick = { viewModel.removeTeamMember(member.id) }, enabled = !busy) { Text(stringResource(R.string.responder_team_remove), color = MaterialTheme.colorScheme.error) }
                    }
                }
            }
            OutlinedTextField(name, { name = it.take(80) }, label = { Text(stringResource(R.string.responder_team_name)) }, singleLine = true, modifier = Modifier.fillMaxWidth())
            AppButton(onClick = { viewModel.addTeamMember(name); name = "" }, enabled = !busy && name.trim().length >= 2) { Text(stringResource(R.string.responder_team_add)) }
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                Text(stringResource(R.string.responder_team_auto), Modifier.weight(1f))
                Switch(checked = state.status?.autoAssign == true, onCheckedChange = { viewModel.setAutoAssign(it) }, enabled = !busy)
            }
        }
    }
}
