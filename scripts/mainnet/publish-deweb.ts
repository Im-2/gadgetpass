// Publishes web/dist-mainnet to DeWEB (TapeKit SiteRegistry) under circuit #26's container, then verifies every byte.
// SAFE BY DEFAULT: without --send it only reads and prints the plan. With --send it sends, in this order:
//   1. opener.open(processor, 26)            payable: FEE (0.08 OKB)   [skipped if the container is already open]
//   2. per file: putFile(...) then appendChunk(...) per extra 24,000-byte chunk   [files already on chain with the same hash are skipped]
//   3. DomainBinding.bind("26.2.180.tape", container, MONTHS)             payable: months x monthlyFee (monthlyFee is 0 on X Layer)
//   4. read every file back from the chain and compare its SHA-256
// It can be stopped and re-run: finished steps are detected and skipped.
// Usage:  node scripts/mainnet/publish-deweb.ts [--dir web/dist-mainnet]            (plan)
//         node scripts/mainnet/publish-deweb.ts --send                              (REAL: spends OKB; only after the go-ahead)
// Fork dry run: RPC=http://127.0.0.1:8546 node scripts/mainnet/publish-deweb.ts --send
import { type Hex } from 'viem';
import path from 'node:path';
import { XLAYER } from '../tapeout/addresses.ts';
import { pub, wallet, test, IS_FORK, RPC, ROOT, PROCESSOR, CIRCUIT_ID, SITE_NAME, GATEWAY_HOST, abi, siteFiles, sha256, CHUNK, okb, arg, realGasPrice } from './common.ts';
import { encodeFunctionData } from 'viem';

const MONTHS = 120n; // the longest allowed. On X Layer monthlyFee() is 0, so the length is free; asked again at --send time.
const dirArg = process.argv.indexOf('--dir');
const dir = path.resolve(ROOT, dirArg > 0 ? process.argv[dirArg + 1]! : 'web/dist-mainnet');
const files = siteFiles(dir);
if (!files.some((f) => f.path === 'index.html')) throw new Error('index.html missing in ' + dir);
const bytes = files.reduce((n, f) => n + f.bytes.length, 0);
const chunks = files.reduce((n, f) => n + f.chunks, 0);

const { client, address } = await wallet();
if (IS_FORK) await test!.setBalance({ address, value: 5n * 10n ** 18n });
const container = await pub.readContract({ address: XLAYER.containerOpener, abi, functionName: 'accountOf', args: [PROCESSOR, BigInt(CIRCUIT_ID)] });
const opened = await pub.readContract({ address: XLAYER.containerOpener, abi, functionName: 'isOpened', args: [PROCESSOR, BigInt(CIRCUIT_ID)] });
const owner = await pub.readContract({ address: PROCESSOR, abi, functionName: 'ownerOf', args: [BigInt(CIRCUIT_ID)] });
if (owner.toLowerCase() !== address.toLowerCase()) throw new Error(`circuit #${CIRCUIT_ID} is held by ${owner}, not by the sending wallet`);
const fee = await pub.readContract({ address: XLAYER.containerOpener, abi, functionName: 'FEE' });
const monthly = await pub.readContract({ address: XLAYER.domainBinding, abi, functionName: 'monthlyFee' });
const gasPrice = await realGasPrice();
const bal = await pub.getBalance({ address });

// which files still need uploading
const todo: typeof files = [];
if (opened) for (const f of files) {
  const [size, , hash, , n] = await pub.readContract({ address: XLAYER.siteRegistry, abi, functionName: 'fileInfo', args: [container, f.path] });
  if (!(n === BigInt(f.chunks) && size === f.bytes.length && hash === f.hash)) todo.push(f);
} else todo.push(...files);
const uploadBytes = todo.reduce((n, f) => n + f.bytes.length, 0);

console.log(JSON.stringify({ rpc: RPC, fork: IS_FORK, site: SITE_NAME, gatewayLink: `https://${GATEWAY_HOST}/`, container, containerOpened: opened, sendingFrom: address, balanceOKB: okb(bal), buildDir: dir, files: files.length, totalBytes: bytes, chunks24KB: chunks, filesToUpload: todo.length, bytesToUpload: uploadBytes, openFeeOKB: opened ? 0 : okb(fee), bindFeeOKB: okb(monthly * MONTHS), gasPriceGwei: Number(gasPrice) / 1e9 }, null, 2));
if (!arg('--send')) { console.log('\nPlan only. Nothing sent. Add --send to publish.'); process.exit(0); }

let gasTotal = 0n; const spent = { open: 0n, upload: 0n, bind: 0n };
async function send(label: 'open' | 'upload' | 'bind', to: Hex, data: Hex, value = 0n) {
  const gas = await pub.estimateGas({ account: address, to, data, value });
  const hash = await client.sendTransaction({ account: client.account!, chain: undefined, to, data, value, gas: gas + gas / 10n });
  const r = await pub.waitForTransactionReceipt({ hash });
  if (r.status !== 'success') throw new Error(`${label} failed: ${hash}`);
  gasTotal += r.gasUsed; spent[label] += r.gasUsed;
  return hash;
}
if (!opened) { await send('open', XLAYER.containerOpener, encodeFunctionData({ abi, functionName: 'open', args: [PROCESSOR, BigInt(CIRCUIT_ID)] }), fee); console.log('container opened'); }
let n = 0;
for (const f of todo) {
  const part = (i: number) => ('0x' + f.bytes.subarray(i * CHUNK, (i + 1) * CHUNK).toString('hex')) as Hex;
  await send('upload', XLAYER.siteRegistry, encodeFunctionData({ abi, functionName: 'putFile', args: [container, f.path, f.contentType, f.hash, part(0)] }));
  for (let i = 1; i < f.chunks; i++) await send('upload', XLAYER.siteRegistry, encodeFunctionData({ abi, functionName: 'appendChunk', args: [container, f.path, BigInt(i), part(i)] }));
  console.log(`uploaded ${++n}/${todo.length} ${f.path} (${f.chunks} chunk${f.chunks > 1 ? 's' : ''})`);
}
const live = await pub.readContract({ address: XLAYER.domainBinding, abi, functionName: 'isContainerLive', args: [container] }).catch(() => false);
if (!live) { await send('bind', XLAYER.domainBinding, encodeFunctionData({ abi, functionName: 'bind', args: [SITE_NAME, container, MONTHS] }), monthly * MONTHS); console.log('name activated'); }

// verify: every byte, back from the chain
let bad = 0;
for (const f of files) {
  const [size, ct, hash, , cn] = await pub.readContract({ address: XLAYER.siteRegistry, abi, functionName: 'fileInfo', args: [container, f.path] });
  let got = Buffer.alloc(0);
  for (let off = 0; off < size; off += 96000) got = Buffer.concat([got, Buffer.from((await pub.readContract({ address: XLAYER.siteRegistry, abi, functionName: 'readRange', args: [container, f.path, BigInt(off), 96000n] })).slice(2), 'hex')]);
  const ok = size === f.bytes.length && hash === f.hash && sha256(got) === f.hash && ct === f.contentType && cn === BigInt(f.chunks);
  if (!ok) { bad++; console.log('MISMATCH', f.path); }
}
const liveAfter = await pub.readContract({ address: XLAYER.domainBinding, abi, functionName: 'isContainerLive', args: [container] }).catch(() => false);
const paidUntil = await pub.readContract({ address: XLAYER.domainBinding, abi, functionName: 'containerPaidUntil', args: [container] }).catch(() => 0);
const used = (g: bigint) => ({ gas: String(g), okbAtRealPrice: okb(g * gasPrice) });
console.log(JSON.stringify({ verifiedFiles: files.length - bad, mismatches: bad, nameActivated: liveAfter, paidUntil: Number(paidUntil), gasUsed: { open: used(spent.open), upload: used(spent.upload), bind: used(spent.bind), total: used(gasTotal) }, feesPaidOKB: { open: opened ? '0' : okb(fee), bind: okb(monthly * MONTHS) }, totalOKBAtRealPrice: okb(gasTotal * gasPrice + (opened ? 0n : fee) + monthly * MONTHS), gatewayLink: `https://${GATEWAY_HOST}/` }, null, 2));
if (bad) process.exit(1);
