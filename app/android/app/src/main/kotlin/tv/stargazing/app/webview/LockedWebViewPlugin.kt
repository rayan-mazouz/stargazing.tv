/*
 * Takes the name of Capacitor's built-in `WebView` plugin, which Capacitor always registers and
 * no configuration turns off. Its methods let the page choose the folder the app is served from,
 * and persist it across launches, so a compromised page could keep serving itself from a folder
 * it wrote. Registered under the same name after Capacitor's own plugins, this plugin replaces
 * it. It has none of that plugin's methods (only those every plugin inherits from Capacitor's
 * `Plugin`: listeners and permissions, which touch nothing), so a call to one from the page runs
 * nothing (the bridge logs the unknown method and leaves the call unanswered), and nothing ever
 * writes the folder Capacitor would restore at launch.
 */
package tv.stargazing.app.webview

import com.getcapacitor.Plugin
import com.getcapacitor.annotation.CapacitorPlugin

/** Capacitor's `WebView` plugin, without its methods: the app is served from its bundle only. */
@CapacitorPlugin(name = "WebView")
class LockedWebViewPlugin : Plugin()
