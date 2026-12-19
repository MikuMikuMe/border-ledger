package com.lofuyu.borderledger.react

import com.lofuyu.borderledger.accounts.AccountJsonDecoder
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Test

class AccountSummaryTest {
    @Test fun preservesDatedBalanceAndNoCredentialInBridge() {
        val page = AccountJsonDecoder().accountPage(JSONObject("""{"accounts":[
            {"id":"zero","institution":"North Branch","status":"connected","defaultCurrency":"CAD","balanceMinor":"0",
             "lastSyncedAt":"2026-11-15","balanceObservedAt":"2026-11-14","balanceStale":true,"credential":"forbidden"},
            {"id":"statement","status":"import_only","lastSyncedAt":null}]}"""))
        val account = BridgePayloads.account(page.accounts.first())
        assertEquals("North Branch", account["institution"])
        assertEquals("CAD", account["currency"])
        assertEquals("0", account["balanceMinor"])
        assertEquals("2026-11-14", account["balanceObservedAt"])
        assertEquals("2026-11-15", account["lastSyncedAt"])
        assertEquals(true, account["balanceStale"])
        assertFalse(account.containsKey("credential"))
        val statement = BridgePayloads.account(page.accounts.last())
        assertEquals("import_only", statement["status"])
        assertNull(statement["lastSyncedAt"])
        assertNull(statement["balanceMinor"])
    }
}
