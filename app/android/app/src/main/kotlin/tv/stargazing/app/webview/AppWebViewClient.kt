/*
 * The WebView client of the app: Capacitor's own (which serves the bundled build from
 * `https://localhost`), with two additions. Requests to `https://localhost/stream?url=…` go to
 * the stream proxy instead of the bundled files (their bodies adapted to the WebView's range
 * handling, see RangedBody.kt), and navigations follow the rules of
 * Navigation.kt: the app's pages load, a tapped or clicked `https:` link opens in the system
 * browser, everything else is refused.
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

/** Capacitor's WebView client, plus the stream proxy and the navigation rules. */
class AppWebViewClient(
    private val bridge: Bridge,
    private val streamProxy: StreamProxy = StreamProxy(),
) : BridgeWebViewClient(bridge) {
    private val appOrigin = URI(bridge.localUrl)

    override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? {
        if (!isStreamProxyRequest(request.url)) return super.shouldInterceptRequest(view, request)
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

    private fun isStreamProxyRequest(url: Uri): Boolean =
        url.path == STREAM_PROXY_PATH &&
            try {
                isAppUrl(URI(url.toString()), appOrigin)
            } catch (error: URISyntaxException) {
                false
            }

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

/** The WebView's response, for a request whose range starts at [rangeStart] (see RangedBody.kt). */
private fun ProxyResponse.toWebResourceResponse(rangeStart: Long): WebResourceResponse =
    WebResourceResponse(mimeType, charset, status, reasonPhrase, headers, RangedBody(body, rangeStart))
