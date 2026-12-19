# Input, focus and the TV layout

The app is used alone with each input: touch, mouse, keyboard, a TV's remote (D-pad) and a
game controller. Nothing checks the device: the layout follows the screen and the input in use.
The code is in `app/src/lib/input/`; the screen border is in `app/src/lib/shell/`.

## Actions

Every key and controller button becomes one of ten actions (`actions.ts`): `up`, `down`, `left`,
`right`, `select`, `back`, `playPause`, `seekForward`, `seekBackward`, `menu`. Keys are matched
by `KeyboardEvent.key` only; a key pressed with a modifier is left to the browser.

| Action                        | Keys                                                   | Controller (standard mapping) |
| ----------------------------- | ------------------------------------------------------ | ----------------------------- |
| directions                    | arrows                                                 | D-pad, left stick past 0.5    |
| `select`                      | Enter                                                  | A                             |
| `back`                        | Escape, `GoBack`, `BrowserBack`, a mouse's Back button | B, View                       |
| `playPause`                   | `MediaPlayPause`                                       | X                             |
| `seekBackward`, `seekForward` | `MediaRewind`, `MediaFastForward`                      | LB, RB                        |
| `menu`                        | `ContextMenu` (a remote's Menu key)                    | Y, Menu                       |

The player takes the actions first while it shows (`PlayerScreen.action`): `playPause` and
seeking wherever it plays (picture-in-picture included), and on its page, with the focus on the
picture or nowhere, left and right seek and show the controls (the focus staying on the picture, so
the next arrow seeks again), and up, down and `select`
show them with the focus on play; on a control, the arrows move focus as anywhere else (the
volume is a control: the arrows never change it from the picture). The seek bar and the volume
adjust on `select` (`ADJUST_ON_SELECT` in `focused-control.ts`): sitting among other controls,
their own arrows would trap focus, so the arrows move focus past them until `select` starts
adjusting one (marked `data-adjusting`, drawn with a thicker ring). The arrows then change it:
the volume by 5 %, the seek bar's preview by the seek step. `select` ends it (the seek bar seeks
there), `back` too (the seek bar cancels its preview), and so does focus leaving it. The control
bar is a navigation row (`NAVIGATION_ROW`): left and right step through its controls in order even
when a narrow window wraps it onto two rows, and the player's view is one navigation group, so up
from the bar reaches the skip button and the bar above before the app's header. The keys no action uses reach the player's own shortcuts
(`player-shortcuts.ts`): Space and K, F, M, C, N and `MediaTrackNext`, P, T, `<` and `>`.

A key or button held down repeats only the directions and the seeks (`repeatsWhenHeld`). The
system's repeats of any other action's key (a keyboard's or a remote's Enter, Escape or
play-pause key) and of every player shortcut do nothing, and nothing else acts on them: a held
key never presses a button again and again, goes back page after page, toggles playback on and
off, or sends a room change after change. A controller's buttons don't repeat either.

`InputController` (`input-controller.ts`, created by the root layout, shared by context) listens
to `keydown` in the capture phase, before any component. An action goes to the handlers the app
registers with `handle(action, handler)` (the latest first: the title preview, the screen-border
setup), then to its default:

- **Directions** move focus spatially, unless the focused control uses that arrow itself
  (`focused-control.ts`): a text field moves its caret until it reaches an end, a slider or a
  segmented control changes along its orientation (focus leaves across it), a menu or a list
  moves among its items. A select field (`horizon-design`'s `Select`) keeps no arrow (its value
  would change unseen): focus moves, and `select` opens its list. The app has no native
  `<select>`: the spatial navigation library doesn't count one, so a remote couldn't reach it,
  and a controller couldn't open one (`showPicker` needs a user activation the Gamepad API
  doesn't give, and arrives only with Chromium 121).
- **`select`** is left to the browser for keys (Enter activates links and buttons, and submits
  a search, and lists choose their highlighted item), except on switches and radio buttons,
  which only toggle on Space natively; a controller's A clicks the focused element, sends a list
  the Enter it chooses on, and gives a text field focus anew and a click, as a tap would, to
  open the on-screen keyboard (on Android, the key the controller also sends still reaches the
  field).
- **A held `select`**: on an element marked `HOLD_SELECT` (a title card), `select` waits for its
  release. Let go within `HOLD_SELECT_MS` (0.5 s), it clicks the element; held that long, it
  dispatches `holdselect` on it instead (the card opens its preview), and the key's repeats, or the
  controller's copy as a key on Android, do nothing until it is let go. Focus leaving the element
  before then cancels it.
- **`back`** closes the open `horizon-design` dialog, menu or list (Escape reaches it by itself;
  other Backs send it the Escape it closes on), then lets a handler close its layer, then goes
  back to the latest page of the history that is neither the page shown nor a player's page
  (`shell/history-back.ts`, through the Navigation API's entries), so Back never brings a stream
  back; home when there is none. Escape in a search field with text clears it instead. A mouse's
  Back button, which Chromium would take as a history back of its own as it is released, is this
  `back` (`mouseup`, its default prevented), and no press on the page: a card's preview the
  pointer opened closes first, and only the next Back leaves. On Android, the system's
  Back arrives from the shell as a `back` key press (`systemBack`), and when nothing takes it the
  shell's rules replace going back in history (`goBackWith`: leave the app from the home page;
  see [the Android app](android.md)).

When nothing has focus (after a navigation, or the skip link's jump), the first direction or
`select` focuses the first element of the page's content on screen.

## Controllers

The Gamepad API module (`gamepad-loop.ts`) is loaded on demand, when the first controller
connects. It reads controllers with the standard mapping on each animation frame, only while one
is connected and the page is visible. `gamepad-reader.ts` turns each reading into actions: one per
press; directions and seeks held down repeat after 400 ms, every 160 ms at first, each interval
15 % shorter than the one before, down to 50 ms. The stick presses past 0.5 and lets go below
0.35, so a stick resting near the threshold doesn't press again and again.

On Android, a controller's D-pad and buttons also reach the page as keys (and B as the system's
Back). `press-deduplication.ts` makes each press one action: a key action and a controller
action that are the same and arrive within 150 ms, in either order, are one press, and the
system's key repeats are dropped while the controller holds that direction (it repeats it
itself). The copy does what the original did: its key is cancelled when the app acted on the
original, and left to the browser and the control when it didn't. A controller sends the arrows a slider or a menu reads to them as key events; a native
radio button, which only moves on a real key, is moved by the controller itself.

## Spatial navigation

`@bbc/tv-lrud-spatial` finds the next element in a direction; `spatial-navigation.ts` is the only
module that imports it. It moves real DOM focus, and components configure it with attributes:

- `nav`, `section` and the `FOCUS_GROUP` class (`lrud-container`) make a group. A direction
  prefers the group's own elements, and entering a group focuses the element last focused in it
  (its `data-focus`, an element id), else its first. Title rows name their first card, so down
  from one row lands on the next row's cards, and up from the cards reaches the row's "See all".
  Cards therefore carry element ids unique in the page.
- `data-block-exit` keeps focus in a group in some directions: a grid whose next page is coming
  keeps `down` (`title/list-focus.ts`), the hero's actions keep `left` and `right`, and the
  header's navigation keeps `left`, so Left stays on its first link (`shell/AppFrame.svelte`).
- `WHOLE_AREA` measures a group by its whole box: a slider, whose thumb alone is small.
- `NOT_NAVIGABLE` (`lrud-ignore`) takes an element out: the skip link, which Tab still reaches.
- The library counts links, buttons, inputs and elements with a `tabindex`.

From the page's content, a direction prefers the page's own elements (even scrolled away above,
a banner's buttons), and from the header the header's own: only up and down cross between them,
so going up a page reaches its top before the header, and right along the header stops at its
end (Settings). An element scrolled out of sight in a list the focus isn't in is never a candidate: its place past
the list's edge could be nearer than what shows (the button under the player's scrolled list of
subtitle languages). Within its own list it is, and focusing it scrolls to it, as in a row of
cards. A group of radio buttons is entered at its checked one. In a column of radio buttons (the
player's quality, audio, provider and speed), the arrows only move focus, along the column and past
it, and `select` checks one: checking each on the way would switch the stream at every step. A row
(a segmented control) keeps its arrows, which change it. While a modal dialog is open, navigation
stays in it, and while a select's or a menu's open list has focus, in that list (a select's list
sits in a portal, outside the dialog it opened from). The trailer's frame is never entered, so focus stays in our document. The element
focused scrolls into view by the least, keeping room around it: every focusable element has a
`scroll-margin`, and the page's `scroll-padding` clears the sticky header, the bottom navigation
and the screen border. Elements of the sticky header (`data-always-in-view`) never scroll the
page. Rows snap to their cards for touch only (`pointer-coarse:`): snapping would fight the
focus's scrolling.

## Focus is never lost

`focus-keeper.ts` remembers the focused element and where it was. When it leaves the page
(replaced by a list's update, a button hidden once pressed) and nothing took focus within
100 ms (time for a closing dialog to give focus back itself), the nearest element takes it — and
the page scrolls to it for a keyboard, remote or controller only, whose focus is the only way to
the page; never after a tap or a click, where the page moving under the finger takes the user's
place away. Navigations are left alone: SvelteKit puts focus at the start of the new page. Going
back, the root layout's `snapshot` gives focus to the element nearest where it was when the user
left, once the page's lists and scroll position are back (`title/list-place.svelte.ts`).

## The TV layout

The layout reacts to the screen and the input, never to the device. On a screen with no pointing
device at all (`@media (any-pointer: none)`: a TV and its remote), the root font size grows with
the screen's width (`max(100%, 100vw / 48)`), so the interface is laid out as 48 rem wide: on a
1080p TV, whatever its WebView's pixel ratio, body text is about 32 device pixels, readable from
three metres. Breakpoints are unaffected (media queries use the initial font size). Focus styles
are `horizon-design`'s, on `:focus-visible`.

Every target is at least 48 × 48 CSS pixels through `horizon-design`'s densities, set on `<html>`
by `shell/density.ts`: `touch` everywhere (its controls are 48 px high or more, and smaller ones,
such as a switch, get a 48 px hit area), and `tv` under the TV layout, whose controls are as high
as their larger text needs, with little space around it, and whose focus rings are 4 px wide,
3 px out. The app's own targets use the kit's `touch-target` size (`min-h-touch-target`).

Text entry uses the system's on-screen keyboard: Android TV has one, opened by selecting the
field. Android opens it as soon as a field takes the focus, and it then takes every arrow, so a
field the arrows reach is read-only until `select`, a tap, a typed character or focus leaving it
(`on-screen-keyboard`): a remote passes over the search field without being held in its
keyboard. Read-only rather than `inputmode="none"`, since Android's WebView keeps a remote's OK
from the page on an editable field. The keyboard's search key, like the search button inside the field, submits the search at once
and moves the focus to that button, which closes the keyboard (it would otherwise stay open over
the results) and leaves Down to reach them. A keyboard of our own would duplicate the
system's and break with its languages and voice input, so there is none.

## Screen border

TVs may crop the picture's edges, not always as much on each side. The "Screen border" setting (a
device setting) has one value per edge (top, bottom, left, right), each 0 to 10 % of the screen's
size across it (its height for the top and bottom, its width for the sides), default 0. It sets
`--screen-border-top`, `-bottom`, `-left` and `-right` on `<html>`, which the frame's padding,
the sticky header, the bottom navigation, the dialogs and the page's scroll padding use.

The setup (`ScreenBorderSetup.svelte`) draws a frame along the border, with a slider per edge
(`ScreenBorderSliders.svelte`, the setup's own: the settings page opens the setup) to widen it: up and down go from one
slider to the next, left and right change the focused one. It opens from Settings and the welcome screen ("Set up
screen border"). On the first start, a screen with no pointing device at all (the TV layout's)
shows the setup at once, so the welcome screen never shows before it. Otherwise the session's
first input decides (`screen-border-check.ts`): a direction or `select` from a controller or from keys shows
the setup before anything else (keys whatever pointing device the device reports: TVs often
report one, through their remote's Bluetooth profile or an "air mouse", so a remote's keys can't
be told from a keyboard's), and that press (and its
copy from the other source, on Android) does nothing more. Any first input ends the check for good (`screenBorderChecked`), but only when the
settings are saved: otherwise the check would come back at every start.
