package com.dalilacom.app.ui.responder

import com.dalilacom.app.ui.common.AppButton
import com.dalilacom.app.ui.common.AppOutlinedButton
import com.dalilacom.app.ui.common.AppTextButton
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.FilterChip
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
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
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import com.dalilacom.app.R
import com.dalilacom.app.data.network.AutoMessagesRequest
import com.dalilacom.app.data.network.ContactDetailsRequest
import com.dalilacom.app.data.network.ConversationDto
import com.dalilacom.app.data.network.ResponderStatusDto
import com.dalilacom.app.data.network.WorkingHoursDto
import com.dalilacom.app.ui.common.PersonAvatar
import com.dalilacom.app.ui.common.StatusChip
import java.time.DayOfWeek
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.time.format.FormatStyle
import java.time.format.TextStyle
import java.util.TimeZone

private fun shownTime(iso: String?): String = runCatching {
    DateTimeFormatter.ofLocalizedDateTime(FormatStyle.SHORT).withZone(ZoneId.systemDefault()).format(Instant.parse(iso))
}.getOrDefault("")

private val ARABIC_COMMA = Char(0x060C).toString() // written by its number: it is punctuation, not a text to translate

private fun splitTags(text: String) = text.split(",", ARABIC_COMMA, "\n").map { it.trim() }.filter { it.isNotEmpty() }

/** Everyone who wrote directly; one tap opens the whole conversation. */
@Composable
internal fun ConversationsTab(state: ResponderUiState, viewModel: ResponderViewModel) {
    val open = state.openConversation
    if (open != null) {
        ConversationThread(open, state.isBusy, viewModel, state)
        return
    }
    val context = LocalContext.current
    val saveFile = rememberLauncherForActivityResult(ActivityResultContracts.CreateDocument("text/csv")) { uri ->
        if (uri != null) viewModel.exportCustomers { bytes ->
            runCatching { context.contentResolver.openOutputStream(uri)?.use { it.write(bytes) } != null }.getOrDefault(false)
        }
    }
    Text(stringResource(R.string.responder_chat_intro), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.outline)
    Spacer(Modifier.height(8.dp))
    var query by remember { mutableStateOf(state.conversationQuery) }
    OutlinedTextField(query, { query = it }, label = { Text(stringResource(R.string.responder_chat_search)) }, singleLine = true, modifier = Modifier.fillMaxWidth())
    if (state.conversationTags.isNotEmpty()) {
        Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            state.conversationTags.forEach { tag ->
                FilterChip(selected = state.conversationTag == tag, onClick = { viewModel.filterByTag(tag) }, label = { Text(tag) })
            }
        }
    }
    val team = state.team
    if (team != null && team.staff.isNotEmpty()) {
        Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            FilterChip(selected = state.conversationAssigned == "none", onClick = { viewModel.filterByAssigned("none") }, label = { Text(stringResource(R.string.responder_team_unassigned)) })
            if (team.me != null) FilterChip(selected = state.conversationAssigned == team.me, onClick = { viewModel.filterByAssigned(team.me) }, label = { Text(stringResource(R.string.responder_team_mine)) })
            else team.staff.forEach { member -> FilterChip(selected = state.conversationAssigned == member.id, onClick = { viewModel.filterByAssigned(member.id) }, label = { Text(member.name) }) }
        }
    }
    var unreadOnly by remember { mutableStateOf(false) }
    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        FilterChip(selected = !unreadOnly, onClick = { unreadOnly = false }, label = { Text(stringResource(R.string.filter_all)) })
        FilterChip(selected = unreadOnly, onClick = { unreadOnly = true }, label = { Text(stringResource(R.string.filter_unread)) })
    }
    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        AppOutlinedButton(onClick = { viewModel.searchConversations(query) }) { Text(stringResource(R.string.responder_chat_refresh)) }
        if (!state.staffMode) AppOutlinedButton(onClick = { saveFile.launch("dalilacom-customers.csv") }, enabled = !state.isBusy) { Text(stringResource(R.string.responder_chat_export)) }
    }
    Spacer(Modifier.height(8.dp))
    BroadcastCard(state, viewModel)
    Spacer(Modifier.height(8.dp))
    val shownConversations = if (unreadOnly) state.conversations.filter { it.waiting > 0 } else state.conversations
    if (shownConversations.isEmpty() && !state.conversationsLoading) Text(stringResource(if (unreadOnly) R.string.filter_unread_none else R.string.responder_chat_none), color = MaterialTheme.colorScheme.outline)
    shownConversations.forEach { item ->
        Card(Modifier.fillMaxWidth().padding(vertical = 4.dp).clickable { viewModel.openConversation(item.id) }) {
            Row(Modifier.padding(12.dp), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                PersonAvatar(item.shownName)
                Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    Text(item.shownName, fontWeight = FontWeight.ExtraBold)
                    Text("${item.channel} · ${shownTime(item.lastMessageAt)}", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.outline)
                    Text(item.preview, maxLines = 2)
                    item.assignedName?.let { StatusChip(stringResource(R.string.responder_team_assigned_to, it), "neutral") }
                    if (item.waiting > 0) StatusChip(stringResource(R.string.responder_chat_waiting), "warn")
                    if (item.paused) StatusChip(stringResource(R.string.responder_chat_paused_here), "neutral")
                    val details = listOfNotNull(item.phone) + item.tags
                    if (details.isNotEmpty()) Text(details.joinToString(" · "), style = MaterialTheme.typography.bodySmall)
                }
            }
        }
    }
}

@Composable
private fun Bubble(text: String, mine: Boolean, label: String? = null) {
    Column(Modifier.fillMaxWidth(), horizontalAlignment = if (mine) Alignment.End else Alignment.Start) {
        Surface(
            shape = RoundedCornerShape(14.dp),
            border = BorderStroke(1.dp, if (mine) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.outlineVariant),
            modifier = Modifier.padding(vertical = 3.dp).widthIn(max = 300.dp),
        ) {
            Column(Modifier.padding(horizontal = 12.dp, vertical = 8.dp)) {
                if (label != null) Text(label, style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.outline)
                Text(text)
            }
        }
    }
}

@Composable
private fun ConversationThread(chat: ConversationDto, busy: Boolean, viewModel: ResponderViewModel, state: ResponderUiState) {
    AppTextButton(onClick = viewModel::closeConversation) { Text(stringResource(R.string.responder_chat_back)) }
    Card(Modifier.fillMaxWidth()) {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Text(chat.shownName, style = MaterialTheme.typography.titleMedium)
            Text(chat.channel, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.outline)
            StatusChip(stringResource(if (chat.paused) R.string.responder_chat_paused_here else R.string.responder_chat_active_here), if (chat.paused) "warn" else "ok")
            if (chat.paused && chat.pausedUntil != null) Text(stringResource(R.string.responder_chat_resumes, shownTime(chat.pausedUntil)), style = MaterialTheme.typography.bodySmall)
            AppOutlinedButton(onClick = { viewModel.pauseConversation(chat.id, if (chat.paused) 0 else null) }, enabled = !busy) {
                Text(stringResource(if (chat.paused) R.string.responder_chat_resume else R.string.responder_chat_pause))
            }
            AppTextButton(onClick = { viewModel.openConversation(chat.id) }) { Text(stringResource(R.string.responder_chat_refresh_one)) }
            AssignControl(chat, state, viewModel)
        }
    }
    Spacer(Modifier.height(10.dp))
    chat.messages.forEach { m ->
        if (m.message.isNotEmpty()) Bubble(m.message, mine = false)
        m.greetings.forEach { Bubble(it, mine = true, label = stringResource(R.string.responder_chat_automatic)) }
        m.reply?.let {
            Bubble(it, mine = true, label = if (m.status != "FAILED" && m.byOwner && m.staffName != null) m.staffName else stringResource(when {
                m.status == "FAILED" -> R.string.responder_chat_not_sent
                m.byOwner -> R.string.responder_chat_you
                else -> R.string.responder_chat_bot
            }))
        }
        Text(shownTime(m.createdAt), style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.outline)
    }
    Spacer(Modifier.height(10.dp))
    if (chat.canReply) {
        var reply by remember(chat.id) { mutableStateOf("") }
        OutlinedTextField(reply, { reply = it.take(2000) }, label = { Text(stringResource(R.string.responder_chat_reply)) }, modifier = Modifier.fillMaxWidth(), minLines = 2)
        // The text stays until the server accepted it.
        AppButton(onClick = { viewModel.sendInConversation(chat.id, reply) { reply = "" } }, enabled = !busy && reply.isNotBlank()) { Text(stringResource(R.string.responder_chat_send)) }
    } else {
        Text(stringResource(R.string.responder_chat_window_closed), color = MaterialTheme.colorScheme.outline)
    }
    Spacer(Modifier.height(16.dp))
    Text(stringResource(R.string.responder_chat_customer), style = MaterialTheme.typography.titleSmall)
    var name by remember(chat.id, chat.name) { mutableStateOf(chat.name.orEmpty()) }
    var phone by remember(chat.id, chat.phone) { mutableStateOf(chat.phone.orEmpty()) }
    var email by remember(chat.id, chat.email) { mutableStateOf(chat.email.orEmpty()) }
    val tagText = chat.tags.joinToString("$ARABIC_COMMA ")
    var tags by remember(chat.id, tagText) { mutableStateOf(tagText) }
    var note by remember(chat.id, chat.note) { mutableStateOf(chat.note) }
    OutlinedTextField(name, { name = it.take(80) }, label = { Text(stringResource(R.string.responder_chat_name)) }, placeholder = { Text(chat.authorName) }, modifier = Modifier.fillMaxWidth())
    OutlinedTextField(phone, { phone = it.take(20) }, label = { Text(stringResource(R.string.responder_chat_phone)) }, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Phone), modifier = Modifier.fillMaxWidth())
    OutlinedTextField(email, { email = it.take(120) }, label = { Text(stringResource(R.string.responder_chat_email)) }, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Email), modifier = Modifier.fillMaxWidth())
    OutlinedTextField(tags, { tags = it }, label = { Text(stringResource(R.string.responder_chat_tags)) }, modifier = Modifier.fillMaxWidth())
    OutlinedTextField(note, { note = it.take(1000) }, label = { Text(stringResource(R.string.responder_chat_note)) }, modifier = Modifier.fillMaxWidth(), minLines = 2)
    var confirmDelete by remember { mutableStateOf(false) }
    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        AppButton(onClick = { viewModel.saveContact(chat.id, ContactDetailsRequest(name.trim(), phone.trim(), email.trim(), note.trim(), splitTags(tags))) }, enabled = !busy) {
            Text(stringResource(R.string.responder_chat_save))
        }
        if (!state.staffMode) AppOutlinedButton(onClick = { confirmDelete = true }, enabled = !busy) { Text(stringResource(R.string.responder_chat_delete)) }
    }
    if (confirmDelete) {
        AlertDialog(
            onDismissRequest = { confirmDelete = false },
            text = { Text(stringResource(R.string.responder_chat_delete_confirm)) },
            confirmButton = { AppTextButton(onClick = { confirmDelete = false; viewModel.deleteContact(chat.id) }) { Text(stringResource(R.string.responder_chat_delete)) } },
            dismissButton = { AppTextButton(onClick = { confirmDelete = false }) { Text(stringResource(R.string.responder_chat_cancel)) } },
        )
    }
}

/** Only for an account with a shop: the AI reads its public shop page when the owner turns this on. */
/** One message to many customers: those who wrote on a direct conversation and did not ask to stop. */
@Composable
private fun BroadcastCard(state: ResponderUiState, viewModel: ResponderViewModel) {
    val info = state.broadcastInfo ?: return
    var open by remember { mutableStateOf(false) }
    var text by remember { mutableStateOf("") }
    var confirm by remember { mutableStateOf(false) }
    Card(Modifier.fillMaxWidth()) {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Row(Modifier.fillMaxWidth().clickable { open = !open }, verticalAlignment = Alignment.CenterVertically) {
                Text(stringResource(R.string.responder_bc_title), style = MaterialTheme.typography.titleSmall, modifier = Modifier.weight(1f))
                com.dalilacom.app.ui.common.FoldArrow(open)
            }
            if (open) {
                Text(stringResource(R.string.responder_bc_help), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.outline)
                if (state.conversationTag.isNotEmpty()) Text(stringResource(R.string.responder_bc_tag, state.conversationTag), style = MaterialTheme.typography.bodySmall)
                OutlinedTextField(text, { if (it.length <= 1000) text = it }, label = { Text(stringResource(R.string.responder_bc_hint)) }, minLines = 3, modifier = Modifier.fillMaxWidth())
                Text(stringResource(R.string.responder_bc_reaches, info.recipients), style = MaterialTheme.typography.bodySmall)
                AppButton(onClick = { confirm = true }, enabled = !state.isBusy && text.isNotBlank() && info.recipients > 0) { Text(stringResource(R.string.responder_bc_send)) }
                state.broadcastResult?.let { Text(stringResource(R.string.responder_bc_result, it.sent, it.failed, it.skipped), style = MaterialTheme.typography.bodySmall) }
            }
        }
    }
    if (confirm) AlertDialog(
        onDismissRequest = { confirm = false },
        text = { Text(stringResource(R.string.responder_bc_confirm)) },
        confirmButton = { AppTextButton(onClick = { confirm = false; viewModel.sendBroadcast(text.trim()); text = "" }) { Text(stringResource(R.string.responder_bc_send)) } },
        dismissButton = { AppTextButton(onClick = { confirm = false }) { Text(stringResource(R.string.responder_bc_cancel)) } },
    )
}

@Composable
internal fun StoreFactsCard(on: Boolean, busy: Boolean, onChange: (Boolean) -> Unit) {
    Card(Modifier.fillMaxWidth()) {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Text(stringResource(R.string.responder_store_title), style = MaterialTheme.typography.titleSmall)
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                Text(stringResource(R.string.responder_store_allow), Modifier.weight(1f))
                Switch(checked = on, onCheckedChange = onChange, enabled = !busy)
            }
            Text(stringResource(R.string.responder_store_help), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.outline)
        }
    }
}

/** The AI looks at pictures and listens to voice notes customers send; only the resulting text is kept. */
@Composable
internal fun MediaCard(status: ResponderStatusDto, busy: Boolean, onChange: (Boolean) -> Unit) {
    Card(Modifier.fillMaxWidth()) {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Text(stringResource(R.string.responder_media_title), style = MaterialTheme.typography.titleSmall)
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                Text(stringResource(R.string.responder_media_switch), Modifier.weight(1f))
                Switch(checked = status.mediaUnderstanding, onCheckedChange = onChange, enabled = !busy)
            }
            Text(stringResource(R.string.responder_media_help), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.outline)
        }
    }
}

/** A direct message asking to order or book gets the link of the owner's Dalilacom page. */
@Composable
internal fun OrderLinksCard(status: ResponderStatusDto, busy: Boolean, onChange: (Boolean, Boolean) -> Unit) {
    Card(Modifier.fillMaxWidth()) {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Text(stringResource(R.string.responder_links_title), style = MaterialTheme.typography.titleSmall)
            if (status.canLinkOrders || status.orderLinks) {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                    Text(stringResource(R.string.responder_links_orders), Modifier.weight(1f))
                    Switch(checked = status.orderLinks, onCheckedChange = { onChange(it, status.bookingLinks) }, enabled = !busy)
                }
            }
            if (status.canLinkBooking || status.bookingLinks) {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                    Text(stringResource(R.string.responder_links_booking), Modifier.weight(1f))
                    Switch(checked = status.bookingLinks, onCheckedChange = { onChange(status.orderLinks, it) }, enabled = !busy)
                }
            }
            Text(stringResource(R.string.responder_links_help), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.outline)
        }
    }
}

/** Stepping back when the owner writes, the welcome and away texts with the working hours, and asking for a number. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun AutoMessagesCard(status: ResponderStatusDto, busy: Boolean, onSave: (AutoMessagesRequest) -> Unit) {
    var pauseHours by remember(status.pauseHours) { mutableStateOf(status.pauseHours) }
    var welcome by remember(status.welcomeMessage) { mutableStateOf(status.welcomeMessage.orEmpty()) }
    var away by remember(status.awayMessage) { mutableStateOf(status.awayMessage.orEmpty()) }
    var ask by remember(status.contactQuestion) { mutableStateOf(status.contactQuestion.orEmpty()) }
    var story by remember(status.storyMentionReply) { mutableStateOf(status.storyMentionReply.orEmpty()) }
    var followOn by remember(status.followUpEnabled) { mutableStateOf(status.followUpEnabled) }
    var followHours by remember(status.followUpHours) { mutableStateOf(status.followUpHours.toString()) }
    var followText by remember(status.followUpMessage) { mutableStateOf(status.followUpMessage.orEmpty()) }
    var days by remember(status.workingHours) { mutableStateOf(status.workingHours?.days?.toSet() ?: (0..6).toSet()) }
    var from by remember(status.workingHours) { mutableStateOf(status.workingHours?.from ?: "09:00") }
    var to by remember(status.workingHours) { mutableStateOf(status.workingHours?.to ?: "18:00") }
    var zone by remember(status.timezone) { mutableStateOf(status.timezone ?: TimeZone.getDefault().id) }
    val locale = LocalConfiguration.current.locales[0]
    Card(Modifier.fillMaxWidth()) {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Text(stringResource(R.string.responder_auto_title), style = MaterialTheme.typography.titleSmall)
            Text(stringResource(R.string.responder_auto_pause), style = MaterialTheme.typography.bodySmall)
            FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                val choices = listOf(
                    0 to R.string.responder_auto_pause_never, 1 to R.string.responder_auto_pause_1, 6 to R.string.responder_auto_pause_6,
                    12 to R.string.responder_auto_pause_12, 24 to R.string.responder_auto_pause_24, 72 to R.string.responder_auto_pause_72,
                )
                choices.forEach { (hours, label) -> FilterChip(selected = pauseHours == hours, onClick = { pauseHours = hours }, label = { Text(stringResource(label)) }) }
            }
            OutlinedTextField(welcome, { welcome = it.take(900) }, label = { Text(stringResource(R.string.responder_auto_welcome)) }, modifier = Modifier.fillMaxWidth(), minLines = 2)
            Text(stringResource(R.string.responder_auto_welcome_help), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.outline)
            OutlinedTextField(away, { away = it.take(900) }, label = { Text(stringResource(R.string.responder_auto_away)) }, modifier = Modifier.fillMaxWidth(), minLines = 2)
            Text(stringResource(R.string.responder_auto_away_help), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.outline)
            Text(stringResource(R.string.responder_auto_days), style = MaterialTheme.typography.bodySmall)
            FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                (0..6).forEach { day -> // 0 = Sunday, as the server counts
                    FilterChip(
                        selected = day in days,
                        onClick = { days = if (day in days) days - day else days + day },
                        label = { Text(DayOfWeek.of(if (day == 0) 7 else day).getDisplayName(TextStyle.SHORT, locale)) },
                    )
                }
            }
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedTextField(from, { from = it.take(5) }, label = { Text(stringResource(R.string.responder_auto_from)) }, singleLine = true, modifier = Modifier.weight(1f))
                OutlinedTextField(to, { to = it.take(5) }, label = { Text(stringResource(R.string.responder_auto_to)) }, singleLine = true, modifier = Modifier.weight(1f))
            }
            OutlinedTextField(zone, { zone = it.take(64) }, label = { Text(stringResource(R.string.responder_auto_zone)) }, singleLine = true, modifier = Modifier.fillMaxWidth())
            OutlinedTextField(story, { story = it.take(900) }, label = { Text(stringResource(R.string.responder_auto_story)) }, modifier = Modifier.fillMaxWidth(), minLines = 2)
            Text(stringResource(R.string.responder_auto_story_help), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.outline)
            OutlinedTextField(ask, { ask = it.take(900) }, label = { Text(stringResource(R.string.responder_auto_ask)) }, modifier = Modifier.fillMaxWidth(), minLines = 2)
            Text(stringResource(R.string.responder_auto_ask_help), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.outline)
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                Text(stringResource(R.string.responder_auto_follow_on), Modifier.weight(1f))
                Switch(checked = followOn, onCheckedChange = { followOn = it }, enabled = !busy)
            }
            OutlinedTextField(followHours, { followHours = it.filter { c -> c.isDigit() }.take(2) }, label = { Text(stringResource(R.string.responder_auto_follow_hours)) }, singleLine = true, modifier = Modifier.fillMaxWidth())
            OutlinedTextField(followText, { followText = it.take(900) }, label = { Text(stringResource(R.string.responder_auto_follow_text)) }, modifier = Modifier.fillMaxWidth(), minLines = 2)
            Text(stringResource(R.string.responder_auto_follow_help), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.outline)
            AppOutlinedButton(
                onClick = { onSave(AutoMessagesRequest(pauseHours, welcome.trim(), away.trim(), ask.trim(), WorkingHoursDto(days.sorted(), from.trim(), to.trim()), zone.trim().ifEmpty { "UTC" }, followOn, (followHours.toIntOrNull() ?: 3).coerceIn(1, 23), followText.trim(), story.trim())) },
                enabled = !busy,
            ) { Text(stringResource(R.string.responder_chat_save)) }
        }
    }
}

/** In one conversation: the owner picks who answers it; a staff member takes it or lets it go. Nothing when the business has no staff for it. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun AssignControl(chat: ConversationDto, state: ResponderUiState, viewModel: ResponderViewModel) {
    val team = state.team ?: return
    if (team.staff.isEmpty()) return
    Text(
        chat.assignedName?.let { stringResource(R.string.responder_team_assigned_to, it) } ?: stringResource(R.string.responder_team_unassigned),
        style = MaterialTheme.typography.bodySmall,
    )
    if (team.me != null) {
        when {
            chat.assignedStaffId == team.me -> AppOutlinedButton(onClick = { viewModel.assignConversation(chat.id, null) }, enabled = !state.isBusy) { Text(stringResource(R.string.responder_team_release)) }
            chat.assignedStaffId == null -> AppButton(onClick = { viewModel.assignConversation(chat.id, team.me) }, enabled = !state.isBusy) { Text(stringResource(R.string.responder_team_take)) }
        }
        return
    }
    Text(stringResource(R.string.responder_team_who), style = MaterialTheme.typography.bodySmall)
    FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        FilterChip(selected = chat.assignedStaffId == null, onClick = { viewModel.assignConversation(chat.id, null) }, label = { Text(stringResource(R.string.responder_team_nobody)) })
        team.staff.forEach { member -> FilterChip(selected = chat.assignedStaffId == member.id, onClick = { viewModel.assignConversation(chat.id, member.id) }, label = { Text(member.name) }) }
    }
}

