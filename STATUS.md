# GadgetPass status

Mapped to sections 9 (build order) and 10 (done means) of `GadgetPass.md`. Last updated: 2026-12-07 (seventh update: states rewritten as live / tested locally / built / untested; README rewritten; demo video rendered).

States:
- **Live on mainnet**: deployed or published on X Layer and checked there.
- **Tested locally**: unit tests, Foundry tests or the browser demo on a local fork of X Layer pass. Contract features in this state are part of the live contract but have not been used on mainnet with real USDC.
- **Built, untested**: the code exists but nothing has exercised it.
- **Not built**.

"Fork" means a private copy of X Layer run with anvil on one computer, with throwaway test wallets and mock money.

## Contract (build order 3, 5, 6)

| Item | State | How tested |
| --- | --- | --- |
| Create pass, buyer accepts, shop funds, warranty starts when both are done | Tested locally | Foundry: 69 tests; fork profile with the real processor and USDC: 10 tests. In the live contract; not used on mainnet |
| Cancel a pending pass (deposit refunded) | Tested locally | Foundry tests |
| File a claim; late claim ruled Not covered by the contract | Tested locally | Foundry tests |
| Repairer finding, ruling by the circuit, back-up repairer window | Tested locally | Foundry tests, including the real processor on a fork |
| Repair confirmation, payout to owner (`settle`) | Tested locally | Foundry tests |
| **No response pays the buyer:** after 2 x response time `markUnassessed` pays the deposit to the owner and closes the claim and the pass. Never calls the circuit; reentrancy-guarded; a timely repairer finding still decides; a late finding cannot undo it | Tested locally | Foundry: 69 passed. Fork profile (real USDC and processor): 10 passed. Not audited. Changed from the written plan (`GadgetPass.md` line 61); recorded in `docs/tapeout-notes.md` |
| Deposit withdrawal after warranty end + 30 days | Tested locally | Foundry tests |
| Resale (offer and accept transfer, history kept) | Tested locally | Foundry tests |
| Shop score / counts | Tested locally | Counts read from contract state (Multicall3): sold, claims, covered, not covered, no response. Checked to move by one after each step in the fork demo; the live site reads them from the real contract (all 0) |
| Deployment on X Layer mainnet | Live on mainnet | `0xfcBA28d0f24bccf8c904f861Ff95e284C6508a5C`, block 77,846,230; code read back and matches the build |
| Audit | Not done | Not audited |

## Circuit (build order 1, 2)

| Item | State | How tested |
| --- | --- | --- |
| TapeOut read, `eval` from a contract | Tested locally | Run on the mainnet processor through a fork |
| Warranty rule v2 (18 NAND gates, 7 inputs, 4 outputs) | Tested locally | v2 compared with the reference rule on all 2^23 inputs; fork test over all 128 circuit inputs |
| Circuit on mainnet (ID 26, processor `0x7335…E7308F`) | Live on mainnet | Fork test `test_fork_circuitOnChainIsTheNetlistWeTapedOut` reads it back from X Layer; details in `docs/tapeout-notes.md` |
| Second claim case shows "Not covered" with the right reason | Tested locally | Foundry and circuit tests for every reason; Not covered (liquid damage) shown in the app in the fork demo |

## Landing page (build order 7)

| Item | State | How tested |
| --- | --- | --- |
| Sections, header links, FAQ, mobile menu, scroll animations, images, fonts | Live on mainnet | Browser script on the local build and on the live Vercel mirror, desktop and phone widths |
| Footer: Docs, Privacy, X, GitHub | Live on mainnet | Browser script, both widths |
| Open app buttons lead to the app start screen | Live on mainnet | Browser script |

## App (build order 4, 5, 6, 8)

| Item | State | How tested |
| --- | --- | --- |
| Start screen (Shop / Buyer / Repairer / Check a pass) | Live on mainnet | Browser script, local and live |
| Public copy says "not live yet" on every app page, offers no wallet actions | Replaced | Both the DeWEB site and the Vercel mirror now serve the mainnet build (live wording, wallet actions against the real contract). The "not live yet" build is no longer served |
| **Shop:** register gadget, deposit, QR code, dashboard, pass page | Tested locally | Fork build, browser script with test wallets (mock). Not with a real wallet |
| **Buyer:** open pass from QR, read terms, accept, download signed PDF | Tested locally | Fork build, browser script with test wallets (mock) |
| Public pass page (QR target) readable without a wallet | Tested locally | Fork build, browser script |
| **Buyer:** Report a fault (only while Active and inside the warranty), status with deadline | Tested locally | Demo run on the fork (`scripts/local/demo-e2e.mjs`), test wallets, desktop and phone width |
| **Repairer:** inbox of claims assigned to them (first choice and back-up), inspection form with the five questions | Tested locally | Demo run, test wallets. The faults listed at sale show only when the repairer has the pass link (they can paste it) |
| **Ruling:** Covered / Not covered with the plain reason, visible to anyone, "Check this ruling" re-runs the circuit | Tested locally | Demo run, covered and not-covered cases, no wallet needed to see it |
| **Payout:** covered claim paid to the owner after the repair deadline; Not covered closes the claim, deposit stays set aside | Tested locally | Demo run, USDC balance checked |
| **Confirm repair** (owner or repairer) | Built, untested | Button exists; the demo does not press it |
| **No response:** "Pay the owner (nobody responded)" button after the deadline; deposit goes to the owner, claim and pass close, payout notice shown, shop record shows no response +1, shop has nothing left to take back | Tested locally | Demo run, desktop and phone, on the fork with the clock moved forward. Buyer's USDC checked +50 |
| **Resale:** owner offers the pass, new owner sees history and remaining warranty, accepts, gets own agreement copy | Tested locally | Demo run; the new owner's PDF verified on the verify page |
| New-owner agreement PDF (names the hand-over and the history) | Tested locally | Unit tests (including tampering) and the demo run |
| Cancel a pending pass (shop) | Not built | Contract can do it; no screen |
| Real wallets and a real phone for any of these screens | Partly tested | A real wallet connects on the gateway address, on a phone and a laptop (tested by the project owner). No wallet-signed action on mainnet yet: untested |
| **Verify:** look up a pass, check agreement PDF, fingerprint check | Tested locally | Fork build: genuine PDF passes, tampered PDF fails. Live site: verify page loads and reads the real contract (no pass exists yet) |
| Docs page | Live on mainnet | Browser script (links, contents, widths). Statements about verify, PDF, serial secret checked against the code on 2026-12-06. Wording is mine and not reviewed by anyone else |
| Privacy page | Live on mainnet | Same, plus cookies and network requests checked on the live site. Not reviewed by a lawyer |
| Free-text guard on the shop form (phone numbers, emails in shop name, notes, listed faults, repairer names) | Tested locally | 5 unit tests; browser script on the fork build, desktop and phone: warns, quotes the text, edit or confirm, re-asks when the text changes, never edits the text. A hint only: it cannot spot names or street addresses |
| Serial-number fingerprint check (uses the shop's saved secret) | Not built | The secret is saved but no screen uses or shows it; if lost it cannot be recovered |
| Phone, laptop and tablet use of the sale flow | Built, untested | Phone and desktop widths in a browser; no real phone and no tablet |

## PDF

| Item | State | How tested |
| --- | --- | --- |
| Signed agreement PDF generated in the browser | Tested locally | Unit tests, e2e download, rendered to an image |
| PDF check (regenerate expected text, compare) | Tested locally | Unit tests and e2e (genuine, tampered) |

## Wallets

| Item | State | How tested |
| --- | --- | --- |
| Wallet list (EIP-6963), connect, network switch, rejection messages, disconnect | Tested locally | Mock wallets in a browser script |
| Real wallet extension (MetaMask, OKX, Rabby, Coinbase) | Partly tested | Connect works on the gateway address (tested by the project owner). Signing a transaction with a real wallet: untested |
| Phone deep links to MetaMask / OKX | Built, untested | Links built from the vendors' documented formats; never opened on a phone |
| WalletConnect | Not built | Left out on purpose; not faked |
| Test wallets (fork build only; excluded from the public build) | Tested locally | Public build scanned for test-wallet code: none found |

## DeWEB and static build (build order 7)

| Item | State | How tested |
| --- | --- | --- |
| Fully static build (two HTML files, hash routes) | Live on mainnet | Served by a server with no rewrites; the same mainnet build is on DeWEB and Vercel |
| Cost estimate for DeWEB container and upload | Tested locally | Container fee 0.08 OKB read from the chain; upload gas now measured on a fork with the real build: 347,399,677 gas = 0.00695 OKB |
| Publish to DeWEB | Live on mainnet | Published 2026-12-07 to `26.2.180.tape`; files verified against the chain on the status page |
| TapeSend entries | Not built | Dropped (see `docs/tapeout-notes.md`) |
| Vercel mirror (gadgetpass.vercel.app) | Live | Redeployed 2026-12-07 with the mainnet build (`npm run build:mainnet`, scanned: no test-wallet or fork code). Checked: same `index.html` as the build, pass page reads the real contract, only requests go to rpc.xlayer.tech, no cookies |

## Mainnet steps (build order 8, section 10)

Run on 2026-12-07. Details in `docs/mainnet-plan.md`.

| Item | State | How tested |
| --- | --- | --- |
| Log-read fix (public nodes allow 100 blocks per query) | Tested locally | No scan from the deploy block: counts and lists from contract state (Multicall3); acceptance and ruling found by block search from the time the contract stores, then one 50-block query; payment record searched forward in at most 8 windows; latest hand-over from the device or the last 12 windows. Block search checked against the real mainnet node (exact block, 3 probes). Fork run through a proxy that rejects log queries over 100 blocks: 0 rejected, largest query 4 blocks. Unit tests 67, demo desktop and phone 67 passes, e2e and guard pass |
| GadgetPass contract on X Layer | Live on mainnet | `0xfcBA28d0f24bccf8c904f861Ff95e284C6508a5C`, block 77,846,230, tx `0xf3a0da1d...5264`. Read back: code 12,810 bytes matches the build, `token()` is the real USDC, `passCount()` 0. Gas 2,844,122 = 0.0000569 OKB, as planned. No audit |
| Container opened, site published to `26.2.180.tape` | Live on mainnet | Container `0x34B1...a78b`. 24 files read back from the chain, hashes match. Name paid until 2036 (fee 0) |
| Open `https://26-2-180.tapekit.org/` and `/.tape/status` | Live on mainnet | Site served by the official gateway; status: files verified against chain, activation live, no off-chain access at runtime, no blocked code. Node `rpc.xlayer.tech` works from the gateway |
| Live site against the real contract, no USDC | Live on mainnet, no USDC used | Loading, routing (hash routes), Docs, Privacy, Verify, shop page reading the real contract (counts 0), non-existent pass message, wallet dialog: checked. Wallet connect: a real wallet connected on the gateway address (tested by the project owner on a phone and a laptop); I checked only with a mock wallet. Wallet-signed actions on mainnet remain untested |
| Real sale, claim, ruling and payout on mainnet | Untested | Needs real USDC in a shop wallet and separate wallets with OKB |
| OKB spent | 0.091846 | Deploy 0.0000569; container fee 0.08 + gas 0.0000033; upload 0.006964; bind 0.0000037; re-publish after text fixes 0.004818. Throwaway wallet now holds 0.010001 OKB |
| "100% on-chain" badge | Open decision | The footer links to X and GitHub appear as `http(s)://` text in the page, which the status scan may count as off-chain references and which can cost the badge. Not changed; decision needed whether to keep or remove those links |
| Circuit NFT still in the throwaway wallet | Open | Meant to move to a team wallet before launch |

## GitHub (build order 9)

| Item | State | How tested |
| --- | --- | --- |
| Public repo `Im-2/gadgetpass` | Live | https://github.com/Im-2/gadgetpass, public; all commits pushed |
| Latest local commits | Pushed | Nothing left unpushed |
| README: addresses, circuit ID, transactions, setup, limitations | Done | Rewritten 2026-12-07: live links, how it works, why TapeOut, test and demo commands (run), layout, limits |

## Submission material (section 11)

| Item | State | How tested |
| --- | --- | --- |
| Product, users, revenue model, why they pay | Not built | The hypothesis is in the spec; no write-up |
| Access link | Live on mainnet | DeWEB link `https://26-2-180.tapekit.org/` opens on a phone and a laptop and a real wallet connects on it (tested by the project owner). Vercel mirror https://gadgetpass.vercel.app serves the same mainnet build |
| Processor address and circuit ID | Live on mainnet | On the Docs page and in `docs/tapeout-notes.md` |
| Demo video (3 minutes or less) | Built, not published | Rendered locally (2:54.8, 1080p, narrated, captions and .srt); not committed; link placeholder in README |
