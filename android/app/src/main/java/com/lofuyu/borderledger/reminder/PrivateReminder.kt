package com.lofuyu.borderledger.reminder

import com.lofuyu.borderledger.MainActivity
import com.lofuyu.borderledger.auth.*
import com.lofuyu.borderledger.core.SecureRecordPort
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.util.UUID
import java.util.concurrent.TimeUnit

internal data class AbsenceTime(val boot: Int, val ticks: Long) {
    fun remaining(now: AbsenceTime): Long {
        // A new boot resets the local monotonic clock. Uptime is still a lower bound on absence.
        val elapsed = if (boot == now.boot) now.ticks - ticks else now.ticks
        return (TimeUnit.HOURS.toMillis(72) - elapsed.coerceAtLeast(0)).coerceAtLeast(0)
    }
}

internal data class RemoteReminder(val allowed: Boolean, val serverDate: Long = 0L)

internal class ReminderNotice(language: String) {
    val destination = MainActivity::class.java
    // The name Android Settings shows for this kind of notification.
    val channel = when (language.substringBefore('-')) {
        "zh" -> "提醒"
        "ja" -> "リマインダー"
        "fr" -> "Rappels"
        "es" -> "Recordatorios"
        else -> "Reminders"
    }
    val title = when (language.substringBefore('-')) {
        "zh" -> if (language.contains("Hant")) "開啟 Border Ledger" else "打开 Border Ledger"
        "ja" -> "Border Ledger を開く"
        "fr" -> "Ouvrir Border Ledger"
        "es" -> "Abrir Border Ledger"
        else -> "Open Border Ledger"
    }
}

internal interface ReminderDevice {
    fun time(): AbsenceTime
    fun allowed(): Boolean
    fun cancel()
    suspend fun schedule(generation: String, delay: Long)
    fun post(notice: ReminderNotice)
    fun language(): String = "en"
}

internal fun reminderAllowed(binding: SessionBinding, response: String): Boolean = try {
    val reply = JSONObject(response)
    val settings = reply.getJSONObject("settings")
    reply.opt("version") == 1 && reply.opt("operation") == "read" &&
        settings.opt("userId") == binding.identity.userId && settings.opt("ledgerId") == binding.identity.ledgerId &&
        settings.opt("remindersDisabled") == false
} catch (_: org.json.JSONException) { false }

private data class Grant(
    val owner: SessionBinding,
    val generation: String = "",
    val start: AbsenceTime = AbsenceTime(0, 0),
    val serverDeadline: Long = 0L,
) {
    fun anchored(requested: AbsenceTime, date: Long): Grant {
        if (serverDeadline != 0L || date <= 0) return this
        // HTTP Date has second precision. Count only the time proven before the authenticated read.
        return copy(serverDeadline = date + 1_000 + start.remaining(requested))
    }

    fun remaining(now: AbsenceTime, date: Long): Long {
        val local = start.remaining(now)
        if (start.boot == now.boot) return local
        if (serverDeadline <= 0 || date <= 0) return local
        return (serverDeadline - date).coerceIn(0, local)
    }

    fun encode() = JSONObject().put("user", owner.identity.userId).put("ledger", owner.identity.ledgerId)
        .put("epoch", owner.epoch).put("generation", generation).put("boot", start.boot).put("ticks", start.ticks)
        .put("deadline", serverDeadline).toString().encodeToByteArray()
}

private const val KEY = "private_reminder_v1"

/** One encrypted grant for this installation. WorkManager receives only a random absence ID. */
internal class PrivateReminder(
    private val session: OwnerSessionStateProvider,
    private val records: SecureRecordPort,
    private val phone: ReminderDevice,
    private val remoteEnabled: suspend (SessionBinding) -> RemoteReminder,
) {
    private val lock = Mutex()
    @Volatile private var visible = false
    @Volatile private var visit = 0L
    private var request: Pair<String, SessionBinding>? = null

    private suspend fun read(): Grant? = withContext(Dispatchers.IO) {
        val data = records.read(KEY) ?: return@withContext null
        val json = JSONObject(data.decodeToString())
        val identity = LedgerIdentity(json.getString("user"), json.getString("ledger"))
        Grant(SessionBinding(identity, json.getString("epoch")), json.getString("generation"),
            AbsenceTime(json.getInt("boot"), json.getLong("ticks")), json.optLong("deadline"))
    }

    private suspend fun save(grant: Grant?) = withContext(Dispatchers.IO) {
        if (grant == null) records.delete(KEY) else records.write(KEY, grant.encode())
    }

    private suspend fun revoke() {
        request = null
        // The worker can be among the jobs being cancelled.
        try { save(null) } finally { phone.cancel() }
    }

    private fun current(identity: LedgerIdentity): SessionBinding =
        requireNotNull(session.binding()).also { require(it.identity == identity) }

    fun begin(identity: LedgerIdentity): String {
        require(visible)
        val token = UUID.randomUUID().toString()
        request = token to current(identity)
        return token
    }

    fun permitted(token: String) = visible && request == (token to session.binding()) && phone.allowed()

    suspend fun activate(token: String): Boolean = lock.withLock {
        if (!permitted(token)) return@withLock false
        val owner = requireNotNull(request).second
        request = null
        save(Grant(owner))
        true
    }

    suspend fun enabled(identity: LedgerIdentity, disabled: Boolean): Boolean = lock.withLock {
        val owner = current(identity)
        val grant = read() ?: return@withLock false
        val valid = grant.owner == owner && phone.allowed()
        if (disabled || !valid) {
            revoke()
            return@withLock false
        }
        true
    }

    suspend fun stop(identity: LedgerIdentity) = lock.withLock {
        current(identity)
        revoke()
    }

    suspend fun sessionChanged() = lock.withLock {
        when (session.state.value) {
            OwnerSessionState.Restoring, OwnerSessionState.Refreshing -> return@withLock
            else -> {
                val binding = session.binding()
                if (request?.second != binding) request = null
                val grant = read() ?: return@withLock
                if (grant.owner != binding) revoke()
            }
        }
    }

    suspend fun enter() {
        visible = true
        visit++
        phone.cancel()
        lock.withLock {
            val grant = read() ?: return@withLock
            if (grant.generation.isNotEmpty()) save(Grant(grant.owner))
        }
    }

    suspend fun leave() {
        visible = false
        val now = phone.time()
        lock.withLock {
            val grant = read() ?: return@withLock
            if (!phone.allowed()) return@withLock revoke()
            val generation = UUID.randomUUID().toString()
            save(Grant(grant.owner, generation, now))
            if (!visible) phone.schedule(generation, 0)
        }
    }

    private fun stillAway(expectedVisit: Long) = !visible && visit == expectedVisit

    private suspend fun deliver(owner: SessionBinding, expectedVisit: Long) {
        // Consume the generation before posting so a stopped or redelivered worker cannot duplicate it.
        save(Grant(owner))
        if (!stillAway(expectedVisit)) return
        if (session.binding() == owner && phone.allowed()) phone.post(ReminderNotice(phone.language()))
    }

    private suspend fun finish(grant: Grant, expectedVisit: Long, result: RemoteReminder, requested: AbsenceTime) = lock.withLock {
        if (read() != grant || !stillAway(expectedVisit)) return@withLock
        if (!result.allowed || !phone.allowed()) return@withLock revoke()
        val remaining = grant.remaining(phone.time(), result.serverDate)
        if (remaining == 0L) return@withLock deliver(grant.owner, expectedVisit)
        val timed = grant.anchored(requested, result.serverDate)
        if (timed != grant) save(timed)
        if (stillAway(expectedVisit)) phone.schedule(grant.generation, remaining)
    }

    suspend fun check(generation: String) {
        if (visible || generation.isBlank()) return
        val expectedVisit = visit
        val grant = lock.withLock { read() } ?: return
        if (grant.generation != generation || grant.owner != session.binding()) return
        val requested = phone.time()
        val result = if (phone.allowed()) remoteEnabled(grant.owner) else RemoteReminder(false)
        session.commitIfCurrent(grant.owner) { finish(grant, expectedVisit, result, requested) }
    }
}
