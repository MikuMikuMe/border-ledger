package com.lofuyu.borderledger.api

import com.lofuyu.borderledger.auth.MobileRequest
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL

internal fun MobileRequest.openJsonConnection(timeoutMillis: Int): HttpURLConnection {
    return try {
        (URL(url).openConnection() as HttpURLConnection).apply {
            requestMethod = this@openJsonConnection.method
            connectTimeout = timeoutMillis
            readTimeout = timeoutMillis
            setRequestProperty("Accept", "application/json")
            setRequestProperty("Cache-Control", "no-store")
            headers.forEach { (name, value) -> setRequestProperty(name, value) }
            if (body != null) doOutput = true
        }
    } catch (_: IOException) {
        throw TransportFailure.Offline
    }
}
