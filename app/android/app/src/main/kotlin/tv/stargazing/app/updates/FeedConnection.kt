/*
 * The update's requests to the download bucket: the feed and the APK, over HTTPS only, without
 * following redirects (the bucket serves its files directly, and a redirect could lead anywhere),
 * without caches, with timeouts. Plain JVM code.
 */
package tv.stargazing.app.updates

import java.io.ByteArrayOutputStream
import java.io.IOException
import java.io.InputStream
import java.net.HttpURLConnection
import java.net.URL
import javax.net.ssl.HttpsURLConnection

/** How long connecting, and each read, may take, in milliseconds. */
private const val TIMEOUT_MS = 30_000

/** The most the feed may hold: a few hundred bytes are expected. */
const val MAX_FEED_BYTES = 64 * 1024

/** An answer the bucket gave that isn't the file. */
class UnexpectedStatusException(val status: Int) : IOException("HTTP $status")

/** Opens a GET request to [url] (an `https:` URL), and returns the connection once it answers 200. */
private fun open(url: String): HttpURLConnection {
    val connection = URL(url).openConnection() as? HttpsURLConnection ?: throw IOException("not an https URL")
    connection.instanceFollowRedirects = false
    connection.useCaches = false
    connection.connectTimeout = TIMEOUT_MS
    connection.readTimeout = TIMEOUT_MS
    connection.setRequestProperty("Accept-Encoding", "identity")
    val status = connection.responseCode
    if (status != HttpURLConnection.HTTP_OK) {
        connection.disconnect()
        throw UnexpectedStatusException(status)
    }
    return connection
}

/**
 * The feed at [url] as text, at most [MAX_FEED_BYTES].
 *
 * @throws UnexpectedStatusException When the bucket doesn't answer 200 (404: no release yet).
 * @throws IOException When the bucket can't be reached, or the feed is too large.
 */
fun readFeed(url: String): String {
    val connection = open(url)
    try {
        val feed = ByteArrayOutputStream()
        connection.inputStream.use { input ->
            val buffer = ByteArray(8 * 1024)
            while (true) {
                val count = input.read(buffer)
                if (count < 0) break
                feed.write(buffer, 0, count)
                if (feed.size() > MAX_FEED_BYTES) throw IOException("the feed is too large")
            }
        }
        return feed.toString(Charsets.UTF_8.name())
    } finally {
        connection.disconnect()
    }
}

/**
 * Downloads the file at [url], handing its body to [read].
 *
 * @throws IOException When the bucket can't be reached or doesn't answer 200.
 */
fun <Result> download(url: String, read: (InputStream) -> Result): Result {
    val connection = open(url)
    try {
        return connection.inputStream.use(read)
    } finally {
        connection.disconnect()
    }
}
