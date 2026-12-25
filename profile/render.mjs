import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { processAvatar } from './lib/avatar.mjs';
import { buildEmbeddedFontCss } from './lib/font.mjs';
import { renderIcon } from './lib/icons.mjs';
import { textToBitmap } from './lib/pixel-font.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const configPath = path.join(__dirname, 'config.json');
const dataPath = path.join(__dirname, 'data', 'github.json');
const cardsDir = path.join(__dirname, 'cards');
const readmePath = path.join(rootDir, 'README.md');

const esc = (s) =>
  String(s)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shortHash(text) {
  return crypto.createHash('sha1').update(text).digest('hex').slice(0, 7);
}

function formatDateShort(iso) {
  if (!iso) return '—';
  const d = new Date(`${iso}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  });
}

function formatDateRange(start, end) {
  if (!start || !end) return 'No active streak';
  const s = new Date(`${start}T00:00:00Z`);
  const e = new Date(`${end}T00:00:00Z`);
  const fmt = (d, yr) =>
    d.toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      ...(yr ? { year: 'numeric' } : {}),
      timeZone: 'UTC',
    });
  if (start === end) return fmt(s, true);
  return `${fmt(s, s.getUTCFullYear() !== e.getUTCFullYear())} – ${fmt(e, true)}`;
}

function wrapText(text, maxChars, maxLines = 2) {
  const words = String(text).split(/\s+/);
  const lines = [];
  let cur = '';
  for (const word of words) {
    const candidate = cur ? `${cur} ${word}` : word;
    if (candidate.length <= maxChars) {
      cur = candidate;
    } else {
      if (cur) lines.push(cur);
      cur = word;
      if (lines.length === maxLines - 1) break;
    }
  }
  const usedWords = lines.join(' ').split(/\s+/).filter(Boolean).length;
  const remaining = words.slice(usedWords).join(' ');
  if (remaining) {
    const tail =
      remaining.length > maxChars
        ? `${remaining.slice(0, Math.max(1, maxChars - 1)).trimEnd()}…`
        : remaining;
    lines.push(tail);
  } else if (cur && lines.length < maxLines) {
    lines.push(cur);
  }
  return lines.slice(0, maxLines);
}

/**
 * Largest-remainder rounding so the 10x10 language grid always sums to exactly 100 cells.
 */
function allocate100(languages) {
  if (!languages.length) return [];
  const top = languages.slice(0, 5);
  const restPct = languages.slice(5).reduce((s, l) => s + l.percent, 0);
  const items =
    restPct > 0.4
      ? [...top, { name: 'Other', percent: restPct }]
      : top.length
        ? top
        : languages;

  const totalPct = items.reduce((s, l) => s + l.percent, 0) || 1;
  const normalized = items.map((l) => ({
    ...l,
    percent: (l.percent / totalPct) * 100,
  }));

  const raw = normalized.map((l) => (l.percent / 100) * 100);
  const floors = raw.map((v) => Math.floor(v));
  let remainder = 100 - floors.reduce((a, b) => a + b, 0);

  const order = raw
    .map((v, i) => ({ i, frac: v - floors[i] }))
    .sort((a, b) => b.frac - a.frac);
  for (let k = 0; k < remainder; k++) {
    floors[order[k % order.length].i] += 1;
  }

  return normalized.map((l, i) => ({ ...l, cells: floors[i] }));
}

function buildSampleData() {
  const rng = mulberry32(20261225);
  const end = new Date('2026-12-25T00:00:00Z');
  const start = new Date(end);
  start.setUTCDate(start.getUTCDate() - 370);
  while (start.getUTCDay() !== 0) {
    start.setUTCDate(start.getUTCDate() + 1);
  }

  const weeks = [];
  const cursor = new Date(start);
  let total = 0;
  let dayIndex = 0;
  const streakStartIdx = 212;
  const streakEndIdx = 229; // 18-day sample streak

  while (cursor <= end) {
    const contributionDays = [];
    for (let d = 0; d < 7 && cursor <= end; d++) {
      const iso = cursor.toISOString().slice(0, 10);
      const inLongest = dayIndex >= streakStartIdx && dayIndex <= streakEndIdx;
      const inCurrent = dayIndex >= 358;
      let count = 0;
      if (inLongest || inCurrent) {
        count = 2 + Math.floor(rng() * 7);
      } else {
        const roll = rng();
        if (roll > 0.56) count = 1 + Math.floor(rng() * 3);
        if (roll > 0.8) count = 4 + Math.floor(rng() * 5);
        if (roll > 0.93) count = 9 + Math.floor(rng() * 6);
      }
      const level =
        count === 0
          ? 'NONE'
          : count <= 2
            ? 'FIRST_QUARTILE'
            : count <= 5
              ? 'SECOND_QUARTILE'
              : count <= 8
                ? 'THIRD_QUARTILE'
                : 'FOURTH_QUARTILE';
      contributionDays.push({
        date: iso,
        contributionCount: count,
        contributionLevel: level,
      });
      total += count;
      cursor.setUTCDate(cursor.getUTCDate() + 1);
      dayIndex++;
    }
    if (contributionDays.length) weeks.push({ contributionDays });
  }

  const flat = weeks.flatMap((w) => w.contributionDays);
  let longest = { count: 0, start: null, end: null };
  let run = { count: 0, start: null, end: null };
  for (const day of flat) {
    if (day.contributionCount > 0) {
      run =
        run.count === 0
          ? { count: 1, start: day.date, end: day.date }
          : { count: run.count + 1, start: run.start, end: day.date };
      if (run.count >= longest.count) longest = { ...run };
    } else {
      run = { count: 0, start: null, end: null };
    }
  }
  const current = { count: 0, start: null, end: null };
  for (let i = flat.length - 1; i >= 0 && flat[i].contributionCount > 0; i--) {
    if (current.count === 0) current.end = flat[i].date;
    current.start = flat[i].date;
    current.count++;
  }

  return {
    isSample: true,
    stats: {
      commits: 412,
      prs: 28,
      issues: 14,
      stars: 19,
      repos: 18,
      followers: 12,
    },
    languages: [
      { name: 'TypeScript', percent: 46 },
      { name: 'JavaScript', percent: 26 },
      { name: 'CSS', percent: 13 },
      { name: 'HTML', percent: 9 },
      { name: 'Kotlin', percent: 6 },
    ],
    calendar: {
      totalContributions: total,
      weeks,
    },
    streaks: { longest, current },
  };
}

function levelIndex(level) {
  switch (level) {
    case 'FIRST_QUARTILE':
      return 1;
    case 'SECOND_QUARTILE':
      return 2;
    case 'THIRD_QUARTILE':
      return 3;
    case 'FOURTH_QUARTILE':
      return 4;
    default:
      return 0;
  }
}

function sampleBadge(x, y, theme) {
  return `
    <g transform="translate(${x} ${y})">
      <rect width="92" height="22" rx="5" fill="${theme.squares[0]}" stroke="${theme.border}" stroke-width="1"/>
      <rect x="8" y="8" width="6" height="6" rx="1.5" fill="${theme.squares[3]}"/>
      <text x="20" y="14.5" font-size="10" font-weight="700" fill="${theme.secondary}" letter-spacing="0.02em">Sample data</text>
    </g>
  `;
}

function cardHeader(label, meta, theme, width, { badge = false, y = 30 } = {}) {
  const rightMeta = meta
    ? `<text x="${width - (badge ? 132 : 34)}" y="${y + 11}" text-anchor="end" font-size="12" fill="${theme.secondary}">${esc(meta)}</text>`
    : '';
  return `
    <rect x="34" y="${y + 1}" width="11" height="11" rx="2.5" fill="${theme.squares[3]}"/>
    <text x="53" y="${y + 11}" font-size="12.5" font-weight="700" fill="${theme.text}" letter-spacing="0.08em">${esc(label)}</text>
    ${rightMeta}
    ${badge ? sampleBadge(width - 126, y - 4, theme) : ''}
  `;
}

/**
 * Generates CSS keyframes whose 0% frame is always the finished resting card,
 * so static thumbnailers and reduced-motion views show the complete card.
 */
function buildPopKeyframes(name, count, { duration = 12, scaleFrom = 0.25 } = {}) {
  const rules = [];
  const clearStart = 58;
  const clearEnd = 65;
  const buildWindowStart = 66;
  const buildWindowEnd = 91;
  const step = (buildWindowEnd - buildWindowStart) / Math.max(1, count);

  for (let i = 0; i < count; i++) {
    const c0 = (clearStart + (i / Math.max(1, count)) * 2.5).toFixed(2);
    const c1 = (clearEnd + (i / Math.max(1, count)) * 1.2).toFixed(2);
    const b0 = (buildWindowStart + i * step).toFixed(2);
    const bMid = Math.min(94, Number(b0) + 3.2).toFixed(2);
    const b1 = Math.min(96, Number(b0) + 5.2).toFixed(2);
    rules.push(
      `@keyframes ${name}_${i}{` +
        `0%,${c0}%{opacity:1;transform:scale(1)}` +
        `${c1}%,${b0}%{opacity:0;transform:scale(${scaleFrom})}` +
        `${bMid}%{opacity:1;transform:scale(1.12)}` +
        `${b1}%,100%{opacity:1;transform:scale(1)}` +
        `}`
    );
    rules.push(
      `.${name}-${i}{transform-box:fill-box;transform-origin:center;animation:${name}_${i} ${duration}s ease-in-out infinite}`
    );
  }
  return rules.join('\n');
}

async function wrapSvg({ width, height, theme, fontText, css, body, title }) {
  const fontCss = await buildEmbeddedFontCss(fontText, [400, 700]);
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="${esc(title)}">
  <title>${esc(title)}</title>
  <style><![CDATA[
    ${fontCss}
    text { font-family: 'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, monospace; }
    ${css}
    @media (prefers-reduced-motion: reduce) {
      *, *::before, *::after { animation: none !important; transition: none !important; }
    }
  ]]></style>
  <rect x="0.75" y="0.75" width="${width - 1.5}" height="${height - 1.5}" rx="16" fill="${theme.card}" stroke="${theme.border}" stroke-width="1.5"/>
  ${body}
</svg>
`;
}

// 1. Header (1280x420)
async function renderHeader(config, avatarGrid, mode) {
  const theme = config.theme[mode];
  const W = 1280;
  const H = 420;
  const duration = 12;

  // Left: 40x40 rounded-square avatar portrait
  const gridN = avatarGrid.length;
  const avCell = 8;
  const avGap = 1;
  const avStep = avCell + avGap;
  const avOriginX = 34;
  const avOriginY = 30;
  const avatarBuckets = 16;

  let avatarRects = '';
  for (let y = 0; y < gridN; y++) {
    for (let x = 0; x < gridN; x++) {
      const level = avatarGrid[y][x];
      const rx = avOriginX + x * avStep;
      const ry = avOriginY + y * avStep;
      let fill = theme.squares[0];
      if (level >= 0) {
        // Light mode maps darker photo tones to deeper reds; dark mode maps brighter skin tones to glowing coral.
        const shadeIdx = mode === 'light' ? 6 - level : level;
        fill = theme.avatarShades[shadeIdx];
      }
      const dist = Math.hypot(x - gridN / 2, y - gridN / 2) / (gridN * 0.72);
      const bucket = Math.min(avatarBuckets - 1, Math.floor(dist * avatarBuckets));
      avatarRects += `<rect class="av-${bucket}" x="${rx}" y="${ry}" width="${avCell}" height="${avCell}" rx="2" fill="${fill}"/>`;
    }
  }

  // Right: 5x7 pixel font name on a padded contribution graph grid
  const bitmap = textToBitmap(config.name.slice(0, 8));
  const cols = bitmap[0].length + 2;
  const rows = bitmap.length + 2;
  const rightX = 432;
  const rightW = W - rightX - 38;
  const step = Math.floor(rightW / cols);
  const cell = Math.max(10, step - 4);
  const gridW = cols * step - (step - cell);
  const gridX = rightX + Math.floor((rightW - gridW) / 2);
  const gridY = 98;
  const rng = mulberry32(4242);

  let nameRects = '';
  const nameCss = [];
  const colBuckets = Math.min(cols, 24);

  for (let c = 0; c < cols; c++) {
    const colBucket = Math.floor((c / Math.max(1, cols - 1)) * (colBuckets - 1));
    const tOn = (66 + (c / Math.max(1, cols - 1)) * 20).toFixed(2);
    const tDone = Math.min(93, Number(tOn) + 3.5).toFixed(2);
    const sweepStart = (18 + (c / Math.max(1, cols - 1)) * 20).toFixed(2);
    const sweepMid = (Number(sweepStart) + 3.5).toFixed(2);
    const sweepEnd = (Number(sweepStart) + 7.5).toFixed(2);
    const sheenColor = mode === 'light' ? '#FF7B73' : '#FFE4E1';
    const litColor = mode === 'light' ? theme.squares[3] : theme.squares[4];

    if (!nameCss[colBucket]) {
      nameCss[colBucket] =
        `@keyframes nm_on_${colBucket}{` +
        `0%,${sweepStart}%{fill:${litColor};opacity:1;transform:scale(1)}` +
        `${sweepMid}%{fill:${sheenColor};opacity:1;transform:scale(1.06)}` +
        `${sweepEnd}%,49%{fill:${litColor};opacity:1;transform:scale(1)}` +
        `55%,${tOn}%{fill:${theme.squares[2]};opacity:0.48;transform:scale(0.92)}` +
        `${tDone}%,100%{fill:${litColor};opacity:1;transform:scale(1)}` +
        `}\n` +
        `.nm-on-${colBucket}{transform-box:fill-box;transform-origin:center;animation:nm_on_${colBucket} ${duration}s ease-in-out infinite}`;
    }

    for (let r = 0; r < rows; r++) {
      const gx = gridX + c * step;
      const gy = gridY + r * step;
      const isName =
        r > 0 && r <= bitmap.length && c > 0 && c <= bitmap[0].length
          ? bitmap[r - 1][c - 1]
          : false;

      if (isName) {
        nameRects += `<rect class="nm-on-${colBucket}" x="${gx}" y="${gy}" width="${cell}" height="${cell}" rx="3.5" fill="${litColor}"/>`;
      } else {
        const randIdx = rng() > 0.72 ? 3 : rng() > 0.45 ? 2 : rng() > 0.2 ? 1 : 0;
        const graphBucket = (c + r) % 4;
        nameRects += `<rect class="nm-bg-${graphBucket}" x="${gx}" y="${gy}" width="${cell}" height="${cell}" rx="3.5" fill="${theme.squares[0]}" data-g="${randIdx}"/>`;
      }
    }
  }

  // Background noise cells transition from empty to random graph during build phase, then settle back to empty.
  const bgCss = [0, 1, 2, 3]
    .map((b) => {
      const shade = theme.squares[b === 0 ? 1 : b === 1 ? 2 : b === 2 ? 1 : 3];
      const end = (68 + b * 4.5).toFixed(1);
      return `@keyframes nm_bg_${b}{
        0%,49%{fill:${theme.squares[0]};opacity:0.95}
        54%,${end}%{fill:${shade};opacity:0.85}
        ${(Number(end) + 5).toFixed(1)}%,100%{fill:${theme.squares[0]};opacity:0.95}
      }
      .nm-bg-${b}{animation:nm_bg_${b} ${duration}s ease-in-out infinite}`;
    })
    .join('\n');

  const metaLineY = gridY + rows * step + 48;
  const roleLines = wrapText(config.role, 72, 2);
  const roleSvg = roleLines
    .map(
      (line, idx) =>
        `<text x="${rightX}" y="${metaLineY + idx * 24}" font-size="15.5" font-weight="400" fill="${theme.text}">${esc(line)}</text>`
    )
    .join('');

  const bottomY = metaLineY + roleLines.length * 24 + 26;
  const topLabel = `@${config.username}`;
  const locText = config.location;
  const fontText = `${config.username} ${config.name} ${config.role} ${locText} PROFILE 40x40`;

  const body = `
    <rect x="${avOriginX - 10}" y="${avOriginY - 10}" width="${gridN * avStep + 19}" height="${gridN * avStep + 19}" rx="12" fill="${theme.card}" stroke="${theme.border}" stroke-width="1"/>
    ${avatarRects}
    <rect x="${rightX}" y="44" width="10" height="10" rx="2.5" fill="${theme.squares[3]}"/>
    <text x="${rightX + 18}" y="53" font-size="12" font-weight="700" fill="${theme.secondary}" letter-spacing="0.08em">PROFILE</text>
    <text x="${W - 38}" y="53" text-anchor="end" font-size="12" fill="${theme.secondary}">${esc(topLabel)}</text>
    <line x1="${rightX}" y1="70" x2="${W - 38}" y2="70" stroke="${theme.border}" stroke-width="1"/>
    ${nameRects}
    ${roleSvg}
    <g transform="translate(${rightX} ${bottomY})">
      ${renderIcon('pin', { x: 0, y: -13, size: 15, color: theme.squares[3] })}
      <text x="22" y="0" font-size="13" fill="${theme.secondary}">${esc(locText)}</text>
    </g>
    <rect x="${W - 118}" y="${bottomY - 14}" width="80" height="20" rx="5" fill="${theme.squares[0]}" stroke="${theme.border}" stroke-width="1"/>
    <text x="${W - 78}" y="${bottomY - 0.5}" text-anchor="middle" font-size="10.5" fill="${theme.secondary}">40×40 grid</text>
  `;

  const css = `${buildPopKeyframes('av', avatarBuckets, { duration, scaleFrom: 0.35 })}\n${nameCss.filter(Boolean).join('\n')}\n${bgCss}`;

  return wrapSvg({
    width: W,
    height: H,
    theme,
    fontText: `${fontText}×`,
    css,
    body,
    title: `${config.name} — ${config.role}`,
  });
}

// 2. About: git log --graph panel (1280x292)
async function renderAbout(config, mode) {
  const theme = config.theme[mode];
  const W = 1280;
  const rows = config.about;
  const rowH = 48;
  const startY = 82;
  const H = startY + rows.length * rowH + 26;
  const duration = 11;

  const lineX = 54;
  const lineH = (rows.length - 1) * rowH;

  let textCollect = 'ABOUT git log --graph --oneline --decorate (HEAD -> main) ';
  let rowsSvg = '';
  const cssParts = [
    `@keyframes lineDraw{` +
      `0%,58%{stroke-dashoffset:0;opacity:1}` +
      `64%,66%{stroke-dashoffset:${lineH};opacity:0}` +
      `88%,100%{stroke-dashoffset:0;opacity:1}` +
      `}` +
      `.branch-line{stroke-dasharray:${lineH};stroke-dashoffset:0;animation:lineDraw ${duration}s ease-in-out infinite}`,
  ];

  rows.forEach((entry, idx) => {
    const hash = shortHash(`${entry.message}|${entry.date}`);
    const y = startY + idx * rowH + 20;
    const isHead = idx === 0;
    const headTag = isHead ? ' (HEAD -> main)' : '';
    const b0 = (66 + idx * 5.2).toFixed(1);
    const b1 = (Number(b0) + 4.5).toFixed(1);
    const c0 = (58 + idx * 1.2).toFixed(1);
    const c1 = (Number(c0) + 4).toFixed(1);

    cssParts.push(
      `@keyframes row_${idx}{` +
        `0%,${c0}%{opacity:1;transform:translateX(0)}` +
        `${c1}%,${b0}%{opacity:0;transform:translateX(-10px)}` +
        `${b1}%,100%{opacity:1;transform:translateX(0)}` +
        `}` +
        `.git-row-${idx}{animation:row_${idx} ${duration}s ease-out infinite}`
    );

    const nodeFill = isHead ? theme.squares[3] : theme.squares[1];
    const nodeStroke = isHead ? theme.squares[4] : theme.squares[3];
    const msgX = isHead ? 286 : 154;

    textCollect += `${hash} ${entry.message} ${entry.date}${headTag} `;
    rowsSvg += `
      <g class="git-row-${idx}">
        <rect x="${lineX - 6}" y="${y - 10}" width="12" height="12" rx="3" fill="${nodeFill}" stroke="${nodeStroke}" stroke-width="1.5"/>
        <text x="80" y="${y}" font-size="13.5" font-weight="700" fill="${theme.squares[3]}">${esc(hash)}</text>
        ${
          isHead
            ? `<rect x="150" y="${y - 15}" width="124" height="21" rx="5" fill="${theme.squares[0]}" stroke="${theme.squares[3]}" stroke-width="1"/>
               <text x="212" y="${y - 0.5}" text-anchor="middle" font-size="11" font-weight="700" fill="${theme.squares[3]}">HEAD -&gt; main</text>`
            : ''
        }
        <text x="${msgX}" y="${y}" font-size="14" fill="${theme.text}">${esc(entry.message)}</text>
        <text x="${W - 38}" y="${y}" text-anchor="end" font-size="12.5" fill="${theme.secondary}">${esc(entry.date)}</text>
      </g>
    `;
  });

  const body = `
    ${cardHeader('ABOUT', 'git log --graph --oneline --decorate', theme, W)}
    <line x1="34" y1="62" x2="${W - 34}" y2="62" stroke="${theme.border}" stroke-width="1"/>
    <line class="branch-line" x1="${lineX}" y1="${startY + 20}" x2="${lineX}" y2="${startY + 20 + lineH}" stroke="${theme.squares[2]}" stroke-width="2.5" stroke-linecap="round"/>
    ${rowsSvg}
  `;

  return wrapSvg({
    width: W,
    height: H,
    theme,
    fontText: textCollect,
    css: cssParts.join('\n'),
    body,
    title: 'About — git log',
  });
}

// 3. Stack: 8 square tiles per row, flipping in one by one
async function renderStack(config, mode) {
  const theme = config.theme[mode];
  const W = 1280;
  const cols = 8;
  const items = config.stack.slice(0, 16);
  const rows = Math.ceil(items.length / cols);
  const padX = 34;
  const gap = 14;
  const tileW = Math.floor((W - padX * 2 - gap * (cols - 1)) / cols);
  const tileH = 104;
  const startY = 76;
  const H = startY + rows * tileH + (rows - 1) * gap + 30;
  const duration = 12;

  const cssParts = [];
  let tilesSvg = '';
  let textCollect = `STACK ${items.length} tools · 8×${rows} `;

  items.forEach((item, idx) => {
    const r = Math.floor(idx / cols);
    const c = idx % cols;
    const x = padX + c * (tileW + gap);
    const y = startY + r * (tileH + gap);
    const b0 = (66 + idx * 1.4).toFixed(2);
    const bMid = (Number(b0) + 2.2).toFixed(2);
    const b1 = (Number(b0) + 4.4).toFixed(2);
    const c0 = (58 + idx * 0.35).toFixed(2);
    const c1 = (Number(c0) + 3.5).toFixed(2);

    cssParts.push(
      `@keyframes flip_${idx}{` +
        `0%,${c0}%{opacity:1;transform:scaleX(1)}` +
        `${c1}%,${b0}%{opacity:0;transform:scaleX(0.05)}` +
        `${bMid}%{opacity:0.9;transform:scaleX(0.35)}` +
        `${b1}%,100%{opacity:1;transform:scaleX(1)}` +
        `}` +
        `.tile-${idx}{transform-box:fill-box;transform-origin:center;animation:flip_${idx} ${duration}s ease-in-out infinite}`
    );

    textCollect += `${item.name} `;
    const iconColor = mode === 'light' ? theme.text : theme.text;
    const cornerFill = theme.squares[(idx % 3) + 1];

    tilesSvg += `
      <g class="tile-${idx}">
        <rect x="${x}" y="${y}" width="${tileW}" height="${tileH}" rx="12" fill="${theme.card}" stroke="${theme.border}" stroke-width="1.2"/>
        <rect x="${x + 10}" y="${y + 10}" width="6" height="6" rx="1.5" fill="${cornerFill}"/>
        ${renderIcon(item.icon, {
          x: x + Math.round((tileW - 34) / 2),
          y: y + 24,
          size: 34,
          color: iconColor,
        })}
        <text x="${x + tileW / 2}" y="${y + tileH - 18}" text-anchor="middle" font-size="12" font-weight="700" fill="${theme.text}">${esc(item.name)}</text>
      </g>
    `;
  });

  const body = `
    ${cardHeader('STACK', `${items.length} tools · 8×${rows}`, theme, W)}
    <line x1="34" y1="62" x2="${W - 34}" y2="62" stroke="${theme.border}" stroke-width="1"/>
    ${tilesSvg}
  `;

  return wrapSvg({
    width: W,
    height: H,
    theme,
    fontText: textCollect,
    css: cssParts.join('\n'),
    body,
    title: 'Tech stack',
  });
}

// 4. Stats (630x356, half width)
async function renderStats(config, data, mode) {
  const theme = config.theme[mode];
  const W = 630;
  const H = 356;
  const duration = 13;

  const entries = [
    { label: 'Commits', value: data.stats.commits },
    { label: 'PRs', value: data.stats.prs },
    { label: 'Issues', value: data.stats.issues },
    { label: 'Stars', value: data.stats.stars },
    { label: 'Repos', value: data.stats.repos },
  ];

  const maxBlocks = 10;
  const maxLog = Math.max(...entries.map((e) => Math.log10(Math.max(0, e.value) + 1)), 1);

  const areaX = 48;
  const areaW = W - areaX * 2;
  const colW = areaW / entries.length;
  const blockW = 54;
  const blockH = 15;
  const blockGap = 4;
  const baseY = 282;

  const cssParts = [];
  let colsSvg = '';
  let textCollect = 'STATS Sample data followers ';

  entries.forEach((entry, ci) => {
    const blocks =
      entry.value <= 0
        ? 0
        : Math.max(
            1,
            Math.min(
              maxBlocks,
              Math.round((Math.log10(entry.value + 1) / maxLog) * maxBlocks)
            )
          );
    const cx = areaX + ci * colW + colW / 2;
    const bx = Math.round(cx - blockW / 2);
    textCollect += `${entry.label} ${entry.value} `;

    // Faint ghost slots behind tower
    for (let bi = 0; bi < maxBlocks; bi++) {
      const by = baseY - (bi + 1) * (blockH + blockGap);
      colsSvg += `<rect x="${bx}" y="${by}" width="${blockW}" height="${blockH}" rx="3.5" fill="${theme.squares[0]}" opacity="0.48"/>`;
    }

    // Active stacked blocks dropping in
    for (let bi = 0; bi < blocks; bi++) {
      const by = baseY - (bi + 1) * (blockH + blockGap);
      const shadeIdx = Math.min(4, Math.max(1, 1 + Math.floor((bi / maxBlocks) * 3.8)));
      const b0 = (66 + ci * 3.2 + bi * 1.1).toFixed(2);
      const b1 = Math.min(93, Number(b0) + 4.2).toFixed(2);
      const c0 = (58 + ci * 0.8).toFixed(2);
      const c1 = (Number(c0) + 4.2).toFixed(2);
      const key = `blk_${ci}_${bi}`;

      cssParts.push(
        `@keyframes ${key}{` +
          `0%,${c0}%{opacity:1;transform:translateY(0)}` +
          `${c1}%,${b0}%{opacity:0;transform:translateY(-22px)}` +
          `${b1}%,100%{opacity:1;transform:translateY(0)}` +
          `}` +
          `.${key}{animation:${key} ${duration}s cubic-bezier(.22,.9,.32,1) infinite}`
      );
      colsSvg += `<rect class="${key}" x="${bx}" y="${by}" width="${blockW}" height="${blockH}" rx="3.5" fill="${theme.squares[shadeIdx]}"/>`;
    }

    const valY = baseY - blocks * (blockH + blockGap) - 10;
    const valKey = `val_${ci}`;
    const vb0 = (68 + ci * 3.2 + blocks * 1.1).toFixed(2);
    const vb1 = Math.min(95, Number(vb0) + 4).toFixed(2);
    cssParts.push(
      `@keyframes ${valKey}{` +
        `0%,58%{opacity:1}` +
        `62%,${vb0}%{opacity:0}` +
        `${vb1}%,100%{opacity:1}` +
        `}` +
        `.${valKey}{animation:${valKey} ${duration}s ease-out infinite}`
    );

    colsSvg += `
      <text class="${valKey}" x="${cx}" y="${valY}" text-anchor="middle" font-size="14" font-weight="700" fill="${theme.text}">${entry.value}</text>
      <text x="${cx}" y="${baseY + 22}" text-anchor="middle" font-size="11.5" fill="${theme.secondary}">${esc(entry.label)}</text>
    `;
  });

  const meta = data.isSample ? '' : `${data.stats.followers} followers`;
  const body = `
    ${cardHeader('STATS', meta, theme, W, { badge: data.isSample })}
    <line x1="34" y1="62" x2="${W - 34}" y2="62" stroke="${theme.border}" stroke-width="1"/>
    ${colsSvg}
    <text x="${W / 2}" y="${H - 16}" text-anchor="middle" font-size="10.5" fill="${theme.secondary}">Log scale · max 10 blocks per tower</text>
  `;

  return wrapSvg({
    width: W,
    height: H,
    theme,
    fontText: `${textCollect} Log scale · max 10 blocks per tower`,
    css: cssParts.join('\n'),
    body,
    title: 'GitHub Stats',
  });
}

// 5. Languages: 10x10 grid where each square is 1% (630x356, half width)
async function renderLanguages(config, data, mode) {
  const theme = config.theme[mode];
  const palette = config.languagePalette[mode];
  const W = 630;
  const H = 356;
  const duration = 12;

  const allocated = allocate100(data.languages);
  const gridCells = [];
  allocated.forEach((lang, li) => {
    const color = palette[li % palette.length];
    for (let k = 0; k < lang.cells; k++) {
      gridCells.push({ color, name: lang.name });
    }
  });

  const cell = 20;
  const gap = 4;
  const step = cell + gap;
  const gx0 = 36;
  const gy0 = 86;
  const buckets = 20;

  let rects = '';
  for (let i = 0; i < 100; i++) {
    const r = Math.floor(i / 10);
    const c = i % 10;
    const x = gx0 + c * step;
    const y = gy0 + r * step;
    const fill = gridCells[i]?.color ?? theme.squares[0];
    const bucket = Math.floor((i / 100) * buckets);
    rects += `<rect class="lg-${bucket}" x="${x}" y="${y}" width="${cell}" height="${cell}" rx="4" fill="${fill}"/>`;
  }

  let legend = '';
  let textCollect = 'LANGUAGES 1 square = 1% Sample data ';
  const lx = gx0 + 10 * step + 34;
  const ly0 = 104;
  const rowStep = 38;

  allocated.forEach((lang, li) => {
    const color = palette[li % palette.length];
    const y = ly0 + li * rowStep;
    const pctStr = `${lang.cells}%`;
    textCollect += `${lang.name} ${pctStr} `;
    legend += `
      <rect x="${lx}" y="${y - 11}" width="14" height="14" rx="3.5" fill="${color}"/>
      <text x="${lx + 24}" y="${y}" font-size="13.5" font-weight="700" fill="${theme.text}">${esc(lang.name)}</text>
      <text x="${W - 36}" y="${y}" text-anchor="end" font-size="13" fill="${theme.secondary}">${pctStr}</text>
      <line x1="${lx}" y1="${y + 13}" x2="${W - 36}" y2="${y + 13}" stroke="${theme.border}" stroke-width="0.8"/>
    `;
  });

  const body = `
    ${cardHeader('LANGUAGES', data.isSample ? '' : '1 sq = 1%', theme, W, { badge: data.isSample })}
    <line x1="34" y1="62" x2="${W - 34}" y2="62" stroke="${theme.border}" stroke-width="1"/>
    ${rects}
    ${legend}
    <text x="${gx0}" y="${gy0 + 10 * step + 18}" font-size="10.5" fill="${theme.secondary}">10×10 grid · each square = 1%</text>
  `;

  return wrapSvg({
    width: W,
    height: H,
    theme,
    fontText: `${textCollect}10×10 grid · each square = 1%`,
    css: buildPopKeyframes('lg', buckets, { duration, scaleFrom: 0.2 }),
    body,
    title: 'Top Languages',
  });
}

// 6. Streak: full-year contribution graph + longest streak highlight (1280x336)
async function renderStreak(config, data, mode) {
  const theme = config.theme[mode];
  const W = 1280;
  const H = 336;
  const duration = 14;

  const weeks = data.calendar.weeks.slice(-53);
  const longest = data.streaks.longest;
  const current = data.streaks.current;

  const cell = 13;
  const gap = 3;
  const step = cell + gap;
  const gx0 = 36;
  const gy0 = 112;
  const graphW = weeks.length * step - gap;

  const monthLabels = [];
  let prevMonth = '';
  let prevMonthX = -999;
  weeks.forEach((week, wi) => {
    const first = week.contributionDays[0];
    if (!first) return;
    const m = new Date(`${first.date}T00:00:00Z`).toLocaleDateString('en-US', {
      month: 'short',
      timeZone: 'UTC',
    });
    const mx = gx0 + wi * step;
    if (m !== prevMonth && mx - prevMonthX >= step * 3) {
      monthLabels.push({ x: mx, label: m });
      prevMonth = m;
      prevMonthX = mx;
    } else if (m !== prevMonth) {
      prevMonth = m;
    }
  });

  // Collect longest-streak days for day-by-day illumination
  const longestDates = [];
  weeks.forEach((week) => {
    week.contributionDays.forEach((day) => {
      if (longest.start && longest.end && day.date >= longest.start && day.date <= longest.end) {
        longestDates.push(day.date);
      }
    });
  });
  const longestIndex = new Map(longestDates.map((d, i) => [d, i]));

  let gridSvg = '';
  const buckets = 20;
  const cssParts = [buildPopKeyframes('st', buckets, { duration, scaleFrom: 0.3 })];

  const highlightStroke = mode === 'light' ? '#1E0B0C' : '#FBF3EC';
  const streakCount = Math.max(1, longestDates.length);

  weeks.forEach((week, wi) => {
    const bucket = Math.floor((wi / Math.max(1, weeks.length)) * buckets);
    week.contributionDays.forEach((day, di) => {
      const x = gx0 + wi * step;
      const y = gy0 + di * step;
      const lv = levelIndex(day.contributionLevel);
      const fill = theme.squares[lv];
      gridSvg += `<rect class="st-${bucket}" x="${x}" y="${y}" width="${cell}" height="${cell}" rx="2.5" fill="${fill}"/>`;

      if (longestIndex.has(day.date)) {
        const si = longestIndex.get(day.date);
        const s0 = (76 + (si / streakCount) * 16).toFixed(2);
        const s1 = Math.min(95, Number(s0) + 2.2).toFixed(2);
        const key = `ls_${si}`;
        cssParts.push(
          `@keyframes ${key}{` +
            `0%,57%{opacity:1}` +
            `62%,${s0}%{opacity:0}` +
            `${s1}%,100%{opacity:1}` +
            `}` +
            `.${key}{animation:${key} ${duration}s ease-out infinite}`
        );
        gridSvg += `<rect class="${key}" x="${x - 0.5}" y="${y - 0.5}" width="${cell + 1}" height="${cell + 1}" rx="3" fill="none" stroke="${highlightStroke}" stroke-width="1.8"/>`;
      }
    });
  });

  const monthsSvg = monthLabels
    .map(
      (m) =>
        `<text x="${m.x}" y="${gy0 - 10}" font-size="10.5" fill="${theme.secondary}">${esc(m.label)}</text>`
    )
    .join('');

  // Legend under graph
  const legY = gy0 + 7 * step + 26;
  const legendSvg = `
    <text x="${gx0}" y="${legY + 10}" font-size="11" fill="${theme.secondary}">Highlighted border marks longest streak</text>
    <text x="${gx0 + graphW - 122}" y="${legY + 10}" font-size="10.5" fill="${theme.secondary}">Less</text>
    ${theme.squares
      .map(
        (c, i) =>
          `<rect x="${gx0 + graphW - 88 + i * 14}" y="${legY}" width="11" height="11" rx="2" fill="${c}"/>`
      )
      .join('')}
    <text x="${gx0 + graphW - 14}" y="${legY + 10}" font-size="10.5" fill="${theme.secondary}">More</text>
  `;

  // Right stats column
  const panelX = gx0 + graphW + 34;
  const panelW = W - panelX - 34;
  const allDays = weeks.flatMap((w) => w.contributionDays);
  const yearRange =
    allDays.length >= 2
      ? `${formatDateShort(allDays[0].date)} – ${formatDateShort(allDays[allDays.length - 1].date)}`
      : 'Past year';

  const statBoxes = [
    {
      label: 'TOTAL CONTRIBUTIONS',
      value: String(data.calendar.totalContributions),
      sub: yearRange,
    },
    {
      label: 'CURRENT STREAK',
      value: `${current.count} days`,
      sub: formatDateRange(current.start, current.end),
    },
    {
      label: 'LONGEST STREAK',
      value: `${longest.count} days`,
      sub: formatDateRange(longest.start, longest.end),
    },
  ];

  let boxesSvg = '';
  let textCollect = 'STREAK Sample data 53 weeks Less More Highlighted border marks longest streak ';
  monthLabels.forEach((m) => (textCollect += `${m.label} `));

  statBoxes.forEach((box, i) => {
    const by = 82 + i * 76;
    const isHighlight = i === 2;
    textCollect += `${box.label} ${box.value} ${box.sub} `;
    boxesSvg += `
      <rect x="${panelX}" y="${by}" width="${panelW}" height="64" rx="10" fill="${theme.card}" stroke="${isHighlight ? theme.squares[3] : theme.border}" stroke-width="${isHighlight ? 1.5 : 1}"/>
      <rect x="${panelX + 14}" y="${by + 14}" width="6" height="6" rx="1.5" fill="${isHighlight ? theme.squares[3] : theme.squares[2]}"/>
      <text x="${panelX + 26}" y="${by + 21}" font-size="10.5" font-weight="700" fill="${theme.secondary}" letter-spacing="0.06em">${esc(box.label)}</text>
      <text x="${panelX + 14}" y="${by + 48}" font-size="21" font-weight="700" fill="${theme.text}">${esc(box.value)}</text>
      <text x="${panelX + panelW - 14}" y="${by + 47}" text-anchor="end" font-size="10.5" fill="${theme.secondary}">${esc(box.sub)}</text>
    `;
  });

  const body = `
    ${cardHeader('STREAK', data.isSample ? '' : '53 weeks', theme, W, { badge: data.isSample })}
    <line x1="34" y1="62" x2="${W - 34}" y2="62" stroke="${theme.border}" stroke-width="1"/>
    ${monthsSvg}
    ${gridSvg}
    ${legendSvg}
    ${boxesSvg}
  `;

  return wrapSvg({
    width: W,
    height: H,
    theme,
    fontText: textCollect,
    css: cssParts.join('\n'),
    body,
    title: 'Contribution Streak',
  });
}

// 7a. Projects Heading Card (1280x74)
async function renderProjectsHeading(config, mode) {
  const theme = config.theme[mode];
  const W = 1280;
  const H = 74;
  const duration = 10;

  let dots = '';
  const cssParts = [];
  for (let i = 0; i < 8; i++) {
    const shade = theme.squares[i % 5];
    const b0 = (68 + i * 2.5).toFixed(1);
    const b1 = (Number(b0) + 3.5).toFixed(1);
    cssParts.push(
      `@keyframes pd_${i}{0%,58%{opacity:1;transform:scale(1)}63%,${b0}%{opacity:0.25;transform:scale(0.6)}${b1}%,100%{opacity:1;transform:scale(1)}}.pd-${i}{transform-box:fill-box;transform-origin:center;animation:pd_${i} ${duration}s ease-in-out infinite}`
    );
    dots += `<rect class="pd-${i}" x="${W - 170 + i * 17}" y="30" width="12" height="12" rx="3" fill="${shade}"/>`;
  }

  const label = 'PROJECTS';
  const sub = `${config.projects.length} featured repositories`;
  const body = `
    <rect x="34" y="30" width="12" height="12" rx="3" fill="${theme.squares[3]}"/>
    <text x="56" y="41" font-size="14" font-weight="700" fill="${theme.text}" letter-spacing="0.09em">${label}</text>
    <text x="158" y="41" font-size="12.5" fill="${theme.secondary}">${esc(sub)}</text>
    ${dots}
  `;

  return wrapSvg({
    width: W,
    height: H,
    theme,
    fontText: `${label} ${sub}`,
    css: cssParts.join('\n'),
    body,
    title: 'Featured Projects',
  });
}

// 7b. Individual Project Card (630x214)
async function renderProjectCard(config, project, index, langColorMap, mode) {
  const theme = config.theme[mode];
  const palette = config.languagePalette[mode];
  const W = 630;
  const H = 214;
  const duration = 11 + (index % 3);

  const langColor = langColorMap.get(project.language) ?? palette[index % palette.length];
  const descLines = wrapText(project.description, 56, 2);

  // Top pixel progress bar squares
  let bar = '';
  const cssParts = [];
  const barCount = 12;
  for (let i = 0; i < barCount; i++) {
    const shade = theme.squares[i % 4 === 0 ? 3 : (i % 3) + 1];
    const b0 = (66 + i * 1.9).toFixed(1);
    const b1 = (Number(b0) + 3.2).toFixed(1);
    cssParts.push(
      `@keyframes pb_${i}{0%,58%{opacity:1;transform:scale(1)}63%,${b0}%{opacity:0;transform:scale(0.3)}${b1}%,100%{opacity:1;transform:scale(1)}}.pb-${i}{transform-box:fill-box;transform-origin:center;animation:pb_${i} ${duration}s ease-in-out infinite}`
    );
    bar += `<rect class="pb-${i}" x="${34 + i * 16}" y="26" width="11" height="11" rx="2.5" fill="${shade}"/>`;
  }

  let tagsSvg = '';
  let tagRight = W - 34;
  const tags = (project.tags ?? []).slice(0, 3).reverse();
  for (const tag of tags) {
    const tw = Math.max(54, tag.length * 7.8 + 20);
    const tx = tagRight - tw;
    tagsSvg += `
      <rect x="${tx}" y="158" width="${tw}" height="24" rx="6" fill="${theme.squares[0]}" stroke="${theme.border}" stroke-width="1"/>
      <text x="${tx + tw / 2}" y="174" text-anchor="middle" font-size="11" fill="${theme.secondary}">${esc(tag)}</text>
    `;
    tagRight = tx - 8;
  }

  const descSvg = descLines
    .map(
      (line, li) =>
        `<text x="34" y="${112 + li * 22}" font-size="13.5" fill="${theme.secondary}">${esc(line)}</text>`
    )
    .join('');

  const body = `
    ${bar}
    <text x="${W - 34}" y="37" text-anchor="end" font-size="16" font-weight="700" fill="${theme.squares[3]}">↗</text>
    <text x="34" y="76" font-size="21" font-weight="700" fill="${theme.text}">${esc(project.name)}</text>
    ${descSvg}
    <line x1="34" y1="146" x2="${W - 34}" y2="146" stroke="${theme.border}" stroke-width="1"/>
    <rect x="34" y="164" width="12" height="12" rx="3" fill="${langColor}"/>
    <text x="54" y="174.5" font-size="12.5" font-weight="700" fill="${theme.text}">${esc(project.language)}</text>
    ${tagsSvg}
  `;

  const fontText = `${project.name} ${project.description} ${project.language} ${(project.tags ?? []).join(' ')} ↗`;
  return wrapSvg({
    width: W,
    height: H,
    theme,
    fontText,
    css: cssParts.join('\n'),
    body,
    title: `${project.name} — ${project.description}`,
  });
}

// 8. Link Button Card (302x104)
async function renderLinkCard(config, link, index, mode) {
  const theme = config.theme[mode];
  const W = 302;
  const H = 104;
  const duration = 10 + (index % 4);

  let accentBar = '';
  const cssParts = [];
  for (let i = 0; i < 6; i++) {
    const shade = theme.squares[Math.min(4, 1 + (i % 4))];
    const b0 = (68 + i * 3.2).toFixed(1);
    const b1 = (Number(b0) + 4).toFixed(1);
    cssParts.push(
      `@keyframes lk_${i}{0%,58%{opacity:1}63%,${b0}%{opacity:0.18}${b1}%,100%{opacity:1}}.lk-${i}{animation:lk_${i} ${duration}s ease-in-out infinite}`
    );
    accentBar += `<rect class="lk-${i}" x="${22 + i * 12}" y="${H - 18}" width="8" height="6" rx="1.5" fill="${shade}"/>`;
  }

  const handleSize = link.handle.length > 20 ? 10 : 11.5;
  const body = `
    <rect x="22" y="24" width="44" height="44" rx="10" fill="${theme.squares[0]}" stroke="${theme.border}" stroke-width="1"/>
    ${renderIcon(link.icon, { x: 33, y: 35, size: 22, color: theme.squares[3] })}
    <text x="80" y="42" font-size="16" font-weight="700" fill="${theme.text}">${esc(link.name)}</text>
    <text x="80" y="61" font-size="${handleSize}" fill="${theme.secondary}">${esc(link.handle)}</text>
    <text x="${W - 22}" y="42" text-anchor="end" font-size="15" font-weight="700" fill="${theme.squares[3]}">↗</text>
    ${accentBar}
  `;

  return wrapSvg({
    width: W,
    height: H,
    theme,
    fontText: `${link.name} ${link.handle} ↗`,
    css: cssParts.join('\n'),
    body,
    title: `${link.name} — ${link.handle}`,
  });
}

// 9. Footer: git push origin main + square bar + Everything up-to-date (1280x94)
async function renderFooter(config, mode) {
  const theme = config.theme[mode];
  const W = 1280;
  const H = 94;
  const duration = 12;

  const cmd = '$ git push origin main';
  const done = 'Everything up-to-date';

  const barCount = 28;
  const barCell = 14;
  const barGap = 4;
  const barW = barCount * (barCell + barGap) - barGap;
  const barX = Math.round((W - barW) / 2);
  const barY = 40;

  let barSvg = '';
  const cssParts = [];
  for (let i = 0; i < barCount; i++) {
    const x = barX + i * (barCell + barGap);
    const shade = theme.squares[Math.min(4, 1 + Math.floor((i / barCount) * 3.8))];
    const b0 = (64 + (i / barCount) * 24).toFixed(2);
    const b1 = Math.min(92, Number(b0) + 2.5).toFixed(2);

    cssParts.push(
      `@keyframes fp_${i}{` +
        `0%,57%{fill:${shade};opacity:1}` +
        `62%,${b0}%{fill:${theme.squares[0]};opacity:0.9}` +
        `${b1}%,100%{fill:${shade};opacity:1}` +
        `}` +
        `.fp-${i}{animation:fp_${i} ${duration}s ease-out infinite}`
    );
    barSvg += `<rect class="fp-${i}" x="${x}" y="${barY}" width="${barCell}" height="${barCell}" rx="3" fill="${shade}"/>`;
  }

  cssParts.push(
    `@keyframes fd_txt{0%,57%{opacity:1}62%,88%{opacity:0.15}92%,100%{opacity:1}}.fd-done{animation:fd_txt ${duration}s ease-out infinite}`
  );

  const body = `
    <text x="36" y="52" font-size="14" font-weight="700" fill="${theme.text}">${esc(cmd)}</text>
    ${barSvg}
    <text class="fd-done" x="${W - 36}" y="52" text-anchor="end" font-size="14" font-weight="700" fill="${theme.squares[3]}">${esc(done)}</text>
  `;

  return wrapSvg({
    width: W,
    height: H,
    theme,
    fontText: `${cmd} ${done}`,
    css: cssParts.join('\n'),
    body,
    title: 'git push origin main — Everything up-to-date',
  });
}

function pictureTag(baseName, alt, width) {
  return `<picture><source media="(prefers-color-scheme: dark)" srcset="profile/cards/${baseName}-dark.svg"><img alt="${esc(alt)}" src="profile/cards/${baseName}-light.svg" width="${width}"></picture>`;
}

function buildReadme(config, data) {
  const projLinks = config.projects.map(
    (p, i) =>
      `<a href="${esc(p.url)}">${pictureTag(`project-${i + 1}`, `${p.name} — ${p.description}`, '49%')}</a>`
  );
  const socialLinks = config.links.map(
    (l, i) =>
      `<a href="${esc(l.url)}">${pictureTag(`link-${i + 1}`, `${l.name} (${l.handle})`, '23%')}</a>`
  );

  const sampleNote = data.isSample
    ? '\n<sub>Stats, languages, and streak cards currently show sample data until <code>GITHUB_TOKEN</code> runs in GitHub Actions.</sub>\n'
    : '';

  return `<p align="center">
  ${pictureTag('header', `${config.name} — ${config.role}`, '100%')}
</p>

<p align="center">
  ${pictureTag('about', 'About — git log timeline', '100%')}
</p>

<p align="center">
  ${pictureTag('stack', `Tech stack: ${config.stack.map((s) => s.name).join(', ')}`, '100%')}
</p>

<p align="center">
  ${pictureTag('stats', 'GitHub stats', '49%')}
  ${pictureTag('languages', 'Top programming languages', '49%')}
</p>

<p align="center">
  ${pictureTag('streak', 'GitHub contribution graph and streaks', '100%')}
</p>

<p align="center">
  ${pictureTag('projects-heading', 'Featured projects', '100%')}
</p>

<p align="center">
  ${projLinks[0]}
  ${projLinks[1]}
</p>

<p align="center">
  ${projLinks[2]}
  ${projLinks[3]}
</p>

<p align="center">
  ${socialLinks.join('\n  ')}
</p>

<p align="center">
  ${pictureTag('footer', 'git push origin main — Everything up-to-date', '100%')}
</p>
${sampleNote}`;
}

async function loadData() {
  try {
    const raw = await fs.readFile(dataPath, 'utf8');
    const parsed = JSON.parse(raw);
    return { ...parsed, isSample: false };
  } catch {
    console.log('No profile/data/github.json found — using sample data with "Sample data" labels.');
    return buildSampleData();
  }
}

async function main() {
  const config = JSON.parse(await fs.readFile(configPath, 'utf8'));
  const data = await loadData();
  const photoPath = path.resolve(rootDir, config.photo || 'avatar.jpg');
  const avatarGrid = await processAvatar(photoPath, 40, config.photoCrop ?? null);

  await fs.mkdir(cardsDir, { recursive: true });

  const langColorMaps = {};
  for (const mode of ['light', 'dark']) {
    const palette = config.languagePalette[mode];
    const map = new Map();
    data.languages.forEach((l, i) => map.set(l.name, palette[i % palette.length]));
    langColorMaps[mode] = map;
  }

  const jobs = [
    ['header', (mode) => renderHeader(config, avatarGrid, mode)],
    ['about', (mode) => renderAbout(config, mode)],
    ['stack', (mode) => renderStack(config, mode)],
    ['stats', (mode) => renderStats(config, data, mode)],
    ['languages', (mode) => renderLanguages(config, data, mode)],
    ['streak', (mode) => renderStreak(config, data, mode)],
    ['projects-heading', (mode) => renderProjectsHeading(config, mode)],
    ...config.projects.map((p, i) => [
      `project-${i + 1}`,
      (mode) => renderProjectCard(config, p, i, langColorMaps[mode], mode),
    ]),
    ...config.links.map((l, i) => [
      `link-${i + 1}`,
      (mode) => renderLinkCard(config, l, i, mode),
    ]),
    ['footer', (mode) => renderFooter(config, mode)],
  ];

  const written = [];
  for (const [name, renderFn] of jobs) {
    for (const mode of ['light', 'dark']) {
      const svg = await renderFn(mode);
      const outFile = path.join(cardsDir, `${name}-${mode}.svg`);
      await fs.writeFile(outFile, svg, 'utf8');
      written.push(`${name}-${mode}.svg`);
    }
  }

  await fs.writeFile(readmePath, buildReadme(config, data), 'utf8');
  console.log(
    `Rendered ${written.length} SVGs to profile/cards/ and updated README.md (${data.isSample ? 'sample data' : 'live GitHub data'}).`
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
