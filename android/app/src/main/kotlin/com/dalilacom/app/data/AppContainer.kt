package com.dalilacom.app.data

import android.content.Context
import com.dalilacom.app.data.network.ApiClient
import com.dalilacom.app.data.repository.AccountRepository
import com.dalilacom.app.data.repository.AccountingRepository
import com.dalilacom.app.data.repository.AuthRepository
import com.dalilacom.app.data.repository.BroadcastRepository
import com.dalilacom.app.data.repository.CartRepository
import com.dalilacom.app.data.repository.StoreRepository
import com.dalilacom.app.data.repository.DiscoverRepository
import com.dalilacom.app.data.repository.MembershipRepository
import com.dalilacom.app.data.repository.MerchantRepository
import com.dalilacom.app.data.repository.NotificationRepository
import com.dalilacom.app.data.repository.OrderRepository
import com.dalilacom.app.data.repository.PlacesRepository
import com.dalilacom.app.data.repository.ProductRepository
import com.dalilacom.app.data.repository.ProfileRepository
import com.dalilacom.app.data.repository.ResponderRepository
import com.dalilacom.app.data.store.SessionStore
import com.dalilacom.app.data.store.TokenStore
import kotlinx.coroutines.launch

/** A place the user asked directions to; handed from the place page to the map screen. */
data class RouteTarget(val id: String, val name: String, val latitude: Double, val longitude: Double)

/** Simple hand-rolled DI container — one instance shared across the app via MainActivity. */
class AppContainer(context: Context) {
    val pendingRoute = kotlinx.coroutines.flow.MutableStateFlow<RouteTarget?>(null)
    val pendingDoctorBooking = kotlinx.coroutines.flow.MutableStateFlow<String?>(null)

    val tokenStore = TokenStore(context.applicationContext)
    private val offlineInit = com.dalilacom.app.data.network.OfflineStore.init(context)
    val sessionStore = SessionStore(context.applicationContext)
    /** Fires when the server no longer accepts the stored session; the screens go back to the start (see NavGraph). */
    val sessionExpired = kotlinx.coroutines.flow.MutableSharedFlow<Unit>(extraBufferCapacity = 1)
    private val actingInit = com.dalilacom.app.data.network.ActingBusiness.init(context)
    private val api = ApiClient.create(
        tokenStore,
        languageProvider = { com.dalilacom.app.ui.i18n.AppLanguages.find(kotlinx.coroutines.runBlocking { sessionStore.getLanguage() }).code },
        onSessionExpired = {
            kotlinx.coroutines.runBlocking { tokenStore.clearToken(); sessionStore.clearRole() } // saved offline data stays: the same account sees it again after signing in
            sessionExpired.tryEmit(Unit)
        },
    )

    /** How many wallet units make a dollar, so prices show in USD (see Usd). */
    private val usdRateInit = kotlinx.coroutines.CoroutineScope(kotlinx.coroutines.Dispatchers.IO).launch {
        runCatching { api.getWalletRate().body()?.creditsPerUsd?.takeIf { it > 0 }?.let { com.dalilacom.app.data.network.Usd.creditsPerUsd = it } }
    }

    val authRepository = AuthRepository(api, tokenStore, sessionStore)
    val membershipRepository = MembershipRepository(api)
    val discoverRepository = DiscoverRepository(api)
    val productRepository = ProductRepository(api)
    val cartRepository = CartRepository(api)
    val storeRepository = StoreRepository(api)
    val marketplaceRepository = com.dalilacom.app.data.repository.MarketplaceRepository(api)
    val reviewsRepository = com.dalilacom.app.data.repository.ReviewsRepository(api)
    val orderRepository = OrderRepository(api)
    val merchantRepository = MerchantRepository(api, sessionStore)
    val responderRepository = ResponderRepository(api)
    val placesRepository = PlacesRepository(api)
    val doctorCareRepository = com.dalilacom.app.data.repository.DoctorCareRepository(api)
    val fitnessPlansRepository = com.dalilacom.app.data.repository.FitnessPlansRepository(api)
    val profileRepository = ProfileRepository(api)
    val notificationRepository = NotificationRepository(api, context.applicationContext)
    val broadcastRepository = BroadcastRepository(api)
    val accountRepository = AccountRepository(api, tokenStore)
    val accountingRepository = AccountingRepository(api)
    val staffRepository = com.dalilacom.app.data.repository.StaffRepository(api)
    val hrRepository = com.dalilacom.app.data.repository.HrRepository(api)
    val landmarkRepository = com.dalilacom.app.data.repository.LandmarkRepository(api)
    val shopAffiliateRepository = com.dalilacom.app.data.repository.ShopAffiliateRepository(api)

    init {
        com.dalilacom.app.data.network.OfflineStore.watchConnection(context) { tokenStore.getToken() }
        // our social media pages the owner switched on: read once at start; until they load the Facebook page shows
        kotlinx.coroutines.CoroutineScope(kotlinx.coroutines.Dispatchers.IO).launch { storeRepository.socialLinks()?.let { com.dalilacom.app.ui.common.SocialLinks.links.value = it } }
        kotlinx.coroutines.CoroutineScope(kotlinx.coroutines.Dispatchers.IO).launch { responderRepository.offerDays()?.let { com.dalilacom.app.data.network.ResponderOffer.days = it } }
        kotlinx.coroutines.CoroutineScope(kotlinx.coroutines.Dispatchers.IO).launch { storeRepository.siteSlideSeconds()?.takeIf { it in 3..60 }?.let { com.dalilacom.app.ui.common.SiteSlides.seconds.value = it } }
    }
}
