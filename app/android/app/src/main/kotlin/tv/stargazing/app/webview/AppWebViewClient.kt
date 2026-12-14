/*
 * The WebView client of the app: Capacitor's own (which serves the bundled build from
 * `https://localhost`), with five additions. The bundled files but pages carry the app's content
 * security policy as a header (ContentSecurityPolicy.kt). Requests to `https://localhost/stream?url=…&headers=…` go to
 * the stream proxy instead of the bundled files (their bodies adapted to the WebView's range
 * handling, see RangedBody.kt); the trailer player's requests carry the website as their referrer
 * (TrailerPlayerRequests.kt); and navigations follow the rules of Navigation.kt: the app's pages
 * load, a tapped or clicked `https:` link opens in the system browser, everything else is
 * refused; and the page stays at its own scale (PageScale.kt).
 */
package tv.stargazing.app.webview

import android.content.ActivityNotFoundException
import android.content.Intent
import android.net.Uri
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import com.getcapacitor.Bridge
import com.getcapacitor.BridgeWebViewClient
import java.net.URI
import java.net.URISyntaxException
import tv.stargazing.app.streams.ProxyResponse
import tv.stargazing.app.streams.STREAM_PROXY_PATH
import tv.stargazing.app.streams.StreamProxy
import tv.stargazing.app.streams.StreamProxyRequest
import tv.stargazing.app.streams.emptyResponse
import tv.stargazing.app.streams.parseStreamProxyRequest
import tv.stargazing.app.trailers.TrailerPlayerRequests
import tv.stargazing.app.trailers.isTrailerPlayerRequest
import tv.stargazing.app.trailers.trailerRequestHeaders

/** Capacitor's WebView client, plus the stream proxy, the trailer player's referrer and the navigation rules. */
class AppWebViewClient(
    private val bridge: Bridge,
    private val streamProxy: StreamProxy = StreamProxy(),
    private val trailerPlayer: TrailerPlayerRequests = TrailerPlayerRequests(),
) : BridgeWebViewClient(bridge) {
    private val appOrigin = URI(bridge.localUrl)

    // Read here, on the main thread: requests are intercepted on another, where the WebView's
    // settings can't be read.
    private val userAgent = bridge.webView.settings.userAgentString

    private val policy =
        policyFromIndexHtml(bridge.context.assets.open(BUNDLED_INDEX_HTML).bufferedReader().use { it.readText() })
            ?: error("the bundled index.html holds no content security policy")

    override fun onScaleChanged(view: WebView, oldScale: Float, newScale: Float) {
        super.onScaleChanged(view, oldScale, newScale)
        val zoom = zoomToPageScale(newScale, view.resources.displayMetrics.density) ?: return
        view.post { view.zoomBy(zoom) }
    }

    override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? {
        trailerPlayerUrl(request)?.let { url ->
            val response = trailerPlayer.fetch(url, trailerRequestHeaders(request.requestHeaders, userAgent))
            return response?.toWebResourceResponse(0) ?: super.shouldInterceptRequest(view, request)
        }
        if (!isStreamProxyRequest(request.url)) return withPolicy(request, super.shouldInterceptRequest(view, request))
        // A proxied file is never a page of the app: shown as a document, it would run on the app's
        // origin.
        if (request.isForMainFrame) return emptyResponse(403).toWebResourceResponse(0)
        val response =
            when (val parsed = parseStreamProxyRequest(request.method, request.url.encodedQuery, request.requestHeaders)) {
                is StreamProxyRequest.Accepted -> streamProxy.fetch(parsed)
                is StreamProxyRequest.Refused -> emptyResponse(parsed.status)
            }
        val range = request.requestHeaders.entries.firstOrNull { it.key.equals("Range", ignoreCase = true) }?.value
        return response.toWebResourceResponse(rangeStart(range))
    }

    override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean =
        when (val navigation = navigationFor(request.url.toString(), appOrigin)) {
            Navigation.App -> super.shouldOverrideUrlLoading(view, request)
            // A frame's own navigations stay in the frame, where the content security policy's
            // `frame-src` decides. The app itself leaves only on the user's tap, click or key.
            is Navigation.External ->
                if (!request.isForMainFrame) {
                    false
                } else {
                    if (request.hasGesture()) openInBrowser(navigation.url)
                    true
                }
            Navigation.Refused -> true
        }

    /** The URL of [request] if it is one of the trailer player's that the app makes itself. */
    private fun trailerPlayerUrl(request: WebResourceRequest): URI? =
        try {
            URI(request.url.toString()).takeIf { isTrailerPlayerRequest(request.method, it) }
        } catch (error: URISyntaxException) {
            null
        }

    /** [response], with the app's policy when it is one of the bundled files Capacitor serves. */
    private fun withPolicy(request: WebResourceRequest, response: WebResourceResponse?): WebResourceResponse? {
        if (response != null && isAppRequest(request.url)) {
            response.responseHeaders = bundledResponseHeaders(response.responseHeaders, response.mimeType, policy)
        }
        return response
    }

    private fun isAppRequest(url: Uri): Boolean =
        try {
            isAppUrl(URI(url.toString()), appOrigin)
        } catch (error: URISyntaxException) {
            false
        }

    private fun isStreamProxyRequest(url: Uri): Boolean = url.path == STREAM_PROXY_PATH && isAppRequest(url)

    private fun openInBrowser(url: URI) {
        val intent =
            Intent(Intent.ACTION_VIEW, Uri.parse(url.toASCIIString()))
                .addCategory(Intent.CATEGORY_BROWSABLE)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        try {
            bridge.context.startActivity(intent)
        } catch (error: ActivityNotFoundException) {
            // No browser (some TVs): the link can't open, and the app stays where it is.
        }
    }
}

/** The bundled page, in the APK's assets, as Capacitor copies the build there. */
private const val BUNDLED_INDEX_HTML = "public/index.html"

/** The WebView's response, for a request whose range starts at [rangeStart] (see RangedBody.kt). */
private fun ProxyResponse.toWebResourceResponse(rangeStart: Long): WebResourceResponse =
    WebResourceResponse(mimeType, charset, status, reasonPhrase, headers, RangedBody(body, rangeStart))
