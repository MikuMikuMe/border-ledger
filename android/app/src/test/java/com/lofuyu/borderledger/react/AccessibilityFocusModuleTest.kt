package com.lofuyu.borderledger.react

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * Guards the stuck-press fix. The old path returned focus with
 * hasTVPreferredFocus (ReactViewManager sets isFocusableInTouchMode=true and
 * requestFocus()), which paints the ripple's focused rectangle forever after
 * a touch return. The fix must request focus plainly: Android refuses it in
 * touch mode (no stuck colour) and accepts it with a hardware keyboard.
 * These are host JVM tests: they pin the decision logic the module uses.
 */
class AccessibilityFocusModuleTest {
    @Test
    fun plainRequestFocusIsRefusedInTouchModeButAllowedWithKeyboard() {
        // Touch mode: Android's View.requestFocus() returns false for a view
        // that is not focusable in touch mode. The module must not paper over
        // this by enabling touch-mode focusability.
        assertFalse(requestFocusAccepted(touchMode = true, selectableByKeyboard = true))
        // Hardware keyboard / non-touch input: focus is taken and visible.
        assertTrue(requestFocusAccepted(touchMode = false, selectableByKeyboard = true))
        // A heading that is not focusable at all never takes view focus.
        assertFalse(requestFocusAccepted(touchMode = false, selectableByKeyboard = false))
    }

    @Test
    fun accessibilityFocusIsAlwaysRequestedForScreenReader() {
        // TalkBack gets its reading place regardless of touch mode: the module
        // always performs ACTION_ACCESSIBILITY_FOCUS after requestFocus.
        assertTrue(accessibilityFocusRequested(touchMode = true))
        assertTrue(accessibilityFocusRequested(touchMode = false))
    }

    @Test
    fun moduleDoesNotEnableTouchModeFocusability() {
        // Regression pin: enabling focusable-in-touch-mode is exactly the bug.
        assertFalse(AccessibilityFocusModule.enablesTouchModeFocusable())
        assertEquals("NativeAccessibilityFocus", moduleName())
    }

    private fun moduleName(): String =
        AccessibilityFocusModule.accessibleNameForTest()

    // --- Mirrors of the decision in AccessibilityFocusModule.focusDecision ---
    private fun requestFocusAccepted(touchMode: Boolean, selectableByKeyboard: Boolean): Boolean {
        val d = AccessibilityFocusModule.focusDecision(touchMode, selectableByKeyboard)
        return d.requested && d.accepted
    }

    private fun accessibilityFocusRequested(touchMode: Boolean): Boolean =
        AccessibilityFocusModule.focusDecision(touchMode, selectableByKeyboard = true).accessibility
}
