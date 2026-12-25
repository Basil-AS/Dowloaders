// Рисует иконки расширения (основную и состояния тулбара) из SVG: node scripts/icons.mjs
import { chromium } from 'playwright-core';
import fs from 'node:fs';

function buildIconSvg({
  gradStart,
  gradEnd,
  pageFill,
  foldFill,
  strokeColor,
  dotColor,
  dotStroke,
  badgeSymbol,
}) {
  const dot = dotColor
    ? `<circle cx="101" cy="27" r="16" fill="${dotColor}" stroke="${dotStroke ?? '#ffffff'}" stroke-width="5"/>`
    : '';
  const symbol = badgeSymbol === 'pause'
    ? `<rect x="95" y="20" width="4.2" height="14" rx="1.8" fill="#ffffff"/><rect x="102.8" y="20" width="4.2" height="14" rx="1.8" fill="#ffffff"/>`
    : badgeSymbol === 'error'
      ? `<path d="M101 19v9.5" stroke="#ffffff" stroke-width="4.2" stroke-linecap="round"/><circle cx="101" cy="33.5" r="2.3" fill="#ffffff"/>`
      : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128" width="128" height="128">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="${gradStart}"/>
      <stop offset="100%" stop-color="${gradEnd}"/>
    </linearGradient>
  </defs>
  <rect width="128" height="128" rx="28" fill="url(#bg)"/>
  <path d="M36 22h36l20 20v56a8 8 0 0 1-8 8H36a8 8 0 0 1-8-8V30a8 8 0 0 1 8-8z" fill="${pageFill}"/>
  <path d="M72 22v14a6 6 0 0 0 6 6h14z" fill="${foldFill}"/>
  <path d="M60 50v30M46 68l14 14 14-14" fill="none" stroke="${strokeColor}" stroke-width="8.5" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M44 96h32" stroke="${strokeColor}" stroke-width="7.5" stroke-linecap="round"/>
  ${dot}${symbol}
</svg>`;
}

const variants = {
  default: buildIconSvg({
    gradStart: '#10998b',
    gradEnd: '#08635a',
    pageFill: '#f5fbfa',
    foldFill: '#98d6cd',
    strokeColor: '#0a7166',
  }),
  idle: buildIconSvg({
    gradStart: '#768496',
    gradEnd: '#525f70',
    pageFill: '#eef2f6',
    foldFill: '#c4ceda',
    strokeColor: '#566476',
  }),
  active: buildIconSvg({
    gradStart: '#14a77a',
    gradEnd: '#096e50',
    pageFill: '#f4fcf9',
    foldFill: '#95dfc4',
    strokeColor: '#0b7857',
    dotColor: '#22c55e',
    dotStroke: '#f4fcf9',
  }),
  paused: buildIconSvg({
    gradStart: '#d88918',
    gradEnd: '#a55c08',
    pageFill: '#fffbf2',
    foldFill: '#f4cf8e',
    strokeColor: '#a85d08',
    dotColor: '#f59e0b',
    dotStroke: '#fffbf2',
    badgeSymbol: 'pause',
  }),
  error: buildIconSvg({
    gradStart: '#d63b38',
    gradEnd: '#981c1a',
    pageFill: '#fff6f6',
    foldFill: '#f4b2b0',
    strokeColor: '#a52220',
    dotColor: '#ef4444',
    dotStroke: '#fff6f6',
    badgeSymbol: 'error',
  }),
};

fs.writeFileSync('public/icons/icon.svg', variants.default);
const executablePath = process.env.CHROMIUM || undefined;
const browser = await chromium.launch({ executablePath });
try {
  const page = await browser.newPage({ deviceScaleFactor: 1 });
  for (const [name, svg] of Object.entries(variants)) {
    const sizes = name === 'default' ? [16, 32, 48, 96, 128] : [16, 32, 48];
    const encoded = Buffer.from(svg).toString('base64');
    for (const n of sizes) {
      await page.setViewportSize({ width: n, height: n });
      await page.setContent(
        `<body style="margin:0;background:transparent"><img src="data:image/svg+xml;base64,${encoded}" width="${n}" height="${n}"></body>`,
      );
      const outPath = name === 'default' ? `public/icons/${n}.png` : `public/icons/${name}-${n}.png`;
      await page.screenshot({ path: outPath, omitBackground: true });
    }
  }
} finally {
  await browser.close();
}
console.log('Generated toolbar icons for variants:', Object.keys(variants).join(', '));
