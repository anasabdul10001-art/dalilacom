package com.dalilacom.app.data.network

import kotlinx.serialization.Serializable

// The staff who answer a business's customers, and the conversations assigned to them.

@Serializable
data class TeamMemberDto(val id: String, val name: String = "", val assigned: Int = 0)

@Serializable
data class TeamDto(val me: String? = null, val isOwner: Boolean = true, val staff: List<TeamMemberDto> = emptyList())

// No defaults: a null staffId (nobody) must be sent as it is.
@Serializable
data class AssignRequest(val staffId: String?)

@Serializable
data class AutoAssignRequest(val autoAssign: Boolean)

@Serializable
data class MediaUnderstandingRequest(val mediaUnderstanding: Boolean)

@Serializable
data class ResponderPowerRequest(val enabled: Boolean)
