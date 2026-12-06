// Writes circuit/out/warranty-v1.json: the netlist to tape out, with its parameters and hash.
// Usage: node circuit/src/build.ts
import { mkdirSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { buildWarrantyCircuit, CIRCUIT_NAME } from './warranty-circuit.ts';
import { bytesToHex } from './netlist.ts';

const c = buildWarrantyCircuit();
const out = {
  name: CIRCUIT_NAME,
  format: 'TAP-02 netlist (Draft 2026-10-04), NAND records only',
  nIn: c.nIn,
  nOut: c.nOut,
  gates: c.gates,
  bytes: c.netlist.length,
  sha256: createHash('sha256').update(c.netlist).digest('hex'),
  netlist: bytesToHex(c.netlist),
  inputs: 'byte0 = days since start (clamped 255); byte1 = warranty days (<= 254); byte2 = fault | liquid<<3 | physical<<4 | opened<<5 | listedAtSale<<6',
  outputs: 'byte0 = covered | reason<<1; reason 0 covered, 1 expired, 2 pre-existing, 3 liquid, 4 physical damage, 5 opened elsewhere, 6 fault type not covered',
};
mkdirSync(new URL('../out/', import.meta.url), { recursive: true });
writeFileSync(new URL('../out/warranty-v1.json', import.meta.url), JSON.stringify(out, null, 2) + '\n');
console.log(`${out.name}: ${out.gates} gates, ${out.bytes} bytes, sha256 ${out.sha256}`);
