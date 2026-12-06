import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '../styles.css';
import { Footer, Nav } from './ui.tsx';
import { Shop, Verify } from './screens.tsx';

window.__motion = true;

const path = window.location.pathname.replace(/\/$/, '');
const screen = path === '/shop' ? 'shop' : 'verify';
document.title = screen === 'shop' ? 'Shops · GadgetPass' : 'Verify a gadget · GadgetPass';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <a className="skip" href="#main">Skip to content</a>
    <Nav current={screen} />
    <main id="main">{screen === 'shop' ? <Shop /> : <Verify />}</main>
    <Footer />
  </StrictMode>,
);
