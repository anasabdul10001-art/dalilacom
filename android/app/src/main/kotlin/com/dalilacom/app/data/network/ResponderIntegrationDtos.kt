package com.dalilacom.app.data.network

import kotlinx.serialization.Serializable

// The owner's own programs that hear about what happens in the responder.

@Serializable
data class IntegrationDto(
    val id: String,
    val name: String = "",
    val url: String = "",
    val events: List<String> = emptyList(),
    val isActive: Boolean = true,
    val lastStatus: String? = null,
    // only when it was just created: the signing secret is shown once
    val secret: String? = null,
)

@Serializable
data class IntegrationTestDto(val ok: Boolean = false)

@Serializable
data class SheetsScriptDto(val script: String = "")

// No defaults: every field is sent.
@Serializable
data class IntegrationCreateRequest(val name: String, val url: String, val events: List<String>)

@Serializable
data class IntegrationActiveRequest(val isActive: Boolean)
