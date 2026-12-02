package com.dalilacom.app.data.network

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.setValue
import kotlinx.serialization.Serializable

/** The free days of the auto-responder's launch offer, as the admin set them in the plans (0 = no offer). */
object ResponderOffer {
    var days by mutableIntStateOf(30)
}

@Serializable
data class ResponderOfferDto(val trialDays: Int = 0)
