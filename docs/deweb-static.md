# Publishing the web app as a static site (DeWEB)

Sources: TapeKit `SPEC.md` and `kernel/src/config.js` at `ebf861b` (read 2026-12-06); `scripts/local/deweb-cost.ts` (read-only probes of X Layer).

## What the app is now
- Two real files, `index.html` (landing) and `app.html` (the app), plus assets. No server routes, rewrites, serverless functions or server rendering. `vercel.json` only sets cache headers.
- App pages are hash routes: `app.html#/shop`, `#/shop/new`, `#/buyer`, `#/repairer`, `#/verify`, `#/p/<number>?t=<terms>`.
- Asset links are relative (`base: './'`), so the build works from any host or folder.
- Tested on a deliberately dumb static server that returns 404 for anything but a real file (`/verify` is a 404 there, as it would be on a host with no rewrites): the whole flow passes (register, QR, accept, PDF, verify, tampered PDF rejected).

## What TapeKit supports (from the spec)
- Path rules (§6): `/` becomes `index.html`; a path with no extension tries `<path>/index.html`, then the owner's `fallbackPath` (single-page apps), else 404. So path routes *could* work if `setFallback` is set. I did not rely on that: I could not test it without publishing, and the fragment (`#...`) is never sent to the host, so hash routes work everywhere, including under `tape://`.
- Wallets and storage (§7): only under a real origin (the `tape://` scheme in a native shell, or a Service Worker gateway sub-domain). In the sandboxed preview mode there is no wallet and no storage. The app now falls back to memory when storage is refused, so reading, verifying and checking PDFs still work in preview; accepting a pass needs a wallet, so it needs a real origin.
- Network (§7.5, §7.8): off-chain requests are blocked except the shell's node URLs. The app talks only to the X Layer RPC. `https://rpc.xlayer.tech` is in TapeKit's default X Layer node list. A different RPC would be blocked.
- X Layer is supported (area code 2).
- Static scan (§8): the built HTML and CSS contain no `http(s)://` references. The JavaScript contains documentation URLs inside the viem library (never fetched by this app).

## Where the full terms live
Inside the pass link, after `?t=` in the fragment: deflate-compressed, base64url. The keccak-256 of the terms is the pass's existing `conditionHash`, read from the chain and compared in the browser. No server, no storage fee. Costs nothing.
- Typical link: about 240 characters of terms and address (QR version 10). Worst case (every field full of random text): about 2,300 characters, QR version 35 of 40 (the format's byte limit for version 40 is 2,953). That scans poorly on phones; the form does not warn about it yet.
- The shop must keep its link: the app remembers it only in that browser.

## Cost to publish (read-only estimate, nothing sent)
| Item | OKB |
|---|---|
| Open the site container (`FEE()` read from the opener) | **0.08** exactly |
| Domain / container activation (`monthlyFee()` on X Layer) | 0 (gas only) |
| Upload 24 files, 1,461,699 bytes, 77 chunks of 24 KB: about 345 M gas at 0.02 gwei | **about 0.0069** |
| Open and activation gas | under 0.0001 |
| **Total** | **about 0.087** |

The 0.08 is exact. The upload figure is an estimate: the gas per byte (220) was measured on an existing container, and the gas price moves. Each re-publish costs about 0.007 again. Deploying the GadgetPass contract to mainnet is separate (about 0.0001, assumed, not measured).
