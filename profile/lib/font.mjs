import fs from 'node:fs/promises';
import path from 'node:path';
import { createRequire } from 'node:module';
import subsetFont from 'subset-font';

const require = createRequire(import.meta.url);
const fontDir = path.dirname(require.resolve('@fontsource/jetbrains-mono/package.json'));

const fontBuffers = new Map();

async function loadWeight(weight) {
  if (!fontBuffers.has(weight)) {
    const file = path.join(
      fontDir,
      'files',
      `jetbrains-mono-latin-${weight}-normal.woff2`
    );
    fontBuffers.set(weight, await fs.readFile(file));
  }
  return fontBuffers.get(weight);
}

/**
 * Produces @font-face CSS rules with JetBrains Mono subset to only the unique
 * characters rendered in a single SVG card, encoded as base64 data URIs.
 */
export async function buildEmbeddedFontCss(text, weights = [400, 700]) {
  const uniqueChars = [...new Set(`${text} `)].join('');
  const rules = [];

  for (const weight of weights) {
    const src = await loadWeight(weight);
    const subset = await subsetFont(src, uniqueChars, { targetFormat: 'woff2' });
    const b64 = Buffer.from(subset).toString('base64');
    rules.push(
      `@font-face{font-family:'JetBrains Mono';font-style:normal;font-weight:${weight};src:url('data:font/woff2;base64,${b64}') format('woff2');}`
    );
  }

  return rules.join('');
}
