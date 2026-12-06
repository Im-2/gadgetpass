import { StrictMode, useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import '../styles.css';
import './app.css';
import { Footer, Nav } from './ui.tsx';
import { Verify } from './pages/verify.tsx';
import { ShopHome, ShopNew, ShopPass } from './pages/shop.tsx';
import { BuyerHome, RepairerHome } from './pages/roles.tsx';
import { PublicPass } from './pages/pass.tsx';
import { AppHeader, PublicHeader } from './shell.tsx';
import { WalletProvider, useWallet } from './wallet.tsx';
import { navigate, usePath } from './router.tsx';

window.__motion = true;

function Redirect({ to }: { to: string }) {
  useEffect(() => navigate(to), [to]);
  return null;
}

function AppRoutes({ path }: { path: string }) {
  const { role, setRole } = useWallet();
  const home = { shop: '/app/shop', buyer: '/app/buyer', repairer: '/app/repairer' }[role];
  const onRole = (r: typeof role) => { setRole(r); navigate({ shop: '/app/shop', buyer: '/app/buyer', repairer: '/app/repairer' }[r]); };
  let page;
  const m = path.match(/^\/app\/shop\/pass\/(\d+)$/);
  if (path === '/app') page = <Redirect to={home} />;
  else if (path === '/app/shop') page = <ShopHome />;
  else if (path === '/app/shop/new') page = <ShopNew />;
  else if (m) page = <ShopPass id={Number(m[1])} />;
  else if (path === '/app/buyer') page = <BuyerHome />;
  else if (path === '/app/repairer') page = <RepairerHome />;
  else page = <div className="wrap screen"><div className="notice">That page does not exist.</div></div>;
  return (<><AppHeader path={path} onRole={onRole} /><main id="main">{page}</main></>);
}

function Root() {
  const path = usePath();
  useEffect(() => {
    document.title = path.startsWith('/p/') ? 'Pass · GadgetPass' : path === '/verify' ? 'Verify a gadget · GadgetPass' : 'App · GadgetPass';
  }, [path]);
  if (path === '/shop') return <Redirect to="/app/shop" />;
  const pm = path.match(/^\/p\/(\d+)$/);
  return (
    <WalletProvider>
      <a className="skip" href="#main">Skip to content</a>
      {pm ? (<><PublicHeader /><main id="main"><PublicPass key={pm[1]} id={Number(pm[1])} /></main></>)
        : path === '/verify' ? (<><Nav current="verify" /><main id="main"><Verify /></main></>)
        : <AppRoutes path={path} />}
      <Footer />
    </WalletProvider>
  );
}

createRoot(document.getElementById('root')!).render(<StrictMode><Root /></StrictMode>);
