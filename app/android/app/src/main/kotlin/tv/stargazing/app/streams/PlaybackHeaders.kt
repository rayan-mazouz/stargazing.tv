/*
 * The playback header sets the stream proxy sends with requests to stream hosts: telescope's
 * `PLAYBACK_HEADERS` (packages/telescope/src/playback-headers.json), an `Origin` and a `Referer`
 * per family of hosts (and MegaPlay's `X-Requested-With`), which they require and a page can't
 * set; none for Castle's (Rigel's hosts serve anyone, but their domains change). Moviez's also go
 * with the proxy's one POST (StreamPost.kt). The page names the set of each request.
 * PlaybackHeadersTest fails when the two differ, and checks each value passes the proxy's own URL
 * rules.
 */
package tv.stargazing.app.streams

/** The headers of each set (an `Origin`, a `Referer`, …), by the name the page gives it. */
val PLAYBACK_HEADERS: Map<String, Map<String, String>> =
    linkedMapOf(
        "cinejoy" to
            linkedMapOf(
                "Origin" to "https://cinejoy.pk",
                "Referer" to "https://cinejoy.pk/",
            ),
        "megaplay" to
            linkedMapOf(
                "Origin" to "https://megaplay.buzz",
                "Referer" to "https://megaplay.buzz/",
                "X-Requested-With" to "XMLHttpRequest",
            ),
        "castle" to linkedMapOf(),
        "kisskh" to
            linkedMapOf(
                "Origin" to "https://kisskh.co",
                "Referer" to "https://kisskh.co/",
            ),
        "moviez" to
            linkedMapOf(
                "Origin" to "https://api.moviez.ac",
                "Referer" to "https://api.moviez.ac/",
            ),
        "miaw" to
            linkedMapOf(
                "Origin" to "https://miaw.tv",
                "Referer" to "https://miaw.tv/",
            ),
    )
