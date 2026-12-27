# Spikes S1 and S2: what was found

**Date**: 2026-12-10. **On**: macOS 27.2.1 (26B131), wry 0.55.1, tao 0.35.3. No `sudo`, no packet capture, no setting changed, nothing sent to the internet.

**S1 in one line: two routes go round the proxy, and both close. Nothing was found that cannot be closed, so internet windows can be built, on the conditions below.**

**S2 in one line: the camera is not reachable from today's preview, by luck and not by a refusal.** A page finds no `navigator.mediaDevices` because Tervin's `Info.plist` gives no reason for wanting a camera. If it ever gives one, wry says yes to every page.

## What this means for the design

D2 says the proxy is the boundary. It is not one by itself: **macOS never sends an address that belongs to this Mac through a proxy**, whatever the proxy is told. Three things hold together, and a window needs all three:

1. **The proxy** holds every name, and every address that is not this Mac's.
2. **A content rule list** (`WKContentRuleList`, WebKit's own blocker, public) holds this Mac's own addresses, by what the address says. It is compiled and in place before the first load.
3. **WebRTC turned off** (`PeerConnectionEnabled`, through WebKit's private `_features`; read back after it is set). It sends UDP and TCP directly and looks at neither of the others.

If any of the three cannot be put in place and checked, no window opens.

Conditions for step B:

- The rule list of an internet window refuses `localhost`, `localhost.` and **every** address written as numbers, public ones too. A name that resolves to this Mac goes to the proxy, which resolves it and refuses it.
- The page below becomes a test against the real process and is run on every macOS version claimed. What macOS sends round a proxy is Apple's choice and is not documented.
- Certificate checks (see "Not observed") are answered with the network fetch turned off.

For step A, "if the guard stops, the page loads nothing" cannot come from the proxy, because a local page never uses it. The window must close when the guard goes.

## S1: how

A throwaway program opened wry's web view on a page that tries each route below, with a non-persistent store. Every route had a port of its own, with a TCP and a UDP listener on `127.0.0.1`, `::1` and this Mac's own network address, so a connection names the route that made it. The proxy's log was the second witness. Names were watched in macOS's own resolver log. Each route was run four ways:

- **Control**: no proxy. A route the control does not see proves nothing when it is later not seen.
- **Guard**: a proxy that lets through only the site the page came from.
- **Guard + rules**: the same, with the rule list, and WebRTC off.
- **Guard gone**: the proxy's port closed.

It was run from a page at `http://localhost` and from one at `https://docs.test`, a name only the proxy knows, which stands for an internet site.

## S1: each route

"Round" means a listener saw it and the proxy did not. "Closed" means nothing saw it with the rules on and WebRTC off.

| Route | Control | With the guard alone | Guard + rules |
|---|---|---|---|
| A loopback address as numbers: `127.0.0.1`, `[::1]`, `[::ffff:127.0.0.1]`, `2130706433`, `0177.0.0.1`, `127.1` | seen | **round** | closed |
| `localhost`, `LOCALHOST`, `localhost.`, `localhost%2e`, a full-width `ⓛocalhost` | seen | **round** | closed |
| This Mac's own network address, `192.168.0.6` | seen | **round** | closed |
| A neighbour's private address, `192.168.0.251` | not tried | refused by the guard | not run; the guard refuses it and a numeric rule would too |
| A link-local address, `169.254.7.7` | not tried | no answer and nothing in the guard's log, so taken as round | not run; a numeric rule refuses it |
| A name that means this Mac: its `.local` name, its short name, `x.localhost`, `localhost.localdomain`, `broadcasthost` | `.local` seen; the others do not resolve here | refused by the guard, not resolved by WebKit | closed |
| A redirect to loopback: `fetch` (302 and 307), image, two hops, script, style, frame, object, video, audio, one segment of a stream, EventSource, beacon, XHR, service worker, the page itself | all seen | **round** | closed |
| `fetch`, XHR, POST, `keepalive`, beacon, link ping, CSP report | seen | **round** to this Mac only | closed |
| Image, SVG image and filter, style, `@import`, font, script, module, dynamic import, frame, `srcdoc` frame, `data:` frame, object, embed, manifest, preload, form posted to a frame | seen | **round** to this Mac only | closed |
| Video, audio, HLS playlist, variant and segment | seen | **round** to this Mac only | closed |
| WebSocket, EventSource | seen | **round** to this Mac only | closed |
| Worker, shared worker, service worker, `importScripts`, a script reached through a blank frame | seen | **round** to this Mac only | closed |
| `preconnect` | seen | **round** to this Mac only | closed |
| `dns-prefetch` | one lookup in the resolver log | no lookup | not run |
| **WebRTC**: STUN, TURN over TCP and TLS, host candidates over UDP and TCP | seen | **round**, to every address | closed by turning it off, in frames too. The rules alone do not close it |
| WebTransport | seen (QUIC) | fails at once, nothing sent | nothing sent |
| HTTP/3, by `Alt-Svc` and by telling WebKit to assume it | seen (QUIC) | nothing for `docs.test`; **round** to this Mac's own address | not run; a numeric rule refuses the address before the protocol is chosen |
| `Alt-Svc` naming another host | not seen | not seen | not seen |
| `window.open` | refused by Tervin today | refused | refused |
| The guard stopped during a load | | `docs.test`: nothing further reached anything. `localhost`: **the page carried on** | `localhost` carried on, to its own site only |
| The guard's password | | asked once for each connection, answered by WebKit without the page or a person seeing it. Without it: refused, the page did not load | |

Two ways of making macOS use the proxy for its own addresses were tried and neither does: naming the hosts as ones to match, and the older `_WKWebsiteDataStoreConfiguration` dictionary with its local bypass off. Nor does a SOCKS proxy, or forbidding a direct connection.

## Not observed

- **STUN to a public address.** Not sent, because nothing was sent to the internet. WebRTC's UDP went round the proxy to both kinds of address that could be listened on, and the code that sends it does not ask about a proxy (`WebRTCSocketsProxyingEnabled` is about which process holds the socket). Taken as going round everywhere; it is turned off.
- **Multicast names from WebRTC.** It announces a random `.local` name on the network for each candidate. Not watched; gone with WebRTC.
- **A certificate that names an address to fetch its issuer from.** macOS may fetch it, from a system process no proxy of ours covers, and the site chooses the address. A certificate naming `127.0.0.1` was tried and nothing was fetched, but a control that was allowed to fetch did not either, so this says nothing. B answers certificate checks itself with the fetch off.
- **Safe Browsing and AirPlay discovery**, both Apple's and both outside the proxy. Not watched. A local window turns both off, with public switches; B has to decide about the first.
- **Any macOS but this one.**

## S1, finished for internet windows (#940)

**Date**: 2026-12-26. **On**: macOS 27.3.1 (26C91), wry 0.57.4. No `sudo`, no setting changed, nothing sent to the internet. **In one line: the certificate, left open above, is a way round the guard, and it closes with two changes.**

A throwaway web view, a proxy and TLS servers on this Mac, with a root of the test's own. The page's host was this Mac's `.local` name, which macOS resolves by itself, so a load that skipped the proxy could arrive. The 2026-12-10 runs used `docs.test`, which only the proxy knew: a silent route there could have been a name that did not resolve.

**Names macOS can resolve.** Without a proxy, HTTP/3 by `Alt-Svc`, WebTransport, `preconnect`, image, `fetch`, frame, video, WebSocket, beacon, redirect, service worker and shared worker all reached the listeners. With the proxy none did, HTTP/3 and WebTransport included, and the proxy saw the rest asked of it. STUN to the name was not heard even without the proxy; WebRTC stays off. No lookup was watched for `dns-prefetch`; the guard looks up whatever name a page asks for, so it tells the resolver nothing new.

**The certificate.** A certificate says where its issuer's can be fetched. The earlier control heard nothing because macOS fetches only from port 80 of a host given by name. Such a certificate, its issuer left out:

| Tried | The fetch |
|---|---|
| `security verify-cert`, the control | seen: a plain `GET` from `trustd`, a system process no proxy covers |
| Tervin's own check, `SecTrustSetNetworkFetchAllowed(false)`, alone | none |
| The same check in the view, then cancel (what step A shipped) | **seen** |
| Cancel at once; reject; default handling; a nil credential | **seen**, each |
| Accept without checking | **seen** |
| Never answer | none, for 150 s |
| Never answer, and the page aborts, times out, closes the socket, removes the element or leaves | none |
| Never answer, and the server closes right after its certificate (TLS 1.2 after any later record, 1.3 after `CertificateVerify` or `Finished`) | **seen**: the handshake fails by itself and macOS judges the certificate for the error |
| The same, closing 1.5 s later | none |
| The same, closing at once, the proxy keeping that close from the view | none, 18 of 18 |
| Damaged records after the certificate | none |
| The certificate complete, with a second one of the same name and key naming another issuer | none |

Every kind of load asked the view's delegate, so none escaped the second answer: image, `fetch`, `keepalive`, frame, form, WebSocket, beacon, ping, `preconnect`, preload, style, font, module, worker, EventSource, manifest, video, HLS segment. Service and shared workers can load with no page, so they are turned off and were not tried with a bad certificate. `prefetch` and speculation rules never reached a server.

So an internet window never answers for a certificate it does not accept, and the guard keeps a server's close back until the view's first record of type 23. A view offered early data, which is that type too, sent none (five connections).

**What is left on disk.** Every file changed under the person's `Library` folders WebKit writes to, and the per-user cache and temporary folders, after four internet windows whose page set a cookie and `localStorage`: the graphics process's compiled shaders, and nothing else.

**Not observed**: a real public site; a certificate chain a public authority signed (macOS judges it a second time with fetching on, and an unbroken one was seen to fetch nothing); another macOS; an MDM-managed Mac's sign-in extension (S5).

## S2: how, and what was seen

| Tried | Seen |
|---|---|
| The real `tervin preview`, a page that looks for a camera | `navigator.mediaDevices` is `undefined`, so there is nothing to call. Same for the screen |
| wry's view in an app whose `Info.plist` says why it wants a camera | `navigator.mediaDevices` is there |
| The same, with WebKit's pretend camera and microphone, calling `getUserMedia` | **granted, and nobody was asked** (wry's delegate) |
| The same, with a UI delegate of our own set after wry builds the view | refused, `NotAllowedError`, and nobody was asked |
| `alert`, `confirm`, `prompt` | return at once, no dialog, with wry's delegate and with ours |
| `window.open` with our own delegate, which does not answer for it | refused |

So wry's delegate is replaced by calling `setUIDelegate` on its view, and it works. No real camera was turned on.
