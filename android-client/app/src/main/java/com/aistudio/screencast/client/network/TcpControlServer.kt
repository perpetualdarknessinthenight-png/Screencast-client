package com.aistudio.screencast.client.network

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
 * Servidor de control remoto TCP 45454 compatible con ScreenCast Studio Client y Electron.
 * Ejecuta acciones reales vía StreamSyncAccessibilityService y responde con identidad (name, ip, port)
 * y confirmación de ejecución para diagnóstico en tiempo real.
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

        // Enviar identidad StreamSync al instante para que el cliente muestre IP, Puerto y Nombre exactos
        writer.write("HELLO $deviceName\n")
        writer.flush()

        var line: String?
        while (reader.readLine().also { line = it } != null) {
            val raw = line?.trim() ?: continue
            if (raw.isEmpty()) continue

            val executed = runCatching {
                val json = JSONObject(raw)
                dispatchPacket(json)
            }.getOrDefault(false)

            writer.write("ACK ${if (executed) "EXECUTED" else "NEEDS_ACCESSIBILITY"} $raw\n")
            writer.flush()
        }
    }

    private fun dispatchPacket(json: JSONObject): Boolean {
        val service = StreamSyncAccessibilityService.instance
        val type = json.optString("type")

        val ok = when (type) {
            "TOUCH" -> {
                val action = json.optString("action")
                val nx = json.optDouble("x", 0.5).toFloat()
                val ny = json.optDouble("y", 0.5).toFloat()
                val dy = json.optDouble("dy", 0.0).toFloat()
                service?.executeTouch(action, nx, ny, dy) ?: false
            }
            "NAV" -> service?.executeNav(json.optString("action")) ?: false
            "DPAD" -> service?.executeDPad(json.optString("action")) ?: false
            "TEXT" -> service?.executeText(json.optString("text")) ?: false
            "KEY" -> service?.executeKey(json.optString("key")) ?: false
            "CLIPBOARD" -> {
                val content = json.optString("content")
                if (service != null) {
                    mainHandler.post { service.syncClipboard(content) }
                    true
                } else {
                    false
                }
            }
            "QUALITY" -> {
                val video = json.optJSONObject("video")
                if (video != null) {
                    mainHandler.post {
                        onQualityUpdate(video.optInt("fps", 60), video.optInt("bitrateMbps", 10))
                    }
                    true
                } else {
                    false
                }
            }
            else -> false
        }

        mainHandler.post {
            onActionStatus("$type:${json.optString("action", "OK")}", ok)
        }
        return ok
    }

    fun stop() {
        serverSocket?.close()
        scope.cancel()
    }
}
