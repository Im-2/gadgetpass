import { Prose, type Section } from './prose.tsx';

const sections: Section[] = [
  {
    id: 'short',
    title: 'The short version',
    body: (
      <ul>
        <li>There are no accounts, no sign-up and no GadgetPass server. Nobody at GadgetPass receives what you type.</li>
        <li>There are no analytics, no advertising, no cookies and no third-party scripts or fonts on these pages.</li>
        <li>Your wallet address is public on the chain, and what the chain records cannot be deleted.</li>
        <li>Names, phone numbers, full serial numbers and photos are never put on the chain.</li>
      </ul>
    ),
  },
  {
    id: 'collected',
    title: 'What is collected, and where it goes',
    body: (
      <>
        <p>GadgetPass collects nothing itself. The pages run entirely in your browser. What you type into the forms stays in your browser until you choose to record a pass, and then only the items listed below go anywhere.</p>
        <p>When you connect a wallet the page asks it for your wallet address and the network it is on. It does not ask for, see or store a private key or a seed phrase, and it never will. Do not type one into any page of this site.</p>
        <p>When you read or record a pass, the page talks to the X Layer network through a public node. In the version being prepared for launch that is <code>rpc.xlayer.tech</code>. That node's operator can see your internet address and which pass numbers or wallet addresses you ask about, like any web server. On this public copy no network is set up, so the app makes no such requests at all.</p>
        <p>The pages themselves come from a web host, and a host can keep ordinary request logs (your internet address and the time). That is the host's, not GadgetPass's. The copy at gadgetpass.vercel.app is hosted by Vercel. A copy on DeWEB would be served from its own storage.</p>
      </>
    ),
  },
  {
    id: 'public',
    title: 'What is public on the chain',
    body: (
      <>
        <p>When a shop records a pass and a buyer accepts it, these are written to X Layer and can be read by anyone, for ever:</p>
        <ul>
          <li>the wallet addresses of the shop, the buyer and the two repairers;</li>
          <li>the deposit amount, the warranty length and the response and repair periods;</li>
          <li>the state of the pass, its dates and any payout;</li>
          <li>fingerprints (hashes) of the serial number plus a secret, of the full terms, and of a claim's description, photos and the repairer's report;</li>
          <li>the type of fault claimed, and the ruling with its reason code.</li>
        </ul>
        <p>A wallet address is not a name, but it can often be linked to a person, and every pass it was used on is visible. Use a wallet you are comfortable having linked to your purchase.</p>
        <p>The chain cannot be edited or erased by anyone, GadgetPass included. We cannot remove a record on request.</p>
      </>
    ),
  },
  {
    id: 'never',
    title: 'What is never put on the chain',
    body: (
      <>
        <ul>
          <li>Names, phone numbers, email and postal addresses. The app has no field for them.</li>
          <li>The full serial number or IMEI. Only a fingerprint made from it and a secret is recorded, and only its last four characters appear in the terms.</li>
          <li>Photos. They are fingerprinted in your browser and the files are not uploaded anywhere.</li>
          <li>The price, the shop's name, the notes and the repairers' names. These are in the terms, which sit outside the chain (see the next section). The chain holds only a fingerprint of the terms.</li>
        </ul>
        <p>The shop name, the notes and the repairer labels are free text. The app cannot stop a person typing a name or a phone number into them. If someone does, it ends up in the pass link and the PDF, not on the chain. The shop form says not to.</p>
      </>
    ),
  },
  {
    id: 'qr',
    title: 'What the QR code and pass link carry',
    body: (
      <>
        <p>The QR code is a link to the app. After the <code>#</code> it carries the pass number and the full terms of the pass, compressed. They are readable by anyone who has the link. They are <b>not encrypted</b>.</p>
        <p>The terms include: the shop's trading name if given; the gadget type, brand, model and storage; the last four characters of the serial number; the price; the condition checklist, listed faults and notes; fingerprints of up to three photos; the repairers' labels; and the wallet addresses of the shop and the repairers.</p>
        <p>Because the terms sit after the <code>#</code>, a web host does not receive them when the link is opened. They are read by the page in your browser. They are also visible to anyone you send the link to, and to anything that reads your clipboard or message history. Treat the link as you would the paper agreement.</p>
        <p>The PDF agreement contains the same terms, plus the buyer's and shop's wallet addresses and the transaction reference.</p>
      </>
    ),
  },
  {
    id: 'stored',
    title: 'What your browser stores, and for how long',
    body: (
      <>
        <div className="prose__table" role="region" aria-label="Browser storage" tabIndex={0}>
          <table>
            <thead><tr><th scope="col">What</th><th scope="col">Why</th><th scope="col">How long</th></tr></thead>
            <tbody>
              <tr><td>Your chosen role (Shop, Buyer or Repairer)</td><td>So the app opens where you left off.</td><td>Until you clear this site's data in your browser.</td></tr>
              <tr><td>The pass links of passes you made or accepted, with their terms</td><td>So you can open them again.</td><td>Until you clear this site's data.</td></tr>
              <tr><td>The secret for each pass's serial number (shop only)</td><td>So the shop can later show the serial matches the fingerprint.</td><td>Until you clear this site's data. If it is lost, the match can no longer be shown.</td></tr>
              <tr><td>Which wallet you connected</td><td>So a reload reconnects quietly.</td><td>Until you close the tab.</td></tr>
            </tbody>
          </table>
        </div>
        <p>All of this stays on your device. None is sent to GadgetPass. If your browser refuses storage, the app keeps these in memory only for the visit. Anyone who uses your browser profile can read them.</p>
        <p>No cookies are set.</p>
      </>
    ),
  },
  {
    id: 'rights',
    title: 'Deleting, and asking a question',
    body: (
      <>
        <p>You can delete everything GadgetPass stores in your browser by clearing this site's data in the browser settings. You cannot delete what is on the chain.</p>
        <p>If you have a question about this page, ask on X: <a href="https://x.com/Nuelcrypt" target="_blank" rel="noopener noreferrer">x.com/Nuelcrypt</a>. Do not post private information there. There is no email address or phone line.</p>
      </>
    ),
  },
  {
    id: 'changes',
    title: 'Limits of this page',
    body: (
      <>
        <p>This page describes what the code in this version does. It is not legal advice, and it was not reviewed by a lawyer. If the app changes, for example by adding analytics or another service, this page will change first. Nothing is promised beyond what is written here.</p>
        <p>Your wallet app, browser and any web host have their own privacy rules, which GadgetPass does not control.</p>
      </>
    ),
  },
];

export function Privacy() {
  return (
    <Prose
      eyebrow="Privacy"
      title="Privacy"
      lead={<p>Written from what the code does. GadgetPass runs in your browser, has no server and collects nothing itself.</p>}
      sections={sections}
    />
  );
}
