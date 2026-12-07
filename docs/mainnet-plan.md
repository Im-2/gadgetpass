# Mainnet plan (prepared 2026-12-07, nothing sent, no OKB spent)

All numbers below were measured on a local fork of X Layer mainnet (block 77,836,371) with the real processor, the real Circle USDC and circuit #26, priced at the real mainnet gas price (0.020000001 gwei, read from `rpc.xlayer.tech`). The fork's own gas price is not real, so nothing here uses it.

## 1. Funding: one number

Throwaway wallet `0x0a3284655Db134132C15ecd00776949295Dae08a` (holds circuit #26; read on mainnet at block 77,836,371):

| | OKB |
|---|---|
| Current balance | 0.001846717819 |
| Nonce | 4 |

| Item | Gas | OKB |
|---|---|---|
| Deploy GadgetPass (13,021 bytes of code) | 2,844,122 | 0.0000569 |
| Open the container (`opener.open`) | 167,256 | 0.0000033 |
| Open fee (exact, read from `opener.FEE()`) | | **0.08** |
| DeWEB upload: 24 files, 1,528,002 bytes, 79 chunks of 24,000 bytes | 347,399,677 | 0.0069480 |
| Activate the name (`DomainBinding.bind`, 120 months; `monthlyFee()` is 0 on X Layer) | 185,838 | 0.0000037 |
| Gas for five test wallets (shop, buyer, repairer, second repairer, second buyer): the whole A to F run below, 6 passes, plus five funding transfers | 4,557,928 | 0.0000912 |
| **Total** | | **0.087103** |
| Still needed (total minus balance) | | 0.085256 |
| Margin: one full re-publish (0.006948) plus room for the gas price to rise to about 2.8 times | | about 0.0130 |

**Final number: send 0.0985 OKB** to the throwaway wallet. The balance becomes 0.100347 OKB; what is not used stays there. The five test wallets are funded from it (0.0002 OKB each is plenty, they spend at most 0.00005).

Not in the OKB figure: the deposits are **USDC**, not OKB. The shop test wallet needs real Circle USDC on X Layer (`0xB6Ce...3061`). Deposit size is the shop's choice; 1 USDC per pass is enough for the tests (the dry run used 50). Paid-out deposits move to the buyer wallet. A deposit that is never claimed, or ruled Not covered, comes back to the shop only after the warranty ends plus 30 days (at least 31 days), so plan for that.

The one real uncertainty is the gas price. At 0.02 gwei the upload is 0.0069 OKB. The container fee (0.08) does not move.

## 2. Dry run on a fork of mainnet

Scripts (all in `scripts/mainnet/`): `deploy-mainnet.ts`, `publish-deweb.ts`, `dry-run.ts`. A local anvil fork at the current head, `RPC=http://127.0.0.1:8546`. The wallet is impersonated, no key is read. Results:

- **Deploy:** 2,844,122 gas. Address at nonce 4 is predictable. `token()` read back = the real USDC.
- **Publish:** container opened, 24 files uploaded (79 chunks), name activated (paid until year 2036), then **every file read back from the chain and its SHA-256 compared: 24 of 24 match.** Gas: open 167,256; upload 347,399,677; bind 185,838.
- **Key flows, real processor `0x7335...` and real USDC**, all PASS:
  - A: sale, claim, finding by the real circuit = Covered (reason 0), repair not done in time, `settle` by a third wallet: buyer got the deposit, pass Closed.
  - B: finding with liquid damage = Not covered (reason 3); after warranty + 30 days the shop took the deposit back.
  - C: no response: `markUnassessed` by a third wallet paid the buyer and closed claim and pass.
  - D: repairer attests the repair (one attestation is enough), pass back to Active.
  - E: owner confirms a repair, then offer and accept a transfer to a second buyer.
  - F: `cancelPending` returns an unaccepted pass's deposit.
- **Gas per call (largest seen):** approve 55,449; createPass 300,736; fund 63,569; accept 67,603; fileClaim 131,135; submitFinding 148,947 (real circuit, 3M gas cap not close); settle 72,580; markUnassessed 75,037; withdrawDeposit 63,413; attestRepair 41,474; confirmRepair 41,403; offerTransfer 57,274; acceptTransfer 31,441; cancelPending 62,263.
- **Against the earlier fork tests:** the contract behaves the same (Foundry fork profile: 10 of 10 pass, same rulings). Gas is the same size: Foundry's maximum for createPass is 297,426 and for submitFinding 148,158, against 300,736 and 148,947 on real transactions. Real transactions are somewhat higher on `accept` (67,603 against 59,801) and lower on `fund` (63,569 against 79,085). The fork does not enforce the public node's limits (see the blocker below), so it could not show that.

## 3. Mainnet build

- The mode decides the network file, not what is on disk (`web/vite.config.ts`): no mode flag = public build, no network; `--mode fork` = `local.json`; `--mode mainnet` = `web/src/deployments/mainnet.json`.
- `scripts/mainnet/deploy-mainnet.ts --send` deploys, reads back `token()`, and **writes `mainnet.json`** with the contract address, the deploy block, the node `https://rpc.xlayer.tech`, USDC, the processor and circuit 26. The address is the contract's CREATE address, so it can be known before sending (the plan prints it).
- `npm run build:mainnet` (in `web/`) bakes that file into the bundle. The build **refuses** unless chain is 196, node, USDC, processor and circuit match the known values, the address and deploy block are present, the file has no test wallets, and the file is not a fork dry-run file.
- `scripts/mainnet/scan-build.ts` checks the folder before publishing: contract address, node, USDC and processor present; no test-wallet text or addresses, no localhost or key words; every file has a known content type and a plain ASCII name.
- Checked on the dry-run build (24 files, 1,528,002 bytes): **no test-wallet code, no local address, none of the five derived test-wallet addresses.** (One UI sentence about test wallets was reachable in the bundle; it is now gated to the fork build.) The public Vercel build, rebuilt with the new mode rule, has no network, no node and no contract address at all.
- `mainnet.json` is git-ignored until the real deployment exists. The dry-run file and build were deleted afterwards.

**Off-chain references in the HTML:** `index.html` has two footer links (X and GitHub). TapeKit's static scan (spec section 8) counts them, so the "100% on-chain" badge would be lost. The site still works. Removing the two links from the DeWEB build would keep the badge. Your decision.

## 4. DeWEB plan

Everything below is from TapeKit's `README.md` and `SPEC.md` at `ebf861b`, plus the X Layer constants in `kernel/src/config.js` and read-only calls to the contracts.

**Name and link.** Circuit #26 on processor 180, X Layer area code 2: name `26.2.180.tape`, container `0x34B1AC580586c43a0bcBE08e480e62d63b56a78b` (not opened yet). Gateway link: `https://26-2-180.tapekit.org/` (host form `<id>-<area>-<processor>`, from `kernel/src/name.js`). The official gateway answers on that host today (serves its bootstrap page). The status page is `https://26-2-180.tapekit.org/.tape/status`. A native shell would use `tape://26.2.180.tape/`; it is "planned" in TapeKit.

**Steps**
1. `node scripts/mainnet/preflight.ts` (read-only): checks holder, balance, fees, the two contract implementations against TapeKit's pinned list (both match).
2. You fund 0.0985 OKB.
3. `node scripts/mainnet/deploy-mainnet.ts` (plan), then `--send`. Cost 0.0000569 OKB. Writes `mainnet.json`.
4. `cd web && npm run build:mainnet`, then `node scripts/mainnet/scan-build.ts`.
5. `node scripts/mainnet/publish-deweb.ts` (plan), then `--send`. In order: `open` (0.08 + gas 0.0000033), `putFile` and `appendChunk` per file (0.0069480 in total), `bind` (0 + gas 0.0000037), then read-back of every file. It can be stopped and re-run: files already on chain with the same hash are skipped.
6. Open `https://26-2-180.tapekit.org/`, then the status page: each file should say verified against the chain, activation live.
7. Connect a wallet there (a real origin; wallets do not exist in TapeKit's sandboxed preview).

**Routing.** The app has two real files and hash routes (`app.html#/shop`, `#/p/...`). The fragment never reaches the host, so no path rewrite and no `setFallback` is needed. `index.html` is the root, `app.html` is a real file. Reserved paths `/sw.js` and `/.tape/` are not used by the site.

**Node restrictions.** The gateway blocks every off-chain request except node URLs. The mainnet build talks only to `https://rpc.xlayer.tech`, which is in TapeKit's default X Layer list (its CORS answer is `*`). The public Vercel build has no node because it has no network configured; the mainnet build gets the node from `mainnet.json`. **If a user replaces the node list on the status page, the app's reads are blocked.** The app does not yet fall back to the wallet's own provider for reads.

**What could go wrong**
- **Blocker found: the public node limits log queries to 100 blocks** (`rpc.xlayer.tech` and dRPC: "block range greater than 100 max"; thirdweb the same). The app reads several things by scanning events from the deploy block to now: the pass page (acceptance, owner history, shop record), the shop dashboard counts, the ruling and the payout record. After about 100 seconds on mainnet those calls fail. The fork has no such limit, so every earlier test passed. Writing and the basic state reads (`getPass`, `getClaim`, `passCount`) are not affected. The fix is in `web/src/chain` only (no contract change): read acceptance and ruling at the exact block found from the on-chain timestamps (`startedAt`, `findingAt`), count the shop record from contract state, and drop or bound the payout and owner-history lookups. I did not start it. It must be done before a real-wallet test of the screens.
- Batch requests above 10 calls are rejected by the node; the app does not batch.
- A re-publish costs about 0.007 OKB each time.
- Publishing is many transactions (about 80): if the node rate-limits, the script stops, and re-running resumes.
- The gateway may take a while to show a new publish (it pins reads a couple of blocks back).
- The DeWEB-hosted site cannot be tested here: the official gateway code is not in the TapeKit repository tree I read, and I did not run TapeKit's reader (a downloaded program) in this session. What is verified is the bytes on a fork, read back through the registry contract. The first real check is the gateway status page after publishing.
- A user's wallet extension must be allowed to run on the gateway sub-domain; each gateway sub-domain is its own origin, so a wallet asks permission once per origin.
- WalletConnect is not available (needs a relay and a project ID).
- Deposits are locked at least 31 days when not paid out.
- The contract is not audited, and it stays immutable once deployed: a bug cannot be fixed on the same address.

## 5. Results of the real run (2026-12-07)

- The 100-block log limit was fixed in the app, with no contract change (state reads, block search by recorded time, narrow windows). Tested through a proxy that rejects log queries over 100 blocks: 0 rejected.
- Contract deployed: `0xfcBA28d0f24bccf8c904f861Ff95e284C6508a5C`, block 77,846,230, tx `0xf3a0da1da67ddf8ed1c72494a2020ff91ebd201856de3c419375b6a420d35264`. Gas cost 0.0000569 OKB, as planned.
- Container opened and 24 files published to `26.2.180.tape` (bound for 120 months). Read back and matched.
- `https://26-2-180.tapekit.org/` serves the site; `/.tape/status` reports the files verified.
- Total OKB spent about 0.0918 (includes one re-publish after text fixes). Wallet balance left about 0.0100 OKB.
- Not tested: a real wallet extension on the gateway, and any real-USDC flow.
