package com.dalilacom.app.ui.common

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import com.dalilacom.app.R
import com.dalilacom.app.data.network.OfflineStore

/**
 * Shown only while changes made with no connection are still waiting on the phone to be sent, and when the server refused one of
 * them after it was sent (so nothing the user entered disappears without a word).
 */
@Composable
fun PendingSyncBanner(modifier: Modifier = Modifier.fillMaxWidth()) {
    val n by OfflineStore.pending.collectAsState()
    val refused by OfflineStore.refused.collectAsState()
    if (n == 0 && refused.isEmpty()) return
    Column(modifier) {
        if (n > 0) Text(stringResource(R.string.offline_pending, n), color = MaterialTheme.colorScheme.tertiary)
        if (refused.isNotEmpty()) {
            Text(stringResource(R.string.offline_refused, refused.size), color = MaterialTheme.colorScheme.error)
            refused.take(3).forEach { r -> Text(listOf(r.what, r.message).filter { it.isNotBlank() }.joinToString(": "), color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodySmall) }
            AppTextButton(onClick = { OfflineStore.dismissRefused() }) { Text(stringResource(R.string.offline_dismiss)) }
        }
    }
}
