package com.dalilacom.app.ui.hr

import com.dalilacom.app.ui.common.AppButton
import com.dalilacom.app.ui.common.AppOutlinedButton
import com.dalilacom.app.ui.common.AppTextButton
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.material3.Surface
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.ui.platform.LocalClipboardManager
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.ScrollableTabRow
import androidx.compose.material3.Tab
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import com.dalilacom.app.R
import com.dalilacom.app.data.AppContainer
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.ui.draw.clip
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.sp
import androidx.compose.ui.Alignment
import com.dalilacom.app.ui.common.BusyButton
import com.dalilacom.app.ui.common.EmptyHint
import com.dalilacom.app.ui.common.FoldSection
import com.dalilacom.app.ui.common.MetricTile
import com.dalilacom.app.ui.common.PersonAvatar
import com.dalilacom.app.ui.common.SkeletonList
import com.dalilacom.app.ui.common.StatusChip
import com.dalilacom.app.ui.common.StepBar
import kotlinx.coroutines.launch
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.doubleOrNull
import kotlinx.serialization.json.put

/* Human resources inside DALILACOM (the same server routes as the website). A tab shows only when a real record makes it
   relevant: the owner's tabs need the owner's plan or company, "my job" needs an employee record linked to this account. */

private fun JsonElement?.rows(): List<JsonObject> =
    (this as? JsonArray ?: (this as? JsonObject)?.get("items") as? JsonArray)?.mapNotNull { it as? JsonObject }.orEmpty()
private fun JsonObject.s(k: String): String? = (this[k] as? JsonPrimitive)?.contentOrNull
private fun JsonObject.n(k: String): Double? = (this[k] as? JsonPrimitive)?.doubleOrNull
private fun JsonObject.o(k: String): JsonObject? = this[k] as? JsonObject
private fun JsonObject.list(k: String): List<JsonObject> = (this[k] as? JsonArray)?.mapNotNull { it as? JsonObject }.orEmpty()
private fun day(v: String?) = v?.take(10).orEmpty()
private fun money(minor: Double?, cur: String) = "%.2f %s".format((minor ?: 0.0) / 100.0, cur)
private fun fullName(o: JsonObject?) = listOfNotNull(o?.s("firstName"), o?.s("lastName")).joinToString(" ")

@Composable
fun HrScreen(container: AppContainer, onOpenPlans: () -> Unit) {
    val repo = container.hrRepository
    val scope = rememberCoroutineScope()
    var version by remember { mutableIntStateOf(0) }
    var overview by remember { mutableStateOf<JsonObject?>(null) }
    val syncTick by com.dalilacom.app.data.network.OfflineStore.syncTick.collectAsState()
    LaunchedEffect(syncTick) { if (syncTick > 0) { overview = null; version++ } }
    var failed by remember { mutableStateOf(false) }
    var message by remember { mutableStateOf("") }
    var codeShown by remember { mutableStateOf<String?>(null) }
    var deviceKey by remember { mutableStateOf<Pair<String, String>?>(null) }
    var note by remember { mutableStateOf("") }
    var tab by remember { mutableIntStateOf(0) }
    var salaryFor by remember { mutableStateOf<String?>(null) }
    val errorFallback = stringResource(R.string.hr_error)
    val context = androidx.compose.ui.platform.LocalContext.current

    LaunchedEffect(version) {
        repo.get("hr/overview").fold({ overview = it as? JsonObject; failed = false }, { failed = true })
    }
    /** Run one change; on success say so and reload everything, on failure show the server's own message. */
    fun act(done: Int?, call: suspend () -> Result<JsonElement>, after: (JsonElement) -> Unit = {}) {
        scope.launch {
            val queuedBefore = com.dalilacom.app.data.network.OfflineStore.pending.value
            call().fold({ data ->
                after(data)
                // a payroll run that costs nothing books no expense: say so instead of claiming one was added
                val booked = ((data as? JsonObject)?.get("expenseBooked") as? JsonPrimitive)?.booleanOrNull
                val accountingActive = ((data as? JsonObject)?.get("accountingActive") as? JsonPrimitive)?.booleanOrNull
                val key = if (done == R.string.hr_pay_paidDone) (if (booked == false) R.string.hr_pay_paidNoExpense else if (accountingActive == false) R.string.hr_pay_paidNoAccounting else done) else done
                val kept = com.dalilacom.app.data.network.OfflineStore.pending.value > queuedBefore
                message = (if (kept) context.getString(R.string.offline_saved) else key?.let { context.getString(it) }).orEmpty(); overview = null; version++
            }, { message = it.message ?: errorFallback })
        }
    }

    val ov = overview
    if (ov == null) {
        Column(Modifier.fillMaxSize().padding(24.dp), verticalArrangement = Arrangement.Center) {
            if (failed) { Text(errorFallback, color = MaterialTheme.colorScheme.error); AppOutlinedButton(onClick = { failed = false; version++ }) { Text(stringResource(R.string.hr_retry)) } }
            else SkeletonList()
        }
        return
    }
    val manage = ov.o("manage")
    val canStart = (ov["canStart"] as? JsonPrimitive)?.booleanOrNull == true
    val jobs = ov.list("jobs")
    val invitations = ov.n("invitations") ?: 0.0
    val areas = ((manage?.get("areas") as? JsonArray) ?: JsonArray(emptyList())).mapNotNull { (it as? JsonPrimitive)?.content }.toSet()
    val tabs = buildList {
        if (manage != null || canStart) add("people")
        if (manage != null) { if ("attendance" in areas) add("attendance"); if ("leave" in areas) add("leave"); if ("payroll" in areas) add("payroll") }
        if (jobs.isNotEmpty() || invitations > 0) add("job")
    }
    if (tabs.isEmpty()) {
        // nothing makes a section relevant yet: the only step is the plan that opens the owner's side
        Column(Modifier.fillMaxSize().padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            Text(stringResource(R.string.hr_company_createHint), color = MaterialTheme.colorScheme.onSurfaceVariant)
            AppButton(onClick = onOpenPlans) { Text(stringResource(R.string.hr_getPlan)) }
            var inviteCode by remember { mutableStateOf("") }
            Field(inviteCode, { inviteCode = it }, stringResource(R.string.hr_job_haveCode))
            AppOutlinedButton(modifier = Modifier.fillMaxWidth(), onClick = {
                if (inviteCode.trim().length >= 10) act(R.string.hr_job_accepted, { repo.post("hr/me/accept", buildJsonObject { put("code", inviteCode.trim()) }) }, {})
            }) { Text(stringResource(R.string.hr_job_accept)) }
        }
        return
    }
    if (tab >= tabs.size) tab = 0
    val label = mapOf("people" to R.string.site_hr_tab_people, "attendance" to R.string.site_hr_tab_attendance, "leave" to R.string.site_hr_tab_leave, "payroll" to R.string.site_hr_tab_payroll, "job" to R.string.site_hr_tab_job)
    androidx.compose.runtime.CompositionLocalProvider(LocalHrAreas provides areas) {
    Column(Modifier.fillMaxSize()) {
        ScrollableTabRow(selectedTabIndex = tab, edgePadding = 12.dp, containerColor = androidx.compose.ui.graphics.Color.Transparent) {
            tabs.forEachIndexed { i, id -> Tab(selected = tab == i, onClick = { tab = i }, text = { Text(stringResource(label.getValue(id))) }) }
        }
        if (message.isNotBlank()) Text(message, modifier = Modifier.padding(horizontal = 16.dp, vertical = 6.dp), color = MaterialTheme.colorScheme.primary)
        if (note.isNotBlank()) Text(note, modifier = Modifier.padding(horizontal = 16.dp, vertical = 2.dp), color = MaterialTheme.colorScheme.onSurfaceVariant)
        Column(Modifier.weight(1f).verticalScroll(rememberScrollState()).padding(start = 16.dp, end = 16.dp, top = 16.dp, bottom = 120.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            when (tabs[tab]) {
                "people" -> PeopleTab(repo, manage, version, ::act, salaryFor, { salaryFor = it }) { codeShown = it }
                "attendance" -> AttendanceTab(repo, version, ::act, { deviceKey = it }, { note = it })
                "leave" -> LeaveTab(repo, version, ::act)
                "payroll" -> PayrollTab(repo, manage?.s("currency").orEmpty(), manage?.s("role") == "OWNER", version, ::act)
                else -> JobTab(repo, ov, jobs, version, ::act)
            }
        }
    }
    }
    codeShown?.let { code ->
        val clipboard = LocalClipboardManager.current
        var copied by remember { mutableStateOf(false) }
        AlertDialog(
            onDismissRequest = { codeShown = null },
            confirmButton = { AppTextButton(onClick = { codeShown = null }) { Text(stringResource(R.string.hr_ok)) } },
            dismissButton = { AppTextButton(onClick = { clipboard.setText(AnnotatedString(code)); copied = true }) { Text(stringResource(R.string.hr_invite_copy)) } },
            title = { Text(stringResource(R.string.hr_invite)) },
            text = { Text(stringResource(R.string.hr_invite_code) + "\n\n" + code + (if (copied) "\n\n" + stringResource(R.string.hr_invite_copied) else "")) },
        )
    }
    deviceKey?.let { (name, key) ->
        val clipboard = LocalClipboardManager.current
        AlertDialog(
            onDismissRequest = { },
            confirmButton = { AppTextButton(onClick = { deviceKey = null }) { Text(stringResource(R.string.hr_dev_keyDone)) } },
            dismissButton = { AppTextButton(onClick = { clipboard.setText(AnnotatedString(key)) }) { Text(stringResource(R.string.hr_dev_copy)) } },
            title = { Text(stringResource(R.string.hr_dev_keyTitle, name)) },
            text = { Column(verticalArrangement = Arrangement.spacedBy(8.dp)) { Text(stringResource(R.string.hr_dev_keyNote)); SelectionContainer { Text(key, fontWeight = FontWeight.Bold) } } },
        )
    }
}

/** What the account's role may do in the company (the server sends the list; the owner has everything). */
private val LocalHrAreas = androidx.compose.runtime.compositionLocalOf<Set<String>> { emptySet() }
@Composable private fun hrCan(area: String) = LocalHrAreas.current.contains(area)
private val HR_ROLES = listOf("EMPLOYEE", "MANAGER", "ACCOUNTANT", "SECRETARY", "ATTENDANCE_SUPERVISOR", "HR")
@Composable private fun roleName(role: String?): String = stringResource(when (role) {
    "HR" -> R.string.hr_role_HR; "MANAGER" -> R.string.hr_role_MANAGER; "ACCOUNTANT" -> R.string.hr_role_ACCOUNTANT
    "SECRETARY" -> R.string.hr_role_SECRETARY; "ATTENDANCE_SUPERVISOR" -> R.string.hr_role_ATTENDANCE_SUPERVISOR; else -> R.string.hr_role_EMPLOYEE
})

private typealias Act = (Int?, suspend () -> Result<JsonElement>, (JsonElement) -> Unit) -> Unit

/** Loads one list once per reload; shows a spinner until it arrives. */
@Composable
private fun Load(repo: com.dalilacom.app.data.repository.HrRepository, path: String, version: Int, content: @Composable (JsonElement) -> Unit) {
    var data by remember(path, version) { mutableStateOf<JsonElement?>(null) }
    LaunchedEffect(path, version) { data = repo.get(path).getOrNull() ?: JsonArray(emptyList()) }
    val d = data
    if (d == null) SkeletonList(2) else content(d)
}

@Composable private fun Box(title: String, content: @Composable () -> Unit) {
    Card(Modifier.fillMaxWidth()) { Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) { Text(title, style = MaterialTheme.typography.titleMedium); content() } }
}
@Composable private fun Field(value: String, onChange: (String) -> Unit, label: String, modifier: Modifier = Modifier.fillMaxWidth()) =
    OutlinedTextField(value = value, onValueChange = onChange, label = { Text(label) }, singleLine = true, modifier = modifier)

/* ---- pieces shared by the people and attendance tabs ---- */
private fun parseInstant(v: String?) = runCatching { java.time.Instant.parse(v!!).atZone(java.time.ZoneId.systemDefault()) }.getOrNull()
private fun hhmm(v: String?) = parseInstant(v)?.format(java.time.format.DateTimeFormatter.ofPattern("HH:mm")).orEmpty()

/** Today's state of one employee from the attendance records: in (since), out (left at), on leave, or not in yet. Key, tone, words. */
@Composable
private fun todayState(e: JsonObject, recs: List<JsonObject>): Triple<String, String, String> {
    if (e.s("employmentStatus") == "ON_LEAVE") return Triple("leave", "warn", stringResource(R.string.hr_status_ON_LEAVE))
    val today = java.time.LocalDate.now()
    val rec = recs.filter { it.o("employee")?.s("id") == e.s("id") && parseInstant(it.s("checkIn"))?.toLocalDate() == today }.maxByOrNull { it.s("checkIn").orEmpty() }
        ?: return Triple("absent", "neutral", stringResource(R.string.hr_today_absent))
    return if (rec.s("checkOut") == null) Triple("in", "ok", stringResource(R.string.hr_today_in, hhmm(rec.s("checkIn"))))
    else Triple("out", "info", stringResource(R.string.hr_today_out, hhmm(rec.s("checkOut"))))
}

private val HrGreen @Composable get() = com.dalilacom.app.ui.theme.Tone.success
private val HrAmber @Composable get() = com.dalilacom.app.ui.theme.Tone.warning
private val HrBlue @Composable get() = com.dalilacom.app.ui.theme.Tone.info

/** A coloured dot and a few words: a state, never a box that looks like a button. */
@Composable
private fun StateDot(tone: String, text: String) {
    val color = when (tone) { "ok" -> HrGreen; "warn" -> HrAmber; "info" -> HrBlue; "bad" -> MaterialTheme.colorScheme.error; else -> MaterialTheme.colorScheme.onSurfaceVariant }
    Row(verticalAlignment = Alignment.CenterVertically) {
        androidx.compose.foundation.layout.Box(Modifier.size(8.dp).clip(androidx.compose.foundation.shape.CircleShape).background(color))
        androidx.compose.foundation.layout.Spacer(Modifier.size(6.dp))
        Text(text, color = color, fontWeight = FontWeight.Bold, fontSize = 12.5.sp, maxLines = 1)
    }
}

@Composable
private fun FilterPill(text: String, on: Boolean, onClick: () -> Unit) {
    Surface(
        shape = RoundedCornerShape(50), onClick = onClick,
        color = if (on) MaterialTheme.colorScheme.onSurface else MaterialTheme.colorScheme.surface,
        border = androidx.compose.foundation.BorderStroke(1.dp, if (on) MaterialTheme.colorScheme.onSurface else MaterialTheme.colorScheme.outlineVariant),
    ) { Text(text, color = if (on) MaterialTheme.colorScheme.surface else MaterialTheme.colorScheme.onSurface, fontWeight = FontWeight.Bold, fontSize = 13.sp, modifier = Modifier.padding(horizontal = 14.dp, vertical = 7.dp)) }
}

/** The figures over the people and attendance tabs: how many, who is here today, on leave, and the monthly salaries. */
@Composable
private fun HrKpis(emps: List<JsonObject>, recs: List<JsonObject>, cur: String, showPay: Boolean, showToday: Boolean) {
    val active = emps.filter { it.s("employmentStatus") != "TERMINATED" }
    val states = active.map { todayState(it, recs).first }
    val onLeave = states.count { it == "leave" }
    val tiles = buildList {
        add(Triple(stringResource(R.string.hr_kpi_people), active.size.toString(), "net"))
        if (showToday) add(Triple(stringResource(R.string.hr_kpi_present), "${states.count { it == "in" || it == "out" }}/${active.size - onLeave}", "income"))
        add(Triple(stringResource(R.string.hr_kpi_leave), onLeave.toString(), "expense"))
        if (showPay) add(Triple(stringResource(R.string.hr_kpi_payroll), money(active.sumOf { it.n("baseSalary") ?: 0.0 }, cur), "payroll"))
    }
    // the counts sit side by side in one short row; the salaries (a longer figure) get their own row under them
    val counts = tiles.filter { it.third != "payroll" }
    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        counts.forEach { (label, value, tone) -> MetricTile(label, value, tone, Modifier.weight(1f)) }
    }
    tiles.firstOrNull { it.third == "payroll" }?.let { (label, value, tone) -> MetricTile(label, value, tone, Modifier.fillMaxWidth()) }
}

@Composable
private fun TodayCard(people: List<JsonObject>, recs: List<JsonObject>) {
    val order = mapOf("in" to 0, "out" to 1, "absent" to 2, "leave" to 3)
    val rows = people.map { it to todayState(it, recs) }.sortedBy { order[it.second.first] ?: 9 }
    Surface(shape = RoundedCornerShape(20.dp), color = MaterialTheme.colorScheme.surface, border = androidx.compose.foundation.BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant), modifier = Modifier.fillMaxWidth()) {
        Column {
            Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 12.dp), verticalAlignment = Alignment.CenterVertically) {
                Text(stringResource(R.string.hr_today_title), fontWeight = FontWeight.ExtraBold, fontSize = 17.sp, modifier = Modifier.weight(1f))
                Text(java.time.LocalDate.now().format(java.time.format.DateTimeFormatter.ofPattern("EEEE d MMMM", androidx.compose.ui.platform.LocalConfiguration.current.locales[0])), color = MaterialTheme.colorScheme.onSurfaceVariant, fontSize = 12.5.sp)
            }
            if (rows.isEmpty()) Text(stringResource(R.string.hr_people_empty), color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.padding(16.dp))
            rows.forEach { (e, st) ->
                androidx.compose.material3.HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
                Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 10.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                    PersonAvatar(fullName(e), 38)
                    Column(Modifier.weight(1f)) {
                        Text(fullName(e), fontWeight = FontWeight.Bold, maxLines = 1)
                        Text(e.s("position") ?: roleName(e.s("role")), color = MaterialTheme.colorScheme.onSurfaceVariant, fontSize = 12.sp, maxLines = 1)
                    }
                    StateDot(st.second, st.third)
                }
            }
        }
    }
}

/** The last days, grouped by day: name, in, out and hours on one line each. */
@Composable
private fun RecentTable(recs: List<JsonObject>) {
    if (recs.isEmpty()) { EmptyHint("🕒", stringResource(R.string.hr_att_empty)); return }
    val muted = MaterialTheme.colorScheme.onSurfaceVariant
    val days = recs.take(120).groupBy { parseInstant(it.s("checkIn"))?.toLocalDate() }
    Surface(shape = RoundedCornerShape(20.dp), color = MaterialTheme.colorScheme.surface, border = androidx.compose.foundation.BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant), modifier = Modifier.fillMaxWidth()) {
        Column {
            Row(Modifier.fillMaxWidth().padding(horizontal = 14.dp, vertical = 10.dp)) {
                Text(stringResource(R.string.hr_att_colName), Modifier.weight(1.6f), color = muted, fontSize = 12.sp, fontWeight = FontWeight.Bold)
                Text(stringResource(R.string.hr_att_colIn), Modifier.weight(1f), color = muted, fontSize = 12.sp, fontWeight = FontWeight.Bold)
                Text(stringResource(R.string.hr_att_colOut), Modifier.weight(1f), color = muted, fontSize = 12.sp, fontWeight = FontWeight.Bold)
                Text(stringResource(R.string.hr_att_colHours), Modifier.weight(0.8f), color = muted, fontSize = 12.sp, fontWeight = FontWeight.Bold)
            }
            days.forEach { (date, list) ->
                Text(
                    date?.format(java.time.format.DateTimeFormatter.ofPattern("EEEE d MMMM", androidx.compose.ui.platform.LocalConfiguration.current.locales[0])).orEmpty(),
                    fontWeight = FontWeight.ExtraBold, fontSize = 13.sp,
                    modifier = Modifier.fillMaxWidth().background(MaterialTheme.colorScheme.surfaceVariant.copy(alpha = 0.6f)).padding(horizontal = 14.dp, vertical = 8.dp),
                )
                list.forEachIndexed { i, r ->
                    if (i > 0) androidx.compose.material3.HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant.copy(alpha = 0.6f))
                    val inAt = parseInstant(r.s("checkIn")); val outAt = parseInstant(r.s("checkOut"))
                    val mins = if (inAt != null && outAt != null) java.time.Duration.between(inAt, outAt).toMinutes().coerceAtLeast(0) else null
                    Row(Modifier.fillMaxWidth().padding(horizontal = 14.dp, vertical = 10.dp), verticalAlignment = Alignment.CenterVertically) {
                        Text(fullName(r.o("employee")), Modifier.weight(1.6f), fontWeight = FontWeight.Bold, fontSize = 13.5.sp, maxLines = 1, overflow = androidx.compose.ui.text.style.TextOverflow.Ellipsis)
                        Text(hhmm(r.s("checkIn")), Modifier.weight(1f), fontSize = 13.5.sp)
                        if (outAt == null) androidx.compose.foundation.layout.Box(Modifier.weight(1f)) { StateDot("ok", stringResource(R.string.hr_att_open)) }
                        else Text(hhmm(r.s("checkOut")), Modifier.weight(1f), fontSize = 13.5.sp)
                        Text(mins?.let { "${it / 60}:${(it % 60).toString().padStart(2, '0')}" } ?: "—", Modifier.weight(0.8f), fontSize = 13.5.sp, color = muted)
                    }
                }
            }
        }
    }
}

/* ---- people ---- */
@Composable
private fun PeopleTab(repo: com.dalilacom.app.data.repository.HrRepository, manage: JsonObject?, version: Int, act: Act, salaryFor: String?, setSalaryFor: (String?) -> Unit, showCode: (String) -> Unit) {
    var coName by remember { mutableStateOf("") }
    if (manage == null) {
        Box(stringResource(R.string.hr_company_create)) {
            Text(stringResource(R.string.hr_company_createHint), color = MaterialTheme.colorScheme.onSurfaceVariant)
            Field(coName, { coName = it }, stringResource(R.string.hr_company_name))
            AppButton(onClick = { if (coName.trim().length >= 2) act(R.string.hr_company_done, { repo.post("hr/company", buildJsonObject { put("name", coName.trim()) }) }, {}) }) { Text(stringResource(R.string.hr_company_createBtn)) }
        }
        return
    }
    val cur = manage.s("currency").orEmpty()
    val isOwner = manage.s("role") == "OWNER"
    var newRole by remember { mutableStateOf("EMPLOYEE") }
    var first by remember { mutableStateOf("") }; var last by remember { mutableStateOf("") }; var email by remember { mutableStateOf("") }
    var position by remember { mutableStateOf("") }; var hire by remember { mutableStateOf(java.time.LocalDate.now().toString()) }; var salary by remember { mutableStateOf("") }
    var deptId by remember { mutableStateOf("") }
    var deptName by remember { mutableStateOf("") }
    var renameDept by remember { mutableStateOf<JsonObject?>(null) }
    var renameValue by remember { mutableStateOf("") }
    var deleteDeptId by remember { mutableStateOf<String?>(null) }
    var resetPhoneId by remember { mutableStateOf<String?>(null) }
    var codeFor by remember { mutableStateOf<JsonObject?>(null) }
    var codeValue by remember { mutableStateOf("") }
    var newCode by remember { mutableStateOf("") }
    var depts by remember(version) { mutableStateOf<List<JsonObject>>(emptyList()) }
    LaunchedEffect(version) { depts = repo.get("hr/departments").getOrNull().rows() }
    var addOpen by remember { mutableStateOf(false) }
    var openId by remember { mutableStateOf<String?>(null) }
    var query by remember { mutableStateOf("") }
    var deptFilter by remember { mutableStateOf<String?>(null) }
    val from = java.time.LocalDate.now().minusDays(7).toString()
    var recs by remember(version) { mutableStateOf<List<JsonObject>>(emptyList()) }
    val canAtt = hrCan("attendance")
    LaunchedEffect(version, canAtt) { if (canAtt) recs = repo.get("hr/attendance?from=$from").getOrNull().rows() }
    Load(repo, "hr/employees", version) { data ->
        val emps = data.rows()
        HrKpis(emps, recs, cur, hrCan("payroll"), canAtt)
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f)) {
                Text(manage.s("companyName").orEmpty(), fontWeight = FontWeight.ExtraBold, fontSize = 18.sp)
                Text(stringResource(R.string.hr_people_count, emps.size), color = MaterialTheme.colorScheme.onSurfaceVariant, fontSize = 12.5.sp)
            }
            if (hrCan("peopleEdit") && !addOpen) AppButton(onClick = { addOpen = true }) { Text("+ " + stringResource(R.string.hr_people_add)) }
        }
        if (hrCan("peopleEdit") && addOpen) Box(stringResource(R.string.hr_people_add)) {
            Field(first, { first = it }, stringResource(R.string.hr_f_first)); Field(last, { last = it }, stringResource(R.string.hr_f_last))
            Field(email, { email = it }, stringResource(R.string.hr_f_email)); Field(position, { position = it }, stringResource(R.string.hr_f_position))
            Field(hire, { hire = it }, stringResource(R.string.hr_f_hire)); if (hrCan("payroll")) Field(salary, { salary = it }, stringResource(R.string.hr_f_salary, cur))
            Field(newCode, { newCode = it }, stringResource(R.string.hr_f_deviceCode))
            PickList(listOf("" to stringResource(R.string.hr_dept_none)) + depts.map { (it.s("id") ?: "") to it.s("name").orEmpty() }, deptId, { deptId = it }, stringResource(R.string.hr_f_dept))
            if (isOwner) PickList(HR_ROLES.map { it to roleName(it) }, newRole, { newRole = it }, stringResource(R.string.hr_f_role))
            AppButton(onClick = {
                val cents = salary.trim().takeIf { it.isNotEmpty() }?.toDoubleOrNull()?.let { Math.round(it * 100) }
                if (first.isNotBlank() && last.isNotBlank()) act(R.string.hr_people_added, {
                    repo.post("hr/employees", buildJsonObject {
                        put("firstName", first.trim()); put("lastName", last.trim()); put("hireDate", hire)
                        if (position.isNotBlank()) put("position", position.trim()); if (email.isNotBlank()) put("email", email.trim())
                        if (cents != null) put("baseSalary", cents)
                        if (deptId.isNotBlank()) put("departmentId", deptId)
                        if (newCode.isNotBlank()) put("deviceCode", newCode.trim())
                        if (isOwner) put("role", newRole)
                    })
                }, { first = ""; last = ""; email = ""; position = ""; salary = ""; newCode = ""; addOpen = false })
            }) { Text(stringResource(R.string.hr_people_addBtn)) }
        }
        if (emps.size > 4) OutlinedTextField(value = query, onValueChange = { query = it }, placeholder = { Text(stringResource(R.string.hr_people_search)) }, singleLine = true, shape = RoundedCornerShape(14.dp), modifier = Modifier.fillMaxWidth())
        if (depts.isNotEmpty()) Row(Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            FilterPill(stringResource(R.string.hr_dept_all), deptFilter == null) { deptFilter = null }
            depts.forEach { d -> FilterPill(d.s("name").orEmpty(), deptFilter == d.s("id")) { deptFilter = d.s("id") } }
        }
        val q = query.trim().lowercase()
        val shown = emps.filter { e ->
            (deptFilter == null || e.o("department")?.s("id") == deptFilter) &&
                (q.isEmpty() || listOfNotNull(fullName(e), e.s("position"), e.o("department")?.s("name")).joinToString(" ").lowercase().contains(q))
        }
        Surface(shape = RoundedCornerShape(20.dp), border = androidx.compose.foundation.BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant), color = MaterialTheme.colorScheme.surface, modifier = Modifier.fillMaxWidth()) {
            Column {
                if (shown.isEmpty()) EmptyHint("👥", stringResource(R.string.hr_people_empty))
                shown.forEachIndexed { i, e ->
                    if (i > 0) androidx.compose.material3.HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
                    val id = e.s("id").orEmpty()
                    val name = fullName(e)
                    val st = e.s("employmentStatus").orEmpty()
                    val open = openId == id
                    val today = if (canAtt && st != "TERMINATED") todayState(e, recs) else null
                    Column(Modifier.fillMaxWidth().background(if (open) MaterialTheme.colorScheme.surfaceVariant.copy(alpha = 0.45f) else androidx.compose.ui.graphics.Color.Transparent)) {
                        Row(
                            Modifier.fillMaxWidth().clickable { openId = if (open) null else id; if (open && salaryFor == id) setSalaryFor(null) }.padding(horizontal = 14.dp, vertical = 12.dp),
                            verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp),
                        ) {
                            PersonAvatar(name, 42)
                            Column(Modifier.weight(1f)) {
                                Text(name, fontWeight = FontWeight.ExtraBold, maxLines = 1, overflow = androidx.compose.ui.text.style.TextOverflow.Ellipsis)
                                Text(listOfNotNull(e.s("position") ?: roleName(e.s("role")), e.o("department")?.s("name")).joinToString(" · "), color = MaterialTheme.colorScheme.onSurfaceVariant, fontSize = 12.5.sp, maxLines = 1, overflow = androidx.compose.ui.text.style.TextOverflow.Ellipsis)
                            }
                            Column(horizontalAlignment = Alignment.End, verticalArrangement = Arrangement.spacedBy(3.dp)) {
                                if (today != null) StateDot(today.second, today.third)
                                else StateDot(if (st == "ACTIVE") "ok" else if (st == "ON_LEAVE") "warn" else "bad", stringResource(when (st) { "ON_LEAVE" -> R.string.hr_status_ON_LEAVE; "TERMINATED" -> R.string.hr_status_TERMINATED; else -> R.string.hr_status_ACTIVE }))
                                if (hrCan("payroll")) e.n("baseSalary")?.let { Text(money(it, cur), fontWeight = FontWeight.ExtraBold, fontSize = 13.sp) }
                            }
                            com.dalilacom.app.ui.common.FoldArrow(open)
                        }
                        androidx.compose.animation.AnimatedVisibility(open) {
                            Column(Modifier.fillMaxWidth().padding(start = 14.dp, end = 14.dp, bottom = 14.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                                val facts = listOfNotNull(
                                    stringResource(R.string.hr_f_hire) to day(e.s("hireDate")),
                                    if (isOwner && st != "TERMINATED") null else stringResource(R.string.hr_f_role) to roleName(e.s("role")),
                                    e.o("department")?.s("name")?.let { stringResource(R.string.hr_f_dept) to it },
                                    e.s("email")?.let { stringResource(R.string.hr_f_email) to it },
                                    e.s("deviceCode")?.let { stringResource(R.string.hr_f_deviceCode) to it },
                                    stringResource(R.string.hr_f_account) to stringResource(if (e.s("userId") != null) R.string.hr_linked else R.string.hr_notLinked),
                                )
                                facts.chunked(2).forEach { pair ->
                                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                                        pair.forEach { (k, v) ->
                                            Column(Modifier.weight(1f)) {
                                                Text(k, fontSize = 11.5.sp, fontWeight = FontWeight.Bold, color = MaterialTheme.colorScheme.onSurfaceVariant)
                                                Text(v, fontSize = 14.sp, fontWeight = FontWeight.SemiBold)
                                            }
                                        }
                                        if (pair.size == 1) androidx.compose.foundation.layout.Spacer(Modifier.weight(1f))
                                    }
                                }
                                com.dalilacom.app.ui.common.ButtonFlow(Modifier.fillMaxWidth()) {
                                    if (hrCan("payroll")) AppOutlinedButton(onClick = { setSalaryFor(if (salaryFor == id) null else id) }) { Text(stringResource(R.string.hr_sal_open)) }
                                    if (hrCan("peopleEdit")) AppOutlinedButton(onClick = { codeFor = e; codeValue = e.s("deviceCode").orEmpty() }) { Text(stringResource(R.string.hr_dev_setCode)) }
                                    val tracked = (e["tracksLocation"] as? JsonPrimitive)?.booleanOrNull == true
                                    if (hrCan("peopleEdit")) AppOutlinedButton(onClick = { act(if (tracked) R.string.hr_trk_offDone else R.string.hr_trk_onDone, { repo.patch("hr/employees/$id", buildJsonObject { put("tracksLocation", !tracked) }) }, {}) }) { Text(stringResource(if (tracked) R.string.hr_trk_turnOff else R.string.hr_trk_turnOn)) }
                                    if (hrCan("peopleEdit") && e.s("userId") != null && st != "TERMINATED") AppOutlinedButton(onClick = { resetPhoneId = id }) { Text(stringResource(R.string.hr_lock_reset)) }
                                    if (hrCan("peopleEdit") && e.s("userId") == null && st != "TERMINATED") AppButton(onClick = {
                                        act(null, { repo.post("hr/employees/$id/invite") }) { r ->
                                            val o = r as? JsonObject
                                            if ((o?.get("emailed") as? JsonPrimitive)?.booleanOrNull != true) o?.s("code")?.let(showCode)
                                        }
                                    }) { Text(stringResource(R.string.hr_invite)) }
                                }
                                if (isOwner && st != "TERMINATED") PickList(HR_ROLES.map { it to roleName(it) }, e.s("role") ?: "EMPLOYEE", { r -> if (r != e.s("role")) act(R.string.hr_roleDone, { repo.patch("hr/employees/$id", buildJsonObject { put("role", r) }) }, {}) }, stringResource(R.string.hr_f_role))
                                if (salaryFor == id) SalaryBox(repo, e, cur, version, act) { setSalaryFor(null) }
                            }
                        }
                    }
                }
            }
        }
    }
    Surface(shape = RoundedCornerShape(20.dp), color = MaterialTheme.colorScheme.surface, border = androidx.compose.foundation.BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant), modifier = Modifier.fillMaxWidth()) {
        Column(Modifier.padding(horizontal = 14.dp, vertical = 10.dp)) {
            FoldSection(stringResource(R.string.hr_dept_title) + " (" + depts.size + ")") {
                if (depts.isEmpty()) Text(stringResource(R.string.hr_dept_empty), color = MaterialTheme.colorScheme.onSurfaceVariant)
                depts.forEach { d ->
                    Row(Modifier.fillMaxWidth().padding(vertical = 4.dp), horizontalArrangement = Arrangement.spacedBy(10.dp), verticalAlignment = Alignment.CenterVertically) {
                        androidx.compose.foundation.layout.Box(Modifier.size(10.dp).clip(androidx.compose.foundation.shape.CircleShape).background(MaterialTheme.colorScheme.primary))
                        Column(Modifier.weight(1f)) {
                            Text(d.s("name").orEmpty(), fontWeight = FontWeight.Bold)
                            Text(stringResource(R.string.hr_dept_count, d.o("_count")?.n("employees")?.toInt() ?: 0), color = MaterialTheme.colorScheme.onSurfaceVariant, fontSize = 12.sp)
                        }
                        if (hrCan("peopleEdit")) AppTextButton(onClick = { renameDept = d; renameValue = d.s("name").orEmpty() }) { Text(stringResource(R.string.hr_dept_rename)) }
                        if (hrCan("peopleEdit")) AppTextButton(onClick = { deleteDeptId = d.s("id") }) { Text(stringResource(R.string.accounting_delete), color = MaterialTheme.colorScheme.error) }
                    }
                }
                if (hrCan("peopleEdit")) Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Field(deptName, { deptName = it }, stringResource(R.string.hr_dept_name), Modifier.weight(1f))
                    AppOutlinedButton(onClick = { if (deptName.isNotBlank()) act(R.string.hr_dept_added, { repo.post("hr/departments", buildJsonObject { put("name", deptName.trim()) }) }, { deptName = "" }) }) { Text(stringResource(R.string.hr_dept_add)) }
                }
            }
        }
    }
    renameDept?.let { d ->
        AlertDialog(
            onDismissRequest = { renameDept = null },
            title = { Text(stringResource(R.string.hr_dept_rename)) },
            text = { Field(renameValue, { renameValue = it }, stringResource(R.string.hr_dept_name)) },
            confirmButton = { AppTextButton(onClick = { renameDept = null; if (renameValue.isNotBlank()) act(R.string.hr_dept_renamed, { repo.patch("hr/departments/${d.s("id")}", buildJsonObject { put("name", renameValue.trim()) }) }, {}) }) { Text(stringResource(R.string.hr_sal_saveBase)) } },
            dismissButton = { AppTextButton(onClick = { renameDept = null }) { Text(stringResource(R.string.account_cancel)) } },
        )
    }
    codeFor?.let { e ->
        AlertDialog(
            onDismissRequest = { codeFor = null },
            title = { Text(stringResource(R.string.hr_dev_setCode)) },
            text = { Field(codeValue, { codeValue = it }, stringResource(R.string.hr_dev_codePrompt)) },
            confirmButton = { AppTextButton(onClick = { codeFor = null; act(R.string.hr_dev_codeSaved, { repo.patch("hr/employees/${e.s("id")}", buildJsonObject { if (codeValue.isBlank()) put("deviceCode", JsonNull) else put("deviceCode", codeValue.trim()) }) }, {}) }) { Text(stringResource(R.string.hr_sal_saveBase)) } },
            dismissButton = { AppTextButton(onClick = { codeFor = null }) { Text(stringResource(R.string.account_cancel)) } },
        )
    }
    resetPhoneId?.let { id ->
        AlertDialog(
            onDismissRequest = { resetPhoneId = null },
            title = { Text(stringResource(R.string.hr_lock_resetConfirm)) },
            confirmButton = { AppTextButton(onClick = { resetPhoneId = null; act(R.string.hr_lock_resetDone, { repo.delete("hr/employees/$id/device") }, {}) }) { Text(stringResource(R.string.hr_lock_reset)) } },
            dismissButton = { AppTextButton(onClick = { resetPhoneId = null }) { Text(stringResource(R.string.account_cancel)) } },
        )
    }
    deleteDeptId?.let { id ->
        AlertDialog(
            onDismissRequest = { deleteDeptId = null },
            title = { Text(stringResource(R.string.hr_dept_confirmDelete)) },
            confirmButton = { AppTextButton(onClick = { deleteDeptId = null; act(R.string.hr_dept_deleted, { repo.delete("hr/departments/$id") }, {}) }) { Text(stringResource(R.string.accounting_delete), color = MaterialTheme.colorScheme.error) } },
            dismissButton = { AppTextButton(onClick = { deleteDeptId = null }) { Text(stringResource(R.string.account_cancel)) } },
        )
    }

}

/* ---- attendance: fingerprint / card readers, a file of punches, the latest records ---- */
@Composable
private fun kindLabel(k: String?): String = stringResource(when (k) { "CARD" -> R.string.hr_dev_kind_CARD; "FACE" -> R.string.hr_dev_kind_FACE; "OTHER" -> R.string.hr_dev_kind_OTHER; else -> R.string.hr_dev_kind_FINGERPRINT })

@Composable
private fun sourceLabel(k: String?): String = stringResource(when (k) { "MOBILE" -> R.string.hr_att_src_MOBILE; "MOBILE_OFFLINE" -> R.string.hr_att_src_MOBILE_OFFLINE; "MANUAL" -> R.string.hr_att_src_MANUAL; "DEVICE" -> R.string.hr_att_src_DEVICE; "IMPORT" -> R.string.hr_att_src_IMPORT; else -> R.string.hr_att_src_WEB })

private fun localTime(v: String?): String = runCatching {
    java.time.Instant.parse(v!!).atZone(java.time.ZoneId.systemDefault()).format(java.time.format.DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm"))
}.getOrDefault(v.orEmpty())

@OptIn(androidx.compose.foundation.layout.ExperimentalLayoutApi::class)
@Composable
private fun AttendanceTab(repo: com.dalilacom.app.data.repository.HrRepository, version: Int, act: Act, showKey: (Pair<String, String>) -> Unit, setNote: (String) -> Unit) {
    val context = androidx.compose.ui.platform.LocalContext.current
    var devName by remember { mutableStateOf("") }
    var kind by remember { mutableStateOf("FINGERPRINT") }
    var csv by remember { mutableStateOf("") }
    var rotateId by remember { mutableStateOf<String?>(null) }
    var deleteId by remember { mutableStateOf<String?>(null) }
    val picker = rememberLauncherForActivityResult(ActivityResultContracts.GetContent()) { uri ->
        if (uri != null) csv = runCatching { context.contentResolver.openInputStream(uri)?.bufferedReader()?.use { it.readText() } }.getOrNull().orEmpty()
    }
    val from = java.time.LocalDate.now().minusDays(7).toString()
    // today first: where everyone is now; then the last days as a table; the settings fold away at the end
    var emps by remember(version) { mutableStateOf<List<JsonObject>?>(null) }
    LaunchedEffect(version) { emps = repo.get("hr/employees").getOrNull().rows() }
    Load(repo, "hr/attendance?from=$from", version) { data ->
        val recs = data.rows()
        val people = emps.orEmpty().filter { it.s("employmentStatus") != "TERMINATED" }
        HrKpis(people, recs, "", false, true)
        TodayCard(people, recs)
        Text(stringResource(R.string.hr_att_recent), fontWeight = FontWeight.ExtraBold, fontSize = 17.sp, modifier = Modifier.padding(top = 6.dp))
        RecentTable(recs)
    }
    Surface(shape = RoundedCornerShape(20.dp), color = MaterialTheme.colorScheme.surface, border = androidx.compose.foundation.BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant), modifier = Modifier.fillMaxWidth()) {
        Column(Modifier.padding(horizontal = 14.dp, vertical = 10.dp)) {
            FoldSection(stringResource(R.string.hr_att_settings)) {
                Column(verticalArrangement = Arrangement.spacedBy(12.dp), modifier = Modifier.padding(top = 8.dp)) {
                ShopCodeBox(repo, version, act)
                if (hrCan("devices")) PhoneLockBox(repo, version, act)
                if (hrCan("tracking")) LocationsBox(repo, version)
                Box(stringResource(R.string.hr_dev_title)) {
                    Text(stringResource(R.string.hr_dev_intro), color = MaterialTheme.colorScheme.onSurfaceVariant)
                    Load(repo, "hr/devices", version) { data ->
                        val devs = data.rows()
                        if (devs.isEmpty()) EmptyHint("🖐️", stringResource(R.string.hr_dev_empty))
                        devs.forEach { d ->
                            val active = (d["active"] as? JsonPrimitive)?.booleanOrNull != false
                            Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(20.dp)).background(MaterialTheme.colorScheme.surfaceVariant.copy(alpha = 0.5f)).padding(12.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                                Text(d.s("name").orEmpty(), fontWeight = FontWeight.ExtraBold)
                                Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                    StatusChip(kindLabel(d.s("kind")))
                                    StatusChip(stringResource(if (active) R.string.hr_dev_on else R.string.hr_dev_off), if (active) "ok" else "warn")
                                    StatusChip("…" + d.s("keyHint").orEmpty(), "info")
                                }
                                Text("${stringResource(R.string.hr_dev_lastSeen)}: ${d.s("lastSeenAt")?.let { localTime(it) } ?: stringResource(R.string.hr_dev_never)}", fontSize = 12.5.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                                com.dalilacom.app.ui.common.ButtonFlow(Modifier.fillMaxWidth()) {
                                    AppOutlinedButton(shape = RoundedCornerShape(12.dp), onClick = { act(R.string.hr_dev_saved, { repo.patch("hr/devices/${d.s("id")}", buildJsonObject { put("active", !active) }) }, {}) }) { Text(stringResource(if (active) R.string.hr_dev_switchOff else R.string.hr_dev_switchOn)) }
                                    AppOutlinedButton(shape = RoundedCornerShape(12.dp), onClick = { rotateId = d.s("id") }) { Text(stringResource(R.string.hr_dev_rotate)) }
                                    AppTextButton(onClick = { deleteId = d.s("id") }) { Text(stringResource(R.string.accounting_delete), color = MaterialTheme.colorScheme.error) }
                                }
                            }
                        }
                    }
                    Field(devName, { devName = it }, stringResource(R.string.hr_dev_name))
                    PickList(listOf("FINGERPRINT", "CARD", "FACE", "OTHER").map { it to kindLabel(it) }, kind, { kind = it }, stringResource(R.string.hr_dev_kind))
                    AppButton(onClick = {
                        if (devName.isNotBlank()) act(R.string.hr_dev_added, { repo.post("hr/devices", buildJsonObject { put("name", devName.trim()); put("kind", kind) }) }) { r ->
                            (r as? JsonObject)?.let { showKey(it.s("name").orEmpty() to it.s("key").orEmpty()) }
                            devName = ""
                        }
                    }) { Text(stringResource(R.string.hr_dev_add)) }
                }
                Box(stringResource(R.string.hr_imp_title)) {
                    Text(stringResource(R.string.hr_imp_hint), color = MaterialTheme.colorScheme.onSurfaceVariant)
                    AppOutlinedButton(shape = RoundedCornerShape(12.dp), onClick = { picker.launch("*/*") }) { Text(stringResource(R.string.hr_imp_pick)) }
                    OutlinedTextField(value = csv, onValueChange = { csv = it }, label = { Text(stringResource(R.string.hr_imp_paste)) }, minLines = 4, maxLines = 8, modifier = Modifier.fillMaxWidth())
                    AppButton(onClick = {
                        val lines = csv.lines().filter { it.isNotBlank() }
                        if (lines.isNotEmpty()) act(null, {
                            var ok = 0; var dup = 0; var bad = 0; var failure: Throwable? = null
                            for (chunk in lines.chunked(1500)) {
                                repo.post("hr/attendance/import", buildJsonObject { put("csv", chunk.joinToString("\n")) }).fold({ d ->
                                    val o = d as? JsonObject; val sm = o?.o("summary")
                                    val done = (sm?.n("CHECKED_IN") ?: 0.0) + (sm?.n("CHECKED_OUT") ?: 0.0); val rep = sm?.n("DUPLICATE") ?: 0.0
                                    ok += done.toInt(); dup += rep.toInt(); bad += ((o?.n("lines") ?: 0.0) - done - rep + (o?.n("skipped") ?: 0.0)).toInt()
                                }, { failure = it })
                                if (failure != null) break
                            }
                            val f = failure
                            if (f != null) Result.failure(f) else Result.success(buildJsonObject { put("ok", ok); put("dup", dup); put("bad", bad) })
                        }) { r ->
                            val o = r as? JsonObject
                            setNote(context.getString(R.string.hr_imp_result, (o?.n("ok") ?: 0.0).toInt(), (o?.n("dup") ?: 0.0).toInt(), (o?.n("bad") ?: 0.0).toInt()))
                            csv = ""
                        }
                    }) { Text(stringResource(R.string.hr_imp_run)) }
                }
                }
            }
        }
    }
    rotateId?.let { id ->
        AlertDialog(
            onDismissRequest = { rotateId = null },
            title = { Text(stringResource(R.string.hr_dev_rotateConfirm)) },
            confirmButton = { AppTextButton(onClick = { rotateId = null; act(R.string.hr_dev_saved, { repo.patch("hr/devices/$id", buildJsonObject { put("rotateKey", true) }) }) { r -> (r as? JsonObject)?.let { showKey(it.s("name").orEmpty() to it.s("key").orEmpty()) } } }) { Text(stringResource(R.string.hr_dev_rotate)) } },
            dismissButton = { AppTextButton(onClick = { rotateId = null }) { Text(stringResource(R.string.account_cancel)) } },
        )
    }
    deleteId?.let { id ->
        AlertDialog(
            onDismissRequest = { deleteId = null },
            title = { Text(stringResource(R.string.hr_dev_deleteConfirm)) },
            confirmButton = { AppTextButton(onClick = { deleteId = null; act(R.string.hr_dev_deleted, { repo.delete("hr/devices/$id") }, {}) }) { Text(stringResource(R.string.accounting_delete), color = MaterialTheme.colorScheme.error) } },
            dismissButton = { AppTextButton(onClick = { deleteId = null }) { Text(stringResource(R.string.account_cancel)) } },
        )
    }
}

/* ---- leave ---- */
/** A plain white card with a thin border, the look shared by the HR lists. */
@Composable
private fun HrPanel(content: @Composable androidx.compose.foundation.layout.ColumnScope.() -> Unit) {
    Surface(shape = RoundedCornerShape(20.dp), color = MaterialTheme.colorScheme.surface, border = androidx.compose.foundation.BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant), modifier = Modifier.fillMaxWidth()) {
        Column(content = content)
    }
}

/** A section title with an optional count beside it. */
@Composable
private fun HrTitle(text: String, count: Int? = null) {
    Row(Modifier.fillMaxWidth().padding(top = 6.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        Text(text, fontWeight = FontWeight.ExtraBold, fontSize = 17.sp)
        if (count != null && count > 0) Text(count.toString(), color = MaterialTheme.colorScheme.onSurfaceVariant, fontWeight = FontWeight.Bold, fontSize = 14.sp)
    }
}

/** Figures as small label-over-value cells, two per row: lighter than tall tiles inside a card. */
@Composable
private fun FigGrid(cells: List<Pair<String, String>>) {
    cells.chunked(2).forEach { row ->
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            row.forEach { (label, value) ->
                Column(Modifier.weight(1f).clip(RoundedCornerShape(14.dp)).background(MaterialTheme.colorScheme.surfaceVariant.copy(alpha = 0.45f)).padding(horizontal = 12.dp, vertical = 8.dp)) {
                    Text(label, color = MaterialTheme.colorScheme.onSurfaceVariant, fontSize = 12.sp, maxLines = 1)
                    Text(value, fontWeight = FontWeight.ExtraBold, fontSize = 15.sp, maxLines = 1)
                }
            }
            if (row.size == 1) androidx.compose.foundation.layout.Spacer(Modifier.weight(1f))
        }
    }
}

/** Approve / reject under a request. */
@Composable
private fun DecideRow(onApprove: () -> Unit, onReject: () -> Unit) {
    Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.padding(top = 4.dp)) {
        AppButton(shape = RoundedCornerShape(12.dp), onClick = onApprove) { Text(stringResource(R.string.hr_approve)) }
        AppOutlinedButton(shape = RoundedCornerShape(12.dp), onClick = onReject) { Text(stringResource(R.string.hr_reject)) }
    }
}

/* ---- leave: requests waiting for a decision, then the leave types as lines with an inline add ---- */
@Composable
private fun LeaveTab(repo: com.dalilacom.app.data.repository.HrRepository, version: Int, act: Act) {
    var typeName by remember { mutableStateOf("") }; var typeDays by remember { mutableStateOf("14") }
    val muted = MaterialTheme.colorScheme.onSurfaceVariant
    Load(repo, "hr/leave-requests", version) { data ->
        val open = data.rows().filter { it.s("status") == "PENDING_MANAGER" || it.s("status") == "PENDING_HR" }
        HrTitle(stringResource(R.string.hr_leave_pending), open.size)
        if (open.isEmpty()) EmptyHint("🏖️", stringResource(R.string.hr_leave_none))
        else HrPanel {
            open.forEachIndexed { i, r ->
                if (i > 0) androidx.compose.material3.HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
                val emp = fullName(r.o("employee"))
                val nDays = runCatching { java.time.temporal.ChronoUnit.DAYS.between(java.time.LocalDate.parse(day(r.s("startDate"))), java.time.LocalDate.parse(day(r.s("endDate")))) + 1 }.getOrDefault(1L).toInt()
                Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 12.dp), horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.Top) {
                    PersonAvatar(emp, 38)
                    Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(3.dp)) {
                        Text(emp, fontWeight = FontWeight.Bold, maxLines = 1)
                        Text(r.o("leaveType")?.s("name").orEmpty(), color = muted, fontSize = 12.5.sp, maxLines = 1)
                        Text("${day(r.s("startDate"))} → ${day(r.s("endDate"))}", color = muted, fontSize = 12.5.sp, maxLines = 1)
                        r.s("reason")?.takeIf { it.isNotBlank() }?.let { Text(it, fontSize = 13.sp) }
                        Row(horizontalArrangement = Arrangement.spacedBy(14.dp)) {
                            StateDot("info", stringResource(R.string.hr_leave_days, nDays))
                            StateDot("warn", stringResource(if (r.s("status") == "PENDING_HR") R.string.hr_leave_waitHr else R.string.hr_leave_waitManager))
                        }
                        if (hrCan("leaveEdit")) DecideRow(
                            { act(R.string.hr_decided, { repo.post("hr/leave-requests/${r.s("id")}/decision", buildJsonObject { put("decision", "APPROVE") }) }, {}) },
                            { act(R.string.hr_decided, { repo.post("hr/leave-requests/${r.s("id")}/decision", buildJsonObject { put("decision", "REJECT") }) }, {}) },
                        )
                    }
                }
            }
        }
    }
    if (hrCan("leaveEdit")) Load(repo, "hr/leave-types", version) { data ->
        val types = data.rows()
        HrTitle(stringResource(R.string.hr_leave_types), types.size)
        HrPanel {
            if (types.isEmpty()) Text(stringResource(R.string.hr_leave_noTypes), color = muted, modifier = Modifier.padding(16.dp))
            types.forEach { x ->
                Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 12.dp), verticalAlignment = Alignment.CenterVertically) {
                    androidx.compose.foundation.layout.Box(Modifier.size(10.dp).clip(androidx.compose.foundation.shape.CircleShape).background(MaterialTheme.colorScheme.primary))
                    androidx.compose.foundation.layout.Spacer(Modifier.size(10.dp))
                    Text(x.s("name").orEmpty(), fontWeight = FontWeight.Bold, modifier = Modifier.weight(1f), maxLines = 1)
                    Text(stringResource(R.string.hr_leave_days, (x.n("defaultBalance") ?: 0.0).toInt()), color = muted, fontSize = 13.sp)
                }
                androidx.compose.material3.HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
            }
            Row(Modifier.fillMaxWidth().padding(12.dp), horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                Field(typeName, { typeName = it }, stringResource(R.string.hr_leave_typeName), Modifier.weight(1f))
                Field(typeDays, { typeDays = it.filter(Char::isDigit).take(3) }, stringResource(R.string.hr_leave_typeDays), Modifier.width(140.dp))
            }
            AppButton(shape = RoundedCornerShape(12.dp), modifier = Modifier.padding(start = 12.dp, end = 12.dp, bottom = 12.dp), onClick = {
                val d = typeDays.toIntOrNull()
                if (typeName.isNotBlank() && d != null && d >= 0) act(R.string.hr_leave_typeAdded, { repo.post("hr/leave-types", buildJsonObject { put("name", typeName.trim()); put("defaultBalance", d); put("isPaid", true) }) }, { typeName = "" })
            }) { Text(stringResource(R.string.hr_leave_addType)) }
        }
    }
}

/* ---- payroll: paying a run books an expense in this owner's accounting ---- */
@Composable
private fun PayrollTab(repo: com.dalilacom.app.data.repository.HrRepository, cur: String, owner: Boolean, version: Int, act: Act) {
    val month = remember { java.time.YearMonth.now() }
    var from by remember { mutableStateOf(month.atDay(1).toString()) }; var to by remember { mutableStateOf(month.atEndOfMonth().toString()) }
    var revertId by remember { mutableStateOf<String?>(null) }
    val muted = MaterialTheme.colorScheme.onSurfaceVariant
    Load(repo, "hr/payroll-runs", version) { data ->
        val runs = data.rows()
        HrTitle(stringResource(R.string.hr_pay_runs))
        // the two explanations as one quiet note, not two paragraphs
        Text(
            stringResource(R.string.hr_pay_note) + " " + stringResource(R.string.hr_pay_attNote),
            color = muted, fontSize = 13.sp, lineHeight = 20.sp,
            modifier = Modifier.fillMaxWidth().clip(RoundedCornerShape(14.dp)).background(MaterialTheme.colorScheme.surfaceVariant.copy(alpha = 0.45f)).padding(12.dp),
        )
        val paidCost = runs.filter { it.s("status") == "PAID" }.sumOf { it.o("totals")?.n("cost") ?: 0.0 }
        if (paidCost > 0) MetricTile(stringResource(R.string.hr_pay_paidTotalLabel), money(paidCost, cur), "payroll", Modifier.fillMaxWidth())
        if (owner) com.dalilacom.app.ui.common.UnifiedSummaryCard(repo, "hr/unified-summary", version)
        if (runs.isEmpty()) EmptyHint("💵", stringResource(R.string.hr_pay_none))
        val steps = listOf(stringResource(R.string.hr_run_DRAFT), stringResource(R.string.hr_run_PROCESSED), stringResource(R.string.hr_run_PAID))
        runs.forEach { r ->
            val id = r.s("id").orEmpty(); val st = r.s("status").orEmpty()
            val reached = if (st == "PAID") 2 else if (st == "PROCESSED") 1 else 0
            HrPanel {
                Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                        Text("${day(r.s("periodStart"))} → ${day(r.s("periodEnd"))}", fontWeight = FontWeight.ExtraBold, modifier = Modifier.weight(1f), maxLines = 1)
                        StateDot(if (st == "PAID") "ok" else if (st == "PROCESSED") "info" else "neutral", steps[reached])
                    }
                    StepBar(steps, reached)
                    r.o("totals")?.takeIf { st != "DRAFT" }?.let { tt ->
                        FigGrid(listOf(
                            stringResource(R.string.hr_pay_gross) to money(tt.n("grossPay"), cur),
                            stringResource(R.string.hr_pay_deductions) to money(tt.n("totalDeductions"), cur),
                            stringResource(R.string.hr_pay_net) to money(tt.n("netPay"), cur),
                            stringResource(R.string.hr_pay_cost) to money(tt.n("cost"), cur),
                        ))
                    }
                    when {
                        st == "DRAFT" -> AppButton(shape = RoundedCornerShape(14.dp), modifier = Modifier.fillMaxWidth(), onClick = { act(R.string.hr_pay_processed, { repo.post("hr/payroll-runs/$id/process") }, {}) }) { Text(stringResource(R.string.hr_pay_process), fontWeight = FontWeight.ExtraBold) }
                        st == "PROCESSED" -> AppButton(shape = RoundedCornerShape(14.dp), modifier = Modifier.fillMaxWidth(), onClick = { act(R.string.hr_pay_paidDone, { repo.post("hr/payroll-runs/$id/mark-paid") }, {}) }) { Text(stringResource(R.string.hr_pay_markPaid), fontWeight = FontWeight.ExtraBold) }
                        owner -> AppOutlinedButton(shape = RoundedCornerShape(14.dp), modifier = Modifier.fillMaxWidth(), onClick = { revertId = id }) { Text(stringResource(R.string.hr_pay_revert)) }
                    }
                }
            }
        }
        // a new run: the dates start on this month, so most owners only press the button
        HrPanel {
            Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Text(stringResource(R.string.hr_pay_create), fontWeight = FontWeight.ExtraBold, fontSize = 15.sp)
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Field(from, { from = it }, stringResource(R.string.hr_pay_from), Modifier.weight(1f))
                    Field(to, { to = it }, stringResource(R.string.hr_pay_to), Modifier.weight(1f))
                }
                AppButton(shape = RoundedCornerShape(14.dp), modifier = Modifier.fillMaxWidth(), onClick = { if (from.isNotBlank() && to.isNotBlank()) act(R.string.hr_pay_created, { repo.post("hr/payroll-runs", buildJsonObject { put("periodStart", from.trim()); put("periodEnd", to.trim()) }) }, {}) }) { Text(stringResource(R.string.hr_pay_create), fontWeight = FontWeight.ExtraBold) }
            }
        }
    }
    Load(repo, "hr/advances", version) { data ->
        val pending = data.rows().filter { it.s("status") == "PENDING_MANAGER" || it.s("status") == "PENDING_HR" }
        if (pending.isNotEmpty()) {
            HrTitle(stringResource(R.string.hr_adv_pending), pending.size)
            HrPanel {
                pending.forEachIndexed { i, a ->
                    if (i > 0) androidx.compose.material3.HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
                    val emp = fullName(a.o("employee"))
                    Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 12.dp), horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.Top) {
                        PersonAvatar(emp, 38)
                        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(3.dp)) {
                            Row(verticalAlignment = Alignment.CenterVertically) {
                                Text(emp, fontWeight = FontWeight.Bold, maxLines = 1, modifier = Modifier.weight(1f))
                                Text(money(a.n("amount"), cur), fontWeight = FontWeight.ExtraBold)
                            }
                            Text(stringResource(R.string.hr_adv_installments, (a.n("installmentsCount") ?: 0.0).toInt()), color = muted, fontSize = 12.5.sp)
                            DecideRow(
                                { act(R.string.hr_decided, { repo.post("hr/advances/${a.s("id")}/decision", buildJsonObject { put("decision", "APPROVE") }) }, {}) },
                                { act(R.string.hr_decided, { repo.post("hr/advances/${a.s("id")}/decision", buildJsonObject { put("decision", "REJECT") }) }, {}) },
                            )
                        }
                    }
                }
            }
        }
    }
    revertId?.let { id ->
        AlertDialog(
            onDismissRequest = { revertId = null },
            confirmButton = { AppTextButton(onClick = { revertId = null; act(R.string.hr_pay_reverted, { repo.post("hr/payroll-runs/$id/revert-paid") }, {}) }) { Text(stringResource(R.string.hr_pay_revert)) } },
            dismissButton = { AppTextButton(onClick = { revertId = null }) { Text(stringResource(R.string.hr_cancel)) } },
            text = { Text(stringResource(R.string.hr_pay_revertAsk)) },
        )
    }
}

/* ---- my job: only for an account linked to an employee record, or holding an invitation ---- */
@Composable
private fun JobTab(repo: com.dalilacom.app.data.repository.HrRepository, ov: JsonObject, jobs: List<JsonObject>, version: Int, act: Act) {
    var code by remember { mutableStateOf("") }
    if ((ov.n("invitations") ?: 0.0) > 0) Load(repo, "hr/me/invitations", version) { data ->
        Box(stringResource(R.string.hr_job_invites)) {
            data.rows().forEach { i ->
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                    Text("${i.s("companyName").orEmpty()} ${i.s("position").orEmpty()}")
                    AppButton(onClick = { act(R.string.hr_job_accepted, { repo.post("hr/me/invitations/${i.s("id")}/accept") }, {}) }) { Text(stringResource(R.string.hr_job_accept)) }
                }
            }
        }
    }
    if (jobs.isEmpty()) {
        Box(stringResource(R.string.hr_job_haveCode)) {
            Field(code, { code = it }, stringResource(R.string.hr_job_haveCode))
            AppButton(onClick = { if (code.trim().length >= 10) act(R.string.hr_job_accepted, { repo.post("hr/me/accept", buildJsonObject { put("code", code.trim()) }) }, {}) }) { Text(stringResource(R.string.hr_job_accept)) }
        }
        return
    }
    val job = jobs.first(); val cur = job.s("currency").orEmpty()
    // when the owner turned the shop code on, check-in/out asks for the code read from the screen at the shop
    var punch by remember { mutableStateOf<String?>(null) }
    var codeNeeded by remember { mutableStateOf(false) }
    var tracks by remember { mutableStateOf(false) }
    LaunchedEffect(version) {
        val me = repo.get("hr/me").getOrNull() as? JsonObject
        codeNeeded = (me?.get("attendanceCodeRequired") as? JsonPrimitive)?.booleanOrNull == true
        tracks = ((me?.get("employee") as? JsonObject)?.get("tracksLocation") as? JsonPrimitive)?.booleanOrNull == true
    }
    punch?.let { p ->
        PunchCodeDialog(onDismiss = { punch = null }) { c ->
            punch = null
            act(if (p == "check-in") R.string.hr_job_inDone else R.string.hr_job_outDone, { repo.post("hr/me/$p", buildJsonObject { put("code", c); put("at", java.time.Instant.now().toString()) }) }, {})
        }
    }
    Load(repo, "hr/me/attendance", version) { data ->
        val open = data.rows().firstOrNull { it["checkOut"] == null || it["checkOut"] is kotlinx.serialization.json.JsonNull }
        // a press still waiting for a connection decides which button shows, before the server knows about it
        val queued by com.dalilacom.app.data.network.OfflineStore.lastPunch.collectAsState()
        val isIn = when (queued) { "check-in" -> true; "check-out" -> false; else -> open != null }
        TrackingStarter(tracks, isIn)
        Box(job.s("companyName").orEmpty()) {
            Text(job.s("position").orEmpty(), color = MaterialTheme.colorScheme.onSurfaceVariant)
            com.dalilacom.app.ui.common.PendingSyncBanner()
            if (isIn) {
                if (queued == "check-in") Text(stringResource(R.string.hr_job_inPending)) else Text(stringResource(R.string.hr_job_in, open?.s("checkIn").orEmpty().drop(11).take(5)))
                AppButton(onClick = { if (codeNeeded) punch = "check-out" else act(R.string.hr_job_outDone, { repo.post("hr/me/check-out", buildJsonObject { put("at", java.time.Instant.now().toString()) }) }, {}) }) { Text(stringResource(R.string.hr_job_out)) }
            } else AppButton(onClick = { if (codeNeeded) punch = "check-in" else act(R.string.hr_job_inDone, { repo.post("hr/me/check-in", buildJsonObject { put("at", java.time.Instant.now().toString()) }) }, {}) }) { Text(stringResource(R.string.hr_job_inBtn)) }
        }
    }
    var typeId by remember { mutableStateOf("") }; var from by remember { mutableStateOf("") }; var to by remember { mutableStateOf("") }
    Load(repo, "hr/me/leave-balances", version) { data ->
        val bal = data.rows()
        Box(stringResource(R.string.hr_job_leave)) {
            if (bal.isEmpty()) Text(stringResource(R.string.hr_job_noBalances), color = MaterialTheme.colorScheme.onSurfaceVariant)
            bal.forEach { b ->
                val id = b.s("leaveTypeId") ?: b.o("leaveType")?.s("id").orEmpty()
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                    AppTextButton(onClick = { typeId = id }) { Text((if (typeId == id) "● " else "○ ") + b.o("leaveType")?.s("name").orEmpty()) }
                    Text(stringResource(R.string.hr_leave_days, (b.n("balanceDays") ?: 0.0).toInt()))
                }
            }
            if (bal.isNotEmpty()) {
                Field(from, { from = it }, stringResource(R.string.hr_pay_from)); Field(to, { to = it }, stringResource(R.string.hr_pay_to))
                AppButton(onClick = {
                    val id = typeId.ifBlank { bal.first().s("leaveTypeId") ?: bal.first().o("leaveType")?.s("id").orEmpty() }
                    if (id.isNotBlank() && from.isNotBlank() && to.isNotBlank()) act(R.string.hr_job_requested, { repo.post("hr/me/leave-requests", buildJsonObject { put("leaveTypeId", id); put("startDate", from.trim()); put("endDate", to.trim()) }) }, {})
                }) { Text(stringResource(R.string.hr_job_request)) }
            }
        }
    }
    Load(repo, "hr/me/payslips", version) { data ->
        val slips = data.rows()
        Box(stringResource(R.string.hr_job_slips)) {
            if (slips.isEmpty()) Text(stringResource(R.string.hr_job_noSlips), color = MaterialTheme.colorScheme.onSurfaceVariant)
            slips.forEach { s -> Text("${day(s.o("run")?.s("periodStart"))} → ${day(s.o("run")?.s("periodEnd"))}   ${money(s.n("netPay"), cur)}") }
        }
    }
}

/** A small drop-down: the label of the chosen option, and a menu with the others. */
@Composable
private fun PickList(options: List<Pair<String, String>>, selected: String, onSelect: (String) -> Unit, label: String) {
    var open by remember { mutableStateOf(false) }
    Column {
        Text(label, color = MaterialTheme.colorScheme.onSurfaceVariant, fontSize = 12.sp)
        AppOutlinedButton(onClick = { open = true }, modifier = Modifier.fillMaxWidth(), shape = RoundedCornerShape(12.dp)) { Text(options.firstOrNull { it.first == selected }?.second ?: options.firstOrNull()?.second.orEmpty()) }
        androidx.compose.material3.DropdownMenu(expanded = open, onDismissRequest = { open = false }) {
            options.forEach { (value, text) -> androidx.compose.material3.DropdownMenuItem(text = { Text(text) }, onClick = { onSelect(value); open = false }) }
        }
    }
}

/* ---- the salary structure of one employee: base salary plus additions and deductions ---- */
@Composable
private fun SalaryBox(repo: com.dalilacom.app.data.repository.HrRepository, emp: JsonObject, cur: String, version: Int, act: Act, onClose: () -> Unit) {
    val id = emp.s("id").orEmpty()
    var base by remember(id, version) { mutableStateOf(emp.n("baseSalary")?.let { "%.2f".format(it / 100.0) } ?: "") }
    var comps by remember(version) { mutableStateOf<List<JsonObject>>(emptyList()) }
    var compId by remember { mutableStateOf("") }
    var value by remember { mutableStateOf("") }
    var newName by remember { mutableStateOf("") }
    var newType by remember { mutableStateOf("EARNING") }
    var newCalc by remember { mutableStateOf("FIXED") }
    LaunchedEffect(version) { comps = repo.get("hr/salary-components").getOrNull().rows() }
    Box(stringResource(R.string.hr_sal_title) + ": " + fullName(emp)) {
        Field(base, { base = it }, stringResource(R.string.hr_sal_base, cur))
        AppButton(onClick = {
            val c = base.replace(',', '.').toDoubleOrNull()?.let { Math.round(it * 100) }
            if (c != null && c >= 0) act(R.string.hr_sal_saved, { repo.put("hr/employees/$id/salary/base", buildJsonObject { put("baseSalary", c) }) }, {})
        }) { Text(stringResource(R.string.hr_sal_saveBase)) }
        Text(stringResource(R.string.hr_sal_items), style = MaterialTheme.typography.titleSmall)
        Load(repo, "hr/employees/$id/salary", version) { data ->
            val items = (data as? JsonObject)?.list("components").orEmpty()
            if (items.isEmpty()) Text(stringResource(R.string.hr_sal_empty), color = MaterialTheme.colorScheme.onSurfaceVariant)
            items.forEach { c ->
                val k = c.o("component")
                val deduction = k?.s("type") == "DEDUCTION"
                val shown = if (k?.s("calcType") == "FIXED") money(c.n("fixedAmount"), cur) else "${(c.n("percentage") ?: 0.0)}%"
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp), verticalAlignment = Alignment.CenterVertically) {
                    Column(Modifier.weight(1f)) {
                        Text(k?.s("name").orEmpty(), fontWeight = FontWeight.ExtraBold)
                        StatusChip(stringResource(if (deduction) R.string.hr_sal_deduction else R.string.hr_sal_earning), if (deduction) "bad" else "ok")
                    }
                    Text(shown, fontWeight = FontWeight.ExtraBold)
                    AppTextButton(onClick = { act(R.string.hr_sal_removed, { repo.delete("hr/employees/$id/salary/components/${k?.s("id")}") }, {}) }) { Text(stringResource(R.string.hr_sal_remove), color = MaterialTheme.colorScheme.error) }
                }
            }
        }
        PickList(listOf("" to stringResource(R.string.hr_sal_pickComp)) + comps.map { (it.s("id") ?: "") to (it.s("name").orEmpty() + " · " + stringResource(if (it.s("calcType") == "FIXED") R.string.hr_sal_fixed else R.string.hr_sal_percent)) }, compId, { compId = it }, stringResource(R.string.hr_sal_comp))
        Field(value, { value = it }, stringResource(R.string.hr_sal_amount))
        AppButton(onClick = {
            val comp = comps.firstOrNull { it.s("id") == compId }
            val v = value.replace(',', '.').toDoubleOrNull()
            if (comp != null && v != null && v >= 0) act(R.string.hr_sal_itemAdded, {
                repo.put("hr/employees/$id/salary/components", buildJsonObject {
                    put("componentId", compId)
                    if (comp.s("calcType") == "FIXED") put("fixedAmount", Math.round(v * 100)) else put("percentage", v)
                })
            }, { value = "" })
        }) { Text(stringResource(R.string.hr_sal_addItem)) }
        FoldSection(stringResource(R.string.hr_sal_newComp)) {
            Field(newName, { newName = it }, stringResource(R.string.hr_sal_compName))
            PickList(listOf("EARNING" to stringResource(R.string.hr_sal_earning), "DEDUCTION" to stringResource(R.string.hr_sal_deduction)), newType, { newType = it }, stringResource(R.string.hr_sal_newComp))
            PickList(listOf("FIXED" to stringResource(R.string.hr_sal_fixed), "PERCENTAGE_OF_BASE" to stringResource(R.string.hr_sal_percent)), newCalc, { newCalc = it }, stringResource(R.string.hr_sal_amount))
            AppOutlinedButton(onClick = {
                if (newName.isNotBlank()) act(R.string.hr_sal_compCreated, { repo.post("hr/salary-components", buildJsonObject { put("name", newName.trim()); put("type", newType); put("calcType", newCalc) }) }, { newName = "" })
            }) { Text(stringResource(R.string.hr_sal_createComp)) }
        }
        AppOutlinedButton(onClick = onClose) { Text(stringResource(R.string.hr_sal_close)) }
    }
}


/* ---- the shop code: the owner shows a live code on a screen at the shop; employees read or scan it to check in/out ---- */
@OptIn(androidx.compose.foundation.layout.ExperimentalLayoutApi::class)
@Composable
private fun ShopCodeBox(repo: com.dalilacom.app.data.repository.HrRepository, version: Int, act: Act) {
    var showScreen by remember { mutableStateOf(false) }
    Load(repo, "hr/company", version) { data ->
        val on = ((data as? JsonObject)?.get("attendanceCodeRequired") as? JsonPrimitive)?.booleanOrNull == true
        Box(stringResource(R.string.hr_code_title)) {
            Text(stringResource(R.string.hr_code_intro), color = MaterialTheme.colorScheme.onSurfaceVariant)
            StatusChip(stringResource(if (on) R.string.hr_code_on else R.string.hr_code_off), if (on) "ok" else "warn")
            com.dalilacom.app.ui.common.ButtonFlow(Modifier.fillMaxWidth()) {
                AppButton(onClick = { showScreen = true }) { Text(stringResource(R.string.hr_code_show)) }
                if (hrCan("company")) AppOutlinedButton(onClick = { act(if (on) R.string.hr_code_turnedOff else R.string.hr_code_turnedOn, { repo.patch("hr/company", buildJsonObject { put("attendanceCodeRequired", !on) }) }, {}) }) {
                    Text(stringResource(if (on) R.string.hr_code_turnOff else R.string.hr_code_turnOn))
                }
            }
        }
    }
    if (showScreen) ShopCodeDialog(repo) { showScreen = false }
}

@Composable
private fun ShopCodeDialog(repo: com.dalilacom.app.data.repository.HrRepository, onClose: () -> Unit) {
    var code by remember { mutableStateOf("") }
    var left by remember { mutableIntStateOf(0) }
    LaunchedEffect(Unit) {
        while (true) {
            val r = repo.get("hr/attendance-code").getOrNull() as? JsonObject
            if (r == null) { onClose(); return@LaunchedEffect }
            code = r.s("code").orEmpty()
            val exp = runCatching { java.time.Instant.parse(r.s("expiresAt")).toEpochMilli() }.getOrDefault(System.currentTimeMillis() + 30_000)
            while (System.currentTimeMillis() < exp) { left = ((exp - System.currentTimeMillis()) / 1000 + 1).toInt(); kotlinx.coroutines.delay(1000) }
        }
    }
    AlertDialog(
        onDismissRequest = onClose,
        title = { Text(stringResource(R.string.hr_code_screenTitle)) },
        text = {
            Column(Modifier.fillMaxWidth(), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(10.dp)) {
                if (code.isEmpty()) SkeletonList(1) else {
                    com.dalilacom.app.ui.common.QrCodeImage("dlc-att:$code", 512, Modifier.size(220.dp))
                    Text(code, fontSize = 44.sp, fontWeight = FontWeight.ExtraBold, letterSpacing = 8.sp)
                    Text(stringResource(R.string.hr_code_left, left), color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
            }
        },
        confirmButton = { AppTextButton(onClick = onClose) { Text(stringResource(R.string.account_cancel)) } },
    )
}

@Composable
private fun PunchCodeDialog(onDismiss: () -> Unit, onSubmit: (String) -> Unit) {
    val context = androidx.compose.ui.platform.LocalContext.current
    var text by remember { mutableStateOf("") }
    val scanLauncher = rememberLauncherForActivityResult(com.journeyapps.barcodescanner.ScanContract()) { result ->
        result.contents?.let { text = it.filter(Char::isDigit).takeLast(6) }
    }
    val permissionLauncher = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        if (granted) scanLauncher.launch(com.dalilacom.app.ui.common.qrScanOptions())
    }
    fun scan() {
        val granted = androidx.core.content.ContextCompat.checkSelfPermission(context, android.Manifest.permission.CAMERA) == android.content.pm.PackageManager.PERMISSION_GRANTED
        if (granted) scanLauncher.launch(com.dalilacom.app.ui.common.qrScanOptions()) else permissionLauncher.launch(android.Manifest.permission.CAMERA)
    }
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text(stringResource(R.string.hr_code_ask)) },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Field(text, { text = it.filter(Char::isDigit).take(6) }, stringResource(R.string.hr_code_title))
                AppOutlinedButton(onClick = { scan() }) { Text(stringResource(R.string.hr_code_scan)) }
            }
        },
        confirmButton = { AppButton(enabled = text.length == 6, onClick = { onSubmit(text) }) { Text(stringResource(R.string.hr_code_ok)) } },
        dismissButton = { AppTextButton(onClick = onDismiss) { Text(stringResource(R.string.account_cancel)) } },
    )
}

/* ---- one registered phone per employee: the switch, and the requests when another phone is tried ---- */
@OptIn(androidx.compose.foundation.layout.ExperimentalLayoutApi::class)
@Composable
private fun PhoneLockBox(repo: com.dalilacom.app.data.repository.HrRepository, version: Int, act: Act) {
    Load(repo, "hr/company", version) { data ->
        val on = ((data as? JsonObject)?.get("deviceLockRequired") as? JsonPrimitive)?.booleanOrNull == true
        Box(stringResource(R.string.hr_lock_title)) {
            Text(stringResource(R.string.hr_lock_intro), color = MaterialTheme.colorScheme.onSurfaceVariant)
            StatusChip(stringResource(if (on) R.string.hr_lock_on else R.string.hr_lock_off), if (on) "ok" else "warn")
            if (hrCan("company")) AppOutlinedButton(onClick = { act(if (on) R.string.hr_lock_turnedOff else R.string.hr_lock_turnedOn, { repo.patch("hr/company", buildJsonObject { put("deviceLockRequired", !on) }) }, {}) }) {
                Text(stringResource(if (on) R.string.hr_lock_turnOff else R.string.hr_lock_turnOn))
            }
        }
    }
    Load(repo, "hr/device-requests?status=PENDING", version) { data ->
        val reqs = data.rows()
        Box(stringResource(R.string.hr_lock_reqTitle)) {
            if (reqs.isEmpty()) Text(stringResource(R.string.hr_lock_noReq), color = MaterialTheme.colorScheme.onSurfaceVariant)
            reqs.forEach { r ->
                Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    Text(fullName(r.o("employee")), fontWeight = FontWeight.ExtraBold)
                    Text("${r.s("deviceName") ?: "—"} · ${localTime(r.s("createdAt"))}", fontSize = 12.5.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    com.dalilacom.app.ui.common.ButtonFlow(Modifier.fillMaxWidth()) {
                        AppButton(onClick = { act(R.string.hr_lock_decided, { repo.post("hr/device-requests/${r.s("id")}/decision", buildJsonObject { put("decision", "APPROVE") }) }, {}) }) { Text(stringResource(R.string.hr_lock_approve)) }
                        AppOutlinedButton(onClick = { act(R.string.hr_lock_decided, { repo.post("hr/device-requests/${r.s("id")}/decision", buildJsonObject { put("decision", "REJECT") }) }, {}) }) { Text(stringResource(R.string.hr_lock_reject)) }
                    }
                }
            }
        }
    }
}

/* ---- tracking of drivers and distributors: the employee's phone reports (only while checked in, after agreeing), the owner sees it ---- */
@Composable
private fun TrackingStarter(tracks: Boolean, onShift: Boolean) {
    val context = androidx.compose.ui.platform.LocalContext.current
    val prefs = remember { context.getSharedPreferences("hr_tracking", android.content.Context.MODE_PRIVATE) }
    var ask by remember { mutableStateOf(false) }
    val permissions = remember {
        val list = arrayListOf(android.Manifest.permission.ACCESS_FINE_LOCATION, android.Manifest.permission.ACCESS_COARSE_LOCATION)
        if (android.os.Build.VERSION.SDK_INT >= 33) list.add(android.Manifest.permission.POST_NOTIFICATIONS)
        list.toTypedArray()
    }
    val launcher = rememberLauncherForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) { r ->
        if (r[android.Manifest.permission.ACCESS_FINE_LOCATION] == true) com.dalilacom.app.hr.LocationReportService.start(context)
    }
    fun go() {
        val fine = androidx.core.content.ContextCompat.checkSelfPermission(context, android.Manifest.permission.ACCESS_FINE_LOCATION) == android.content.pm.PackageManager.PERMISSION_GRANTED
        if (fine) com.dalilacom.app.hr.LocationReportService.start(context) else launcher.launch(permissions)
    }
    LaunchedEffect(tracks, onShift) {
        if (tracks && onShift) { if (prefs.getBoolean("consent", false)) go() else ask = true }
        else if (tracks) com.dalilacom.app.hr.LocationReportService.stop(context)
    }
    if (ask) AlertDialog(
        onDismissRequest = { ask = false },
        title = { Text(stringResource(R.string.hr_trk_consentTitle)) },
        text = { Text(stringResource(R.string.hr_trk_consent)) },
        confirmButton = { AppButton(onClick = { prefs.edit().putBoolean("consent", true).apply(); ask = false; go() }) { Text(stringResource(R.string.hr_trk_allow)) } },
        dismissButton = { AppTextButton(onClick = { ask = false }) { Text(stringResource(R.string.account_cancel)) } },
    )
}

@OptIn(androidx.compose.foundation.layout.ExperimentalLayoutApi::class)
@Composable
private fun LocationsBox(repo: com.dalilacom.app.data.repository.HrRepository, version: Int) {
    var mapFor by remember { mutableStateOf<Pair<String, String>?>(null) }
    Load(repo, "hr/locations/current", version) { data ->
        val rows = data.rows()
        Box(stringResource(R.string.hr_trk_title)) {
            if (rows.isEmpty()) Text(stringResource(R.string.hr_trk_none), color = MaterialTheme.colorScheme.onSurfaceVariant)
            rows.forEach { r ->
                val emp = r.o("employee")
                val on = (r["onShift"] as? JsonPrimitive)?.booleanOrNull == true
                val latest = r.o("latest")
                Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    Text(fullName(emp), fontWeight = FontWeight.ExtraBold)
                    Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) { StatusChip(stringResource(if (on) R.string.hr_trk_onShift else R.string.hr_trk_offShift), if (on) "ok" else "warn") }
                    Text(if (latest == null) stringResource(R.string.hr_trk_noPoint) else stringResource(R.string.hr_trk_last, localTime(latest.s("recordedAt"))), fontSize = 12.5.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    AppOutlinedButton(onClick = { mapFor = (emp?.s("id").orEmpty()) to fullName(emp) }) { Text(stringResource(R.string.hr_trk_map)) }
                }
            }
        }
    }
    mapFor?.let { (id, name) -> RouteMapDialog(repo, id, name) { mapFor = null } }
}

@Composable
private fun RouteMapDialog(repo: com.dalilacom.app.data.repository.HrRepository, employeeId: String, name: String, onClose: () -> Unit) {
    var data by remember { mutableStateOf<JsonObject?>(null) }
    LaunchedEffect(employeeId) { data = repo.get("hr/locations/$employeeId").getOrNull() as? JsonObject ?: JsonObject(emptyMap()) }
    val context = androidx.compose.ui.platform.LocalContext.current
    val mapView = remember {
        org.osmdroid.config.Configuration.getInstance().apply {
            userAgentValue = context.packageName
            osmdroidBasePath = java.io.File(context.cacheDir, "osmdroid")
            osmdroidTileCache = java.io.File(context.cacheDir, "osmdroid/tiles")
        }
        org.osmdroid.views.MapView(context).apply {
            setTileSource(org.osmdroid.tileprovider.tilesource.TileSourceFactory.MAPNIK)
            setMultiTouchControls(true)
            minZoomLevel = 4.0
        }
    }
    androidx.compose.runtime.DisposableEffect(mapView) { onDispose { mapView.onDetach() } }
    AlertDialog(
        onDismissRequest = onClose,
        title = { Text(name) },
        text = {
            val d = data
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                if (d == null) SkeletonList(1) else {
                    val pts = d.list("points").mapNotNull { p -> val la = p.n("latitude"); val lo = p.n("longitude"); if (la != null && lo != null) org.osmdroid.util.GeoPoint(la, lo) else null }
                    if (pts.isEmpty()) Text(stringResource(R.string.hr_trk_noPoint), color = MaterialTheme.colorScheme.onSurfaceVariant) else {
                        Text(stringResource(R.string.hr_trk_dist, "%.2f".format(d.n("distanceKm") ?: 0.0)))
                        androidx.compose.ui.viewinterop.AndroidView(
                            modifier = Modifier.fillMaxWidth().height(320.dp),
                            factory = { mapView },
                            update = { map ->
                                map.overlays.clear()
                                map.overlays.add(org.osmdroid.views.overlay.Polyline().apply { setPoints(pts); outlinePaint.strokeWidth = 8f })
                                map.overlays.add(org.osmdroid.views.overlay.Marker(map).apply { position = pts.last(); setAnchor(org.osmdroid.views.overlay.Marker.ANCHOR_CENTER, org.osmdroid.views.overlay.Marker.ANCHOR_BOTTOM) })
                                if (pts.size > 1) map.post { map.zoomToBoundingBox(org.osmdroid.util.BoundingBox.fromGeoPoints(pts), false, 80) }
                                else { map.controller.setZoom(16.0); map.controller.setCenter(pts.last()) }
                                map.invalidate()
                            },
                        )
                    }
                }
            }
        },
        confirmButton = { AppTextButton(onClick = onClose) { Text(stringResource(R.string.account_cancel)) } },
    )
}
