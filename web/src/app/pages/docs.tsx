import { COVERED_FAULTS, EXCLUSIONS } from '../../terms/terms.ts';
import { CONFIG, LIVE } from '../../config.ts';
import { Prose, type Section } from './prose.tsx';

const PROCESSOR = '0x7335a50819d44402e3D5E00239bBB80A13E7308F';
const USDC = '0xB6CEceAB302E2E4948951eE7843FC24E92933061';

/** The rulings the rule can give, in the order it checks them. Codes are the ones in circuit/reason-codes-v2.json. */
const RULINGS: { code: number; verdict: string; reason: string; when: string }[] = [
  { code: 4, verdict: 'Not covered', reason: 'Warranty expired when the claim was filed', when: 'The claim was filed after the last day of the warranty. The contract decides this from the block time, before the rule is run.' },
  { code: 7, verdict: 'Not covered', reason: 'Fault already listed at sale', when: 'The repairer reports that the fault was already on the list the buyer accepted.' },
  { code: 3, verdict: 'Not covered', reason: 'Liquid damage', when: 'The repairer reports liquid damage.' },
  { code: 6, verdict: 'Not covered', reason: 'New physical damage', when: 'The repairer reports new physical damage such as a drop, a crack or a bend.' },
  { code: 1, verdict: 'Not covered', reason: 'Opened or repaired elsewhere', when: 'The repairer reports the gadget was opened or repaired somewhere else.' },
  { code: 2, verdict: 'Not covered', reason: 'Fault type not covered', when: 'The fault is of the type "other", which the warranty does not cover.' },
  { code: 0, verdict: 'Covered', reason: 'Covered', when: 'None of the above applies.' },
];

const sections: Section[] = [
  {
    id: 'what',
    title: 'What GadgetPass is',
    body: (
      <>
        <p>GadgetPass lets a shop that sells used gadgets give each one a warranty that the buyer can check for themselves. The shop sets the terms and puts down a deposit. If a named repairer later finds a covered fault and the shop does not get it fixed in time, the deposit is paid to the buyer.</p>
        <p>The terms are written down before the sale, the deposit is held by a contract and not by the shop, and the Covered or Not covered ruling is worked out by a fixed published rule. Nobody, the shop included, can change the rule or overrule it afterwards.</p>
        <p>The contract and the rule run on X Layer. The pages you are reading are only a way to use them.</p>
      </>
    ),
  },
  {
    id: 'shops',
    title: 'For shops',
    body: (
      <>
        <p>To register a gadget, open the app, choose Shop and connect your wallet. Then:</p>
        <ol>
          <li>Describe the gadget: type, brand, model, storage, serial number or IMEI, price and its condition. List any faults that are already there.</li>
          <li>Choose the warranty length (1 to 254 days), the deposit in USDC, how long the repairer has to respond (1 to 30 days) and how long you have to repair a covered fault (1 to 30 days).</li>
          <li>Name two repairers by wallet: a first choice and a back-up. They must be different wallets from yours and from the buyer's.</li>
          <li>Create the pass. The app asks your wallet to approve the USDC, record the pass and put the deposit in the contract.</li>
          <li>Show or send the QR code. It opens the pass page, where the buyer reads the terms and accepts.</li>
        </ol>
        <p>The deposit is held by the contract and shows as backing the warranty. The warranty starts only when the buyer has accepted <em>and</em> the deposit is in. If the buyer has not accepted yet, you can cancel the pass and take your deposit back.</p>
        <p>If you keep your promise, you can take the deposit back 30 days after the warranty ends. If a claim is ruled Covered and the repair is not confirmed before its deadline, anyone can trigger the payout and the deposit goes to the buyer.</p>
        <p>The full serial number is not stored anywhere. The contract holds a fingerprint made from the serial number and a random secret, and the terms show only its last four characters. The app keeps the secret in this browser and does not show it to you. <b>No screen uses it yet</b>, so for now there is no way to prove that a serial number matches the fingerprint. If the browser data is cleared the secret is gone for good. Nothing else depends on it: the pass, claims and payouts work without it.</p>
      </>
    ),
  },
  {
    id: 'buyers',
    title: 'For buyers',
    body: (
      <>
        <ol>
          <li><b>Scan.</b> Scan the QR code on the gadget or the shop's screen. It opens the pass page. No wallet is needed to read it.</li>
          <li><b>Read.</b> Check what is covered and what is not, how long it lasts, the deposit, the faults already listed, and who the two repairers are. Check that you are happy with those repairers: they decide what counts as a fault.</li>
          <li><b>Accept.</b> If you agree, connect your wallet and accept. You do not pay anything into the deposit. Accepting records your wallet as the owner.</li>
          <li><b>Keep the PDF.</b> After accepting you can download a signed agreement as a PDF. Keep it with the receipt. It lets anyone check later that the terms are the ones that were accepted.</li>
        </ol>
        <p><b>If something goes wrong.</b> Open the pass page, connect your wallet and use <b>Report a fault</b>. It only works while the warranty is running and no other claim is open. The page then shows who has to answer and by when. A ruling of Covered gives the shop a set time to repair the gadget; if the repair is not confirmed by then, anyone can send the payment and the deposit goes to the owner. A ruling of Not covered closes the claim and says why.</p>
        <p><b>If nobody answers.</b> After twice the response time, anyone can mark the claim unassessed. <b>The deposit is then paid to the buyer</b>, and the claim and the pass close. This only happens if neither repairer reported in time. If a repairer reports in time, the published rule decides, and a Not covered ruling pays nothing. Shops should name repairers who will answer.</p>
        <p><b>Selling the gadget on.</b> The owner can hand the pass to a new owner. The remaining warranty goes with it. The new owner sees the claims history and the earlier owners before accepting, and gets their own signed agreement copy that names the hand-over.</p>
        <p>Use the same pass link or QR to come back to the page. The app also remembers the links of passes you accepted on that browser, but only on that browser. The PDF is your copy.</p>
      </>
    ),
  },
  {
    id: 'repairers',
    title: 'For repairers',
    body: (
      <>
        <p>A shop names you by wallet. You do not need to do anything until a buyer files a claim. Then you inspect the gadget and report five things:</p>
        <ul>
          <li>the type of fault you find;</li>
          <li>whether there is liquid damage;</li>
          <li>whether there is new physical damage;</li>
          <li>whether the gadget was opened or repaired somewhere else;</li>
          <li>whether the fault was already on the list the buyer accepted at sale.</li>
        </ul>
        <p>The first-choice repairer can report at any time during the response period. The back-up can report once that period is over, and both have until twice the response period has passed. If neither reports, anyone can mark the claim unassessed, which pays the buyer. Your report is signed by your wallet and the rule answers right away.</p>
        <p>Once a claim is Covered, you or the buyer can confirm the repair is done before the repair deadline.</p>
        <p>In the app, open Repairer. Passes with a claim waiting for you are marked <b>Needs you</b>. Open one and answer five plain questions. To see the faults the shop listed at the sale, open the pass with its link (the QR code); otherwise the form asks you to paste the link. Your answers are sent from your wallet, and anyone can later see them next to the ruling, with a button to run the rule again on the same answers and check the result.</p>
      </>
    ),
  },
  {
    id: 'ruling',
    title: 'How the Covered or Not covered ruling works',
    body: (
      <>
        <p>The ruling is made by a small fixed rule that runs on chain. The repairer's report goes in, and a verdict and a reason come out. It takes the first line below that applies, in this order, so the reason shown is always the first one that fits.</p>
        <div className="prose__table" role="region" aria-label="Rulings" tabIndex={0}>
          <table>
            <thead><tr><th scope="col">Order</th><th scope="col">Ruling</th><th scope="col">Reason</th><th scope="col">When it applies</th><th scope="col">Code</th></tr></thead>
            <tbody>
              {RULINGS.map((r, i) => (
                <tr key={r.code}><td>{i + 1}</td><td>{r.verdict}</td><td>{r.reason}</td><td>{r.when}</td><td>{r.code}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
        <h3>Fault types that are covered</h3>
        <ul>{COVERED_FAULTS.map((f) => <li key={f}>{f}</li>)}</ul>
        <h3>What is not covered</h3>
        <ul>{EXCLUSIONS.map((f) => <li key={f}>{f}</li>)}</ul>
        <p>The rule is the same for every gadget. It is published as a circuit, and the code numbers above are the ones the contract records. It cannot be edited. A different rule would be a new circuit with a new ID, and passes already sold keep the rule they were sold with.</p>
        <p>If a claim is filed after the warranty has ended, the contract rules it Not covered (code 4) on the spot, and no repairer is involved.</p>
      </>
    ),
  },
  {
    id: 'verify',
    title: 'How to verify an agreement',
    body: (
      <>
        <p>Open the app and choose Check a pass. There are two ways:</p>
        <ul>
          <li><b>Look up a pass.</b> Enter a pass number. The page reads the chain and shows the pass's status, warranty length, deposit and terms fingerprint. If you also paste the fingerprint printed in the agreement, it tells you whether it is the same as the one recorded for that pass. (The link in the agreement fills both in.) It does not read the terms in a pass link; the pass page itself does that, and warns you and switches Accept off if they differ from the record.</li>
          <li><b>Check an agreement PDF.</b> Choose the PDF file. The page rebuilds what the agreement should say from the terms stored inside the file and from the chain, and compares it with the text of the file. It also checks that the acceptance transaction is for this pass. If anything was changed, it says so.</li>
        </ul>
        <p>Both checks run in your browser. The PDF is not uploaded anywhere. The check needs the app to be connected to the network, which it is not yet on this public copy (see Limits).</p>
      </>
    ),
  },
  {
    id: 'record',
    title: 'What the chain records and what stays off it',
    body: (
      <>
        <div className="prose__cols">
          <div>
            <h3>On the chain, public for ever</h3>
            <ul>
              <li>Wallet addresses of the shop, buyer and both repairers.</li>
              <li>The deposit amount, the warranty length, the response and repair periods.</li>
              <li>The state of the pass and its dates.</li>
              <li>Fingerprints: of the serial number plus a secret, of the full terms, of a claim description and photos, and of a repairer's report.</li>
              <li>A claim's fault type, and the ruling with its reason code.</li>
              <li>The repairer's five answers, and every owner of the pass if it is handed on.</li>
              <li>Money moving in and out of the deposit.</li>
            </ul>
          </div>
          <div>
            <h3>Never on the chain</h3>
            <ul>
              <li>The shop name, notes and the price.</li>
              <li>The serial number (only a fingerprint) and the secret.</li>
              <li>Names, phone numbers and addresses.</li>
              <li>Photos (only fingerprints of them).</li>
            </ul>
            <p>The readable terms live in the pass link and in the PDF. The chain holds a fingerprint of them, so anyone can check a copy of the terms is genuine without the chain holding the terms.</p>
          </div>
        </div>
      </>
    ),
  },
  {
    id: 'addresses',
    title: 'Addresses',
    body: (
      <>
        <div className="prose__table" role="region" aria-label="Addresses" tabIndex={0}>
          <table>
            <tbody>
              <tr><th scope="row">Network</th><td>X Layer (chain ID 196)</td></tr>
              <tr><th scope="row">TapeOut processor</th><td><code>{PROCESSOR}</code></td></tr>
              <tr><th scope="row">Warranty rule (circuit ID)</th><td>26</td></tr>
              <tr><th scope="row">USDC used for deposits</th><td><code>{USDC}</code></td></tr>
              {LIVE && CONFIG.ready ? <tr><th scope="row">GadgetPass contract</th><td><code>{CONFIG.contract}</code> (deployed in block {CONFIG.deployBlock})</td></tr> : <tr><th scope="row">GadgetPass contract</th><td><b>Not yet deployed.</b> No mainnet address exists.</td></tr>}
              {LIVE && CONFIG.ready && CONFIG.deployTx ? <tr><th scope="row">Deployment transaction</th><td><code>{CONFIG.deployTx}</code></td></tr> : null}
              {LIVE ? <tr><th scope="row">This site's on-chain name</th><td><code>26.2.180.tape</code> (TapeKit gateway: 26-2-180.tapekit.org)</td></tr> : null}
            </tbody>
          </table>
        </div>
        {LIVE ? <p>The contract is deployed on X Layer and cannot be changed or upgraded: there is no owner and no admin. It has not been audited. It holds real USDC whenever a shop sets a deposit aside, so use small amounts.</p> : <p>The processor and the circuit are on X Layer today. The GadgetPass contract has only been run on a private test copy of the network on a computer, so nothing on this site holds or moves real money.</p>}
      </>
    ),
  },
  {
    id: 'cant',
    title: 'What GadgetPass cannot do',
    body: (
      <ul>
        <li>It is <b>not a legal warranty and not insurance.</b> It is a deposit with published rules. What your local consumer law gives you is not changed by it.</li>
        <li>It <b>cannot tell whether a fault is real.</b> The rule only works from what a repairer reports. A repairer can be wrong, and two repairers who work together with the shop or the buyer could report falsely.</li>
        <li>It cannot confirm a photo is genuine or that the gadget in your hand is the one on the pass. A serial number or part swap cannot be prevented.</li>
        <li>It can pay a deposit, but <b>it cannot force a repair.</b></li>
        <li><b>Silence pays the buyer.</b> If no repairer responds in time, the buyer is paid without any ruling. A buyer cannot make that happen alone, because a repairer who reports in time decides the claim. But if both named repairers stay silent, a claim can be paid without a real fault. This is why a shop must choose repairers who will answer.</li>
        <li>The contract has <b>not been audited.</b></li>
      </ul>
    ),
  },
  {
    id: 'limits',
    title: 'Limits and known gaps',
    body: (
      <ul>
        {LIVE ? <li><b>The contract is live on X Layer but has barely been used.</b> It is not audited and cannot be changed once deployed, so a bug cannot be fixed at the same address. Use small amounts.</li> : <li><b>The app is not live yet.</b> The contract is not deployed to mainnet, so on this public copy the app pages only explain this. The full flow has only been run on a private test copy of the network.</li>}
        <li>{LIVE ? 'The screens for claims, findings, repairs, payouts, no-response and resale have been run end to end on a private test copy of the network, with simulated wallets and a fast-forwarded clock, and the contract has been run through the same flows on a copy of the real network. They have not yet been used with real wallets and real money.' : 'The screens for claims, findings, repairs, payouts, no-response and resale are built and have been run end to end only on a private test copy of the network, with simulated wallets and a fast-forwarded clock. They have not been used with real wallets or on the main network.'}</li>
        <li>The public X Layer nodes answer event queries for at most 100 blocks at a time, so the app does not scan the chain's history. Counts and lists come from the contract's current state. A payment record (its transaction) is searched for only in the first few minutes after it is due, so it may not be shown for an older payout; the payment itself always is. If a pass has been handed over more than once, only the latest hand-over is looked up, and only on the device that accepted it or soon after it happened.</li>
        <li>If neither repairer responds, the buyer is paid the deposit and the pass closes. This is a change from the first written plan, which sent the deposit back to the shop. {LIVE ? 'The deployed contract works this way.' : 'It is only on the private test copy so far.'}</li>
        <li>A repairer sees the faults listed at the sale only if they have the pass link. A claim's written description stays on the owner's device, so the owner has to show or tell the repairer.</li>
        <li>Photos are not uploaded, so a buyer cannot see them. Only their fingerprints are kept.</li>
        <li>The serial-number fingerprint cannot be checked yet, and the secret it needs is kept only in the shop's browser and is not shown or backed up.</li>
        <li>The pass link carries the terms. If the link is lost and the PDF is lost, the terms cannot be shown again. The chain holds only the fingerprint.</li>
        <li>Only browser wallets that announce themselves are supported, and phone deep links to MetaMask and OKX Wallet are untested. WalletConnect is not added.</li>
        <li>The wallet connection has been tested with simulated wallets only, not with a real wallet extension or phone app.</li>
        <li>The site has not been reviewed by anyone outside the project.</li>
      </ul>
    ),
  },
];

export function Docs() {
  return (
    <Prose
      eyebrow="Docs"
      title="How GadgetPass works"
      lead={<p>Plain words, written from what the app and the contract actually do today. Where something is not built or not live, it says so.</p>}
      sections={sections}
    />
  );
}
