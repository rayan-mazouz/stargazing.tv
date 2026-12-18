/*
 * A stream host for the proxy's tests, on a local socket: it answers its connections in order,
 * each with the next answer given, written as raw HTTP/1.1 exactly as given (unlike the JDK's
 * HttpServer, which rewrites lengths and buffers partial bodies), and records each request's
 * method, headers and body. It can also stay silent, or stop in the middle of a body, until it is closed.
 */
package tv.stargazing.app.streams

import java.io.Closeable
import java.io.IOException
import java.io.OutputStream
import java.net.HttpURLConnection
import java.net.InetAddress
import java.net.ServerSocket
import java.net.Socket
import java.net.URL
import java.util.Collections
import java.util.concurrent.ConcurrentLinkedQueue
import java.util.concurrent.CountDownLatch
import kotlin.concurrent.thread

class FakeStreamHost : Closeable {
    /** How the host answers one connection. */
    sealed interface Answer {
        /** A status line, [headers] and [body]; with [complete] false, the body never ends. */
        class Respond(
            val status: Int,
            val headers: List<Pair<String, String>> = emptyList(),
            val body: ByteArray = ByteArray(0),
            val complete: Boolean = true,
        ) : Answer

        /** Nothing at all: the request is read, and never answered. */
        data object Silent : Answer
    }

    private val server = ServerSocket(0, 50, InetAddress.getLoopbackAddress())
    private val answers = ConcurrentLinkedQueue<Answer>()
    private val closed = CountDownLatch(1)

    /** The headers of each request received, in order, their names lowercased. */
    val requests: MutableList<Map<String, String>> = Collections.synchronizedList(mutableListOf())

    /** The method of each request received, in order. */
    val methods: MutableList<String> = Collections.synchronizedList(mutableListOf())

    /** The body of each request received, in order, read as ISO-8859-1 (one character a byte). */
    val bodies: MutableList<String> = Collections.synchronizedList(mutableListOf())

    init {
        thread(isDaemon = true, name = "fake-stream-host") {
            while (!server.isClosed) {
                val socket =
                    try {
                        server.accept()
                    } catch (error: IOException) {
                        break
                    }
                thread(isDaemon = true) { socket.use(::serve) }
            }
        }
    }

    /** Queues [answer] for the next connection. */
    fun answer(answer: Answer) {
        answers += answer
    }

    /** A connection to the host, for any URL: the proxy's `openConnection` in tests. */
    fun connection(url: URL): HttpURLConnection =
        URL("http://127.0.0.1:${server.localPort}${url.file}").openConnection() as HttpURLConnection

    private fun serve(socket: Socket) {
        val input = socket.getInputStream().bufferedReader(Charsets.ISO_8859_1)
        val lines = generateSequence { input.readLine() }.takeWhile { it.isNotEmpty() }.toList()
        val headers = lines.drop(1).associate { it.substringBefore(':').trim().lowercase() to it.substringAfter(':').trim() }
        val body = CharArray(headers["content-length"]?.toIntOrNull() ?: 0)
        var read = 0
        while (read < body.size) {
            val count = input.read(body, read, body.size - read)
            if (count < 0) break
            read += count
        }
        methods += lines.firstOrNull()?.substringBefore(' ') ?: ""
        requests += headers
        bodies += String(body, 0, read)
        when (val answer = answers.poll() ?: Answer.Respond(500)) {
            Answer.Silent -> closed.await()
            is Answer.Respond -> respond(socket.getOutputStream(), answer)
        }
    }

    private fun respond(output: OutputStream, answer: Answer.Respond) {
        val head =
            buildString {
                append("HTTP/1.1 ${answer.status} Status\r\n")
                answer.headers.forEach { (name, value) -> append("$name: $value\r\n") }
                append("Connection: close\r\n\r\n")
            }
        try {
            output.write(head.toByteArray(Charsets.ISO_8859_1))
            output.write(answer.body)
            output.flush()
        } catch (error: IOException) {
            // The proxy gave up on the answer: nothing more to send.
            return
        }
        if (!answer.complete) closed.await()
    }

    override fun close() {
        closed.countDown()
        server.close()
    }
}
