# Interface size (#977): the one protected change

The Interface size setting draws the whole window larger or smaller. CSS `zoom` was not used: a
pointer's position and an element's box then disagree, and every drag, menu and hit test reads both.
WebKit's page zoom keeps them together, and moves `devicePixelRatio` with them, measured in a
`WKWebView` off screen at 1.25: 2.5 on a 2x screen, with `innerWidth` 800 of 1000.

Page zoom is reached through Tauri's own `set_webview_zoom`, so no command is added.
`capabilities/default.json` gains `core:webview:allow-set-webview-zoom` for the workspace windows.
`quick.json` does not: the quick terminal keeps its size.

What the grant lets a page do: scale any of the app's webviews by label. It reads nothing.
The setting is a number from 0.8 to 1.5 in `settings.toml`, refused outside that.
