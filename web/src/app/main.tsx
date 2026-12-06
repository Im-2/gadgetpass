import { StrictMode, useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import '../styles.css';
import './app.css';
import { Footer } from './ui.tsx';
import { Verify } from './pages/verify.tsx';
import { ShopHome, ShopNew, ShopPass } from './pages/shop.tsx';
import { BuyerHome, RepairerHome } from './pages/roles.tsx';
import { PublicPass } from './pages/pass.tsx';
import { RoleChoice, NotLive } from './pages/start.tsx';
import { Docs } from './pages/docs.tsx';
import { Privacy } from './pages/privacy.tsx';
import { CONFIG } from '../config.ts';
import { AppHeader, PublicHeader } from './shell.tsx';
import { WalletProvider, useWallet } from './wallet.tsx';
import { navigate, usePath } from './router.tsx';

window.__motion = true;

function Redirect({ to }: { to: string }) {
  useEffect(() => navigate(to), [to]);
  return null;
}

function AppRoutes({ path }: { path: string }) {
  const { role, setRole, hasChosenRole } = useWallet();
  // Opening a role's page picks that role, and the app remembers it.
  const routeRole = path.startsWith('/shop') ? 'shop' : path === '/buyer' ? 'buyer' : path === '/repairer' ? 'repairer' : null;
  useEffect(() => { if (routeRole && (routeRole !== role || !hasChosenRole)) setRole(routeRole); }, [routeRole, role, hasChosenRole, setRole]);
  const home = { shop: '/shop', buyer: '/buyer', repairer: '/repairer' }[role];
  const onRole = (r: typeof role) => { setRole(r); navigate({ shop: '/shop', buyer: '/buyer', repairer: '/repairer' }[r]); };
  let page;
  const live = CONFIG.ready;
  const m = path.match(/^\/shop\/pass\/(\d+)$/);
  if (path === '/' && (!hasChosenRole || !live)) return (<><PublicHeader /><main id="main" tabIndex={-1}><RoleChoice onPick={onRole} /></main></>);
  if (!live && path !== '/') page = <NotLive what={{ shop: 'Shop', buyer: 'Buyer', repairer: 'Repairer' }[role]} />;
  else if (path === '/') page = live ? <Redirect to={home} /> : <RoleChoice onPick={onRole} />;
  else if (path === '/shop') page = <ShopHome />;
  else if (path === '/shop/new') page = <ShopNew />;
  else if (m) page = <ShopPass id={Number(m[1])} />;
  else if (path === '/buyer') page = <BuyerHome />;
  else if (path === '/repairer') page = <RepairerHome />;
  else page = <div className="wrap screen"><div className="notice">That page does not exist.</div></div>;
  return (<><AppHeader path={path} onRole={onRole} /><main id="main" tabIndex={-1}>{page}</main></>);
}

/** The verify page works without a role: show the app header if one is chosen, otherwise the plain header. */
function VerifyHeader() {
  const { hasChosenRole, setRole } = useWallet();
  return hasChosenRole ? <AppHeader path="/verify" onRole={(r) => { setRole(r); navigate({ shop: '/shop', buyer: '/buyer', repairer: '/repairer' }[r]); }} /> : <PublicHeader />;
}

function Root() {
  const path = usePath();
  useEffect(() => {
    document.title = path.startsWith('/p/') ? 'Pass · GadgetPass' : path === '/verify' ? 'Verify a gadget · GadgetPass' : path === '/docs' ? 'Docs · GadgetPass' : path === '/privacy' ? 'Privacy · GadgetPass' : 'App · GadgetPass';
  }, [path]);
  const pm = path.match(/^\/p\/(\d+)$/);
  return (
    <WalletProvider>
      <a className="skip" href="#main" onClick={(e) => { e.preventDefault(); document.getElementById('main')?.focus(); }}>Skip to content</a>
      {path === '/docs' || path === '/privacy' ? (<><PublicHeader /><main id="main" tabIndex={-1}>{path === '/docs' ? <Docs /> : <Privacy />}</main></>)
        : !CONFIG.ready && (pm || path === '/verify') ? (<><PublicHeader /><main id="main" tabIndex={-1}><NotLive what={pm ? 'Pass' : 'Check a pass'} /></main></>)
        : pm ? (<><PublicHeader /><main id="main" tabIndex={-1}><PublicPass key={pm[1]} id={Number(pm[1])} /></main></>)
        : path === '/verify' ? (<><VerifyHeader /><main id="main" tabIndex={-1}><Verify /></main></>)
        : <AppRoutes path={path} />}
      <Footer />
    </WalletProvider>
  );
}

createRoot(document.getElementById('root')!).render(<StrictMode><Root /></StrictMode>);
