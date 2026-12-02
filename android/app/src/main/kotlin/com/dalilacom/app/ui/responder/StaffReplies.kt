package com.dalilacom.app.ui.responder

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.padding
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.collectAsState
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.lifecycle.viewmodel.initializer
import androidx.lifecycle.viewmodel.viewModelFactory
import com.dalilacom.app.data.AppContainer
import com.dalilacom.app.data.network.ActingBusiness

/** A support staff member answers the owner's customers: the conversations of the responder, as the owner's (header X-Business-Owner). */
@Composable
fun StaffReplies(container: AppContainer) {
    DisposableEffect(Unit) {
        ActingBusiness.replies = true
        onDispose { ActingBusiness.replies = false }
    }
    val viewModel: ResponderViewModel = viewModel(key = "staff-replies-" + (ActingBusiness.ownerId ?: ""), factory = viewModelFactory { initializer { ResponderViewModel(container.responderRepository, staffMode = true) } })
    val state by viewModel.uiState.collectAsState()
    Column(Modifier.padding(16.dp)) {
        state.error?.let { androidx.compose.material3.Text(it, color = androidx.compose.material3.MaterialTheme.colorScheme.error) }
        ConversationsTab(state, viewModel)
    }
}
