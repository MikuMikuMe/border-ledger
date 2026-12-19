package com.lofuyu.borderledger.ui.theme

import android.app.UiModeManager
import android.content.Context
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow

enum class AppearanceMode {
    System,
    Light,
    Dark,
}

internal fun AppearanceMode.darkCanvas(systemDark: Boolean) =
    themeColorSource(this, systemDark, dynamicColorAvailable = false) == ThemeColorSource.BrandDark

internal fun AppearanceMode.applicationNightMode() = when (this) {
    AppearanceMode.System -> UiModeManager.MODE_NIGHT_AUTO
    AppearanceMode.Light -> UiModeManager.MODE_NIGHT_NO
    AppearanceMode.Dark -> UiModeManager.MODE_NIGHT_YES
}

interface ThemePreferences {
    val mode: StateFlow<AppearanceMode>
    suspend fun setMode(value: AppearanceMode)
}

/** Non-sensitive device preference; financial state never shares this store. */
class SharedPreferencesThemePreferences(context: Context) : ThemePreferences {
    private val preferences = context.getSharedPreferences(PREFERENCES_NAME, Context.MODE_PRIVATE)
    private val _mode = MutableStateFlow(readMode())
    override val mode: StateFlow<AppearanceMode> = _mode.asStateFlow()

    override suspend fun setMode(value: AppearanceMode) {
        preferences.edit().putString(KEY_MODE, value.name).apply()
        _mode.value = value
    }

    private fun readMode(): AppearanceMode = preferences.getString(KEY_MODE, null)
        ?.let { runCatching { AppearanceMode.valueOf(it) }.getOrNull() }
        ?: AppearanceMode.System

    private companion object {
        const val PREFERENCES_NAME = "border_ledger_ui_preferences"
        const val KEY_MODE = "appearance_mode"
    }
}
