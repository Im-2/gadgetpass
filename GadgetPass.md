# GadgetPass: build spec

**Pitch:** GadgetPass gives every used gadget a warranty and history that the seller can't rewrite.

This is the brief for Claude Code. Read all of it before writing code.

## 0. How to work

1. Do section 9, step 1 (verify TapeOut) before building any feature.
2. Do not guess TapeOut addresses, ABIs, netlist formats or limits. Take them from official TapeOut, TapeKit and X Layer sources, and record each source in `docs/tapeout-notes.md`.
3. If something in this spec is impossible on TapeOut as it really works, stop and tell me, with options.
4. Never fake an integration, a transaction, a user or a dealer. If something is mocked, label it in the UI and README.
5. Never commit private keys. Ask me before any mainnet transaction that costs money.

## 1. Problem

A buyer pays for a used phone, laptop or tablet with a "3 months warranty". When it fails, the seller can say the fault isn't covered, the buyer caused it, or the phone was never sold by that shop. The seller holds the record and the money.

## 2. Users

| User | Needs |
|---|---|
| Shop (pays) | A warranty buyers trust, with little setup work |
| Buyer | Proof of terms and condition, and a fair claim |
| Repairer | A simple way to submit a finding |
| Next buyer | The gadget's history and remaining warranty |

## 3. Scope

In: shop setup, gadget registration, condition check, locked warranty rule, claim, repairer finding, circuit ruling, deposit payout, resale transfer, shop score, public record page.

Version 1 gadget types: phone, laptop, tablet. Others (watches, consoles and so on) come later.

Out: stolen-device registry, marketplace, token, fiat payments, automatic fault detection, native mobile app.

## 4. Flows

### 4.1 Register and sell
1. Shop picks the gadget type, then enters brand, model, storage, serial number or IMEI, price, warranty length and deposit amount.
2. Shop records the condition using the checklist for that type, plus notes and photos:
   - All types: screen, body, battery health, cameras, speakers, mic, ports, buttons, biometrics.
   - Phone: network and SIM, charging port.
   - Laptop: keyboard, trackpad, hinges, charger, RAM and storage as sold.
   - Tablet: touch response, stylus support, cellular if fitted.
   Items a device doesn't have are marked "not applicable".
3. Shop names a primary and a backup repairer.
4. Buyer scans a QR code, reviews terms, condition, deposit and repairers, then signs to accept.
5. Shop locks the deposit. The pass becomes active only when both the acceptance and the deposit are on-chain. The warranty starts then.

### 4.2 Claim
1. Owner files a claim: fault type, description, photos.
2. Eligibility is fixed by the filing time, not the assessment time.
3. A named repairer signs a finding: fault type, liquid damage, new physical damage, opened elsewhere, fault already listed at sale.
4. The contract runs the warranty circuit on those facts and stores the result and reason.
5. Not covered: the claim closes.
6. Covered: the shop has an agreed period to repair. The repair counts as done when the owner confirms it or a named repairer attests it.
7. Not done by the deadline: anyone can call `settle`, and the deposit goes to the owner.

### 4.3 When people don't respond
- Primary repairer silent past the response period: the backup may assess.
- Both silent: mark the claim "unassessed". The deposit stays locked until warranty end plus a grace period, then returns to the shop. Show this rule to the buyer before acceptance.
- No claim open after warranty end plus grace: the shop can withdraw the deposit.

### 4.4 Resale
1. Owner starts a transfer; the new owner accepts.
2. History, remaining warranty and deposit rights move to the new owner. The warranty does not restart.
3. Transfer is blocked while a claim is open.

### 4.5 Shop score
Show raw counts computed from contract events: gadgets sold, claims filed, covered, repaired on time, paid from deposit, not covered, unassessed. No star rating or invented trust score.

## 5. Warranty circuit

The ruling is made in two steps. The contract checks expiry. The circuit decides only the exclusions. Gate count is what tape-out costs, and moving the date arithmetic out of the circuit cut it from 110 NAND gates to 18 with identical rulings (`docs/tapeout-notes.md`).

**Step 1, the contract checks expiry.** It computes `days = min(255, whole days from warranty start to the claim's filing time)` from block time (the repairer cannot supply it) and `limit = min(warranty length in days, 254)`. If `days > limit` the ruling is "Not covered: expired" and the circuit is not called. Day `limit` is covered; day `limit + 1` is not. Because days are clamped to 255 and the length is capped at 254, day 255 is always expired.

**Step 2, the circuit decides the exclusions.** Combinational, no LATCH, NAND records only, TAP-02 packing (bit *i* is bit *i* mod 8 of byte *i* / 8, least significant bit first). Version 2 has 7 inputs in one byte:

| Input | Bits | Position in the input byte |
|---|---|---|
| fault type: screen 0, battery 1, board 2, camera 3, audio 4, port 5, input (keyboard, trackpad, touch) 6, other 7 | 3 | bits 0 to 2 |
| liquid damage | 1 | bit 3 |
| new physical damage | 1 | bit 4 |
| opened elsewhere | 1 | bit 5 |
| fault listed at sale | 1 | bit 6 |

The circuit has 4 outputs in one byte: `covered` in bit 0 and a 3-bit `reason` code in bits 1 to 3. Version 2 reason codes:

| Code | Reason | Made by |
|---|---|---|
| 0 | Covered | circuit |
| 1 | Not covered: opened elsewhere | circuit |
| 2 | Not covered: fault type not covered | circuit |
| 3 | Not covered: liquid damage | circuit |
| 4 | Not covered: expired | contract (the circuit never returns 4) |
| 6 | Not covered: new physical damage | circuit |
| 7 | Not covered: fault listed at sale (pre-existing) | circuit |

The codes were chosen to minimise gates, so they differ from the order in which reasons are tried. The contract and the app translate them with a lookup table. Code 5 is unused. A code the table does not list is an error, not a ruling.

- When several exclusions apply, the priority is: expired (contract), pre-existing, liquid, physical, opened, type.
- Version 2 covers every type except "other". The same circuit serves all gadget types; "board" means mainboard or logic board.
- What this gives up: expiry is decided by contract code, not by the published circuit. That code is public and has no admin path, but the circuit rules only on claims filed in time. The contract must be the only caller that applies the expiry step, and its tests must cover day `limit`, `limit + 1` and 255.
- Write a TypeScript reference function first (`circuit/src/warranty.ts`, written from this section, with all 23 original input bits). Build the netlist, then test: (1) the circuit against the reference on all 2^7 circuit inputs; (2) the contract's expiry step plus the circuit against the reference on all 2^23 combinations of the full fact set; (3) the circuit against on-chain `eval` on all 128 inputs after tape-out; (4) the contract's rulings against the reference on boundary and sampled cases.
- Each terms version is a new circuit ID. Every pass stores the processor address and circuit ID used at sale, and they never change. The contract reads the circuit's `eval` on that stored processor directly and never resolves it through the factory.
- Version 1 (kept for comparison only): the same rule with expiry inside the circuit, 23 inputs, 110 gates. Not used.

**Version 2 is taped out on X Layer mainnet (chain 196), 2026-12-06:**

| | |
|---|---|
| Processor | #180, `0x7335a50819d44402e3D5E00239bBB80A13E7308F` |
| Circuit ID | **26** (name `26.2.180.tape`) |
| Netlist | 126 bytes, 18 NAND gates, 7 inputs, 4 outputs, SHA-256 `18fe9e6f8d88a1e7bc2725e1c8edf887d0748ab6d377f500310507d8bfca4b2b` |
| Buy 18 NAND | [`0x7746db4d0d31684c844d81cb38767f6fe41c3e2bb5690d99a45d0c04b30cf5b5`](https://www.oklink.com/x-layer/tx/0x7746db4d0d31684c844d81cb38767f6fe41c3e2bb5690d99a45d0c04b30cf5b5), block 77,811,704 |
| Tape out | [`0xb3c8c9107f8b6db35fe1f0d71d22ae698b66953fa77f90dcd093522890f952e9`](https://www.oklink.com/x-layer/tx/0xb3c8c9107f8b6db35fe1f0d71d22ae698b66953fa77f90dcd093522890f952e9), block 77,811,715 |
| Cost | 0.013187 OKB (0.01188 transistors + 0.0013 fee + about 0.000007 gas) |
| Owner | the throwaway test wallet `0x0a3284655Db134132C15ecd00776949295Dae08a`. **The wallet that owns this circuit owns its container. Before a real launch, move the circuit NFT to a wallet the team controls.** |
| Check | on-chain `eval` matched the reference on all 128 inputs, 0 mismatches. The on-chain netlist equals ours byte for byte |

An earlier one-gate test circuit (#25 on the same processor) is not part of the product.

## 6. Contract

One Solidity contract on X Layer (use Foundry).

- Pass states: Pending, Active, ClaimOpen, Closed.
- Claim states: Filed, Covered, NotCovered, Repaired, PaidOut, Unassessed.
- Functions: create pass, accept, fund, file claim, submit finding, confirm repair, attest repair, settle, offer transfer, accept transfer, withdraw deposit.
- Deposit in a stablecoin ERC-20; confirm the token address from an official source.
- The contract computes days from block time. The repairer cannot supply it.
- No admin function can edit a pass, change a ruling or take a deposit.
- Use reentrancy protection and safe token transfers.
- Test every state transition, unauthorised caller, deadline boundary, double settle and transfer during a claim.

### Status: built and tested locally, not deployed (2026-12-06)

`contracts/src/GadgetPass.sol` (Foundry, Solidity 0.8.28, no owner or upgrade path). Each pass stores the processor address and circuit ID and the contract calls `eval` on that address directly. Deposit token: Circle native USDC `0xB6CEceAB302E2E4948951eE7843FC24E92933061` (source: https://developers.circle.com/stablecoins/usdc-contract-addresses). Reason codes come from the one table `circuit/reason-codes-v2.json`. 66 local tests and 8 mainnet-fork tests pass, including all 128 inputs through the contract against the real circuit #26 on processor #180. Design details, limits and test list: `docs/tapeout-notes.md`, section "Contract". Additions to the function list: `cancelPending` and `markUnassessed`. A warranty of N days (1 to 254) covers claims filed on day 0 to day N.

## 7. TapeOut integration

| Feature | Use | Priority |
|---|---|---|
| Circuit | Decides every claim | Must |
| Circuit container | Shop identity | Must |
| DeWEB | Public record page | Must |
| TapeKit | Open and verify the DeWEB page | Must |
| TapeSend | Dated sale, claim and repair entries | Should, after the verification step |

Confirm how a contract or user links a container to a shop wallet, and check that link on-chain. Money and rulings must not depend on TapeSend delivery.

## 8. App

- TypeScript, React, viem. Host the web app on Vercel; do not use Render.
- Gadget types and their checklists live in one config file, so adding a type needs no contract change.
- Screens: shop dashboard, new sale, buyer acceptance, public pass page (QR target), file claim, repairer finding, transfer, shop score.
- Mobile first. Plain words: "Covered" or "Not covered", then the reason.
- Viewing needs no wallet. Actions need one; prefer a simple sign-in. Add gas sponsorship only if it is verified to work on X Layer.
- Show what is verified on-chain and what is simply a person's statement.

**Privacy:** no names, telephone numbers, full serial numbers or full IMEIs on-chain or on public pages. Show the last four digits. Commit to the serial or IMEI with a random per-device secret, so the hash can't be brute-forced. Store only photo hashes on-chain, strip photo metadata, and warn users not to photograph personal data.

## 9. Build order

1. **Verify TapeOut:** read an existing circuit on X Layer, tape out a trivial one (testnet if supported; otherwise ask me), call `eval` from a contract, then check containers, DeWEB publishing and TapeSend. Report what works.
2. Warranty reference function, netlist and tests.
3. Contract and tests.
4. Sale, acceptance and public pass page.
5. Claim, ruling and payout.
6. Resale and shop score.
7. DeWEB page and TapeSend entries.
8. End-to-end test with separate shop, buyer, repairer and second-buyer wallets.
9. README and submission material.

## 10. Done means

- The sale flow works for a phone, a laptop and a tablet.
- A real sale, claim, ruling and deposit payout happen on-chain.
- A second claim case shows "Not covered" with the correct reason.
- A gadget is transferred and keeps its history.
- A stranger can scan the QR code and understand the page.
- The README lists addresses, circuit ID, transactions, setup steps and limitations.

## 11. Submission material

- Product, target users, how to reach them, revenue model, why they pay and keep using it.
- Access link, processor contract address, circuit ID and the TapeOut features used.
- Demo video of three minutes or less: follow one gadget through sale, QR scan, fault, shop refusal, circuit ruling, payout, resale.

**Revenue model (a hypothesis):** a small fee per registered gadget, paid by the shop; checking is free. Reach dealers directly, starting with a few used-gadget shops. Don't claim traction or dealer interest we don't have.

**Why TapeOut:** each terms version is a published rule with no edit function that anyone can run, tied to the shop's on-chain identity and records.

## 12. Limitations to state openly

- The chain can't check whether a fault or photo is real; repairers can be wrong or collude.
- The buyer should understand who the repairers are before accepting.
- A record can't prevent an serial number or hardware swap.
- The contract can pay a deposit but can't force a repair.
- Not audited. This is not a legal warranty or insurance product.
