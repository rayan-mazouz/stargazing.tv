/*
 * Where the app's updates come from (AGENTS.md, Security): the download bucket's origin, and in it
 * the app path's folder, which holds the Android feed and every release file. The app path is a
 * secret of the release, built in by the release's build (BuildConfig.DOWNLOAD_APP_PATH, see
 * app/build.gradle); a build without it has no updates. DownloadOriginTest keeps the origin equal
 * to the app's PUBLIC_DOWNLOAD_ORIGIN in production (app/.env.production).
 */
package tv.stargazing.app.updates

import tv.stargazing.app.BuildConfig

/** The download bucket's origin. */
const val DOWNLOAD_ORIGIN = "https://download.stargazing.tv"

/** The URL of the app path's folder, or null in a build without the app path. */
fun updateFeedBase(): String? = BuildConfig.DOWNLOAD_APP_PATH.takeIf { it.isNotEmpty() }?.let { "$DOWNLOAD_ORIGIN/$it" }
