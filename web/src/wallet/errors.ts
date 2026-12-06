// Turns wallet and network errors into plain sentences. Nothing here shows raw error text to a buyer.
type E = { code?: number; name?: string; shortMessage?: string; message?: string; cause?: unknown };
const find = (e: unknown, test: (x: E) => boolean): boolean => {
  for (let x = e as E | undefined, i = 0; x && i < 6; x = x.cause as E | undefined, i++) if (test(x)) return true;
  return false;
};

export type Doing = 'connect' | 'switch' | 'send';

export function friendlyError(e: unknown, doing: Doing): string {
  if (find(e, (x) => x.code === 4001 || x.name === 'UserRejectedRequestError' || /user rejected|user denied|rejected the request/i.test(x.message ?? ''))) {
    return doing === 'connect' ? 'Connection cancelled. Nothing was shared with the app.' : doing === 'switch' ? 'Network change cancelled. Your wallet is still on its old network.' : 'You cancelled in your wallet. Nothing was sent and nothing was charged.';
  }
  if (find(e, (x) => x.code === -32002)) return 'Your wallet already has a request waiting. Open your wallet, then approve or cancel it.';
  if (find(e, (x) => x.name === 'InsufficientFundsError' || /insufficient funds/i.test(x.message ?? ''))) return 'Your wallet does not have enough OKB to pay the small network fee.';
  if (find(e, (x) => x.name === 'ChainMismatchError' || /does not match the target chain/i.test(x.message ?? ''))) return 'Your wallet is on a different network. Switch to X Layer and try again.';
  if (find(e, (x) => /No browser wallet|not found/i.test(x.message ?? ''))) return 'No wallet was found in this browser.';
  const short = (e as E)?.shortMessage;
  return doing === 'connect' ? 'Could not connect to the wallet. Try again.' : doing === 'switch' ? 'Could not change the network. Switch it inside your wallet and try again.' : short ? `The network refused this step: ${short}` : 'Something went wrong. Nothing was sent. Try again.';
}
