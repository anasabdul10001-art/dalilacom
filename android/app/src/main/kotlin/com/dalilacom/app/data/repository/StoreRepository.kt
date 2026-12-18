package com.dalilacom.app.data.repository

import com.dalilacom.app.data.network.ApiService
import com.dalilacom.app.data.network.StoreHomeDto
import com.dalilacom.app.data.network.StoreListDto
import com.dalilacom.app.data.network.StoreProductDto
import com.dalilacom.app.R
import com.dalilacom.app.data.network.AiDraftRequest
import com.dalilacom.app.data.network.AiDraftResponseDto
import com.dalilacom.app.data.network.ProductPhotoDto
import com.dalilacom.app.data.network.StoreSectionDto
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.RequestBody.Companion.toRequestBody
import com.dalilacom.app.data.network.AdBookingDto
import com.dalilacom.app.data.network.BannerBookRequest
import com.dalilacom.app.data.network.BannerBookingDto
import com.dalilacom.app.data.network.BookAdRequest
import com.dalilacom.app.data.network.AdPackagesDto
import com.dalilacom.app.data.network.MyAdDto
import com.dalilacom.app.data.network.StoreBannersDto
import com.dalilacom.app.data.network.errorText
import com.dalilacom.app.data.network.safeApiCall
import com.dalilacom.app.ui.i18n.AppStrings
import com.dalilacom.app.ui.common.Market

/** Where the shopper wants to look: the whole country, one governorate/city, or some km around a point. */
data class StoreScope(
    val scope: String = "country",
    val cityId: String? = null,
    val radiusKm: Int? = null,
    val lat: Double? = null,
    val lng: Double? = null,
)

class StoreRepository(private val api: ApiService) {
    /** The shopper's country and its currency (the account's country, else where they connect from). */
    suspend fun appUpdate(): com.dalilacom.app.data.network.AppUpdateDto? = safeApiCall { api.appUpdate() }?.takeIf { it.isSuccessful }?.body()

    suspend fun siteSlideSeconds(): Int? = safeApiCall { api.siteSlides() }?.takeIf { it.isSuccessful }?.body()?.seconds

    suspend fun socialLinks(): List<com.dalilacom.app.data.network.SocialLinkDto>? = safeApiCall { api.socialLinks() }?.takeIf { it.isSuccessful }?.body()?.links

    suspend fun market(): String? = safeApiCall { api.market() }?.takeIf { it.isSuccessful }?.body()?.currencyCode?.ifBlank { null }

    suspend fun home(s: StoreScope): StoreHomeDto? =
        safeApiCall { api.storeHome(s.scope, s.cityId, s.radiusKm, s.lat, s.lng) }?.takeIf { it.isSuccessful }?.body()?.also { if (it.currency.isNotBlank()) Market.currency = it.currency }

    suspend fun products(q: String?, section: String?, deals: Boolean, sort: String, offset: Int, s: StoreScope, merchantId: String? = null, limit: Int = 24, auctions: Boolean = false, merchant: String? = null, from: String? = null, to: String? = null, minSold: Int? = null): StoreListDto? =
        safeApiCall { api.storeProducts(q?.ifBlank { null }, section?.ifBlank { null }, if (deals) "1" else null, merchantId, sort, limit, offset, s.scope, s.cityId, s.radiusKm, s.lat, s.lng, if (auctions) "1" else null, merchant?.ifBlank { null }, from?.ifBlank { null }, to?.ifBlank { null }, minSold?.takeIf { it > 0 }) }
            ?.takeIf { it.isSuccessful }?.body()?.also { if (it.currency.isNotBlank()) Market.currency = it.currency }

    private fun jpeg(bytes: ByteArray) = bytes.toRequestBody("image/jpeg".toMediaType())

    /** The store searched with a photo: what it shows, and the matching products. */
    suspend fun allSections(): List<StoreSectionDto> = safeApiCall { api.storeSections("1") }?.takeIf { it.isSuccessful }?.body().orEmpty()

    suspend fun uploadProductPhoto(bytes: ByteArray): Result<ProductPhotoDto> {
        val response = safeApiCall { api.uploadProductPhoto(jpeg(bytes)) } ?: return Result.failure(Exception(AppStrings.get(R.string.photo_offline)))
        val body = response.body()
        return if (response.isSuccessful && body != null) Result.success(body) else Result.failure(Exception(errorText(response, AppStrings.get(R.string.photo_failed))))
    }

    /** The shop edits one of its photos into a new copy: clean (free) or, with the AI, white_bg / studio / recolor. */
    suspend fun editPhoto(photoId: String, action: String, color: String? = null): Result<com.dalilacom.app.data.network.PhotoEditResponse> {
        val response = safeApiCall { api.editProductPhoto(photoId, com.dalilacom.app.data.network.PhotoEditRequest(action, color)) } ?: return Result.failure(Exception(AppStrings.get(R.string.photo_offline)))
        val body = response.body()
        return if (response.isSuccessful && body != null) Result.success(body) else Result.failure(Exception(errorText(response, AppStrings.get(R.string.photo_failed))))
    }

    suspend fun aiPackages(): com.dalilacom.app.data.network.AiPackagesDto? = safeApiCall { api.aiPackages() }?.takeIf { it.isSuccessful }?.body()

    suspend fun setAiAutoRenew(on: Boolean): Result<com.dalilacom.app.data.network.AiQuotaDto> {
        val response = safeApiCall { api.aiAutoRenew(com.dalilacom.app.data.network.AiAutoRenewRequest(on)) } ?: return Result.failure(Exception(AppStrings.get(R.string.photo_offline)))
        val body = response.body()
        return if (response.isSuccessful && body != null) Result.success(body.quota) else Result.failure(Exception(errorText(response, AppStrings.get(R.string.photo_failed))))
    }

    suspend fun buyAiPackage(id: String): Result<com.dalilacom.app.data.network.AiQuotaDto> {
        val response = safeApiCall { api.aiSubscribe(com.dalilacom.app.data.network.AiSubscribeRequest(id)) } ?: return Result.failure(Exception(AppStrings.get(R.string.photo_offline)))
        val body = response.body()
        return if (response.isSuccessful && body != null) Result.success(body.quota) else Result.failure(Exception(errorText(response, AppStrings.get(R.string.photo_failed))))
    }

    suspend fun productCategories(): List<com.dalilacom.app.data.network.ProductCategoryDto> =
        safeApiCall { api.productCategories() }?.takeIf { it.isSuccessful }?.body().orEmpty()

    suspend fun searchProductCategories(query: String): List<com.dalilacom.app.data.network.ProductCategoryHitDto> =
        safeApiCall { api.searchProductCategories(query) }?.takeIf { it.isSuccessful }?.body().orEmpty()

    /** A shop adds a category of its own under an existing one; returns its id. */
    suspend fun addProductCategory(name: String, parentId: String): Result<String> {
        val response = safeApiCall { api.addProductCategory(com.dalilacom.app.data.network.AddProductCategoryRequest(name, parentId)) }
            ?: return Result.failure(Exception(AppStrings.get(R.string.photo_offline)))
        val body = response.body()
        return if (response.isSuccessful && body != null) Result.success(body.id) else Result.failure(Exception(errorText(response, AppStrings.get(R.string.pc_add_failed))))
    }

    /** The calendar of the advertising spaces for an ad of [days] days. */
    suspend fun adAvailability(days: Int): List<com.dalilacom.app.data.network.AdDayDto> =
        safeApiCall { api.adAvailability(days) }?.takeIf { it.isSuccessful }?.body()?.days.orEmpty()

    suspend fun aiQuota(): com.dalilacom.app.data.network.AiQuotaDto? = safeApiCall { api.aiQuota() }?.takeIf { it.isSuccessful }?.body()

    /** [lang]: the language the shop wants its product written in. */
    suspend fun aiDraft(photoId: String, lang: String): Result<AiDraftResponseDto> {
        val response = safeApiCall { api.aiDraft(AiDraftRequest(photoId, lang)) } ?: return Result.failure(Exception(AppStrings.get(R.string.photo_offline)))
        val body = response.body()
        return if (response.isSuccessful && body != null) Result.success(body) else Result.failure(Exception(errorText(response, AppStrings.get(R.string.wiz_ai_miss))))
    }

    suspend fun banners(): StoreBannersDto? = safeApiCall { api.storeBanners() }?.takeIf { it.isSuccessful }?.body()

    suspend fun bannerClick(id: String) { safeApiCall { api.bannerClick(id) } }

    suspend fun adClick(id: String) { safeApiCall { api.adClick(id) } }

    suspend fun bookBanner(days: Int, phone: String, start: String?, whatsapp: String?, note: String?): Result<BannerBookingDto> {
        val response = safeApiCall { api.bookBanner(BannerBookRequest(days, phone, start, whatsapp?.ifBlank { null }, note?.ifBlank { null })) } ?: return Result.failure(Exception(AppStrings.get(R.string.ads_failed)))
        val body = response.body()
        return if (response.isSuccessful && body != null) Result.success(body) else Result.failure(Exception(errorText(response, AppStrings.get(R.string.ads_failed))))
    }

    suspend fun myBannerBookings(): List<BannerBookingDto> = safeApiCall { api.myBannerBookings() }?.takeIf { it.isSuccessful }?.body().orEmpty()

    suspend fun cancelBannerBooking(id: String): Result<Unit> {
        val response = safeApiCall { api.cancelBannerBooking(id) } ?: return Result.failure(Exception(AppStrings.get(R.string.ads_failed)))
        return if (response.isSuccessful) Result.success(Unit) else Result.failure(Exception(errorText(response, AppStrings.get(R.string.ads_failed))))
    }

    /** The picture of a booking (kind: "banner" or "space"); returns the server's own message when it was refused. */
    suspend fun uploadAdPicture(kind: String, bookingId: String, jpeg: ByteArray): Result<Unit> {
        val body = jpeg.toRequestBody("image/jpeg".toMediaType())
        val response = safeApiCall { if (kind == "banner") api.uploadBannerImage(bookingId, body) else api.uploadAdImage(bookingId, body) } ?: return Result.failure(Exception(AppStrings.get(R.string.ads_failed)))
        return if (response.isSuccessful) Result.success(Unit) else Result.failure(Exception(errorText(response, AppStrings.get(R.string.ads_img_upload_fail))))
    }

    suspend fun adPackages(): AdPackagesDto? = safeApiCall { api.adPackages() }?.takeIf { it.isSuccessful }?.body()

    suspend fun myAds(): List<MyAdDto> = safeApiCall { api.myAds() }?.takeIf { it.isSuccessful }?.body().orEmpty()

    suspend fun cancelAd(id: String): Result<Unit> {
        val response = safeApiCall { api.cancelAd(id) } ?: return Result.failure(Exception(AppStrings.get(R.string.ads_failed)))
        return if (response.isSuccessful) Result.success(Unit) else Result.failure(Exception(errorText(response, AppStrings.get(R.string.ads_failed))))
    }

    suspend fun bookAd(productId: String, days: Int, start: String?): Result<AdBookingDto> {
        val response = safeApiCall { api.bookAd(BookAdRequest(productId, days, start)) } ?: return Result.failure(Exception(AppStrings.get(R.string.ads_failed)))
        val body = response.body()
        return if (response.isSuccessful && body != null) Result.success(body) else Result.failure(Exception(errorText(response, AppStrings.get(R.string.ads_failed))))
    }

    suspend fun auction(productId: String): com.dalilacom.app.data.network.AuctionDto? = safeApiCall { api.auction(productId) }?.takeIf { it.isSuccessful }?.body()

    suspend fun placeBid(productId: String, amountCents: Int): Result<com.dalilacom.app.data.network.AuctionDto> {
        val response = safeApiCall { api.placeBid(productId, com.dalilacom.app.data.network.BidRequest(amountCents)) } ?: return Result.failure(Exception(AppStrings.get(R.string.auc_failed)))
        val body = response.body()
        return if (response.isSuccessful && body != null) Result.success(body) else Result.failure(Exception(errorText(response, AppStrings.get(R.string.auc_failed))))
    }

    suspend fun checkoutAuction(productId: String, request: com.dalilacom.app.data.network.AuctionCheckoutRequest): Result<Unit> {
        val response = safeApiCall { api.checkoutAuction(productId, request) } ?: return Result.failure(Exception(AppStrings.get(R.string.auc_failed)))
        return if (response.isSuccessful) Result.success(Unit) else Result.failure(Exception(errorText(response, AppStrings.get(R.string.auc_failed))))
    }

    suspend fun wonAuctions(): List<com.dalilacom.app.data.network.WonAuctionDto> = safeApiCall { api.wonAuctions() }?.takeIf { it.isSuccessful }?.body().orEmpty()

    suspend fun product(id: String): StoreProductDto? =
        safeApiCall { api.storeProduct(id) }?.takeIf { it.isSuccessful }?.body()?.also { if (it.currency.isNotBlank()) Market.currency = it.currency }
}
