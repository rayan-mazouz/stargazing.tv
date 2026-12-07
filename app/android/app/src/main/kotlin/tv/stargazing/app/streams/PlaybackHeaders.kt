/*
 * The playback headers the stream proxy sends with every request to a stream host: telescope's
 * `PLAYBACK_HEADERS` (packages/telescope/src/playback-headers.json), which hosts require and a
 * page can't set. PlaybackHeadersTest fails when the two differ, and checks each value passes the
 * proxy's own URL rules.
 */
package tv.stargazing.app.streams

/** The `Origin` and `Referer` of every request the stream proxy sends. */
val PLAYBACK_HEADERS: Map<String, String> =
    linkedMapOf(
        "Origin" to "https://cinejoy.pk",
        "Referer" to "https://cinejoy.pk/",
    )
