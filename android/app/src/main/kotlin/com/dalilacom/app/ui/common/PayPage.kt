package com.dalilacom.app.ui.common

import kotlinx.coroutines.flow.MutableSharedFlow

/**
 * Every paid plan button goes to the payment page, where the person pays from the wallet or directly (card, PayPal,
 * bank). The navigation graph fills [isPaid] and listens to [requests].
 */
object PayPage {
    var isPaid: suspend (String) -> Boolean = { false }
    val requests = MutableSharedFlow<String>(extraBufferCapacity = 1)

    /** True when the plan costs money: the payment page was asked for and the caller does nothing more. */
    suspend fun openIfPaid(planId: String): Boolean {
        if (!isPaid(planId)) return false
        requests.tryEmit(planId)
        return true
    }
}
