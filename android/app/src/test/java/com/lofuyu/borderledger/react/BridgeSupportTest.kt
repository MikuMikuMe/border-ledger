package com.lofuyu.borderledger.react

import com.lofuyu.borderledger.analysis.AnalysisFailure
import org.junit.Assert.assertEquals
import org.junit.Test

class BridgeSupportTest {
    @Test fun askNotSentLeavesRecoveryCopyToLocalizedJs() {
        assertEquals(
            "ask_not_sent|ask_not_sent",
            analysisFailureMessage(AnalysisFailure("ask_not_sent")),
        )
    }

    @Test fun existingAnalysisFailureCodesKeepTheirBridgeMessages() {
        assertEquals(
            "provider_authentication|The provider rejected the API key. Replace it and try again.",
            analysisFailureMessage(AnalysisFailure("provider_authentication")),
        )
        assertEquals(
            "provider_rate_limit|The provider rate limit was reached. Wait and try again.",
            analysisFailureMessage(AnalysisFailure("provider_rate_limit")),
        )
    }
}
