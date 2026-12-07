# GadgetPass

A warranty and history pass for used phones, laptops and tablets, built on X Layer with TapeOut.

> **Status: work in progress. Nothing is live.** There is no mainnet deployment of the contract, no hosted site, no users and no customers. The only thing on mainnet is one warranty-rule circuit (see below).

## What it is

When you buy a used gadget with a "3 months warranty", the seller holds the record and the money. If the gadget fails, the seller can say the fault isn't covered, that you broke it, or that they never sold it to you.

GadgetPass tries to fix that:

- The shop locks the warranty terms and records the gadget's condition **before** the sale. Nothing can be edited after the buyer accepts.
- The shop puts a deposit (USDC) into a contract. The shop can't take it back while a claim is open.
- When a claim is filed, a named repairer submits facts about the fault. A published rule, stored on-chain as a small logic circuit, answers **Covered** or **Not covered**, and why.
- If a claim is covered and the shop doesn't repair it in time, anyone can trigger the payout and the deposit goes to the owner.
- Resale moves the pass, the history and the remaining warranty to the next owner. The warranty does not restart.

Privacy: only addresses, hashes and small numbers go on-chain. No names, phone numbers or full serial numbers.

## What is built

| Part | State |
|---|---|
| `GadgetPass.sol` contract (Foundry) | Built, 66 local tests and 8 mainnet-fork tests pass. **Not deployed.** Not audited. |
| Warranty rule (v2, 18 NAND gates) | Taped out on X Layer mainnet as circuit #26 (see addresses). Checked against a reference on all 128 inputs. |
| Reference rule, netlists, equivalence tests (`circuit/`) | Built and tested (TypeScript). |
| Landing page (`web/`) | Built, runs locally. **Not deployed.** The photos are not in this repo (see below). |
| App screens (`web/`, `/verify`, `/shop`) | Shells only. **Not connected to any network.** |
| Dashboard, shop registration, QR code, buyer acceptance, signed-agreement PDF | **Not built yet.** |
| Claim, inspection, ruling, payout, no-response and resale screens | Built and run end to end on the local fork only (`scripts/local/demo-e2e.mjs`). Not used with real wallets. No response pays the buyer (see `docs/tapeout-notes.md`). |
| Public record page on DeWEB | **Not built yet.** |

## Addresses

| Thing | Value |
|---|---|
| Chain | X Layer mainnet, chain ID 196 |
| TapeOut processor (#180) | `0x7335a50819d44402e3D5E00239bBB80A13E7308F` |
| Warranty circuit ID | 26 (`26.2.180.tape`), 18 NAND gates |
| Circuit mint tx | `0x7746db4d0d31684c844d81cb38767f6fe41c3e2bb5690d99a45d0c04b30cf5b5` |
| Circuit tapeout tx | `0xb3c8c9107f8b6db35fe1f0d71d22ae698b66953fa77f90dcd093522890f952e9` |
| Deposit token | Circle native USDC, `0xB6CEceAB302E2E4948951eE7843FC24E92933061` ([source](https://developers.circle.com/stablecoins/usdc-contract-addresses)) |
| GadgetPass contract (mainnet) | `0xfcBA28d0f24bccf8c904f861Ff95e284C6508a5C`, deployed in block 77,846,230, tx `0xf3a0da1da67ddf8ed1c72494a2020ff91ebd201856de3c419375b6a420d35264`. Not audited, no owner, cannot be upgraded |
| DeWEB site | name `26.2.180.tape`, gateway `https://26-2-180.tapekit.org/` (status page `/.tape/status`), container `0x34B1AC580586c43a0bcBE08e480e62d63b56a78b`, name paid until 2036 |
| Vercel mirror | https://gadgetpass.vercel.app (the same site; the repository is unaudited and no users or traction are claimed) |
| Throwaway wallet that owns circuit #26 (public address only) | `0x0a3284655Db134132C15ecd00776949295Dae08a` |

Circuit #26 is owned by a throwaway wallet. The NFT is meant to move to a team wallet before any launch.

## Repository layout

- `GadgetPass.md`: the build spec.
- `docs/tapeout-notes.md`: sources, X Layer addresses, mismatches found between docs and live contracts, costs, decisions, contract design notes.
- `circuit/`: reference warranty function, netlist encoder and checker (TAP-02), netlist search tools, the shared reason-code table `circuit/reason-codes-v2.json`.
- `contracts/`: Foundry project (`src/GadgetPass.sol`, tests, mocks).
- `scripts/`: tapeout and verification scripts (read-only checks and the guarded send scripts that were used on mainnet), wallet creation.
- `web/`: Vite app. The landing page is static HTML. `/verify` and `/shop` are a small React app.

## Run it locally

Requirements: Node 24 or newer, [Foundry](https://book.getfoundry.sh/), and `git clone --recurse-submodules` (the contract libraries are submodules).

```sh
npm install                 # root: TypeScript tests and tapeout scripts
npm test                    # 35 tests: netlist format, reference rule, v2 equals v1 on all 2^23 inputs
npm run typecheck

cd contracts
forge test                  # 66 local tests (a mock processor runs the real netlist)
FOUNDRY_PROFILE=fork forge test   # 8 tests on a read-only fork of X Layer mainnet
```

Fork-profile note: the fork tests run the real TapeOut processor, whose bytecode needs newer opcodes than the `paris` EVM target the contract is compiled for. The `fork` profile in `contracts/foundry.toml` therefore uses `cancun`. The fork reads from `https://rpc.xlayer.tech` (override with `XLAYER_RPC_URL`). Nothing is sent to mainnet.

Web app:

```sh
cd web
npm install
npm run dev                 # http://127.0.0.1:5173/ (landing), /verify, /shop
npm run build
```

## Using the scripts

Scripts that send transactions (`scripts/tapeout/send-*.ts`) read `DEPLOYER_PRIVATE_KEY` from a local `.env` file that is git-ignored. `scripts/wallet/create-wallet.ts` creates a throwaway wallet and writes that file. Never commit `.env`. Do not use these scripts with a wallet that holds real funds.

## Images

The landing page photos (hero, phones, laptops, tablets) are third-party marketing images and are **not included** in this repository because the usage rights are not confirmed. Without them the page still builds and runs: the layout is unchanged, but the image cards are empty (the phone card is black). To use your own, put WebP files with these names in `web/src/assets/img/`: `hero-1260.webp`, `hero-760.webp`, `phone.webp`, `phone-sm.webp`, `laptop-wide.webp`, `laptop-wide-sm.webp`, `tablet.webp`, `laptop-card.webp`, `tablet-card.webp`.

The Inter font in `web/src/assets/fonts/` is under the SIL Open Font License (`INTER-LICENSE.txt`).

## Known limits

- A chain can't tell whether a screen is really cracked, so a named repairer confirms faults. A repairer working with a shop could be wrong.
- The contract pays a deposit but can't force a repair.
- It is not a legal warranty or insurance, and it has not been audited.
- Circle can blacklist addresses, which could freeze a USDC payout or withdrawal.
- The TapeOut factory and TapeSend hub on X Layer were upgraded without notice (details in `docs/tapeout-notes.md`), so each pass stores its processor address and circuit ID and calls the processor directly.

## License

MIT, see `LICENSE`. The third-party libraries under `contracts/lib/` keep their own licenses.

## Dashboard, QR, acceptance and agreement PDF (local fork only)

Built and tested on a local fork of X Layer (no mainnet, no OKB). `scripts/local/deploy-local.ts` deploys the contract to an anvil fork and writes `web/src/deployments/local.json` (git-ignored). Pages (hash routes of `app.html`, so the site is fully static): `#/shop`, `#/buyer`, `#/repairer`, `#/p/<id>` (public pass page, QR target), `#/verify` (look up a pass, check an agreement PDF). See `docs/deweb-static.md`. Docs and Privacy pages: `#/docs`, `#/privacy`. Status of every part: `STATUS.md`. Public mirror (app pages say "not live yet"): https://gadgetpass.vercel.app. Full terms travel compressed inside the pass link; their keccak-256 is the pass's existing `conditionHash`, so the contract is unchanged. `scripts/local/e2e.mjs` runs the whole flow in a browser (needs `playwright-core`). The pass page (`#/p/<id>`) now also carries the claim, inspection, ruling, payout, no-response, resale and shop-record screens. `scripts/local/demo-e2e.mjs` runs sale, fault, claim, inspection, ruling and payout, a Not covered case with a resale, and a no-response case, moving the fork's clock with anvil. Test wallets are throwaway and clearly marked as mock.

Mainnet preparation (nothing sent): see `docs/mainnet-plan.md` and `scripts/mainnet/`.
