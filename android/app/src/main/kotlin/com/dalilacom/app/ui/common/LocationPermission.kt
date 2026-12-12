package com.dalilacom.app.ui.common

import android.app.Activity
import android.content.Context
import android.content.ContextWrapper
import android.content.Intent
import android.net.Uri
import android.provider.Settings
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalLifecycleOwner
import androidx.compose.ui.res.stringResource
import androidx.core.app.ActivityCompat
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import com.dalilacom.app.R
import com.dalilacom.app.ui.discover.LocationHelper

/**
 * Asking for the phone's position (owner, 2026-12-12): every time the app is opened while it is not allowed, and right away whenever
 * the person taps something that needs it (my location, the map, directions to a shop); the tapped action carries on once it is allowed.
 * When Android no longer shows its own question (refused twice, or "don't ask again"), our message offers the app settings instead.
 * Only one question is shown at a time: whoever asks while one is open waits for its answer.
 */
object LocationAsk {
    /** Reset when the app is opened fresh (MainActivity), so the question comes back on every launch. */
    var askedThisLaunch = false

    /** Goes up after every answer, so screens that guessed a place without the position can look again. */
    var tick by mutableIntStateOf(0)
        private set

    /** True while a question (Android's or ours) is open: other windows such as the city question wait for it, or they would cover it. */
    var asking by mutableStateOf(false)
        private set

    private const val PREFS = "location_permission"
    private const val KEY_ASKED = "asked"
    private val waiting = mutableListOf<Pair<() -> Unit, () -> Unit>>()

    internal fun join(onGranted: () -> Unit, onDenied: () -> Unit): Boolean {
        waiting += onGranted to onDenied
        if (asking) return false
        asking = true
        return true
    }

    internal fun finish(granted: Boolean) {
        asking = false
        tick++
        val list = waiting.toList()
        waiting.clear()
        list.forEach { (yes, no) -> if (granted) yes() else no() }
    }

    internal fun markAsked(context: Context) {
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putBoolean(KEY_ASKED, true).apply()
    }

    /** Android will not show its own question any more: asked before, and it no longer wants an explanation shown first. */
    internal fun blocked(context: Context): Boolean {
        if (!context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getBoolean(KEY_ASKED, false)) return false
        val activity = context.findActivity() ?: return false
        return LocationHelper.PERMISSIONS.none { ActivityCompat.shouldShowRequestPermissionRationale(activity, it) }
    }
}

private tailrec fun Context.findActivity(): Activity? = when (this) {
    is Activity -> this
    is ContextWrapper -> baseContext.findActivity()
    else -> null
}

/**
 * Returns a function to call when the position is needed: [onGranted] runs at once when it is already allowed, otherwise after the person
 * allows it; [onDenied] runs when they refuse or close the message.
 */
@Composable
fun rememberLocationPermission(onGranted: () -> Unit = {}, onDenied: () -> Unit = {}): () -> Unit {
    val context = LocalContext.current
    val granted by rememberUpdatedState(onGranted)
    val denied by rememberUpdatedState(onDenied)
    var settingsMessage by remember { mutableStateOf(false) }
    var inSettings by remember { mutableStateOf(false) }
    var mine by remember { mutableStateOf(false) }
    val launcher = rememberLauncherForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) { result ->
        mine = false
        LocationAsk.finish(result.values.any { it })
    }

    // back from the app settings: carry on if it was allowed there
    val lifecycleOwner = LocalLifecycleOwner.current
    DisposableEffect(lifecycleOwner) {
        val observer = LifecycleEventObserver { _, event ->
            if (event == Lifecycle.Event.ON_RESUME && inSettings) {
                inSettings = false
                mine = false
                LocationAsk.finish(LocationHelper.hasPermission(context))
            }
        }
        lifecycleOwner.lifecycle.addObserver(observer)
        onDispose {
            lifecycleOwner.lifecycle.removeObserver(observer)
            if (mine) { mine = false; LocationAsk.finish(LocationHelper.hasPermission(context)) } // the screen closed with the question open
        }
    }

    if (settingsMessage) {
        AlertDialog(
            onDismissRequest = { settingsMessage = false; mine = false; LocationAsk.finish(false) },
            title = { Text(stringResource(R.string.loc_ask_title)) },
            text = { Text(stringResource(R.string.loc_ask_settings_body)) },
            confirmButton = {
                TextButton(onClick = {
                    settingsMessage = false
                    inSettings = true
                    val intent = Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", context.packageName, null))
                        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                    if (runCatching { context.startActivity(intent) }.isFailure) { inSettings = false; mine = false; LocationAsk.finish(false) }
                }) { Text(stringResource(R.string.loc_ask_open_settings)) }
            },
            dismissButton = {
                TextButton(onClick = { settingsMessage = false; mine = false; LocationAsk.finish(false) }) { Text(stringResource(R.string.loc_ask_not_now)) }
            },
        )
    }

    return remember {
        {
            if (LocationHelper.hasPermission(context)) granted()
            else if (LocationAsk.join({ granted() }, { denied() })) {
                mine = true
                if (LocationAsk.blocked(context)) settingsMessage = true
                else {
                    LocationAsk.markAsked(context)
                    launcher.launch(LocationHelper.PERMISSIONS)
                }
            }
        }
    }
}

/** Placed once on the home screen: asks on every launch of the app while the position is not allowed. */
@Composable
fun LocationPermissionOnLaunch() {
    val context = LocalContext.current
    val ask = rememberLocationPermission()
    LaunchedEffect(Unit) {
        if (LocationAsk.askedThisLaunch) return@LaunchedEffect
        LocationAsk.askedThisLaunch = true
        if (!LocationHelper.hasPermission(context)) ask()
    }
}
