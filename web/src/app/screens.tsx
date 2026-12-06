import { useState, type FormEvent } from 'react';
import { Pill, Reveal } from './ui.tsx';

/** Reason codes. Source of truth: circuit/reason-codes-v2.json (copied here as labels for the result state). */
export const REASON_LABELS: Record<number, string> = {
  0: 'Covered',
  1: 'Opened or repaired elsewhere',
  2: 'Fault type not covered',
  3: 'Liquid damage',
  4: 'Warranty expired when the claim was filed',
  6: 'New physical damage',
  7: 'Fault already listed at sale',
};

export function Verify() {
  const [value, setValue] = useState('');
  const [submitted, setSubmitted] = useState<string | null>(null);
  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    setSubmitted(value.trim());
  };
  return (
    <div className="wrap screen">
      <Reveal index={0}>
        <p className="screen__eyebrow">Verify a gadget</p>
      </Reveal>
      <Reveal index={1}>
        <h1 className="screen__title">Proof that stays<br />with the gadget.</h1>
      </Reveal>
      <Reveal index={2}>
        <p className="screen__lead">Enter a pass number, or scan the QR code on the receipt, to read the terms, condition and history.</p>
      </Reveal>
      <Reveal index={3} className="panel">
        <form onSubmit={onSubmit} className="fields" style={{ gridTemplateColumns: '1fr' }}>
          <label className="field">
            Pass number
            <input value={value} onChange={(e) => setValue(e.target.value)} inputMode="numeric" placeholder="For example 12" required />
          </label>
          <div>
            <Pill type="submit">Look up</Pill>
          </div>
        </form>
      </Reveal>
      {submitted !== null && (
        <Reveal key={submitted} index={0} className="notice">
          Not connected yet. Reading pass {submitted} from X Layer is the next piece of work, so there is no result to show.
        </Reveal>
      )}
    </div>
  );
}

export function Shop() {
  const [created, setCreated] = useState(false);
  return (
    <div className="wrap screen">
      <Reveal index={0}>
        <p className="screen__eyebrow">Shops</p>
      </Reveal>
      <Reveal index={1}>
        <h1 className="screen__title">Set the terms.<br />Then they are locked.</h1>
      </Reveal>
      <Reveal index={2}>
        <p className="screen__lead">A pass fixes the warranty length, the deposit and the two named repairers before the buyer accepts.</p>
      </Reveal>
      <Reveal index={3} className="panel">
        <form
          className="fields"
          onSubmit={(e) => {
            e.preventDefault();
            setCreated(true);
          }}
        >
          <label className="field">
            Gadget type
            <select defaultValue="phone">
              <option value="phone">Phone</option>
              <option value="laptop">Laptop</option>
              <option value="tablet">Tablet</option>
            </select>
          </label>
          <label className="field">
            Warranty length (days, 1 to 254)
            <input type="number" min={1} max={254} defaultValue={90} />
          </label>
          <label className="field">
            Deposit (USDC)
            <input type="number" min={1} step="0.01" defaultValue={50} />
          </label>
          <label className="field">
            Primary repairer address
            <input placeholder="0x…" />
          </label>
          <label className="field">
            Backup repairer address
            <input placeholder="0x…" />
          </label>
          <div style={{ alignSelf: 'end' }}>
            <Pill type="submit">Create pass</Pill>
          </div>
        </form>
      </Reveal>
      {created && (
        <Reveal key="created" index={0} className="notice">
          Not connected yet. Nothing was created. Creating a pass will call the GadgetPass contract once it is deployed.
        </Reveal>
      )}
    </div>
  );
}
