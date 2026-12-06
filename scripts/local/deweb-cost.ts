// Read-only cost estimate for publishing web/dist to DeWEB on X Layer. Sends nothing, spends nothing.
// Usage: node scripts/local/deweb-cost.ts
import { createPublicClient, http, parseAbi, formatEther, encodeFunctionData, toHex, type Hex } from 'viem';
import fs from 'node:fs';
import path from 'node:path';
import { XLAYER } from '../tapeout/addresses.ts';

const c = createPublicClient({ transport: http(XLAYER.rpc) });
const abi = parseAbi([
  'function FEE() view returns (uint256)',
  'function monthlyFee() view returns (uint256)',
  'function putFile(address container,string path,string contentType,bytes32 sha256Hash,bytes data)',
  'function factory() view returns (address)',
  'function cpuAt(uint256) view returns (address)',
  'function ownerOf(uint256) view returns (address)',
  'function accountOf(address,uint256) view returns (address)',
]);
const dist = path.resolve(import.meta.dirname, '../../web/dist');
const files: { p: string; size: number }[] = [];
const walk = (d: string) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const f = path.join(d, e.name); e.isDirectory() ? walk(f) : files.push({ p: path.relative(dist, f).split(path.sep).join('/'), size: fs.statSync(f).size }); } };
walk(dist);
const CHUNK = 24000;
const chunks = files.reduce((n, f) => n + Math.max(1, Math.ceil(f.size / CHUNK)), 0);
const bytes = files.reduce((n, f) => n + f.size, 0);

const gasPrice = await c.getGasPrice();
const openFee = await c.readContract({ address: XLAYER.containerOpener, abi, functionName: 'FEE' });
const monthly = await c.readContract({ address: XLAYER.domainBinding, abi, functionName: 'monthlyFee' });

// putFile gas for a full 24,000-byte chunk and a 1,000-byte file, simulated from the holder of an existing opened container (#1@2.344).
const cpu = await c.readContract({ address: XLAYER.factory, abi, functionName: 'cpuAt', args: [344n] });
const holder = await c.readContract({ address: cpu, abi, functionName: 'ownerOf', args: [1n] });
const container = await c.readContract({ address: XLAYER.containerOpener, abi, functionName: 'accountOf', args: [cpu, 1n] });
const gas = async (n: number) => BigInt((await c.request({ method: 'eth_estimateGas', params: [{ from: holder, to: XLAYER.siteRegistry, data: encodeFunctionData({ abi, functionName: 'putFile', args: [container, `probe-${n}.bin`, 'application/octet-stream', ('0x' + '11'.repeat(32)) as Hex, toHex(new Uint8Array(n).fill(0x61))] }) }, 'latest'] as never })) as Hex);
const g24 = await gas(CHUNK);
const g1 = await gas(1000);
const perByte = Number(g24 - g1) / (CHUNK - 1000);
const base = Number(g1) - perByte * 1000;
const totalGas = files.reduce((s, f) => { let left = f.size, g = 0; do { const n = Math.min(CHUNK, left); g += base + perByte * n; left -= n; } while (left > 0); return s + g; }, 0);
const publishOKB = Number(formatEther(BigInt(Math.round(totalGas)) * gasPrice));
const out = {
  files: files.length, totalBytes: bytes, chunks24KB: chunks,
  gasPriceGwei: Number(gasPrice) / 1e9, gasPerFullChunk: String(g24), gasPerByte: Math.round(perByte), estTotalGas: Math.round(totalGas),
  containerOpenFeeOKB: formatEther(openFee), domainMonthlyFeeOKB: formatEther(monthly), publishGasOKB: publishOKB,
};
console.log(JSON.stringify(out, null, 2));
