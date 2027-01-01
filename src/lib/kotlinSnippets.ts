export const KOTLIN_WEBRTC_CLIENT_SNIPPET = `package com.aistudio.screencast.client.webrtc

import kotlinx.coroutines.*
import kotlinx.coroutines.flow.*
import org.json.JSONObject
import org.webrtc.*
import java.util.concurrent.atomic.AtomicInteger
import kotlin.math.*

/**
 * Cliente WebRTC de baja latencia para Android (Kotlin) con reconexión automática
 * y cambio dinámico de resolución, bitrate y códec sobre la marcha.
 */
class WebRtcStreamClient(
    private val context: android.content.Context,
    private val signalingClient: WebRtcSignalingClient,
    private val eglBase: EglBase = EglBase.create()
) {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private val _metrics = MutableStateFlow(StreamMetricsSnapshot())
    val metrics: StateFlow<StreamMetricsSnapshot> = _metrics.asStateFlow()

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
        applyCodecPreference(pc, codec)
        renegotiateOffer(pc)
    }

    private fun scheduleAutoReconnect(sessionId: String) {
        scope.launch {
            val attempt = reconnectAttempt.incrementAndGet()
            val delayMs = min(12_000L, (750.0 * 2.0.pow((attempt - 1).toDouble())).toLong())
            _metrics.value = _metrics.value.copy(
                connectionState = WebRtcConnectionState.RECONNECTING,
                reconnectAttempt = attempt
            )
            delay(delayMs)
            if (!manualDisconnect) {
                peerConnection?.restartIce()
                createPeerConnection(sessionId)
            }
        }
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
        modifier = Modifier.fillMaxSize().background(Color(0xFF090E1A)).padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(16.dp)
    ) {
        // Visor de video WebRTC hardware-accelerated
        SurfaceViewRendererHost(remoteVideoTrack, eglContext)

        // Métricas en tiempo real: FPS actual, Tasa de bits y Latencia RTT
        Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            MetricTile("FPS actual", "\${metrics.currentFps}", "fps", Modifier.weight(1f))
            MetricTile("Tasa de bits", String.format("%.1f", metrics.bitrateMbps), "Mbps", Modifier.weight(1f))
            MetricTile("Latencia RTT", "\${metrics.latencyMs}", "ms", Modifier.weight(1f))
        }

        // Selector de Resolución y Códec sobre la marcha (sin cortar el stream)
        ResolutionChipsRow(metrics.activeResolution, onSelectResolution)
        CodecChipsRow(metrics.activeCodec, onSelectCodec)
        BitrateSlider(onBitrateChange)
    }
}`;

export const KOTLIN_TCP_SERVER_SNIPPET = `package com.aistudio.screencast.network

import android.accessibilityservice.AccessibilityService
import android.accessibilityservice.GestureDescription
import android.graphics.Path
import kotlinx.coroutines.*
import org.json.JSONObject
import java.io.BufferedReader
import java.io.InputStreamReader
import java.net.ServerSocket
import java.net.Socket

/**
 * Servidor de control remoto TCP 45454 compatible con ScreenCast Studio Client.
 * Recibe comandos TOUCH, DPAD, NAV, TEXT y QUALITY en JSON delimitado por salto de línea.
 */
class TcpControlServer(
    private val port: Int = 45454,
    private val accessibilityService: AccessibilityService?,
    private val screenWidth: Int,
    private val screenHeight: Int,
    private val onQualityUpdate: (fps: Int, bitrateMbps: Int) -> Unit,
    private val onClipboardSync: (String) -> Unit
) {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private var serverSocket: ServerSocket? = null
    private var currentPath: Path? = null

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
        val reader = BufferedReader(InputStreamReader(socket.getInputStream()))
        var line: String?
        while (reader.readLine().also { line = it } != null) {
            val raw = line ?: continue
            runCatching { JSONObject(raw) }.onSuccess { json ->
                dispatchPacket(json)
            }
        }
    }

    private fun dispatchPacket(json: JSONObject) {
        when (json.optString("type")) {
            "TOUCH" -> {
                val action = json.optString("action")
                val nx = json.optDouble("x", 0.5).toFloat().coerceIn(0f, 1f)
                val ny = json.optDouble("y", 0.5).toFloat().coerceIn(0f, 1f)
                val px = nx * screenWidth
                val py = ny * screenHeight
                injectGesture(action, px, py)
            }
            "NAV" -> {
                val action = json.optString("action")
                val globalAction = when (action) {
                    "BACK" -> AccessibilityService.GLOBAL_ACTION_BACK
                    "HOME" -> AccessibilityService.GLOBAL_ACTION_HOME
                    "RECENTS" -> AccessibilityService.GLOBAL_ACTION_RECENTS
                    else -> null
                }
                if (globalAction != null) {
                    accessibilityService?.performGlobalAction(globalAction)
                }
            }
            "QUALITY" -> {
                val video = json.optJSONObject("video") ?: return
                onQualityUpdate(
                    video.optInt("fps", 60),
                    video.optInt("bitrateMbps", 10)
                )
            }
            "CLIPBOARD" -> {
                onClipboardSync(json.optString("content"))
            }
        }
    }

    private fun injectGesture(action: String, x: Float, y: Float) {
        val service = accessibilityService ?: return
        when (action) {
            "DOWN" -> currentPath = Path().apply { moveTo(x, y) }
            "MOVE" -> currentPath?.lineTo(x, y)
            "UP" -> {
                val path = currentPath ?: Path().apply { moveTo(x, y) }
                val gesture = GestureDescription.Builder()
                    .addStroke(GestureDescription.StrokeDescription(path, 0L, 45L))
                    .build()
                service.dispatchGesture(gesture, null, null)
                currentPath = null
            }
        }
    }

    fun stop() {
        serverSocket?.close()
        scope.cancel()
    }
}`;

export const KOTLIN_WS_STREAMER_SNIPPET = `package com.aistudio.screencast.stream

import android.media.MediaCodec
import android.media.MediaCodecInfo
import android.media.MediaFormat
import android.view.Surface
import okhttp3.*
import okio.ByteString

/**
 * Cliente WebSocket para enviar frames H.264 / JPEG de baja latencia al Studio Bridge.
 * Conecta a ws://<HOST_IP>:3000/ws?role=android-host&deviceId=xiaomi-14-pro
 */
class WebSocketVideoPublisher(
    private val serverWsUrl: String
) {
    private val client = OkHttpClient()
    private var webSocket: WebSocket? = null

    fun connect() {
        val request = Request.Builder().url(serverWsUrl).build()
        webSocket = client.newWebSocket(request, object : WebSocketListener() {
            override fun onMessage(webSocket: WebSocket, text: String) {
                // Comandos TOUCH / KEY / DPAD reenviados desde el cliente web
            }
        })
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

export const ADB_REVERSE_COMMANDS = `# Reenvío rápido por USB (ADB) para pruebas sin latencia Wi-Fi
adb reverse tcp:3000 tcp:3000
adb forward tcp:45454 tcp:45454

# Verificar servicio de Accesibilidad ScreenCast
adb shell settings get secure enabled_accessibility_services

# Consultar métricas de red Wi-Fi / RSSI en el dispositivo
adb shell dumpsys wifi | grep -E "SSID|RSSI|Link speed"`;
