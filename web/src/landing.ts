import './styles.css';
import { initMotion, initHeroLoad, initParallax } from './motion.ts';
import { initNavMenu } from './navmenu.ts';

initMotion();
initHeroLoad();
initParallax();
initNavMenu();

// The site photos are not part of the public repository. If one is missing, hide the broken-image icon
// and leave its empty card in place.
document.querySelectorAll('img').forEach((img) => {
  const hide = () => (img.style.visibility = 'hidden');
  img.addEventListener('error', hide);
  if (img.complete && img.naturalWidth === 0) hide();
});
