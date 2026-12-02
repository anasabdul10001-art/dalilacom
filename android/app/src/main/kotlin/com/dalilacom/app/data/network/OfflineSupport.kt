package com.dalilacom.app.data.network

import android.content.Context
import android.net.ConnectivityManager
import android.net.Network
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.serialization.Serializable
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import okhttp3.Interceptor
import okhttp3.MediaType.Companion.toMediaTypeOrNull
import okhttp3.OkHttpClient
import okhttp3.Protocol
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.Response
import okhttp3.ResponseBody.Companion.toResponseBody
import okio.Buffer
import java.io.File
import java.io.IOException
import java.net.ConnectException
import java.net.NoRouteToHostException
import java.net.UnknownHostException
import java.security.MessageDigest
import java.util.concurrent.TimeUnit

/** Thrown (as an IOException) when a write was kept on the phone to be sent later; [safeApiCall] turns it into a success. */
class QueuedOfflineException : IOException("queued for later")

@Serializable
private data class QueuedRequest(
    val id: String,
    val userId: String,
    val method: String,
    val url: String,
    val contentType: String,
    val body: String,
    val language: String,
    val businessOwner: String? = null,
    val requestId: String? = null,
)

/**
 * Offline support, kept in one place so every screen gets it:
 *  - Reads (GET): every successful JSON answer is saved on the phone. With no connection the last saved answer is
 *    shown instead (marked with [OFFLINE_HEADER]), so screens open and show what was there the last time.
 *  - Writes: a short list of accounting writes (see [queueable]) is kept in a queue on the phone when there is no
 *    connection, and sent in order when the connection is back (and each time the app starts).
 * The queue is only ever sent with the same account that created it; signing out clears everything saved here.
 */
object OfflineStore {
    const val OFFLINE_HEADER = "X-Dalilacom-Offline"

    /** How many writes are waiting to be sent. */
    val pending = MutableStateFlow(0)

    /** The last check-in or check-out still waiting to be sent ("check-in" or "check-out"), so the screen shows the right button. */
    val lastPunch = MutableStateFlow<String?>(null)

    private var root: File? = null
    private val flushLock = Mutex()
    private val json = Json { ignoreUnknownKeys = true }

    fun init(context: Context) {
        root = File(context.applicationContext.filesDir, "offline").also { File(it, "cache").mkdirs(); File(it, "queue").mkdirs() }
        refreshPending()
    }

    private fun refreshPending() {
        val items = queueFiles().mapNotNull { runCatching { json.decodeFromString<QueuedRequest>(it.readText()) }.getOrNull() }
        pending.value = items.size
        lastPunch.value = items.lastOrNull { it.url.endsWith("/hr/me/check-in") || it.url.endsWith("/hr/me/check-out") }?.url?.substringAfterLast('/')
    }

    private fun cacheDir() = File(root!!, "cache")
    private fun queueDir() = File(root!!, "queue")
    private fun queueFiles(): List<File> = if (root == null) emptyList() else queueDir().listFiles()?.sortedBy { it.name }.orEmpty()

    private fun sha(text: String) = MessageDigest.getInstance("SHA-256").digest(text.toByteArray()).joinToString("") { "%02x".format(it) }

    /** The account id inside the sign-in token (its `sub`), or "" when there is none. */
    fun userIdOf(authHeader: String?): String {
        val token = authHeader?.removePrefix("Bearer ")?.trim().orEmpty()
        val payload = token.split(".").getOrNull(1) ?: return ""
        return runCatching {
            val bytes = android.util.Base64.decode(payload, android.util.Base64.URL_SAFE or android.util.Base64.NO_PADDING or android.util.Base64.NO_WRAP)
            (Json.parseToJsonElement(String(bytes)) as kotlinx.serialization.json.JsonObject)["sub"]
                ?.let { (it as kotlinx.serialization.json.JsonPrimitive).content }.orEmpty()
        }.getOrDefault("")
    }

    private fun cacheable(request: Request): Boolean {
        if (request.method != "GET" || request.header("Authorization") == null) return false
        val path = request.url.encodedPath
        return listOf("/auth", "/payments", "/wallet", "/admin", "/hr/me/clock").none { path.startsWith(it) }
    }

    private fun cacheKey(request: Request) = sha(
        request.header("Authorization").orEmpty() + "|" + request.header("X-Business-Owner").orEmpty() + "|" +
            request.header("Accept-Language").orEmpty() + "|" + request.url,
    )

    fun save(request: Request, body: String) {
        if (root == null || body.length > 1_500_000) return
        runCatching {
            val file = File(cacheDir(), cacheKey(request))
            val tmp = File(cacheDir(), cacheKey(request) + ".tmp")
            tmp.writeText(body)
            tmp.renameTo(file)
        }
    }

    fun load(request: Request): String? = runCatching {
        File(cacheDir(), cacheKey(request)).takeIf { it.isFile }?.readText()
    }.getOrNull()

    // ---- search with no connection: the words are looked for in what the phone already has
    private val searchParams = listOf("q", "query", "search", "term")
    private fun searchTerm(request: Request): String? = searchParams.firstNotNullOfOrNull { request.url.queryParameter(it)?.trim()?.takeIf { v -> v.isNotEmpty() } }
    private fun withoutSearch(request: Request): Request {
        val url = request.url.newBuilder().apply { searchParams.forEach { removeAllQueryParameters(it) } }.build()
        return request.newBuilder().url(url).build()
    }
    private fun poolFile(request: Request) = File(cacheDir(), "pool-" + sha(request.header("Authorization").orEmpty() + "|" + request.header("X-Business-Owner").orEmpty() + "|" + request.header("Accept-Language").orEmpty() + "|" + request.url.encodedPath))

    /** Letters of a word without accents or case, so a search finds it whichever way it was typed. */
    private fun fold(text: String): String = java.text.Normalizer.normalize(text, java.text.Normalizer.Form.NFD)
        .replace(Regex("[\\p{Mn}\u0640]"), "").replace(Regex("[\u0622\u0623\u0625]"), "ا").replace('ى', 'ي').replace('ة', 'ه').lowercase()

    private fun textOf(e: JsonElement, out: StringBuilder) {
        when (e) {
            is JsonPrimitive -> if (e !is JsonNull) out.append(e.content).append(' ')
            is JsonArray -> e.forEach { textOf(it, out) }
            is JsonObject -> e.values.forEach { textOf(it, out) }
        }
    }
    private fun matches(item: JsonElement, words: List<String>): Boolean {
        val sb = StringBuilder(); textOf(item, sb)
        val text = fold(sb.toString())
        return words.all { text.contains(it) }
    }
    private fun filterShape(shape: JsonElement, arrays: Map<String, List<JsonElement>>, term: String): JsonElement {
        val words = fold(term).split(Regex("\\s+")).filter { it.isNotEmpty() }
        fun pick(name: String) = JsonArray((arrays[name] ?: emptyList()).filter { matches(it, words) })
        return if (shape is JsonArray) pick("$") else buildJsonObject { (shape as JsonObject).forEach { (k, v) -> put(k, if (v is JsonArray) pick(k) else v) } }
    }
    private fun arraysOf(root: JsonElement): Map<String, List<JsonElement>> = when (root) {
        is JsonArray -> mapOf("$" to root.toList())
        is JsonObject -> root.filterValues { it is JsonArray }.mapValues { (it.value as JsonArray).toList() }
        else -> emptyMap()
    }

    /** Remember what a search brought, so a later search offline can look through everything seen before (up to 2000 items per list). */
    private fun poolSearch(request: Request, body: String) {
        if (root == null) return
        runCatching {
            val now = json.parseToJsonElement(body)
            val shape: JsonElement = if (now is JsonObject) buildJsonObject { now.forEach { (k, v) -> put(k, if (v is JsonArray) JsonArray(emptyList()) else v) } } else JsonArray(emptyList())
            val file = poolFile(request)
            val before = runCatching { arraysOf(json.parseToJsonElement(file.readText())) }.getOrDefault(emptyMap())
            val merged = (arraysOf(now).keys + before.keys).associateWith { name ->
                (arraysOf(now)[name].orEmpty() + before[name].orEmpty()).distinctBy { it.toString() }.take(2000)
            }
            val packed = if (shape is JsonArray) JsonArray(merged["$"].orEmpty()) else buildJsonObject { (shape as JsonObject).forEach { (k, v) -> put(k, if (v is JsonArray) JsonArray(merged[k].orEmpty()) else v) } }
            file.writeText(packed.toString())
        }
    }

    /** The answer to a search made with no connection: from the same list saved without the words, else from everything searches brought before. */
    private fun searchOffline(request: Request): String? {
        val term = searchTerm(request) ?: return null
        return runCatching {
            val base = load(withoutSearch(request))?.let { json.parseToJsonElement(it) }
                ?: poolFile(request).takeIf { it.isFile }?.let { json.parseToJsonElement(it.readText()) } ?: return null
            filterShape(base, arraysOf(base), term).toString()
        }.getOrNull()
    }

    private val queueablePosts = listOf(
        "/accounting/entries", "/accounting/sales", "/accounting/purchases", "/accounting/products", "/accounting/parties", "/accounting/cash/close",
        "/hr/me/leave-requests", "/hr/me/advances", "/hr/me/check-in", "/hr/me/check-out",
    )
    private val queueablePostPatterns = listOf(
        Regex("^/accounting/products/[^/]+/(sell|stock)$"),
        Regex("^/accounting/(sales|purchases)/[^/]+/returns$"),
        Regex("^/accounting/parties/[^/]+/(payments|charges)$"),
    )

    /**
     * A write that may be kept for later: it adds something (a sale, a purchase, an entry, a return, a payment, a stock change, a
     * request) or says what the cash box opened with, and the app ignores the answer's body. A stock COUNT is left out on purpose:
     * it sets absolute quantities, so sending it late could undo what happened in between.
     */
    private fun queueable(request: Request): Boolean {
        if (request.header("Authorization") == null) return false
        val path = request.url.encodedPath
        if (request.method == "PUT") return path == "/accounting/cash/opening"
        return request.method == "POST" && (path in queueablePosts || queueablePostPatterns.any { it.matches(path) })
    }

    /** The request can only have failed before it was sent (no network, no address for the server). */
    private fun neverSent(e: IOException) = e is UnknownHostException || e is ConnectException || e is NoRouteToHostException

    fun enqueue(request: Request): Boolean {
        if (root == null) return false
        return runCatching {
            val buffer = Buffer().also { request.body?.writeTo(it) }
            val item = QueuedRequest(
                id = "%013d-%s".format(System.currentTimeMillis(), java.util.UUID.randomUUID().toString().take(8)),
                userId = userIdOf(request.header("Authorization")),
                method = request.method,
                url = request.url.toString(),
                contentType = request.body?.contentType()?.toString() ?: "application/json",
                body = buffer.readUtf8(),
                language = request.header("Accept-Language") ?: "ar",
                businessOwner = request.header("X-Business-Owner"),
                requestId = request.header("X-Request-Id"),
            )
            File(queueDir(), item.id).writeText(json.encodeToString(item))
            refreshPending()
            true
        }.getOrDefault(false)
    }

    /** Sends the waiting writes in order. Stops at the first one the network cannot carry; drops the ones the server refuses. */
    suspend fun flush(tokenProvider: suspend () -> String?) {
        if (root == null || queueFiles().isEmpty()) return
        flushLock.withLock {
            val token = tokenProvider() ?: return
            val me = userIdOf("Bearer $token")
            val client = OkHttpClient.Builder().connectTimeout(30, TimeUnit.SECONDS).readTimeout(60, TimeUnit.SECONDS).writeTimeout(60, TimeUnit.SECONDS).build()
            for (file in queueFiles()) {
                val item = runCatching { json.decodeFromString<QueuedRequest>(file.readText()) }.getOrNull()
                if (item == null) { file.delete(); continue }
                if (item.userId != me) continue // belongs to another account: kept until that account signs in again
                val request = Request.Builder().url(item.url)
                    .method(item.method, item.body.toRequestBody(item.contentType.toMediaTypeOrNull()))
                    .header("Authorization", "Bearer $token").header("Accept-Language", item.language)
                    .apply { item.businessOwner?.let { header("X-Business-Owner", it) }; item.requestId?.let { header("X-Request-Id", it) } }
                    .build()
                val code = try {
                    client.newCall(request).execute().use { it.code }
                } catch (e: IOException) {
                    break // still no connection: try again later, keep the order
                }
                // sent, or refused for good (4xx): either way it leaves the queue; a server error (5xx) is retried later
                if (code < 500) file.delete() else break
                refreshPending()
            }
            refreshPending()
        }
    }

    /** Signing out: nothing of this account stays on the phone. */
    fun clear() {
        runCatching { cacheDir().listFiles()?.forEach { it.delete() }; queueDir().listFiles()?.forEach { it.delete() } }
        pending.value = 0; lastPunch.value = null
    }

    /** Sends the queue again whenever the phone gets a connection. */
    fun watchConnection(context: Context, tokenProvider: suspend () -> String?) {
        val manager = context.applicationContext.getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager ?: return
        val scope = CoroutineScope(Dispatchers.IO)
        runCatching {
            manager.registerDefaultNetworkCallback(object : ConnectivityManager.NetworkCallback() {
                override fun onAvailable(network: Network) { scope.launch { flush(tokenProvider) } }
            })
        }
        scope.launch { flush(tokenProvider) }
    }

    val interceptor = Interceptor { chain ->
        var request = chain.request()
        // a write that may be repeated carries an id of its own, so the server does it once even if it is sent twice
        if (queueable(request) && request.header("X-Request-Id") == null) request = request.newBuilder().header("X-Request-Id", java.util.UUID.randomUUID().toString()).build()
        try {
            val response = chain.proceed(request)
            if (response.isSuccessful && cacheable(request) && response.body?.contentType()?.subtype == "json") {
                val text = response.peekBody(1_600_000).string()
                save(request, text)
                if (searchTerm(request) != null) poolSearch(request, text)
            }
            response
        } catch (e: IOException) {
            if (cacheable(request)) {
                val saved = load(request) ?: searchOffline(request)
                if (saved != null) {
                    return@Interceptor Response.Builder().request(request).protocol(Protocol.HTTP_1_1).code(200).message("OK (saved on the phone)")
                        .header(OFFLINE_HEADER, "1")
                        .body(saved.toResponseBody("application/json".toMediaTypeOrNull())).build()
                }
            }
            if (queueable(request) && neverSent(e) && enqueue(request)) throw QueuedOfflineException()
            throw e
        }
    }
}
