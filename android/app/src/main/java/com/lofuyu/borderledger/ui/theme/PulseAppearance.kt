package com.lofuyu.borderledger.ui.theme

import android.app.UiModeManager
import android.content.res.Configuration
import android.graphics.drawable.ColorDrawable
import android.os.Build
import androidx.appcompat.app.AppCompatActivity
import androidx.appcompat.app.AppCompatDelegate
import androidx.core.view.WindowCompat
import androidx.lifecycle.lifecycleScope
import com.lofuyu.borderledger.R
import kotlinx.coroutines.launch

internal fun AppCompatActivity.bindPulseAppearance(preferences: ThemePreferences) {
    lifecycleScope.launch {
        preferences.mode.collect { mode ->
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                getSystemService(UiModeManager::class.java)?.setApplicationNightMode(mode.applicationNightMode())
            } else {
                delegate.localNightMode = when (mode) {
                    AppearanceMode.System -> AppCompatDelegate.MODE_NIGHT_FOLLOW_SYSTEM
                    AppearanceMode.Light -> AppCompatDelegate.MODE_NIGHT_NO
                    AppearanceMode.Dark -> AppCompatDelegate.MODE_NIGHT_YES
                }
            }
            applyPulseBars(mode)
        }
    }
}

internal fun AppCompatActivity.applyPulseBars(mode: AppearanceMode) {
    val systemDark = resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK == Configuration.UI_MODE_NIGHT_YES
    val dark = mode.darkCanvas(systemDark)
    val override = Configuration().apply {
        uiMode = if (dark) Configuration.UI_MODE_NIGHT_YES else Configuration.UI_MODE_NIGHT_NO
    }
    val canvas = createConfigurationContext(override).getColor(R.color.pulse_canvas)
    window.setBackgroundDrawable(ColorDrawable(canvas))
    // Otherwise Android lays a grey sheet behind the three navigation buttons instead of showing the page colour.
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) window.isNavigationBarContrastEnforced = false
    WindowCompat.getInsetsController(window, window.decorView).apply {
        isAppearanceLightStatusBars = !dark
        isAppearanceLightNavigationBars = !dark
    }
}
