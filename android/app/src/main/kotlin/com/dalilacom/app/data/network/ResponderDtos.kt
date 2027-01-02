package com.dalilacom.app.data.network

import kotlinx.serialization.Serializable

@Serializable
data class ResponderStatusDto(
    val status: String,
    val running: Boolean,
    /** The owner's own on/off switch. */
    val enabled: Boolean = true,
    val trialAvailable: Boolean = false,
    val trialDays: Int = 0,
    val trialEndsAt: String? = null,
    val periodEnd: String? = null,
    val periodDays: Int = 30,
    val price: Int = 0,
    val creditName: String = "",
    val balance: Int = 0,
    val aiRepliesUsed: Int = 0,
    val aiReplyLimit: Int = 0,
    val privateRepliesUsed: Int = 0,
    val privateReplyLimit: Int? = null,
    val businessDescription: String? = null,
    val tone: String? = null,
    val fallbackMode: String = "OFF",
    val fallbackReply: String? = null,
    val activePlans: List<ResponderActivePlanDto> = emptyList(),
    val hideWords: List<String> = emptyList(),
    val pauseHours: Int = 12,
    val welcomeMessage: String? = null,
    val awayMessage: String? = null,
    val contactQuestion: String? = null,
    val autoAssign: Boolean = false,
    val mediaUnderstanding: Boolean = false,
    val storyMentionReply: String? = null,
    val onFreePlan: Boolean = false,
    val planLimits: PlanLimitsDto = PlanLimitsDto(),
    val canUnderstandMedia: Boolean = false,
    val followUpEnabled: Boolean = false,
    val followUpHours: Int = 3,
    val followUpMessage: String? = null,
    val workingHours: WorkingHoursDto? = null,
    val timezone: String? = null,
    val storeFacts: Boolean = false,
    val hasShop: Boolean = false,
    val orderLinks: Boolean = false,
    val bookingLinks: Boolean = false,
    val canLinkOrders: Boolean = false,
    val canLinkBooking: Boolean = false,
)

@Serializable
data class ResponderActivePlanDto(val id: String, val name: String, val includesAi: Boolean = false, val aiReplyLimit: Int = 0, val status: String = "ACTIVE")

@Serializable
data class ResponderPlanOfferDto(val id: String, val paidPeriods: Int, val bonusDays: Int = 0, val text: String, val endsAt: String? = null)

@Serializable
data class ResponderPlanPurchaseDto(val offerId: String? = null)

@Serializable
data class ResponderPlanDto(
    val id: String,
    val service: String,
    val name: String,
    val description: String? = null,
    val durationDays: Int,
    val trialDays: Int = 0,
    val trialAvailable: Boolean = false,
    val priceCredits: Int? = null,
    val priceFrom: String = "default",
    val discountPercent: Int = 0,
    val discountEndsAt: String? = null,
    val originalPriceCredits: Int? = null,
    val features: List<PlanFeatureDto> = emptyList(),
    val includesAi: Boolean = false,
    val aiReplyLimit: Int = 0,
    val removesBadge: Boolean = false,
    val offers: List<ResponderPlanOfferDto> = emptyList(),
)

@Serializable
data class ResponderRuleUsageDto(val id: String? = null, val name: String = "", val count: Int = 0)

@Serializable
data class ResponderUnmatchedSampleDto(val message: String = "", val createdAt: String? = null)

@Serializable
data class ResponderStatsDto(val days: Int = 30, val sent: Int = 0, val needsReview: Int = 0, val failed: Int = 0, val skipped: Int = 0, val topRules: List<ResponderRuleUsageDto> = emptyList(), val unmatchedCount: Int = 0, val unmatchedSamples: List<ResponderUnmatchedSampleDto> = emptyList(), val total: Int = 0, val perDay: List<ResponderDayCountDto> = emptyList(), val byAccount: List<ResponderAccountCountDto> = emptyList(), val customers: ResponderCustomerStatsDto = ResponderCustomerStatsDto(), val links: ResponderLinkStatsDto = ResponderLinkStatsDto(), val broadcasts: ResponderBroadcastStatsDto = ResponderBroadcastStatsDto(), val ownerReplies: Int = 0, val aiReplies: Int = 0)

@Serializable
data class ResponderDayCountDto(val date: String = "", val count: Int = 0)

@Serializable
data class ResponderAccountCountDto(val name: String = "", val channel: String = "", val count: Int = 0)

@Serializable
data class ResponderCustomerStatsDto(val total: Int = 0, val added: Int = 0, val optedOut: Int = 0)

@Serializable
data class ResponderLinkStatsDto(val orders: Int = 0, val booking: Int = 0)

@Serializable
data class ResponderBroadcastStatsDto(val count: Int = 0, val delivered: Int = 0)

@Serializable
data class ChannelFieldDto(val key: String, val label: String, val secret: Boolean = false)

@Serializable
data class ChannelDto(
    val id: String,
    val key: String,
    val name: String,
    val connectable: Boolean,
    val driver: String = "",
    val fields: List<ChannelFieldDto> = emptyList(),
)

@Serializable
data class ConnectionDto(
    val id: String,
    val channel: String,
    val externalAccountId: String? = null,
    val accountName: String? = null,
    val isActive: Boolean,
    val hookUrl: String? = null,
    val embedCode: String? = null,
    val driver: String = "",
    val supportsPosts: Boolean = false,
)

@Serializable
data class ConnectRequest(val channelId: String, val credentials: Map<String, String>)

@Serializable
data class ToggleRequest(val isActive: Boolean)

@Serializable
data class ProfileRequest(val businessDescription: String, val tone: String, val fallbackMode: String? = null, val fallbackReply: String? = null, val hideWords: List<String>? = null)

@Serializable
data class RuleDto(
    val id: String,
    val name: String,
    val keywords: List<String> = emptyList(),
    val mode: String,
    val replyTemplate: String = "",
    val aiInstructions: String = "",
    val postIds: List<String> = emptyList(),
    val priority: Int = 0,
    val isActive: Boolean = true,
    val appliesTo: String = "ALL",
    val privateReply: String = "",
    val buttons: List<String> = emptyList(),
    val replyVariants: List<String> = emptyList(),
    val generalReplyEnabled: Boolean = true,
    val generalReplyPublic: String = "",
    val generalReplyPrivate: String = "",
)

/** Ready-made rules by kind of business, already in the app's language. */
@kotlinx.serialization.Serializable
data class RuleTemplateDto(val name: String, val keywords: List<String> = emptyList(), val reply: String, val privateReply: String = "")

@kotlinx.serialization.Serializable
data class RuleTemplateGroupDto(val key: String, val title: String, val rules: List<RuleTemplateDto> = emptyList())

@Serializable
data class CreateRuleRequest(
    val name: String,
    val keywords: List<String>,
    val mode: String,
    val replyTemplate: String,
    val aiInstructions: String,
    val postIds: List<String> = emptyList(),
    val priority: Int = 0,
    // No defaults on purpose: the JSON settings may drop default values, and clearing a field must still be sent.
    val appliesTo: String,
    val privateReply: String,
    val buttons: List<String>,
    val replyVariants: List<String>,
    val generalReplyEnabled: Boolean,
    val generalReplyPublic: String,
    val generalReplyPrivate: String,
)

@Serializable
data class InboxItemDto(
    val id: String,
    val channel: String = "",
    val authorName: String = "",
    val message: String = "",
    val intent: String? = null,
    val reply: String? = null,
    val status: String,
    val reason: String? = null,
    val privateReply: String? = null,
)

@Serializable
data class SendReplyRequest(val reply: String)

@Serializable
data class WalletTxDto(val id: String, val type: String, val amount: Int, val ref: String? = null)

@Serializable
data class WalletDto(
    val balance: Int,
    val creditName: String = "",
    val transactions: List<WalletTxDto> = emptyList(),
)

@Serializable
data class LocalWalletDto(
    val key: String,
    val label: String,
    val accountNumber: String,
    val instructions: String? = null,
    /** The transfer is checked and credited at once (no waiting for the administration). */
    val auto: Boolean = false,
    /** What people pay this account in (ISO code) and how many of it make one dollar (0 = the team converts by hand). */
    val currency: String = "USD",
    val usdRate: Double = 0.0,
)

@Serializable
data class WalletMethodsDto(
    val creditName: String = "",
    val creditsPerUsd: Double = 0.0,
    val usdtTrc20Address: String? = null,
    val localWallets: List<LocalWalletDto> = emptyList(),
    val online: WalletOnlineDto = WalletOnlineDto(),
)

@Serializable
data class WalletOnlineDto(val card: Boolean = false, val paypal: Boolean = false, val minUsd: Double = 1.0, val maxUsd: Double = 500.0)

@Serializable
data class OnlineTopUpBody(val provider: String, val usd: Double)

@Serializable
data class TopUpRequestBody(val method: String, val reference: String, val amountClaimed: Double? = null)

@Serializable
data class TopUpDto(val id: String, val status: String, val method: String = "", val amountCredits: Int? = null)

@Serializable
data class PostDto(
    val id: String,
    val text: String = "",
    val createdAt: String? = null,
    val url: String? = null,
    val image: String? = null,
)

/* ---------------- "Log in with Facebook" so a merchant never pastes a Page token (section 7/23) ---------------- */

@Serializable
data class MetaOAuthStatusDto(
    val available: Boolean = false,
    val redirectUri: String = "",
    val scopes: List<String> = emptyList(),
    val deepLink: String = "",
)

@Serializable
data class MetaOAuthStartDto(
    val url: String,
    /** A link on our own domain that moves on to [url] by script, so the Facebook app cannot take it over. */
    val launchUrl: String? = null,
    val redirectUri: String = "",
    val scopes: List<String> = emptyList(),
    val expiresInMinutes: Int = 15,
)

/** Google's sign-in address for linking a YouTube channel. */
@Serializable
data class YoutubeOAuthStartDto(val url: String)

@Serializable
data class MetaPageDto(
    val id: String,
    val name: String = "",
    val hasInstagram: Boolean = false,
    val instagramUsername: String? = null,
)

@Serializable
data class MetaOAuthSessionDto(val sessionId: String, val pages: List<MetaPageDto> = emptyList())

@Serializable
data class MetaOAuthCompleteRequest(val sessionId: String, val pageId: String, val driver: String = "FACEBOOK")

@Serializable
data class MetaConnectionDto(val id: String, val externalAccountId: String? = null)

/** What the account's plan allows (null = no limit; 0 or false = not included). */
@kotlinx.serialization.Serializable
data class PlanLimitsDto(
    val rules: Int? = null,
    val repliesPerMonth: Int? = null,
    val posts: Int? = null,
    val welcome: Boolean = true,
    val flows: Int? = null,
    val broadcasts: Boolean = true,
    val widget: Boolean = true,
    val team: Int? = null,
    val knowledge: Int? = null,
    val integrations: Int? = null,
    val media: Boolean = true,
    val followUps: Boolean = true,
    val storyMention: Boolean = true,
)


@kotlinx.serialization.Serializable
data class ScheduledPostDto(val id: String, val platform: String = "", val mediaType: String = "", val caption: String? = null, val scheduledAt: String = "", val status: String = "", val permalink: String? = null, val error: String? = null)
@kotlinx.serialization.Serializable
data class ScheduledPostsDto(val posts: List<ScheduledPostDto> = emptyList())
@kotlinx.serialization.Serializable
data class CreateScheduledPostRequest(val connectionId: String, val mediaUrl: String? = null, val mediaType: String, val caption: String? = null, val scheduledAt: String)
