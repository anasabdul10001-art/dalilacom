package com.dalilacom.app.data.network

import kotlinx.serialization.Serializable

@Serializable
data class RegisterRequest(val email: String, val password: String, val fullName: String, val countryCode: String? = null, val cityId: String? = null, val referralCode: String? = null, val acceptTerms: Boolean? = null)

@Serializable
data class LoginRequest(val email: String, val password: String)

@Serializable data class DoctorAppointmentSlotDto(val startsAt: String, val endsAt: String, val time: String)
@Serializable data class DoctorAppointmentDayDto(val date: String, val slots: List<DoctorAppointmentSlotDto> = emptyList())
@Serializable data class DoctorAppointmentPublicDoctorDto(val id: String, val name: String, val address: String? = null, val phone: String? = null)
@Serializable data class DoctorAppointmentRefDto(val id: String, val businessName: String? = null, val name: String? = null, val address: String? = null, val phone: String? = null)
@Serializable data class DoctorAppointmentScheduleDto(val doctor: DoctorAppointmentPublicDoctorDto, val timezone: String, val slotMinutes: Int = 30, val days: List<DoctorAppointmentDayDto> = emptyList())
@Serializable data class DoctorAppointmentBookBody(val startsAt: String, val kind: String = "VISIT", val shareMedicalFile: Boolean = false, val visitReason: String = "")
@Serializable data class DoctorAppointmentSettingsBody(val enabled: Boolean, val slotMinutes: Int, val advanceDays: Int)
@Serializable data class DoctorAppointmentSettingsDto(val enabled: Boolean, val slotMinutes: Int, val advanceDays: Int, val hasHours: Boolean = true)
@Serializable data class DoctorAppointmentPersonDto(val id: String, val fullName: String, val email: String? = null, val phone: String? = null)
@Serializable data class DoctorAppointmentDiagnosisDto(val title: String? = null, val body: String? = null, val createdAt: String? = null)
@Serializable data class DoctorAppointmentDto(val id: String, val startsAt: String, val endsAt: String, val status: String, val kind: String = "VISIT", val medicalFileShared: Boolean = false, val visitReason: String? = null, val latestDiagnosis: DoctorAppointmentDiagnosisDto? = null, val doctor: DoctorAppointmentRefDto? = null, val patient: DoctorAppointmentPersonDto? = null)
@Serializable data class DoctorAppointmentListDto(val items: List<DoctorAppointmentDto> = emptyList())
@Serializable data class ClinicAppointmentListDto(val items: List<DoctorAppointmentDto> = emptyList())

@Serializable data class DoctorCareRequestBody(val email: String)
@Serializable data class DoctorCareRespondBody(val accept: Boolean)
@Serializable data class DoctorCareRecordBody(val kind: String, val title: String, val body: String)
@Serializable data class DoctorCarePatientDto(val id: String, val fullName: String, val email: String)
@Serializable data class DoctorCareDoctorDto(val id: String, val businessName: String, val category: DoctorCareCategoryDto? = null, val address: String? = null)
@Serializable data class DoctorCareCategoryDto(val name: String)
@Serializable data class DoctorCareConnectionDto(val id: String, val status: String, val requestedAt: String? = null, val consentedAt: String? = null, val revokedAt: String? = null, val patient: DoctorCarePatientDto? = null, val doctor: DoctorCareDoctorDto? = null)
@Serializable data class DoctorCareProfileDto(val id: String, val name: String, val approved: Boolean)
@Serializable data class DoctorCareDto(val mode: String, val doctor: DoctorCareProfileDto? = null, val patients: List<DoctorCareConnectionDto> = emptyList(), val requests: List<DoctorCareConnectionDto> = emptyList(), val doctors: List<DoctorCareConnectionDto> = emptyList())
@Serializable data class DoctorCareRecordDto(val id: String, val kind: String, val title: String, val body: String, val createdAt: String, val authorName: String)
@Serializable data class DoctorCareRecordsDto(val items: List<DoctorCareRecordDto> = emptyList())

@Serializable
data class UserDto(val id: String, val email: String, val fullName: String, val role: String, val emailVerified: Boolean = false)

@Serializable
data class ProfileDto(
    val id: String,
    val email: String,
    val emailVerified: Boolean = false,
    val phone: String? = null,
    val fullName: String,
    val role: String,
    val bio: String? = null,
    val countryCode: String? = null,
    val cityId: String? = null,
    val vatNumber: String? = null,
    val avatarUrl: String? = null,
)

@Serializable
data class UpdateProfileRequest(
    val fullName: String? = null,
    val bio: String? = null,
    val language: String? = null,
    val phone: String? = null,
    val countryCode: String? = null,
    val cityId: String? = null,
    val vatNumber: String? = null,
)

@Serializable
data class SellerPaymentMethodDto(val id: String = "", val provider: String, val recipientName: String, val accountNumber: String, val isEnabled: Boolean = true)
@Serializable
data class SellerPaymentMethodsResponse(val methods: List<SellerPaymentMethodDto> = emptyList(), val available: Boolean = false, val providers: List<String> = emptyList())
@Serializable
data class SellerPaymentMethodsRequest(val methods: List<SellerPaymentMethodDto> = emptyList(), val managed: List<String> = emptyList())
@Serializable
data class TransferReferenceRequest(val reference: String)

// `confirm` has no default on purpose: defaults are not sent, and the server insists on an explicit true.
@Serializable
data class DeleteAccountRequest(val confirm: Boolean, val password: String? = null)

@Serializable
data class LocationRequest(val latitude: Double, val longitude: Double, val consent: Boolean? = null)

@Serializable
data class MeResponse(val user: UserDto, val emailDeliveryEnabled: Boolean = false)

@Serializable
data class ResendVerificationRequest(val email: String)

@Serializable
data class AuthResponse(val token: String, val user: UserDto)

@Serializable
data class PlaceDto(val name: String, val detail: String? = null, val country: String, val latitude: Double, val longitude: Double, val token: String)

@Serializable
data class DetectedPlaceDto(val country: String? = null, val city: PlaceDto? = null)

@Serializable
data class PickCityRequest(val token: String)

@Serializable
data class PickedCityDto(val country: GeoUnitDto, val city: GeoUnitDto)

@Serializable
data class GeoPointDto(val id: String, val latitude: Double? = null, val longitude: Double? = null)

@Serializable
data class GeoUnitDto(val id: String, val name: String, val nameArabic: String? = null, val nameEnglish: String? = null, val isoCode2: String? = null, val parentId: String? = null)

@Serializable
data class ChangeEmailRequest(val newEmail: String, val password: String? = null)

@Serializable
data class ForgotPasswordRequest(val email: String)

@Serializable
data class ChangePasswordRequest(val currentPassword: String, val newPassword: String)

@Serializable
data class ChangePasswordResponse(val token: String)

@Serializable
data class AddressDto(
    val id: String,
    val label: String? = null,
    val isDefault: Boolean = false,
    val street: String? = null,
    val buildingNumber: String? = null,
    val country: GeoUnitDto,
    val region: GeoUnitDto? = null,
    val city: GeoUnitDto? = null,
    val area: GeoUnitDto? = null,
)

@Serializable
data class AddressRequest(
    val countryId: String,
    val regionId: String? = null,
    val cityId: String? = null,
    val areaId: String? = null,
    val street: String? = null,
    val buildingNumber: String? = null,
    val postalCode: String? = null,
    val label: String? = null,
    val isDefault: Boolean,
)

@Serializable
data class ReviewShopDto(val businessName: String? = null)

@Serializable
data class ReviewSenderDto(val fullName: String? = null, val email: String? = null, val merchantProfile: ReviewShopDto? = null)

@Serializable
data class ReviewItemDto(
    val id: String,
    val title: String,
    val body: String,
    val scope: String = "",
    val radiusKm: Double? = null,
    val targeted: Int = 0,
    val productId: String? = null,
    val discountId: String? = null,
    val aiVerdict: String? = null,
    val aiReasons: List<String>? = null,
    val sender: ReviewSenderDto? = null,
)

@Serializable
data class RejectRequest(val reason: String)

// isDefault has no default on purpose: defaults are not sent.
@Serializable
data class DefaultAddressRequest(val isDefault: Boolean)

@Serializable
data class BroadcastPreviewRequest(val radiusKm: Double? = null, val followers: Boolean? = null, val geoUnitId: String? = null)

@Serializable
data class BroadcastPreviewDto(val count: Int = 0, val cap: Int = 0, val limit: Int? = null, val remainingThisMonth: Int? = null, val price: Int = 0, val balance: Int? = null)

@Serializable
data class BroadcastRequest(val title: String, val body: String, val radiusKm: Double? = null, val followers: Boolean? = null, val geoUnitId: String? = null, val productId: String? = null, val discountId: String? = null)

@Serializable
data class BroadcastResultDto(val id: String = "", val status: String = "", val targeted: Int = 0, val delivered: Int = 0, val reasons: List<String> = emptyList())

@Serializable
data class BroadcastDto(
    val id: String,
    val title: String,
    val body: String,
    val status: String,
    val targeted: Int = 0,
    val delivered: Int = 0,
    val reviewNote: String? = null,
    val creditsCharged: Int = 0,
    val createdAt: String = "",
)

@Serializable
data class SocialProvidersDto(val google: Boolean = false, val facebook: Boolean = false)

@Serializable
data class SocialExchangeRequest(val ticket: String)

@Serializable
data class SocialCompleteRequest(val pending: String, val email: String)

@Serializable
data class MessageResponse(val message: String? = null, val error: String? = null)

@Serializable
data class MembershipPlanDto(
    val id: String,
    val name: String,
    val durationDays: Int,
    val priceCents: Int,
    val currency: String,
)

@Serializable
data class SubscribeRequest(val planId: String)

@Serializable
data class MembershipDto(
    val id: String? = null,
    val memberNumber: String,
    val status: String,
    val startDate: String,
    val endDate: String,
    val isTrial: Boolean = false,
)

@Serializable
data class QrCodeDto(
    val memberNumber: String,
    val code: String,
    val expiresInSeconds: Int,
)

@Serializable
data class CategoryDto(
    val id: String,
    val name: String,
    val slug: String,
    val icon: String? = null,
    val merchantCount: Int = 0,
    /** Work done online: a shop in this profession needs no place on the map. */
    val online: Boolean = false,
    val children: List<CategoryDto> = emptyList(),
)

/** One result of typing a profession: the profession and where it sits (section > profession). */
@Serializable
data class CategoryHitDto(
    val id: String,
    val name: String,
    val path: String = "",
    val icon: String? = null,
    val online: Boolean = false,
)

@Serializable
data class MyLocationDto(val location: MyLocationPointDto? = null)

@Serializable
data class MyLocationPointDto(val latitude: Double, val longitude: Double)

/** The professions a shop's own name points to (its words first, then the AI): [source] is WORDS, AI or NONE. */
@Serializable
data class NameGuessDto(val items: List<CategoryHitDto> = emptyList(), val source: String = "NONE")

/** A profession a shop proposed, and what the team decided. */
@Serializable
data class CategorySuggestionDto(val name: String, val status: String, val note: String? = null)

@Serializable
data class CategorySuggestRequest(val name: String)

@Serializable
data class DiscountSectionDto(val id: String, val name: String, val nameEn: String = "")

/** A discount as customers see it on a shop page: what it covers, until when, and its limits. */
@Serializable
data class DiscountDto(
    val id: String,
    val title: String,
    val percent: Int,
    val description: String? = null,
    val endDate: String? = null,
    val perCustomerLimit: Int? = null,
    val maxCustomers: Int? = null,
    val scope: String = "ALL",
    val section: DiscountSectionDto? = null,
    val productNames: List<String> = emptyList(),
    val peopleLeft: Int? = null,
    val myTimesLeft: Int? = null,
)

/** A discount in the shop's own list, with its state, review result and how it has been used. */
@Serializable
data class MyDiscountDto(
    val id: String,
    val title: String,
    val percent: Int,
    val description: String? = null,
    val startDate: String? = null,
    val endDate: String? = null,
    val maxCustomers: Int? = null,
    val perCustomerLimit: Int? = null,
    val isActive: Boolean = true,
    val status: String = "PENDING",
    val rejectionReason: String? = null,
    val state: String = "PENDING",
    val productIds: List<String> = emptyList(),
    val scopeSection: String? = null,
    val scope: String = "ALL",
    val section: DiscountSectionDto? = null,
    val productNames: List<String> = emptyList(),
    val uses: Int = 0,
    val customers: Int = 0,
    val savedCents: Int = 0,
)

/** What the form sends; null fields are sent too so an edit can clear a limit or an end date. */
@OptIn(kotlinx.serialization.ExperimentalSerializationApi::class)
@Serializable
data class DiscountInput(
    @kotlinx.serialization.EncodeDefault val title: String,
    @kotlinx.serialization.EncodeDefault val percent: Int,
    @kotlinx.serialization.EncodeDefault val description: String? = null,
    @kotlinx.serialization.EncodeDefault val scope: String = "ALL",
    @kotlinx.serialization.EncodeDefault val scopeSection: String? = null,
    @kotlinx.serialization.EncodeDefault val productIds: List<String> = emptyList(),
    @kotlinx.serialization.EncodeDefault val startDate: String? = null,
    @kotlinx.serialization.EncodeDefault val endDate: String? = null,
    @kotlinx.serialization.EncodeDefault val maxCustomers: Int? = null,
    @kotlinx.serialization.EncodeDefault val perCustomerLimit: Int? = null,
)

@Serializable
data class DiscountPatchRequest(val isActive: Boolean? = null, val endNow: Boolean? = null)

/** One of the shop's running discounts, as seen when a member is scanned. */
@Serializable
data class VerifiedDiscountDto(
    val id: String,
    val title: String,
    val percent: Int,
    val description: String? = null,
    val endDate: String? = null,
    val eligible: Boolean = true,
    val usedByMember: Int = 0,
    val remainingForMember: Int? = null,
    val scope: String = "ALL",
    val section: DiscountSectionDto? = null,
    val productNames: List<String> = emptyList(),
)

@Serializable
data class MerchantDto(
    val id: String,
    val businessName: String,
    val address: String? = null,
    val latitude: Double? = null,
    val longitude: Double? = null,
    val category: CategoryDto? = null,
    val discounts: List<DiscountDto> = emptyList(),
    val distanceKm: Double? = null,
    val phone: String? = null,
    val whatsapp: String? = null,
    val socialLinks: Map<String, String>? = null,
    val openingHours: Map<String, List<HourRangeDto>>? = null,
    val isDoctor: Boolean = false,
    val appointmentBookingEnabled: Boolean = false,
    val isFitnessProvider: Boolean = false,
    val fitnessProfile: FitnessProfileDto? = null,
    val fitnessOffers: List<FitnessOfferDto> = emptyList(),
    val openStatus: OpenStatusDto? = null,
    val bio: String? = null,
    val avatarUrl: String? = null,
    val rating: Double = 0.0,
    val ratingCount: Int = 0,
    val followersCount: Int = 0,
    /** The branch this entry is shown at (the nearest one to the customer), when the shop has several places. */
    val branchName: String? = null,
    val branchCount: Int = 0,
    val branches: List<BranchDto> = emptyList(),
    val locations: List<MerchantMapLocationDto> = emptyList(),
)

@Serializable
data class MerchantMapLocationDto(
    val id: String,
    val branchName: String? = null,
    val address: String? = null,
    val latitude: Double,
    val longitude: Double,
)

@Serializable
data class FitnessProfileDto(
    val displayName: String? = null,
    val headline: String? = null,
    val yearsExperience: Int? = null,
    val specialties: List<String> = emptyList(),
    val achievements: List<String> = emptyList(),
    val certifications: List<String> = emptyList(),
    val certificationPhotoIds: List<String> = emptyList(),
    val paymentAccountName: String? = null,
    val syriatelCash: String? = null,
    val mtnCash: String? = null,
    val shamCash: String? = null,
    /** False outside Syria: the Syrian payment accounts above are then neither shown nor saved. */
    val syriaPayments: Boolean = true,
)

/** Another place of the same shop, maybe in another city. */
@Serializable
data class BranchDto(
    val id: String,
    val name: String,
    val city: String? = null,
    val address: String? = null,
    val phone: String? = null,
    val latitude: Double,
    val longitude: Double,
)

@Serializable
data class BranchRequest(
    val name: String,
    val city: String? = null,
    val address: String? = null,
    val phone: String? = null,
    val latitude: Double,
    val longitude: Double,
)

@Serializable
data class HourRangeDto(val open: String, val close: String)

@Serializable
data class OpenStatusDto(
    val hasHours: Boolean = false,
    val isOpen: Boolean = false,
    val closesAt: String? = null,
    val alwaysOpen: Boolean = false,
    val opensAt: String? = null,
    val opensDay: String? = null,
)

@Serializable
data class SuggestMerchantDto(val id: String, val businessName: String, val category: CategoryRefDto? = null)

@Serializable
data class CategoryRefDto(val name: String)

@Serializable
data class SuggestCategoryDto(
    val id: String,
    val name: String,
    val icon: String? = null,
    val path: String? = null,
    val merchantCount: Int = 0,
)

@Serializable
data class SuggestResponse(
    val merchants: List<SuggestMerchantDto> = emptyList(),
    val categories: List<SuggestCategoryDto> = emptyList(),
)

@Serializable
data class SetHoursRequest(val openingHours: Map<String, List<HourRangeDto>>?)

@Serializable
data class HoursResponse(val openStatus: OpenStatusDto? = null)

@Serializable
data class ProductDto(
    val id: String,
    val merchantId: String,
    val categoryId: String? = null,
    val productCategoryId: String? = null,
    val name: String,
    val description: String? = null,
    val priceCents: Int,
    val memberDiscountEnabled: Boolean = false,
    val memberPriceCents: Int? = null,
    val enteredPriceCents: Int? = null,
    val enteredMemberPriceCents: Int? = null,
    val stock: Int,
    val isActive: Boolean = true,
    val images: List<String> = emptyList(),
    val imageUrl: String? = null,
    /** APPROVED (shown), PENDING (being reviewed) or REJECTED. */
    val moderation: String = "APPROVED",
    val moderationNote: String? = null,
)

@Serializable
data class MerchantSummaryDto(val id: String, val businessName: String)

@Serializable
data class UserNameDto(val fullName: String, val id: String = "")

@Serializable
data class CartProductDto(
    val id: String,
    val name: String,
    val merchant: MerchantSummaryDto,
    val stock: Int,
    val isActive: Boolean,
)

@Serializable
data class CartItemDto(
    val id: String,
    val quantity: Int,
    val product: CartProductDto,
    val regularPriceCents: Int,
    val unitPriceCents: Int,
    val lineTotalCents: Int,
)

@Serializable
data class ShippingMethodDto(val id: String, val name: String, val costCents: Int = 0, val kind: String = "DELIVERY")

@Serializable
data class ShippingItemRequest(val name: String, val costCents: Int, val kind: String = "DELIVERY")

@Serializable
data class ShippingPutRequest(val methods: List<ShippingItemRequest>)

/** How one shop in the cart can send its order. */
@Serializable
data class CartShippingDto(val merchantId: String, val methods: List<ShippingMethodDto> = emptyList())

@Serializable
data class CartPaymentDto(val merchantId: String, val methods: List<String> = emptyList())

/** The shipping method chosen for each shop, by shop id. */
@Serializable
data class CheckoutRequest(val shipping: Map<String, String> = emptyMap(), val paymentMethods: Map<String, String> = emptyMap(), val address: String? = null, val phone: String? = null)

@Serializable
data class CartViewDto(val items: List<CartItemDto> = emptyList(), val shipping: List<CartShippingDto> = emptyList(), val payments: List<CartPaymentDto> = emptyList(), val totalCents: Int = 0)

@Serializable
data class AddCartItemRequest(val productId: String, val quantity: Int = 1)

@Serializable
data class UpdateCartItemRequest(val quantity: Int)

@Serializable
data class OrderItemDto(
    val id: String,
    val productId: String,
    val productName: String,
    val quantity: Int,
    val unitPriceCents: Int,
)

@Serializable
data class PaymentDto(
    val id: String,
    val method: String,
    val status: String,
    val amountCents: Int,
    val paidAt: String? = null,
    val recipientName: String? = null,
    val recipientAccount: String? = null,
    val reference: String? = null,
)

@Serializable
data class OrderDto(
    val id: String,
    val orderNumber: String,
    val status: String,
    val subtotalCents: Int,
    val memberDiscountCents: Int = 0,
    val totalCents: Int,
    val cancelReason: String? = null,
    val shippingName: String? = null,
    val shippingCents: Int = 0,
    val shippingKind: String = "DELIVERY",
    val deliveryAddress: String? = null,
    val deliveryPhone: String? = null,
    val courierCompany: String? = null,
    val trackingNumber: String? = null,
    val createdAt: String,
    val merchant: MerchantSummaryDto? = null,
    val user: UserNameDto? = null,
    val items: List<OrderItemDto> = emptyList(),
    val rated: RatedDto? = null,
    val customer: CustomerRefDto? = null,
    val customerRating: RatingDto? = null,
    val ratedCustomer: Boolean = false,
    val payment: PaymentDto? = null,
    val deliveredAt: String? = null,
    val receiptStatus: String? = null,
    val receiptAuto: Boolean = false,
    val receiptNote: String? = null,
)

@Serializable
data class ReceiptRequest(val decision: String, val note: String? = null)

@Serializable
data class UpdateOrderStatusRequest(val status: String, val cancelReason: String? = null, val courierCompany: String? = null, val trackingNumber: String? = null)

@Serializable
data class RegisterMerchantRequest(
    val businessName: String,
    val categoryId: String,
    val address: String? = null,
    val phone: String? = null,
    val whatsapp: String? = null,
    val latitude: Double? = null,
    val longitude: Double? = null,
    val suggestedCategory: String? = null,
    val storeOnly: Boolean = false,
)

@Serializable
data class RegisterMerchantResponse(val id: String, val businessName: String, val approvalStatus: String, val reason: String? = null)

@Serializable
data class ShopAffiliateUserDto(val fullName: String, val email: String)

@Serializable
data class ShopAffiliateDto(
    val id: String,
    val user: ShopAffiliateUserDto,
    val commissionType: String,
    val commissionValue: Int,
    val referralCode: String,
    val isActive: Boolean,
    val referredCount: Int = 0,
    val totalCommissionCents: Int = 0,
)

@Serializable
data class AddShopAffiliateRequest(val userEmail: String, val commissionType: String, val commissionValue: Int)

@Serializable
data class UpdateShopAffiliateRequest(val isActive: Boolean)

@Serializable
data class VerifyRedeemRequest(val memberNumber: String, val code: String)

@Serializable
data class VerifiedMemberDto(val fullName: String, val memberNumber: String)

@Serializable
data class VerifyResponse(
    val verified: Boolean,
    val member: VerifiedMemberDto,
    val discount: DiscountDto? = null,
    val discounts: List<VerifiedDiscountDto> = emptyList(),
)

@Serializable
data class RedeemRequest(val memberNumber: String, val code: String, val billAmountCents: Int, val discountId: String? = null)

@Serializable
data class RedeemResponse(
    val transactionRef: String,
    val billAmountCents: Int,
    val discountPercent: Int,
    val discountAmountCents: Int,
    val finalAmountCents: Int,
    val createdAt: String,
)

@Serializable
data class CreateProductRequest(
    val name: String,
    val description: String? = null,
    val priceCents: Int,
    val categoryId: String? = null,
    val productCategoryId: String? = null,
    val stock: Int = 0,
    val sku: String? = null,
    val memberDiscountEnabled: Boolean = false,
    val memberPriceCents: Int? = null,
    val storeSection: String? = null,
    val images: List<String>? = null,
    val specs: List<SpecDto>? = null,
    val condition: String? = null,
    val auctionHours: Int? = null, // sold by auction instead of at a fixed price: 24, 72 or 168 hours
)

@Serializable
data class UpdateProductRequest(
    val name: String? = null,
    val description: String? = null,
    val priceCents: Int? = null,
    val categoryId: String? = null,
    val productCategoryId: String? = null,
    val stock: Int? = null,
    val sku: String? = null,
    val memberDiscountEnabled: Boolean? = null,
    val memberPriceCents: Int? = null,
    val isActive: Boolean? = null,
    val images: List<String>? = null,
)

@Serializable
data class MerchantMeDto(
    val id: String,
    val businessName: String,
    val approvalStatus: String,
    val rejectionReason: String? = null,
    val categoryId: String? = null,
    val address: String? = null,
    val phone: String? = null,
    val whatsapp: String? = null,
    val socialLinks: Map<String, String>? = null,
    val latitude: Double? = null,
    val longitude: Double? = null,
    val discounts: List<DiscountDto> = emptyList(),
    val openingHours: Map<String, List<HourRangeDto>>? = null,
    val onboarding: OnboardingDto? = null,
    val categorySuggestion: CategorySuggestionDto? = null,
    val categoryOnline: Boolean = false,
    val storePlan: StorePlanStateDto? = null,
    val usdRateSyp: Int? = null,
    val priceCurrency: String? = null,
    val showBothCurrencies: Boolean = false,
    val isFitnessProvider: Boolean = false,
)

@Serializable
data class FitnessProfileBody(
    val displayName: String?,
    val headline: String?,
    val yearsExperience: Int?,
    val specialties: List<String>,
    val achievements: List<String>,
    val certifications: List<String>,
    val certificationPhotoIds: List<String> = emptyList(),
    val paymentAccountName: String? = null,
    val syriatelCash: String? = null,
    val mtnCash: String? = null,
    val shamCash: String? = null,
)

@Serializable
data class FitnessOfferDto(val id: String, val title: String, val description: String? = null, val durationMonths: Int = 1, val priceCents: Int, val currency: String = "USD")
@Serializable
data class FitnessOfferBody(val title: String, val description: String? = null, val durationMonths: Int, val priceCents: Int, val currency: String = "USD")
@Serializable
data class FitnessOfferListDto(val items: List<FitnessOfferDto> = emptyList())

@kotlinx.serialization.Serializable
data class FitnessTraineeDto(val id: String, val fullName: String, val email: String? = null)
@kotlinx.serialization.Serializable
data class FitnessProgressDto(val id: String, val weightKg: Double? = null, val note: String? = null, val completedAt: String = "")
@kotlinx.serialization.Serializable
data class FitnessCoachDto(val businessName: String, val fitnessProfile: FitnessProfileDto? = null)
@kotlinx.serialization.Serializable
data class FitnessPlanDto(
    val id: String, val kind: String, val title: String, val details: List<String> = emptyList(),
    val notes: String? = null, val trainee: FitnessTraineeDto? = null, val coach: FitnessCoachDto? = null,
    val startsAt: String? = null, val endsAt: String? = null, val weeklySchedule: Map<String, List<String>>? = null,
    val progress: List<FitnessProgressDto> = emptyList(),
)
@kotlinx.serialization.Serializable
data class FitnessPlanListDto(val items: List<FitnessPlanDto> = emptyList())
@kotlinx.serialization.Serializable
data class FitnessTraineeSummaryDto(val trainee: FitnessTraineeDto, val planCount: Int, val latestPlanAt: String)
@kotlinx.serialization.Serializable
data class FitnessTraineeListDto(val items: List<FitnessTraineeSummaryDto> = emptyList())
@kotlinx.serialization.Serializable
data class FitnessPlanBody(val traineeEmail: String, val kind: String, val title: String, val details: List<String>, val notes: String? = null, val startsAt: String? = null, val endsAt: String? = null, val weeklySchedule: Map<String, List<String>>? = null)
@kotlinx.serialization.Serializable
data class FitnessPlanUpdateBody(val kind: String, val title: String, val details: List<String>, val notes: String? = null, val startsAt: String? = null, val endsAt: String? = null, val weeklySchedule: Map<String, List<String>>? = null)
@kotlinx.serialization.Serializable
data class FitnessProgressBody(val weightKg: Double? = null, val note: String? = null)

@kotlinx.serialization.Serializable
data class FitnessEnrollmentDto(val id: String, val status: String, val startsAt: String? = null, val endsAt: String? = null, val offer: FitnessOfferDto? = null, val merchant: FitnessCoachDto? = null, val user: FitnessTraineeDto? = null)
@kotlinx.serialization.Serializable
data class FitnessEnrollmentListDto(val items: List<FitnessEnrollmentDto> = emptyList())
@kotlinx.serialization.Serializable
data class FitnessEnrollmentStatusBody(val status: String)

/** The shop's pricing, set once for the whole shop; no defaults, so a cleared rate is sent as null. */
@Serializable
data class PricingRequest(val priceCurrency: String, val usdRateSyp: Int?, val showBothCurrencies: Boolean)

/** What still stands between a merchant and being found on the map. */
@Serializable
data class OnboardingDto(
    val approved: Boolean = false,
    val location: Boolean = false,
    val hours: Boolean = false,
    val discount: Boolean = false,
    val product: Boolean = false,
) {
    val doneCount get() = listOf(approved, location, hours, discount, product).count { it }
    val complete get() = doneCount == 5
}

@Serializable
data class UpdateMerchantRequest(
    val businessName: String? = null,
    val categoryId: String? = null,
    val address: String? = null,
    val phone: String? = null,
    val whatsapp: String? = null,
    /** Platform -> user name or link; "" takes it away. */
    val socialLinks: Map<String, String>? = null,
    val latitude: Double? = null,
    val longitude: Double? = null,
)

/** Road route from the server: points are [lat, lng]. */
@Serializable
data class RouteDto(
    val mode: String = "driving",
    val distanceMeters: Int,
    val durationSeconds: Int,
    val geometry: List<List<Double>> = emptyList(),
    /** The manoeuvres of the route, for turn-by-turn guidance. */
    val steps: List<RouteStepDto> = emptyList(),
)

/** One manoeuvre: what to do ([type] + [modifier]), on which road, where ([location] = lat, lng) and how long the step is. */
@Serializable
data class RouteStepDto(
    val type: String = "",
    val modifier: String = "",
    val exit: Int? = null,
    val name: String = "",
    val location: List<Double> = emptyList(),
    val distanceMeters: Int = 0,
    val durationSeconds: Int = 0,
)

@Serializable
data class CreateDiscountRequest(val title: String, val percent: Int)


@Serializable
data class NotificationDto(
    val id: String,
    val type: String,
    val title: String,
    val body: String? = null,
    val data: kotlinx.serialization.json.JsonElement? = null,
    val readAt: String? = null,
    val createdAt: String,
)

@Serializable
data class NotificationsResponse(val items: List<NotificationDto> = emptyList(), val unread: Int = 0)

@Serializable
data class UnreadCountDto(val unread: Int = 0)

@Serializable
data class NotificationPreferenceDto(val type: String, val mode: String)

@Serializable
data class NotificationPreferencesRequest(val preferences: List<NotificationPreferenceDto>)

@Serializable
data class DeviceRequest(val token: String)

@Serializable
data class UnregisterDeviceRequest(val token: String)

@Serializable
data class PlanFeatureDto(val text: String, val included: Boolean = true)

@Serializable
data class CatalogPlanDto(
    val id: String,
    val service: String,
    val name: String,
    val description: String? = null,
    val durationDays: Int,
    val trialDays: Int = 0,
    val priceCredits: Int? = null,
    val priceFrom: String = "default",
    val discountPercent: Int = 0,
    val discountEndsAt: String? = null,
    val originalPriceCredits: Int? = null,
    val monthlyBroadcastLimit: Int? = null,
    val monthlyPostLimit: Int? = null,
    val features: List<PlanFeatureDto> = emptyList(),
    /** The admin marked it "most requested" on the prices page. */
    val featured: Boolean = false,
    val source: String = "catalog",
)

@Serializable
data class CatalogServiceDto(val service: String, val plans: List<CatalogPlanDto> = emptyList())

@Serializable
data class CatalogDto(val creditName: String = "", val countryCode: String? = null, val services: List<CatalogServiceDto> = emptyList(), val responderFree: ResponderFreeDto? = null, val accountingFree: AccountingFreeDto? = null, val hrFree: HrFreeDto? = null)

/** Accounting's free plan, which never ends: operations a month (null = no limit), and whether invoice photos and the export are in it. */
@Serializable
data class AccountingFreeDto(val operationsPerMonth: Int? = 50, val invoiceScan: Boolean = false, val export: Boolean = false)

/** HR's free plan, which never ends: how many employees (null = no limit). */
@Serializable
data class HrFreeDto(val maxEmployees: Int? = 3)

/** The auto-responder's free plan, which never ends: shown first on its prices page (null when the admin switched it off). */
@Serializable
data class ResponderFreeDto(val maxConnections: Int? = 1, val limits: PlanLimitsDto = PlanLimitsDto())

/* ---------------- the online store ---------------- */

@Serializable
data class SocialLinkDto(val platform: String, val url: String)

@Serializable
data class AppUpdateDto(val version: String? = null, val notify: Boolean = false, val playUrl: String? = null)

@Serializable
data class SocialLinksDto(val links: List<SocialLinkDto> = emptyList())

@Serializable
data class SiteSlidesDto(val seconds: Int = 11)

@Serializable
data class LandmarkKindDto(val slug: String, val name: String, val icon: String, val color: String, val geometry: String = "POINT")

@Serializable
data class LandmarkDto(
    val id: String,
    val name: String,
    val description: String? = null,
    val kind: LandmarkKindDto,
    val sector: String? = null,
    val address: String? = null,
    val phone: String? = null,
    val latitude: Double,
    val longitude: Double,
    /** A street: a list of pieces, each a list of [lat, lng]. */
    val path: List<List<List<Double>>>? = null,
    val claimable: Boolean = false,
)

/** One answer of the search: a registered shop or a public place, with how far it is. */
@Serializable
data class SearchItemDto(
    val type: String,
    val id: String,
    val name: String,
    val latitude: Double? = null,
    val longitude: Double? = null,
    val distanceKm: Double? = null,
    val address: String? = null,
    val kind: LandmarkKindDto? = null,
    val category: SearchCategoryDto? = null,
    /** The full public place (what its card shows). */
    val place: LandmarkDto? = null,
)

@Serializable
data class SearchCategoryDto(val id: String, val name: String, val icon: String? = null)

@Serializable
data class SearchResponseDto(val items: List<SearchItemDto> = emptyList())

@Serializable
data class ClaimStateDto(val id: String, val status: String, val message: String? = null)

@Serializable
data class MyClaimDto(val claim: ClaimStateDto? = null)

@Serializable
data class ClaimRequest(val role: String, val phone: String, val note: String? = null)

@Serializable
data class ClaimCreatedDto(val id: String, val status: String)

@Serializable
data class SimilarKindDto(val slug: String = "", val name: String = "", val nameEn: String = "", val icon: String = "")

@Serializable
data class SimilarLandmarkDto(val id: String, val name: String, val kind: SimilarKindDto = SimilarKindDto(), val address: String? = null)

@Serializable
data class SimilarLandmarksDto(val items: List<SimilarLandmarkDto> = emptyList())

@Serializable
data class LandmarksDto(val items: List<LandmarkDto> = emptyList())

@Serializable
data class MarketDto(val country: String = "", val currencyCode: String = "")

@Serializable
data class StoreSectionDto(val id: String, val name: String, val nameEn: String = "", val icon: String = "", val image: String = "", val count: Int = 0)

@Serializable
data class StoreShopDto(val id: String, val name: String, val avatarUrl: String? = null)

@Serializable
data class StoreProductDto(
    val id: String,
    val name: String,
    val description: String? = null,
    val priceCents: Int,
    val memberDiscountEnabled: Boolean = false,
    val memberPriceCents: Int? = null,
    val displayCurrency: String? = null,
    val altCurrency: String? = null,
    val altPriceCents: Int? = null,
    val altMemberPriceCents: Int? = null,
    val stock: Int = 0,
    val imageUrl: String? = null,
    val images: List<String> = emptyList(),
    val specs: List<SpecDto> = emptyList(),
    val condition: String? = null,
    val icon: String = "🛍️",
    val hue: Int = 0,
    val rating: Double = 0.0,
    val ratingCount: Int = 0,
    val soldCount: Int = 0,
    val section: StoreSectionDto? = null,
    val merchant: StoreShopDto,
    val related: List<StoreProductDto> = emptyList(),
    val currency: String = "",
    val shipping: List<ShippingMethodDto> = emptyList(),
    val auction: AuctionDto? = null, // set when the product is sold by auction: no fixed price, no cart
)

@Serializable
data class AuctionBidDto(val amountCents: Int, val at: String, val mine: Boolean = false)

/** An auction: the summary inside a store product, and with [bids] / [paymentMethods] from GET /auctions/{productId}. */
@Serializable
data class AuctionDto(
    val id: String = "",
    val status: String = "OPEN",
    val startPriceCents: Int = 0,
    val currentBidCents: Int = 0,
    val bidCount: Int = 0,
    val minNextBidCents: Int = 0,
    val endsAt: String = "",
    val claimDeadline: String? = null,
    val youLead: Boolean = false,
    val youWon: Boolean = false,
    val bids: List<AuctionBidDto> = emptyList(),
    val paymentMethods: List<String> = emptyList(),
)

@Serializable
data class BidRequest(val amountCents: Int)

@Serializable
data class AuctionCheckoutRequest(val shippingId: String? = null, val paymentMethod: String = "COD", val address: String? = null, val phone: String? = null)

@Serializable
data class WonAuctionProductDto(val id: String, val name: String, val imageUrl: String? = null)

@Serializable
data class WonAuctionDto(val id: String, val currentBidCents: Int = 0, val claimDeadline: String? = null, val product: WonAuctionProductDto)

@Serializable
data class StoreHomeDto(
    val country: String = "",
    val currency: String = "",
    val sections: List<StoreSectionDto> = emptyList(),
    val slots: List<StoreSlotDto> = emptyList(),
    val adOffer: AdOfferDto? = null,
    val bestSellers: List<StoreProductDto> = emptyList(),
    val deals: List<StoreProductDto> = emptyList(),
    val newest: List<StoreProductDto> = emptyList(),
)

@Serializable
data class StoreListDto(val total: Int = 0, val currency: String = "", val items: List<StoreProductDto> = emptyList())

/* ---------------- advertising space and the store's banners ---------------- */

@Serializable
data class StoreSlotDto(val slot: Int, val ad: Boolean = false, val adId: String? = null, val creativeUrl: String? = null, val product: StoreProductDto)

@Serializable
data class AdOfferDto(val fromCredits: Int = 0, val days: Int = 1, val creditName: String = "")

@Serializable
data class BannerTargetDto(val type: String = "none", val value: String? = null)

@Serializable
data class StoreBannerDto(
    val id: String,
    val title: String,
    val subtitle: String? = null,
    val buttonText: String? = null,
    val bg: String = "coral",
    val imageUrl: String? = null,
    val target: BannerTargetDto = BannerTargetDto(),
)

@Serializable
data class StoreBannersDto(val intervalSeconds: Int = 5, val banners: List<StoreBannerDto> = emptyList())

@Serializable
data class AdPackageDto(val days: Int, val credits: Int)

@Serializable
data class AdSizeDto(val width: Int = 0, val height: Int = 0)

@Serializable
data class AdSizesDto(val banner: AdSizeDto = AdSizeDto(1600, 600), val space: AdSizeDto = AdSizeDto(800, 500))

@Serializable
data class AdPackagesDto(val packages: List<AdPackageDto> = emptyList(), val bannerPackages: List<AdPackageDto> = emptyList(), val creditName: String = "", val balance: Int? = null, val autoApprove: Boolean = false, val sizes: AdSizesDto = AdSizesDto())

@Serializable
data class BookAdRequest(val productId: String, val days: Int, val start: String? = null)

@Serializable
data class AdBookingDto(val id: String, val status: String)

@Serializable
data class MyAdProductDto(val id: String, val name: String, val icon: String? = null)

@Serializable
data class MyAdDto(
    val id: String,
    val product: MyAdProductDto,
    val days: Int,
    val credits: Int,
    val state: String,
    val startsAt: String,
    val endsAt: String,
    val impressions: Int = 0,
    val clicks: Int = 0,
    val rejectionReason: String? = null,
    val hasImage: Boolean = false,
)

/* ---------------- photos: searching the store with one, and a product from one ---------------- */

@Serializable
data class SpecDto(val label: String, val value: String)

@Serializable
data class AiSubscriptionDto(val name: String, val uses: Int = 0, val used: Int = 0, val left: Int = 0, val endDate: String = "", val autoRenew: Boolean = true)

@Serializable
data class AiPackageDto(val id: String, val name: String, val days: Int = 30, val uses: Int = 0, val credits: Int = 0)

@Serializable
data class AiPackagesDto(val packages: List<AiPackageDto> = emptyList(), val quota: AiQuotaDto = AiQuotaDto())

@Serializable
data class AiSubscribeRequest(val packageId: String)

@Serializable
data class AiAutoRenewRequest(val autoRenew: Boolean)

@Serializable
data class AiSubscribeResponse(val quota: AiQuotaDto = AiQuotaDto())

@Serializable
data class AiQuotaDto(
    val freePerMonth: Int = 0,
    val used: Int = 0,
    val freeLeft: Int = 0,
    val creditsPerUse: Int = 0,
    val balance: Int = 0,
    val photoEdit: Boolean = true,
    val describe: Boolean = true,
    val subscription: AiSubscriptionDto? = null,
)

/** action: clean | white_bg | studio | recolor (with a colour). */
@Serializable
data class PhotoEditRequest(val action: String, val color: String? = null)

@Serializable
data class PhotoEditResponse(val id: String, val url: String, val quota: AiQuotaDto? = null)

@Serializable
data class ProductPhotoDto(val id: String, val url: String)

@Serializable
data class AiDraftRequest(val photoId: String, val lang: String)

@Serializable
data class AiDraftDto(
    val name: String = "",
    val alternatives: List<String> = emptyList(),
    val section: String? = null,
    val description: String = "",
    val specs: List<SpecDto> = emptyList(),
    val condition: String? = null,
)

@Serializable
data class PriceHintDto(val min: Int = 0, val median: Int = 0, val max: Int = 0, val count: Int = 0)

@Serializable
data class AiDraftResponseDto(val available: Boolean = false, val draft: AiDraftDto? = null, val priceHint: PriceHintDto? = null, val productCategoryId: String? = null)

/* ---------------- ratings and comments ---------------- */

@Serializable
data class ReviewSummaryDto(val average: Double = 0.0, val count: Int = 0, val distribution: Map<String, Int> = emptyMap())

@Serializable
data class ReviewEntryDto(
    val id: String,
    val stars: Int,
    val comment: String? = null,
    val name: String = "",
    val shop: String = "",
    val verified: Boolean = false,
    val createdAt: String = "",
    val mine: Boolean = false,
)

@Serializable
data class MyReviewDto(val stars: Int = 0, val comment: String? = null)

@Serializable
data class ReviewsDto(
    val summary: ReviewSummaryDto = ReviewSummaryDto(),
    val items: List<ReviewEntryDto> = emptyList(),
    val canReview: Boolean = false,
    val mine: MyReviewDto? = null,
    val followersCount: Int = 0,
)

@Serializable
data class ReviewRequest(val stars: Int, val comment: String? = null)

@Serializable
data class RatedDto(val shop: Boolean = false, val products: List<String> = emptyList())

@Serializable
data class RatingDto(val rating: Double = 0.0, val ratingCount: Int = 0)

@Serializable
data class CustomerRefDto(val id: String, val fullName: String = "")

@Serializable
data class BannerBookRequest(val days: Int, val phone: String, val start: String? = null, val whatsapp: String? = null, val note: String? = null)

@Serializable
data class BannerBookingDto(
    val id: String,
    val days: Int = 0,
    val credits: Int = 0,
    val requestedStart: String = "",
    val status: String = "PENDING",
    val phone: String = "",
    val rejectionReason: String? = null,
    val hasImage: Boolean = false,
)

/** A category a product is filed under (department > category > kind), named in the app's language. */
@Serializable
data class ProductCategoryDto(
    val id: String,
    val slug: String = "",
    val name: String,
    val icon: String? = null,
    val custom: Boolean = false,
    val children: List<ProductCategoryDto> = emptyList(),
)

/** One result of typing a product category, with where it sits. */
@Serializable
data class ProductCategoryHitDto(val id: String, val name: String, val path: String = "", val icon: String? = null)

@Serializable
data class AddProductCategoryRequest(val name: String, val parentId: String)

@Serializable
data class AddProductCategoryResponse(val id: String, val created: Boolean = true, val name: String = "")

/** A pinned place in words: the street, area and city, ready for the address field. */
@Serializable
data class PlaceInWordsDto(val address: String? = null, val city: String? = null)

@Serializable
data class AddressSuggestionDto(
    val id: String,
    val label: String,
    val address: String,
    val city: String? = null,
    val latitude: Double,
    val longitude: Double,
)

/** Whether the shop's store is open: it opens when a plan is chosen (while the owner has set store plans). */
@Serializable
data class StorePlanStateDto(val required: Boolean = false, val active: Boolean = true)

@Serializable
data class StorePlanDto(
    val id: String,
    val name: String,
    val description: String? = null,
    val durationDays: Int = 30,
    val priceCredits: Int? = null,
    val free: Boolean = false,
    val features: List<PlanFeatureDto> = emptyList(),
)

@Serializable
data class CurrentStorePlanDto(val id: String, val name: String, val endsAt: String? = null)

@Serializable data class FreeStoreTierDto(val freeListingsPerMonth: Int = 0, val allowNewProducts: Boolean = false)

@Serializable data class MarketplaceSettingsDto(val allowNewProducts: Boolean = false, val freeListingsPerMonth: Int = 3)
@Serializable data class MarketplaceListingDto(val id: String, val title: String, val description: String? = null, val priceCents: Int, val currency: String = "SYP", val condition: String = "USED", val status: String, val reviewNote: String? = null, val imageUrl: String? = null, val contactPhone: String? = null, val sellerName: String? = null, val storeId: String? = null)
@Serializable data class MarketplaceListingsDto(val listings: List<MarketplaceListingDto> = emptyList())
@Serializable data class MarketplaceStoreDto(val id: String, val name: String, val description: String? = null)
@Serializable data class MarketplaceStoreResponseDto(val store: MarketplaceStoreDto? = null)
@Serializable data class MarketplaceStoreDetailDto(val store: MarketplaceStoreDto, val listings: List<MarketplaceListingDto> = emptyList())
@Serializable data class MarketplaceQuotaDto(val used: Int = 0, val freeLimit: Int = 3, val remaining: Int = 3, val paid: Boolean = false)
@Serializable data class MarketplacePlanDto(val id: String, val name: String, val durationDays: Int = 30, val priceCredits: Int? = null)
@Serializable data class MyMarketplaceDto(val store: MarketplaceStoreDto? = null, val listings: List<MarketplaceListingDto> = emptyList(), val quota: MarketplaceQuotaDto = MarketplaceQuotaDto(), val plans: List<MarketplacePlanDto> = emptyList())
@Serializable data class CreateMarketplaceListingRequest(val title: String, val description: String? = null, val priceCents: Int, val currency: String, val condition: String = "USED", val category: String? = null, val contactPhone: String? = null, val imageUrl: String? = null)
@Serializable data class MarketplaceCreateResponseDto(val listing: MarketplaceListingDto, val quota: MarketplaceQuotaDto)
@Serializable data class MarketplaceSubscriptionResponseDto(val quota: MarketplaceQuotaDto)

@Serializable
data class StorePlansDto(
    val creditName: String = "",
    val required: Boolean = false,
    val active: Boolean = true,
    val current: CurrentStorePlanDto? = null,
    val plans: List<StorePlanDto> = emptyList(),
    val freeTier: FreeStoreTierDto? = null,
)

/** The store's advertising calendar: per day, how many spaces are free and whether the chosen length fits starting that day. */
@Serializable
data class AdDayDto(val date: String, val free: Int = 0, val canStart: Boolean = true)

@Serializable
data class AdAvailabilityDto(val slots: Int = 6, val days: List<AdDayDto> = emptyList())

/** A marketer's own page: the link to share, the people brought, what was earned (a manager also sees his team). */
@Serializable
data class ReferralTeamMemberDto(val id: String = "", val name: String = "", val active: Boolean = true, val people: Int = 0, val earned: Int = 0)

@Serializable
data class ReferralRequestDto(val channel: String = "", val status: String = "")

@Serializable
data class MarketerRequestBody(val channel: String, val phone: String? = null, val note: String? = null)

@Serializable
data class ReferralMeDto(
    val isMarketer: Boolean = false,
    val referred: Boolean = false,
    val request: ReferralRequestDto? = null,
    val kind: String = "",
    val channel: String = "",
    val code: String = "",
    val link: String = "",
    val people: Int = 0,
    val earned: Int = 0,
    val team: List<ReferralTeamMemberDto> = emptyList(),
    val teamPeople: Int = 0,
    val earnedFromTeam: Int = 0,
    val creditName: String = "",
)

@Serializable
data class UseReferralRequest(val code: String)

@Serializable
data class UseReferralResponse(val ok: Boolean = false, val reason: String? = null)

/** One discount that was confirmed at a shop: seen by the customer (with the shop's name) and by the shop (with the customer's). */
@Serializable
data class TxMerchantDto(val businessName: String = "")

@Serializable
data class DiscountTxDto(
    val transactionRef: String,
    val createdAt: String = "",
    val billAmountCents: Int = 0,
    val discountPercent: Int = 0,
    val discountAmountCents: Int = 0,
    val finalAmountCents: Int = 0,
    val merchant: TxMerchantDto? = null,
    val memberName: String? = null,
)

@Serializable
data class TxSummaryDto(val count: Int = 0, val billCents: Int = 0, val discountCents: Int = 0)

@Serializable
data class ShopTransactionsDto(val summary: TxSummaryDto = TxSummaryDto(), val items: List<DiscountTxDto> = emptyList())

@Serializable data class AccountingCurrencyTotalDto(val currency: String = "EUR", val incomeCents: Int = 0, val expensesCents: Int = 0, val netCents: Int = 0, val payrollCents: Long = 0)
@Serializable data class AccountingInventoryDto(val products: Int = 0, val units: Int = 0, val outOfStock: Int = 0)
@Serializable data class AccountingEntryDto(val id: String = "", val type: String = "", val category: String = "", val description: String = "", val amountCents: Int = 0, val currency: String = "EUR", val occurredAt: String = "", val source: String = "MANUAL", val hasReceipt: Boolean = false, val payMethod: String? = null, val payrollDue: Boolean = false)
@Serializable data class AccountingSummaryDto(val totals: List<AccountingCurrencyTotalDto> = emptyList(), val inventory: AccountingInventoryDto = AccountingInventoryDto(), val recent: List<AccountingEntryDto> = emptyList())
@Serializable data class AccountingProductDto(val id: String, val name: String, val barcode: String? = null, val sku: String? = null, val unit: String = DataLabels.UNIT_PIECE, val costCents: Int = 0, val salePriceCents: Int = 0, val quantity: Int = 0, val lowStockAt: Int = 0, val currency: String = "EUR", val storeProductId: String? = null, val storeUnits: Int = 0)
@Serializable data class AccountingProductRequest(val name: String, val barcode: String? = null, val sku: String? = null, val unit: String = DataLabels.UNIT_PIECE, val costCents: Int = 0, val salePriceCents: Int = 0, val quantity: Int = 0, val lowStockAt: Int = 0, val currency: String = "EUR")
@Serializable data class AccountingEntryRequest(val type: String, val category: String, val description: String, val amountCents: Int, val currency: String = "EUR", val payMethod: String? = null)
@Serializable data class AccountingEntryEditRequest(val description: String, val amountCents: Int)
@Serializable data class AccountingSellRequest(val quantity: Int, val unitPriceCents: Int? = null, val note: String? = null, val payMethod: String? = null)
@Serializable data class AccountingRecurringDto(val id: String = "", val type: String = "EXPENSE", val category: String = "", val description: String = "", val amountCents: Long = 0, val currency: String = "EUR", val payMethod: String? = null, val frequency: String = "MONTHLY", val nextDue: String = "", val endDate: String? = null, val active: Boolean = true)
@Serializable data class AccountingRecurringRequest(val type: String, val category: String, val description: String, val amountCents: Long, val currency: String = "EUR", val payMethod: String? = null, val frequency: String, val startDate: String, val backfill: Boolean = false)
@Serializable data class AccountingRecurringPatch(val active: Boolean? = null, val amountCents: Long? = null)
@Serializable data class AccountingPurchaseItemRequest(val productId: String, val quantity: Int, val unitCostCents: Long)
@Serializable data class AccountingPurchaseRequest(val items: List<AccountingPurchaseItemRequest>, val partyId: String? = null, val paidCents: Long? = null, val payMethod: String = "CASH")
@Serializable data class AccountingStatementExpenseDto(val category: String = "", val amountCents: Long = 0)
@Serializable data class AccountingIncomeStatementDto(val salesCents: Long = 0, val returnsCents: Long = 0, val revenueCents: Long = 0, val costOfGoodsCents: Long = 0, val grossProfitCents: Long = 0, val expenses: List<AccountingStatementExpenseDto> = emptyList(), val operatingExpensesCents: Long = 0, val netProfitCents: Long = 0)
@Serializable data class AccountingPositionDto(val cashTotalCents: Long = 0, val receivablesCents: Long = 0, val inventoryCents: Long = 0, val totalAssetsCents: Long = 0, val payablesCents: Long = 0, val taxPayableCents: Long = 0, val totalLiabilitiesCents: Long = 0, val equityCents: Long = 0, val otherEquityCents: Long = 0)
@Serializable data class AccountingStatementsDto(val currency: String = "EUR", val incomeStatement: AccountingIncomeStatementDto = AccountingIncomeStatementDto(), val position: AccountingPositionDto = AccountingPositionDto())
@Serializable data class AccountingTaxRateDto(val id: String = "", val name: String = "", val ratePercent: Double = 0.0, val active: Boolean = true)
@Serializable data class AccountingTaxRateRequest(val name: String, val ratePercent: Double)
@Serializable data class AccountingTaxRatePatch(val active: Boolean)
@Serializable data class AccountingSettingsDto(val pricesIncludeTax: Boolean = true, val defaultTaxRateId: String? = null, val taxNumber: String? = null, val businessName: String? = null)
@Serializable data class AccountingTaxReportDto(val currency: String = "EUR", val outputTaxCents: Long = 0, val inputTaxCents: Long = 0, val payableCents: Long = 0)
@Serializable data class AccountingProductTaxPatch(val taxRateId: String? = null)
@Serializable data class AccountingPurchaseLineDto(val id: String = "", val name: String = "", val quantity: Int = 0, val returnedQuantity: Int = 0)
@Serializable data class AccountingPurchaseDto(val id: String = "", val number: Int = 0, val supplierName: String? = null, val currency: String = "EUR", val occurredAt: String = "", val totalCents: Long = 0, val paidCents: Long = 0, val payMethod: String = "CASH", val lines: List<AccountingPurchaseLineDto> = emptyList())
@Serializable data class AccountingReturnItemRequest(val lineId: String, val quantity: Int)
@Serializable data class AccountingReturnRequest(val items: List<AccountingReturnItemRequest>, val refundMethod: String? = null)
@Serializable data class AccountingBalanceDto(val currency: String = "EUR", val balanceCents: Long = 0)
@Serializable data class AccountingPartyDto(val id: String = "", val kind: String = "CUSTOMER", val name: String = "", val phone: String? = null, val balances: List<AccountingBalanceDto> = emptyList())
@Serializable data class AccountingPartyTotalDto(val currency: String = "EUR", val cents: Long = 0)
@Serializable data class AccountingPartiesDto(val parties: List<AccountingPartyDto> = emptyList(), val receivable: List<AccountingPartyTotalDto> = emptyList(), val payable: List<AccountingPartyTotalDto> = emptyList())
@Serializable data class AccountingLedgerRowDto(val kind: String = "", val amountCents: Long = 0, val currency: String = "EUR", val payMethod: String? = null, val note: String? = null, val occurredAt: String = "", val saleNumber: Int? = null, val balanceAfterCents: Long = 0)
@Serializable data class AccountingPartyDetailDto(val id: String = "", val kind: String = "CUSTOMER", val name: String = "", val balances: List<AccountingBalanceDto> = emptyList(), val entries: List<AccountingLedgerRowDto> = emptyList())
@Serializable data class AccountingPartyRequest(val kind: String, val name: String)
@Serializable data class AccountingPartyPaymentRequest(val amountCents: Long, val currency: String, val payMethod: String)
@Serializable data class AccountingPartyChargeRequest(val amountCents: Long, val currency: String, val book: Boolean)
@Serializable data class AccountingReportTotalsDto(val incomeCents: Long = 0, val expensesCents: Long = 0, val netCents: Long = 0, val salesCents: Long = 0, val costOfGoodsCents: Long = 0, val grossProfitCents: Long = 0, val invoices: Int = 0, val discountCents: Long = 0)
@Serializable data class AccountingReportPeriodDto(val period: String = "", val incomeCents: Long = 0, val expensesCents: Long = 0, val netCents: Long = 0)
@Serializable data class AccountingReportProductDto(val name: String = "", val quantity: Int = 0, val revenueCents: Long = 0, val profitCents: Long = 0)
@Serializable data class AccountingReportDto(val currency: String = "EUR", val totals: AccountingReportTotalsDto = AccountingReportTotalsDto(), val series: List<AccountingReportPeriodDto> = emptyList(), val byProduct: List<AccountingReportProductDto> = emptyList())
@Serializable data class AccountingLowItemDto(val id: String = "", val name: String = "", val quantity: Int = 0, val lowStockAt: Int = 0, val level: String = "LOW")
@Serializable data class AccountingLowDto(val items: List<AccountingLowItemDto> = emptyList(), val out: Int = 0, val low: Int = 0)
@Serializable data class AccountingMovementDto(val action: String = "", val quantity: Int = 0, val note: String? = null, val occurredAt: String = "")
@Serializable data class AccountingCountItemRequest(val productId: String, val countedQuantity: Int)
@Serializable data class AccountingCountRequest(val items: List<AccountingCountItemRequest>)
@Serializable data class AccountingCountResultDto(val changed: List<kotlinx.serialization.json.JsonElement> = emptyList(), val unchanged: Int = 0, val skipped: List<kotlinx.serialization.json.JsonElement> = emptyList())
@Serializable data class AccountingMinRequest(val lowStockAt: Int)
/** An empty code removes the barcode of the product. */
@Serializable data class AccountingBarcodePatch(val barcode: String)
@Serializable data class AccountingSaleItemRequest(val productId: String, val quantity: Int)
@Serializable data class AccountingSaleRequest(val items: List<AccountingSaleItemRequest>, val discountCents: Long? = null, val discountPercent: Double? = null, val customerName: String? = null, val payMethod: String = "CASH", val partyId: String? = null, val paidCents: Long? = null, val channel: String = "SHOP", val locationId: String? = null)
/** Goods at a branch or a distributor (the main store is the product's own quantity). */
@Serializable data class AccountingLocationItemDto(val productId: String = "", val name: String = "", val unit: String = "", val onHand: Int = 0, val given: Int = 0, val sold: Int = 0, val returned: Int = 0)
@Serializable data class AccountingLocationDto(val id: String = "", val name: String = "", val kind: String = "BRANCH", val staffId: String? = null, val staffName: String? = null, val isActive: Boolean = true, val onHandUnits: Int = 0, val soldUnits: Int = 0, val items: List<AccountingLocationItemDto> = emptyList())
@Serializable data class AccountingLocationRequest(val name: String, val kind: String, val staffId: String? = null)
@Serializable data class AccountingLocationPatch(val isActive: Boolean)
@Serializable data class AccountingMoveRequest(val productId: String, val quantity: Int)
@Serializable data class SettlementCurrencyDto(val currency: String = "", val soldCents: Long = 0, val cashCents: Long = 0, val creditCents: Long = 0, val refundedCents: Long = 0, val handedOverCents: Long = 0, val heldCents: Long = 0)
@Serializable data class SettlementDto(val currencies: List<SettlementCurrencyDto> = emptyList())
@Serializable data class HandoverRequest(val currency: String, val amountCents: Long)
@Serializable data class SellerReportChannelDto(val channel: String = "", val currency: String = "", val count: Int = 0, val totalCents: Long = 0, val creditCents: Long = 0, val returnedCents: Long = 0)
@Serializable data class SellerReportSellerDto(val name: String? = null, val isOwner: Boolean = false, val currency: String = "", val count: Int = 0, val totalCents: Long = 0, val commissionAccruedCents: Long = 0, val commissionPaidCents: Long = 0, val cashHeldCents: Long = 0)
@Serializable data class SellerReportDto(val channels: List<SellerReportChannelDto> = emptyList(), val sellers: List<SellerReportSellerDto> = emptyList())
@Serializable data class AccountingStoreShareRequest(val storeProductId: String, val quantity: Int)
@Serializable data class AccountingOverviewRowDto(val productId: String = "", val name: String = "", val inMainStore: Int = 0, val distributed: Int = 0, val inOnlineStore: Int = 0, val soldOnline: Int = 0, val sold: Int = 0)
@Serializable data class AccountingSaleLineDto(val id: String = "", val name: String = "", val quantity: Int = 0, val returnedQuantity: Int = 0, val unitPriceCents: Long = 0, val lineTotalCents: Long = 0)
@Serializable data class AccountingSaleDto(
    val id: String = "", val number: Int = 0, val customerName: String? = null, val currency: String = "EUR", val payMethod: String = "CASH", val channel: String = "SHOP", val locationId: String? = null,
    val occurredAt: String = "", val subtotalCents: Long = 0, val discountCents: Long = 0, val totalCents: Long = 0, val taxCents: Long = 0, val paidCents: Long = 0, val pricesIncludeTax: Boolean = true, val lines: List<AccountingSaleLineDto> = emptyList(),
)
@Serializable data class AccountingCashMethodDto(val payMethod: String = "", val incomeCents: Long = 0, val expensesCents: Long = 0)
@Serializable data class AccountingCashUnspecifiedDto(val incomeCents: Long = 0, val expensesCents: Long = 0)
/** The cash box of one day in one currency. */
@Serializable data class AccountingCashDto(
    val day: String = "", val currency: String = "EUR", val openingCents: Long = 0, val openingSource: String = "none",
    val cashInCents: Long = 0, val cashOutCents: Long = 0, val expectedCents: Long = 0, val withDistributorsCents: Long = 0, val handedOverCents: Long = 0,
    val closed: Boolean = false, val countedCents: Long? = null, val differenceCents: Long? = null,
    val methods: List<AccountingCashMethodDto> = emptyList(), val unspecified: AccountingCashUnspecifiedDto = AccountingCashUnspecifiedDto(),
)
@Serializable data class AccountingCashCloseRequest(val day: String, val currency: String, val countedCents: Long)
@Serializable data class AccountingCashOpeningRequest(val day: String, val currency: String, val openingCents: Long)
@Serializable data class AccountingSellResponseDto(val product: AccountingProductDto? = null, val incomeCents: Int = 0, val costCents: Int = 0, val netCents: Int = 0)
@Serializable data class AccountingStockRequest(val action: String, val quantity: Int, val unitCostCents: Int? = null, val note: String? = null)
@Serializable data class AccountingInvoiceExtractedDto(val supplier: String? = null, val description: String? = null, val date: String? = null, val totalCents: Int? = null, val currency: String? = null)
@Serializable data class AccountingInvoiceDraftDto(val id: String, val extracted: AccountingInvoiceExtractedDto? = null, val needsReview: Boolean = true)
@Serializable data class AccountingInvoiceConfirmRequest(val category: String = DataLabels.CATEGORY_PURCHASES, val description: String? = null, val amountCents: Int? = null, val currency: String? = null)
@Serializable data class PlanCatalogDto(val creditName: String = "", val services: List<PlanServiceDto> = emptyList())
@Serializable data class PlanServiceDto(val service: String = "", val plans: List<ServicePlanDto> = emptyList())
@Serializable data class ServicePlanDto(val id: String = "", val service: String = "", val name: String = "", val description: String? = null, val durationDays: Int = 30, val trialDays: Int = 0, val priceCredits: Int? = null, val cashAmountCents: Int = 0, val currency: String = "EUR", val features: List<PlanFeatureDto> = emptyList(), val source: String = "catalog", val paypalAvailable: Boolean = false)
@Serializable data class BillingCheckoutDto(val checkoutUrl: String = "", val provider: String = "")
@Serializable data class BillingRequest(val planId: String, val provider: String = "STRIPE")
/** A plan's payment page: its price for this person and which ways to pay are switched on. */
@Serializable data class PayOptionsPlanDto(val id: String = "", val name: String = "", val service: String = "", val durationDays: Int = 0)
@Serializable data class PayMethodsDto(val card: Boolean = false, val paypal: Boolean = false, val bank: Boolean = false)
@Serializable data class PayOptionsDto(val plan: PayOptionsPlanDto = PayOptionsPlanDto(), val amountCents: Int = 0, val currency: String = "", val methods: PayMethodsDto = PayMethodsDto(), val wallet: PayWalletDto? = null)
@Serializable data class PayWalletDto(val price: Int = 0, val balance: Int = 0)
/** The owner's bank account (typed by him in the admin panel) and the customer's transfer with its reference code. */
@Serializable data class BankAccountDto(val bankName: String = "", val accountName: String = "", val iban: String = "", val swift: String = "", val currency: String = "", val instructions: String = "")
@Serializable data class BankPaymentDto(val id: String = "", val code: String = "", val amountCents: Int = 0, val currency: String = "", val status: String = "", val transferNumber: String? = null, val payerName: String? = null, val hasReceipt: Boolean = false, val adminNote: String? = null)
@Serializable data class BankStartDto(val payment: BankPaymentDto = BankPaymentDto(), val bank: BankAccountDto = BankAccountDto())
@Serializable data class BankSubmitRequest(val transferNumber: String, val payerName: String? = null)
@Serializable data class MySubscriptionPlanDto(val service: String = "", val name: String = "")
@Serializable data class MySubscriptionDto(val id: String = "", val status: String = "", val currentPeriodEnd: String? = null, val plan: MySubscriptionPlanDto? = null, val planId: String = "", val renews: Boolean = false, val cancelAtPeriodEnd: Boolean = false)

// ---- the staff of a business owner (they work inside the owner's accounting)
@Serializable data class StaffAmountDto(val currency: String = "EUR", val cents: Long = 0)
@Serializable data class StaffDto(val id: String = "", val name: String = "", val role: String = "CASHIER", val salesRateBp: Int = 0, val fixedPayCents: Long = 0, val inviteState: String = "NONE", val hrEmployeeId: String? = null, val unpaidCommissions: List<StaffAmountDto> = emptyList())
@Serializable data class StaffCreateRequest(val name: String, val role: String, val salesRateBp: Int = 0, val fixedPayCents: Long = 0)
@Serializable data class StaffPatchRequest(val salesRateBp: Int)
@Serializable data class StaffIdDto(val id: String = "")
@Serializable data class StaffInviteDto(val code: String = "", val expiresAt: String = "")
@Serializable data class StaffAcceptRequest(val code: String)
@Serializable data class StaffAcceptDto(val staffId: String = "", val ownerId: String = "", val ownerName: String? = null, val role: String = "")
@Serializable data class StaffWorkplaceDto(val staffId: String = "", val ownerId: String = "", val businessName: String? = null, val role: String = "CASHIER", val salesRateBp: Int = 0, val fixedPayCents: Long = 0, val allowed: List<String> = emptyList(), val unpaidCommissions: List<StaffAmountDto> = emptyList())
@Serializable data class StaffCommissionDto(val id: String = "", val saleId: String = "", val baseCents: Long = 0, val rateBp: Int = 0, val amountCents: Long = 0, val currency: String = "EUR", val status: String = "ACCRUED", val createdAt: String = "")
@Serializable data class StaffPayRequest(val currency: String)
@Serializable data class StaffPayDto(val paidCents: Long = 0, val count: Int = 0)
@Serializable data class StaffOrderItemDto(val productName: String = "", val quantity: Int = 0)
@Serializable data class StaffOrderDto(val id: String = "", val orderNumber: String = "", val status: String = "", val customerName: String? = null, val totalCents: Long = 0, val items: List<StaffOrderItemDto> = emptyList(), val paymentMethod: String? = null, val mine: Boolean = false, val deliveryAddress: String? = null, val deliveryPhone: String? = null)
@Serializable data class StaffHrEmployeeDto(val id: String = "", val name: String = "")
@Serializable data class StaffHrLinkRequest(@kotlinx.serialization.EncodeDefault val hrEmployeeId: String? = null)
