package com.dalilacom.app.data.network

import kotlinx.serialization.Serializable

// Direct conversations of the auto-responder, which together are the owner's customer list.

@Serializable
data class ConversationDto(
    val id: String,
    val channel: String = "",
    val authorName: String = "",
    val name: String? = null,
    val phone: String? = null,
    val email: String? = null,
    val note: String = "",
    val tags: List<String> = emptyList(),
    val paused: Boolean = false,
    val pausedUntil: String? = null,
    val canReply: Boolean = true,
    val lastMessageAt: String = "",
    val assignedStaffId: String? = null,
    val assignedName: String? = null,
    // only in the list
    val preview: String = "",
    val waiting: Int = 0,
    // only in one opened conversation
    val messages: List<ConversationMessageDto> = emptyList(),
) {
    val shownName: String get() = name ?: authorName
}

@Serializable
data class ConversationMessageDto(
    val id: String,
    val message: String = "",
    val reply: String? = null,
    val status: String = "",
    val byOwner: Boolean = false,
    val staffName: String? = null,
    val greetings: List<String> = emptyList(),
    val createdAt: String = "",
)

@Serializable
data class ConversationListDto(val conversations: List<ConversationDto> = emptyList(), val tags: List<String> = emptyList())

@Serializable
data class ResponderBroadcastInfoDto(val recipients: Int = 0, val skipped: Int = 0, val perDay: Int = 3)

@Serializable
data class ResponderBroadcastResultDto(val sent: Int = 0, val failed: Int = 0, val skipped: Int = 0)

// Two bodies, not one with a nullable tag: the server rejects a null tag.
@Serializable
data class ResponderBroadcastRequest(val text: String)

@Serializable
data class ResponderBroadcastTagRequest(val text: String, val tag: String)

@Serializable
data class StoreFactsRequest(val storeFacts: Boolean) // no default, so false is sent too

@Serializable
data class ResponderLinksRequest(val orderLinks: Boolean, val bookingLinks: Boolean) // no defaults, as above

// No defaults below: a default is not sent, and the server must receive every one of these (null pause = until resumed).
@Serializable
data class ConversationPauseRequest(val hours: Int?)

@Serializable
data class ContactDetailsRequest(val name: String, val phone: String, val email: String, val note: String, val tags: List<String>)

@Serializable
data class WorkingHoursDto(val days: List<Int>, val from: String, val to: String)

@Serializable
data class AutoMessagesRequest(
    val pauseHours: Int,
    val welcomeMessage: String,
    val awayMessage: String,
    val contactQuestion: String,
    val workingHours: WorkingHoursDto,
    val timezone: String,
    val followUpEnabled: Boolean,
    val followUpHours: Int,
    val followUpMessage: String,
    val storyMentionReply: String,
)
