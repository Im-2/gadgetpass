// READ-ONLY checks of everything the mainnet steps depend on. Sends nothing, spends nothing.
// Usage: node scripts/mainnet/preflight.ts
import { createPublicClient, http, parseAbi, formatEther, getAddress, encodeFunctionData, type Hex } from 'viem';
import { XLAYER } from '../tapeout/addresses.ts';

const DEPLOYER = getAddress('0x0a3284655Db134132C15ecd00776949295Dae08a');
const PROCESSOR = getAddress('0x7335a50819d44402e3D5E00239bBB80A13E7308F');
const USDC = getAddress('0xB6CEceAB302E2E4948951eE7843FC24E92933061');
const CIRCUIT = 26n;
const IMPL_SLOT = '0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc';
const c = createPublicClient({ transport: http(XLAYER.rpc) });
const abi = parseAbi([
  'function cpuCount() view returns (uint256)', 'function cpuAt(uint256) view returns (address)',
  'function ownerOf(uint256) view returns (address)',
  'function FEE() view returns (uint256)', 'function accountOf(address,uint256) view returns (address)', 'function isOpened(address,uint256) view returns (bool)',
  'function open(address,uint256) payable returns (address)',
  'function monthlyFee() view returns (uint256)', 'function isContainerLive(address) view returns (bool)', 'function containerPaidUntil(address) view returns (uint40)',
  'function bind(string,address,uint256) payable',
  'function pathCount(address) view returns (uint256)',
]);
const out: Record<string, unknown> = {};
out.chainId = await c.getChainId();
out.head = String(await c.getBlockNumber());
const gp = await c.getGasPrice(); out.gasPriceWei = String(gp); out.gasPriceGwei = Number(gp) / 1e9;
const bal = await c.getBalance({ address: DEPLOYER }); out.deployerBalanceWei = String(bal); out.deployerBalanceOKB = formatEther(bal);
out.deployerNonce = await c.getTransactionCount({ address: DEPLOYER });
// which processor number is 0x7335...?
const n = Number(await c.readContract({ address: XLAYER.factory, abi, functionName: 'cpuCount' }));
let num = -1; for (const i of [180, 179, 181]) { if (i < n && (await c.readContract({ address: XLAYER.factory, abi, functionName: 'cpuAt', args: [BigInt(i)] })).toLowerCase() === PROCESSOR.toLowerCase()) num = i; }
out.processorCount = n; out.processorNumber = num;
out.circuitOwner = await c.readContract({ address: PROCESSOR, abi, functionName: 'ownerOf', args: [CIRCUIT] });
out.circuitOwnedByDeployer = String(out.circuitOwner).toLowerCase() === DEPLOYER.toLowerCase();
const container = await c.readContract({ address: XLAYER.containerOpener, abi, functionName: 'accountOf', args: [PROCESSOR, CIRCUIT] }); out.container = container;
out.containerOpened = await c.readContract({ address: XLAYER.containerOpener, abi, functionName: 'isOpened', args: [PROCESSOR, CIRCUIT] });
const fee = await c.readContract({ address: XLAYER.containerOpener, abi, functionName: 'FEE' }); out.openFeeOKB = formatEther(fee);
const mf = await c.readContract({ address: XLAYER.domainBinding, abi, functionName: 'monthlyFee' }); out.bindMonthlyFeeOKB = formatEther(mf);
out.isContainerLive = await c.readContract({ address: XLAYER.domainBinding, abi, functionName: 'isContainerLive', args: [container] }).catch((e) => 'reverts: ' + String(e.shortMessage ?? e).slice(0, 80));
out.siteName = `${CIRCUIT}.2.${num}.tape`; out.gatewayHost = `${CIRCUIT}-2-${num}.tapekit.org`;
// implementation pins (TapeKit config.js: registry 0xa85c..., binding 0x5ebf...)
const slot = async (a: Hex) => '0x' + (await c.getStorageAt({ address: a, slot: IMPL_SLOT }))!.slice(26);
out.registryImpl = await slot(XLAYER.siteRegistry); out.bindingImpl = await slot(XLAYER.domainBinding);
out.registryImplMatchesTapeKit = String(out.registryImpl).toLowerCase() === '0xa85c4143d1d4a77f54b8e4ecc9e6d1418afea45f';
out.bindingImplMatchesTapeKit = String(out.bindingImpl).toLowerCase() === '0x5ebf29b80789e548907c707530c3c7607c4347df';
// read-only simulations (eth_call, from the holder; nothing is sent)
const sim = async (to: Hex, data: Hex, value: bigint) => c.request({ method: 'eth_estimateGas', params: [{ from: DEPLOYER, to, data, value: ('0x' + value.toString(16)) as Hex }] as never }).then((g) => 'ok, gas ' + BigInt(g as Hex)).catch((e) => 'reverts: ' + String(e.shortMessage ?? e.message ?? e).slice(0, 100));
if (!out.containerOpened) out.simulateOpen = await sim(XLAYER.containerOpener, encodeFunctionData({ abi, functionName: 'open', args: [PROCESSOR, CIRCUIT] }), fee);
out.simulateBind_0value = await sim(XLAYER.domainBinding, encodeFunctionData({ abi, functionName: 'bind', args: [`${CIRCUIT}.2.${num}.tape`, container, 1n] }), 0n);
console.log(JSON.stringify(out, null, 2));
