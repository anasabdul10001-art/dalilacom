package com.dalilacom.app.data.repository

import com.dalilacom.app.R
import com.dalilacom.app.ui.i18n.AppStrings
import com.dalilacom.app.data.network.ApiService
import com.dalilacom.app.data.network.CreateRuleRequest
import com.dalilacom.app.data.network.ConnectRequest
import com.dalilacom.app.data.network.MetaOAuthCompleteRequest
import com.dalilacom.app.data.network.ProfileRequest
import com.dalilacom.app.data.network.ResponderPlanPurchaseDto
import com.dalilacom.app.data.network.SendReplyRequest
import com.dalilacom.app.data.network.ToggleRequest
import com.dalilacom.app.data.network.CreateScheduledPostRequest
import com.dalilacom.app.data.network.TopUpRequestBody
import com.dalilacom.app.data.network.errorText
import com.dalilacom.app.data.network.safeApiCall
import retrofit2.Response

/** Auto-responder + wallet calls. Every call returns a Result so screens can show the server's own message. */
class ResponderRepository(private val api: ApiService) {

    private suspend fun <T> call(fallback: String, block: suspend () -> Response<T>): Result<T> {
        val response = safeApiCall(block)
            ?: return Result.failure(Exception(AppStrings.get(R.string.s_d556272b)))
        val body = response.body()
        return if (response.isSuccessful && body != null) Result.success(body)
        else Result.failure(Exception(errorText(response, fallback)))
    }

    suspend fun status() = call(AppStrings.get(R.string.s_221bae78)) { api.getResponderStatus() }
    suspend fun plans() = call(AppStrings.get(R.string.s_221bae78)) { api.getResponderPlans() }
    suspend fun startPlanTrial(id: String) = call(AppStrings.get(R.string.s_da0717d9)) { api.startResponderPlanTrial(id) }
    suspend fun purchasePlan(id: String, offerId: String? = null) = call(AppStrings.get(R.string.s_da0717d9)) { api.purchaseResponderPlan(id, ResponderPlanPurchaseDto(offerId)) }
    suspend fun activate() = call(AppStrings.get(R.string.s_da0717d9)) { api.activateResponder() }
    suspend fun renew() = call(AppStrings.get(R.string.s_daaa4ebe)) { api.renewResponder() }
    suspend fun saveProfile(description: String, tone: String, fallbackMode: String, fallbackReply: String, hideWords: List<String>) =
        call(AppStrings.get(R.string.s_98bd1e1e)) { api.saveResponderProfile(ProfileRequest(description, tone, fallbackMode, fallbackReply.ifBlank { null }, hideWords)) }

    suspend fun templates() = call(AppStrings.get(R.string.s_a3e249b8)) { api.getResponderTemplates() }

    suspend fun stats() = call(AppStrings.get(R.string.s_221bae78)) { api.getResponderStats() }

    suspend fun channels() = call(AppStrings.get(R.string.s_e51fe37e)) { api.getResponderChannels() }
    suspend fun connections() = call(AppStrings.get(R.string.s_bc12337c)) { api.getResponderConnections() }
    suspend fun connect(channelId: String, credentials: Map<String, String>) =
        call(AppStrings.get(R.string.s_f5f6d8c4)) { api.connectChannel(ConnectRequest(channelId, credentials)) }
    suspend fun toggleConnection(id: String, active: Boolean) =
        call(AppStrings.get(R.string.s_fd98f999)) { api.toggleConnection(id, ToggleRequest(active)) }

    suspend fun scheduledPosts() = call("تعذّر تحميل المنشورات المجدولة") { api.getScheduledPosts() }
    suspend fun createScheduledPost(body: CreateScheduledPostRequest) = call("تعذّرت الجدولة") { api.createScheduledPost(body) }
    suspend fun cancelScheduledPost(id: String) = call("تعذّر الإلغاء") { api.cancelScheduledPost(id) }
    suspend fun publishScheduledPostNow(id: String) = call("تعذّر النشر") { api.publishScheduledPostNow(id) }

    suspend fun posts(connectionId: String) = call(AppStrings.get(R.string.s_a5f6da27)) { api.getConnectionPosts(connectionId) }

    suspend fun rules() = call(AppStrings.get(R.string.s_a3e249b8)) { api.getResponderRules() }
    suspend fun createRule(request: CreateRuleRequest) = call(AppStrings.get(R.string.s_471a369e)) { api.createResponderRule(request) }
    suspend fun toggleRule(id: String, active: Boolean) =
        call(AppStrings.get(R.string.s_fd98f999)) { api.toggleResponderRule(id, ToggleRequest(active)) }
    suspend fun updateRule(id: String, request: CreateRuleRequest) = call(AppStrings.get(R.string.s_471a369e)) { api.updateResponderRule(id, request) }
    suspend fun deleteConnection(id: String) = call(AppStrings.get(R.string.s_47228890)) { api.deleteResponderConnection(id) }
    suspend fun deleteRule(id: String) = call(AppStrings.get(R.string.s_47228890)) { api.deleteResponderRule(id) }

    suspend fun inbox() = call(AppStrings.get(R.string.s_fdc54283)) { api.getResponderInbox() }
    suspend fun sendReply(id: String, reply: String) =
        call(AppStrings.get(R.string.s_0c05c599)) { api.sendInboxReply(id, SendReplyRequest(reply)) }

    // ---- Direct conversations (the customer list) and the automatic messages ----
    suspend fun saveAutoMessages(request: com.dalilacom.app.data.network.AutoMessagesRequest) = call(AppStrings.get(R.string.s_98bd1e1e)) { api.saveResponderAuto(request) }
    suspend fun setStoreFacts(on: Boolean) = call(AppStrings.get(R.string.s_98bd1e1e)) { api.saveResponderStoreFacts(com.dalilacom.app.data.network.StoreFactsRequest(on)) }
    suspend fun setOrderLinks(orders: Boolean, booking: Boolean) = call(AppStrings.get(R.string.s_98bd1e1e)) { api.saveResponderLinks(com.dalilacom.app.data.network.ResponderLinksRequest(orders, booking)) }
    suspend fun conversations(q: String?, tag: String?, assigned: String?) = call(AppStrings.get(R.string.responder_chat_load_failed)) { api.getConversations(q, tag, assigned) }
    suspend fun setPower(on: Boolean) = call(AppStrings.get(R.string.s_98bd1e1e)) { api.saveResponderPower(com.dalilacom.app.data.network.ResponderPowerRequest(on)) }
    suspend fun setMediaUnderstanding(on: Boolean) = call(AppStrings.get(R.string.s_98bd1e1e)) { api.saveResponderMedia(com.dalilacom.app.data.network.MediaUnderstandingRequest(on)) }
    /** The free days of the launch offer, for the store tile (null when the server cannot say). */
    suspend fun offerDays(): Int? = runCatching { api.getResponderOffer().body()?.trialDays }.getOrNull()
    suspend fun team() = call(AppStrings.get(R.string.responder_chat_load_failed)) { api.getResponderTeam() }
    suspend fun assign(id: String, staffId: String?) = call(AppStrings.get(R.string.s_98bd1e1e)) { api.assignConversation(id, com.dalilacom.app.data.network.AssignRequest(staffId)) }
    suspend fun setAutoAssign(on: Boolean) = call(AppStrings.get(R.string.s_98bd1e1e)) { api.saveResponderAutoAssign(com.dalilacom.app.data.network.AutoAssignRequest(on)) }
    suspend fun supportStaff() = call(AppStrings.get(R.string.responder_chat_load_failed)) { api.staffList() }
    suspend fun addSupportStaff(name: String) = call(AppStrings.get(R.string.s_98bd1e1e)) { api.staffCreate(com.dalilacom.app.data.network.StaffCreateRequest(name, "SUPPORT")) }
    suspend fun inviteStaff(id: String) = call(AppStrings.get(R.string.s_98bd1e1e)) { api.staffInvite(id) }
    suspend fun removeStaff(id: String) = call(AppStrings.get(R.string.s_47228890)) { api.staffRemove(id) }
    suspend fun broadcastInfo(tag: String?) = call(AppStrings.get(R.string.responder_chat_load_failed)) { api.getBroadcastInfo(tag) }
    suspend fun sendBroadcast(text: String, tag: String?) = call(AppStrings.get(R.string.responder_bc_failed)) {
        if (tag.isNullOrEmpty()) api.sendResponderBroadcast(com.dalilacom.app.data.network.ResponderBroadcastRequest(text))
        else api.sendBroadcastToTag(com.dalilacom.app.data.network.ResponderBroadcastTagRequest(text, tag))
    }
    suspend fun flows() = call(AppStrings.get(R.string.responder_chat_load_failed)) { api.getFlows() }
    suspend fun flowRequests() = call(AppStrings.get(R.string.responder_chat_load_failed)) { api.getFlowRequests() }
    suspend fun saveFlow(id: String?, body: com.dalilacom.app.data.network.FlowSaveRequest) = call(AppStrings.get(R.string.s_98bd1e1e)) { if (id == null) api.createFlow(body) else api.updateFlow(id, body) }
    suspend fun toggleFlow(id: String, on: Boolean) = call(AppStrings.get(R.string.s_98bd1e1e)) { api.toggleFlow(id, com.dalilacom.app.data.network.FlowActiveRequest(on)) }
    suspend fun deleteFlow(id: String) = call(AppStrings.get(R.string.s_47228890)) { api.deleteFlow(id) }
    suspend fun knowledge() = call(AppStrings.get(R.string.responder_chat_load_failed)) { api.getKnowledge() }
    suspend fun addKnowledgeText(title: String, text: String) = call(AppStrings.get(R.string.s_98bd1e1e)) { api.addKnowledgeText(com.dalilacom.app.data.network.KnowledgeTextRequest(title, text)) }
    suspend fun addKnowledgeUrl(url: String) = call(AppStrings.get(R.string.responder_know_failed)) { api.addKnowledgeUrl(com.dalilacom.app.data.network.KnowledgeUrlRequest(url)) }
    suspend fun refreshKnowledge(id: String) = call(AppStrings.get(R.string.responder_know_failed)) { api.refreshKnowledge(id) }
    suspend fun deleteKnowledge(id: String) = call(AppStrings.get(R.string.s_47228890)) { api.deleteKnowledge(id) }
    suspend fun integrations() = call(AppStrings.get(R.string.responder_chat_load_failed)) { api.getIntegrations() }
    suspend fun sheetsScript() = call(AppStrings.get(R.string.responder_chat_load_failed)) { api.getSheetsScript() }
    suspend fun createIntegration(name: String, url: String, events: List<String>) = call(AppStrings.get(R.string.responder_integ_failed)) { api.createIntegration(com.dalilacom.app.data.network.IntegrationCreateRequest(name, url, events)) }
    suspend fun toggleIntegration(id: String, on: Boolean) = call(AppStrings.get(R.string.s_98bd1e1e)) { api.toggleIntegration(id, com.dalilacom.app.data.network.IntegrationActiveRequest(on)) }
    suspend fun testIntegration(id: String) = call(AppStrings.get(R.string.responder_integ_failed)) { api.testIntegration(id) }
    suspend fun deleteIntegration(id: String) = call(AppStrings.get(R.string.s_47228890)) { api.deleteIntegration(id) }
    suspend fun conversation(id: String) = call(AppStrings.get(R.string.responder_chat_load_failed)) { api.getConversation(id) }
    suspend fun sendInConversation(id: String, reply: String) = call(AppStrings.get(R.string.s_0c05c599)) { api.sendInConversation(id, SendReplyRequest(reply)) }
    suspend fun pauseConversation(id: String, hours: Int?) = call(AppStrings.get(R.string.s_fd98f999)) { api.pauseConversation(id, com.dalilacom.app.data.network.ConversationPauseRequest(hours)) }
    suspend fun saveContact(id: String, request: com.dalilacom.app.data.network.ContactDetailsRequest) = call(AppStrings.get(R.string.s_98bd1e1e)) { api.saveContact(id, request) }
    suspend fun deleteContact(id: String) = call(AppStrings.get(R.string.s_47228890)) { api.deleteContact(id) }
    suspend fun exportCustomers() = call(AppStrings.get(R.string.responder_chat_export_failed)) { api.exportCustomers() }

    // ---- Facebook Login (no Page token is ever typed by the merchant) ----
    suspend fun metaStatus() = call(AppStrings.get(R.string.s_a4409754)) { api.getMetaOAuthStatus() }
    suspend fun metaStart() = call(AppStrings.get(R.string.s_55cf1553)) { api.startMetaOAuth() }
    suspend fun youtubeStart() = call(AppStrings.get(R.string.responder_yt_failed)) { api.startYoutubeOAuth() }
    suspend fun metaSession(sessionId: String) = call(AppStrings.get(R.string.s_d685576e)) { api.getMetaOAuthSession(sessionId) }
    suspend fun metaComplete(sessionId: String, pageId: String, driver: String) =
        call(AppStrings.get(R.string.s_6e274458)) { api.completeMetaOAuth(MetaOAuthCompleteRequest(sessionId, pageId, driver)) }

    suspend fun wallet() = call(AppStrings.get(R.string.s_06a4e0cc)) { api.getWallet() }
    suspend fun walletMethods() = call(AppStrings.get(R.string.s_5f10f855)) { api.getWalletMethods() }
    suspend fun onlineTopUp(provider: String, usd: Double) =
        call(AppStrings.get(R.string.s_afabc0f2)) { api.startOnlineTopUp(com.dalilacom.app.data.network.OnlineTopUpBody(provider, usd)) }
    suspend fun topUp(method: String, reference: String, amount: Double?) =
        call(AppStrings.get(R.string.s_afabc0f2)) { api.submitTopUp(TopUpRequestBody(method, reference, amount)) }
}
