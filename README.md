# GadgetPass

A warranty and history pass for used phones, laptops and tablets, where the shop locks a USDC deposit behind its promise.

## Live

| What | Where |
|---|---|
| Site (main, on DeWEB) | https://26-2-180.tapekit.org/ · on-chain name `26.2.180.tape` · status page https://26-2-180.tapekit.org/.tape/status |
| Mirror (Vercel) | https://gadgetpass.vercel.app · an earlier public build of the same site: its app pages say the app is not live and offer no wallet actions. Use the DeWEB site for the live app |
| GadgetPass contract | `0xfcBA28d0f24bccf8c904f861Ff95e284C6508a5C` on X Layer mainnet (chain 196) |
| Warranty rule | TapeOut circuit #26 on processor #180 (shangpeng), `0x7335a50819d44402e3D5E00239bBB80A13E7308F` |
| Demo video | [link to be added](#) |

## How it works

1. **Register and deposit.** The shop registers the gadget, fills in a condition checklist, lists the faults already present, sets the warranty length and names a repairer and a back-up. It locks a USDC deposit in the contract behind its promise.
2. **Scan and sign.** The buyer scans a QR code and reads the terms in plain words, with no wallet needed to read. The terms are checked against the fingerprint stored on chain; if they don't match, accepting is switched off. The buyer accepts and gets a signed PDF agreement that anyone can check on the verify page.
3. **Fault.** If something breaks during the warranty, the owner reports it.
4. **Repairer inspects.** The named repairer answers five plain questions: the type of fault, liquid damage, new physical damage, opened or repaired elsewhere, and whether the fault was already listed at the sale.
5. **Circuit rules.** The TapeOut circuit turns those answers into Covered or Not covered, with the reason. Anyone can re-run a ruling and get the same answer.
6. **Payout.** If a covered fault is not repaired in time, the deposit is paid to the owner. If the repairer (and the back-up) stay silent past the deadline, the owner is paid too, so silence never favours the shop.

A pass can be resold: it moves to the new owner with the remaining warranty and the full claim history. The warranty does not restart.

Only addresses, fingerprints (hashes) and small numbers go on chain. Names, phone numbers, full serial numbers and photos never do.

## Why TapeOut

The exclusions are decided by 18 NAND gates taped out on X Layer as circuit #26: fault type not covered, liquid damage, new physical damage, opened elsewhere, and a fault already listed at sale. The contract checks the dates (the claim must be filed inside the warranty). The contract has no owner and no upgrade path, and each pass stores the processor address and circuit ID it was sold under, so the rule a buyer accepted is the rule that decides their claim.

## Addresses

| Thing | Value |
|---|---|
| Chain | X Layer mainnet, chain ID 196 |
| GadgetPass contract | `0xfcBA28d0f24bccf8c904f861Ff95e284C6508a5C`, deployed in block 77,846,230, tx `0xf3a0da1da67ddf8ed1c72494a2020ff91ebd201856de3c419375b6a420d35264` |
| TapeOut processor #180 (shangpeng) | `0x7335a50819d44402e3D5E00239bBB80A13E7308F` |
| Warranty circuit | ID 26, 18 NAND gates. Mint tx `0x7746db4d0d31684c844d81cb38767f6fe41c3e2bb5690d99a45d0c04b30cf5b5`, tapeout tx `0xb3c8c9107f8b6db35fe1f0d71d22ae698b66953fa77f90dcd093522890f952e9` |
| Deposit token | Circle native USDC, `0xB6CEceAB302E2E4948951eE7843FC24E92933061` ([source](https://developers.circle.com/stablecoins/usdc-contract-addresses)) |
| DeWEB site | `26.2.180.tape`, container `0x34B1AC580586c43a0bcBE08e480e62d63b56a78b`, name paid until 2036 |
| Wallet that owns circuit #26 (public address only) | `0x0a3284655Db134132C15ecd00776949295Dae08a`, a throwaway wallet; the circuit is meant to move to a team wallet |

## Run the tests

Requirements: Node 24 or newer, [Foundry](https://book.getfoundry.sh/), and `git clone --recurse-submodules` (the contract libraries are submodules).

```sh
npm install
npm test                          # 67 tests: circuit, terms, PDF, claims, chain reads
npm run typecheck

cd contracts
forge test                        # 69 tests (a mock processor runs the real netlist)
FOUNDRY_PROFILE=fork forge test   # 10 tests on a read-only fork of X Layer mainnet (real processor and USDC)
forge build --force               # rebuild with the default profile afterwards (the fork profile overwrites out/)
```

The fork tests read from `https://rpc.xlayer.tech` (override with `XLAYER_RPC_URL`). Nothing is sent to mainnet.

## Run the local fork demo

This runs the whole flow (sale, fault, claim, inspection, ruling, payout, a Not covered case with a resale, and a no-response case) in a browser against a private copy of X Layer, using throwaway test wallets with mock money. Each command in its own terminal where it keeps running:

```sh
anvil --fork-url https://rpc.xlayer.tech --chain-id 196 --port 8545
```

```sh
node scripts/local/deploy-local.ts            # deploys the contract to the fork, funds the test wallets
cd web && npm install && npm run build:local && cd ..
node scripts/local/static-server.mjs web/dist 4173
```

```sh
npm install --no-save playwright-core
ONLY=desktop node scripts/local/demo-e2e.mjs  # drop ONLY=desktop to also run the phone width
```

The demo script drives Microsoft Edge (`C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe`); change `executablePath` in the script for another browser. Open http://127.0.0.1:4173/app.html to click through the same build yourself. If the test wallets run low after many runs: `node scripts/local/topup-test-wallets.ts`.

## Repository layout

- `contracts/`: Foundry project. `src/GadgetPass.sol`, tests, mocks, the `fork` test profile.
- `circuit/`: the reference warranty rule, the netlist encoder and checker, the search tools, and the shared reason-code table `reason-codes-v2.json`.
- `web/`: the static site (landing page and app, hash routes), built with Vite. `web/src/deployments/mainnet.json` holds the live addresses.
- `docs/`: `tapeout-notes.md` (sources, costs, design decisions), `mainnet-plan.md` (the mainnet run and its results), `deweb-static.md` (static build and DeWEB publishing).
- `scripts/`: `local/` (fork deploy, demo, browser checks, limit proxy), `mainnet/` (deploy, publish, scan), `tapeout/` (circuit tapeout and checks), `wallet/`.
- `STATUS.md`: the state of every part. `GadgetPass.md`: the build spec.

Scripts that send transactions read `DEPLOYER_PRIVATE_KEY` from a local `.env` file that is git-ignored. Never commit `.env`.

## Honest limits

- It is not a legal warranty or insurance.
- The contract has not been audited. It cannot be upgraded, so a bug cannot be fixed at the same address.
- A chain can't see a cracked screen: a named repairer still confirms the fault, and a repairer working with a shop could be wrong. The contract pays a deposit; it cannot force a repair.
- Real-USDC use on mainnet is untested. The flows have been run end to end on a local fork with test wallets. On mainnet, the site has been checked reading the real contract and a real wallet connecting, but no sale, claim or payout has been made.
- Circle can freeze addresses, which could block a USDC payout or withdrawal.
- Public X Layer nodes answer at most 100 blocks per log query, so the app reads state and searches narrow block windows. Owner history shows the first owner and the latest hand-over.

## Images and font

The landing page photos are third-party marketing images and are not included in this repository because the usage rights are not confirmed. Without them the page still builds; the image cards are empty. To use your own, put WebP files with these names in `web/src/assets/img/`: `hero-1260.webp`, `hero-760.webp`, `phone.webp`, `phone-sm.webp`, `laptop-wide.webp`, `laptop-wide-sm.webp`, `tablet.webp`, `laptop-card.webp`, `tablet-card.webp`.

The Inter font in `web/src/assets/fonts/` is under the SIL Open Font License (`INTER-LICENSE.txt`).

## License

MIT, see `LICENSE`. The libraries under `contracts/lib/` keep their own licenses.
