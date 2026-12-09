/*
 * Holds the Android feed's rules (AndroidFeed.kt) to the shared cases of
 * packages/releases/android-feed-cases.json, which the TypeScript feed writer's tests run too:
 * every case's feed, built from the shared valid feed with the case's changes, must be judged as
 * the case expects for its installed version code.
 */
package tv.stargazing.app.updates

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import tv.stargazing.app.streams.jsonArray
import tv.stargazing.app.streams.jsonObject
import tv.stargazing.app.streams.jsonString
import tv.stargazing.app.streams.readRepositoryJson

class AndroidFeedTest {
    private val document = jsonObject(readRepositoryJson("packages/releases/android-feed-cases.json"))
    private val base = jsonString(document["base"])
    private val validFeed = jsonObject(document["feed"])

    /** What a verdict is called in the cases. */
    private fun name(verdict: FeedVerdict): String =
        when (verdict) {
            is FeedVerdict.Update -> "update"
            FeedVerdict.UpToDate -> "upToDate"
            is FeedVerdict.Invalid -> "invalid"
        }

    @Test
    fun judgesEverySharedCaseAsExpected() {
        val cases = jsonArray(document["cases"])
        assertTrue(cases.isNotEmpty())
        for (case in cases.map(::jsonObject)) {
            val feed = validFeed.toMutableMap()
            (case["changes"] as? Map<*, *>)?.forEach { (field, value) -> feed[field.toString()] = value }
            (case["remove"] as? List<*>)?.forEach { feed.remove(it.toString()) }
            val installed = case["installedVersionCode"] as Long
            val verdict = judgeAndroidFeed(feed, base, installed)
            assertEquals("${case["name"]}: $verdict", jsonString(case["expected"]), name(verdict))
        }
    }

    @Test
    fun givesTheReleaseOfANewerFeed() {
        val verdict = judgeAndroidFeed(validFeed, base, 1_004_001)
        assertEquals(
            FeedVerdict.Update(
                AndroidRelease(
                    versionCode = 1_004_002,
                    versionName = "1.4.2",
                    url = "$base/1.4.2/stargazing-1.4.2.apk",
                    size = 12_500_000,
                    sha256 = "a".repeat(64),
                ),
            ),
            verdict,
        )
    }

    @Test
    fun refusesWhatIsNotAFeed() {
        assertTrue(judgeAndroidFeed("text", base, 0) is FeedVerdict.Invalid)
        assertTrue(judgeAndroidFeed(null, base, 0) is FeedVerdict.Invalid)
        assertTrue(judgeAndroidFeed(listOf(validFeed), base, 0) is FeedVerdict.Invalid)
    }

    @Test
    fun derivesVersionCodesAsTheReleaseRecipeDoes() {
        assertEquals(1_004_002L, versionCodeOf("1.4.2"))
        assertEquals(999_999_999L, versionCodeOf("999.999.999"))
    }
}
