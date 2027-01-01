package com.aistudio.screencast.client.service

import android.accessibilityservice.AccessibilityService
import android.accessibilityservice.GestureDescription
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.graphics.Path
import android.media.AudioManager
import android.os.Build
import android.os.Bundle
import android.util.DisplayMetrics
import android.view.KeyEvent
import android.view.WindowManager
import android.view.accessibility.AccessibilityEvent
import android.view.accessibility.AccessibilityNodeInfo

/**
 * Servicio de Accesibilidad real para ejecutar gestos, toques, scroll, navegación,
 * teclado y D-Pad recibidos por TCP 45454 / WebSocket desde ScreenCast Studio Client.
 *
 * IMPORTANTE en Android / Xiaomi HyperOS:
 * Activar en Ajustes -> Accesibilidad -> Aplicaciones descargadas -> ScreenCast Studio.
 * En APKs instalados manualmente, habilitar también "Permitir ajustes restringidos" en Info de la app.
 */
class StreamSyncAccessibilityService : AccessibilityService() {

    companion object {
        @Volatile
        var instance: StreamSyncAccessibilityService? = null
            private set

        fun isEnabled(): Boolean = instance != null
    }

    private var activePath: Path? = null
    private var downX: Float = 0f
    private var downY: Float = 0f
    private var downAtMs: Long = 0L

    override fun onServiceConnected() {
        super.onServiceConnected()
        instance = this
    }

    override fun onAccessibilityEvent(event: AccessibilityEvent?) = Unit

    override fun onInterrupt() = Unit

    override fun onDestroy() {
        if (instance === this) {
            instance = null
        }
        super.onDestroy()
    }

    private fun screenBounds(): Pair<Int, Int> {
        val wm = getSystemService(Context.WINDOW_SERVICE) as WindowManager
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            val bounds = wm.currentWindowMetrics.bounds
            bounds.width().coerceAtLeast(1) to bounds.height().coerceAtLeast(1)
        } else {
            val metrics = DisplayMetrics()
            @Suppress("DEPRECATION")
            wm.defaultDisplay.getRealMetrics(metrics)
            metrics.widthPixels.coerceAtLeast(1) to metrics.heightPixels.coerceAtLeast(1)
        }
    }

    fun executeTouch(action: String, nx: Float, ny: Float, dy: Float = 0f): Boolean {
        val (w, h) = screenBounds()
        val x = (nx.coerceIn(0f, 1f) * w).coerceIn(1f, (w - 1).toFloat())
        val y = (ny.coerceIn(0f, 1f) * h).coerceIn(1f, (h - 1).toFloat())

        return when (action.uppercase()) {
            "DOWN" -> {
                downX = x
                downY = y
                downAtMs = System.currentTimeMillis()
                activePath = Path().apply { moveTo(x, y) }
                true
            }
            "MOVE" -> {
                activePath?.lineTo(x, y)
                true
            }
            "UP" -> {
                val elapsed = (System.currentTimeMillis() - downAtMs).coerceIn(35L, 650L)
                val path = activePath ?: Path().apply { moveTo(x, y) }
                path.lineTo(x, y)
                val stroke = GestureDescription.StrokeDescription(path, 0L, elapsed)
                activePath = null
                dispatchGesture(GestureDescription.Builder().addStroke(stroke).build(), null, null)
            }
            "TAP" -> {
                val path = Path().apply { moveTo(x, y) }
                val stroke = GestureDescription.StrokeDescription(path, 0L, 45L)
                dispatchGesture(GestureDescription.Builder().addStroke(stroke).build(), null, null)
            }
            "RIGHT_CLICK", "LONG_PRESS" -> {
                val path = Path().apply { moveTo(x, y) }
                val stroke = GestureDescription.StrokeDescription(path, 0L, 600L)
                dispatchGesture(GestureDescription.Builder().addStroke(stroke).build(), null, null)
            }
            "SCROLL" -> {
                val deltaPx = (dy * 1.8f).coerceIn(-h * 0.45f, h * 0.45f)
                val targetY = (y - deltaPx).coerceIn(10f, (h - 10).toFloat())
                val path = Path().apply {
                    moveTo(x, y)
                    lineTo(x, targetY)
                }
                val stroke = GestureDescription.StrokeDescription(path, 0L, 220L)
                dispatchGesture(GestureDescription.Builder().addStroke(stroke).build(), null, null)
            }
            else -> false
        }
    }

    fun executeNav(action: String): Boolean {
        val audio = getSystemService(Context.AUDIO_SERVICE) as AudioManager
        return when (action.uppercase()) {
            "BACK" -> performGlobalAction(GLOBAL_ACTION_BACK)
            "HOME" -> performGlobalAction(GLOBAL_ACTION_HOME)
            "RECENTS", "MENU" -> performGlobalAction(GLOBAL_ACTION_RECENTS)
            "NOTIFICATIONS" -> performGlobalAction(GLOBAL_ACTION_NOTIFICATIONS)
            "QUICK_SETTINGS" -> performGlobalAction(GLOBAL_ACTION_QUICK_SETTINGS)
            "POWER" -> if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                performGlobalAction(GLOBAL_ACTION_LOCK_SCREEN)
            } else {
                performGlobalAction(GLOBAL_ACTION_POWER_DIALOG)
            }
            "VOL_UP" -> {
                audio.adjustStreamVolume(AudioManager.STREAM_MUSIC, AudioManager.ADJUST_RAISE, AudioManager.FLAG_SHOW_UI)
                true
            }
            "VOL_DOWN" -> {
                audio.adjustStreamVolume(AudioManager.STREAM_MUSIC, AudioManager.ADJUST_LOWER, AudioManager.FLAG_SHOW_UI)
                true
            }
            else -> false
        }
    }

    fun executeDPad(action: String): Boolean {
        val (w, h) = screenBounds()
        val cx = w * 0.5f
        val cy = h * 0.5f
        return when (action.uppercase()) {
            "UP" -> swipe(cx, cy + h * 0.14f, cx, cy - h * 0.14f)
            "DOWN" -> swipe(cx, cy - h * 0.14f, cx, cy + h * 0.14f)
            "LEFT" -> swipe(cx + w * 0.22f, cy, cx - w * 0.22f, cy)
            "RIGHT" -> swipe(cx - w * 0.22f, cy, cx + w * 0.22f, cy)
            "CENTER", "OK" -> executeTouch("TAP", 0.5f, 0.5f)
            "PLAY_PAUSE" -> {
                val audio = getSystemService(Context.AUDIO_SERVICE) as AudioManager
                audio.dispatchMediaKeyEvent(KeyEvent(KeyEvent.ACTION_DOWN, KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE))
                audio.dispatchMediaKeyEvent(KeyEvent(KeyEvent.ACTION_UP, KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE))
                true
            }
            else -> false
        }
    }

    fun executeText(text: String): Boolean {
        val focused = rootInActiveWindow?.findFocus(AccessibilityNodeInfo.FOCUS_INPUT) ?: return false
        val current = focused.text?.toString().orEmpty()
        val nextText = if (current == focused.hintText?.toString()) text else current + text
        val args = Bundle().apply {
            putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE, nextText)
        }
        return focused.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT, args)
    }

    fun executeKey(key: String): Boolean {
        val focused = rootInActiveWindow?.findFocus(AccessibilityNodeInfo.FOCUS_INPUT)
        return when (key.uppercase()) {
            "BACKSPACE" -> {
                val text = focused?.text?.toString().orEmpty()
                if (focused != null && text.isNotEmpty()) {
                    val args = Bundle().apply {
                        putCharSequence(
                            AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE,
                            text.dropLast(1)
                        )
                    }
                    focused.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT, args)
                } else {
                    false
                }
            }
            "ENTER" -> {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R && focused != null) {
                    focused.performAction(AccessibilityNodeInfo.AccessibilityAction.ACTION_IME_ENTER.id)
                } else {
                    focused?.performAction(AccessibilityNodeInfo.ACTION_CLICK) ?: false
                }
            }
            "ESPACIO", "SPACE" -> executeText(" ")
            "ESC" -> performGlobalAction(GLOBAL_ACTION_BACK)
            else -> false
        }
    }

    fun syncClipboard(content: String) {
        val clipboard = getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
        clipboard.setPrimaryClip(ClipData.newPlainText("StreamSync", content))
    }

    private fun swipe(x1: Float, y1: Float, x2: Float, y2: Float): Boolean {
        val path = Path().apply {
            moveTo(x1, y1)
            lineTo(x2, y2)
        }
        val stroke = GestureDescription.StrokeDescription(path, 0L, 180L)
        return dispatchGesture(GestureDescription.Builder().addStroke(stroke).build(), null, null)
    }
}
