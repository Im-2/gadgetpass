# GadgetPass status

Mapped to sections 9 (build order) and 10 (done means) of `GadgetPass.md`. Last updated: 2026-12-07 (sixth update: log-read fix, contract deployed, site published on DeWEB).

States: **Done and tested** · **Built, not tested** · **Mocked or placeholder** · **Not started**.
"Fork" means a private copy of X Layer run with anvil on one computer. No mainnet transaction has been made for GadgetPass itself.

## Contract (build order 3, 5, 6)

| Item | State | How tested |
| --- | --- | --- |
| Create pass, buyer accepts, shop funds, warranty starts when both are done | Done and tested | Foundry (66 local + 8 mainnet-fork tests) |
| Cancel a pending pass (deposit refunded) | Done and tested | Foundry tests |
| File a claim; late claim ruled Not covered by the contract | Done and tested | Foundry tests |
| Repairer finding, ruling by the circuit, back-up repairer window | Done and tested | Foundry tests, including the real processor on a fork |
| Repair confirmation, payout to owner (`settle`) | Done and tested | Foundry tests |
| **No response pays the buyer:** after 2 x response time `markUnassessed` pays the deposit to the owner and closes the claim and the pass. Never calls the circuit; reentrancy-guarded; a timely repairer finding still decides; a late finding cannot undo it | Done and tested | Foundry: 69 passed. Fork profile (real USDC and processor): 10 passed. Not audited. Changed from the written plan (`GadgetPass.md` line 61); recorded in `docs/tapeout-notes.md` |
| Deposit withdrawal after warranty end + 30 days | Done and tested | Foundry tests |
| Resale (offer and accept transfer, history kept) | Done and tested | Foundry tests |
| Shop score / counts | Done and tested | Plain counts from events: sold, claims, covered, not covered, no response. Compared with a direct read of the logs; checked to move by one after each step in the demo run |
| Deployment on X Layer mainnet | Not started | Not deployed. Only deployed to the local fork |
| Audit | Not started | Not audited |

## Circuit (build order 1, 2)

| Item | State | How tested |
| --- | --- | --- |
| TapeOut read, `eval` from a contract | Done and tested | Run on the mainnet processor through a fork |
| Warranty rule v2 (18 NAND gates, 7 inputs, 4 outputs) | Done and tested | v2 compared with the reference rule on all 2^23 inputs; fork test over all 128 circuit inputs |
| Circuit on mainnet (ID 26, processor `0x7335…E7308F`) | Done and tested | Fork test `test_fork_circuitOnChainIsTheNetlistWeTapedOut` reads it back from X Layer; details in `docs/tapeout-notes.md` |
| Second claim case shows "Not covered" with the right reason | Done and tested | Foundry + circuit tests for every reason; not yet shown in the app (no claim screens) |

## Landing page (build order 7)

| Item | State | How tested |
| --- | --- | --- |
| Sections, header links, FAQ, mobile menu, scroll animations, images, fonts | Done and tested | Browser script on the local build and on the live Vercel mirror, desktop and phone widths |
| Footer: Docs, Privacy, X, GitHub | Done and tested | Browser script, both widths |
| Open app buttons lead to the app start screen | Done and tested | Browser script |

## App (build order 4, 5, 6, 8)

| Item | State | How tested |
| --- | --- | --- |
| Start screen (Shop / Buyer / Repairer / Check a pass) | Done and tested | Browser script, local and live |
| Public copy says "not live yet" on every app page, offers no wallet actions | Done and tested | Browser script on the live mirror |
| **Shop:** register gadget, deposit, QR code, dashboard, pass page | Done and tested | Fork build, browser script with test wallets (mock). Not with a real wallet |
| **Buyer:** open pass from QR, read terms, accept, download signed PDF | Done and tested | Fork build, browser script with test wallets (mock) |
| Public pass page (QR target) readable without a wallet | Done and tested | Fork build, browser script |
| **Buyer:** Report a fault (only while Active and inside the warranty), status with deadline | Done and tested | Demo run on the fork (`scripts/local/demo-e2e.mjs`), test wallets, desktop and phone width |
| **Repairer:** inbox of claims assigned to them (first choice and back-up), inspection form with the five questions | Done and tested | Demo run, test wallets. The faults listed at sale show only when the repairer has the pass link (they can paste it) |
| **Ruling:** Covered / Not covered with the plain reason, visible to anyone, "Check this ruling" re-runs the circuit | Done and tested | Demo run, covered and not-covered cases, no wallet needed to see it |
| **Payout:** covered claim paid to the owner after the repair deadline; Not covered closes the claim, deposit stays set aside | Done and tested | Demo run, USDC balance checked |
| **Confirm repair** (owner or repairer) | Built, not tested | Button exists; the demo does not press it |
| **No response:** "Pay the owner (nobody responded)" button after the deadline; deposit goes to the owner, claim and pass close, payout notice shown, shop record shows no response +1, shop has nothing left to take back | Done and tested | Demo run, desktop and phone, on the fork with the clock moved forward. Buyer's USDC checked +50 |
| **Resale:** owner offers the pass, new owner sees history and remaining warranty, accepts, gets own agreement copy | Done and tested | Demo run; the new owner's PDF verified on the verify page |
| New-owner agreement PDF (names the hand-over and the history) | Done and tested | Unit tests (including tampering) and the demo run |
| Cancel a pending pass (shop) | Not started | Contract can do it; no screen |
| Real wallets and a real phone for any of these screens | Not started | Only test wallets |
| **Verify:** look up a pass, check agreement PDF, fingerprint check | Done and tested | Fork build: genuine PDF passes, tampered PDF fails, wrong fingerprint fails |
| Docs page | Done and tested | Browser script (links, contents, widths). Statements about verify, PDF, serial secret checked against the code on 2026-12-06. Wording is mine and not reviewed by anyone else |
| Privacy page | Done and tested | Same, plus cookies and network requests checked on the live site. Not reviewed by a lawyer |
| Free-text guard on the shop form (phone numbers, emails in shop name, notes, listed faults, repairer names) | Done and tested | 5 unit tests; browser script on the fork build, desktop and phone: warns, quotes the text, edit or confirm, re-asks when the text changes, never edits the text. A hint only: it cannot spot names or street addresses |
| Serial-number fingerprint check (uses the shop's saved secret) | Not started | The secret is saved but no screen uses or shows it; if lost it cannot be recovered |
| Phone, laptop and tablet use of the sale flow | Built, not tested | Phone and desktop widths in a browser; no real phone and no tablet |

## PDF

| Item | State | How tested |
| --- | --- | --- |
| Signed agreement PDF generated in the browser | Done and tested | Unit tests, e2e download, rendered to an image |
| PDF check (regenerate expected text, compare) | Done and tested | Unit tests and e2e (genuine, tampered) |

## Wallets

| Item | State | How tested |
| --- | --- | --- |
| Wallet list (EIP-6963), connect, network switch, rejection messages, disconnect | Done and tested | Mock wallets in a browser script |
| Real wallet extension (MetaMask, OKX, Rabby, Coinbase) | Built, not tested | Never run with a real wallet |
| Phone deep links to MetaMask / OKX | Built, not tested | Links built from the vendors' documented formats; never opened on a phone |
| WalletConnect | Not started | Left out on purpose; not faked |
| Test wallets (fork build only; excluded from the public build) | Mocked or placeholder | Public build scanned for test-wallet code: none found |

## DeWEB and static build (build order 7)

| Item | State | How tested |
| --- | --- | --- |
| Fully static build (two HTML files, hash routes) | Done and tested | Served by a server with no rewrites; same build live on Vercel |
| Cost estimate for DeWEB container and upload | Done and tested | Container fee 0.08 OKB read from the chain; upload gas now measured on a fork with the real build: 347,399,677 gas = 0.00695 OKB |
| Publish to DeWEB | Done | Published 2026-12-07, see Mainnet steps |
| TapeSend entries | Not started | Dropped (see `docs/tapeout-notes.md`) |
| Vercel mirror (gadgetpass.vercel.app) | Done and tested | Deployed 2026-12-06, redeployed 2026-12-07 with updated Docs and Privacy text from the public build; browser script against the live address, desktop and phone. Free (Hobby) plan, no add-ons. Shows "not live yet" on app pages |

## Mainnet steps (build order 8, section 10)

Run on 2026-12-07. Details in `docs/mainnet-plan.md`.

| Item | State | How tested |
| --- | --- | --- |
| Log-read fix (public nodes allow 100 blocks per query) | Done and tested | No scan from the deploy block: counts and lists from contract state (Multicall3); acceptance and ruling found by block search from the time the contract stores, then one 50-block query; payment record searched forward in at most 8 windows; latest hand-over from the device or the last 12 windows. Block search checked against the real mainnet node (exact block, 3 probes). Fork run through a proxy that rejects log queries over 100 blocks: 0 rejected, largest query 4 blocks. Unit tests 67, demo desktop and phone 67 passes, e2e and guard pass |
| GadgetPass contract on X Layer | **Deployed** | `0xfcBA28d0f24bccf8c904f861Ff95e284C6508a5C`, block 77,846,230, tx `0xf3a0da1d...5264`. Read back: code 12,810 bytes matches the build, `token()` is the real USDC, `passCount()` 0. Gas 2,844,122 = 0.0000569 OKB, as planned. No audit |
| Container opened, site published to `26.2.180.tape` | **Done** | Container `0x34B1...a78b`. 24 files read back from the chain, hashes match. Name paid until 2036 (fee 0) |
| Open `https://26-2-180.tapekit.org/` and `/.tape/status` | Done | Site served by the official gateway; status: files verified against chain, activation live, no off-chain access at runtime, no blocked code. Node `rpc.xlayer.tech` works from the gateway |
| Live site against the real contract, no USDC | Partly tested | Loading, routing (hash routes), Docs, Privacy, Verify, shop page reading the real contract (counts 0), non-existent pass message, wallet dialog: checked. Wallet connect: a real wallet connected on the gateway address (tested by the project owner on a phone and a laptop); I checked only with a mock wallet. Wallet-signed actions on mainnet remain untested |
| Real sale, claim, ruling and payout on mainnet | Not started | Needs real USDC in a shop wallet and separate wallets with OKB |
| OKB spent | 0.091846 | Deploy 0.0000569; container fee 0.08 + gas 0.0000033; upload 0.006964; bind 0.0000037; re-publish after text fixes 0.004818. Throwaway wallet now holds 0.010001 OKB |
| "100% on-chain" badge | Open decision | The footer links to X and GitHub appear as `http(s)://` text in the page, which the status scan may count as off-chain references and which can cost the badge. Not changed; decision needed whether to keep or remove those links |
| Circuit NFT still in the throwaway wallet | Open | Meant to move to a team wallet before launch |

## GitHub (build order 9)

| Item | State | How tested |
| --- | --- | --- |
| Public repo `Im-2/gadgetpass` | Done and tested | Exists and is public. Earlier commits are pushed |
| Latest local commits | Built, not tested | Not pushed yet |
| README: addresses, circuit ID, transactions, setup, limitations | Built, not tested | README has setup and limits; no mainnet addresses or transactions exist to list |

## Submission material (section 11)

| Item | State | How tested |
| --- | --- | --- |
| Product, users, revenue model, why they pay | Not started | The hypothesis is in the spec; no write-up |
| Access link | Done and tested (by the project owner) | DeWEB link `https://26-2-180.tapekit.org/` is live and opens on a phone and a laptop, and a real wallet connects on the gateway address (tested by the project owner, reported in chat, not by me). Vercel mirror https://gadgetpass.vercel.app also live |
| Processor address and circuit ID | Done and tested | On the Docs page and in `docs/tapeout-notes.md` |
| Demo video (3 minutes or less) | Not started | |
