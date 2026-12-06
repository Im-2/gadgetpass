# GadgetPass status

Mapped to sections 9 (build order) and 10 (done means) of `GadgetPass.md`. Last updated: 2026-12-06 (second update: claims on the Docs and Privacy pages checked against the code, free-text guard added).

States: **Done and tested** · **Built, not tested** · **Mocked or placeholder** · **Not started**.
"Fork" means a private copy of X Layer run with anvil on one computer. No mainnet transaction has been made for GadgetPass itself.

## Contract (build order 3, 5, 6)

| Item | State | How tested |
| --- | --- | --- |
| Create pass, buyer accepts, shop funds, warranty starts when both are done | Done and tested | Foundry (66 local + 8 mainnet-fork tests) |
| Cancel a pending pass (deposit refunded) | Done and tested | Foundry tests |
| File a claim; late claim ruled Not covered by the contract | Done and tested | Foundry tests |
| Repairer finding, ruling by the circuit, back-up repairer window | Done and tested | Foundry tests, including the real processor on a fork |
| Repair confirmation, payout to owner (`settle`), unassessed claim | Done and tested | Foundry tests |
| Deposit withdrawal after warranty end + 30 days | Done and tested | Foundry tests |
| Resale (offer and accept transfer, history kept) | Done and tested | Foundry tests |
| Shop score / counts | Built, not tested | Counts come from events and are shown in the shop dashboard; only the e2e flow touches them |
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
| **Repairer:** list of passes I am named on | Built, not tested | Seen in screenshots; not covered by a script on its own |
| **Repairer:** file claim, report finding, confirm repair, payout screens | Not started | Contract can do it; no screens |
| Resale / transfer screens | Not started | Contract can do it; no screens |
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
| Cost estimate for DeWEB container and upload | Done and tested | Container price read from the chain (0.08 OKB); upload part is an estimate |
| Publish to DeWEB | Not started | No OKB spent |
| TapeSend entries | Not started | Dropped (see `docs/tapeout-notes.md`) |
| Vercel mirror (gadgetpass.vercel.app) | Done and tested | Deployed 2026-12-06 from the public build; browser script against the live address, desktop and phone. Free (Hobby) plan, no add-ons. Shows "not live yet" on app pages |

## Mainnet steps (build order 8, section 10)

| Item | State | How tested |
| --- | --- | --- |
| Deploy GadgetPass to X Layer | Not started | Needs your go-ahead (costs OKB) |
| Real sale, claim, ruling and deposit payout on chain | Not started | Only done on the fork |
| Test with separate shop, buyer, repairer and second-buyer wallets | Not started | Fork flow uses throwaway test wallets |
| Public app pointed at mainnet | Not started | Public build has no network set |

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
| Access link | Mocked or placeholder | The Vercel mirror is live but the app is not; DeWEB link does not exist |
| Processor address and circuit ID | Done and tested | On the Docs page and in `docs/tapeout-notes.md` |
| Demo video (3 minutes or less) | Not started | |
