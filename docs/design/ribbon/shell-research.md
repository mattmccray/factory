# Ribbon shell research

- Date: 2026-12-02
- Question: would a different system-webview desktop shell fit Andon's macOS Ribbon better than
  Tiny JS 0.78 (https://tinyjs.app), which the Mac app uses today?
- Method: primary sources only (official docs, source at a pinned commit, issue trackers, Apple's
  AppKit docs, WebKit and Chromium source). Every claim links to the source that owns it. "Not
  found" means I searched the named source and the capability isn't there; it does not mean it is
  impossible.
- Nothing here was run. The WebKit conclusions come from reading source, so each has a cheap
  runtime check listed under [What to try first](#what-to-try-first).

Versions and commits read (all fetched 2026-12-02):

| Project | Version | Commit read |
|---|---|---|
| Tiny JS | 0.78.0 (2026-11-30, latest release) | [`tarwin/tinyjsapp@b2eff50`](https://github.com/tarwin/tinyjsapp/tree/b2eff50131c86dcc183805a85e47ea92d957c371) |
| WebKit | `main` | [`WebKit/WebKit@5198179`](https://github.com/WebKit/WebKit/tree/519817903ebf1bbdcc0f9d701a6b223b2a676be2) |
| Tauri | 2.13.0 (2026-11-28) | [`tauri-apps/tauri@bd9e9fd`](https://github.com/tauri-apps/tauri/tree/bd9e9fd08f9339e5d32aaf9147d3eed768d1a72c); wry 0.58.2 [`@58793d6`](https://github.com/tauri-apps/wry/tree/58793d6e882a848145e34e2c5612950f4c9de6c6); tao 0.38.0 [`@06fac6c`](https://github.com/tauri-apps/tao/tree/06fac6cc5d00b4fa75f0a11856338318be1c4385); plugins [`@c45784b`](https://github.com/tauri-apps/plugins-workspace/tree/c45784b2b197e82afa8928a3e35c18a4ce4386ad) |
| tauri-nspanel | 2.1.1 (branch `v2.1`) | [`ahkohd/tauri-nspanel@3ffa93e`](https://github.com/ahkohd/tauri-nspanel/tree/3ffa93ed14e0f8e857e43619b4157f2a685d35a4) |
| Electrobun | 2.0.8 (2026-12-01) | [`blackboardsh/electrobun@3a618ef`](https://github.com/blackboardsh/electrobun/tree/3a618ef823e6d7755326b8783ca5b9e14b94a209) |
| Wails | v2 and v3.1.0 (2026-11-01, latest stable; v3 is no longer alpha) | [`wailsapp/wails@fefa519`](https://github.com/wailsapp/wails/tree/fefa519a5fd5573fc03c7e380dce43281bab7ddd) |
| Neutralinojs | 6.11.0 (2026-11-30) | [`neutralinojs/neutralinojs@790080c`](https://github.com/neutralinojs/neutralinojs/tree/790080cb7ec8daab8de2e7b7a3747fc1b321b612) |
| webview/webview | `master` | [`webview/webview@f244320`](https://github.com/webview/webview/tree/f244320ab0d82fdab98a094e02996fc26d0ffd0c) |
| Saucer | 8.0.0 (2025-12-28) | [`saucer/saucer@c7dca16`](https://github.com/saucer/saucer/tree/c7dca16ca84b6ebde3ec74e8944238740eb38694) |
| Electron (reference only) | 45.6.0 (2026-12-02) | [`electron/electron@bca345b`](https://github.com/electron/electron/tree/bca345b7e12e686966b5a249124938aa8c87631a); Chromium [`@d9d32db`](https://github.com/chromium/chromium/tree/d9d32db3ea52e97f18d892f476c48360722fe96d) |

## TL;DR

**Recommendation: don't switch shells yet.** Fix Andon's Tiny JS API allowlist first, since it
is probably why the cursor poll did nothing. Then ask Tiny JS upstream for an atomic, animated
`setBounds` and for click-through by region; Tiny is MIT and its whole macOS launcher is one file.
If Tiny won't take those, **Electrobun** fits best (a TypeScript backend on Bun, the system
WKWebView, an atomic `setFrame`, and an in-process FFI escape hatch). **Tauri v2 + tauri-nspanel**
is a close second: it is stronger on the panel, but its backend is Rust.

What the sources show:

1. **The cursor poll was probably blocked by Andon's own config, not by macOS.** The page's
   `tiny.app.mousePosition()` sends the wire call `app.mouse`
   ([tiny.js L893](https://github.com/tarwin/tinyjsapp/blob/b2eff50131c86dcc183805a85e47ea92d957c371/runtime/tiny.js#L893)).
   The backend's API gate checks that wire name
   ([bridge.js L4278-L4281](https://github.com/tarwin/tinyjsapp/blob/b2eff50131c86dcc183805a85e47ea92d957c371/runtime/bridge.js#L4278-L4281)).
   The match is exact or `prefix.*`
   ([bridge.js L1123-L1125](https://github.com/tarwin/tinyjsapp/blob/b2eff50131c86dcc183805a85e47ea92d957c371/runtime/bridge.js#L1123-L1125)).
   - `apps/andon/tinyjs.json` disables `*` and enables `"app.mousePosition"`, which never matches
     `app.mouse`. So every call rejects with `"app.mouse" is disabled by tinyjs.json "api"`.
   - Andon's poll treats a failing reader as "no poll, never an error"
     (`apps/andon-ui/src/ribbon.ts`, `CursorPoll`), so the failure is silent.
   - The native side reads `[NSEvent mouseLocation]`
     ([launcher-macos.cc L4726-L4745](https://github.com/tarwin/tinyjsapp/blob/b2eff50131c86dcc183805a85e47ea92d957c371/native/launcher-macos.cc#L4726-L4745)),
     which Apple documents as returning the position "regardless of the current event or pending
     events" ([NSEvent.mouseLocation](https://developer.apple.com/documentation/appkit/nsevent/mouselocation)).
     It does not depend on the app being active.
   - Running with `TINYJS_DEBUG=1` logs `denied "app.mouse"` if this is the cause
     ([bridge.js L4279](https://github.com/tarwin/tinyjsapp/blob/b2eff50131c86dcc183805a85e47ea92d957c371/runtime/bridge.js#L4279)).
2. **No shell gives real `:hover` in a non-key panel without native code, except Electron.**
   WKWebView's own tracking area is `NSTrackingActiveInKeyWindow` unless the user's scroller style
   is "legacy" (System Settings > Show scroll bars: Always). See [The WebKit fact](#the-webkit-fact).
   - Any wrapper with native access can fix this: re-create WebKit's tracking area with
     `NSTrackingActiveAlways`, or feed it moves through the `_simulateMouseMove:` SPI.
   - Tiny JS can't: its FFI lives in the backend process, not the process that owns the window.
3. **#2 (atomic, animated frame):**
   - Electrobun has an atomic `setFrame`, not animated.
   - Electron has `setBounds(bounds, animate)`.
   - Wails v3's `SetBounds` is two calls, and its size step animates.
   - Tauri, Neutralino, Wails v2 and Tiny have separate position and size calls only.
   - Anything with a native handle can call `setFrame:display:animate:`.
4. **#3 (click-through by region):** every candidate's click-through is whole-window. Electron
   adds `forward: true`, which keeps mouse moves coming while the window ignores clicks; that is
   the building block for toggling by region. Elsewhere it takes native code: toggle
   `ignoresMouseEvents` from a global mouse-moved monitor against the chip rectangles.

## The WebKit fact

**Question:** does WKWebView in a non-key panel of an inactive app get mouse-moved events if the
hosting window or a tracking area is set up for it?

**Answer:**

- **Not by default.** Setting `acceptsMouseMovedEvents` on the window does not change that.
- **It does when WebKit's own tracking area is `NSTrackingActiveAlways`.** WebKit sets that itself
  only for legacy (always-visible) scrollers.
- **A wrapper with native access can force it.**

The evidence:

1. **WebKit's own tracking area is `ActiveInKeyWindow` by default.**
   - `trackingAreaOptions()` returns `NSTrackingMouseMoved | NSTrackingMouseEnteredAndExited |
     NSTrackingInVisibleRect | NSTrackingCursorUpdate`. It adds `NSTrackingActiveAlways` only when
     `_NSRecommendedScrollerStyle() == NSScrollerStyleLegacy`, and otherwise
     `NSTrackingActiveInKeyWindow`
     ([WebViewImpl.mm L1357-L1366](https://github.com/WebKit/WebKit/blob/519817903ebf1bbdcc0f9d701a6b223b2a676be2/Source/WebKit/UIProcess/mac/WebViewImpl.mm#L1357-L1366)).
     The comment there reads: "Legacy style scrollbars have design details that rely on tracking
     the mouse all the time."
   - The same choice is made again when the scroller style changes
     ([PageClientImplMac.mm L817-L827](https://github.com/WebKit/WebKit/blob/519817903ebf1bbdcc0f9d701a6b223b2a676be2/Source/WebKit/UIProcess/mac/PageClientImplMac.mm#L817-L827)).
     That path calls `updatePrimaryTrackingAreaOptions`, which removes the area and re-adds it
     ([WebViewImpl.mm L4421-L4427](https://github.com/WebKit/WebKit/blob/519817903ebf1bbdcc0f9d701a6b223b2a676be2/Source/WebKit/UIProcess/mac/WebViewImpl.mm#L4421-L4427)).
2. **Mouse moves reach WebKit only through that tracking area.**
   - Its owner is a private `WKMouseTrackingObserver`. The source says this is "instead of the
     WKWebView ... we only want to process mouse events from our tracking area", to avoid
     duplicate events (rdar://88025610)
     ([WebViewImpl.mm L243-L292](https://github.com/WebKit/WebKit/blob/519817903ebf1bbdcc0f9d701a6b223b2a676be2/Source/WebKit/UIProcess/mac/WebViewImpl.mm#L243-L292)).
   - The observer forwards a move only when the web view is the topmost view under the cursor.
   - `WKWebView` overrides `mouseDown:`, `mouseUp:`, `mouseDragged:` and the right-button variants,
     but not `mouseMoved:`
     ([WKWebViewMac.mm L575-L620](https://github.com/WebKit/WebKit/blob/519817903ebf1bbdcc0f9d701a6b223b2a676be2/Source/WebKit/UIProcess/API/mac/WKWebViewMac.mm#L575-L620)).
     So the window's `acceptsMouseMovedEvents`, or a wrapper's own tracking area owned by some
     other view, never reaches WebCore.
   - Apple's docs say only that `acceptsMouseMovedEvents` makes the window accept and distribute
     moves ([doc](https://developer.apple.com/documentation/appkit/nswindow/acceptsmousemovedevents)).
     They say nothing about key windows or inactive apps.
3. **`NSTrackingActiveAlways` is the documented "inactive app" mode.**
   - Apple: "The owner receives messages regardless of first-responder status, window status, or
     application status"
     ([NSTrackingArea.Options.activeAlways](https://developer.apple.com/documentation/appkit/nstrackingarea/options-swift.struct/activealways)).
   - Compare `activeInKeyWindow`: "when the view is in the key window"
     ([doc](https://developer.apple.com/documentation/appkit/nstrackingarea/options-swift.struct/activeinkeywindow)).
   - Also "At all times regardless of application activation"
     ([Event Handling Guide, Using Tracking-Area Objects](https://developer.apple.com/library/archive/documentation/Cocoa/Conceptual/EventOverview/TrackingAreaObjects/TrackingAreaObjects.html)).
4. **WebCore doesn't gate hover on window activity (as far as I read).**
   - `EventHandler::mouseMoved` goes to `handleMouseMoveEvent`
     ([EventHandler.cpp L2339-L2360](https://github.com/WebKit/WebKit/blob/519817903ebf1bbdcc0f9d701a6b223b2a676be2/Source/WebCore/page/EventHandler.cpp#L2339-L2360)),
     and `Document::updateHoverActiveState` sets `:hover`
     ([Document.cpp L10323](https://github.com/WebKit/WebKit/blob/519817903ebf1bbdcc0f9d701a6b223b2a676be2/Source/WebCore/dom/Document.cpp#L10323)).
   - I found no check of focus or active state on that path. The legacy-scroller mode above also
     depends on moves being processed while the window is inactive.
5. **Two native ways to deliver moves while inactive:**
   - **(a) Public AppKit only.** Walk `webView.trackingAreas`, find the area whose owner is
     WebKit's observer and whose options include `.activeInKeyWindow`. Add an equivalent area with
     `.activeAlways` and the same owner, and remove the old one. This is exactly what WebKit does
     in `updatePrimaryTrackingAreaOptions`. WebKit re-creates the area when the scroller style
     changes, so re-apply it then. It depends on WebKit internals (the owner class), so it could
     break in a future macOS.
     - `.cursorUpdate` must be dropped with `.activeAlways`: "The `cursorUpdate(with:)` message is
       not sent when the cursorUpdate option is specified along with this constant" (activeAlways
       doc above). So the pointer cursor still won't change over chips while inactive.
   - **(b) Private SPI.** Own a tracking area with `.activeAlways` on a view above or around the
     web view, and forward its events with `-[WKWebView _simulateMouseMove:]` (macOS 13+),
     `_simulateMouseEnter:` (15+) and `_simulateMouseExit:` (14+)
     ([WKWebViewPrivate.h L1020-L1022](https://github.com/WebKit/WebKit/blob/519817903ebf1bbdcc0f9d701a6b223b2a676be2/Source/WebKit/UIProcess/API/Cocoa/WKWebViewPrivate.h#L1020-L1022)).
     `_simulateMouseMove:` calls `WebViewImpl::mouseMoved` directly
     ([WKWebViewMac.mm L2311-L2324](https://github.com/WebKit/WebKit/blob/519817903ebf1bbdcc0f9d701a6b223b2a676be2/Source/WebKit/UIProcess/API/mac/WKWebViewMac.mm#L2311-L2324)).
     This is private API: fine for a personal, non-App-Store app, but unversioned.
6. **A third way costs the keyboard: make the panel key.** A non-activating panel can become key
   without activating the app, and then the `ActiveInKeyWindow` area fires.
   - tauri-nspanel's `hover_activate` example calls `make_key_window()` on mouse-enter, from a
     tracking area set to `active_always`
     ([main.rs L24, L66-L81](https://github.com/ahkohd/tauri-nspanel/blob/3ffa93ed14e0f8e857e43619b4157f2a685d35a4/examples/hover_activate/src-tauri/src/main.rs#L24-L81);
     [issue #77](https://github.com/ahkohd/tauri-nspanel/issues/77)).
   - The key window takes keystrokes, which ribbon-polish decision 2 already ruled out.
7. **Electron/Chromium solves this by window level.** Chromium's `acceptsMouseEventsOption`
   returns `kAlways` when `self.window.level > NSNormalWindowLevel`: "Always-on-top windows ...
   accepts all mouse events even if the window or the application is inactive"
   ([render_widget_host_view_cocoa.mm L931-L947](https://github.com/chromium/chromium/blob/d9d32db3ea52e97f18d892f476c48360722fe96d/content/app_shim_remote_cocoa/render_widget_host_view_cocoa.mm#L931-L947)).
   - Views-based content uses `NSTrackingActiveAlways` at the floating level
     ([bridged_content_view.mm L562-L590](https://github.com/chromium/chromium/blob/d9d32db3ea52e97f18d892f476c48360722fe96d/components/remote_cocoa/app_shim/bridged_content_view.mm#L562-L590), crbug.com/1214013).

**So what this means:** #1 is fixable in any shell that can run native code in the window's
process. It isn't fixable in Tiny JS 0.78 without a launcher change.

## Capability matrix

Legend: **yes** = built in and documented or in source; **partial** = some of it, or only through
the shell's escape hatch; **no** = not found in the named source; **unknown** = couldn't settle
it from primary sources. Numbers in brackets are notes, listed below the table.

| Requirement | Tiny JS 0.78 | Tauri v2 (+ tauri-nspanel) | Electrobun 2.0.8 | Wails v3.1 | Wails v2 | Neutralinojs 6.11 | webview/webview, Saucer (Bun/Deno FFI) | Swift baseline | Electron (ref) |
|---|---|---|---|---|---|---|---|---|---|
| 1. Hover while inactive | **partial** [T1] | **partial** [A1] | **partial** [E1] | **partial** [W1] | no [W2] | no [N1] | partial [B1] | **yes** [S1] | **yes** [X1] |
| 1b. Global cursor position from JS | yes [T2] | yes [A2] | yes [E2] | no on macOS [W3] | no [W2] | yes [N2] | no (DIY over FFI) [B1] | yes [S2] | yes [X2] |
| 2. Atomic set-frame | no [T3] | no; partial via `ns_window` [A3] | **yes** [E3] | no [W4] | no [W2] | no [N3] | no; Saucer: no [B2] | yes [S3] | yes [X3] |
| 2b. Animated frame | no [T3] | partial via `ns_window` [A3] | partial via FFI [E3] | partial (size only) [W4] | no | no [N3] | partial via native handle [B2] | yes [S3] | yes [X3] |
| 3. Click-through by region | no (whole window) [T4] | partial [A4] | partial [E4] | partial [W5] | no | no [N4] | partial [B2] | yes (DIY) [S4] | partial+ [X4] |
| 4a. Transparent, frameless, no shadow | yes [T5] | yes [A5] | partial [E5] | yes [W6] | partial [W2] | partial [N5] | partial [B2] | yes [S5] | yes |
| 4b. Floating level | yes [T6] | yes [A5] | yes [E5] | yes [W6] | yes [W2] | yes (always on top) [N3] | Saucer: yes [B2] | yes | yes |
| 4c. All Spaces and over fullscreen apps | yes [T6] | partial (core) / yes (nspanel) [A5] | partial [E5] | yes [W6] | no [W2] | no [N5] | no [B2] | yes [S5] | yes [X5] |
| 4d. Non-activating panel, first click | yes [T7] | yes with nspanel [A5] | partial [E5] | yes [W6] | no | no [N5] | no [B2] | yes [S5] | yes [X5] |
| 4e. Out of app switcher and Window menu | yes [T7] | yes with nspanel [A5] | partial [E5] | yes [W6] | no | no | no | yes | yes |
| 5. Tray, menus, context menus, windows, screens, notifications, store, login item | yes (used today) [T8] | mostly [A6] | mostly [E6] | mostly [W7] | partial [W2] | partial [N6] | no (library only) [B3] | DIY, all public API [S6] | yes |
| 5b. Backend language | JS on txiki.js (not Node) [T9] | Rust | **TypeScript on Bun** [E7] | Go | Go | C++ binary; logic in the page or extension processes [N6] | Bun/Deno + FFI; C++ | Swift (keep TS in the page or a child process) | Node |
| 6. Escape hatch to native | **no** in-process [T9] | **excellent**: `ns_window`, `with_webview`, `run_on_main_thread`, plugins [A7] | **good**: window `ptr` plus `bun:ffi` in-process [E7] | good: `NativeWindow()` plus cgo [W8] | cgo only by forking | fork the C++ [N6] | good: native handle [B2] | native | native addons |
| 7. System WKWebView | yes [T9] | yes [A8] | yes (CEF optional) [E8] | yes | yes | yes [N5] | yes | yes | **no** (Chromium) |

### Notes

**Tiny JS**

- **T1:** No tracking-area or `acceptsMouseMovedEvents` code in the launcher (searched
  [launcher-macos.cc](https://github.com/tarwin/tinyjsapp/blob/b2eff50131c86dcc183805a85e47ea92d957c371/native/launcher-macos.cc)).
  "Partial" means the JS polling fallback (synthetic enter and leave, no CSS `:hover`), which
  should work once the allowlist names `app.mouse` (TL;DR item 1).
- **T2:** `tiny.app.mousePosition()` maps to `app.mouse`
  ([tiny.js L893](https://github.com/tarwin/tinyjsapp/blob/b2eff50131c86dcc183805a85e47ea92d957c371/runtime/tiny.js#L893);
  [bridge.js L4131-L4134](https://github.com/tarwin/tinyjsapp/blob/b2eff50131c86dcc183805a85e47ea92d957c371/runtime/bridge.js#L4131-L4134)).
  The native side uses `[NSEvent mouseLocation]`
  ([launcher-macos.cc L4726-L4745](https://github.com/tarwin/tinyjsapp/blob/b2eff50131c86dcc183805a85e47ea92d957c371/native/launcher-macos.cc#L4726-L4745)).
- **T3:** The window ops are `pos <x> <y>`, with size separate. There is no combined frame op
  ([launcher-macos.cc L1641-L1645](https://github.com/tarwin/tinyjsapp/blob/b2eff50131c86dcc183805a85e47ea92d957c371/native/launcher-macos.cc#L1641-L1645)).
  `apps/andon/types/tiny.d.ts` has `setSize` and `setPosition` and no `setBounds` or `setFrame`.
  Andon calls them in sequence in `fitRibbon` (`apps/andon/src/backend.ts`, around L586-L589).
- **T4:** `clickthrough 1` sets `win.ignoresMouseEvents = YES` for the whole window
  ([launcher-macos.cc L2163-L2170](https://github.com/tarwin/tinyjsapp/blob/b2eff50131c86dcc183805a85e47ea92d957c371/native/launcher-macos.cc#L2163-L2170)).
- **T5:** `transparent` and `frame` chrome options are in `tiny.d.ts` (L85-L127). Andon's Ribbon
  chrome is in `apps/andon/src/appmenu.ts` L461-L512 (no window controls, so no shadow).
- **T6:**
  - `level` maps `floating` to `NSFloatingWindowLevel`.
  - `allspaces 1` sets `CanJoinAllSpaces | FullScreenAuxiliary`
    ([launcher-macos.cc L2171-L2188](https://github.com/tarwin/tinyjsapp/blob/b2eff50131c86dcc183805a85e47ea92d957c371/native/launcher-macos.cc#L2171-L2188)).
- **T7:**
  - `TinyPanel : NSPanel` keeps `NSWindowStyleMaskNonactivatingPanel` through style rewrites
    ([launcher-macos.cc L1985-L2015](https://github.com/tarwin/tinyjsapp/blob/b2eff50131c86dcc183805a85e47ea92d957c371/native/launcher-macos.cc#L1985-L2015)).
  - `acceptsFirstMouse` and `panel` are documented in `tiny.d.ts` L105-L127: "Panels aren't in
    the Window menu or ⌘` cycling."
- **T8:** Andon uses all of these today (`apps/andon/src/*.ts`, `apps/andon/types/tiny.d.ts`).
- **T9:**
  - Two processes: "The **backend** is your JavaScript running on txiki.js ... The **launcher** is
    a small native program ... that owns the window"
    ([how-it-works.md](https://github.com/tarwin/tinyjsapp/blob/b2eff50131c86dcc183805a85e47ea92d957c371/docs/docs/how-it-works.md)).
  - `tjs:ffi` exists, but in the backend process
    ([txiki.md L48](https://github.com/tarwin/tinyjsapp/blob/b2eff50131c86dcc183805a85e47ea92d957c371/docs/docs/txiki.md#L48)),
    so it can't reach the `NSWindow`.
  - The shell is ~6 MB ([llms.txt](https://tinyjs.app/llms.txt)).
  - The launcher is MIT licensed ([repo](https://github.com/tarwin/tinyjsapp)), so a fork or an
    upstream PR is the only native route.
  - Changelog through 0.78.0 (2026-11-30)
    ([CHANGELOG.md](https://github.com/tarwin/tinyjsapp/blob/b2eff50131c86dcc183805a85e47ea92d957c371/CHANGELOG.md)):
    no entries on hover, frames or click-through.
  - Issue search for hover, mouse and click-through turned up nothing relevant
    ([issues](https://github.com/tarwin/tinyjsapp/issues?q=hover)).

**Tauri v2 (+ tauri-nspanel)**

- **A1:**
  - wry's `WryWebView` is a WKWebView subclass that only overrides `acceptsFirstMouse:`
    ([wry_web_view.rs L59-L61](https://github.com/tauri-apps/wry/blob/58793d6e882a848145e34e2c5612950f4c9de6c6/src/wkwebview/class/wry_web_view.rs#L59-L61)),
    so it has the same WebKit gate.
  - The open feature request is [tauri#11386](https://github.com/tauri-apps/tauri/issues/11386)
    ("Receive mouse events on inactive window (macOS)", opened 2024-10-16, still open).
  - tauri-nspanel adds a configurable tracking area (`active_always`, `mouse_moved`) whose events
    reach Rust callbacks, not the web view
    ([panel.rs L125-L198, L275-L290, L788-L826](https://github.com/ahkohd/tauri-nspanel/blob/3ffa93ed14e0f8e857e43619b4157f2a685d35a4/src/panel.rs#L125-L198)).
  - From there, Rust can do 5(a) or 5(b) of the WebKit fact through objc2, or emit to the page.
- **A2:** `Window::cursor_position` and `AppHandle::cursor_position`
  ([window/mod.rs L1862](https://github.com/tauri-apps/tauri/blob/bd9e9fd08f9339e5d32aaf9147d3eed768d1a72c/crates/tauri/src/window/mod.rs#L1862);
  [app.rs L1018](https://github.com/tauri-apps/tauri/blob/bd9e9fd08f9339e5d32aaf9147d3eed768d1a72c/crates/tauri/src/app.rs#L1018)).
  tao reads `NSEvent::mouseLocation`
  ([util/mod.rs L107](https://github.com/tauri-apps/tao/blob/06fac6cc5d00b4fa75f0a11856338318be1c4385/src/platform_impl/macos/util/mod.rs#L107)).
- **A3:**
  - `set_size` and `set_position` are separate
    ([window/mod.rs L1941, L1980](https://github.com/tauri-apps/tauri/blob/bd9e9fd08f9339e5d32aaf9147d3eed768d1a72c/crates/tauri/src/window/mod.rs#L1941-L1987)).
  - tao implements them as `setFrameTopLeftPoint` and `setContentSize`
    ([window_delegate.rs L658-L692](https://github.com/tauri-apps/tao/blob/06fac6cc5d00b4fa75f0a11856338318be1c4385/src/platform_impl/macos/window_delegate.rs#L658-L692)).
  - `Webview::set_bounds` exists, but only for a child web view inside a window
    ([webview/mod.rs L1801](https://github.com/tauri-apps/tauri/blob/bd9e9fd08f9339e5d32aaf9147d3eed768d1a72c/crates/tauri/src/webview/mod.rs#L1801)).
  - Through `ns_window()`
    ([window/mod.rs L1746](https://github.com/tauri-apps/tauri/blob/bd9e9fd08f9339e5d32aaf9147d3eed768d1a72c/crates/tauri/src/window/mod.rs#L1744-L1750)),
    Rust can call `setFrame:display:animate:` on the main thread (`run_on_main_thread`, L1279).
- **A4:** `set_ignore_cursor_events` is whole-window
  ([window/mod.rs L2388](https://github.com/tauri-apps/tauri/blob/bd9e9fd08f9339e5d32aaf9147d3eed768d1a72c/crates/tauri/src/window/mod.rs#L2387-L2392);
  tao [window_delegate.rs L895-L897](https://github.com/tauri-apps/tao/blob/06fac6cc5d00b4fa75f0a11856338318be1c4385/src/platform_impl/macos/window_delegate.rs#L895-L897)).
  Toggling by region is DIY in Rust (see S4).
- **A5:**
  - Transparency uses WKWebView's private `drawsBackground` key
    ([wkwebview/mod.rs L1088-L1094](https://github.com/tauri-apps/wry/blob/58793d6e882a848145e34e2c5612950f4c9de6c6/src/wkwebview/mod.rs#L1088-L1094)).
  - `macOSPrivateApi` is "No-op in Tauri 2.12.1+ because the APIs are always enabled now"
    ([config.rs L3912-L3916](https://github.com/tauri-apps/tauri/blob/bd9e9fd08f9339e5d32aaf9147d3eed768d1a72c/crates/tauri-utils/src/config.rs#L3912-L3916)).
  - `set_shadow` and `set_always_on_top` exist (window/mod.rs L2164, L2222).
  - Core `set_visible_on_all_workspaces` sets only `CanJoinAllSpaces`, not `FullScreenAuxiliary`
    ([tao window_delegate.rs L1397-L1407](https://github.com/tauri-apps/tao/blob/06fac6cc5d00b4fa75f0a11856338318be1c4385/src/platform_impl/macos/window_delegate.rs#L1397-L1407)).
  - `accept_first_mouse` is on the builder
    ([webview_window.rs L962](https://github.com/tauri-apps/tauri/blob/bd9e9fd08f9339e5d32aaf9147d3eed768d1a72c/crates/tauri/src/webview/webview_window.rs#L962)).
  - tauri-nspanel adds a real `NSPanel` with `NonactivatingPanel`, `CanJoinAllSpaces` and
    `FullScreenAuxiliary`
    ([builder.rs L179, L227](https://github.com/ahkohd/tauri-nspanel/blob/3ffa93ed14e0f8e857e43619b4157f2a685d35a4/src/builder.rs#L179-L227);
    [panel.rs L588-L640](https://github.com/ahkohd/tauri-nspanel/blob/3ffa93ed14e0f8e857e43619b4157f2a685d35a4/src/panel.rs#L588-L640)).
- **A6:**
  - Tray, menus and `popup_menu` for context menus
    ([window/mod.rs L1568](https://github.com/tauri-apps/tauri/blob/bd9e9fd08f9339e5d32aaf9147d3eed768d1a72c/crates/tauri/src/window/mod.rs#L1568)).
  - Multiple windows.
  - Plugins `notification`, `store`, `autostart`
    ([plugins-workspace/plugins](https://github.com/tauri-apps/plugins-workspace/tree/c45784b2b197e82afa8928a3e35c18a4ce4386ad/plugins)).
  - **Gap:** `Monitor` has a name, size, position, work area and scale, but no stable uid
    ([window/mod.rs L58-L64](https://github.com/tauri-apps/tauri/blob/bd9e9fd08f9339e5d32aaf9147d3eed768d1a72c/crates/tauri/src/window/mod.rs#L58-L64)).
    No monitor-change event was found in tao's macOS code. Both are DIY through objc2.
- **A7:** `ns_window`, `ns_view`, `with_webview(PlatformWebview)` and `run_on_main_thread`
  ([webview/mod.rs L2004](https://github.com/tauri-apps/tauri/blob/bd9e9fd08f9339e5d32aaf9147d3eed768d1a72c/crates/tauri/src/webview/mod.rs#L2004)).
  tauri-nspanel itself shows the pattern: it isa-swizzles the Tauri window into an `NSPanel`
  subclass.
- **A8:** wry on macOS is WKWebView (`src/wkwebview/`).

**Electrobun**

- **E1:**
  - `ElectrobunWebView : WKWebView` only adds `acceptsFirstMouse:`
    ([window_input.h L10-L17](https://github.com/blackboardsh/electrobun/blob/3a618ef823e6d7755326b8783ca5b9e14b94a209/package/src/native/macos/window_input.h#L10-L17)),
    so it has the same WebKit gate.
  - The container's own tracking area is `NSTrackingMouseMoved | NSTrackingActiveInKeyWindow`
    ([nativeWrapper.mm L1572-L1583](https://github.com/blackboardsh/electrobun/blob/3a618ef823e6d7755326b8783ca5b9e14b94a209/package/src/native/macos/nativeWrapper.mm#L1572-L1583)).
  - Fixable through the escape hatch (E7).
- **E2:** `Screen.getCursorScreenPoint()` and `getAllDisplays()`
  ([native.ts L3218-L3240](https://github.com/blackboardsh/electrobun/blob/3a618ef823e6d7755326b8783ca5b9e14b94a209/package/src/sdks/main/proc/native.ts#L3218-L3240)).
- **E3:** `BrowserWindow.setFrame(x, y, w, h)`
  ([BrowserWindow.ts L414-L417](https://github.com/blackboardsh/electrobun/blob/3a618ef823e6d7755326b8783ca5b9e14b94a209/package/src/sdks/main/core/BrowserWindow.ts#L414-L417))
  calls `setFrame:display:YES animate:NO` once
  ([nativeWrapper.mm L9603-L9615](https://github.com/blackboardsh/electrobun/blob/3a618ef823e6d7755326b8783ca5b9e14b94a209/package/src/native/macos/nativeWrapper.mm#L9603-L9615)).
  It is atomic; animating takes FFI.
- **E4:** The only "passthrough" found is per *web view inside a window* (`setPassthrough`), for
  layered views ([nativeWrapper.mm L1263-L1275](https://github.com/blackboardsh/electrobun/blob/3a618ef823e6d7755326b8783ca5b9e14b94a209/package/src/native/macos/nativeWrapper.mm#L1263-L1275)).
  Window-level `ignoresMouseEvents`: not found. It is DIY through FFI.
- **E5:**
  - `transparent` is a window option.
  - `setAlwaysOnTop` uses `NSFloatingWindowLevel`
    ([nativeWrapper.mm L9490-L9493](https://github.com/blackboardsh/electrobun/blob/3a618ef823e6d7755326b8783ca5b9e14b94a209/package/src/native/macos/nativeWrapper.mm#L9490-L9493)).
  - `setVisibleOnAllWorkspaces` sets only `CanJoinAllSpaces`
    ([nativeWrapper.mm L10882-L10893](https://github.com/blackboardsh/electrobun/blob/3a618ef823e6d7755326b8783ca5b9e14b94a209/package/src/native/macos/nativeWrapper.mm#L10882-L10893)).
  - A `NonactivatingPanel` style flag exists
    ([nativeWrapper.mm L723-L724](https://github.com/blackboardsh/electrobun/blob/3a618ef823e6d7755326b8783ca5b9e14b94a209/package/src/native/macos/nativeWrapper.mm#L723-L724)).
    But windows are `ElectrobunInputWindow : NSWindow`, not `NSPanel`
    ([window_input.h L58](https://github.com/blackboardsh/electrobun/blob/3a618ef823e6d7755326b8783ca5b9e14b94a209/package/src/native/macos/window_input.h#L58)).
    Apple defines the flag as "The window is a panel or a subclass of NSPanel that does not
    activate the owning app"
    ([doc](https://developer.apple.com/documentation/appkit/nswindow/stylemask-swift.struct/nonactivatingpanel)),
    so on a plain `NSWindow` its effect is **unknown**.
  - `setHasShadow`: not found.
- **E6:**
  - `Tray`, `ApplicationMenu`, `showContextMenu`
    ([core/](https://github.com/blackboardsh/electrobun/tree/3a618ef823e6d7755326b8783ca5b9e14b94a209/package/src/sdks/main/core)).
  - Multiple `BrowserWindow`s.
  - `showNotification`
    ([Utils.ts L107](https://github.com/blackboardsh/electrobun/blob/3a618ef823e6d7755326b8783ca5b9e14b94a209/package/src/sdks/main/core/Utils.ts#L107)).
  - `setDockIconVisible`.
  - **Not found:** launch at login, display-change events, stable display ids. These are DIY.
    A settings store isn't needed: Bun has files and `bun:sqlite`.
- **E7:**
  - App code is TypeScript on Bun and runs in a **Worker**, because the main thread is blocked by
    the native event loop
    ([launcher/main.ts L209, L249](https://github.com/blackboardsh/electrobun/blob/3a618ef823e6d7755326b8783ca5b9e14b94a209/package/src/launcher/main.ts#L209-L249)).
  - The native wrapper is `dlopen`ed into the same process
    ([native.ts L1171](https://github.com/blackboardsh/electrobun/blob/3a618ef823e6d7755326b8783ca5b9e14b94a209/package/src/sdks/main/proc/native.ts#L1171)),
    and `BrowserWindow.ptr` returns the `NSWindow*`
    ([BrowserWindow.ts L142-L144](https://github.com/blackboardsh/electrobun/blob/3a618ef823e6d7755326b8783ca5b9e14b94a209/package/src/sdks/main/core/BrowserWindow.ts#L142-L144)).
  - The clean escape hatch is a small Objective-C dylib of your own that takes that pointer and
    `dispatch_async`es to the main queue, called with `bun:ffi` `dlopen`. AppKit must not be
    driven from the Worker thread.
- **E8:** "system webview or CEF", with `bundleCEF` opt-in
  ([README](https://github.com/blackboardsh/electrobun/blob/3a618ef823e6d7755326b8783ca5b9e14b94a209/README.md)).
  The bundle ships the Bun runtime. No size figure was found in the README.

**Wails**

- **W1:** Same WebKit gate. `NativeWindow()` plus cgo gives the native fix.
- **W2 (Wails v2):**
  - `mac.Options` offers only `TitleBar`, `Appearance`, `WebviewIsTransparent`,
    `WindowIsTranslucent` and a few others
    ([mac.go](https://github.com/wailsapp/wails/blob/fefa519a5fd5573fc03c7e380dce43281bab7ddd/v2/pkg/options/mac/mac.go)).
  - The runtime window API has separate `WindowSetSize`, `WindowSetPosition` and
    `WindowSetAlwaysOnTop`, and no window creation
    ([runtime/window.go](https://github.com/wailsapp/wails/blob/fefa519a5fd5573fc03c7e380dce43281bab7ddd/v2/pkg/runtime/window.go)).
  - No tray on macOS (not found in `v2/internal`). Single window.
- **W3:** Cursor position helpers exist only on Linux (`getMousePosition` in `linux_*.go`).
  Not found for macOS in `v3/pkg/application`.
- **W4:**
  - `setBounds` is `windowSetPosition` and then `windowSetSize`, with the comment
    "DOTO: do it in a single step"
    ([webview_window_darwin.go L1868-L1872](https://github.com/wailsapp/wails/blob/fefa519a5fd5573fc03c7e380dce43281bab7ddd/v3/pkg/application/webview_window_darwin.go#L1868-L1872)).
  - `windowSetSize` itself calls `setFrame:… animate:YES`
    ([L325-L331](https://github.com/wailsapp/wails/blob/fefa519a5fd5573fc03c7e380dce43281bab7ddd/v3/pkg/application/webview_window_darwin.go#L325-L331)).
    That is animated, but not together with the move: likely the same shake.
- **W5:** `SetIgnoreMouseEvents` is whole-window
  ([webview_window.go L1861](https://github.com/wailsapp/wails/blob/fefa519a5fd5573fc03c7e380dce43281bab7ddd/v3/pkg/application/webview_window.go#L1861);
  [options L230-L231](https://github.com/wailsapp/wails/blob/fefa519a5fd5573fc03c7e380dce43281bab7ddd/v3/pkg/application/webview_window_options.go#L230-L231)).
- **W6:**
  - `MacWindowClassPanel` creates an `NSPanel`, with a `NonActivating` preference
    ([webview_window_options.go L666-L677](https://github.com/wailsapp/wails/blob/fefa519a5fd5573fc03c7e380dce43281bab7ddd/v3/pkg/application/webview_window_options.go#L666-L677);
    [webview_panel_darwin_purego.go L17-L45](https://github.com/wailsapp/wails/blob/fefa519a5fd5573fc03c7e380dce43281bab7ddd/v3/pkg/application/webview_panel_darwin_purego.go#L17-L45)).
  - Also `WindowLevel` (L644), `DisableShadow` (L618-L619) and `CollectionBehavior`. The
    Spotlight example uses `CanJoinAllSpaces | FullScreenAuxiliary`
    ([examples/spotlight/main.go L56-L59](https://github.com/wailsapp/wails/blob/fefa519a5fd5573fc03c7e380dce43281bab7ddd/v3/examples/spotlight/main.go#L56-L59)).
- **W7:**
  - System tray, context menus, `ScreenManager` (`screen_darwin.go`), autostart
    (`autostart_darwin.go`).
  - Services `notifications` and `kvstore`
    ([v3/pkg/services](https://github.com/wailsapp/wails/tree/fefa519a5fd5573fc03c7e380dce43281bab7ddd/v3/pkg/services)).
- **W8:** `NativeWindow() unsafe.Pointer`
  ([webview_window.go L1704](https://github.com/wailsapp/wails/blob/fefa519a5fd5573fc03c7e380dce43281bab7ddd/v3/pkg/application/webview_window.go#L1703-L1706)).

**Neutralinojs**

- **N1:** No tracking area in its vendored webview (`lib/webview/webview.h`).
- **N2:** `computer.getMousePosition` reads `CGEventGetLocation`
  ([router.cpp](https://github.com/neutralinojs/neutralinojs/blob/790080cb7ec8daab8de2e7b7a3747fc1b321b612/server/router.cpp);
  [computer.cpp L136](https://github.com/neutralinojs/neutralinojs/blob/790080cb7ec8daab8de2e7b7a3747fc1b321b612/api/computer/computer.cpp#L136)).
- **N3:** The window API is `move`, `setSize` and `setAlwaysOnTop`, with no bounds call
  ([router.cpp L54-L81](https://github.com/neutralinojs/neutralinojs/blob/790080cb7ec8daab8de2e7b7a3747fc1b321b612/server/router.cpp#L54-L81);
  [docs: window](https://neutralino.js.org/docs/api/window/)).
- **N4:** Click-through: not found.
- **N5:**
  - `transparent` is a window option
    ([window.cpp L1438](https://github.com/neutralinojs/neutralinojs/blob/790080cb7ec8daab8de2e7b7a3747fc1b321b612/api/window/window.cpp#L1438)).
  - Panel, Spaces and window level: not found in the router or docs.
- **N6:**
  - `window.create` works, but "Neutralinojs spawns a new process for each native window"
    ([docs](https://neutralino.js.org/docs/api/window/)).
  - It has a tray (`os.setTray`), `os.showNotification`, `storage.*` and `computer.getDisplays`
    (router.cpp).
  - Backend logic is the page or separate extension processes. Native changes mean forking the
    C++.

**webview/webview and Saucer (Bun/Deno FFI)**

- **B1:** webview/webview is a single-window library. `webview_get_window` and
  `webview_get_native_handle` expose the `NSWindow`/`WKWebView`
  ([api.h L107, L117](https://github.com/webview/webview/blob/f244320ab0d82fdab98a094e02996fc26d0ffd0c/core/include/webview/api.h#L107-L117)).
  Everything for #1 is DIY over FFI.
- **B2:** Saucer has `set_click_through` (whole window), `set_always_on_top`, and separate
  `set_size` and `set_position`
  ([window.hpp L117-L174](https://github.com/saucer/saucer/blob/c7dca16ca84b6ebde3ec74e8944238740eb38694/include/saucer/window.hpp#L117-L174)).
  Native `NSWindow*` and `WKWebView*` are available through its `webkit` module
  ([webkit.hpp L23-L29](https://github.com/saucer/saucer/blob/c7dca16ca84b6ebde3ec74e8944238740eb38694/include/saucer/modules/stable/webkit.hpp#L23-L29)).
- **B3:** No tray or app menus in either library's core (searched `include/`). You would be
  building a shell, not adopting one.

**Swift baseline (all public AppKit unless noted)**

- **S1:** WebKit fact, 5(a) or 5(b).
- **S2:** `NSEvent.mouseLocation`
  ([doc](https://developer.apple.com/documentation/appkit/nsevent/mouselocation)), pushed to the
  page with `evaluateJavaScript`.
- **S3:** `setFrame(_:display:animate:)` sets origin and size in one call, with optional "smooth
  resize" timed by `animationResizeTime(_:)`
  ([doc](https://developer.apple.com/documentation/appkit/nswindow/setframe(_:display:animate:))).
- **S4:**
  - `ignoresMouseEvents` is whole-window
    ([doc](https://developer.apple.com/documentation/appkit/nswindow/ignoresmouseevents)).
  - Toggle it from `NSEvent.addGlobalMonitorForEvents(matching: .mouseMoved)`, which receives
    copies of events posted to *other* apps (mouse events need no Accessibility permission; key
    events do)
    ([doc](https://developer.apple.com/documentation/appkit/nsevent/addglobalmonitorforevents(matching:handler:))).
    Pair it with a local monitor while over the window, and test against chip rectangles the page
    reports.
  - Apple doesn't document any automatic pass-through on transparent pixels (not found on the
    `ignoresMouseEvents` page).
- **S5:**
  - `NSPanel` with `.nonactivatingPanel`.
  - `collectionBehavior` `.canJoinAllSpaces` ("The window can appear in all spaces")
    ([doc](https://developer.apple.com/documentation/appkit/nswindow/collectionbehavior-swift.struct/canjoinallspaces))
    and `.fullScreenAuxiliary` ("The window displays on the same space as the full screen
    window") ([doc](https://developer.apple.com/documentation/appkit/nswindow/collectionbehavior-swift.struct/fullscreenauxiliary)).
  - `acceptsFirstMouse(for:)`
    ([doc](https://developer.apple.com/documentation/appkit/nsview/acceptsfirstmouse(for:))).
- **S6:** `NSStatusItem`, `NSMenu`, `UNUserNotificationCenter`, `SMAppService`, `NSScreen`, and
  `UserDefaults`. All are standard, but every one is code Andon would own.

**Electron (reference only, ruled out for size)**

- **X1:** Chromium accepts mouse events in inactive windows whose level is above normal (WebKit
  fact, item 7).
- **X2:** `screen.getCursorScreenPoint()`
  ([screen.md L107](https://github.com/electron/electron/blob/bca345b7e12e686966b5a249124938aa8c87631a/docs/api/screen.md#L107)).
- **X3:** `win.setBounds(bounds[, animate])`
  ([browser-window.md L842-L845](https://github.com/electron/electron/blob/bca345b7e12e686966b5a249124938aa8c87631a/docs/api/browser-window.md#L842-L845))
  is one `setFrame:display:YES animate:` call
  ([native_window_mac.mm L690-L704](https://github.com/electron/electron/blob/bca345b7e12e686966b5a249124938aa8c87631a/shell/browser/native_window_mac.mm#L690-L704)).
- **X4:**
  - `setIgnoreMouseEvents(ignore, { forward: true })` "forwards mouse move messages to Chromium,
    enabling mouse related events such as `mouseleave`"
    ([browser-window.md L1614-L1623](https://github.com/electron/electron/blob/bca345b7e12e686966b5a249124938aa8c87631a/docs/api/browser-window.md#L1614-L1623)).
  - That is the standard way to toggle click-through by region from the page. It still isn't
    pixel hit-testing.
- **X5:**
  - `type: 'panel'` "enables the window to float on top of full-screened apps"
    ([base-window-options.md L158-L164](https://github.com/electron/electron/blob/bca345b7e12e686966b5a249124938aa8c87631a/docs/api/structures/base-window-options.md#L158-L164)).
    It is a `NSWindowStyleMaskNonactivatingPanel` panel with `CanJoinAllSpaces |
    FullScreenAuxiliary`
    ([electron_ns_panel.mm L23-L35](https://github.com/electron/electron/blob/bca345b7e12e686966b5a249124938aa8c87631a/shell/browser/ui/cocoa/electron_ns_panel.mm#L23-L35)).
  - `setVisibleOnAllWorkspaces(…, { visibleOnFullScreen })`
    ([browser-window.md L1588-L1593](https://github.com/electron/electron/blob/bca345b7e12e686966b5a249124938aa8c87631a/docs/api/browser-window.md#L1588-L1593)).

## Per-candidate notes

- **Tiny JS 0.78 (today).**
  - Strengths: #4 and #5 are covered well, including a real non-activating `NSPanel` with
    `FullScreenAuxiliary`, and it is the smallest of the candidates.
  - Gaps: #1 (true `:hover`), #2 and #3 need launcher changes. Its JS FFI is in the wrong process.
  - The one cheap fix: the allowlist name `app.mouse`.
  - Upstream asks that would close the gaps:
    - `win.setBounds({x, y, width, height}, {animate})`, which maps directly to
      `setFrame:display:animate:`;
    - a `chrome.hoverWhenInactive` option, which re-creates WebKit's tracking area with
      `ActiveAlways` (WebKit fact 5a);
    - click-through by region, for example `setClickThrough({ except: rects })` driven by a global
      mouse monitor.
  - Tiny's maintainer ships fast (0.72 to 0.78 in three weeks per the changelog). That cuts both
    ways (decision 10).
- **Tauri v2 + tauri-nspanel.**
  - Strengths: the most complete native story. tauri-nspanel already gives a real non-activating
    panel, `FullScreenAuxiliary`, and an `ActiveAlways` tracking area with Rust callbacks.
    `ns_window()`/`with_webview()` plus objc2 can do the animated frame, the WebKit
    tracking-area swap, and click-through by region.
  - Costs:
    - The backend is Rust. Andon's ~1.8k-line TypeScript backend would be rewritten, or kept as a
      Bun sidecar process speaking a protocol to Rust, which adds the sidecar's size.
    - No stable monitor uid or display-change event in core.
  - Hover while inactive is a known open request ([#11386](https://github.com/tauri-apps/tauri/issues/11386)).
- **Electrobun.**
  - Strengths: TypeScript on Bun, the same runtime the rest of this repo uses, so `apps/andon/src`
    can port behind the existing `MacApp` seam. Atomic `setFrame`, tray, menus, context menus,
    notifications, displays and cursor position are built in.
  - Gaps:
    - The panel is a style bit on an `NSWindow`, not an `NSPanel` (behavior unknown);
    - no `FullScreenAuxiliary`, no window click-through, no animation;
    - no launch-at-login or display-change events.
  - Each gap is a few lines in a small Objective-C dylib called through `bun:ffi`, with
    main-thread dispatch, since app code runs in a Worker.
  - It ships the Bun runtime, so it is bigger than Tiny (size not stated in its README).
- **Wails v3.1.**
  - Strengths: good macOS window options (a real `NSPanel` class, collection behavior, level,
    shadow) and `NativeWindow()`.
  - Gaps: Go backend; `SetBounds` is two steps with an animated size, which would likely make #2
    worse; no macOS cursor-position API.
  - **Wails v2** is single-window with no macOS tray, so it doesn't fit.
- **Neutralinojs.** A process per window, no panel, Spaces, level or click-through, and the C++
  would have to be forked to add any. It fits worst of the real shells.
- **webview/webview, Saucer from Bun/Deno.** Libraries, not shells. Everything in #4 and #5 would
  be hand-built over FFI, which is more work than the Swift baseline for the same result.
- **Swift baseline.**
  - Every requirement is public AppKit, except fix 5(a), which leans on WebKit internals (or uses
    the private SPI in 5(b)).
  - A Ribbon-only panel is a few hundred lines.
  - Replacing *all* of Andon (tray, menus, settings, notifications, multiple windows, login item)
    means owning all of that in Swift. The TypeScript logic would move to the page, or a
    Bun/JavaScriptCore host would run it.
- **Electron.** Solves #1 (Chromium's above-normal-level rule) and #2 (`setBounds(…, animate)`),
  and gets closest on #3 (`forward: true`). It's out on size: it bundles Chromium, not WKWebView.

## Migration cost, given "the Mac app stays thin enough to swap out"

Decision 10 keeps the contract code out of the Mac app, and `apps/andon/src/backend.ts` talks to
Tiny only through the `MacApp`/`MacWindow` types (`Pick<…>` of Tiny's types), guarded by
`boundary.test.ts`. So:

- **Stay on Tiny (cheapest).** A one-line config fix for the poll. Upstream issues or PRs for
  `setBounds`+animate, hover while inactive, and click-through by region. No Andon rewrite.
- **Electrobun (TypeScript to TypeScript).**
  - Re-implement the `MacApp` surface on Electrobun's API, plus a small native dylib for the
    panel, Spaces, click-through, animation and hover-tracking fixes.
  - Build, signing and packaging change (Electrobun's own CLI).
  - The page side (`apps/andon-ui`) is unchanged apart from replacing `window.tiny` calls
    (`?shell=mac`).
  - Medium cost.
- **Tauri v2 + tauri-nspanel (TypeScript to Rust).** Port the backend (~1.8k lines plus menus) to
  Rust, or run it as a sidecar. The page talks to `@tauri-apps/api` instead of `window.tiny`.
  High cost, but the most native headroom.
- **Swift.** Highest ownership cost for the whole app. Reasonable only if the Ribbon became its own
  small helper, which would add a second process and app to ship.

## What to try first

1. Change `"app.mousePosition"` to `"app.mouse"` in `apps/andon/tinyjs.json`'s `api.enable`.
   Run with `TINYJS_DEBUG=1`, before and after, to confirm the denial (bridge.js L4279).
   Expected: the 100ms poll drives tooltips while Andon is inactive. CSS `:hover` still won't
   apply, which the brief's mirror class already handles.
2. Test the WebKit theory with no code: System Settings > Appearance > Show scroll bars: **Always**
   (legacy scrollers; see
   [NSScroller.preferredScrollerStyle](https://developer.apple.com/documentation/appkit/nsscroller/preferredscrollerstyle)),
   then relaunch Andon. If real `:hover` then works in the inactive Ribbon, WebKit fact item 1 is
   confirmed, and a launcher-side tracking-area swap (5a) would fix #1 for good.

## Sources

Apple:
- [NSTrackingArea.Options.activeAlways](https://developer.apple.com/documentation/appkit/nstrackingarea/options-swift.struct/activealways),
  [activeInKeyWindow](https://developer.apple.com/documentation/appkit/nstrackingarea/options-swift.struct/activeinkeywindow)
- [Event Handling Guide: Using Tracking-Area Objects](https://developer.apple.com/library/archive/documentation/Cocoa/Conceptual/EventOverview/TrackingAreaObjects/TrackingAreaObjects.html)
- [NSWindow.acceptsMouseMovedEvents](https://developer.apple.com/documentation/appkit/nswindow/acceptsmousemovedevents),
  [ignoresMouseEvents](https://developer.apple.com/documentation/appkit/nswindow/ignoresmouseevents),
  [setFrame(_:display:animate:)](https://developer.apple.com/documentation/appkit/nswindow/setframe(_:display:animate:))
- [NSWindow.StyleMask.nonactivatingPanel](https://developer.apple.com/documentation/appkit/nswindow/stylemask-swift.struct/nonactivatingpanel),
  [CollectionBehavior.canJoinAllSpaces](https://developer.apple.com/documentation/appkit/nswindow/collectionbehavior-swift.struct/canjoinallspaces),
  [fullScreenAuxiliary](https://developer.apple.com/documentation/appkit/nswindow/collectionbehavior-swift.struct/fullscreenauxiliary)
- [NSView.acceptsFirstMouse(for:)](https://developer.apple.com/documentation/appkit/nsview/acceptsfirstmouse(for:)),
  [NSEvent.mouseLocation](https://developer.apple.com/documentation/appkit/nsevent/mouselocation),
  [NSEvent.addGlobalMonitorForEvents](https://developer.apple.com/documentation/appkit/nsevent/addglobalmonitorforevents(matching:handler:)),
  [NSScroller.preferredScrollerStyle](https://developer.apple.com/documentation/appkit/nsscroller/preferredscrollerstyle)

WebKit @5198179:
- [WebViewImpl.mm](https://github.com/WebKit/WebKit/blob/519817903ebf1bbdcc0f9d701a6b223b2a676be2/Source/WebKit/UIProcess/mac/WebViewImpl.mm)
- [PageClientImplMac.mm](https://github.com/WebKit/WebKit/blob/519817903ebf1bbdcc0f9d701a6b223b2a676be2/Source/WebKit/UIProcess/mac/PageClientImplMac.mm)
- [WKWebViewMac.mm](https://github.com/WebKit/WebKit/blob/519817903ebf1bbdcc0f9d701a6b223b2a676be2/Source/WebKit/UIProcess/API/mac/WKWebViewMac.mm)
- [WKWebViewPrivate.h](https://github.com/WebKit/WebKit/blob/519817903ebf1bbdcc0f9d701a6b223b2a676be2/Source/WebKit/UIProcess/API/Cocoa/WKWebViewPrivate.h)
- [EventHandler.cpp](https://github.com/WebKit/WebKit/blob/519817903ebf1bbdcc0f9d701a6b223b2a676be2/Source/WebCore/page/EventHandler.cpp)
- [Document.cpp](https://github.com/WebKit/WebKit/blob/519817903ebf1bbdcc0f9d701a6b223b2a676be2/Source/WebCore/dom/Document.cpp)

Chromium @d9d32db:
- [render_widget_host_view_cocoa.mm](https://github.com/chromium/chromium/blob/d9d32db3ea52e97f18d892f476c48360722fe96d/content/app_shim_remote_cocoa/render_widget_host_view_cocoa.mm)
- [bridged_content_view.mm](https://github.com/chromium/chromium/blob/d9d32db3ea52e97f18d892f476c48360722fe96d/components/remote_cocoa/app_shim/bridged_content_view.mm)

Tiny JS @b2eff50:
- [native/launcher-macos.cc](https://github.com/tarwin/tinyjsapp/blob/b2eff50131c86dcc183805a85e47ea92d957c371/native/launcher-macos.cc)
- [runtime/bridge.js](https://github.com/tarwin/tinyjsapp/blob/b2eff50131c86dcc183805a85e47ea92d957c371/runtime/bridge.js)
- [runtime/tiny.js](https://github.com/tarwin/tinyjsapp/blob/b2eff50131c86dcc183805a85e47ea92d957c371/runtime/tiny.js)
- [docs/how-it-works.md](https://github.com/tarwin/tinyjsapp/blob/b2eff50131c86dcc183805a85e47ea92d957c371/docs/docs/how-it-works.md)
- [docs/config.md, `api`](https://github.com/tarwin/tinyjsapp/blob/b2eff50131c86dcc183805a85e47ea92d957c371/docs/docs/config.md#api)
- [CHANGELOG.md](https://github.com/tarwin/tinyjsapp/blob/b2eff50131c86dcc183805a85e47ea92d957c371/CHANGELOG.md)
- [tinyjs.app/llms.txt](https://tinyjs.app/llms.txt)

Tauri:
- [tauri@bd9e9fd](https://github.com/tauri-apps/tauri/tree/bd9e9fd08f9339e5d32aaf9147d3eed768d1a72c)
- [wry@58793d6](https://github.com/tauri-apps/wry/tree/58793d6e882a848145e34e2c5612950f4c9de6c6)
- [tao@06fac6c](https://github.com/tauri-apps/tao/tree/06fac6cc5d00b4fa75f0a11856338318be1c4385)
- [plugins-workspace@c45784b](https://github.com/tauri-apps/plugins-workspace/tree/c45784b2b197e82afa8928a3e35c18a4ce4386ad)
- [tauri#11386](https://github.com/tauri-apps/tauri/issues/11386)
- [tauri-nspanel@3ffa93e](https://github.com/ahkohd/tauri-nspanel/tree/3ffa93ed14e0f8e857e43619b4157f2a685d35a4),
  [tauri-nspanel#77](https://github.com/ahkohd/tauri-nspanel/issues/77)

Other shells:
- Electrobun: [electrobun@3a618ef](https://github.com/blackboardsh/electrobun/tree/3a618ef823e6d7755326b8783ca5b9e14b94a209)
- Wails: [wails@fefa519](https://github.com/wailsapp/wails/tree/fefa519a5fd5573fc03c7e380dce43281bab7ddd)
- Neutralinojs: [neutralinojs@790080c](https://github.com/neutralinojs/neutralinojs/tree/790080cb7ec8daab8de2e7b7a3747fc1b321b612),
  [Neutralino window API docs](https://neutralino.js.org/docs/api/window/)
- webview/webview: [webview@f244320](https://github.com/webview/webview/tree/f244320ab0d82fdab98a094e02996fc26d0ffd0c)
- Saucer: [saucer@c7dca16](https://github.com/saucer/saucer/tree/c7dca16ca84b6ebde3ec74e8944238740eb38694)
- Electron: [electron@bca345b](https://github.com/electron/electron/tree/bca345b7e12e686966b5a249124938aa8c87631a),
  [patches/chromium/render_widget_host_view_mac.patch](https://github.com/electron/electron/blob/bca345b7e12e686966b5a249124938aa8c87631a/patches/chromium/render_widget_host_view_mac.patch)

Repo context: `docs/decisions.md` (decision 10, Andon architecture), `factory/briefs/ribbon-polish.md`,
`apps/andon/tinyjs.json`, `apps/andon/types/tiny.d.ts`, `apps/andon/src/backend.ts`,
`apps/andon/src/appmenu.ts`, `apps/andon-ui/src/ribbon.ts`.
