package com.dalilacom.app.ui.common

import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import com.dalilacom.app.R
import com.dalilacom.app.data.network.OfflineStore

/** Shown only while changes made with no connection are still waiting on the phone to be sent. */
@Composable
fun PendingSyncBanner(modifier: Modifier = Modifier.fillMaxWidth()) {
    val n by OfflineStore.pending.collectAsState()
    if (n > 0) Text(stringResource(R.string.offline_pending, n), color = MaterialTheme.colorScheme.tertiary, modifier = modifier)
}
