package com.dalilacom.app.data.network

import kotlinx.serialization.Serializable

// Multi-step conversations of the auto-responder: questions asked one after the other, the answers kept together.

@Serializable
data class FlowStepDto(val question: String = "", val kind: String = "TEXT", val options: List<String> = emptyList())

@Serializable
data class ResponderFlowDto(
    val id: String,
    val name: String = "",
    val keywords: List<String> = emptyList(),
    val steps: List<FlowStepDto> = emptyList(),
    val doneMessage: String = "",
    val isActive: Boolean = true,
)

@Serializable
data class FlowAnswerDto(val question: String = "", val answer: String = "")

@Serializable
data class FlowRequestDto(val id: String, val authorName: String = "", val flow: String = "", val finishedAt: String? = null, val answers: List<FlowAnswerDto> = emptyList())

// No defaults below: a default is not sent, and the server must receive every one of these.
@Serializable
data class FlowSaveRequest(val name: String, val keywords: List<String>, val steps: List<FlowStepDto>, val doneMessage: String)

@Serializable
data class FlowActiveRequest(val isActive: Boolean)
