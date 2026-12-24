package com.lofuyu.borderledger.react

import android.view.accessibility.AccessibilityNodeInfo
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.UiThreadUtil
import com.facebook.react.uimanager.IllegalViewOperationException
import com.facebook.react.uimanager.UIManagerHelper

class AccessibilityFocusModule(private val context: ReactApplicationContext) : ReactContextBaseJavaModule(context) {
    override fun getName() = "NativeAccessibilityFocus"

    // What one focus() call does for a view. requestFocus is plain (never
    // isFocusableInTouchMode): Android refuses it while the device is in touch
    // mode for a touch-only view, accepts it for keyboard navigation, and the
    // accessibility action always runs so TalkBack keeps its reading place.
    data class Decision(val requested: Boolean, val accepted: Boolean, val accessibility: Boolean)

    @ReactMethod
    fun focus(tag: Double) {
        UiThreadUtil.runOnUiThread {
            val id = tag.toInt()
            try {
                val view = UIManagerHelper.getUIManagerForReactTag(context, id)?.resolveView(id)
                view?.requestFocus()
                view?.performAccessibilityAction(AccessibilityNodeInfo.ACTION_ACCESSIBILITY_FOCUS, null)
            } catch (_: IllegalViewOperationException) {
                // The target may disappear while Android is closing the dialog.
            }
        }
    }

    companion object {
        // Touch mode refuses view focus; otherwise a focusable view takes it.
        // Accessibility focus is requested in both cases.
        fun focusDecision(touchMode: Boolean, selectableByKeyboard: Boolean): Decision =
            Decision(
                requested = true,
                accepted = selectableByKeyboard && !touchMode,
                accessibility = true,
            )

        fun enablesTouchModeFocusable(): Boolean = false

        fun accessibleNameForTest(): String = "NativeAccessibilityFocus"
    }
}
