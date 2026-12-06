import qrcode from 'qrcode-generator';

/** A QR code as an SVG string (dark modules only, white quiet zone), plus the module count. */
export function qrSvg(text: string, opts: { quiet?: number } = {}): { svg: string; modules: number } {
  const qr = qrcode(0, 'L');
  qr.addData(text, 'Byte');
  qr.make();
  const n = qr.getModuleCount();
  const q = opts.quiet ?? 2;
  let d = '';
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (qr.isDark(r, c)) d += `M${c + q} ${r + q}h1v1h-1z`;
  const size = n + q * 2;
  return { modules: n, svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" shape-rendering="crispEdges" role="img" aria-label="QR code for this pass"><rect width="${size}" height="${size}" fill="#fff"/><path d="${d}" fill="#111"/></svg>` };
}
