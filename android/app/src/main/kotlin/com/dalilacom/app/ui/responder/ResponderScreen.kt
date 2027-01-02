package com.dalilacom.app.ui.responder

import com.dalilacom.app.ui.common.AppButton
import com.dalilacom.app.ui.common.AppOutlinedButton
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
import androidx.compose.ui.draw.clip
import androidx.compose.material3.Icon
import androidx.compose.material.icons.rounded.Check
import androidx.compose.material.icons.rounded.Lock
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.Checkbox
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.FilterChip
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Switch
import androidx.compose.material3.Tab
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.unit.dp
import androidx.lifecycle.viewmodel.compose.viewModel
import com.dalilacom.app.data.network.InboxItemDto
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.background
import com.dalilacom.app.ui.common.SkeletonList
import com.dalilacom.app.data.network.MetaPageDto
import com.dalilacom.app.data.network.ResponderStatusDto
import com.dalilacom.app.data.network.ResponderPlanDto
import com.dalilacom.app.data.network.CatalogPlanDto
import com.dalilacom.app.ui.pricing.PlanCard
import com.dalilacom.app.ui.ViewModelFactory

private val TAB_TITLES get() = listOf(AppStrings.get(R.string.s_90a91c96), AppStrings.get(R.string.s_53655660), AppStrings.get(R.string.s_b642dd5a), AppStrings.get(R.string.responder_chat_tab), AppStrings.get(R.string.s_a3e7dfc4), "جدولة منشور")

private fun statusLabel(status: String) = when (status) {
    "TRIAL" -> AppStrings.get(R.string.s_4e387930)
    "ACTIVE" -> AppStrings.get(R.string.s_89a4c18a)
    "FREE" -> AppStrings.get(R.string.responder_status_free)
    "EXPIRED" -> AppStrings.get(R.string.s_a6ed2a71)
    else -> AppStrings.get(R.string.s_439b0d4e)
}

private fun interactionLabel(status: String) = when (status) {
    "SENT" -> AppStrings.get(R.string.s_a549b16b)
    "NEEDS_REVIEW" -> AppStrings.get(R.string.s_4b028e52)
    "FAILED" -> AppStrings.get(R.string.s_ee5aea07)
    else -> AppStrings.get(R.string.s_d7359b3c)
}

/** Why a message was not answered, or what is missing from an answer. Other values are technical and stay hidden. */
private fun reasonText(reason: String?): Int? = when (reason) {
    "complaint" -> R.string.responder_reason_complaint
    "ai_unavailable" -> R.string.responder_reason_ai_unavailable
    "ai_requires_plan" -> R.string.responder_reason_ai_plan
    "ai_quota_exhausted" -> R.string.responder_reason_ai_quota
    "no_matching_rule" -> R.string.responder_reason_no_rule
    "basic_plan_required" -> R.string.responder_reason_no_plan
    "responder_disabled" -> R.string.responder_reason_disabled
    "comment_hidden" -> R.string.responder_reason_hidden
    "hide_failed" -> R.string.responder_reason_hide_failed
    "unsupported_content" -> R.string.responder_reason_attachment
    "youtube_daily_limit" -> R.string.responder_reason_yt_limit
    "plan_connection_limit" -> R.string.responder_reason_limit
    "private_reply_failed" -> R.string.responder_reason_private_failed
    "plan_replies_limit" -> R.string.responder_reason_plan_replies
    "general_reply" -> R.string.responder_reason_general
    "general_reply_public" -> R.string.responder_reason_general_public
    "general_reply_once" -> R.string.responder_reason_general_once
    "general_reply_ignored" -> R.string.responder_reason_general_ignored
    "paused" -> R.string.responder_reason_paused
    "handled_by_owner" -> R.string.responder_reason_handled
    "story_mention" -> R.string.responder_reason_story
    "message_deleted" -> R.string.responder_reason_deleted
    "flow" -> R.string.responder_reason_flow
    "flow_done" -> R.string.responder_reason_flow_done
    "follow_up" -> R.string.responder_reason_follow_up
    "broadcast" -> R.string.responder_reason_broadcast
    "opted_out" -> R.string.responder_reason_opted_out
    "order_link" -> R.string.responder_reason_order_link
    "booking_link" -> R.string.responder_reason_booking_link
    else -> null
}

@Composable
fun ResponderScreen(
    factory: ViewModelFactory,
    /** Null inside the section frame, which already shows the back button and the title. */
    onBack: (() -> Unit)? = null,
    onOpenWallet: () -> Unit,
    /** A plan's payment page (PayPal, card or bank transfer), when the wallet does not cover it. */
    onPayPlan: (String) -> Unit = {},
    /** Come back from the browser through dalilacom://responder/meta (null unless we were sent there). */
    metaOk: Boolean? = null,
    metaConnectionId: String? = null,
    /** Several Pages: the server sent the session so the merchant picks inside the app. */
    metaSessionId: String? = null,
    /** The return is about a YouTube channel (signed in with Google), not a Facebook Page. */
    linkedYoutube: Boolean = false,
) {
    val viewModel: ResponderViewModel = viewModel(factory = factory)
    val state by viewModel.uiState.collectAsState()
    LaunchedEffect(state.payPlanId) { state.payPlanId?.let { viewModel.payPlanOpened(); onPayPlan(it) } }

    // The browser handed the flow back: either it already connected a Page, or it wants the app to pick one.
    LaunchedEffect(metaOk, metaConnectionId) {
        if (metaOk != null) viewModel.onMetaReturned(metaOk, metaConnectionId, linkedYoutube)
    }
    LaunchedEffect(metaSessionId) {
        metaSessionId?.let { viewModel.loadMetaSession(it) }
    }
    // A start request produced a dialog URL: show it inside the app, then forget it so a redraw doesn't reopen it.
    var loginUrl by remember { mutableStateOf<String?>(null) }
    LaunchedEffect(state.metaAuthUrl) {
        state.metaAuthUrl?.let {
            loginUrl = it
            viewModel.consumeMetaAuthUrl()
        }
    }
    // Google refuses to sign anyone in inside an app's own page, so YouTube's link goes to the phone's browser.
    val context = androidx.compose.ui.platform.LocalContext.current
    LaunchedEffect(state.youtubeAuthUrl) {
        state.youtubeAuthUrl?.let {
            viewModel.consumeYoutubeAuthUrl()
            runCatching { context.startActivity(android.content.Intent(android.content.Intent.ACTION_VIEW, android.net.Uri.parse(it))) }
        }
    }
    loginUrl?.let { MetaLoginWebView(url = it, onClose = { loginUrl = null }) }

    Column(modifier = Modifier.fillMaxSize()) {
        if (onBack != null) Row(
            modifier = Modifier.fillMaxWidth().padding(horizontal = 8.dp, vertical = 4.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            AppTextButton(onClick = onBack) { Text(AppStrings.get(R.string.s_328ddce5)) }
            Text(AppStrings.get(R.string.s_2136e58d), style = MaterialTheme.typography.titleLarge, color = MaterialTheme.colorScheme.primary)
        }
        androidx.compose.material3.ScrollableTabRow(selectedTabIndex = state.tab, edgePadding = 8.dp) {
            TAB_TITLES.forEachIndexed { index, title ->
                Tab(selected = state.tab == index, onClick = { viewModel.setTab(index) }, text = { Text(title) })
            }
        }

        if (state.isLoading && state.status == null) {
            SkeletonList(4)
            return@Column
        }

        Column(modifier = Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(start = 16.dp, end = 16.dp, top = 16.dp, bottom = 120.dp)) { // room at the end so the floating buttons never sit on the last card
            state.error?.let { Text(it, color = MaterialTheme.colorScheme.error) }
            state.info?.let { Text(it, color = MaterialTheme.colorScheme.primary) }
            if (state.needsTopUp) {
                Spacer(Modifier.height(6.dp))
                AppOutlinedButton(onClick = onOpenWallet) { Text(AppStrings.get(R.string.s_f85fd2a4)) }
            }
            if (state.error != null || state.info != null) Spacer(Modifier.height(10.dp))

            when (state.tab) {
                0 -> {
                    OverviewTab(state.status, state.stats, state.plans, state.isBusy, onChoosePlan = viewModel::choosePlan, onSaveProfile = viewModel::saveProfile, onPower = viewModel::setPower)
                    state.status?.let {
                        Spacer(Modifier.height(16.dp))
                        if (it.hasShop) {
                            StoreFactsCard(it.storeFacts, state.isBusy, viewModel::setStoreFacts)
                            Spacer(Modifier.height(16.dp))
                        }
                        // only what the account can take right now; a switch already on stays, so it can be turned off
                        if (it.canLinkOrders || it.canLinkBooking || it.orderLinks || it.bookingLinks) {
                            OrderLinksCard(it, state.isBusy, viewModel::setOrderLinks)
                            Spacer(Modifier.height(16.dp))
                        }
                        KnowledgeSection(state, viewModel)
                        Spacer(Modifier.height(16.dp))
                        if (it.canUnderstandMedia || it.mediaUnderstanding) {
                            MediaCard(it, state.isBusy, viewModel::setMediaUnderstanding)
                            Spacer(Modifier.height(16.dp))
                        }
                        TeamSection(state, viewModel)
                        Spacer(Modifier.height(16.dp))
                        IntegrationsSection(state, viewModel)
                        Spacer(Modifier.height(16.dp))
                        AutoMessagesCard(it, state.isBusy, viewModel::saveAutoMessages)
                    }
                }
                1 -> ChannelsTab(state, viewModel)
                2 -> RulesTab(state, viewModel)
                CONVERSATIONS_TAB -> ConversationsTab(state, viewModel)
                SCHEDULE_TAB -> ScheduleTab(state, viewModel)
                else -> InboxTab(state.inbox, state.isBusy, onSend = viewModel::sendReply)
            }
        }
    }
}

@Composable
private fun OverviewTab(
    status: ResponderStatusDto?,
    stats: com.dalilacom.app.data.network.ResponderStatsDto?,
    plans: List<ResponderPlanDto>,
    busy: Boolean,
    onChoosePlan: (ResponderPlanDto, String?) -> Unit,
    onSaveProfile: (String, String, String, String, String) -> Unit,
    onPower: (Boolean) -> Unit,
) {
    if (status == null) {
        Text(AppStrings.get(R.string.s_8c818f60))
        return
    }
    if (status.onFreePlan) {
        PlanBanner(status.planLimits, status.privateRepliesUsed, status.privateReplyLimit)
        Spacer(Modifier.height(12.dp))
    }
    Card(modifier = Modifier.fillMaxWidth()) {
        Column(Modifier.padding(16.dp)) {
            Text(AppStrings.get(R.string.intro_responder_title), style = MaterialTheme.typography.titleMedium, color = MaterialTheme.colorScheme.primary)
            Spacer(Modifier.height(6.dp))
            Text(AppStrings.get(R.string.intro_responder_body), style = MaterialTheme.typography.bodyMedium)
        }
    }
    Spacer(Modifier.height(12.dp))
    if (!status.running && status.enabled) {
        Card(modifier = Modifier.fillMaxWidth()) {
            Column(Modifier.padding(16.dp)) {
                Text(AppStrings.get(R.string.responder_no_active_plan), style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
        }
        Spacer(Modifier.height(12.dp))
    }
    Card(modifier = Modifier.fillMaxWidth()) {
        Column(Modifier.padding(16.dp)) {
            Text(AppStrings.get(R.string.fmt_status, statusLabel(status.status)), style = MaterialTheme.typography.titleMedium)
            val until = (if (status.status == "TRIAL") status.trialEndsAt else status.periodEnd)?.take(10)
            if (until != null && status.running) Text(AppStrings.get(R.string.fmt_ends_on, until))
            else if (status.status == "ACTIVE" && !status.onFreePlan) Text(stringResource(R.string.responder_permanent))
            if (status.running || !status.enabled) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text(stringResource(R.string.responder_power_title), Modifier.weight(1f))
                    Switch(checked = status.enabled, onCheckedChange = onPower, enabled = !busy)
                }
                Text(stringResource(if (status.enabled) R.string.responder_power_help else R.string.responder_power_off), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
            Text(AppStrings.get(R.string.fmt_your_balance, com.dalilacom.app.data.network.Usd.text(status.balance)))
            if (status.aiReplyLimit > 0) Text(AppStrings.get(R.string.fmt_ai_replies, status.aiRepliesUsed, status.aiReplyLimit))
            if (stats != null && status.running) Text(AppStrings.get(R.string.fmt_responder_stats, stats.sent, stats.needsReview, stats.failed), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            if (stats != null && status.running) {
                Text(AppStrings.get(R.string.responder_unmatched_count, stats.unmatchedCount), style = MaterialTheme.typography.bodySmall)
                stats.topRules.forEach { Text(AppStrings.get(R.string.responder_rule_usage, it.name, it.count), style = MaterialTheme.typography.bodySmall) }
                if (stats.perDay.isNotEmpty()) ReportDetails(stats)
                if (stats.unmatchedSamples.isNotEmpty()) {
                    Text(AppStrings.get(R.string.responder_unmatched_samples), style = MaterialTheme.typography.labelMedium)
                    stats.unmatchedSamples.forEach { Text("• ${it.message}", style = MaterialTheme.typography.bodySmall, maxLines = 2) }
                }
            }
        }
    }

    Spacer(Modifier.height(16.dp))
    Text(AppStrings.get(R.string.responder_plans_title), style = MaterialTheme.typography.titleMedium, color = MaterialTheme.colorScheme.primary)
    Spacer(Modifier.height(8.dp))
    if (plans.isEmpty()) {
        Text(AppStrings.get(R.string.pricing_empty), color = MaterialTheme.colorScheme.onSurfaceVariant)
    } else {
        plans.forEach { plan ->
            val active = status.activePlans.any { it.id == plan.id }
            val action = when {
                active -> null
                plan.priceCredits == null -> null
                plan.trialAvailable -> AppStrings.get(R.string.responder_plan_trial)
                else -> AppStrings.get(R.string.pricing_subscribe)
            }
            if (active) Text(AppStrings.get(R.string.responder_plan_current), style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.primary, modifier = Modifier.padding(bottom = 4.dp))
            PlanCard(
                plan = CatalogPlanDto(
                    id = plan.id, service = plan.service, name = plan.name, description = plan.description,
                    durationDays = plan.durationDays, trialDays = if (plan.trialAvailable) plan.trialDays else 0, priceCredits = plan.priceCredits,
                    priceFrom = plan.priceFrom, discountPercent = plan.discountPercent, discountEndsAt = plan.discountEndsAt, originalPriceCredits = plan.originalPriceCredits, features = plan.features, source = "catalog",
                ),
                creditName = status.creditName,
                actionLabel = action,
                busy = busy,
                onAction = { onChoosePlan(plan, null) },
            )
            plan.offers.forEach { offer ->
                Text("${offer.text} · ${AppStrings.get(R.string.responder_offer_bonus_days, offer.bonusDays)}", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.padding(horizontal = 8.dp, vertical = 4.dp))
                AppOutlinedButton(onClick = { onChoosePlan(plan, offer.id) }, enabled = !busy && plan.priceCredits != null, modifier = Modifier.fillMaxWidth()) { Text(AppStrings.get(R.string.responder_buy_offer)) }
            }
            Spacer(Modifier.height(10.dp))
        }
    }

    Spacer(Modifier.height(16.dp))
    var description by remember(status.businessDescription) { mutableStateOf(status.businessDescription.orEmpty()) }
    var tone by remember(status.tone) { mutableStateOf(status.tone.orEmpty()) }
    Text(AppStrings.get(R.string.s_dc09c826), style = MaterialTheme.typography.titleSmall)
    OutlinedTextField(description, { description = it }, label = { Text(AppStrings.get(R.string.s_04230bfd)) }, modifier = Modifier.fillMaxWidth(), minLines = 3, placeholder = { Hint(stringResource(R.string.ph_biz_desc)) })
    OutlinedTextField(tone, { tone = it }, label = { Text(AppStrings.get(R.string.s_6d05e053)) }, modifier = Modifier.fillMaxWidth(), placeholder = { Hint(stringResource(R.string.ph_tone)) })
    // What to do with a message no rule matches.
    var fallbackMode by remember(status.fallbackMode) { mutableStateOf(status.fallbackMode) }
    var fallbackReply by remember(status.fallbackReply) { mutableStateOf(status.fallbackReply.orEmpty()) }
    Spacer(Modifier.height(8.dp))
    Text(AppStrings.get(R.string.responder_fallback_title), style = MaterialTheme.typography.labelLarge)
    androidx.compose.foundation.layout.Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        androidx.compose.material3.FilterChip(selected = fallbackMode == "OFF", onClick = { fallbackMode = "OFF" }, label = { Text(AppStrings.get(R.string.responder_fallback_off)) })
        androidx.compose.material3.FilterChip(selected = fallbackMode == "AI", onClick = { fallbackMode = "AI" }, label = { Text(AppStrings.get(R.string.responder_fallback_ai)) })
        androidx.compose.material3.FilterChip(selected = fallbackMode == "TEMPLATE", onClick = { fallbackMode = "TEMPLATE" }, label = { Text(AppStrings.get(R.string.responder_fallback_text)) })
    }
    if (fallbackMode == "TEMPLATE") {
        OutlinedTextField(fallbackReply, { fallbackReply = it }, label = { Text(AppStrings.get(R.string.responder_fallback_reply)) }, modifier = Modifier.fillMaxWidth(), minLines = 2, placeholder = { Hint(stringResource(R.string.ph_fallback)) })
    }
    Spacer(Modifier.height(8.dp))
    val separator = stringResource(R.string.list_separator)
    var hideWords by remember(status.hideWords) { mutableStateOf(status.hideWords.joinToString(separator)) }
    OutlinedTextField(hideWords, { hideWords = it }, label = { Text(stringResource(R.string.responder_hide_words)) }, modifier = Modifier.fillMaxWidth(), placeholder = { Hint(stringResource(R.string.responder_hide_words_hint)) })
    Text(stringResource(R.string.responder_hide_words_help), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.outline)
    Spacer(Modifier.height(8.dp))
    AppOutlinedButton(onClick = { onSaveProfile(description, tone, fallbackMode, fallbackReply, hideWords) }, enabled = !busy) { Text(AppStrings.get(R.string.s_56ee6e0d)) }
}

@Composable
private fun ChannelsTab(
    state: ResponderUiState,
    viewModel: ResponderViewModel,
) {
    val channels = state.channels.sortedByDescending { it.driver == "FACEBOOK" } // Facebook first
    val connections = state.connections
    val busy = state.isBusy

    FacebookCard(state, viewModel)

    Spacer(Modifier.height(16.dp))
    Text(AppStrings.get(R.string.s_53bd39b7), style = MaterialTheme.typography.titleMedium)
    Spacer(Modifier.height(8.dp))
    channels.forEach { channel ->
        var expanded by remember { mutableStateOf(false) }
        val values = remember { mutableStateOf(mapOf<String, String>()) }
        Card(modifier = Modifier.fillMaxWidth().padding(vertical = 4.dp)) {
            Column(Modifier.padding(12.dp)) {
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                    Text(channel.name, style = MaterialTheme.typography.titleSmall)
                    if (channel.connectable) {
                        AppTextButton(onClick = { expanded = !expanded }) { Text(if (expanded) AppStrings.get(R.string.s_5bf826c5) else AppStrings.get(R.string.s_c91b0e1d)) }
                    } else {
                        Text(AppStrings.get(R.string.s_f008af11), color = MaterialTheme.colorScheme.outline)
                    }
                }
                // Facebook and Instagram are meant to be connected by signing in, not by pasting a
                // token — the fields stay available as a manual fallback only.
                if (expanded && channel.connectable && channel.driver == "YOUTUBE") {
                    Text(stringResource(R.string.responder_yt_help), style = MaterialTheme.typography.bodySmall)
                    Spacer(Modifier.height(8.dp))
                    AppButton(onClick = { viewModel.startYoutubeOAuth() }, enabled = !busy && !state.metaLoading, modifier = Modifier.fillMaxWidth()) { Text(stringResource(R.string.responder_yt_connect)) }
                    Spacer(Modifier.height(6.dp))
                    Text(stringResource(R.string.responder_yt_consent), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.outline)
                } else if (expanded && channel.connectable) {
                    if (channel.key == "facebook" || channel.key == "instagram") {
                        Text(
                            AppStrings.get(R.string.s_a26cb7f2),
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.outline,
                        )
                        Spacer(Modifier.height(6.dp))
                    }
                    channel.fields.forEach { field ->
                        OutlinedTextField(
                            value = values.value[field.key].orEmpty(),
                            onValueChange = { values.value = values.value + (field.key to it) },
                            label = { Text(field.label) },
                            modifier = Modifier.fillMaxWidth(),
                            singleLine = true,
                            visualTransformation = if (field.secret) PasswordVisualTransformation() else VisualTransformation.None,
                        )
                    }
                    Spacer(Modifier.height(8.dp))
                    AppButton(
                        onClick = { viewModel.connect(channel.id, values.value.filterValues { it.isNotBlank() }) },
                        enabled = !busy,
                    ) { Text(AppStrings.get(R.string.s_2a837234)) }
                }
            }
        }
    }

    Spacer(Modifier.height(16.dp))
    Text(AppStrings.get(R.string.s_1be55892), style = MaterialTheme.typography.titleMedium)
    if (connections.isEmpty()) Text(AppStrings.get(R.string.s_57833160), color = MaterialTheme.colorScheme.outline)
    var confirmDeleteId by remember { mutableStateOf<String?>(null) }
    confirmDeleteId?.let { id ->
        androidx.compose.material3.AlertDialog(
            onDismissRequest = { confirmDeleteId = null },
            title = { Text(stringResource(R.string.conn_delete_title)) },
            text = { Text(stringResource(R.string.conn_delete_body)) },
            confirmButton = { AppTextButton(onClick = { viewModel.deleteConnection(id); confirmDeleteId = null }) { Text(stringResource(R.string.conn_delete), color = MaterialTheme.colorScheme.error) } },
            dismissButton = { AppTextButton(onClick = { confirmDeleteId = null }) { Text(stringResource(R.string.rule_cancel_edit)) } },
        )
    }
    connections.forEach { connection ->
        Card(modifier = Modifier.fillMaxWidth().padding(vertical = 4.dp)) {
            Column(Modifier.padding(12.dp)) {
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                    Text("${connection.channel}${(connection.accountName ?: connection.externalAccountId)?.let { " — $it" } ?: ""}")
                    Switch(checked = connection.isActive, onCheckedChange = { viewModel.toggleConnection(connection.id, it) })
                }
                connection.hookUrl?.let { Text(AppStrings.get(R.string.fmt_hook_url, it), style = MaterialTheme.typography.bodySmall) }
                connection.embedCode?.let {
                    Text(stringResource(R.string.responder_embed_help), style = MaterialTheme.typography.bodySmall)
                    androidx.compose.foundation.text.selection.SelectionContainer { Text(it, style = MaterialTheme.typography.bodySmall, fontWeight = androidx.compose.ui.text.font.FontWeight.Bold) }
                    Text(stringResource(R.string.responder_embed_note), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.outline)
                }
                AppTextButton(onClick = { confirmDeleteId = connection.id }) { Text(stringResource(R.string.conn_delete), color = MaterialTheme.colorScheme.error) }
            }
        }
    }
}

/**
 * "Log in with Facebook" (section 7/23): the merchant signs in to Facebook, grants access to a Page,
 * and we store the Page token ourselves — nothing is copied out of the Meta dashboard.
 */
@Composable
private fun FacebookCard(state: ResponderUiState, viewModel: ResponderViewModel) {
    val status = state.metaStatus
    Card(modifier = Modifier.fillMaxWidth()) {
        Column(Modifier.padding(16.dp)) {
            Text(AppStrings.get(R.string.s_9aa19dc9), style = MaterialTheme.typography.titleMedium)
            Text(
                AppStrings.get(R.string.s_8c7eace2),
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.outline,
            )
            Spacer(Modifier.height(10.dp))

            when {
                status == null -> Text(AppStrings.get(R.string.s_d036d6bd))
                !status.available -> Text(
                    AppStrings.get(R.string.s_b89a6549) +
                        AppStrings.get(R.string.s_a3836012),
                    color = MaterialTheme.colorScheme.error,
                )
                else -> {
                    AppButton(
                        onClick = { viewModel.startMetaOAuth() },
                        enabled = !state.metaLoading && !state.isBusy,
                        modifier = Modifier.fillMaxWidth(),
                    ) { Text(AppStrings.get(R.string.s_9aa19dc9)) }
                }
            }

            if (state.metaLoading) {
                Spacer(Modifier.height(10.dp))
                CircularProgressIndicator()
            }

            // The browser came back with several Pages: pick one here, inside the app.
            if (state.metaPages.isNotEmpty()) {
                Spacer(Modifier.height(12.dp))
                Text(AppStrings.get(R.string.s_6310b20d), style = MaterialTheme.typography.titleSmall)
                state.metaPages.forEach { page: MetaPageDto ->
                    Card(modifier = Modifier.fillMaxWidth().padding(vertical = 4.dp)) {
                        Column(Modifier.padding(12.dp)) {
                            Text(page.name.ifBlank { page.id }, style = MaterialTheme.typography.bodyLarge)
                            Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.padding(top = 6.dp)) {
                                AppButton(
                                    onClick = { viewModel.completeMetaOAuth(page.id, "FACEBOOK") },
                                    enabled = !state.metaLoading,
                                ) { Text(AppStrings.get(R.string.s_21019a65)) }
                                if (page.hasInstagram) {
                                    AppOutlinedButton(
                                        onClick = { viewModel.completeMetaOAuth(page.id, "INSTAGRAM") },
                                        enabled = !state.metaLoading,
                                    ) {
                                        Text(page.instagramUsername?.let { AppStrings.get(R.string.fmt_connect_ig, it) } ?: AppStrings.get(R.string.s_02cdc94a))
                                    }
                                }
                            }
                        }
                    }
                }
                AppTextButton(onClick = { viewModel.clearMetaPages() }) { Text(AppStrings.get(R.string.s_e776b020)) }
            }
        }
    }
}

@Composable
private fun RulesTab(state: ResponderUiState, viewModel: ResponderViewModel) {
    val rules = state.rules
    val busy = state.isBusy
    var name by remember { mutableStateOf("") }
    var keywords by remember { mutableStateOf("") }
    var mode by remember { mutableStateOf("FIXED") }
    var template by remember { mutableStateOf("") }
    var instructions by remember { mutableStateOf("") }
    var priority by remember { mutableStateOf("0") }
    var editingId by remember { mutableStateOf<String?>(null) }
    var appliesTo by remember { mutableStateOf("ALL") }
    var privateReply by remember { mutableStateOf("") }
    val generalPublicDefault = stringResource(R.string.responder_general_public_default)
    val generalPrivateDefault = stringResource(R.string.responder_general_private_default)
    var generalOn by remember { mutableStateOf(true) }
    var generalPublic by remember { mutableStateOf(generalPublicDefault) }
    var generalPrivate by remember { mutableStateOf(generalPrivateDefault) }
    var buttons by remember { mutableStateOf("") }
    var variants by remember { mutableStateOf("") }
    fun clearForm() {
        editingId = null; name = ""; keywords = ""; template = ""; instructions = ""; priority = "0"; appliesTo = "ALL"; privateReply = ""; buttons = ""; variants = ""; mode = "FIXED"
        generalOn = true; generalPublic = generalPublicDefault; generalPrivate = generalPrivateDefault
    }
    val separator = stringResource(R.string.list_separator)

    FlowsSection(state, viewModel)
    Spacer(Modifier.height(16.dp))

    if (editingId == null && state.templates.isNotEmpty()) {
        var groupKey by remember { mutableStateOf<String?>(null) }
        Text(stringResource(R.string.responder_templates_title), style = MaterialTheme.typography.titleMedium)
        Text(stringResource(R.string.responder_templates_help), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.outline)
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth().horizontalScroll(rememberScrollState())) {
            state.templates.forEach { group -> FilterChip(selected = groupKey == group.key, onClick = { groupKey = if (groupKey == group.key) null else group.key }, label = { Text(group.title) }) }
        }
        state.templates.firstOrNull { it.key == groupKey }?.rules?.forEach { example ->
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                Text(example.name, modifier = Modifier.weight(1f))
                AppTextButton(onClick = {
                    clearForm()
                    name = example.name; keywords = example.keywords.joinToString(separator); template = example.reply; privateReply = example.privateReply
                    viewModel.selectPosts(emptyList())
                }) { Text(stringResource(R.string.responder_template_use)) }
            }
        }
        Spacer(Modifier.height(12.dp))
    }

    Text(if (editingId != null) stringResource(R.string.rule_editing) else AppStrings.get(R.string.s_c9fbbd3c), style = MaterialTheme.typography.titleMedium)
    OutlinedTextField(name, { name = it }, label = { Text(AppStrings.get(R.string.s_5ffc2bb8)) }, modifier = Modifier.fillMaxWidth(), singleLine = true, placeholder = { Hint(stringResource(R.string.ph_rule_name)) })
    OutlinedTextField(keywords, { keywords = it }, label = { Text(AppStrings.get(R.string.s_d82b4deb)) }, modifier = Modifier.fillMaxWidth(), placeholder = { Hint(stringResource(R.string.ph_rule_keys)) })
    OutlinedTextField(priority, { priority = it.filter { c -> c == '-' || c.isDigit() }.take(5) }, label = { Text(AppStrings.get(R.string.responder_priority)) }, modifier = Modifier.fillMaxWidth(), singleLine = true, placeholder = { Hint(AppStrings.get(R.string.responder_priority_help)) })
    Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.padding(vertical = 6.dp)) {
        FilterChip(selected = mode == "FIXED", onClick = { mode = "FIXED" }, label = { Text(AppStrings.get(R.string.s_38ceca24)) })
        FilterChip(selected = mode == "AI", onClick = { mode = "AI" }, label = { Text(AppStrings.get(R.string.s_ec6d9289)) })
    }
    if (mode == "FIXED") {
        OutlinedTextField(template, { template = it }, label = { Text(AppStrings.get(R.string.s_a5e584ae)) }, modifier = Modifier.fillMaxWidth(), minLines = 2, placeholder = { Hint(stringResource(R.string.ph_rule_reply)) })
    } else {
        OutlinedTextField(instructions, { instructions = it }, label = { Text(AppStrings.get(R.string.s_54b49c02)) }, modifier = Modifier.fillMaxWidth(), minLines = 2, placeholder = { Hint(stringResource(R.string.ph_rule_ai)) })
        OutlinedTextField(template, { template = it }, label = { Text(AppStrings.get(R.string.s_faa866bc)) }, modifier = Modifier.fillMaxWidth(), placeholder = { Hint(stringResource(R.string.ph_rule_fallback)) })
    }
    Text(stringResource(R.string.responder_applies_title), style = MaterialTheme.typography.labelLarge, modifier = Modifier.padding(top = 8.dp))
    Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth().horizontalScroll(rememberScrollState())) {
        listOf("ALL" to R.string.responder_applies_all, "COMMENT" to R.string.responder_applies_comments, "MESSAGE" to R.string.responder_applies_messages).forEach { (value, label) ->
            FilterChip(selected = appliesTo == value, onClick = { appliesTo = value }, label = { Text(stringResource(label)) })
        }
    }
    OutlinedTextField(variants, { variants = it }, label = { Text(stringResource(R.string.responder_variants)) }, modifier = Modifier.fillMaxWidth(), minLines = 2)
    OutlinedTextField(privateReply, { privateReply = it.take(1000) }, label = { Text(stringResource(R.string.responder_private_reply)) }, modifier = Modifier.fillMaxWidth(), minLines = 2)
    Row(Modifier.fillMaxWidth().padding(top = 8.dp), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
        Text(stringResource(R.string.responder_general_title), style = MaterialTheme.typography.labelLarge, modifier = Modifier.weight(1f))
        Switch(checked = generalOn, onCheckedChange = { generalOn = it })
    }
    Text(stringResource(R.string.responder_general_help), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.outline)
    if (generalOn) {
        OutlinedTextField(generalPublic, { generalPublic = it.take(1000) }, label = { Text(stringResource(R.string.responder_general_public)) }, modifier = Modifier.fillMaxWidth(), minLines = 2)
        OutlinedTextField(generalPrivate, { generalPrivate = it.take(1000) }, label = { Text(stringResource(R.string.responder_general_private)) }, modifier = Modifier.fillMaxWidth(), minLines = 2)
    }
    OutlinedTextField(buttons, { buttons = it }, label = { Text(stringResource(R.string.responder_buttons)) }, modifier = Modifier.fillMaxWidth())
    Text(stringResource(R.string.responder_buttons_help), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.outline)
    val socialConnections = state.connections.filter { it.supportsPosts }
    if (socialConnections.isNotEmpty()) {
        Spacer(Modifier.height(10.dp))
        Text(AppStrings.get(R.string.s_ca70f840), style = MaterialTheme.typography.titleSmall)
        Text(AppStrings.get(R.string.s_e0501ddf), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.outline)
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.padding(vertical = 6.dp)) {
            socialConnections.forEach { connection ->
                FilterChip(
                    selected = state.postsConnectionId == connection.id,
                    onClick = { viewModel.loadPosts(connection.id) },
                    label = { Text(connection.channel) },
                )
            }
        }
        if (state.postsLoading) CircularProgressIndicator()
        val uriHandler = androidx.compose.ui.platform.LocalUriHandler.current
        state.posts.forEach { post ->
            Card(modifier = Modifier.fillMaxWidth().padding(vertical = 4.dp)) {
                Row(
                    modifier = Modifier.fillMaxWidth().padding(8.dp),
                    verticalAlignment = Alignment.Top,
                ) {
                    Checkbox(checked = post.id in state.selectedPostIds, onCheckedChange = { viewModel.togglePost(post.id) })
                    post.image?.takeIf { it.startsWith("https://") }?.let {
                        coil.compose.AsyncImage(
                            model = it,
                            contentDescription = null,
                            contentScale = androidx.compose.ui.layout.ContentScale.Crop,
                            modifier = Modifier.size(84.dp).clip(androidx.compose.foundation.shape.RoundedCornerShape(8.dp)),
                        )
                        Spacer(Modifier.width(8.dp))
                    }
                    Column(Modifier.weight(1f)) {
                        Text(post.text, style = MaterialTheme.typography.bodyMedium)
                        post.createdAt?.take(16)?.replace("T", " ")?.let { Text(it, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.outline) }
                        post.url?.takeIf { it.startsWith("https://") }?.let { link ->
                            Text(
                                AppStrings.get(R.string.open_post),
                                style = MaterialTheme.typography.bodySmall,
                                color = MaterialTheme.colorScheme.primary,
                                modifier = Modifier.padding(top = 4.dp).clickable { uriHandler.openUri(link) },
                            )
                        }
                    }
                }
            }
        }
        if (state.selectedPostIds.isNotEmpty()) {
            Text(AppStrings.get(R.string.fmt_posts_selected, state.selectedPostIds.size), color = MaterialTheme.colorScheme.primary, style = MaterialTheme.typography.bodySmall)
            val unseen = if (state.posts.isEmpty()) 0 else state.selectedPostIds.count { id -> state.posts.none { it.id == id } }
            if (unseen > 0) Text(AppStrings.get(R.string.fmt_posts_unseen, unseen), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.outline)
            AppTextButton(onClick = { viewModel.selectPosts(emptyList()) }) { Text(stringResource(R.string.posts_clear_selection)) }
        }
    }

    Spacer(Modifier.height(8.dp))
    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        AppButton(
            onClick = {
                val id = editingId
                val extras = RuleExtras(appliesTo, privateReply, buttons, variants, generalOn, generalPublic, generalPrivate)
                if (id != null) {
                    viewModel.updateRule(id, name, keywords, mode, template, instructions, priority.toIntOrNull() ?: 0, extras) { clearForm() }
                } else {
                    viewModel.addRule(name, keywords, mode, template, instructions, priority.toIntOrNull() ?: 0, extras) { clearForm() }
                }
            },
            enabled = !busy,
        ) { Text(if (editingId != null) stringResource(R.string.rule_save_changes) else AppStrings.get(R.string.s_7f9255f4)) }
        if (editingId != null) {
            AppTextButton(onClick = {
                clearForm()
                viewModel.selectPosts(emptyList())
            }) { Text(stringResource(R.string.rule_cancel_edit)) }
        }
    }

    Spacer(Modifier.height(16.dp))
    Text(AppStrings.get(R.string.s_b045d443), style = MaterialTheme.typography.titleMedium)
    if (rules.isEmpty()) Text(AppStrings.get(R.string.s_c33c7465), color = MaterialTheme.colorScheme.outline)
    rules.forEach { rule ->
        Card(modifier = Modifier.fillMaxWidth().padding(vertical = 4.dp)) {
            Column(Modifier.padding(12.dp)) {
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                    Text(rule.name, style = MaterialTheme.typography.titleSmall)
                    Switch(checked = rule.isActive, onCheckedChange = { viewModel.toggleRule(rule.id, it) })
                }
                Text(AppStrings.get(R.string.fmt_keywords, rule.keywords.joinToString(AppStrings.get(R.string.list_separator))), style = MaterialTheme.typography.bodySmall)
                Text(AppStrings.get(R.string.responder_priority_value, rule.priority), style = MaterialTheme.typography.bodySmall)
                if (rule.postIds.isNotEmpty()) Text(AppStrings.get(R.string.fmt_limited_posts, rule.postIds.size), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.primary)
                Text(if (rule.mode == "AI") AppStrings.get(R.string.s_ec6d9289) else AppStrings.get(R.string.fmt_fixed_reply, rule.replyTemplate.orEmpty()), style = MaterialTheme.typography.bodySmall)
                if (rule.appliesTo != "ALL") Text(stringResource(if (rule.appliesTo == "COMMENT") R.string.responder_applies_comments else R.string.responder_applies_messages), style = MaterialTheme.typography.bodySmall)
                if (rule.replyVariants.isNotEmpty()) Text(stringResource(R.string.responder_variants_value, rule.replyVariants.joinToString(" | ")), style = MaterialTheme.typography.bodySmall)
                if (rule.privateReply.isNotBlank()) Text(stringResource(R.string.responder_private_value, rule.privateReply), style = MaterialTheme.typography.bodySmall)
                if (rule.postIds.isNotEmpty()) Text(stringResource(if (rule.generalReplyEnabled) R.string.responder_general_on else R.string.responder_general_off), style = MaterialTheme.typography.bodySmall)
                if (rule.buttons.isNotEmpty()) Text(stringResource(R.string.responder_buttons_value, rule.buttons.joinToString(" · ")), style = MaterialTheme.typography.bodySmall)
                Row {
                    AppTextButton(onClick = {
                        editingId = rule.id
                        name = rule.name
                        keywords = rule.keywords.joinToString(", ")
                        mode = rule.mode
                        template = rule.replyTemplate.orEmpty()
                        instructions = rule.aiInstructions.orEmpty()
                        priority = rule.priority.toString()
                        appliesTo = rule.appliesTo
                        privateReply = rule.privateReply
                        generalOn = rule.generalReplyEnabled
                        generalPublic = rule.generalReplyPublic
                        generalPrivate = rule.generalReplyPrivate
                        buttons = rule.buttons.joinToString(separator)
                        variants = rule.replyVariants.joinToString("\n")
                        viewModel.selectPosts(rule.postIds)
                    }) { Text(stringResource(R.string.rule_edit)) }
                    AppTextButton(onClick = { viewModel.deleteRule(rule.id) }) { Text(AppStrings.get(R.string.s_2d2bbdc2), color = MaterialTheme.colorScheme.error) }
                }
            }
        }
    }
}

@Composable
private fun InboxTab(inbox: List<InboxItemDto>, busy: Boolean, onSend: (String, String) -> Unit) {
    Text(AppStrings.get(R.string.s_a6f73674), style = MaterialTheme.typography.titleMedium)
    Text(AppStrings.get(R.string.s_f542f592), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.outline)
    Spacer(Modifier.height(8.dp))
    if (inbox.isEmpty()) Text(AppStrings.get(R.string.s_7b3296cc), color = MaterialTheme.colorScheme.outline)
    inbox.forEach { item ->
        var reply by remember(item.id) { mutableStateOf("") }
        androidx.compose.foundation.layout.Row(
            Modifier.fillMaxWidth().padding(vertical = 5.dp).clip(RoundedCornerShape(20.dp)).background(MaterialTheme.colorScheme.surfaceVariant.copy(alpha = 0.5f)).padding(12.dp),
            horizontalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            com.dalilacom.app.ui.common.PersonAvatar(item.authorName)
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Text(item.authorName, fontWeight = androidx.compose.ui.text.font.FontWeight.ExtraBold)
                Text(item.channel, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.outline)
                Text(item.message)
                item.reply?.let { Text(AppStrings.get(R.string.fmt_reply, it), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.primary) }
                item.privateReply?.let { Text(stringResource(R.string.responder_private_value, it), style = MaterialTheme.typography.bodySmall) }
                reasonText(item.reason)?.let { Text(stringResource(it), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.outline) }
                com.dalilacom.app.ui.common.StatusChip(
                    interactionLabel(item.status),
                    when (item.status) { "SENT" -> "ok"; "NEEDS_REVIEW" -> "warn"; "FAILED" -> "bad"; else -> "neutral" },
                )
                if (item.status == "NEEDS_REVIEW" || item.status == "FAILED") {
                    OutlinedTextField(reply, { reply = it }, label = { Text(AppStrings.get(R.string.s_47428e01)) }, modifier = Modifier.fillMaxWidth(), keyboardOptions = KeyboardOptions.Default, placeholder = { Hint(stringResource(R.string.ph_inbox_reply)) })
                    AppButton(shape = RoundedCornerShape(12.dp), onClick = { onSend(item.id, reply) }, enabled = !busy && reply.isNotBlank()) { Text(AppStrings.get(R.string.s_90cf87a4)) }
                }
            }
        }
    }
}

/** The wider report of the last 30 days: messages per day and per account, the customer list, the links and broadcasts sent. */
@Composable
private fun ReportDetails(stats: com.dalilacom.app.data.network.ResponderStatsDto) {
    var open by remember { mutableStateOf(false) }
    Row(Modifier.fillMaxWidth().clickable { open = !open }.padding(vertical = 6.dp), verticalAlignment = Alignment.CenterVertically) {
        Text(stringResource(R.string.responder_report_title), fontWeight = androidx.compose.ui.text.font.FontWeight.Bold, modifier = Modifier.weight(1f))
        com.dalilacom.app.ui.common.FoldArrow(open)
    }
    if (!open) return
    val top = (stats.perDay.maxOfOrNull { it.count } ?: 0).coerceAtLeast(1)
    Row(Modifier.fillMaxWidth().height(48.dp), verticalAlignment = Alignment.Bottom, horizontalArrangement = Arrangement.spacedBy(2.dp)) {
        stats.perDay.forEach { day ->
            Box(Modifier.weight(1f).height((3 + 41 * day.count / top).dp).background(MaterialTheme.colorScheme.primary.copy(alpha = if (day.count > 0) 1f else 0.18f)))
        }
    }
    listOf(
        R.string.responder_report_messages to stats.total,
        R.string.responder_report_customers to stats.customers.total,
        R.string.responder_report_new to stats.customers.added,
        R.string.responder_report_optout to stats.customers.optedOut,
        R.string.responder_report_owner to stats.ownerReplies,
        R.string.responder_report_orders to stats.links.orders,
        R.string.responder_report_booking to stats.links.booking,
        R.string.responder_report_broadcasts to stats.broadcasts.count,
        R.string.responder_report_ai to stats.aiReplies,
    ).forEach { (label, n) -> Text(stringResource(label, n), style = MaterialTheme.typography.bodySmall) }
    if (stats.byAccount.isNotEmpty()) {
        Text(stringResource(R.string.responder_report_by_account), style = MaterialTheme.typography.bodySmall, fontWeight = androidx.compose.ui.text.font.FontWeight.Bold)
        stats.byAccount.forEach { Text("${it.name} · ${it.count}", style = MaterialTheme.typography.bodySmall) }
    }
}

/** An account on the free plan sees what it has and what a paid plan would add. */
@OptIn(androidx.compose.foundation.layout.ExperimentalLayoutApi::class)
@Composable
private fun PlanBanner(limits: com.dalilacom.app.data.network.PlanLimitsDto, privateUsed: Int = 0, privateLimit: Int? = null) {
    Card(Modifier.fillMaxWidth()) {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Text(stringResource(R.string.responder_free_title), style = MaterialTheme.typography.titleSmall)
            val numbers = listOfNotNull(
                limits.repliesPerMonth?.let { stringResource(R.string.responder_free_replies, it) },
                limits.rules?.let { stringResource(R.string.responder_free_rules, it) },
                limits.posts?.let { stringResource(R.string.responder_free_posts, it) },
            )
            if (numbers.isNotEmpty()) Text(numbers.joinToString(" · "), style = MaterialTheme.typography.bodySmall)
            if (privateLimit != null) Text(stringResource(R.string.responder_free_private_used, privateUsed, privateLimit), style = MaterialTheme.typography.bodySmall)
            androidx.compose.foundation.layout.FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                listOf(
                    R.string.responder_free_welcome to limits.welcome,
                    R.string.responder_free_ai to false,
                    R.string.responder_free_broadcasts to limits.broadcasts,
                    R.string.responder_free_widget to limits.widget,
                    R.string.responder_free_team to ((limits.team ?: 1) > 0),
                    R.string.responder_free_flows to ((limits.flows ?: 1) > 0),
                    R.string.responder_free_integrations to ((limits.integrations ?: 1) > 0),
                    R.string.responder_free_followups to limits.followUps,
                ).forEach { (label, included) ->
                    // one calm look: included in the brand tint with a tick, locked in grey with a lock (no extra colours)
                    Row(
                        Modifier.padding(vertical = 3.dp).clip(RoundedCornerShape(50))
                            .background(if (included) MaterialTheme.colorScheme.primary.copy(alpha = 0.12f) else MaterialTheme.colorScheme.surface)
                            .padding(horizontal = 10.dp, vertical = 6.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Icon(
                            if (included) androidx.compose.material.icons.Icons.Rounded.Check else androidx.compose.material.icons.Icons.Rounded.Lock,
                            contentDescription = null, modifier = Modifier.size(14.dp),
                            tint = if (included) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                        Spacer(Modifier.width(5.dp))
                        Text(stringResource(label), style = MaterialTheme.typography.labelMedium, color = if (included) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                }
            }
            Text(stringResource(R.string.responder_free_help), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.outline)
        }
    }
}



@Composable
private fun ScheduleTab(state: ResponderUiState, viewModel: ResponderViewModel) {
    val conns = state.connections.filter { it.driver == "FACEBOOK" || it.driver == "INSTAGRAM" }
    var connId by remember { mutableStateOf(conns.firstOrNull()?.id ?: "") }
    var mediaUrl by remember { mutableStateOf("") }
    var caption by remember { mutableStateOf("") }
    var hoursAhead by remember { mutableStateOf("1") }
    Text("جدولة منشور لفيسبوك أو إنستغرام", style = MaterialTheme.typography.titleMedium)
    Spacer(Modifier.height(8.dp))
    conns.forEach { c ->
        FilterChip(selected = connId == c.id, onClick = { connId = c.id }, label = { Text(c.accountName ?: c.externalAccountId ?: c.driver) })
        Spacer(Modifier.height(4.dp))
    }
    OutlinedTextField(mediaUrl, { mediaUrl = it }, label = { Text("رابط الفيديو/الصورة") }, modifier = Modifier.fillMaxWidth())
    Spacer(Modifier.height(8.dp))
    OutlinedTextField(caption, { caption = it }, label = { Text("الكابشن") }, modifier = Modifier.fillMaxWidth())
    Spacer(Modifier.height(8.dp))
    OutlinedTextField(hoursAhead, { hoursAhead = it.filter { ch -> ch.isDigit() } }, label = { Text("بعد كم ساعة؟") }, modifier = Modifier.fillMaxWidth())
    Spacer(Modifier.height(8.dp))
    AppButton(onClick = {
        val at = java.time.Instant.now().plusSeconds((hoursAhead.toLongOrNull() ?: 1) * 3600).toString()
        viewModel.createScheduledPost(connId, mediaUrl, if (mediaUrl.contains(".mp4")) "VIDEO" else "IMAGE", caption, at)
    }) { Text("جدوِل") }
    Spacer(Modifier.height(16.dp))
    state.scheduledPosts.forEach { post ->
        Card(modifier = Modifier.fillMaxWidth().padding(vertical = 4.dp)) {
            Column(Modifier.padding(12.dp)) {
                Text("${post.status} · ${post.platform} · ${post.scheduledAt}")
                post.caption?.let { Text(it) }
                post.permalink?.let { Text(it, color = MaterialTheme.colorScheme.primary) }
                post.error?.let { Text(it, color = MaterialTheme.colorScheme.error) }
                if (post.status == "SCHEDULED") Row {
                    AppTextButton(onClick = { viewModel.publishScheduledPostNow(post.id) }) { Text("انشر الآن") }
                    AppTextButton(onClick = { viewModel.cancelScheduledPost(post.id) }) { Text("إلغاء") }
                }
            }
        }
    }
}
