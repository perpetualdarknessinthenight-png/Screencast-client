package com.aistudio.screencast.client.pairing

/**
 * Helper oficial de emparejamiento QR StreamSync.
 * Formato compatible con app móvil y ScreenCast Studio Desktop:
 *   StreamSync:<DeviceName>:<IP>:<Port>
 * Ejemplo:
 *   StreamSync:StreamSync-25100RA69G:192.168.1.95:45454
 */
data class StreamSyncPairingEndpoint(
    val name: String,
    val ip: String,
    val port: Int = 45454
) {
    fun toQrPayload(): String {
        val cleanName = name.trim().replace(":", "-")
        return "StreamSync:$cleanName:${ip.trim()}:$port"
    }

    companion object {
        fun parseQrPayload(raw: String): StreamSyncPairingEndpoint? {
            val trimmed = raw.trim()
            if (trimmed.isEmpty()) return null

            if (trimmed.startsWith("StreamSync:", ignoreCase = true)) {
                val parts = trimmed.split(":")
                if (parts.size >= 4) {
                    val port = parts.last().toIntOrNull() ?: return null
                    val ip = parts[parts.size - 2].trim()
                    val name = parts.subList(1, parts.size - 2).joinToString(":").trim()
                    if (ip.isNotEmpty() && port in 1..65535) {
                        return StreamSyncPairingEndpoint(name.ifEmpty { "StreamSync-$ip" }, ip, port)
                    }
                }
            }
            return null
        }
    }
}
