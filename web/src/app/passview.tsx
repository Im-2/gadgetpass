import type { ReactNode } from 'react';
import { CHECKLISTS, CLAIM_STEPS, COVERED_FAULTS, EXCLUSIONS, STATE_LABEL, GADGET_TYPES, faultsAtSale, type Terms } from '../terms/terms.ts';
import { PassState, type PassView } from '../chain/client.ts';
import { short } from './wallet.tsx';

export const day = (ts: number) => new Date(ts * 1000).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
export const dayTime = (ts: number) => new Date(ts * 1000).toLocaleString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' });

export const STATE_TEXT: Record<number, string> = {
  [PassState.None]: 'Not found',
  [PassState.Pending]: 'Waiting for the buyer',
  [PassState.Active]: 'Warranty running',
  [PassState.ClaimOpen]: 'A claim is open',
  [PassState.Closed]: 'Closed',
};

const Chain = ({ label }: { label: string }) => <span className="tag tag--chain">{label}</span>;
const Shop = () => <span className="tag">The shop's statement</span>;

function Block({ title, tag, children }: { title: string; tag?: ReactNode; children: ReactNode }) {
  return (
    <section className="pv__block">
      <header className="pv__head"><h3>{title}</h3>{tag}</header>
      {children}
    </section>
  );
}
const Row = ({ k, children }: { k: string; children: ReactNode }) => (<div className="pv__row"><dt>{k}</dt><dd>{children}</dd></div>);

/** What a buyer sees. Used both for the shop's preview and for the public pass page, so they cannot drift apart. */
export function PassSheet({ terms, chain, preview, id }: { terms: Terms; chain?: PassView; preview?: boolean; id?: number }) {
  const typeLabel = GADGET_TYPES.find((t) => t.value === terms.type)!.label;
  const list = CHECKLISTS[terms.type];
  const faults = faultsAtSale(terms);
  const running = chain && chain.startedAt > 0;
  const price = terms.priceAmount ? `${terms.priceAmount} ${terms.priceCurrency}` : 'Not stated';
  return (
    <article className="pv" aria-label="Pass details">
      <header className="pv__top">
        <p className="screen__eyebrow">{typeLabel}{id ? ` · Pass ${id}` : ''}</p>
        <h2 className="pv__title">{terms.brand} {terms.model}</h2>
        <p className="pv__sub">{[terms.storage, terms.shopName && `Sold by ${terms.shopName}`].filter(Boolean).join(' · ')}</p>
        {chain && <p className="pv__state"><span className={`dot dot--${chain.state}`} aria-hidden="true" />{STATE_TEXT[chain.state]}</p>}
      </header>

      <Block title="The gadget" tag={<Shop />}>
        <dl className="pv__list">
          <Row k="Type">{typeLabel}</Row>
          <Row k="Brand and model">{terms.brand} {terms.model}</Row>
          {terms.storage && <Row k="Storage">{terms.storage}</Row>}
          <Row k="Serial or IMEI">Ends in {terms.serialLast4 || '—'} <span className="muted">(the full number is never published)</span></Row>
          <Row k="Price paid">{price}</Row>
        </dl>
      </Block>

      <Block title="Condition at sale" tag={<Shop />}>
        <ul className="pv__checks">
          {list.map((it, i) => (<li key={it.key} className={`st st--${terms.items[i]}`}><span>{it.label}</span><b>{STATE_LABEL[terms.items[i]!]}</b></li>))}
        </ul>
        <h4>Faults already present at sale</h4>
        {faults.length ? <ul className="pv__bullets">{faults.map((f) => <li key={f}>{f}</li>)}</ul> : <p className="muted">The shop lists none.</p>}
        {terms.notes && (<><h4>Notes</h4><p>{terms.notes}</p></>)}
        {terms.photos.length > 0 && <p className="muted">{terms.photos.length} photo{terms.photos.length > 1 ? 's were' : ' was'} taken at sale. Only their fingerprints are recorded; the photos stay with the shop.</p>}
      </Block>

      <Block title="Warranty" tag={<Chain label="Backed by the shop's deposit" />}>
        <dl className="pv__list">
          <Row k="Length">{terms.warrantyDays} days</Row>
          <Row k="Starts">{running ? day(chain!.startedAt) : preview ? 'When the buyer accepts' : 'When you accept'}</Row>
          {running && <Row k="Last day to file a claim">{day(chain!.coverageEnd - 1)}</Row>}
          <Row k="Shop's deposit">{terms.depositUsdc} USDC <span className="muted">The shop has set aside this money to pay valid claims. The buyer pays nothing extra.</span></Row>
        </dl>
        <h4>How the deposit works</h4>
        <p>If the shop keeps its promise, it can take its deposit back 30 days after the warranty ends. If a claim is judged valid and the shop does not get the gadget repaired in time, the buyer is paid from the deposit.</p>
      </Block>

      <Block title="What is covered" tag={<Shop />}>
        <ul className="pv__bullets">{COVERED_FAULTS.map((c) => <li key={c}>{c}</li>)}</ul>
        <h4>What is not covered</h4>
        <ul className="pv__bullets">{EXCLUSIONS.map((c) => <li key={c}>{c}</li>)}</ul>
      </Block>

      <Block title="Who checks a fault" tag={<Chain label={preview ? 'Will be recorded permanently' : 'Recorded permanently'} />}>
        <p>If something goes wrong, take the gadget to {terms.primaryLabel || 'the first-choice repairer'}. They inspect it and report what they find: the type of fault, whether there is liquid or physical damage, and whether it was opened elsewhere. The warranty rules then decide Covered or Not covered. The shop can't overrule it, and neither can the buyer.</p>
        <p className="muted">If they are unavailable, the back-up is {terms.backupLabel || 'the second repairer'}.</p>
        <dl className="pv__list">
          <Row k="First choice">{terms.primaryLabel || 'Repairer'} <code>{short(terms.primaryRepairer)}</code></Row>
          <Row k="Back-up">{terms.backupLabel || 'Repairer'} <code>{short(terms.backupRepairer)}</code></Row>
          <Row k="Time to respond">{terms.responseDays} days</Row>
          <Row k="Time to repair">{terms.repairDays} days</Row>
        </dl>
      </Block>

      <Block title="If something goes wrong">
        <ol className="pv__steps">{CLAIM_STEPS.map((s) => <li key={s}>{s}</li>)}</ol>
      </Block>
    </article>
  );
}
