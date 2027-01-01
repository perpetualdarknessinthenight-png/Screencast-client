export interface SdkFileEntry {
  id: string;
  label: string;
  filename: string;
  zipPath: string;
  description: string;
  content: string;
}

export const KOTLIN_ACCESSIBILITY_SERVICE = `package com.aistudio.screencast.client.service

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
 */
class StreamSyncAccessibilityService : AccessibilityService() {

    companion object {
        @Volatile
        var instance: StreamSyncAccessibilityService? = null
            private set

        fun isEnabled(): Boolean = instance != null
    }

    private var activePath: Path? = null
    private var downAtMs: Long = 0L

    override fun onServiceConnected() {
        super.onServiceConnected()
        instance = this
    }

    override fun onAccessibilityEvent(event: AccessibilityEvent?) = Unit
    override fun onInterrupt() = Unit

    override fun onDestroy() {
        if (instance === this) instance = null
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
                val stroke = GestureDescription.StrokeDescription(Path().apply { moveTo(x, y) }, 0L, 45L)
                dispatchGesture(GestureDescription.Builder().addStroke(stroke).build(), null, null)
            }
            "RIGHT_CLICK", "LONG_PRESS" -> {
                val stroke = GestureDescription.StrokeDescription(Path().apply { moveTo(x, y) }, 0L, 600L)
                dispatchGesture(GestureDescription.Builder().addStroke(stroke).build(), null, null)
            }
            "SCROLL" -> {
                val deltaPx = (dy * 1.8f).coerceIn(-h * 0.45f, h * 0.45f)
                val targetY = (y - deltaPx).coerceIn(10f, (h - 10).toFloat())
                val path = Path().apply { moveTo(x, y); lineTo(x, targetY) }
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
        val args = Bundle().apply {
            putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE, current + text)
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
                        putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE, text.dropLast(1))
                    }
                    focused.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT, args)
                } else false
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
        val path = Path().apply { moveTo(x1, y1); lineTo(x2, y2) }
        val stroke = GestureDescription.StrokeDescription(path, 0L, 180L)
        return dispatchGesture(GestureDescription.Builder().addStroke(stroke).build(), null, null)
    }
}`;

export const KOTLIN_QR_HELPER = `package com.aistudio.screencast.client.pairing

/**
 * Formato oficial QR StreamSync:
 *   StreamSync:<DeviceName>:<IP>:<Port>
 * Ejemplo:
 *   StreamSync:StreamSync-25100RA69G:192.168.1.95:45454
 */
data class StreamSyncPairingEndpoint(
    val name: String,
    val ip: String,
    val port: Int = 45454
) {
    fun toQrPayload(): String = "StreamSync:\${name.trim().replace(":", "-")}:\${ip.trim()}:$port"

    companion object {
        fun parseQrPayload(raw: String): StreamSyncPairingEndpoint? {
            val trimmed = raw.trim()
            if (!trimmed.startsWith("StreamSync:", ignoreCase = true)) return null
            val parts = trimmed.split(":")
            if (parts.size < 4) return null
            val port = parts.last().toIntOrNull() ?: return null
            val ip = parts[parts.size - 2].trim()
            val name = parts.subList(1, parts.size - 2).joinToString(":").trim()
            if (ip.isEmpty() || port !in 1..65535) return null
            return StreamSyncPairingEndpoint(name.ifEmpty { "StreamSync-$ip" }, ip, port)
        }
    }
}`;

export const KOTLIN_TCP_SERVER_SNIPPET = `package com.aistudio.screencast.client.network

import android.os.Handler
import android.os.Looper
import com.aistudio.screencast.client.service.StreamSyncAccessibilityService
import kotlinx.coroutines.*
import org.json.JSONObject
import java.io.BufferedReader
import java.io.BufferedWriter
import java.io.InputStreamReader
import java.io.OutputStreamWriter
import java.net.ServerSocket
import java.net.Socket

/**
 * Servidor TCP 45454 completo compatible con ScreenCast Studio Client / Electron.
 * Ejecuta TOUCH, SCROLL, DPAD, NAV, TEXT, KEY, CLIPBOARD y QUALITY en el dispositivo real.
 */
class TcpControlServer(
    private val deviceName: String,
    private val port: Int = 45454,
    private val onQualityUpdate: (fps: Int, bitrateMbps: Int) -> Unit,
    private val onActionStatus: (summary: String, executed: Boolean) -> Unit
) {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private val mainHandler = Handler(Looper.getMainLooper())
    private var serverSocket: ServerSocket? = null

    fun start() {
        scope.launch {
            serverSocket = ServerSocket(port)
            while (isActive) {
                val client = serverSocket?.accept() ?: break
                launch { handleClient(client) }
            }
        }
    }

    private suspend fun handleClient(socket: Socket) = withContext(Dispatchers.IO) {
        socket.tcpNoDelay = true
        val writer = BufferedWriter(OutputStreamWriter(socket.getOutputStream()))
        val reader = BufferedReader(InputStreamReader(socket.getInputStream()))

        writer.write("HELLO $deviceName\\n")
        writer.flush()

        var line: String?
        while (reader.readLine().also { line = it } != null) {
            val raw = line?.trim() ?: continue
            if (raw.isEmpty()) continue
            val executed = runCatching { dispatchPacket(JSONObject(raw)) }.getOrDefault(false)
            writer.write("ACK \${if (executed) "EXECUTED" else "NEEDS_ACCESSIBILITY"} $raw\\n")
            writer.flush()
        }
    }

    private fun dispatchPacket(json: JSONObject): Boolean {
        val service = StreamSyncAccessibilityService.instance
        val type = json.optString("type")
        val ok = when (type) {
            "TOUCH" -> service?.executeTouch(
                json.optString("action"),
                json.optDouble("x", 0.5).toFloat(),
                json.optDouble("y", 0.5).toFloat(),
                json.optDouble("dy", 0.0).toFloat()
            ) ?: false
            "NAV" -> service?.executeNav(json.optString("action")) ?: false
            "DPAD" -> service?.executeDPad(json.optString("action")) ?: false
            "TEXT" -> service?.executeText(json.optString("text")) ?: false
            "KEY" -> service?.executeKey(json.optString("key")) ?: false
            "CLIPBOARD" -> {
                if (service != null) {
                    mainHandler.post { service.syncClipboard(json.optString("content")) }
                    true
                } else false
            }
            "QUALITY" -> {
                val video = json.optJSONObject("video")
                if (video != null) {
                    mainHandler.post { onQualityUpdate(video.optInt("fps", 60), video.optInt("bitrateMbps", 10)) }
                    true
                } else false
            }
            else -> false
        }
        mainHandler.post { onActionStatus("$type:\${json.optString("action", "OK")}", ok) }
        return ok
    }

    fun stop() {
        serverSocket?.close()
        scope.cancel()
    }
}`;

export const KOTLIN_WEBRTC_CLIENT_SNIPPET = `package com.aistudio.screencast.client.webrtc

import android.content.Context
import kotlinx.coroutines.*
import kotlinx.coroutines.flow.*
import org.json.JSONObject
import org.webrtc.*
import java.util.concurrent.atomic.AtomicInteger
import kotlin.math.*

enum class StreamResolution(val label: String, val width: Int, val height: Int) {
    HD_720P("720p", 1280, 720),
    FHD_1080P("1080p", 1920, 1080),
    QHD_1440P("1440p", 2560, 1440)
}

enum class StreamCodec(val label: String, val mimeType: String) {
    H264_LL("H.264 LL", "video/H264"),
    H265_HEVC("H.265 HEVC", "video/H265"),
    VP9("VP9", "video/VP9"),
    AV1("AV1", "video/AV1")
}

class WebRtcStreamClient(
    private val context: Context,
    private val signalingClient: WebRtcSignalingClient,
    private val eglBase: EglBase = EglBase.create()
) {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private val reconnectAttempt = AtomicInteger(0)
    private var manualDisconnect = false
    private var peerConnection: PeerConnection? = null

    fun updateStreamProfileOnTheFly(
        resolution: StreamResolution,
        codec: StreamCodec,
        bitrateMbps: Int,
        fps: Int
    ) {
        val pc = peerConnection ?: return
        pc.senders.firstOrNull { it.track()?.kind() == "video" }?.let { sender ->
            val params = sender.parameters
            params.encodings.forEach { enc ->
                enc.maxBitrateBps = bitrateMbps.coerceIn(2, 50) * 1_000_000
                enc.maxFramerate = fps.coerceIn(30, 120)
                enc.scaleResolutionDownBy = if (resolution == StreamResolution.HD_720P) 2.0 else 1.0
            }
            sender.parameters = params
        }
    }

    private fun scheduleAutoReconnect(sessionId: String) {
        scope.launch {
            val attempt = reconnectAttempt.incrementAndGet()
            val delayMs = min(12_000L, (750.0 * 2.0.pow((attempt - 1).toDouble())).toLong())
            delay(delayMs)
            if (!manualDisconnect) {
                peerConnection?.restartIce()
            }
        }
    }
}`;

export const KOTLIN_WEBRTC_SIGNALING_SNIPPET = `package com.aistudio.screencast.client.webrtc

import kotlinx.coroutines.*
import kotlinx.coroutines.flow.*
import okhttp3.*
import org.json.JSONObject
import java.util.concurrent.TimeUnit

class WebRtcSignalingClient(
    private val serverBaseWsUrl: String
) {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private val httpClient = OkHttpClient.Builder()
        .pingInterval(10, TimeUnit.SECONDS)
        .readTimeout(0, TimeUnit.MILLISECONDS)
        .build()

    private var webSocket: WebSocket? = null
    private val _incomingMessages = MutableSharedFlow<JSONObject>(extraBufferCapacity = 32)
    val incomingMessages: SharedFlow<JSONObject> = _incomingMessages.asSharedFlow()

    fun connect(sessionId: String) {
        disconnect()
        val url = "$serverBaseWsUrl/ws?role=android-host&deviceId=$sessionId"
        val request = Request.Builder().url(url).build()
        webSocket = httpClient.newWebSocket(request, object : WebSocketListener() {
            override fun onMessage(webSocket: WebSocket, text: String) {
                runCatching { JSONObject(text) }.onSuccess { json ->
                    scope.launch { _incomingMessages.emit(json) }
                }
            }
        })
    }

    fun sendJson(payload: JSONObject) {
        webSocket?.send(payload.toString())
    }

    fun disconnect() {
        webSocket?.close(1000, "Client closed")
        webSocket = null
    }
}`;

export const JETPACK_COMPOSE_METRICS_SNIPPET = `@Composable
fun StreamMetricsScreen(
    metrics: StreamMetricsSnapshot,
    remoteVideoTrack: VideoTrack?,
    eglContext: EglBase.Context,
    onSelectResolution: (StreamResolution) -> Unit,
    onSelectCodec: (StreamCodec) -> Unit,
    onBitrateChange: (Int) -> Unit,
    onToggleConnect: () -> Unit
) {
    Column(
        modifier = Modifier.fillMaxSize().background(Color(0xFF04070F)).padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(16.dp)
    ) {
        SurfaceViewRendererHost(remoteVideoTrack, eglContext)
        Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            MetricTile("FPS actual", "\${metrics.currentFps}", "fps", Modifier.weight(1f))
            MetricTile("Tasa de bits", String.format("%.1f", metrics.bitrateMbps), "Mbps", Modifier.weight(1f))
            MetricTile("Latencia RTT", "\${metrics.latencyMs}", "ms", Modifier.weight(1f))
        }
        ResolutionChipsRow(metrics.activeResolution, onSelectResolution)
        CodecChipsRow(metrics.activeCodec, onSelectCodec)
        BitrateSlider(onBitrateChange)
    }
}`;

export const KOTLIN_WS_STREAMER_SNIPPET = `package com.aistudio.screencast.stream

import android.media.MediaCodec
import android.media.MediaCodecInfo
import android.media.MediaFormat
import android.view.Surface
import okhttp3.*
import okio.ByteString

class WebSocketVideoPublisher(
    private val serverWsUrl: String
) {
    private val client = OkHttpClient()
    private var webSocket: WebSocket? = null

    fun connect() {
        val request = Request.Builder().url(serverWsUrl).build()
        webSocket = client.newWebSocket(request, object : WebSocketListener() {})
    }

    fun createLowLatencyEncoderSurface(
        width: Int = 1080,
        height: Int = 2400,
        fps: Int = 60,
        bitrateMbps: Int = 10
    ): Surface {
        val format = MediaFormat.createVideoFormat(MediaFormat.MIMETYPE_VIDEO_AVC, width, height).apply {
            setInteger(MediaFormat.KEY_COLOR_FORMAT, MediaCodecInfo.CodecCapabilities.COLOR_FormatSurface)
            setInteger(MediaFormat.KEY_BIT_RATE, bitrateMbps * 1_000_000)
            setInteger(MediaFormat.KEY_FRAME_RATE, fps)
            setInteger(MediaFormat.KEY_I_FRAME_INTERVAL, 1)
            setInteger(MediaFormat.KEY_LATENCY, 0)
        }
        val codec = MediaCodec.createEncoderByType(MediaFormat.MIMETYPE_VIDEO_AVC)
        codec.configure(format, null, null, MediaCodec.CONFIGURE_FLAG_ENCODE)
        val surface = codec.createInputSurface()
        codec.start()
        return surface
    }

    fun sendFrameChunk(bytes: ByteArray) {
        webSocket?.send(ByteString.of(*bytes))
    }

    fun disconnect() {
        webSocket?.close(1000, "Session ended")
    }
}`;

export const ANDROID_MANIFEST_XML = `<!-- Agrega esto en AndroidManifest.xml y res/xml/screencast_accessibility_config.xml -->
<uses-permission android:name="android.permission.INTERNET" />
<uses-permission android:name="android.permission.ACCESS_NETWORK_STATE" />
<uses-permission android:name="android.permission.ACCESS_WIFI_STATE" />
<uses-permission android:name="android.permission.FOREGROUND_SERVICE" />

<service
    android:name=".client.service.StreamSyncAccessibilityService"
    android:exported="true"
    android:permission="android.permission.BIND_ACCESSIBILITY_SERVICE">
    <intent-filter>
        <action android:name="android.accessibilityservice.AccessibilityService" />
    </intent-filter>
    <meta-data
        android:name="android.accessibilityservice"
        android:resource="@xml/screencast_accessibility_config" />
</service>

<!-- res/xml/screencast_accessibility_config.xml -->
<accessibility-service xmlns:android="http://schemas.android.com/apk/res/android"
    android:accessibilityEventTypes="typeAllMask"
    android:accessibilityFeedbackType="feedbackGeneric"
    android:accessibilityFlags="flagDefault|flagRetrieveInteractiveWindows"
    android:canPerformGestures="true"
    android:canRetrieveWindowContent="true"
    android:notificationTimeout="50" />`;

export const ANDROID_GRADLE_KTS = `plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
    id("org.jetbrains.kotlin.plugin.compose")
}

android {
    namespace = "com.aistudio.screencast.client"
    compileSdk = 35
    defaultConfig {
        applicationId = "com.aistudio.screencast.client"
        minSdk = 26
        targetSdk = 35
    }
    buildFeatures { compose = true }
}

dependencies {
    implementation(platform("androidx.compose:compose-bom:2025.02.00"))
    implementation("androidx.compose.material3:material3")
    implementation("io.getstream:stream-webrtc-android:1.3.8")
    implementation("com.squareup.okhttp3:okhttp:4.12.0")
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-android:1.9.0")
}`;

export const ADB_REVERSE_COMMANDS = `# 1. Reenvío USB o ADB Wi-Fi (permite ejecutar gestos incluso sin Accesibilidad HyperOS)
adb tcpip 5555
adb connect 192.168.1.95:5555
adb reverse tcp:3000 tcp:3000
adb forward tcp:45454 tcp:45454

# 2. Activar servicio de Accesibilidad ScreenCast vía ADB
adb shell settings put secure enabled_accessibility_services com.aistudio.screencast/com.aistudio.screencast.client.service.StreamSyncAccessibilityService
adb shell settings put secure accessibility_enabled 1

# 3. Consultar métricas de red Wi-Fi en el dispositivo
adb shell dumpsys wifi | grep -E "SSID|RSSI|Link speed"`;

export const SDK_BUNDLE_FILES: SdkFileEntry[] = [
  {
    id: 'accessibility',
    label: 'AccessibilityService.kt',
    filename: 'StreamSyncAccessibilityService.kt',
    zipPath: 'screencast-sdk/app/src/main/java/com/aistudio/screencast/client/service/StreamSyncAccessibilityService.kt',
    description: 'Ejecuta toques, scroll, D-Pad, texto y navegación real del sistema Android.',
    content: KOTLIN_ACCESSIBILITY_SERVICE,
  },
  {
    id: 'tcp',
    label: 'TcpControlServer.kt',
    filename: 'TcpControlServer.kt',
    zipPath: 'screencast-sdk/app/src/main/java/com/aistudio/screencast/client/network/TcpControlServer.kt',
    description: 'Servidor TCP 45454 con saludo HELLO <Name> y despacho real a Accesibilidad.',
    content: KOTLIN_TCP_SERVER_SNIPPET,
  },
  {
    id: 'qr',
    label: 'StreamSyncQrHelper.kt',
    filename: 'StreamSyncQrHelper.kt',
    zipPath: 'screencast-sdk/app/src/main/java/com/aistudio/screencast/client/pairing/StreamSyncQrHelper.kt',
    description: 'Generador y parser oficial QR StreamSync:<Nombre>:<IP>:<Puerto>.',
    content: KOTLIN_QR_HELPER,
  },
  {
    id: 'webrtc',
    label: 'WebRtcStreamClient.kt',
    filename: 'WebRtcStreamClient.kt',
    zipPath: 'screencast-sdk/app/src/main/java/com/aistudio/screencast/client/webrtc/WebRtcStreamClient.kt',
    description: 'Cliente WebRTC con audio/video de baja latencia y reconexión automática.',
    content: KOTLIN_WEBRTC_CLIENT_SNIPPET,
  },
  {
    id: 'signaling',
    label: 'WebRtcSignaling.kt',
    filename: 'WebRtcSignalingClient.kt',
    zipPath: 'screencast-sdk/app/src/main/java/com/aistudio/screencast/client/webrtc/WebRtcSignalingClient.kt',
    description: 'Señalización SDP/ICE vía OkHttp WebSocket hacia ScreenCast Studio.',
    content: KOTLIN_WEBRTC_SIGNALING_SNIPPET,
  },
  {
    id: 'compose',
    label: 'ComposeMetrics.kt',
    filename: 'StreamMetricsScreen.kt',
    zipPath: 'screencast-sdk/app/src/main/java/com/aistudio/screencast/client/ui/StreamMetricsScreen.kt',
    description: 'Pantalla Jetpack Compose con FPS, bitrate, RTT y selector de códec en vivo.',
    content: JETPACK_COMPOSE_METRICS_SNIPPET,
  },
  {
    id: 'ws',
    label: 'WebSocketVideo.kt',
    filename: 'WebSocketVideoPublisher.kt',
    zipPath: 'screencast-sdk/app/src/main/java/com/aistudio/screencast/client/stream/WebSocketVideoPublisher.kt',
    description: 'Publicador MediaCodec Surface H.264 de baja latencia por WebSocket.',
    content: KOTLIN_WS_STREAMER_SNIPPET,
  },
  {
    id: 'manifest',
    label: 'AndroidManifest.xml',
    filename: 'AndroidManifest_StreamSync.xml',
    zipPath: 'screencast-sdk/app/src/main/AndroidManifest_StreamSync.xml',
    description: 'Permisos de red y declaración obligatoria del servicio canPerformGestures.',
    content: ANDROID_MANIFEST_XML,
  },
  {
    id: 'gradle',
    label: 'build.gradle.kts',
    filename: 'build.gradle.kts',
    zipPath: 'screencast-sdk/app/build.gradle.kts',
    description: 'Dependencias Compose Material3, stream-webrtc-android y OkHttp.',
    content: ANDROID_GRADLE_KTS,
  },
  {
    id: 'adb',
    label: 'ADB / USB',
    filename: 'adb-setup.sh',
    zipPath: 'screencast-sdk/scripts/adb-setup.sh',
    description: 'Comandos ADB Wi-Fi, reenvío de puertos y activación rápida de Accesibilidad.',
    content: ADB_REVERSE_COMMANDS,
  },
];
