import { useWallet } from './wallet.tsx';

/** Shown where a page needs to know who you are. Reading a pass never needs this. */
export function NeedWallet({ why }: { why: string }) {
  const { openModal } = useWallet();
  return (
    <div className="panel" data-testid="need-wallet">
      <h2 className="a-h">Connect your wallet</h2>
      <p>{why}</p>
      <div><button type="button" className="pill" onClick={openModal}>Connect wallet</button></div>
    </div>
  );
}
