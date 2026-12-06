// Read-only: finds the circuit minted by a tapeout transaction (ERC-721 Transfer from 0x0 to the sender, in the receipt)
// and verifies owner, netlist and truth table at that block. Usage: node --env-file=.env scripts/tapeout/verify-tx.ts <txHash>
import { createPublicClient, http, parseAbi, formatEther, type Hex } from 'viem';
import { xLayer } from 'viem/chains';
import { XLAYER } from './addresses.ts';
const hash = process.argv[2] as Hex;
const me = process.env.DEPLOYER_ADDRESS as Hex;
const c = createPublicClient({ chain: xLayer, transport: http(XLAYER.rpc, { timeout: 60_000 }) });
const abi = parseAbi(['function ownerOf(uint256) view returns (address)', 'function netlist(uint256) view returns (bytes)', 'function circuitInfo(uint256) view returns (uint32,uint32,uint32,uint32)', 'function eval(uint256,bytes) view returns (bytes)', 'function nextId() view returns (uint256)']);
const r = await c.getTransactionReceipt({ hash });
const TRANSFER = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';
const mints = r.logs.filter((l) => l.topics[0] === TRANSFER && l.topics.length === 4 && BigInt(l.topics[1]!) === 0n && l.address.toLowerCase() === r.to!.toLowerCase());
console.log('tx status', r.status, 'block', r.blockNumber, 'to', r.to, 'gasUsed', r.gasUsed, 'mint events', mints.length);
for (const m of mints) {
  const id = BigInt(m.topics[3]!);
  const to = ('0x' + m.topics[2]!.slice(26)) as Hex;
  const at = r.blockNumber;
  const owner = await c.readContract({ address: r.to!, abi, functionName: 'ownerOf', args: [id], blockNumber: at });
  const nl = await c.readContract({ address: r.to!, abi, functionName: 'netlist', args: [id], blockNumber: at });
  const info = await c.readContract({ address: r.to!, abi, functionName: 'circuitInfo', args: [id], blockNumber: at });
  const table: string[] = [];
  for (const x of ['0x00', '0x01', '0x02', '0x03'] as Hex[]) table.push(await c.readContract({ address: r.to!, abi, functionName: 'eval', args: [id, x], blockNumber: at }));
  console.log(JSON.stringify({ circuitId: id.toString(), name: `${id}.2.180.tape`, mintedTo: to, ownerNow: await c.readContract({ address: r.to!, abi, functionName: 'ownerOf', args: [id] }), ownerAtBlock: owner,
    ownerIsUs: owner.toLowerCase() === me.toLowerCase(), netlist: nl, nIn: info[0], nOut: info[1], gates: info[3], truthTable: table, isNand: table.join() === '0x01,0x01,0x01,0x00' }, null, 2));
}
console.log('balance now', formatEther(await c.getBalance({ address: me })), 'OKB');
