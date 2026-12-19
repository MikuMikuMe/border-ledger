package com.lofuyu.borderledger.qa

import android.graphics.Paint
import android.graphics.Typeface
import android.os.Bundle
import androidx.test.platform.app.InstrumentationRegistry
import com.facebook.react.common.assets.ReactFontManager
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class PulseFontTest {
    @Test
    fun resolvePackagedFacesAndFallback() {
        val runner = InstrumentationRegistry.getInstrumentation()
        val context = runner.targetContext
        assertEquals("com.lofuyu.borderledger.probe", context.packageName)
        for (weight in listOf(500, 650, 670, 700, 720, null)) {
            val family = weight?.let { "Manrope-$it" } ?: "PulseQaMissingFace"
            val face = ReactFontManager.getInstance().getTypeface(family, Typeface.NORMAL, context.assets)
            val paint = Paint(Paint.SUBPIXEL_TEXT_FLAG).apply {
                typeface = face
                textSize = 64f
                fontFeatureSettings = "'tnum' 1"
            }
            val advances = ('0'..'9').map { paint.measureText(it.toString()) }
            val glyphs = "退款归还−+é".all { paint.hasGlyph(it.toString()) }
            val result = JSONObject().put("family", family).put("weight", face.weight)
                .put("advances", JSONArray(advances)).put("glyphs", glyphs)
            runner.sendStatus(2, Bundle().apply { putString("pulse", result.toString()) })
            if (weight != null) assertEquals(weight, face.weight)
            assertTrue(glyphs)
            assertEquals(1, advances.distinct().size)
        }
    }
}
