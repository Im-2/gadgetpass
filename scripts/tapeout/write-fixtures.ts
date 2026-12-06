// Writes contracts/test/fixtures/v2-circuit.json: the netlist and the 128-row expected truth table, from the TypeScript reference.
import { writeFileSync } from 'node:fs';
import { V2_NETLIST, expectedCircuitOutput } from '../../circuit/src/exclusions.ts';
const table = Array.from({ length: 128 }, (_, i) => expectedCircuitOutput(i));
writeFileSync(new URL('../../contracts/test/fixtures/v2-circuit.json', import.meta.url), JSON.stringify({ netlist: V2_NETLIST, nIn: 7, nOut: 4, expected: table }, null, 1));
console.log('wrote', table.length, 'rows');
