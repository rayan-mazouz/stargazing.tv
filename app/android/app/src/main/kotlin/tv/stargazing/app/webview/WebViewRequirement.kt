/*
 * The oldest WebView the app runs in: Chromium 111, the first with the CSS Tailwind 4 and
 * horizon-design's OKLCH colours need (the app's build targets it; see
 * docs/architecture/performance.md). The check reads the installed WebView package's version,
 * never the page's user agent.
 */
package tv.stargazing.app.webview

/** The oldest Chromium major version the app supports. Keep in step with the app's build target. */
const val MINIMUM_CHROMIUM_VERSION = 111

private val LEADING_NUMBER = Regex("^\\d+")

/**
 * WebView packages whose version isn't Chromium's (Huawei numbers its own releases), so the app
 * can't tell which Chromium they carry.
 */
private val OWN_VERSIONING_PACKAGES = setOf("com.huawei.webview")

/**
 * Whether the WebView package [packageName], at [versionName], is recent enough. Chromium-based
 * WebViews (Android System WebView, Chrome, Amazon's) name their version after Chromium's, so its
 * leading number is the Chromium major version. When the app can't tell (a package that numbers
 * its own releases, a version that doesn't start with a number), it lets the WebView through:
 * refusing would lock out a device that may well work.
 */
fun isWebViewSupported(packageName: String, versionName: String?): Boolean {
    if (packageName in OWN_VERSIONING_PACKAGES) return true
    val major = versionName?.let { LEADING_NUMBER.find(it.trim())?.value?.toIntOrNull() } ?: return true
    return major >= MINIMUM_CHROMIUM_VERSION
}
