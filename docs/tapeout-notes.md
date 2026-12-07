# TapeOut notes

Everything here was checked read-only against X Layer mainnet (chain 196) unless a transaction is listed. Two transactions have been sent so far: the one-gate test on processor #180 (see below). Nothing else.
Last updated 2026-12-06, at about block 77,748,000.

## Sources

| # | Source | Kind |
|---|---|---|
| S1 | [TapeOutProtocol/TAPs](https://github.com/TapeOutProtocol/TAPs) at `527477e`: TAP-01, TAP-02 (Draft, 2026-10-04), TAP-10 (Draft v1.1) | Official, given by you |
| S2 | TAPs PR [#88](https://github.com/TapeOutProtocol/TAPs/pull/88) (TAP-10 v1.2, by the TapeOut team, open) | Official draft |
| S3 | TAPs PR [#107](https://github.com/TapeOutProtocol/TAPs/pull/107) (X Layer beacon renounced, third-party author, open) | Unmerged proposal; its claims were re-measured by me |
| S4 | [TapeOutProtocol/TapeKit](https://github.com/TapeOutProtocol/TapeKit) at `ebf861b` (2026-11-23): `SPEC.md`, `README.md`, `kernel/src/config.js`, `send/` | Official |
| S5 | TAP-02 `assets/tap-02/vectors.json`, SHA-256 `1a02f5cf…203b` (matches the TAP text) | Official test vectors, copied to `circuit/test/fixtures/` |
| S6 | My own read-only calls: `eth_call`, `eth_getStorageAt`, `eth_estimateGas` with state overrides. Scripts: `scripts/tapeout/` | Measurement |
| S7 | Function names for selectors that no official source lists, looked up in the openchain.xyz signature database | Inference. Marked *(inferred)* below |

No official source publishes the X Layer contract **source code**. TAP-02 says so too ("has not read their source"). Behaviour below comes from TAP-02 plus measurement.

## X Layer addresses

From TAP-10 Deployments (S1, S2) and TapeKit `config.js` (S4). Each one was confirmed on-chain (S6).

| Contract | Address | Notes |
|---|---|---|
| Processor factory (UUPS proxy) | `0x1f09DAeFA827f02CBb40967cc91b259763760761` | Not sealed. Owner is `0xB3D85b42…4D3138`, which looks like a Safe |
| Circuit beacon | `0xf70d1ed4f62CF3780157B0b421b7E2F45bD0991C` | **owner = 0** (renounced 2026-10-22, block 73,915,513, per S2). Points to the circuit implementation |
| Circuit implementation | `0x977f217887E085D298Cb3819cDAD5A0ee35F29B2` | Code behind every processor |
| Container opener | `0x536adD8F30f03b69f6fbF29d425A816A0dC50106` | `accountOf(cpu,id)`, `isOpened`, `open` |
| ERC-6551 registry | `0x000000006551c19487814612e58FE06813775758` | |
| Container implementation | `0xAC4F791353eE9F06e2C50Ae4C34680D28Ea52a57` | |
| DeWEB SiteRegistry (proxy) | `0xd6EFb7adCc9c83dC4924Ad56f6a8E4e969b9ADB6` | Implementation is `0xa85c…ea45f`, as pinned |
| DomainBinding (proxy) | `0x68809Fd2fb343aA57D0aeB7f33Defe477c9666f9` | Implementation is `0x5eBF…47Df`, as pinned |
| **TapeSend hub (proxy)** | **`0xe61A9C7213a6Aa616C246a2B569e555B417b25ee`** | Same address on every chain (TAP-10 §13.2 and Deployments). Owner is `0x571d447f…aF15`; not sealed |
| BEM token (ERC-20, 8 decimals) | `0x60e62Efa9405d6873C5deaBD4E6CC91c25363952` | Returned by `factory.bem()` *(inferred name)* |
| Multicall3 | `0xcA11bde05977b3631167028862bE2a173976CA11` | Standard |

### Mismatches: live contracts differ from the official docs

| Contract | Docs say | Live | Changed |
|---|---|---|---|
| Factory implementation | `0xb41C1E76…293d` (TAP-10 v1.2 seal constant; TapeKit `config.js`). TAP-10 v1.1 and TAP-02 still list the older `0x74956236…d17b` | **`0x336e9f0f4c3fee7c8c803377e4dea00293f4ae2a`** | Block **75,368,048**, 2026-11-08 11:24 UTC, tx `0xdc1e1dd1…6368`. Sent by `0x571d…aF15` through the factory owner (a Safe `execTransaction`). The same transaction emitted 5 other events |
| TapeSend hub implementation | `0xdCC57797…F9C6` (TAP-10, "current" v3 for X Layer) | **`0xf6b86f44bd039bacc8d3670971d556202d579261`** | Block **76,218,561**, 2026-11-18 07:39 UTC, tx `0xf6218f8a…83c5` (`upgradeToAndCall` from the hub owner `0x571d…aF15`) |

Neither new implementation appears anywhere in the TAPs or TapeKit repositories (searched up to TapeKit `ebf861b`, 2026-11-23). Both upgrades were made by the documented owners, so they look like team upgrades. They are still **unreviewed in public**. What follows from them:

- **Factory.** The new implementation adds `initializeV2(address,address,uint256,uint256)`, `bem()`, `deployFee()` and `MAX_*` fee caps *(inferred names)*, and it changed pricing (see Costs). By TAP-10 §13.8, a client that checks the factory seal constant will find the factory unrecognised. Because the processors are frozen (beacon owner 0), **the code of existing processors, including `eval`, still cannot change**. The factory owner can still change the processor table (`cpuAt`) and `isCPU`.
- **Hub.** By TAP-10 §13.8, a conforming TapeSend client reports `hub-changed` on X Layer and refuses to use the hub until the accepted list is updated. **So TapeSend on X Layer is currently unusable with a TAP-10-conforming client.** TapeKit's `send/README.md` also still says X Layer is "planned but not active". This needs an answer from the TapeOut team before we build §9 step 7.

**Our approach:** GadgetPass stores the processor address and circuit ID at sale (spec §5), and the processor code is frozen. The contract should read `cpu.eval(id, …)` directly and never resolve through `factory.cpuAt`.

## Netlist format and evaluation (TAP-02), checked on X Layer

- **Records:** NAND `00 a:u24 b:u24`, LATCH `01 d:u24`, REF `02 cpu:20 id:u64 nIns:u8 nOuts:u8 ins:u24×nIns`. Signals are numbered 0 = constant 0, 1 = constant 1, 2… = inputs, then element outputs. The outputs are the last `nOut` signals. Bits are packed least-significant first.
- **Functions:** `tapeout(bytes netlist, uint32 nIn, uint32 nOut) payable returns (uint256 id)` (`0x7bd3ac1d`), `eval(uint256,bytes) returns (bytes)` (`0x934d06ea`), `step`, `circuitInfo`, `netlist`, `nextId`. All six selectors are present in the X Layer circuit implementation bytecode.
- **Live comparison:** decoded live X Layer circuits with our TAP-02 implementation (`circuit/src/netlist.ts`) and compared them with on-chain `eval`/`step`. Results are under [Live circuits](#live-circuits-decoded-with-tap-02).
- **Tapeout check order** (simulated on X Layer): a wrong fee reverts `tapeout fee`, a NAND forward reference reverts `NAND: future signal`, and a missing transistor balance reverts with no reason (the burn). This matches TAP-02 §6.
- **Limits:** up to 65,536 inputs and outputs, signals below 2²⁴, no netlist size limit other than gas (TAP-02 §3). Our warranty circuit has 23 inputs, 4 outputs and 110 gates.

## Costs on X Layer (read from the contracts; the BNB figures do not apply)

| Item | Value | Source |
|---|---|---|
| `TAPEOUT_FEE()` on the circuit implementation | **0.0013 OKB** (1,300,000,000,000,000 wei), sent as exactly `msg.value` | S6 |
| Transistors | Each processor has its **own** ERC-1155 transistor contract (`cpu.transistors()`), token id NAND = 0, LATCH = 1. `tapeout` burns the caller's top-level NAND+LATCH count from that processor's contract | S6 + TAP-02 §6 |
| Buying 1 NAND, processors 0–414 (created before 2026-11-08) | `mint(uint256 id, uint256 amount)` *(inferred name)* payable with `mintPrice + protocolFee` per transistor in OKB. `protocolFee` = **0.00066 OKB** on all 415 processors. `mintPrice` is set by the processor's creator; 12 such processors have `mintPrice = 0` and supply left | S6 |
| Buying 1 NAND, processors 415+ (after the factory upgrade) | Protocol fee charged in **BEM**: 1,000,000 units = 0.01 BEM per transistor. It reverts `ERC20InsufficientAllowance` without BEM, and paying OKB does not work | S6 |
| Creating your own processor | `createCPU(string,string,string,uint256,uint256)` *(inferred)*, `deployFee()` = 10,000,000 units (0.1 BEM if charged in BEM). Not simulated | S6 |
| Gas price | 20,000,001 wei (≈0.02 gwei) at block 77,744,995 | S6 |

## One-gate test tapeout on #180: simulated, then sent (2026-12-06)

**Sent and confirmed.** The throwaway wallet `0x0a3284655Db134132C15ecd00776949295Dae08a` (funded with 0.015 OKB) bought 1 NAND and taped out the one-gate circuit. The script checked chain ID 196, the processor address, the fee and the NAND price, and simulated both transactions again before sending.

| # | Transaction | Block | Gas used |
|---|---|---|---|
| 1 | mint 1 NAND: `0x15cdad4ed72ab3679fc5dcadc0f5dbc1ab0e22715b8922b038603afa9e20c6c0` | 77,810,418 | 83,599 |
| 2 | tapeout: `0x0b638265325e8ed682fd6f60bbc037fe275df7b2fa247702e4d1db5771f588c4` | 77,810,430 | 221,915 |

- **Result: circuit #25 on processor #180, `25.2.180.tape`**, netlist `0x00000002000003`, 2 inputs, 1 output, 1 gate. Owner is our wallet. On-chain `eval` returns `01 01 01 00` for inputs 0 to 3, so it is a NAND. Verified with `scripts/tapeout/verify-tx.ts`, which finds the circuit from the receipt's ERC-721 `Transfer` event.
- **Spent: 0.00196611 OKB** (0.00066 transistor + 0.0013 fee + about 0.0000061 gas). **Balance left: 0.01303389 OKB.** The 1 NAND bought was burned by the tapeout, so none is left over.
- **Lesson: never assume the circuit id.** The send script first read `nextId` (24) and checked that circuit, which belongs to someone else: another wallet taped out on #180 between the read and our transaction, so ours became #25. The script's built-in check reported `ownerIsUs: false` and I caught it. Both transactions were fine. The script now takes the id from the receipt, and the app and contract must do the same: on a public processor, anyone can tape out in the same block range.

The rest of this section is the simulation that preceded the send.

Simulated with `node scripts/tapeout/simulate-tapeout.ts` at block **77,744,995**, from a dummy sender given OKB (and, for step 2, one NAND) by state override.

Processor: **#180 "shangpeng"** `0x7335a50819d44402e3D5E00239bBB80A13E7308F`. It is the first of 12 older processors with `mintPrice = 0`; none of the 12 was created by the protocol wallet. Its transistor contract is `0xe45D5a9B01582204f597eB0BE44d6e0a335CA6db`.

| # | To | Value | Calldata | Gas (est.) |
|---|---|---|---|---|
| 1 | `0xe45D5a9B01582204f597eB0BE44d6e0a335CA6db` (transistors of #180) | 0.00066 OKB | `0x1b2ef1ca` + `0` + `1` (mint NAND × 1) | 90,106 |
| 2 | `0x7335a50819d44402e3D5E00239bBB80A13E7308F` (processor #180) | 0.0013 OKB | `0x7bd3ac1d…` = `tapeout(0x00000002000003, 2, 1)` | 232,650 |

**Total ≈ 0.00196646 OKB** (0.00066 + 0.0013 + about 0.0000065 gas at 0.02 gwei).

Simulated end to end: the circuit got id 24 in the simulation, and its truth table read back through on-chain `eval` was `01 01 01 00` (NAND). ✅ (In the real run the id was 25, see above.)

Full calldata for tx 2:
```
0x7bd3ac1d000000000000000000000000000000000000000000000000000000000000006000000000000000000000000000000000000000000000000000000000000000020000000000000000000000000000000000000000000000000000000000000001000000000000000000000000000000000000000000000000000000000000000700000002000003000000000000000000000000000000000000000000000000
```

## Warranty circuit v1, simulated on-chain

The same simulation tapes out `circuit/out/warranty-v1.json` (110 NAND gates, 770 bytes, sha256 `ce82c151…37a0`) on #180 in one `eth_call`, then runs on-chain `eval` on **65 cases**: every §5 boundary case plus 48 random ones. **0 mismatches** against the TypeScript reference.
Measured gas: mint 98.5k, tapeout 503k, `eval` **≈266k per call**. Estimated cost on an older processor: 110 × 0.00066 = **0.0726 OKB** in transistors, plus 0.0013 fee and gas.

## Warranty circuit v2 (chosen): the contract checks expiry, the circuit decides exclusions

**Decision (2026-12-06): use v2, 18 gates.** `GadgetPass.md` §5 describes it. v1 is kept only for comparison.

### Taped out (2026-12-06)

Sent with `scripts/tapeout/send-warranty-v2.ts`, which pins the netlist by SHA-256 and aborts if the fee or NAND price changes or if total cost would exceed 0.0135 OKB. The dry run was repeated first and passed (total ≤ 0.013189 OKB, 128/128 simulated evals).

| | |
|---|---|
| Processor | #180, `0x7335a50819d44402e3D5E00239bBB80A13E7308F` |
| **Circuit ID** | **26**, taken from the receipt's ERC-721 `Transfer` event (`26.2.180.tape`) |
| Buy 18 NAND | `0x7746db4d0d31684c844d81cb38767f6fe41c3e2bb5690d99a45d0c04b30cf5b5`, block 77,811,704, gas 105,865 |
| Tape out | `0xb3c8c9107f8b6db35fe1f0d71d22ae698b66953fa77f90dcd093522890f952e9`, block 77,811,715, gas 252,730 |
| **OKB spent** | **0.0131871719** (0.01188 + 0.0013 + about 0.0000072 gas) |
| Wallet balance after | 0.0018467178 OKB |
| Checks | owner is our wallet ✓; on-chain netlist equals ours ✓; `circuitInfo` = 7 in, 4 out, 0 state, 18 gates ✓; on-chain `eval` matches the reference on **128 of 128** inputs, 0 mismatches ✓ |
| Result file | `circuit/out/warranty-v2-tapeout.json` |

The circuit is owned by the throwaway wallet. Move the NFT to a team-controlled wallet before launch.

The contract computes `days = min(255, whole days from start to filing)` and `limit = min(warrantyDays, 254)`. If `days > limit`, the ruling is Not covered / expired and the circuit is not called. Otherwise it calls the circuit with 7 bits: `fault | liquid<<3 | physical<<4 | opened<<5 | listedAtSale<<6`. The circuit returns `covered | code<<1`.

- **Netlist:** found by exact SAT synthesis (`circuit/tools/exact_synth.py`). The solver chose both the gates and the reason codes; output gates are not reused, so the gate count is exactly what tape-out burns. The netlist is in `circuit/src/exclusions.ts`.
- **Search result:** 23, 22, 21, 20, 19 and 18 gates are all possible (found in 95 s to 19 min each). For 17 gates the solver hit its 20-minute limit without an answer, so **18 is the best found but not proven minimal**. The heuristic builder managed 24 at best, or 27 with v1's codes.
- **v2 reason codes** (chosen by the solver): 0 covered, 1 opened elsewhere, 2 fault type not covered, 3 liquid, 4 expired (set by the contract), 6 physical damage, 7 pre-existing. These differ from v1; the contract and app use a lookup table.
- **Tests** (`circuit/test/exclusions.test.ts`): all 128 circuit inputs match. The full v2 decision (contract expiry plus circuit) gives the **same covered/reason as v1 on all 2²³ fact combinations**.
- **On-chain** (simulated tapeout on #180, `scripts/tapeout/compare-circuits.ts`): `eval` matched on all 128 inputs.

| | v1 (expiry in circuit) | v2 (expiry in contract) |
|---|---|---|
| Inputs / outputs | 23 / 4 | 7 / 4 |
| NAND gates | 110 | **18** |
| Netlist bytes | 770 | 126 |
| Transistors (× 0.00066 OKB) | 0.0726 OKB | **0.01188 OKB** |
| Tapeout fee | 0.0013 OKB | 0.0013 OKB |
| Tapeout gas (mint + tapeout + 2 tx base) | ~644k ≈ 0.000013 OKB | ~388k ≈ 0.000008 OKB |
| **Total to tape out** | **≈ 0.0739 OKB** | **≈ 0.0132 OKB** (−82%) |
| `eval` gas per claim | ~267k | ~53k, plus a few hundred gas for the expiry check |
| On-chain `eval` checks (simulated tapeout, block 77,748,796) | 103 cases, 0 mismatches | all 128 inputs, 0 mismatches |

What v2 gives up: expiry is decided by contract code instead of by the published circuit. The rule is still public (verified contract source) and fixed (no admin path), but "the circuit decides every claim" becomes "the circuit decides every claim that is in time". Both versions are tested to give identical rulings.

## Remaining costs (estimate, OKB at ≈0.02 gwei)

| Item | Estimate | Basis |
|---|---|---|
| One-gate test | 0.00197 (**spent**) | Sent 2026-12-06 |
| Warranty circuit | v2: **0.0132**, or v1: 0.0739 | Simulated (above) |
| Contract deployment | ~0.0001 | Assumed 3–5M gas for one Foundry contract; not built yet |
| Opening a container | **0.08 each** | `opener.FEE()` = 0.08 OKB, exact (0.0799 reverts, 0.08 succeeds); only the circuit holder can open. Gas ~177k |
| Containers needed | 1 for the DeWEB site (on the warranty circuit, owned by the deployer). Shop identity: 1 per shop **if** the shop's container must be opened. Checking `cpu.ownerOf(id) == shop` works without opening | Design choice |
| Shop identity circuit (if a shop needs its own circuit) | 0.00197 each (one-gate tapeout) | Simulated |
| DeWEB publishing | ~0.00011 per 24 KB. A 300 KB app ≈ 0.0014 per publish; budget 5 publishes ≈ 0.007 | `putFile` gas measured: 5.58M per 24 KB chunk. `monthlyFee()` = 0 on X Layer, so `bind` costs gas only |
| Demo wallets' gas (shop, buyer, repairer, second buyer) | ~0.002 each ≈ 0.008 | ~40 transactions × ≤300k gas, with headroom |
| Demo deposits | **Stablecoin, not OKB**, e.g. 1 unit per pass × 3 passes. Mostly recoverable: payouts go between our own test wallets, and unpaid deposits return after warranty end plus grace | Token address still to be confirmed from an official source |

**Total in OKB:**
- **v2:** ≈ 0.002 + 0.013 + 0.0001 + 0.08 (site container) + 0.007 + 0.008 ≈ **0.11 OKB**. Add 0.082 per shop whose container is opened (≈ 0.19 OKB with one shop).
- **v1:** add ≈ 0.061 to either figure.

## Decisions (from you, 2026-12-06)

- **Wallet:** throwaway deployer `0x0a3284655Db134132C15ecd00776949295Dae08a`. Its key is only in `.env` (git-ignored, confirmed with `git check-ignore`).
- **Processor:** #180 for the one-gate test and for the warranty circuit. Ask before taping out the warranty circuit.
- **Warranty circuit:** v2, 18 gates, expiry checked by the contract.
- **TapeSend:** dropped. Dated entries come from contract events.

### Can the wallet afford the warranty v2 tapeout? (checked 2026-12-06 after the test)

| | OKB |
|---|---|
| 18 NAND × 0.00066 | 0.01188 |
| Tapeout fee | 0.0013 |
| Gas (measured mint 98.5k + tapeout 248k at 0.02 gwei) | ≈ 0.000008 |
| **Needed** | **≈ 0.013187** |
| Wallet balance | 0.013034 |
| **Short by** | **≈ 0.000153** |

The prices are read from the contracts, and the send script aborts if the fee or the NAND price has changed. Asking for a bit more than the shortfall leaves room for a small gas move: about **0.001 OKB** extra would be comfortable. Deploying the contract and the other steps need separate funds (see Remaining costs).

## Containers, DeWEB, TapeSend

- **Containers:** the container is an ERC-6551 account. `container.owner()` = `cpu.ownerOf(id)`, so the circuit NFT owner controls the container (step 1, re-confirmed). A contract can check that a shop wallet holds a container with `cpu.ownerOf(id) == shop`. Opening costs 0.08 OKB (see above).
- **DeWEB:** reading works (step 1). Publishing was simulated: `putFile` from a container holder succeeds, at 5.58M gas per 24 KB.
- **TapeSend:** dropped (see Decisions). Its X Layer implementation is the undocumented `0xf6b8…9261`, see Mismatches.

## Live circuits decoded with TAP-02

Run with `node scripts/tapeout/verify-live.ts 40 16`, pinned at one block, against `rpc.xlayer.tech`. The run sampled 40 processors (always including 0, 1, 344 and the newest) plus circuits #1–3 and the newest circuit of each. 22 of the processors had circuits.

- **80 circuits**, 1 to 2,355 gates, 0 to 240 inputs, covering old and new processors (up to #489). Every netlist decodes, and `circuitInfo` nState and gateCount match the decoded netlist.
- **1,018 comparisons, 0 mismatches.** Circuits with up to 4 inputs got a full truth table; larger ones got 16 random inputs. Each was compared with `eval`, or with `step` where the circuit has LATCH.
- **LATCH and REF:** 4 circuits (processor 1, #1, #2, #3, #99) use REF to `0xf044d395…349f#102`, which holds 2 bits of state. All 4 states × 4 circuits match `step` (16 of 16). Coverage is thin, since this is effectively **one** distinct LATCH/REF design. GadgetPass uses neither, so I did not hunt for more.
- The TAP-02 vectors (S5) also pass: `npm test`, 15 checks.

Conclusion: TAP-02's encoding, signal numbering, bit packing and NAND evaluation match the X Layer deployment for every combinational circuit tested.

## Stablecoin for deposits (checked 2026-12-06)

**Chosen: Circle-issued native USDC on X Layer, `0xB6CEceAB302E2E4948951eE7843FC24E92933061`.**

Official source: Circle's contract-address page, https://developers.circle.com/stablecoins/usdc-contract-addresses (X Layer mainnet row). The page says the X Layer entry is "Circle-issued native USDC" and that X Layer also has a separate bridged USDC.e that is not issued or backed by Circle. Launch announcement: https://circle.com/blog/now-available-native-usdc-cctp-on-x-layer. Circle's testnet entry (not used): `0xDec90b78111Ba2fc6FC6d84d8B9ec159A2d4b9B3`.

Checked on-chain (`scripts/tapeout/check-usdc.ts`, and the fork test): code present (1,798 bytes proxy), `symbol()` USDC, `decimals()` 6, FiatToken version 2, not paused, Circle masterMinter and blacklister.

Not chosen: bridged USDC.e (`0x74b7…6d22`, not Circle-issued) and USDT0 (the sources I found disagree, so I did not use it).

Risk to state openly: Circle can blacklist an address. A blacklisted owner would make `settle` revert, and a blacklisted shop would make `withdrawDeposit` revert. The contract has no way around that (and must not have an admin escape hatch). The token address is a constructor argument, fixed at deployment.

## Contract (section 9 step 3): built and tested locally, not deployed (2026-12-06)

`contracts/src/GadgetPass.sol`, Solidity 0.8.28, OpenZeppelin 5.1.0 (`SafeERC20`, `ReentrancyGuard`), forge-std 1.9.4. Compiled for the `paris` EVM so it avoids PUSH0. Runtime size 12.7 kB. No owner, no admin, no proxy, no upgrade path.

Design points that are not obvious from the spec:

- **Processor by address, not by number.** Each pass stores `processor` and `circuitId`. `eval` is a `staticcall` on that address with a 3,000,000 gas cap. The factory is never consulted. At `createPass` the contract checks that the address has code and that `circuitInfo(id)` reports 7 inputs, 4 outputs, 0 state elements.
- **Untrusted processor output.** The output byte must be below 16, `covered` must equal "code is 0", and the code must be one the circuit can return. Anything else reverts, so a bad processor can only leave a claim unassessed, and the unassessed path still returns the deposit to the shop after the end of warranty plus grace. A reverting or gas-burning processor therefore cannot trap a deposit. The buyer is shown the processor and circuit ID in the terms before accepting, so a shop pointing at a wrong circuit is visible; the contract does not check which netlist it is.
- **Days and eligibility.** `days = min(255, (filedAt - startedAt) / 1 day)`; eligible iff `days <= warrantyDays`. Fixed at filing. An expired claim is ruled at once with code 4 and the circuit is not called. Warranty length is limited to 1..254 days (so "255 behaves as 254" never arises). A warranty of N days therefore covers claims filed on day 0 through day N: `coverageEnd = startedAt + (N + 1) days`. The shop sees this in the terms.
- **Windows.** Primary may assess from filing until `filedAt + 2 × response`; the backup only after `filedAt + response`. After `2 × response` anyone can call `markUnassessed`. Repair confirmation is allowed up to and including `repairDeadline`; `settle` only after it. Grace after the coverage window is 30 days (constant).
- **Unassessed** (changed on purpose, deviates from `GadgetPass.md` line 61): after `2 × response`, `markUnassessed` closes the claim and the pass and pays the deposit to the owner. It never calls the circuit and is `nonReentrant`; the token transfer is last. A repairer who reports in time still decides through the circuit. The earlier version returned the pass to Active and the deposit to the shop after `coverageEnd + grace`, which left the buyer unpaid when repairers stayed silent.
- **Extra function not in the spec list:** `cancelPending`, so a shop that funded a pass the buyer never accepted gets its own deposit back. Also `markUnassessed` (the spec says "mark the claim unassessed" without naming who).
- **Resale.** Offer only while Active. Filing a claim clears any open offer. Accepting needs Active state, so a transfer cannot land during a claim.
- **Shop score** comes from events only: `PassActivated` (sold), `ClaimFiled`, `ClaimRuled` (covered or not, with the code), `RepairConfirmed`, `ClaimPaidOut`, `ClaimUnassessed`.
- **Privacy.** Only addresses, hashes and small numbers are stored. Serial = commitment `bytes32`, photos/notes = hashes.
- **Reason codes.** One table, `circuit/reason-codes-v2.json`. `ReasonCodes` in the contract, `V2_CODES` in `circuit/src/exclusions.ts` and the Solidity tests are each checked against it.

Known limits (also for the submission text): a repairer who colludes with the shop can attest a repair that did not happen, or the primary repairer can stay silent; the owner can file claims after expiry (recorded as "expired", visible in the shop's counts); a Circle blacklist can freeze a payout or a withdrawal; the contract cannot tell whether the circuit stored in a pass is the intended warranty circuit, only that it has the right shape.

### Tests
- `forge test` (local, `MockProcessor` runs the real 18-gate netlist): 66 tests pass. Covers each state transition, unauthorised callers for every function, boundaries (day 90 last second covered / day 91 first second expired, day 255 saturation, backup turn at `response` and `response + 1`, window end at `2 × response`, repair deadline equal vs +1, settle equal vs +1, grace −1 vs exact), double settle, double withdraw, transfer during each open-claim state, reentrancy through a hostile token on `settle` and `withdrawDeposit`, a token that returns `false`, a rogue processor (bad bytes, revert, gas bomb), all 128 circuit inputs through the contract, and fuzzing of eligibility against the reference and of deposit accounting.
- `FOUNDRY_PROFILE=fork forge test` (read-only fork of X Layer, EVM `cancun` because the real processor's bytecode needs newer opcodes than `paris`): 8 tests pass. Reads processor #180 circuit #26, checks the on-chain netlist equals ours and `circuitInfo` is 7/4/0/18, all 128 `eval` results equal the reference, all 128 inputs through `GadgetPass` with the real circuit and real USDC, a paid-out claim in real USDC, a not-covered then withdraw path, expired-at-filing, and rejection of a non-processor address and a wrong-shape circuit. `submitFinding` including the real `eval` used about 92,000 gas.
- `npm test`: 35 TypeScript tests pass, including the reason-code table check; `tsc --noEmit` is clean.

## Web app (landing page and app screens), built locally 2026-12-06

`web/`: Vite. The landing page (`index.html`) is plain static HTML plus about 3 kB of script, so it reads correctly with JavaScript off. The app screens (`/verify`, `/shop`) are a small React app (`app.html`) using the same `src/styles.css`. Design tokens and the shared motion settings (`--ease`, `--dur-*`, `--stagger`) are at the top of `src/styles.css`. `vercel.json` sets the rewrites. Images are WebP copies in `web/src/assets/img`; the originals in `ui/` are untouched. The hero photo is a copy with its pale background keyed out to transparency. The verify and shop screens are shells with no network connection.
