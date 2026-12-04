/**
 * Lego-style grid packer (pure vanilla TS/JS, zero external dependencies).
 *
 * Supports:
 * - Configurable desktop column density (2–6 cols) with automatic tablet/phone scaling.
 * - Optional uniform gutters (`gapUnit`) between tiles and optional below-image title height.
 * - Optional wide spanning (aspect >= 1.8 -> 2 cols, >= 3.2 -> 3 cols) + per-project `forceSpan2`.
 * - Zero-hole step filling underneath spanning tiles via lookahead + segment leveling.
 * - Very tall image capping at 2.5x tile width (cropped from top in grid, uncropped on project page).
 * - Optional flat-bottom edge equalization (within ±20% crop/extend guard).
 */

export interface PackerInputItem {
  index: number;
  /** height / width (naturalHeight / naturalWidth) */
  ratio: number;
  /** Per-project override: force 2-column span when >= 3 columns are available */
  forceSpan2?: boolean;
}

export interface PackerOptions {
  /** Enable automatic wide-image multi-column spanning (default: true) */
  wideSpan?: boolean;
  /** Equalize all active columns to one straight horizontal bottom edge (default: true) */
  flatBottom?: boolean;
  /** Uniform horizontal & vertical gutter in column-width units (gapPx / colW, default: 0) */
  gapUnit?: number;
  /** Extra reserved height per tile in column-width units (e.g. title below image, default: 0) */
  extraHeightUnit?: number;
}

export interface PackedTile {
  index: number;
  col: number;
  span: number;
  /** Top offset in column-width units (1 col = 1.0) */
  top: number;
  /** Displayed total box height in column-width units */
  height: number;
  /** True when natural image height exceeded 2.5 * tileWidth (crop from top) */
  tallCapped: boolean;
  /** True when height was slightly adjusted for step/bottom leveling (crop center) */
  leveled: boolean;
}

export interface PackResult {
  cols: number;
  totalHeight: number;
  tiles: PackedTile[];
}

const EPS = 1e-4;
const WIDE_2_RATIO = 1.8;
const WIDE_3_RATIO = 3.2;
const MAX_TALL_MULT = 2.5;
const MAX_ADJUST_RATIO = 0.2; // ±20%
const LOOKAHEAD_LIMIT = 10;

export function getColumnCount(viewportWidth: number, desktopCols = 4): number {
  const map: Record<number, [number, number, number, number]> = {
    6: [6, 4, 3, 2],
    5: [5, 4, 3, 2],
    4: [4, 3, 2, 1],
    3: [3, 2, 2, 1],
    2: [2, 2, 1, 1],
  };
  const [d, t, st, p] = map[desktopCols] ?? map[4];
  if (viewportWidth >= 1024) return d;
  if (viewportWidth >= 768) return t;
  if (viewportWidth >= 480) return st;
  return p;
}

function getSpan(
  ratio: number,
  cols: number,
  wideSpan: boolean,
  forceSpan2: boolean
): number {
  // On 1–2 column layouts (phones) spanning leaves white holes above wide tiles,
  // so every tile keeps a single column there.
  if (cols <= 2) return 1;
  let span = 1;
  if (wideSpan) {
    const wToH = 1 / Math.max(ratio, 0.01);
    if (wToH >= WIDE_3_RATIO) {
      span = cols >= 4 ? 3 : cols;
    } else if (wToH >= WIDE_2_RATIO) {
      span = 2;
    }
  }
  if (forceSpan2 && cols >= 3) {
    span = Math.max(span, 2);
  }
  return Math.min(span, cols);
}

interface InternalTile extends PackedTile {
  naturalHeight: number;
}

/**
 * Adjusts a contiguous column segment [startTop -> currentBottom] to reach `targetBottom`
 * while preserving exact `gap` between consecutive tiles in the segment.
 */
function scaleColumnSegment(
  segment: InternalTile[],
  targetBottom: number,
  gap: number,
  maxFactorDelta = MAX_ADJUST_RATIO
): boolean {
  if (segment.length === 0) return false;

  const last = segment[segment.length - 1];
  const neededLastH = targetBottom - last.top;
  if (
    neededLastH >= last.height * (1 - maxFactorDelta) - EPS &&
    neededLastH <= last.height * (1 + maxFactorDelta) + EPS
  ) {
    if (Math.abs(neededLastH - last.height) > EPS) {
      last.height = neededLastH;
      last.leveled = true;
    }
    return true;
  }

  const segStart = segment[0].top;
  const internalGaps = (segment.length - 1) * gap;
  const currentTileSum = last.top + last.height - segStart - internalGaps;
  const targetTileSum = targetBottom - segStart - internalGaps;
  if (currentTileSum <= EPS || targetTileSum <= EPS) return false;

  const factor = targetTileSum / currentTileSum;
  if (factor < 1 - maxFactorDelta - EPS || factor > 1 + maxFactorDelta + EPS) {
    return false;
  }

  let cursor = segStart;
  for (const tile of segment) {
    tile.top = cursor;
    tile.height = tile.height * factor;
    tile.leveled = true;
    cursor += tile.height + gap;
  }
  return true;
}

function forceScaleColumnSegment(
  segment: InternalTile[],
  targetBottom: number,
  gap: number
): void {
  if (segment.length === 0) return;
  const segStart = segment[0].top;
  const last = segment[segment.length - 1];
  const internalGaps = (segment.length - 1) * gap;
  const currentTileSum = last.top + last.height - segStart - internalGaps;
  const minTileSum = segment.length * 0.25;
  const targetTileSum = Math.max(targetBottom - segStart - internalGaps, minTileSum);
  if (currentTileSum <= EPS) return;

  const factor = targetTileSum / currentTileSum;
  let cursor = segStart;
  for (const tile of segment) {
    tile.top = cursor;
    tile.height = tile.height * factor;
    tile.leveled = true;
    cursor += tile.height + gap;
  }
}

function getFreeSegment(placed: InternalTile[], col: number): InternalTile[] {
  const seg: InternalTile[] = [];
  for (let i = placed.length - 1; i >= 0; i--) {
    const t = placed[i];
    if (t.col <= col && col < t.col + t.span) {
      if (t.span > 1) break;
      seg.push(t);
    }
  }
  seg.reverse();
  return seg;
}

export function packLegoGrid(
  items: PackerInputItem[],
  cols: number,
  options: PackerOptions = {}
): PackResult {
  const n = items.length;
  if (n === 0) return { cols, totalHeight: 0, tiles: [] };

  const wideSpan = options.wideSpan ?? true;
  const flatBottom = options.flatBottom ?? true;
  const gap = Math.max(0, options.gapUnit ?? 0);
  const extraH = Math.max(0, options.extraHeightUnit ?? 0);

  // Single-column phone layout: clean vertical stack with tall cap & gap
  if (cols <= 1) {
    let y = 0;
    const tiles: PackedTile[] = items.map((item, idx) => {
      const ratio = Number.isFinite(item.ratio) && item.ratio > 0 ? item.ratio : 1;
      const tallCapped = ratio > MAX_TALL_MULT;
      const imgH = tallCapped ? MAX_TALL_MULT : ratio;
      const h = imgH + extraH;
      const top = idx === 0 ? 0 : y + gap;
      const tile: PackedTile = {
        index: item.index,
        col: 0,
        span: 1,
        top,
        height: h,
        tallCapped,
        leveled: false,
      };
      y = top + h;
      return tile;
    });
    return { cols: 1, totalHeight: y, tiles };
  }

  const colY = new Array<number>(cols).fill(0);
  const placed: InternalTile[] = [];
  const used = new Uint8Array(n);

  const meta = items.map((item) => {
    const ratio = Number.isFinite(item.ratio) && item.ratio > 0 ? item.ratio : 1;
    const span = getSpan(ratio, cols, wideSpan, Boolean(item.forceSpan2));
    const tileW = span + (span - 1) * gap;
    const naturalImgH = tileW * ratio;
    const maxAllowedImgH = MAX_TALL_MULT * tileW;
    const tallCapped = naturalImgH > maxAllowedImgH;
    const height = (tallCapped ? maxAllowedImgH : naturalImgH) + extraH;
    const singleImgH = Math.min(ratio, MAX_TALL_MULT);
    const singleHeight = singleImgH + extraH;
    return {
      index: item.index,
      ratio,
      span,
      naturalHeight: naturalImgH + extraH,
      height,
      singleHeight,
      tallCapped,
    };
  });

  function nextTopForCol(col: number): number {
    return colY[col] > EPS ? colY[col] + gap : 0;
  }

  function placeNormal(idx: number, col: number): InternalTile {
    used[idx] = 1;
    const m = meta[idx];
    const top = nextTopForCol(col);
    const tile: InternalTile = {
      index: m.index,
      col,
      span: 1,
      top,
      height: m.height,
      naturalHeight: m.naturalHeight,
      tallCapped: m.tallCapped,
      leveled: false,
    };
    placed.push(tile);
    colY[col] = top + tile.height;
    return tile;
  }

  function findLookaheadNormal(startFrom: number, desiredGap: number): number {
    let bestIdx = -1;
    let bestScore = Infinity;
    let scanned = 0;

    for (let j = startFrom; j < n && scanned < LOOKAHEAD_LIMIT; j++) {
      if (used[j]) continue;
      if (meta[j].span !== 1) continue;
      scanned++;
      const h = meta[j].height + gap;
      const diff = Math.abs(h - desiredGap);
      const overshootPenalty = h > desiredGap * 1.22 ? (h - desiredGap) * 2.5 : 0;
      const score = diff + overshootPenalty;
      if (score < bestScore) {
        bestScore = score;
        bestIdx = j;
      }
    }
    return bestIdx;
  }

  const deferredSpans: number[] = [];

  function getBottomTile(col: number): InternalTile | undefined {
    for (let idx = placed.length - 1; idx >= 0; idx--) {
      const t = placed[idx];
      if (t.col <= col && col < t.col + t.span) return t;
    }
    return undefined;
  }

  function countRemainingNormals(afterIndex: number): number {
    let count = 0;
    for (let j = afterIndex + 1; j < n; j++) {
      if (!used[j] && meta[j].span === 1) count++;
    }
    return count;
  }

  function wouldPartiallyCoverBottomSpan(startCol: number, span: number): boolean {
    const coveredSpans = new Set<InternalTile>();
    for (let k = startCol; k < startCol + span; k++) {
      const bt = getBottomTile(k);
      if (bt && bt.span > 1) coveredSpans.add(bt);
    }
    for (const bt of coveredSpans) {
      if (bt.col < startCol || bt.col + bt.span > startCol + span) {
        return true;
      }
    }
    return false;
  }

  function placeSingleFallback(i: number): void {
    const m = meta[i];
    let shortest = 0;
    let bestY = Infinity;
    for (let c = 0; c < cols; c++) {
      const bt = getBottomTile(c);
      const penalty = bt && bt.span > 1 ? 0.01 : 0;
      if (colY[c] + penalty < bestY) {
        bestY = colY[c] + penalty;
        shortest = c;
      }
    }
    used[i] = 1;
    const top = nextTopForCol(shortest);
    placed.push({
      index: m.index,
      col: shortest,
      span: 1,
      top,
      height: m.singleHeight,
      naturalHeight: m.ratio + extraH,
      tallCapped: m.ratio > MAX_TALL_MULT,
      leveled: false,
    });
    colY[shortest] = top + m.singleHeight;
  }

  function placeSpanningTile(i: number, avoidPartialBottomCover = false): void {
    const m = meta[i];
    const S = m.span;
    let bestStart = -1;
    let bestScore = Infinity;

    for (let c = 0; c <= cols - S; c++) {
      if (avoidPartialBottomCover && wouldPartiallyCoverBottomSpan(c, S)) {
        continue;
      }
      let maxH = -Infinity;
      let minH = Infinity;
      for (let k = c; k < c + S; k++) {
        if (colY[k] > maxH) maxH = colY[k];
        if (colY[k] < minH) minH = colY[k];
      }
      const score = maxH + (maxH - minH) * 0.35;
      if (score < bestScore - EPS) {
        bestScore = score;
        bestStart = c;
      }
    }

    if (bestStart === -1) {
      placeSingleFallback(i);
      return;
    }

    // Step 1: Fill uneven steps under [bestStart .. bestStart + S - 1] with lookahead normals
    let guard = 0;
    while (guard++ < 8) {
      let maxH = -Infinity;
      let minH = Infinity;
      let minCol = bestStart;
      for (let k = bestStart; k < bestStart + S; k++) {
        if (colY[k] > maxH) maxH = colY[k];
        if (colY[k] < minH) {
          minH = colY[k];
          minCol = k;
        }
      }

      const stepGap = maxH - minH;
      if (stepGap <= EPS) break;

      let avgH = 0;
      let lockedTarget: number | null = null;
      let lockedConflict = false;
      for (let k = bestStart; k < bestStart + S; k++) {
        avgH += colY[k];
        if (getFreeSegment(placed, k).length === 0) {
          if (lockedTarget === null) lockedTarget = colY[k];
          else if (Math.abs(colY[k] - lockedTarget) > EPS) lockedConflict = true;
        }
      }
      avgH /= S;
      const desiredY = lockedTarget !== null && !lockedConflict ? lockedTarget : avgH;

      let canLevelDirectly = !lockedConflict;
      for (let k = bestStart; k < bestStart + S && canLevelDirectly; k++) {
        if (Math.abs(colY[k] - desiredY) <= EPS) continue;
        const seg = getFreeSegment(placed, k);
        if (seg.length === 0) {
          canLevelDirectly = false;
          break;
        }
        const segStart = seg[0].top;
        const internalGaps = (seg.length - 1) * gap;
        const curSum = colY[k] - segStart - internalGaps;
        const tgtSum = desiredY - segStart - internalGaps;
        const factor = tgtSum / Math.max(curSum, EPS);
        if (factor < 1 - MAX_ADJUST_RATIO || factor > 1 + MAX_ADJUST_RATIO) {
          canLevelDirectly = false;
          break;
        }
      }

      if (canLevelDirectly) {
        for (let k = bestStart; k < bestStart + S; k++) {
          if (Math.abs(colY[k] - desiredY) <= EPS) continue;
          const seg = getFreeSegment(placed, k);
          scaleColumnSegment(seg, desiredY, gap, MAX_ADJUST_RATIO);
          colY[k] = desiredY;
        }
        break;
      }

      const candidate = findLookaheadNormal(i + 1, stepGap);
      if (candidate !== -1 && (meta[candidate].height <= stepGap * 1.35 || minH <= EPS)) {
        placeNormal(candidate, minCol);
        continue;
      }
      break;
    }

    // Step 2: Guarantee columns [bestStart .. bestStart + S - 1] are flush (zero holes)
    let maxWindowH = -Infinity;
    let minWindowH = Infinity;
    let sumWindowH = 0;
    let lockedY: number | null = null;
    let lockedYConflict = false;
    for (let k = bestStart; k < bestStart + S; k++) {
      if (colY[k] > maxWindowH) maxWindowH = colY[k];
      if (colY[k] < minWindowH) minWindowH = colY[k];
      sumWindowH += colY[k];
      if (getFreeSegment(placed, k).length === 0) {
        if (lockedY === null) lockedY = colY[k];
        else if (Math.abs(colY[k] - lockedY) > EPS) lockedYConflict = true;
      }
    }

    if (maxWindowH - minWindowH > EPS) {
      let levelY = lockedY !== null && !lockedYConflict ? lockedY : sumWindowH / S;
      let canFlushAll = !lockedYConflict;

      for (let k = bestStart; k < bestStart + S && canFlushAll; k++) {
        const seg = getFreeSegment(placed, k);
        if (seg.length === 0) {
          if (Math.abs(colY[k] - levelY) > EPS) canFlushAll = false;
        } else {
          const minSafe = seg[0].top + seg.length * 0.25 + (seg.length - 1) * gap;
          if (minSafe > levelY) {
            if (lockedY !== null) {
              canFlushAll = false;
            } else {
              levelY = minSafe;
            }
          }
        }
      }

      if (!canFlushAll) {
        placeSingleFallback(i);
        return;
      }

      for (let k = bestStart; k < bestStart + S; k++) {
        if (Math.abs(colY[k] - levelY) <= EPS) continue;
        const seg = getFreeSegment(placed, k);
        forceScaleColumnSegment(seg, levelY, gap);
        const lastInSeg = seg[seg.length - 1];
        colY[k] = lastInSeg.top + lastInSeg.height;
      }
    }

    const baseTop = colY[bestStart];
    const spanTop = baseTop > EPS ? baseTop + gap : 0;
    used[i] = 1;
    placed.push({
      index: m.index,
      col: bestStart,
      span: S,
      top: spanTop,
      height: m.height,
      naturalHeight: m.naturalHeight,
      tallCapped: m.tallCapped,
      leveled: false,
    });
    for (let k = bestStart; k < bestStart + S; k++) {
      colY[k] = spanTop + m.height;
    }
  }

  for (let i = 0; i < n; i++) {
    if (used[i]) continue;
    const m = meta[i];

    if (m.span === 1) {
      let shortestCol = 0;
      for (let c = 1; c < cols; c++) {
        if (colY[c] < colY[shortestCol] - EPS) shortestCol = c;
      }
      placeNormal(i, shortestCol);
      continue;
    }

    const remNormals = countRemainingNormals(i);
    if (remNormals > 0 && remNormals <= cols) {
      deferredSpans.push(i);
      continue;
    }

    placeSpanningTile(i, remNormals === 0);
  }

  deferredSpans.sort((a, b) => meta[a].span - meta[b].span);
  for (const idx of deferredSpans) {
    if (!used[idx]) placeSpanningTile(idx, true);
  }

  // If flatBottom is disabled, return natural ragged masonry bottom without Step A / Step B
  if (!flatBottom) {
    return {
      cols,
      totalHeight: Math.max(...colY),
      tiles: placed.map(({ naturalHeight: _nh, ...rest }) => rest),
    };
  }

  // Safety pass: ensure no bottom spanning tile is partially covered by trailing 1-col tiles
  for (let fixRound = 0; fixRound < cols * 2; fixRound++) {
    let partialSpan: InternalTile | null = null;
    const exposedCols: number[] = [];
    for (let c = 0; c < cols; c++) {
      const bt = getBottomTile(c);
      if (!bt || bt.span <= 1) continue;
      let allSame = true;
      for (let k = bt.col; k < bt.col + bt.span; k++) {
        if (getBottomTile(k) !== bt) {
          allSame = false;
          break;
        }
      }
      if (!allSame) {
        partialSpan = bt;
        for (let k = bt.col; k < bt.col + bt.span; k++) {
          if (getBottomTile(k) === bt) exposedCols.push(k);
        }
        break;
      }
    }
    if (!partialSpan) break;

    let moved = false;
    let bestDonor = -1;
    let bestDonorH = -Infinity;
    for (let c = 0; c < cols; c++) {
      const seg = getFreeSegment(placed, c);
      if (seg.length === 0) continue;
      if (seg.length === 1) {
        const tileToTake = seg[0];
        const idxInPlaced = placed.indexOf(tileToTake);
        let belowSpan: InternalTile | undefined;
        for (let p = idxInPlaced - 1; p >= 0; p--) {
          const t = placed[p];
          if (t.col <= c && c < t.col + t.span) {
            belowSpan = t;
            break;
          }
        }
        if (belowSpan && belowSpan.span > 1) continue;
      }
      if (colY[c] > bestDonorH) {
        bestDonorH = colY[c];
        bestDonor = c;
      }
    }

    if (bestDonor !== -1 && exposedCols.length > 0) {
      const donorSeg = getFreeSegment(placed, bestDonor);
      const movable = donorSeg[donorSeg.length - 1];
      const targetCol = exposedCols[0];
      if (bestDonor !== targetCol) {
        const idxInPlaced = placed.indexOf(movable);
        if (idxInPlaced !== -1) placed.splice(idxInPlaced, 1);
        colY[bestDonor] = movable.top > EPS ? movable.top - gap : 0;
        const newTop = nextTopForCol(targetCol);
        movable.col = targetCol;
        movable.top = newTop;
        placed.push(movable);
        colY[targetCol] = newTop + movable.height;
        moved = true;
      }
    }

    if (!moved) {
      const spanPos = placed.indexOf(partialSpan);
      if (spanPos === -1) break;
      const tail = placed.splice(spanPos);
      colY.fill(0);
      for (const t of placed) {
        for (let k = t.col; k < t.col + t.span; k++) {
          const b = t.top + t.height;
          if (b > colY[k]) colY[k] = b;
        }
      }
      const tailNormals = tail.filter((t) => t.span === 1);
      const tailSpans = tail
        .filter((t) => t.span > 1)
        .sort((a, b) => a.span - b.span);
      for (const t of tailNormals) {
        const origIdx = meta.findIndex((m) => m.index === t.index);
        let shortest = 0;
        for (let c = 1; c < cols; c++) {
          if (colY[c] < colY[shortest] - EPS) shortest = c;
        }
        const m = meta[origIdx];
        used[origIdx] = 1;
        const top = nextTopForCol(shortest);
        placed.push({
          index: m.index,
          col: shortest,
          span: 1,
          top,
          height: m.singleHeight,
          naturalHeight: m.ratio + extraH,
          tallCapped: m.ratio > MAX_TALL_MULT,
          leveled: false,
        });
        colY[shortest] = top + m.singleHeight;
      }
      for (const t of tailSpans) {
        const origIdx = meta.findIndex((m) => m.index === t.index);
        used[origIdx] = 0;
        placeSpanningTile(origIdx, true);
      }
    }
  }

  // =========================================================================
  // FLAT BOTTOM EDGE EQUALIZATION
  // =========================================================================
  for (let attempt = 0; attempt < 4; attempt++) {
    let tallest = 0;
    let shortest = 0;
    for (let c = 1; c < cols; c++) {
      if (colY[c] > colY[tallest]) tallest = c;
      if (colY[c] < colY[shortest]) shortest = c;
    }
    const spread = colY[tallest] - colY[shortest];
    if (spread <= 0.25) break;

    const shortestBt = getBottomTile(shortest);
    if (shortestBt && shortestBt.span > 1) break;

    const tallSeg = getFreeSegment(placed, tallest);
    if (tallSeg.length === 0) break;
    if (tallSeg.length === 1) {
      const idxInPlaced = placed.indexOf(tallSeg[0]);
      let above: InternalTile | undefined;
      for (let p = idxInPlaced - 1; p >= 0; p--) {
        const t = placed[p];
        if (t.col <= tallest && tallest < t.col + t.span) {
          above = t;
          break;
        }
      }
      if (above && above.span > 1) break;
    }

    const movable = tallSeg[tallSeg.length - 1];
    const tallAfter = movable.top > EPS ? movable.top - gap : 0;
    if (placed.length >= cols && tallAfter <= EPS) break;

    const shortNewTop = nextTopForCol(shortest);
    const shortAfter = shortNewTop + movable.height;
    const newColY = [...colY];
    newColY[tallest] = tallAfter;
    newColY[shortest] = shortAfter;
    const newSpread = Math.max(...newColY) - Math.min(...newColY);
    if (newSpread < spread - 0.05) {
      const idxInPlaced = placed.indexOf(movable);
      if (idxInPlaced !== -1) placed.splice(idxInPlaced, 1);
      movable.col = shortest;
      movable.top = shortNewTop;
      placed.push(movable);
      colY[tallest] = tallAfter;
      colY[shortest] = shortAfter;
    } else {
      break;
    }
  }

  const activeCols: number[] = [];
  for (let c = 0; c < cols; c++) {
    if (colY[c] > EPS) activeCols.push(c);
  }

  let finalHeight = Math.max(...colY);

  if (activeCols.length > 1) {
    const activeHeights = activeCols.map((c) => colY[c]);
    const spread = Math.max(...activeHeights) - Math.min(...activeHeights);

    if (spread > EPS) {
      const bottomTileByCol = new Map<number, InternalTile>();
      for (const c of activeCols) {
        const bt = getBottomTile(c);
        if (bt) bottomTileByCol.set(c, bt);
      }

      let lowBound = -Infinity;
      let highBound = Infinity;
      let avgY = 0;
      let minSafeTop = 0;

      for (const c of activeCols) {
        avgY += colY[c];
        const bt = bottomTileByCol.get(c);
        if (!bt) continue;
        const minY = bt.top + bt.height * (1 - MAX_ADJUST_RATIO);
        const maxY = bt.top + bt.height * (1 + MAX_ADJUST_RATIO);
        if (minY > lowBound) lowBound = minY;
        if (maxY < highBound) highBound = maxY;
        if (bt.span > 1) {
          const safeSpanMin = bt.top + Math.max(bt.height * (1 - MAX_ADJUST_RATIO), 0.25);
          if (safeSpanMin > minSafeTop) minSafeTop = safeSpanMin;
        } else {
          const seg = getFreeSegment(placed, c);
          if (seg.length > 0) {
            const safeColMin = seg[0].top + seg.length * 0.25 + (seg.length - 1) * gap;
            if (safeColMin > minSafeTop) minSafeTop = safeColMin;
          }
        }
      }
      avgY /= activeCols.length;

      let targetY: number;
      if (lowBound <= highBound) {
        targetY = Math.max(lowBound, Math.min(highBound, avgY));
      } else {
        targetY = avgY;
      }
      if (targetY < minSafeTop) targetY = minSafeTop;

      const isFullyExposedBottom = (bt: InternalTile) => {
        for (let k = bt.col; k < bt.col + bt.span; k++) {
          if (bottomTileByCol.get(k) !== bt) return false;
        }
        return true;
      };

      const adjustedSpanTiles = new Set<InternalTile>();
      for (const c of activeCols) {
        const bt = bottomTileByCol.get(c);
        if (!bt) continue;
        if (bt.span > 1) {
          if (!adjustedSpanTiles.has(bt) && isFullyExposedBottom(bt)) {
            adjustedSpanTiles.add(bt);
            const newH = Math.max(targetY - bt.top, 0.25);
            if (Math.abs(newH - bt.height) > EPS) {
              bt.height = newH;
              bt.leveled = true;
            }
            for (let k = bt.col; k < bt.col + bt.span; k++) colY[k] = bt.top + bt.height;
          }
        } else {
          const seg = getFreeSegment(placed, c);
          if (!scaleColumnSegment(seg, targetY, gap, MAX_ADJUST_RATIO)) {
            forceScaleColumnSegment(seg, targetY, gap);
          }
          colY[c] = targetY;
        }
      }

      finalHeight = targetY;
    }
  }

  return {
    cols,
    totalHeight: finalHeight,
    tiles: placed.map(({ naturalHeight: _nh, ...rest }) => rest),
  };
}
