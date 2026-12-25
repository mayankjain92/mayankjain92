import sharp from 'sharp';

function colorDist(r1, g1, b1, r2, g2, b2) {
  return Math.hypot(r1 - r2, g1 - g2, b1 - b2);
}

/**
 * Flood-fills from the four outer borders to mark connected plain-background
 * pixels so light interior details (shirt collar, eyes, teeth) stay intact.
 */
function buildBackgroundMask(data, width, height, channels) {
  const tl = (2 * width + 2) * channels;
  const tr = (2 * width + (width - 3)) * channels;
  const br = (data[tl] + data[tr]) / 2;
  const bg = (data[tl + 1] + data[tr + 1]) / 2;
  const bb = (data[tl + 2] + data[tr + 2]) / 2;

  const isBg = new Uint8Array(width * height);
  const visited = new Uint8Array(width * height);
  const queue = new Int32Array(width * height * 2);
  let head = 0;
  let tail = 0;
  const threshold = 42;

  const tryPush = (x, y) => {
    if (x < 0 || y < 0 || x >= width || y >= height) return;
    const p = y * width + x;
    if (visited[p]) return;
    const idx = p * channels;
    const d = colorDist(data[idx], data[idx + 1], data[idx + 2], br, bg, bb);
    if (d <= threshold) {
      visited[p] = 1;
      isBg[p] = 1;
      queue[tail++] = x;
      queue[tail++] = y;
    }
  };

  for (let x = 0; x < width; x++) {
    tryPush(x, 0);
    tryPush(x, height - 1);
  }
  for (let y = 0; y < height; y++) {
    tryPush(0, y);
    tryPush(width - 1, y);
  }

  while (head < tail) {
    const x = queue[head++];
    const y = queue[head++];
    tryPush(x + 1, y);
    tryPush(x - 1, y);
    tryPush(x, y + 1);
    tryPush(x, y - 1);
  }

  return isBg;
}

function detectFaceCrop(data, width, height, channels, isBg) {
  let minY = height;
  let maxY = 0;
  for (let y = 0; y < height; y++) {
    let fg = 0;
    for (let x = 0; x < width; x++) {
      if (!isBg[y * width + x]) fg++;
    }
    if (fg > 3) {
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }

  const subjectHeight = Math.max(1, maxY - minY);
  const headScanEnd = Math.min(height - 1, Math.round(minY + subjectHeight * 0.52));
  let sumX = 0;
  let countX = 0;
  for (let y = minY; y <= headScanEnd; y++) {
    for (let x = 0; x < width; x++) {
      if (!isBg[y * width + x]) {
        sumX += x;
        countX++;
      }
    }
  }
  const centerX = countX > 0 ? sumX / countX : width / 2;

  const cropSize = Math.min(
    width,
    height,
    Math.max(Math.round(subjectHeight * 0.72), Math.round(Math.min(width, height) * 0.58))
  );
  const top = Math.max(
    0,
    Math.min(height - cropSize, Math.round(minY - cropSize * 0.08))
  );
  const left = Math.max(
    0,
    Math.min(width - cropSize, Math.round(centerX - cropSize / 2))
  );

  return { left, top, width: cropSize, height: cropSize };
}

function hasPlainBackground(data, width, height, channels) {
  const tl = (2 * width + 2) * channels;
  const tr = (2 * width + (width - 3)) * channels;
  const dist = colorDist(
    data[tl],
    data[tl + 1],
    data[tl + 2],
    data[tr],
    data[tr + 1],
    data[tr + 2]
  );
  // Check top strip consistency too so sunlit/wood backdrops aren't misread as solid cutouts.
  const tm = (2 * width + Math.floor(width / 2)) * channels;
  const distMid = colorDist(
    data[tl],
    data[tl + 1],
    data[tl + 2],
    data[tm],
    data[tm + 1],
    data[tm + 2]
  );
  return dist < 36 && distMid < 36;
}

/**
 * Converts a portrait photo into a gridSize x gridSize matrix of shade indices (0..6),
 * with -1 marking connected plain background pixels when the photo has a uniform backdrop.
 */
export async function processAvatar(photoPath, gridSize = 40, manualCrop = null) {
  const full = await sharp(photoPath)
    .rotate()
    .flatten({ background: { r: 255, g: 255, b: 255 } })
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const { width, height, channels } = full.info;
  const plainBg = hasPlainBackground(full.data, width, height, channels);
  const fullBg = plainBg ? buildBackgroundMask(full.data, width, height, channels) : null;

  let crop;
  if (manualCrop && manualCrop.width && manualCrop.height) {
    crop = {
      left: Math.max(0, Math.min(width - 1, Math.round(manualCrop.left ?? 0))),
      top: Math.max(0, Math.min(height - 1, Math.round(manualCrop.top ?? 0))),
      width: Math.min(width, Math.round(manualCrop.width)),
      height: Math.min(height, Math.round(manualCrop.height)),
    };
    if (crop.left + crop.width > width) crop.left = Math.max(0, width - crop.width);
    if (crop.top + crop.height > height) crop.top = Math.max(0, height - crop.height);
  } else if (fullBg) {
    crop = detectFaceCrop(full.data, width, height, channels, fullBg);
  } else {
    const side = Math.min(width, height);
    crop = {
      left: Math.round((width - side) / 2),
      top: Math.round((height - side) * 0.2),
      width: side,
      height: side,
    };
  }

  const masked = Buffer.from(full.data);
  if (fullBg) {
    for (let p = 0; p < width * height; p++) {
      if (fullBg[p]) {
        masked[p * channels + 3] = 0;
      }
    }
  }

  const small = await sharp(masked, {
    raw: { width, height, channels },
  })
    .extract(crop)
    .resize(gridSize, gridSize, { fit: 'cover', kernel: sharp.kernel.lanczos3 })
    .raw()
    .toBuffer({ resolveWithObject: true });

  const lums = [];
  const rawGrid = Array.from({ length: gridSize }, () => new Array(gridSize).fill(-1));

  for (let y = 0; y < gridSize; y++) {
    for (let x = 0; x < gridSize; x++) {
      const idx = (y * gridSize + x) * small.info.channels;
      const r = small.data[idx];
      const g = small.data[idx + 1];
      const b = small.data[idx + 2];
      const a = small.data[idx + 3];
      if (a < 120) {
        rawGrid[y][x] = null;
        continue;
      }
      const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
      rawGrid[y][x] = lum;
      lums.push(lum);
    }
  }

  lums.sort((a, b) => a - b);
  const lo = lums.length ? lums[Math.floor(lums.length * 0.03)] : 0;
  const hi = lums.length ? lums[Math.floor(lums.length * 0.97)] : 1;
  const span = Math.max(0.05, hi - lo);

  // Return normalized luminance (0 = darkest, 1 = brightest) or -1 for background.
  return rawGrid.map((row) =>
    row.map((val) => {
      if (val === null) return -1;
      const norm = Math.max(0, Math.min(1, (val - lo) / span));
      return Math.min(6, Math.max(0, Math.floor(norm * 7)));
    })
  );
}
