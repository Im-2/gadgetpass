// Creates a throwaway test wallet. The private key goes only into .env (git-ignored) and is never printed.
// Refuses to run if .env already exists, so it can never overwrite a funded key.
import { existsSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';

const envPath = new URL('../../.env', import.meta.url);
if (existsSync(envPath)) {
  console.error('.env already exists; not overwriting it.');
  process.exit(1);
}
// confirm git ignores .env before writing anything
try {
  execFileSync('git', ['check-ignore', '-q', '.env'], { cwd: new URL('../../', import.meta.url) });
} catch {
  console.error('.env is not git-ignored; refusing to write a key.');
  process.exit(1);
}
const key = generatePrivateKey();
const address = privateKeyToAccount(key).address;
writeFileSync(
  envPath,
  `# Throwaway GadgetPass test wallet (X Layer). Never commit, never share. Created ${new Date().toISOString()}\n` +
    `DEPLOYER_PRIVATE_KEY=${key}\nDEPLOYER_ADDRESS=${address}\n`,
  { mode: 0o600, flag: 'wx' },
);
console.log(address);
