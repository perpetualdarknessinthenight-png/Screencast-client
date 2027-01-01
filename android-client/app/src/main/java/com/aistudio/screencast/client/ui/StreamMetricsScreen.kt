package com.aistudio.screencast.client.ui

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import com.aistudio.screencast.client.webrtc.*
import org.webrtc.EglBase
import org.webrtc.RendererCommon
import org.webrtc.SurfaceViewRenderer
import org.webrtc.VideoTrack
import java.util.Locale

private val ObsidianCanvas = Color(0xFF090E1A)
private val ObsidianSurface = Color(0xFF0E1525)
private val ObsidianInset = Color(0xFF0B111E)
private val ObsidianBorder = Color(0xFF1E293B)
private val SkyAccent = Color(0xFF38BDF8)
private val EmeraldOk = Color(0xFF34D399)
private val AmberWarn = Color(0xFFFBBF24)
private val RoseAlert = Color(0xFFF43F5E)

@Composable
fun StreamMetricsScreen(
    metrics: StreamMetricsSnapshot,
    remoteVideoTrack: VideoTrack?,
    eglContext: EglBase.Context,
    onSelectResolution: (StreamResolution) -> Unit,
    onSelectCodec: (StreamCodec) -> Unit,
    onBitrateChange: (Int) -> Unit,
    onToggleConnect: () -> Unit,
    modifier: Modifier = Modifier
) {
    var bitrateSlider by remember { mutableFloatStateOf(10f) }

    Column(
        modifier = modifier
            .fillMaxSize()
            .background(ObsidianCanvas)
            .verticalScroll(rememberScrollState())
            .padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(16.dp)
    ) {
        // Cabecera de estado WebRTC y botón conectar/reconectar
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
        ) {
            Column {
                Text(
                    text = "ScreenCast WebRTC",
                    color = Color.White,
                    fontSize = 20.sp,
                    fontWeight = FontWeight.SemiBold
                )
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    val statusColor = when (metrics.connectionState) {
                        WebRtcConnectionState.CONNECTED -> EmeraldOk
                        WebRtcConnectionState.CONNECTING,
                        WebRtcConnectionState.RECONNECTING -> AmberWarn
                        WebRtcConnectionState.FAILED -> RoseAlert
                        WebRtcConnectionState.DISCONNECTED -> Color(0xFF64748B)
                    }
                    Box(
                        modifier = Modifier
                            .size(8.dp)
                            .clip(CircleShape)
                            .background(statusColor)
                    )
                    Text(
                        text = when (metrics.connectionState) {
                            WebRtcConnectionState.CONNECTED -> "Enlace WebRTC activo"
                            WebRtcConnectionState.CONNECTING -> "Negociando SDP / ICE..."
                            WebRtcConnectionState.RECONNECTING -> "Reconectando (intento ${metrics.reconnectAttempt})"
                            WebRtcConnectionState.FAILED -> "Conexión interrumpida"
                            WebRtcConnectionState.DISCONNECTED -> "En espera"
                        },
                        color = Color(0xFF94A3B8),
                        fontSize = 12.sp
                    )
                }
            }

            Button(
                onClick = onToggleConnect,
                colors = ButtonDefaults.buttonColors(
                    containerColor = if (metrics.connectionState == WebRtcConnectionState.CONNECTED) {
                        Color(0xFF1E293B)
                    } else {
                        SkyAccent
                    },
                    contentColor = if (metrics.connectionState == WebRtcConnectionState.CONNECTED) {
                        Color.White
                    } else {
                        Color(0xFF090E1A)
                    }
                ),
                shape = RoundedCornerShape(12.dp)
            ) {
                Text(
                    text = if (metrics.connectionState == WebRtcConnectionState.CONNECTED) "Desconectar" else "Conectar",
                    fontWeight = FontWeight.SemiBold,
                    fontSize = 13.sp
                )
            }
        }

        // Visor de video WebRTC de baja latencia
        Surface(
            modifier = Modifier
                .fillMaxWidth()
                .height(240.dp),
            shape = RoundedCornerShape(16.dp),
            color = Color(0xFF050811),
            border = BorderStroke(1.dp, ObsidianBorder)
        ) {
            if (remoteVideoTrack != null) {
                AndroidView(
                    factory = { ctx ->
                        SurfaceViewRenderer(ctx).apply {
                            init(eglContext, null)
                            setScalingType(RendererCommon.ScalingType.SCALE_ASPECT_FIT)
                            setEnableHardwareScaler(true)
                            remoteVideoTrack.addSink(this)
                        }
                    },
                    update = { view ->
                        remoteVideoTrack.addSink(view)
                    },
                    onRelease = { view ->
                        remoteVideoTrack.removeSink(view)
                        view.release()
                    },
                    modifier = Modifier.fillMaxSize()
                )
            } else {
                Box(modifier = Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                    Text(
                        text = "Esperando flujo de video WebRTC (${metrics.activeResolution.label} · ${metrics.activeCodec.label})",
                        color = Color(0xFF64748B),
                        fontSize = 12.sp
                    )
                }
            }
        }

        // Franja de métricas en tiempo real (FPS, Tasa de bits, Latencia)
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(10.dp)
        ) {
            MetricTile(
                label = "FPS actual",
                value = "${metrics.currentFps}",
                unit = "fps",
                modifier = Modifier.weight(1f)
            )
            MetricTile(
                label = "Tasa de bits",
                value = String.format(Locale.US, "%.1f", metrics.bitrateMbps),
                unit = "Mbps",
                modifier = Modifier.weight(1f)
            )
            MetricTile(
                label = "Latencia RTT",
                value = "${metrics.latencyMs}",
                unit = "ms",
                modifier = Modifier.weight(1f)
            )
        }

        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(10.dp)
        ) {
            MetricTile(
                label = "Jitter",
                value = String.format(Locale.US, "%.1f", metrics.jitterMs),
                unit = "ms",
                modifier = Modifier.weight(1f)
            )
            MetricTile(
                label = "Pérdida",
                value = String.format(Locale.US, "%.2f", metrics.packetLossPct),
                unit = "%",
                modifier = Modifier.weight(1f)
            )
        }

        // Controles en tiempo real: Resolución y Códec sobre la marcha
        Surface(
            modifier = Modifier.fillMaxWidth(),
            shape = RoundedCornerShape(16.dp),
            color = ObsidianSurface,
            border = BorderStroke(1.dp, ObsidianBorder)
        ) {
            Column(
                modifier = Modifier.padding(16.dp),
                verticalArrangement = Arrangement.spacedBy(14.dp)
            ) {
                Text(
                    text = "Ajustes en caliente (sin corte de sesión)",
                    color = Color.White,
                    fontSize = 14.sp,
                    fontWeight = FontWeight.SemiBold
                )

                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text(text = "Resolución", color = Color(0xFF94A3B8), fontSize = 12.sp)
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.spacedBy(8.dp)
                    ) {
                        StreamResolution.entries.forEach { res ->
                            val selected = metrics.activeResolution == res
                            FilterChip(
                                selected = selected,
                                onClick = { onSelectResolution(res) },
                                label = {
                                    Text(
                                        text = res.label,
                                        fontFamily = FontFamily.Monospace,
                                        fontSize = 12.sp
                                    )
                                },
                                colors = FilterChipDefaults.filterChipColors(
                                    selectedContainerColor = Color(0xFF13223D),
                                    selectedLabelColor = SkyAccent,
                                    containerColor = ObsidianInset,
                                    labelColor = Color(0xFF94A3B8)
                                ),
                                border = FilterChipDefaults.filterChipBorder(
                                    enabled = true,
                                    selected = selected,
                                    borderColor = ObsidianBorder,
                                    selectedBorderColor = SkyAccent
                                )
                            )
                        }
                    }
                }

                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text(text = "Códec de video", color = Color(0xFF94A3B8), fontSize = 12.sp)
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.spacedBy(8.dp)
                    ) {
                        StreamCodec.entries.forEach { codec ->
                            val selected = metrics.activeCodec == codec
                            FilterChip(
                                selected = selected,
                                onClick = { onSelectCodec(codec) },
                                label = { Text(text = codec.label, fontSize = 11.sp) },
                                colors = FilterChipDefaults.filterChipColors(
                                    selectedContainerColor = Color(0xFF13223D),
                                    selectedLabelColor = SkyAccent,
                                    containerColor = ObsidianInset,
                                    labelColor = Color(0xFF94A3B8)
                                ),
                                border = FilterChipDefaults.filterChipBorder(
                                    enabled = true,
                                    selected = selected,
                                    borderColor = ObsidianBorder,
                                    selectedBorderColor = SkyAccent
                                )
                            )
                        }
                    }
                }

                Column {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween
                    ) {
                        Text(text = "Límite de bitrate", color = Color(0xFF94A3B8), fontSize = 12.sp)
                        Text(
                            text = "${bitrateSlider.toInt()} Mbps",
                            color = SkyAccent,
                            fontFamily = FontFamily.Monospace,
                            fontSize = 12.sp
                        )
                    }
                    Slider(
                        value = bitrateSlider,
                        onValueChange = { bitrateSlider = it },
                        onValueChangeFinished = { onBitrateChange(bitrateSlider.toInt()) },
                        valueRange = 2f..50f,
                        colors = SliderDefaults.colors(
                            thumbColor = SkyAccent,
                            activeTrackColor = SkyAccent,
                            inactiveTrackColor = ObsidianBorder
                        )
                    )
                }
            }
        }
    }
}

@Composable
private fun MetricTile(
    label: String,
    value: String,
    unit: String,
    modifier: Modifier = Modifier
) {
    Surface(
        modifier = modifier,
        shape = RoundedCornerShape(14.dp),
        color = ObsidianSurface,
        border = BorderStroke(1.dp, ObsidianBorder)
    ) {
        Column(modifier = Modifier.padding(12.dp)) {
            Text(text = label, color = Color(0xFF94A3B8), fontSize = 11.sp)
            Spacer(modifier = Modifier.height(6.dp))
            Row(
                verticalAlignment = Alignment.Bottom,
                horizontalArrangement = Arrangement.spacedBy(4.dp)
            ) {
                Text(
                    text = value,
                    color = Color.White,
                    fontFamily = FontFamily.Monospace,
                    fontWeight = FontWeight.SemiBold,
                    fontSize = 20.sp
                )
                Text(
                    text = unit,
                    color = SkyAccent,
                    fontFamily = FontFamily.Monospace,
                    fontSize = 11.sp,
                    modifier = Modifier.padding(bottom = 2.dp)
                )
            }
        }
    }
}
