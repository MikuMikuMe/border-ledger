package com.lofuyu.borderledger.update

import android.content.SharedPreferences
import java.lang.reflect.Proxy
import org.junit.Assert.*
import org.junit.Test

class UpdateStateTest {
    @Test fun failedStateWriteReportsStorageErrorAndBlocksTransferOrCommit() {
        val state = UpdateState(preferences(false))
        var updates = 0
        state.changed = { updates++ }
        listOf("downloading", "installing").forEach { phase ->
            assertFalse(state.save(phase))
            assertEquals("error", state.phase)
            assertTrue(state.message.contains("storage"))
        }
        assertEquals(2, updates)
    }

    @Test fun explicitCancelIsDurableBeforeNetworkIoFinishes() {
        val prefs = preferences(true)
        val running = UpdateState(prefs)
        running.candidate = AndroidReleaseCandidate(2L, "1.1", "fixture", 128, "sha", "signer")
        assertTrue(running.save("downloading"))
        assertEquals("downloading", UpdateState(prefs).phase)
        running.cancelDownload()
        assertEquals("available", UpdateState(prefs).phase)
        assertEquals(running.candidate, UpdateState(prefs).candidate)
    }

    private fun preferences(canCommit: Boolean): SharedPreferences {
        val data = mutableMapOf<String, Any?>()
        val pending = mutableMapOf<String, Any?>()
        val editor = Proxy.newProxyInstance(javaClass.classLoader, arrayOf(SharedPreferences.Editor::class.java)) { proxy, method, args ->
            when (method.name) {
                "commit" -> canCommit.also { if (it) data.putAll(pending) }
                else -> proxy.also { pending[args[0] as String] = args[1] }
            }
        }
        return Proxy.newProxyInstance(javaClass.classLoader, arrayOf(SharedPreferences::class.java)) { _, method, args ->
            when (method.name) {
                "edit" -> editor
                else -> data[args[0]] ?: args[1]
            }
        } as SharedPreferences
    }
}
