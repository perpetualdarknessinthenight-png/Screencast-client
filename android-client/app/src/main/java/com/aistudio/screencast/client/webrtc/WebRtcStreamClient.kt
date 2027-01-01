package com.aistudio.screencast.client.webrtc

import android.content.Context
import kotlinx.coroutines.*
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import org.json.JSONObject
import org.webrtc.*
import java.util.concurrent.atomic.AtomicInteger
import kotlin.math.min
import kotlin.math.pow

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

enum class WebRtcConnectionState {
    DISCONNECTED,
    CONNECTING,
    CONNECTED,
    RECONNECTING,
    FAILED
}

data class StreamMetricsSnapshot(
    val currentFps: Int = 0,
    val bitrateMbps: Float = 0f,
    val latencyMs: Int = 0,
    val jitterMs: Float = 0f,
    val packetLossPct: Float = 0f,
    val activeResolution: StreamResolution = StreamResolution.FHD_1080P,
    val activeCodec: StreamCodec = StreamCodec.H264_LL,
    val connectionState: WebRtcConnectionState = WebRtcConnectionState.DISCONNECTED,
    val reconnectAttempt: Int = 0
)

/**
 * Cliente WebRTC de baja latencia para Android (Kotlin + Jetpack Compose).
 * Gestiona video/audio en tiempo real, estadísticas RTP (FPS, bitrate, RTT)
 * y reconexión automática con backoff exponencial.
 */
class WebRtcStreamClient(
    private val context: Context,
    private val signalingClient: WebRtcSignalingClient,
    private val eglBase: EglBase = EglBase.create()
) {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)

    private val _metrics = MutableStateFlow(StreamMetricsSnapshot())
    val metrics: StateFlow<StreamMetricsSnapshot> = _metrics.asStateFlow()

    private val _remoteVideoTrack = MutableStateFlow<VideoTrack?>(null)
    val remoteVideoTrack: StateFlow<VideoTrack?> = _remoteVideoTrack.asStateFlow()

    val rootEglContext: EglBase.Context get() = eglBase.eglBaseContext

    private var factory: PeerConnectionFactory? = null
    private var peerConnection: PeerConnection? = null
    private var localAudioTrack: AudioTrack? = null
    private var videoCapturer: VideoCapturer? = null
    private var statsJob: Job? = null
    private var reconnectJob: Job? = null

    private var lastBytesReceived = 0L
    private var lastStatsTimestampMs = 0L
    private val reconnectAttempt = AtomicInteger(0)
    private var manualDisconnect = false

    private var currentResolution = StreamResolution.FHD_1080P
    private var currentCodec = StreamCodec.H264_LL
    private var targetBitrateMbps = 10
    private var targetFps = 60

    fun initialize() {
        val initOptions = PeerConnectionFactory.InitializationOptions.builder(context)
            .setEnableInternalTracer(false)
            .createInitializationOptions()
        PeerConnectionFactory.initialize(initOptions)

        val encoderFactory = DefaultVideoEncoderFactory(eglBase.eglBaseContext, true, true)
        val decoderFactory = DefaultVideoDecoderFactory(eglBase.eglBaseContext)

        factory = PeerConnectionFactory.builder()
            .setVideoEncoderFactory(encoderFactory)
            .setVideoDecoderFactory(decoderFactory)
            .setOptions(PeerConnectionFactory.Options())
            .createPeerConnectionFactory()

        observeSignaling()
    }

    fun connect(sessionId: String) {
        manualDisconnect = false
        reconnectJob?.cancel()
        _metrics.value = _metrics.value.copy(connectionState = WebRtcConnectionState.CONNECTING)
        signalingClient.connect(sessionId)
        createPeerConnection(sessionId)
    }

    fun disconnect() {
        manualDisconnect = true
        reconnectJob?.cancel()
        statsJob?.cancel()
        peerConnection?.close()
        peerConnection = null
        _remoteVideoTrack.value = null
        signalingClient.disconnect()
        _metrics.value = _metrics.value.copy(
            connectionState = WebRtcConnectionState.DISCONNECTED,
            currentFps = 0,
            bitrateMbps = 0f,
            latencyMs = 0,
            reconnectAttempt = 0
        )
    }

    /**
     * Cambia resolución y códec sobre la marcha mediante renegociación RTP/SDP.
     */
    fun updateStreamProfileOnTheFly(
        resolution: StreamResolution = currentResolution,
        codec: StreamCodec = currentCodec,
        bitrateMbps: Int = targetBitrateMbps,
        fps: Int = targetFps
    ) {
        val resolutionChanged = resolution != currentResolution
        val codecChanged = codec != currentCodec
        currentResolution = resolution
        currentCodec = codec
        targetBitrateMbps = bitrateMbps.coerceIn(2, 50)
        targetFps = fps.coerceIn(30, 120)

        _metrics.value = _metrics.value.copy(
            activeResolution = currentResolution,
            activeCodec = currentCodec
        )

        val pc = peerConnection ?: return

        // 1. Ajuste dinámico de bitrate/FPS/escala sin cortar la sesión
        pc.senders.firstOrNull { it.track()?.kind() == MediaStreamTrack.VIDEO_TRACK_KIND }?.let { sender ->
            val params = sender.parameters
            val scaleDown = when (resolution) {
                StreamResolution.HD_720P -> 2.0
                StreamResolution.FHD_1080P -> 1.0
                StreamResolution.QHD_1440P -> 1.0
            }
            params.encodings.forEach { enc ->
                enc.maxBitrateBps = targetBitrateMbps * 1_000_000
                enc.maxFramerate = targetFps
                enc.scaleResolutionDownBy = scaleDown
            }
            sender.parameters = params
        }

        if (resolutionChanged) {
            videoCapturer?.changeCaptureFormat(resolution.width, resolution.height, targetFps)
        }

        // 2. Preferencia de códec en transceiver y renegociación SDP si cambió
        if (codecChanged) {
            applyCodecPreference(pc, codec)
            renegotiateOffer(pc)
        }

        signalingClient.sendJson(
            JSONObject().apply {
                put("type", "WEBRTC_RECONFIG")
                put("resolution", resolution.label)
                put("codec", codec.name)
                put("fps", targetFps)
                put("bitrateMbps", targetBitrateMbps)
            }
        )
    }

    private fun createPeerConnection(sessionId: String) {
        val rtcFactory = factory ?: return
        val iceServers = listOf(
            PeerConnection.IceServer.builder("stun:stun.l.google.com:19302").createIceServer()
        )
        val rtcConfig = PeerConnection.RTCConfiguration(iceServers).apply {
            sdpSemantics = PeerConnection.SdpSemantics.UNIFIED_PLAN
            continualGatheringPolicy = PeerConnection.ContinualGatheringPolicy.GATHER_CONTINUALLY
            bundlePolicy = PeerConnection.BundlePolicy.MAXBUNDLE
            rtcpMuxPolicy = PeerConnection.RtcpMuxPolicy.REQUIRE
            tcpCandidatePolicy = PeerConnection.TcpCandidatePolicy.DISABLED
        }

        peerConnection?.close()
        peerConnection = rtcFactory.createPeerConnection(rtcConfig, object : PeerConnection.Observer {
            override fun onIceCandidate(candidate: IceCandidate) {
                signalingClient.sendJson(
                    JSONObject().apply {
                        put("type", "WEBRTC_ICE")
                        put("sessionId", sessionId)
                        put("candidate", candidate.sdp)
                        put("sdpMid", candidate.sdpMid)
                        put("sdpMLineIndex", candidate.sdpMLineIndex)
                    }
                )
            }

            override fun onTrack(transceiver: RtpTransceiver) {
                val track = transceiver.receiver.track()
                if (track is VideoTrack) {
                    _remoteVideoTrack.value = track
                }
            }

            override fun onIceConnectionChange(newState: PeerConnection.IceConnectionState) {
                when (newState) {
                    PeerConnection.IceConnectionState.CONNECTED,
                    PeerConnection.IceConnectionState.COMPLETED -> {
                        reconnectAttempt.set(0)
                        _metrics.value = _metrics.value.copy(
                            connectionState = WebRtcConnectionState.CONNECTED,
                            reconnectAttempt = 0
                        )
                        startStatsPolling()
                    }
                    PeerConnection.IceConnectionState.DISCONNECTED,
                    PeerConnection.IceConnectionState.FAILED -> {
                        if (!manualDisconnect) {
                            scheduleAutoReconnect(sessionId)
                        }
                    }
                    PeerConnection.IceConnectionState.CLOSED -> {
                        statsJob?.cancel()
                    }
                    else -> Unit
                }
            }

            override fun onSignalingChange(p0: PeerConnection.SignalingState?) = Unit
            override fun onIceConnectionReceivingChange(p0: Boolean) = Unit
            override fun onIceGatheringChange(p0: PeerConnection.IceGatheringState?) = Unit
            override fun onIceCandidatesRemoved(p0: Array<out IceCandidate>?) = Unit
            override fun onAddStream(p0: MediaStream?) = Unit
            override fun onRemoveStream(p0: MediaStream?) = Unit
            override fun onDataChannel(p0: DataChannel?) = Unit
            override fun onRenegotiationNeeded() = Unit
        })

        // Audio de baja latencia (sin procesamiento pesado para minimizar retardo)
        val audioConstraints = MediaConstraints().apply {
            mandatory.add(MediaConstraints.KeyValuePair("googEchoCancellation", "true"))
            mandatory.add(MediaConstraints.KeyValuePair("googAutoGainControl", "false"))
            mandatory.add(MediaConstraints.KeyValuePair("googNoiseSuppression", "true"))
        }
        val audioSource = rtcFactory.createAudioSource(audioConstraints)
        localAudioTrack = rtcFactory.createAudioTrack("screencast-audio", audioSource)
        localAudioTrack?.let { peerConnection?.addTrack(it, listOf("screencast-stream")) }
    }

    private fun scheduleAutoReconnect(sessionId: String) {
        if (reconnectJob?.isActive == true) return
        reconnectJob = scope.launch {
            val attempt = reconnectAttempt.incrementAndGet()
            if (attempt > 8) {
                _metrics.value = _metrics.value.copy(
                    connectionState = WebRtcConnectionState.FAILED,
                    reconnectAttempt = attempt
                )
                return@launch
            }

            val delayMs = min(12_000L, (750.0 * 2.0.pow((attempt - 1).toDouble())).toLong())
            _metrics.value = _metrics.value.copy(
                connectionState = WebRtcConnectionState.RECONNECTING,
                reconnectAttempt = attempt
            )
            delay(delayMs)
            if (!manualDisconnect) {
                peerConnection?.restartIce()
                createPeerConnection(sessionId)
                peerConnection?.let { renegotiateOffer(it) }
            }
        }
    }

    private fun applyCodecPreference(pc: PeerConnection, codec: StreamCodec) {
        val capabilities = factory?.getRtpSenderCapabilities(MediaStreamTrack.MediaType.MEDIA_TYPE_VIDEO)
            ?: return
        val preferred = capabilities.codecs.filter { it.mimeType.equals(codec.mimeType, ignoreCase = true) }
        val others = capabilities.codecs.filterNot { it.mimeType.equals(codec.mimeType, ignoreCase = true) }
        if (preferred.isEmpty()) return

        pc.transceivers
            .filter { it.mediaType == MediaStreamTrack.MediaType.MEDIA_TYPE_VIDEO }
            .forEach { transceiver ->
                transceiver.setCodecPreferences(preferred + others)
            }
    }

    private fun renegotiateOffer(pc: PeerConnection) {
        val constraints = MediaConstraints().apply {
            mandatory.add(MediaConstraints.KeyValuePair("OfferToReceiveVideo", "true"))
            mandatory.add(MediaConstraints.KeyValuePair("OfferToReceiveAudio", "true"))
        }
        pc.createOffer(object : SimpleSdpObserver() {
            override fun onCreateSuccess(sdp: SessionDescription) {
                pc.setLocalDescription(SimpleSdpObserver(), sdp)
                signalingClient.sendJson(
                    JSONObject().apply {
                        put("type", "WEBRTC_OFFER")
                        put("sdp", sdp.description)
                        put("codec", currentCodec.name)
                        put("resolution", currentResolution.label)
                    }
                )
            }
        }, constraints)
    }

    private fun startStatsPolling() {
        statsJob?.cancel()
        statsJob = scope.launch {
            while (isActive) {
                delay(1000)
                val pc = peerConnection ?: continue
                pc.getStats { report ->
                    var fps = _metrics.value.currentFps
                    var rttMs = _metrics.value.latencyMs
                    var jitterMs = _metrics.value.jitterMs
                    var lossPct = _metrics.value.packetLossPct
                    var mbps = _metrics.value.bitrateMbps

                    report.statsMap.values.forEach { stat ->
                        when (stat.type) {
                            "inbound-rtp" -> {
                                if (stat.members["kind"] == "video") {
                                    (stat.members["framesPerSecond"] as? Number)?.let { fps = it.toInt() }
                                    val bytes = (stat.members["bytesReceived"] as? Number)?.toLong() ?: 0L
                                    val nowMs = System.currentTimeMillis()
                                    if (lastStatsTimestampMs > 0L && bytes >= lastBytesReceived) {
                                        val deltaSec = (nowMs - lastStatsTimestampMs) / 1000f
                                        if (deltaSec > 0f) {
                                            mbps = ((bytes - lastBytesReceived) * 8f / deltaSec) / 1_000_000f
                                        }
                                    }
                                    lastBytesReceived = bytes
                                    lastStatsTimestampMs = nowMs
                                    (stat.members["jitter"] as? Number)?.let { jitterMs = it.toFloat() * 1000f }
                                    val lost = (stat.members["packetsLost"] as? Number)?.toFloat() ?: 0f
                                    val recv = (stat.members["packetsReceived"] as? Number)?.toFloat() ?: 0f
                                    if (recv + lost > 0f) {
                                        lossPct = (lost / (recv + lost)) * 100f
                                    }
                                }
                            }
                            "candidate-pair" -> {
                                if (stat.members["state"] == "succeeded") {
                                    (stat.members["currentRoundTripTime"] as? Number)?.let {
                                        rttMs = (it.toFloat() * 1000f).toInt()
                                    }
                                }
                            }
                        }
                    }

                    _metrics.value = _metrics.value.copy(
                        currentFps = fps,
                        bitrateMbps = mbps,
                        latencyMs = rttMs,
                        jitterMs = jitterMs,
                        packetLossPct = lossPct
                    )
                }
            }
        }
    }

    private fun observeSignaling() {
        scope.launch {
            signalingClient.incomingMessages.collect { json ->
                val pc = peerConnection ?: return@collect
                when (json.optString("type")) {
                    "WEBRTC_OFFER" -> {
                        val sdp = SessionDescription(SessionDescription.Type.OFFER, json.optString("sdp"))
                        pc.setRemoteDescription(SimpleSdpObserver(), sdp)
                        pc.createAnswer(object : SimpleSdpObserver() {
                            override fun onCreateSuccess(answer: SessionDescription) {
                                pc.setLocalDescription(SimpleSdpObserver(), answer)
                                signalingClient.sendJson(
                                    JSONObject().apply {
                                        put("type", "WEBRTC_ANSWER")
                                        put("sdp", answer.description)
                                    }
                                )
                            }
                        }, MediaConstraints())
                    }
                    "WEBRTC_ANSWER" -> {
                        val sdp = SessionDescription(SessionDescription.Type.ANSWER, json.optString("sdp"))
                        pc.setRemoteDescription(SimpleSdpObserver(), sdp)
                    }
                    "WEBRTC_ICE" -> {
                        val candidate = IceCandidate(
                            json.optString("sdpMid"),
                            json.optInt("sdpMLineIndex"),
                            json.optString("candidate")
                        )
                        pc.addIceCandidate(candidate)
                    }
                }
            }
        }
    }

    fun release() {
        disconnect()
        factory?.dispose()
        eglBase.release()
        scope.cancel()
    }
}

open class SimpleSdpObserver : SdpObserver {
    override fun onCreateSuccess(sdp: SessionDescription) = Unit
    override fun onSetSuccess() = Unit
    override fun onCreateFailure(error: String?) = Unit
    override fun onSetFailure(error: String?) = Unit
}
