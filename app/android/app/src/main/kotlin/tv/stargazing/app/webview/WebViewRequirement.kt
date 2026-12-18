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
 * The Chromium major version of the WebView package [packageName], at [versionName]: the leading
 * number of Chromium-based WebViews' versions (Android System WebView, Chrome, Amazon's), which
 * name theirs after Chromium's. Unknown for a package that numbers its own releases, or a version
 * that doesn't start with a number.
 */
fun chromiumMajorVersion(packageName: String, versionName: String?): Int? {
    if (packageName in OWN_VERSIONING_PACKAGES) return null
    return versionName?.let { LEADING_NUMBER.find(it.trim())?.value?.toIntOrNull() }
}

/**
 * Whether the WebView package [packageName], at [versionName], is recent enough. When the app
 * can't tell its Chromium version, it lets the WebView through: refusing would lock out a device
 * that may well work.
 */
fun isWebViewSupported(packageName: String, versionName: String?): Boolean {
    val major = chromiumMajorVersion(packageName, versionName) ?: return true
    return major >= MINIMUM_CHROMIUM_VERSION
}
