package com.dalilacom.app.ui.responder

import com.dalilacom.app.R
import com.dalilacom.app.ui.i18n.AppStrings
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.dalilacom.app.data.network.ChannelDto
import com.dalilacom.app.data.network.ConnectionDto
import com.dalilacom.app.data.network.CreateRuleRequest
import com.dalilacom.app.data.network.InboxItemDto
import com.dalilacom.app.data.network.MetaOAuthStatusDto
import com.dalilacom.app.data.network.MetaPageDto
import com.dalilacom.app.data.network.PostDto
import com.dalilacom.app.data.network.ResponderStatusDto
import com.dalilacom.app.data.network.ResponderPlanDto
import com.dalilacom.app.data.network.RuleDto
import com.dalilacom.app.data.repository.ResponderRepository
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

data class ResponderUiState(
    val isLoading: Boolean = true,
    val isBusy: Boolean = false,
    val error: String? = null,
    val info: String? = null,
    val needsTopUp: Boolean = false,
    /** Not enough in the wallet for the plan just picked: the screen opens that plan's payment page (PayPal, card, bank). */
    val payPlanId: String? = null,
    val status: ResponderStatusDto? = null,
    val plans: List<ResponderPlanDto> = emptyList(),
    val stats: com.dalilacom.app.data.network.ResponderStatsDto? = null,
    val channels: List<ChannelDto> = emptyList(),
    val connections: List<ConnectionDto> = emptyList(),
    val rules: List<RuleDto> = emptyList(),
    val inbox: List<InboxItemDto> = emptyList(),
    val conversations: List<com.dalilacom.app.data.network.ConversationDto> = emptyList(),
    val conversationTags: List<String> = emptyList(),
    val conversationQuery: String = "",
    val conversationTag: String = "",
    val conversationsLoading: Boolean = false,
    val integrations: List<com.dalilacom.app.data.network.IntegrationDto> = emptyList(),
    val integrationSecret: String? = null,
    val sheetsScript: String = "",
    val staffMode: Boolean = false,
    val team: com.dalilacom.app.data.network.TeamDto? = null,
    val teamStaff: List<com.dalilacom.app.data.network.StaffDto> = emptyList(),
    val teamCode: String? = null,
    val conversationAssigned: String = "",
    val knowledge: List<com.dalilacom.app.data.network.KnowledgeDto> = emptyList(),
    val flows: List<com.dalilacom.app.data.network.ResponderFlowDto> = emptyList(),
    val flowRequests: List<com.dalilacom.app.data.network.FlowRequestDto> = emptyList(),
    val broadcastInfo: com.dalilacom.app.data.network.ResponderBroadcastInfoDto? = null,
    val broadcastResult: com.dalilacom.app.data.network.ResponderBroadcastResultDto? = null,
    val openConversation: com.dalilacom.app.data.network.ConversationDto? = null,
    val templates: List<com.dalilacom.app.data.network.RuleTemplateGroupDto> = emptyList(),
    val tab: Int = 0,
    val posts: List<PostDto> = emptyList(),
    val postsLoading: Boolean = false,
    val postsConnectionId: String? = null,
    val selectedPostIds: Set<String> = emptySet(),
    // Facebook Login state: the status tells us whether the feature is configured at all, metaAuthUrl
    // is a URL the screen must open in a browser, and metaPages is the picker once the browser hands
    // the flow back to the app.
    val metaStatus: MetaOAuthStatusDto? = null,
    val youtubeAuthUrl: String? = null,
    val metaAuthUrl: String? = null,
    val metaSessionId: String? = null,
    val metaPages: List<MetaPageDto> = emptyList(),
    val metaLoading: Boolean = false,
    val scheduledPosts: List<com.dalilacom.app.data.network.ScheduledPostDto> = emptyList(),
)

/** The parts of the rule form that only some messages use; [buttons] is the text as typed. */
data class RuleExtras(val appliesTo: String = "ALL", val privateReply: String = "", val buttons: String = "", val variants: String = "", val generalReplyEnabled: Boolean = true, val generalReplyPublic: String = "", val generalReplyPrivate: String = "")

/** The place of the conversations among the screen's tabs. */
const val CONVERSATIONS_TAB = 3
const val SCHEDULE_TAB = 5

class ResponderViewModel(private val repository: ResponderRepository, private val staffMode: Boolean = false) : ViewModel() {
    private val _uiState = MutableStateFlow(ResponderUiState())
    val uiState: StateFlow<ResponderUiState> = _uiState.asStateFlow()

    init {
        // a staff member answering the owner's customers sees the conversations only, not the owner's settings
        if (staffMode) { _uiState.update { it.copy(staffMode = true, tab = CONVERSATIONS_TAB) }; loadConversations(); loadTeam() } else refresh()
    }

    private fun loadTeam() {
        viewModelScope.launch {
            val team = repository.team().getOrNull()
            val staff = if (staffMode) null else repository.supportStaff().getOrNull()?.filter { it.role == "SUPPORT" }
            _uiState.update { it.copy(team = team ?: it.team, teamStaff = staff ?: it.teamStaff) }
        }
    }

    fun filterByAssigned(value: String) {
        _uiState.update { it.copy(conversationAssigned = if (it.conversationAssigned == value) "" else value) }
        loadConversations()
    }

    fun assignConversation(id: String, staffId: String?) {
        viewModelScope.launch {
            val result = repository.assign(id, staffId)
            _uiState.update { it.copy(error = result.exceptionOrNull()?.message, info = if (result.isSuccess) AppStrings.get(R.string.s_14737605) else null) }
            if (result.isSuccess) { openConversation(id); loadConversations() }
        }
    }

    fun addTeamMember(name: String) = act(null) {
        val made = repository.addSupportStaff(name.trim())
        val id = made.getOrNull()?.id
        if (id != null) {
            val invite = repository.inviteStaff(id)
            _uiState.update { it.copy(teamCode = invite.getOrNull()?.code) }
        }
        loadTeam()
        made
    }

    fun inviteTeamMember(id: String) = act(null) {
        val invite = repository.inviteStaff(id)
        _uiState.update { it.copy(teamCode = invite.getOrNull()?.code) }
        loadTeam()
        invite
    }

    fun removeTeamMember(id: String) = act(null) { repository.removeStaff(id).also { loadTeam() } }

    fun setPower(on: Boolean) = act(AppStrings.get(R.string.s_14737605)) { repository.setPower(on).also { if (it.isSuccess) refresh() } }

    fun setMediaUnderstanding(on: Boolean) = act(AppStrings.get(R.string.s_14737605)) { repository.setMediaUnderstanding(on).also { if (it.isSuccess) refresh() } }

    fun setAutoAssign(on: Boolean) = act(AppStrings.get(R.string.s_14737605)) { repository.setAutoAssign(on).also { if (it.isSuccess) refresh() } }

    fun setTab(tab: Int) {
        _uiState.update { it.copy(tab = tab, error = null, info = null) }
        if (tab == CONVERSATIONS_TAB) loadConversations()
        if (tab == SCHEDULE_TAB) loadScheduledPosts()
    }

    fun searchConversations(query: String) {
        _uiState.update { it.copy(conversationQuery = query.trim()) }
        loadConversations()
    }

    fun filterByTag(tag: String) {
        _uiState.update { it.copy(conversationTag = if (it.conversationTag == tag) "" else tag) }
        loadConversations()
    }

    private fun loadConversations() {
        viewModelScope.launch {
            _uiState.update { it.copy(conversationsLoading = true) }
            val state = _uiState.value
            val result = repository.conversations(state.conversationQuery.ifEmpty { null }, state.conversationTag.ifEmpty { null }, state.conversationAssigned.ifEmpty { null })
            _uiState.update {
                it.copy(
                    conversationsLoading = false,
                    conversations = result.getOrNull()?.conversations ?: it.conversations,
                    conversationTags = result.getOrNull()?.tags ?: it.conversationTags,
                    error = result.exceptionOrNull()?.message ?: it.error,
                )
            }
            // a staff member does not send broadcasts: that stays with the owner
            if (!staffMode) {
                val info = repository.broadcastInfo(state.conversationTag.ifEmpty { null }).getOrNull()
                _uiState.update { it.copy(broadcastInfo = info ?: it.broadcastInfo) }
            }
        }
    }

    /** One message to many customers (those with the chosen tag, when one is chosen). */
    fun sendBroadcast(text: String) {
        viewModelScope.launch {
            _uiState.update { it.copy(isBusy = true, error = null, info = null) }
            val result = repository.sendBroadcast(text, _uiState.value.conversationTag.ifEmpty { null })
            _uiState.update {
                it.copy(
                    isBusy = false,
                    error = result.exceptionOrNull()?.message,
                    info = if (result.isSuccess) AppStrings.get(R.string.responder_bc_done) else null,
                    broadcastResult = result.getOrNull() ?: it.broadcastResult,
                )
            }
            if (result.isSuccess) loadConversations()
        }
    }

    fun openConversation(id: String) {
        viewModelScope.launch {
            val result = repository.conversation(id)
            _uiState.update { it.copy(openConversation = result.getOrNull() ?: it.openConversation, error = result.exceptionOrNull()?.message) }
        }
    }

    fun closeConversation() {
        _uiState.update { it.copy(openConversation = null, error = null, info = null) }
        loadConversations()
    }

    /** One change to a conversation, then it is read again; the inbox and the counts follow. */
    private fun chatAction(id: String?, success: String?, block: suspend () -> Result<*>, onDone: () -> Unit = {}) {
        if (_uiState.value.isBusy) return
        viewModelScope.launch {
            _uiState.update { it.copy(isBusy = true, error = null, info = null) }
            val failure = block().exceptionOrNull()
            _uiState.update { it.copy(isBusy = false, error = failure?.message, info = if (failure == null) success else null) }
            if (failure == null) {
                onDone()
                if (id != null) {
                    val again = repository.conversation(id).getOrNull()
                    val inbox = repository.inbox().getOrNull()
                    _uiState.update { it.copy(openConversation = again ?: it.openConversation, inbox = inbox ?: it.inbox) }
                }
            }
        }
    }

    fun sendInConversation(id: String, reply: String, onSent: () -> Unit) {
        if (reply.isBlank()) return
        chatAction(id, AppStrings.get(R.string.s_e470027c), { repository.sendInConversation(id, reply.trim()) }, onSent)
    }

    fun pauseConversation(id: String, hours: Int?) = chatAction(id, null, { repository.pauseConversation(id, hours) })

    fun saveContact(id: String, details: com.dalilacom.app.data.network.ContactDetailsRequest) =
        chatAction(id, AppStrings.get(R.string.s_a1ec84ae), { repository.saveContact(id, details) })

    fun deleteContact(id: String) = chatAction(null, null, { repository.deleteContact(id) }) {
        closeConversation()
        refresh()
    }

    /** [write] puts the file where the owner chose; it runs off the main thread. */
    fun exportCustomers(write: (ByteArray) -> Boolean) {
        viewModelScope.launch {
            _uiState.update { it.copy(error = null, info = null) }
            val result = repository.exportCustomers()
            val saved = withContext(Dispatchers.IO) { result.getOrNull()?.let { body -> runCatching { write(body.bytes()) }.getOrDefault(false) } ?: false }
            _uiState.update {
                it.copy(
                    info = if (saved) AppStrings.get(R.string.responder_chat_exported) else null,
                    error = if (saved) null else result.exceptionOrNull()?.message ?: AppStrings.get(R.string.responder_chat_export_failed),
                )
            }
        }
    }

    fun setOrderLinks(orders: Boolean, booking: Boolean) = act(AppStrings.get(R.string.s_a1ec84ae)) { repository.setOrderLinks(orders, booking) }
    fun setStoreFacts(on: Boolean) = act(AppStrings.get(R.string.s_a1ec84ae)) { repository.setStoreFacts(on) }

    fun saveAutoMessages(request: com.dalilacom.app.data.network.AutoMessagesRequest) =
        act(AppStrings.get(R.string.s_a1ec84ae)) { repository.saveAutoMessages(request) }

    fun refresh() {
        viewModelScope.launch {
            _uiState.update { it.copy(isLoading = true) }
            val status = repository.status()
            val plans = repository.plans().getOrNull().orEmpty()
            val channels = repository.channels().getOrNull().orEmpty()
            val connections = repository.connections().getOrNull().orEmpty()
            val rules = repository.rules().getOrNull().orEmpty()
            val inbox = repository.inbox().getOrNull().orEmpty()
            val metaStatus = repository.metaStatus().getOrNull()
            val stats = repository.stats().getOrNull()
            val templates = repository.templates().getOrNull().orEmpty()
            val flows = repository.flows().getOrNull().orEmpty()
            val knowledge = repository.knowledge().getOrNull().orEmpty()
            val integrations = repository.integrations().getOrNull().orEmpty()
            val sheetsScript = repository.sheetsScript().getOrNull()?.script.orEmpty()
            loadTeam()
            val flowRequests = repository.flowRequests().getOrNull().orEmpty()
            _uiState.update {
                it.copy(
                    isLoading = false,
                    status = status.getOrNull() ?: it.status,
                    plans = plans,
                    stats = stats ?: it.stats,
                    error = status.exceptionOrNull()?.message,
                    channels = channels,
                    connections = connections,
                    rules = rules,
                    inbox = inbox,
                    templates = templates,
                    flows = flows,
                    knowledge = knowledge,
                    integrations = integrations,
                    sheetsScript = sheetsScript,
                    flowRequests = flowRequests,
                    metaStatus = metaStatus ?: it.metaStatus,
                )
            }
        }
    }

    private var pendingPlanId: String? = null

    fun payPlanOpened() = _uiState.update { it.copy(payPlanId = null) }

    private fun act(success: String?, block: suspend () -> Result<*>) {
        val planToPay = pendingPlanId
        pendingPlanId = null
        viewModelScope.launch {
            _uiState.update { it.copy(isBusy = true, error = null, info = null, needsTopUp = false) }
            val result = block()
            val failure = result.exceptionOrNull()
            val short = failure?.message?.contains(AppStrings.get(R.string.s_a2750cc7)) == true
            val toPay = if (short) planToPay else null
            _uiState.update {
                it.copy(
                    isBusy = false,
                    error = if (toPay != null) null else failure?.message,
                    needsTopUp = short && toPay == null,
                    payPlanId = toPay,
                    info = if (failure == null) success else null,
                )
            }
            if (failure == null) refresh()
        }
    }

    private fun clearPostPicker() =
        _uiState.update { it.copy(posts = emptyList(), postsConnectionId = null, selectedPostIds = emptySet()) }

    fun activateOrRenew() {
        val status = _uiState.value.status ?: return
        val isFirstActivation = !status.running && status.status != "EXPIRED"
        act(if (isFirstActivation) AppStrings.get(R.string.s_fd85c447) else AppStrings.get(R.string.s_937c3091)) {
            if (isFirstActivation) repository.activate() else repository.renew()
        }
    }

    fun choosePlan(plan: ResponderPlanDto, offerId: String?) {
        if (plan.priceCredits == null || _uiState.value.isBusy) return
        if (offerId == null && !plan.trialAvailable) {
            viewModelScope.launch { if (!com.dalilacom.app.ui.common.PayPage.openIfPaid(plan.id)) buyPlan(plan, offerId) }
            return
        }
        buyPlan(plan, offerId)
    }

    private fun buyPlan(plan: ResponderPlanDto, offerId: String?) {
        pendingPlanId = if (offerId == null && !plan.trialAvailable) plan.id else null
        act(AppStrings.get(if (plan.trialAvailable && offerId == null) R.string.responder_trial_started else R.string.responder_plan_selected)) {
            if (plan.trialAvailable && offerId == null) repository.startPlanTrial(plan.id) else repository.purchasePlan(plan.id, offerId)
        }
    }

    fun saveProfile(description: String, tone: String, fallbackMode: String, fallbackReply: String, hideWords: String) =
        act(AppStrings.get(R.string.s_a1ec84ae)) { repository.saveProfile(description.trim(), tone.trim(), fallbackMode, fallbackReply.trim(), splitList(hideWords)) }

    private fun splitList(text: String) = text.split(",", AppStrings.get(R.string.s_2e1a34c3), "\n").map { it.trim() }.filter { it.isNotEmpty() }

    /** The server refuses more than three buttons or a title over 20 characters: say so before sending. */
    private fun buttonsOrError(text: String): List<String>? {
        val buttons = splitList(text)
        if (buttons.size <= 3 && buttons.all { it.length <= 20 }) return buttons
        _uiState.update { it.copy(error = AppStrings.get(R.string.responder_buttons_invalid), info = null) }
        return null
    }

    fun connect(channelId: String, credentials: Map<String, String>) =
        act(AppStrings.get(R.string.s_0224de46)) { repository.connect(channelId, credentials) }

    fun deleteConnection(id: String) = act(AppStrings.get(R.string.conn_deleted)) { repository.deleteConnection(id) }

    fun toggleConnection(id: String, active: Boolean) = act(null) { repository.toggleConnection(id, active) }

    /** One wording per line, at most five: more is cut here, as on the server. */
    private fun variantsOf(text: String) = text.lines().map { it.trim() }.filter { it.isNotEmpty() }.take(5)

    fun addRule(name: String, keywords: String, mode: String, replyTemplate: String, aiInstructions: String, priority: Int, extras: RuleExtras, onDone: () -> Unit) {
        val list = keywords.split(",", AppStrings.get(R.string.s_2e1a34c3)).map { it.trim() }.filter { it.isNotEmpty() }
        if (name.isBlank() || list.isEmpty()) {
            _uiState.update { it.copy(error = AppStrings.get(R.string.s_56be3fdb), info = null) }
            return
        }
        val buttons = buttonsOrError(extras.buttons) ?: return
        val postIds = _uiState.value.selectedPostIds.toList()
        act(AppStrings.get(R.string.s_14737605)) {
            repository.createRule(CreateRuleRequest(name.trim(), list, mode, replyTemplate.trim(), aiInstructions.trim(), postIds, priority, extras.appliesTo, extras.privateReply.trim(), buttons, variantsOf(extras.variants), extras.generalReplyEnabled, extras.generalReplyPublic.trim(), extras.generalReplyPrivate.trim()))
                .also { if (it.isSuccess) { clearPostPicker(); onDone() } }
        }
    }

    /** Saves changes to an existing rule; the form that creates a rule is reused for this. */
    fun updateRule(id: String, name: String, keywords: String, mode: String, replyTemplate: String, aiInstructions: String, priority: Int, extras: RuleExtras, onDone: () -> Unit) {
        val list = keywords.split(",", AppStrings.get(R.string.s_2e1a34c3)).map { it.trim() }.filter { it.isNotEmpty() }
        if (name.isBlank() || list.isEmpty()) {
            _uiState.update { it.copy(error = AppStrings.get(R.string.s_56be3fdb), info = null) }
            return
        }
        val buttons = buttonsOrError(extras.buttons) ?: return
        val postIds = _uiState.value.selectedPostIds.toList()
        act(AppStrings.get(R.string.s_14737605)) {
            repository.updateRule(id, CreateRuleRequest(name.trim(), list, mode, replyTemplate.trim(), aiInstructions.trim(), postIds, priority, extras.appliesTo, extras.privateReply.trim(), buttons, variantsOf(extras.variants), extras.generalReplyEnabled, extras.generalReplyPublic.trim(), extras.generalReplyPrivate.trim()))
                .also { if (it.isSuccess) { clearPostPicker(); onDone() } }
        }
    }

    /** Puts the posts a saved rule is limited to back into the picker, so editing keeps them. */
    fun selectPosts(ids: List<String>) = _uiState.update { it.copy(selectedPostIds = ids.toSet()) }

    fun toggleRule(id: String, active: Boolean) = act(null) { repository.toggleRule(id, active) }

    /** Loads the recent posts of a Facebook/Instagram connection so a rule can be limited to some of them. */
    /** What is already chosen stays chosen, so a post can be added to a saved rule. */
    fun loadPosts(connectionId: String) {
        viewModelScope.launch {
            _uiState.update { it.copy(postsLoading = true, postsConnectionId = connectionId, posts = emptyList(), error = null) }
            val result = repository.posts(connectionId)
            _uiState.update { it.copy(postsLoading = false, posts = result.getOrNull().orEmpty(), error = result.exceptionOrNull()?.message) }
        }
    }

    fun togglePost(id: String) = _uiState.update {
        it.copy(selectedPostIds = if (id in it.selectedPostIds) it.selectedPostIds - id else it.selectedPostIds + id)
    }

    private suspend fun reloadIntegrations() {
        val list = repository.integrations().getOrNull()
        _uiState.update { it.copy(integrations = list ?: it.integrations) }
    }

    fun addIntegration(name: String, url: String, events: List<String>, onDone: () -> Unit) = act(AppStrings.get(R.string.s_14737605)) {
        repository.createIntegration(name.trim(), url.trim(), events).also {
            if (it.isSuccess) { _uiState.update { s -> s.copy(integrationSecret = it.getOrNull()?.secret) }; reloadIntegrations(); onDone() }
        }
    }

    fun testIntegration(id: String) = act(null) {
        val result = repository.testIntegration(id)
        reloadIntegrations()
        _uiState.update { it.copy(info = AppStrings.get(if (result.getOrNull()?.ok == true) R.string.responder_integ_test_ok else R.string.responder_integ_test_fail)) }
        result
    }

    fun toggleIntegration(id: String, on: Boolean) = act(null) { repository.toggleIntegration(id, on).also { reloadIntegrations() } }

    fun deleteIntegration(id: String) = act(AppStrings.get(R.string.s_d3f3e653)) { repository.deleteIntegration(id).also { reloadIntegrations() } }

    private suspend fun reloadKnowledge() {
        val list = repository.knowledge().getOrNull()
        _uiState.update { it.copy(knowledge = list ?: it.knowledge) }
    }

    fun addKnowledgeText(title: String, text: String, onDone: () -> Unit) =
        act(AppStrings.get(R.string.s_14737605)) { repository.addKnowledgeText(title.trim(), text.trim()).also { if (it.isSuccess) { reloadKnowledge(); onDone() } } }

    fun addKnowledgeUrl(url: String, onDone: () -> Unit) =
        act(AppStrings.get(R.string.responder_know_read)) { repository.addKnowledgeUrl(url.trim()).also { if (it.isSuccess) { reloadKnowledge(); onDone() } } }

    fun refreshKnowledge(id: String) = act(AppStrings.get(R.string.responder_know_read)) { repository.refreshKnowledge(id).also { reloadKnowledge() } }

    fun deleteKnowledge(id: String) = act(AppStrings.get(R.string.s_d3f3e653)) { repository.deleteKnowledge(id).also { reloadKnowledge() } }

    private suspend fun reloadFlows() {
        val flows = repository.flows().getOrNull()
        val requests = repository.flowRequests().getOrNull()
        _uiState.update { it.copy(flows = flows ?: it.flows, flowRequests = requests ?: it.flowRequests) }
    }

    fun saveFlow(id: String?, body: com.dalilacom.app.data.network.FlowSaveRequest, onDone: () -> Unit) =
        act(AppStrings.get(R.string.s_14737605)) { repository.saveFlow(id, body).also { if (it.isSuccess) { reloadFlows(); onDone() } } }

    fun toggleFlow(id: String, on: Boolean) = act(null) { repository.toggleFlow(id, on).also { reloadFlows() } }

    fun deleteFlow(id: String) = act(AppStrings.get(R.string.s_d3f3e653)) { repository.deleteFlow(id).also { reloadFlows() } }

    fun deleteRule(id: String) = act(AppStrings.get(R.string.s_d3f3e653)) { repository.deleteRule(id) }

    /* ---------------- Facebook Login (section 7/23) ---------------- */

    /** Asks the server for a Facebook dialog URL; the screen opens it in a browser. */
    fun startMetaOAuth() {
        viewModelScope.launch {
            _uiState.update { it.copy(metaLoading = true, error = null, info = null, metaPages = emptyList()) }
            val result = repository.metaStart()
            _uiState.update {
                it.copy(
                    metaLoading = false,
                    metaAuthUrl = result.getOrNull()?.let { it.launchUrl ?: it.url },
                    error = result.exceptionOrNull()?.message,
                )
            }
        }
    }

    /** Asks the server for Google's sign-in address; the screen opens it in the phone's browser. */
    fun startYoutubeOAuth() {
        viewModelScope.launch {
            _uiState.update { it.copy(metaLoading = true, error = null, info = null) }
            val result = repository.youtubeStart()
            _uiState.update { it.copy(metaLoading = false, youtubeAuthUrl = result.getOrNull()?.url, error = result.exceptionOrNull()?.message) }
        }
    }

    fun consumeYoutubeAuthUrl() = _uiState.update { it.copy(youtubeAuthUrl = null) }

    /** The URL was handed to the browser — clear it so a recomposition doesn't open it twice. */
    fun consumeMetaAuthUrl() = _uiState.update { it.copy(metaAuthUrl = null) }

    /** The app path: the browser came back with a session id, so the picker happens in the app. */
    fun loadMetaSession(sessionId: String) {
        viewModelScope.launch {
            _uiState.update { it.copy(metaLoading = true, metaSessionId = sessionId, error = null, info = null) }
            val result = repository.metaSession(sessionId)
            _uiState.update {
                it.copy(
                    metaLoading = false,
                    metaPages = result.getOrNull()?.pages.orEmpty(),
                    metaSessionId = result.getOrNull()?.sessionId ?: sessionId,
                    error = result.exceptionOrNull()?.message,
                )
            }
        }
    }

    fun completeMetaOAuth(pageId: String, driver: String) {
        val sessionId = _uiState.value.metaSessionId ?: return
        viewModelScope.launch {
            _uiState.update { it.copy(metaLoading = true, error = null, info = null) }
            val result = repository.metaComplete(sessionId, pageId, driver)
            val failure = result.exceptionOrNull()
            _uiState.update {
                it.copy(
                    metaLoading = false,
                    error = failure?.message,
                    info = if (failure == null) AppStrings.get(R.string.s_ef73b75f) else null,
                    metaPages = if (failure == null) emptyList() else it.metaPages,
                )
            }
            if (failure == null) refresh()
        }
    }

    fun clearMetaPages() = _uiState.update { it.copy(metaPages = emptyList(), metaSessionId = null) }

    /** Back from the browser through the dalilacom:// deep link: report it and reload the channels. */
    fun onMetaReturned(ok: Boolean, connectionId: String?, youtube: Boolean = false) {
        _uiState.update {
            it.copy(
                info = if (ok) AppStrings.get(if (youtube) R.string.responder_yt_done else R.string.s_7121fbcc) else null,
                error = if (ok) null else AppStrings.get(if (youtube) R.string.responder_yt_failed else R.string.s_c758841f),
            )
        }
        if (ok && connectionId != null) refresh()
    }

    fun sendReply(id: String, reply: String) {
        if (reply.isBlank()) return
        act(AppStrings.get(R.string.s_e470027c)) { repository.sendReply(id, reply.trim()) }
    }

    fun loadScheduledPosts() { viewModelScope.launch { repository.scheduledPosts().onSuccess { r -> _uiState.update { it.copy(scheduledPosts = r.posts) } } } }
    fun createScheduledPost(connectionId: String, mediaUrl: String, mediaType: String, caption: String, scheduledAtIso: String) {
        viewModelScope.launch {
            val body = com.dalilacom.app.data.network.CreateScheduledPostRequest(connectionId, mediaUrl.ifBlank { null }, mediaType, caption.ifBlank { null }, scheduledAtIso)
            repository.createScheduledPost(body)
                .onSuccess { _uiState.update { it.copy(info = "تمت الجدولة") }; loadScheduledPosts() }
                .onFailure { e -> _uiState.update { it.copy(error = e.message) } }
        }
    }
    fun cancelScheduledPost(id: String) { viewModelScope.launch { repository.cancelScheduledPost(id); loadScheduledPosts() } }
    fun publishScheduledPostNow(id: String) { viewModelScope.launch { repository.publishScheduledPostNow(id); loadScheduledPosts() } }
}
