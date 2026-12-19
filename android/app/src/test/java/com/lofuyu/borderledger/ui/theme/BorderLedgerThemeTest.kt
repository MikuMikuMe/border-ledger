package com.lofuyu.borderledger.ui.theme

import android.app.UiModeManager
import org.junit.Assert.assertEquals
import org.junit.Test

class BorderLedgerThemeTest {
    @Test
    fun explicitAppearanceOverridesBothSystemModes() {
        for (systemDark in listOf(false, true)) {
            assertEquals(systemDark, AppearanceMode.System.darkCanvas(systemDark))
            assertEquals(false, AppearanceMode.Light.darkCanvas(systemDark))
            assertEquals(true, AppearanceMode.Dark.darkCanvas(systemDark))
        }
    }

    @Test
    fun applicationNightModePersistsForcedAppearanceAndClearsTheOverrideForSystem() {
        assertEquals(UiModeManager.MODE_NIGHT_AUTO, AppearanceMode.System.applicationNightMode())
        assertEquals(UiModeManager.MODE_NIGHT_YES, AppearanceMode.Dark.applicationNightMode())
        assertEquals(UiModeManager.MODE_NIGHT_NO, AppearanceMode.Light.applicationNightMode())
    }

    @Test
    fun systemModeUsesDynamicColorsWhenAvailable() {
        assertEquals(ThemeColorSource.DynamicDark, themeColorSource(AppearanceMode.System, systemDark = true, dynamicColorAvailable = true))
        assertEquals(ThemeColorSource.DynamicLight, themeColorSource(AppearanceMode.System, systemDark = false, dynamicColorAvailable = true))
    }

    @Test
    fun systemModeStillHonorsDarkModeBelowAndroid12() {
        assertEquals(ThemeColorSource.BrandDark, themeColorSource(AppearanceMode.System, systemDark = true, dynamicColorAvailable = false))
        assertEquals(ThemeColorSource.BrandLight, themeColorSource(AppearanceMode.System, systemDark = false, dynamicColorAvailable = false))
    }
}
