package com.aistudio.screencast.client.webrtc

import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.SharedFlow
import kotlinx.coroutines.flow.asSharedFlow
import kotlinx.coroutines.launch
import okhttp3.*
import org.json.JSONObject
import java.util.concurrent.TimeUnit

/**
 * Cliente de señalización WebSocket para enlazar SDP/ICE y reconfiguración WebRTC
 * contra el puente ScreenCast Studio (/ws?role=android-host).
 */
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
}
