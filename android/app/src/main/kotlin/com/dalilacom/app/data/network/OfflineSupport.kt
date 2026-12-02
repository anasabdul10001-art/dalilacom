package com.dalilacom.app.data.network

import android.content.Context
import android.net.ConnectivityManager
import android.net.Network
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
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

    /** Goes up each time kept writes were sent and the saved lists were refreshed: screens reload when it changes. */
    val syncTick = MutableStateFlow(0)

    /** How many writes are waiting to be sent. */
    val pending = MutableStateFlow(0)

    /** What the server refused when a kept write was sent (an old record, a rule that changed): shown so nothing disappears silently. */
    @Serializable data class Refused(val id: String, val what: String, val message: String)
    val refused = MutableStateFlow<List<Refused>>(emptyList())
    fun dismissRefused() { runCatching { File(root!!, "refused").listFiles()?.forEach { it.delete() } }; refused.value = emptyList() }
    private fun loadRefused() {
        refused.value = runCatching { File(root!!, "refused").listFiles()?.sortedBy { it.name }?.mapNotNull { runCatching { json.decodeFromString<Refused>(it.readText()) }.getOrNull() }.orEmpty() }.getOrDefault(emptyList())
    }
    private fun recordRefused(item: QueuedRequest, bodyText: String) {
        runCatching {
            val message = runCatching {
                ((Json.parseToJsonElement(bodyText) as JsonObject)["error"]).let { e -> if (e is JsonObject) (e["message"] as? JsonPrimitive)?.content else (e as? JsonPrimitive)?.content }
            }.getOrNull().orEmpty()
            val r = Refused(item.id, item.method + " " + item.url.substringAfter("//").substringAfter('/').substringBefore('?'), message)
            File(File(root!!, "refused").also { it.mkdirs() }, item.id).writeText(json.encodeToString(r))
            loadRefused()
        }
    }

    /** The last check-in or check-out still waiting to be sent ("check-in" or "check-out"), so the screen shows the right button. */
    val lastPunch = MutableStateFlow<String?>(null)

    private var root: File? = null
    private val flushLock = Mutex()
    private val json = Json { ignoreUnknownKeys = true }

    fun init(context: Context) {
        root = File(context.applicationContext.filesDir, "offline").also { File(it, "cache").mkdirs(); File(it, "queue").mkdirs() }
        refreshPending(); loadRefused()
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
        userIdOf(request.header("Authorization")) + "|" + request.header("X-Business-Owner").orEmpty() + "|" +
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
    private fun poolFile(request: Request) = File(cacheDir(), "pool-" + sha(userIdOf(request.header("Authorization")) + "|" + request.header("X-Business-Owner").orEmpty() + "|" + request.header("Accept-Language").orEmpty() + "|" + request.url.encodedPath))

    /** Letters of a word without accents or case, so a search finds it whichever way it was typed. */
    private fun fold(text: String): String = java.text.Normalizer.normalize(text, java.text.Normalizer.Form.NFD)
        .replace(Regex("[\\p{Mn}\u0640]"), "").replace(Regex("[\u0622\u0623\u0625]"), "\u0627").replace('\u0649', '\u064A').replace('\u0629', '\u0647').lowercase()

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

    /** Needs the server at that very moment, or shows something only once: never kept for later. */
    private val neverQueued = listOf(
        Regex("^/accounting/invoices/scan$"), // a photo read by the AI
        Regex("^/hr/me/(accept|invitations)"), // joining a company by a code
        Regex("^/hr/company$"), // creating a company
        Regex("^/hr/devices"), // a reader's key is shown once
        Regex("^/hr/employees/[^/]+/invite$"), // an invitation code is shown once
    )

    /**
     * Every write in accounting and HR is kept for later when there is no connection: sales, purchases, entries, returns, parties,
     * stock, the cash box, employees, leave, salary, payroll, attendance... (except what [neverQueued] lists). The app ignores the
     * answer's body for them. Writes go to the server in the order they were made, and each carries an id so a resend does nothing twice.
     */
    private fun queueable(request: Request): Boolean {
        if (request.header("Authorization") == null || request.method == "GET") return false
        val path = request.url.encodedPath
        return (path.startsWith("/accounting/") || path.startsWith("/hr/")) && neverQueued.none { it.containsMatchIn(path) }
    }

    // ---- what was entered with no connection already shows in the saved lists (marked "pending": true) until it is sent
    private val simpleLists = setOf(
        "/accounting/products", "/accounting/parties", "/accounting/locations", "/accounting/recurring",
        "/hr/departments", "/hr/employees", "/hr/leave-types", "/hr/salary-components",
    )

    private fun changeSavedList(listRequest: Request, change: (List<JsonElement>) -> List<JsonElement>) {
        val file = File(cacheDir(), cacheKey(listRequest)).takeIf { it.isFile } ?: return
        val root = json.parseToJsonElement(file.readText())
        val out: JsonElement = when (root) {
            is JsonArray -> JsonArray(change(root.toList()))
            is JsonObject -> {
                val key = root.entries.singleOrNull { it.value is JsonArray }?.key ?: return
                buildJsonObject { root.forEach { (k, v) -> put(k, if (k == key) JsonArray(change((v as JsonArray).toList())) else v) } }
            }
            else -> return
        }
        file.writeText(out.toString())
    }

    private fun showInSavedLists(request: Request, item: QueuedRequest) {
        val path = request.url.encodedPath
        val body = runCatching { json.parseToJsonElement(item.body) as? JsonObject }.getOrNull()
        fun listRequest(listPath: String) = request.newBuilder().method("GET", null).url(BASE_URL.trimEnd('/') + listPath).build()
        val parent = "/" + path.trim('/').split('/').dropLast(1).joinToString("/")
        val last = path.trim('/').split('/').last()
        when (request.method) {
            "POST" -> if (path in simpleLists && body != null) changeSavedList(listRequest(path)) { list ->
                listOf<JsonElement>(buildJsonObject { body.forEach { (k, v) -> put(k, v) }; put("id", JsonPrimitive("pending-" + item.id)); put("pending", JsonPrimitive(true)); if (path == "/hr/employees" && !body.containsKey("employmentStatus")) put("employmentStatus", JsonPrimitive("ACTIVE")) }) + list
            }
            "PATCH", "PUT" -> if (parent in simpleLists && body != null) changeSavedList(listRequest(parent)) { list ->
                list.map { e -> if (e is JsonObject && (e["id"] as? JsonPrimitive)?.content == last) buildJsonObject { e.forEach { (k, v) -> put(k, v) }; body.forEach { (k, v) -> put(k, v) }; put("pending", JsonPrimitive(true)) } else e }
            }
            "DELETE" -> if (parent in simpleLists) changeSavedList(listRequest(parent)) { list ->
                list.filterNot { e -> e is JsonObject && (e["id"] as? JsonPrimitive)?.content == last }
            }
        }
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
            runCatching { showInSavedLists(request, item) }
            true
        }.getOrDefault(false)
    }

    /** Sends the waiting writes in order. Stops at the first one the network cannot carry; drops the ones the server refuses. */
    suspend fun flush(tokenProvider: suspend () -> String?) {
        if (root == null || queueFiles().isEmpty()) return
        flushLock.withLock {
            val token = tokenProvider() ?: return
            val me = userIdOf("Bearer $token")
            var sent = 0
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
                var refusedText: String? = null
                val code = try {
                    client.newCall(request).execute().use { r -> if (r.code in 400..499) refusedText = r.body?.string().orEmpty(); r.code }
                } catch (e: IOException) {
                    break // still no connection: try again later, keep the order
                }
                // the sign-in ran out, too many requests, a server error: keep it and try again later (the order stays)
                if (code == 401 || code == 408 || code == 429 || code >= 500) break
                // sent, or refused for good (4xx): it leaves the queue; a refusal is shown to the owner
                if (code in 400..499) recordRefused(item, refusedText.orEmpty())
                file.delete()
                sent++
                refreshPending()
            }
            refreshPending()
            if (sent > 0 && pending.value == 0) sentSomething = true
        }
        if (sentSomething) { sentSomething = false; refreshSaved(force = true); syncTick.value = syncTick.value + 1 }
    }

    /** The app's own HTTP client, set once: lets the saved lists be refreshed with the same headers and language as any screen. */
    @Volatile var client: OkHttpClient? = null
    private var lastRefreshAt = 0L
    private var sentSomething = false
    private val seedPaths = listOf(
        "accounting/summary", "accounting/products", "accounting/recurring", "accounting/tax/rates", "accounting/settings", "accounting/purchases",
        "accounting/parties", "accounting/stock/low", "accounting/locations", "accounting/stock/overview", "accounting/sales",
        "hr/overview", "hr/company", "hr/departments", "hr/employees", "hr/leave-requests", "hr/leave-types", "hr/advances", "hr/payroll-runs",
        "hr/salary-components", "hr/me", "hr/me/attendance", "hr/me/leave-balances", "hr/me/payslips", "hr/me/invitations",
    )

    /** With a connection: reads the lists of accounting and HR again (and each party's and employee's details), so they are on the phone for the next time offline. */
    suspend fun refreshSaved(force: Boolean = false) {
        val c = client ?: return
        val now = System.currentTimeMillis()
        if (!force && now - lastRefreshAt < 5 * 60_000) return
        lastRefreshAt = now
        withContext(Dispatchers.IO) {
            // an IOException means the connection is gone again: it stops the whole refresh, what was saved so far stays
            fun get(path: String): JsonElement? = try {
                c.newCall(Request.Builder().url(BASE_URL + path).get().build()).execute().use { r -> if (r.isSuccessful) r.body?.string()?.let { runCatching { Json.parseToJsonElement(it) }.getOrNull() } else null }
            } catch (e: IOException) { throw e } catch (e: Exception) { null }
            fun ids(e: JsonElement?): List<String> = (e as? JsonArray ?: (e as? JsonObject)?.values?.firstOrNull { it is JsonArray } as? JsonArray)
                ?.mapNotNull { ((it as? JsonObject)?.get("id") as? JsonPrimitive)?.content }.orEmpty().take(150)
            try {
                val got = seedPaths.associateWith { get(it) }
                ids(got["accounting/parties"]).forEach { get("accounting/parties/$it") }
                ids(got["hr/employees"]).forEach { get("hr/employees/$it/salary") }
            } catch (e: IOException) {
                lastRefreshAt = 0L
            }
        }
    }

    /** Signing out: nothing of this account stays on the phone. */
    fun clear() {
        runCatching { cacheDir().listFiles()?.forEach { it.delete() }; queueDir().listFiles()?.forEach { it.delete() } }
        runCatching { File(root!!, "refused").listFiles()?.forEach { it.delete() } }
        pending.value = 0; lastPunch.value = null; refused.value = emptyList()
    }

    /** Sends the queue again whenever the phone gets a connection. */
    fun watchConnection(context: Context, tokenProvider: suspend () -> String?) {
        val manager = context.applicationContext.getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager ?: return
        val scope = CoroutineScope(Dispatchers.IO)
        runCatching {
            manager.registerDefaultNetworkCallback(object : ConnectivityManager.NetworkCallback() {
                override fun onAvailable(network: Network) { scope.launch { flush(tokenProvider); refreshSaved() } }
            })
        }
        scope.launch { flush(tokenProvider); refreshSaved() }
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
