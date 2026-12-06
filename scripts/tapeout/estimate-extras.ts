// Read-only cost probes on X Layer: opening a container, DeWEB publishing, domain binding fee.
// Uses eth_call / eth_estimateGas only (impersonating existing holders); sends nothing.
import { createPublicClient, http, parseAbi, encodeFunctionData, formatEther, toHex, parseEther, toFunctionSelector, type Hex } from 'viem';
import { xLayer } from 'viem/chains';
import { XLAYER } from './addresses.ts';

const c = createPublicClient({ chain: xLayer, transport: http(XLAYER.rpc, { timeout: 60_000 }) });
const abi = parseAbi([
  'function cpuAt(uint256) view returns (address)',
  'function ownerOf(uint256) view returns (address)',
  'function nextId() view returns (uint256)',
  'function isOpened(address,uint256) view returns (bool)',
  'function accountOf(address,uint256) view returns (address)',
  'function open(address,uint256) payable returns (address)',
  'function monthlyFee() view returns (uint256)',
  'function putFile(address container, string path, string contentType, bytes32 sha256Hash, bytes data)',
  'function appendChunk(address container, string path, uint256 expectIndex, bytes data)',
]);
const gasPrice = await c.getGasPrice();
const out: Record<string, unknown> = { block: (await c.getBlockNumber()).toString(), gasPriceWei: gasPrice.toString() };

// opener: zero-argument getters (fee-like values)
const openerCode = await c.getCode({ address: XLAYER.containerOpener });
const sels = new Set<string>();
const b = Buffer.from(openerCode!.slice(2), 'hex');
for (let i = 0; i < b.length; i++) { const op = b[i]!; if (op === 0x63) sels.add('0x' + b.subarray(i + 1, i + 5).toString('hex')); if (op >= 0x60 && op <= 0x7f) i += op - 0x5f; }
const zeroArg: Record<string, string> = {};
for (const s of sels) {
  const r = await c.request({ method: 'eth_call', params: [{ to: XLAYER.containerOpener, data: s as Hex }, 'latest'] }).catch(() => null);
  if (r && (r as string).length <= 66 && (r as string).length > 2) zeroArg[s] = r as string;
}
out.openerZeroArgGetters = zeroArg;
out.openSelector = toFunctionSelector('open(address,uint256)');

// find an unopened circuit and simulate open() from its holder at several values
const cpu = await c.readContract({ address: XLAYER.factory, abi, functionName: 'cpuAt', args: [180n] });
const next = await c.readContract({ address: cpu, abi, functionName: 'nextId' });
let probe: { id: bigint; holder: Hex } | undefined;
for (let id = next - 1n; id >= 1n && !probe; id--) {
  if (!(await c.readContract({ address: XLAYER.containerOpener, abi, functionName: 'isOpened', args: [cpu, id] }))) probe = { id, holder: await c.readContract({ address: cpu, abi, functionName: 'ownerOf', args: [id] }) };
}
if (probe) {
  const data = encodeFunctionData({ abi, functionName: 'open', args: [cpu, probe.id] });
  const tries: Record<string, string> = {};
  for (const v of [0n, parseEther('0.001'), parseEther('0.01'), parseEther('0.1')]) {
    const tx = { from: probe.holder, to: XLAYER.containerOpener, data, value: toHex(v) };
    const ov = { [probe.holder]: { balance: toHex(parseEther('10')) } };
    try {
      await c.request({ method: 'eth_call', params: [tx, 'latest', ov] as never });
      const gas = BigInt((await c.request({ method: 'eth_estimateGas', params: [tx, 'latest', ov] as never })) as Hex);
      tries[formatEther(v)] = `ok gas ${gas}`;
      if (!out.openGas) out.openGas = gas.toString();
    } catch (e) { tries[formatEther(v)] = 'revert ' + String((e as { details?: string }).details ?? '').slice(0, 120); }
  }
  out.openSimulation = { processor: 180, circuit: probe.id.toString(), holder: probe.holder, tries };
  // and from a non-holder
  try { await c.request({ method: 'eth_call', params: [{ from: '0x000000000000000000000000000000000000dEaD', to: XLAYER.containerOpener, data }, 'latest'] as never }); out.openByNonHolder = 'allowed'; }
  catch (e) { out.openByNonHolder = 'revert ' + String((e as { details?: string }).details ?? '').slice(0, 120); }
}

// DeWEB: domain binding fee, and putFile gas on an opened container (#1@2.344) from its holder
out.monthlyFeeOKB = formatEther(await c.readContract({ address: XLAYER.domainBinding, abi, functionName: 'monthlyFee' }));
const cpu344 = await c.readContract({ address: XLAYER.factory, abi, functionName: 'cpuAt', args: [344n] });
const holder = await c.readContract({ address: cpu344, abi, functionName: 'ownerOf', args: [1n] });
const container = await c.readContract({ address: XLAYER.containerOpener, abi, functionName: 'accountOf', args: [cpu344, 1n] });
const put = async (n: number) => {
  const data = encodeFunctionData({ abi, functionName: 'putFile', args: [container, `gp-probe-${n}.html`, 'text/html', ('0x' + '11'.repeat(32)) as Hex, toHex(new Uint8Array(n).fill(0x61))] });
  return BigInt((await c.request({ method: 'eth_estimateGas', params: [{ from: holder, to: XLAYER.siteRegistry, data }, 'latest'] as never })) as Hex);
};
const g1 = await put(1000).catch((e) => String(e).slice(0, 120));
const g24 = await put(24000).catch((e) => String(e).slice(0, 120));
out.putFileGas = { bytes1000: String(g1), bytes24000: String(g24) };
if (typeof g24 === 'bigint') out.dewebOKBper24KB = formatEther(g24 * gasPrice);
console.log(JSON.stringify(out, null, 2));
