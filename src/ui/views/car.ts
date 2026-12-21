/** Eigene, markenneutrale Fahrzeug-Silhouette (Kompakt-Schrägheck) mit Lichtkante und Glühen. */
export const carSvg = `<svg class="car" viewBox="0 0 420 170" aria-hidden="true">
  <defs>
    <linearGradient id="cb" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="var(--car-hi)"/><stop offset=".55" stop-color="var(--car)"/><stop offset="1" stop-color="var(--car-lo)"/></linearGradient>
    <linearGradient id="cw" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="var(--glass-hi)"/><stop offset="1" stop-color="var(--glass)"/></linearGradient>
    <radialGradient id="cg" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="#ff4f00" stop-opacity=".55"/><stop offset="1" stop-color="#ff4f00" stop-opacity="0"/></radialGradient>
    <radialGradient id="cs" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="#000" stop-opacity=".55"/><stop offset="1" stop-color="#000" stop-opacity="0"/></radialGradient>
    <radialGradient id="ch" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="#fff" stop-opacity=".9"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient>
  </defs>
  <ellipse cx="215" cy="150" rx="190" ry="14" fill="url(#cs)"/>
  <ellipse cx="215" cy="146" rx="150" ry="10" fill="url(#cg)"/>
  <path fill="url(#cb)" d="M22 112c0-13 7-20 22-22l58-8c20-17 46-33 78-38 22-3 62-4 92-2 20 1 34 7 48 20l26 26c18 3 38 8 46 16 4 4 5 10 5 16v8c0 4-3 7-7 7h-38a32 32 0 0 0-62 0H140a32 32 0 0 0-62 0H30c-5 0-8-3-8-8z"/>
  <path fill="none" stroke="var(--rim)" stroke-width="1.4" stroke-linecap="round" d="M104 82c20-17 46-33 78-38 22-3 62-4 92-2 20 1 34 7 48 20l26 26"/>
  <path fill="url(#cw)" d="M118 82c16-13 36-25 60-29 12-2 28-2 42-2l2 31z"/>
  <path fill="url(#cw)" d="M232 51c14 0 28 0 40 1 15 1 26 6 36 16l14 14h-88z"/>
  <path stroke="var(--car-line)" stroke-width="1" fill="none" d="M226 84v34M120 96h250"/>
  <path fill="#ff4f00" d="M388 100c4 1 8 3 10 6l-12 1z" opacity=".95"/>
  <ellipse cx="392" cy="104" rx="16" ry="7" fill="url(#cg)"/>
  <path fill="#e8f0ff" d="M26 98c6-3 14-5 24-6l-2 6H28z"/>
  <ellipse cx="34" cy="96" rx="22" ry="8" fill="url(#ch)" opacity=".5"/>
  <g><circle cx="109" cy="129" r="27" fill="#0b0b0c"/><circle cx="109" cy="129" r="17" fill="none" stroke="var(--rimw)" stroke-width="5"/><circle cx="109" cy="129" r="4" fill="var(--rimw)"/></g>
  <g><circle cx="313" cy="129" r="27" fill="#0b0b0c"/><circle cx="313" cy="129" r="17" fill="none" stroke="var(--rimw)" stroke-width="5"/><circle cx="313" cy="129" r="4" fill="var(--rimw)"/></g>
</svg>`;
