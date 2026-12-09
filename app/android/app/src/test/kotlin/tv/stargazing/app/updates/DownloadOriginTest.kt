/*
 * Keeps the Android app's download origin equal to the app's production configuration
 * (PUBLIC_DOWNLOAD_ORIGIN in app/.env.production), the origin the release recipe uploads to.
 */
package tv.stargazing.app.updates

import org.junit.Assert.assertEquals
import org.junit.Test
import java.io.File

class DownloadOriginTest {
    @Test
    fun isTheAppsProductionDownloadOrigin() {
        val repository = System.getProperty("stargazing.repository") ?: error("stargazing.repository is not set")
        val configuration = File(repository, "app/.env.production").readLines()
        val value = configuration.single { it.startsWith("PUBLIC_DOWNLOAD_ORIGIN=") }.substringAfter('=').trim()
        assertEquals(value, DOWNLOAD_ORIGIN)
    }
}
