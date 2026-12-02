package com.dalilacom.app.data.network

import kotlinx.serialization.Serializable

// What the owner taught the AI: typed notes, a text file, the text of a page of their website.

@Serializable
data class KnowledgeDto(
    val id: String,
    val title: String = "",
    val kind: String = "TEXT",
    val url: String? = null,
    val fetchedAt: String? = null,
    val length: Int = 0,
    val preview: String = "",
)

// Two bodies, as the server takes either a text or an address.
@Serializable
data class KnowledgeTextRequest(val title: String, val text: String)

@Serializable
data class KnowledgeUrlRequest(val url: String)
