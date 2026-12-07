// Deploys GadgetPass and writes web/src/deployments/mainnet.json (the file the mainnet build reads).
// SAFE BY DEFAULT: without --send it only prints the plan (address it will get, gas, cost). It sends exactly ONE transaction with --send.
// Usage:  node scripts/mainnet/deploy-mainnet.ts            (plan, read-only)
//         node scripts/mainnet/deploy-mainnet.ts --send     (REAL: spends OKB from the throwaway wallet; run only after the go-ahead)
// Dry run on a fork:  RPC=http://127.0.0.1:8546 node scripts/mainnet/deploy-mainnet.ts --send
import { getContractAddress, parseAbi, type Hex } from 'viem';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { pub, wallet, test, IS_FORK, RPC, ROOT, USDC, PROCESSOR, CIRCUIT_ID, DEPLOYER, okb, arg, realGasPrice } from './common.ts';

const art = JSON.parse(readFileSync(path.join(ROOT, 'contracts/out/GadgetPass.sol/GadgetPass.json'), 'utf8'));
const bytecode = art.bytecode.object as Hex;
// The Foundry fork profile compiles for a newer EVM (cancun) into the same out/ folder. Deploy only the build the tests and the dry run used.
const md = art.metadata?.settings ?? (art.rawMetadata ? JSON.parse(art.rawMetadata).settings : undefined);
if (md?.evmVersion !== 'paris' || md?.optimizer?.runs !== 200 || md?.optimizer?.enabled !== true) throw new Error(`contracts/out is not the default build (evm ${md?.evmVersion}, optimizer ${JSON.stringify(md?.optimizer)}). Run: cd contracts && forge build --force`);
const { client, address } = await wallet();
if (IS_FORK) await test!.setBalance({ address, value: 10n ** 18n });
const nonce = await pub.getTransactionCount({ address });
const predicted = getContractAddress({ from: address, nonce: BigInt(nonce) });
const { encodeDeployData } = await import('viem');
const data = encodeDeployData({ abi: art.abi, bytecode, args: [USDC] });
const gas = await pub.estimateGas({ account: address, data });
const gasPrice = await realGasPrice();
const bal = await pub.getBalance({ address });
console.log(JSON.stringify({ rpc: RPC, fork: IS_FORK, from: address, nonce, willBeDeployedAt: predicted, constructorArgs: { usdc: USDC }, estimatedGas: String(gas), gasPriceWei: String(gasPrice), estimatedCostOKB: okb(gas * gasPrice), balanceOKB: okb(bal), bytecodeBytes: (bytecode.length - 2) / 2 }, null, 2));
if (!arg('--send')) { console.log('\nPlan only. Nothing sent. Add --send to deploy.'); process.exit(0); }
if (bal < gas * gasPrice * 2n && !IS_FORK) throw new Error('balance too low');
const hash = await client.sendTransaction({ account: client.account!, chain: undefined, to: undefined, data, gas: gas + gas / 5n });
const r = await pub.waitForTransactionReceipt({ hash });
if (r.status !== 'success' || r.contractAddress?.toLowerCase() !== predicted.toLowerCase()) throw new Error('deploy failed or address differs: ' + JSON.stringify(r));
// read back what the chain says, not what we hoped
const tok = await pub.readContract({ address: predicted, abi: parseAbi(['function token() view returns (address)']), functionName: 'token' });
if (tok.toLowerCase() !== USDC.toLowerCase()) throw new Error('contract token() is not the real USDC');
const out = { note: IS_FORK ? 'DRY RUN on a local fork: not a real deployment. Do not publish a build made from this file.' : 'X Layer mainnet. Written by scripts/mainnet/deploy-mainnet.ts.', chainId: 196, rpc: 'https://rpc.xlayer.tech', gadgetPass: predicted, usdc: USDC, processor: PROCESSOR, circuitId: CIRCUIT_ID, ...(IS_FORK ? { dryRun: true } : {}), deployTx: hash, deployBlock: Number(r.blockNumber), deployer: DEPLOYER };
writeFileSync(path.join(ROOT, 'web/src/deployments/mainnet.json'), JSON.stringify(out, null, 2) + '\n');
console.log(JSON.stringify({ ...out, gasUsed: String(r.gasUsed), costAtRealPriceOKB: okb(r.gasUsed * gasPrice) }, null, 2));
