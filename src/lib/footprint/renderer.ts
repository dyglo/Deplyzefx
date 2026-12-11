import type { RendererLayerArgs } from '@luxalgo/vela/plugin';
import { formatVolume } from '../../volume-utils.mjs';
import {
  computeImbalanceRays,
  computeVisibleRangeProfile,
  detectBarImbalances,
} from './aggregator';
import type {
  ComputedBarFootprint,
  FootprintPayload,
  FootprintSettings,
  ImbalanceRay,
  VisibleProfile,
} from './types';

interface RenderMemo {
  profileKey: string;
  profile: VisibleProfile;
  raysKey: string;
  rays: ImbalanceRay[];
}

const canvasMemo = new WeakMap<HTMLCanvasElement, RenderMemo>();

function getMemo(canvas: HTMLCanvasElement): RenderMemo {
  let memo = canvasMemo.get(canvas);
  if (!memo) {
    memo = {
      profileKey: '',
      profile: { levels: [], maxTotal: 0, pocPrice: null, vaHigh: null, vaLow: null },
      raysKey: '',
      rays: [],
    };
    canvasMemo.set(canvas, memo);
  }
  return memo;
}

function hexToRgb(hex: string): [number, number, number] {
  const cleaned = hex.replace('#', '').trim();
  if (cleaned.length === 3) {
    const r = Number.parseInt(cleaned[0] + cleaned[0], 16);
    const g = Number.parseInt(cleaned[1] + cleaned[1], 16);
    const b = Number.parseInt(cleaned[2] + cleaned[2], 16);
    if (Number.isFinite(r) && Number.isFinite(g) && Number.isFinite(b)) return [r, g, b];
  } else if (cleaned.length >= 6) {
    const r = Number.parseInt(cleaned.slice(0, 2), 16);
    const g = Number.parseInt(cleaned.slice(2, 4), 16);
    const b = Number.parseInt(cleaned.slice(4, 6), 16);
    if (Number.isFinite(r) && Number.isFinite(g) && Number.isFinite(b)) return [r, g, b];
  }
  return [130, 136, 146];
}

function rgba(rgb: [number, number, number], alpha: number): string {
  const a = Math.max(0.04, Math.min(0.95, alpha));
  return `rgba(${rgb[0]},${rgb[1]},${rgb[2]},${a.toFixed(3)})`;
}

function formatSignedVolume(value: number): string {
  if (value > 0) return `+${formatVolume(value)}`;
  if (value < 0) return `-${formatVolume(Math.abs(value))}`;
  return '0';
}

function formatPriceLabel(price: number, step: number): string {
  const decimals =
    step >= 1
      ? 2
      : Math.min(6, Math.max(2, Math.ceil(-Math.log10(Math.max(step, 1e-6))) + 1));
  return price.toFixed(decimals);
}

function drawVisibleProfile(
  ctx: CanvasRenderingContext2D,
  args: RendererLayerArgs,
  profile: VisibleProfile,
  step: number,
  settings: FootprintSettings,
  bidRgb: [number, number, number],
  askRgb: [number, number, number],
): number {
  if (!settings.showProfile || !profile.levels.length || profile.maxTotal <= 0) {
    return args.coords.width;
  }

  const paneTop = args.bounds.top;
  const paneBottom = args.bounds.top + args.bounds.height;
  const profileWidth = Math.max(
    56,
    Math.min(280, Math.round(args.coords.width * (settings.profileWidthPct / 100))),
  );
  const rightEdge = args.coords.width - 4;
  const leftEdge = rightEdge - profileWidth;
  const centerAxis = leftEdge + profileWidth / 2;

  for (const level of profile.levels) {
    const topRaw = args.coords.priceToY(level.price + step / 2, args.scale, args.bounds);
    const bottomRaw = args.coords.priceToY(level.price - step / 2, args.scale, args.bounds);
    const cellTop = Math.min(topRaw, bottomRaw);
    const cellHeight = Math.max(2, Math.abs(bottomRaw - topRaw));
    if (cellTop + cellHeight < paneTop || cellTop > paneBottom) continue;

    const drawH = Math.max(1, cellHeight - 1);
    const isPoc = settings.showProfilePoc && profile.pocPrice === level.price;
    const inValueArea =
      profile.vaLow !== null &&
      profile.vaHigh !== null &&
      level.price >= profile.vaLow &&
      level.price <= profile.vaHigh;
    const baseAlpha = isPoc ? 0.82 : inValueArea ? 0.56 : 0.25;

    if (settings.profileMode === 'split') {
      const halfMax = profileWidth / 2 - 2;
      const bidLen = Math.max(1, (level.bid / profile.maxTotal) * halfMax);
      const askLen = Math.max(1, (level.ask / profile.maxTotal) * halfMax);

      ctx.fillStyle = rgba(bidRgb, baseAlpha);
      ctx.fillRect(centerAxis - bidLen, cellTop, bidLen, drawH);
      ctx.fillStyle = rgba(askRgb, baseAlpha);
      ctx.fillRect(centerAxis + 1, cellTop, askLen, drawH);

      if (isPoc) {
        const pocLeft = centerAxis - bidLen;
        const pocW = bidLen + askLen + 1;
        ctx.strokeStyle = settings.colors.pocBorderColor;
        ctx.lineWidth = 1.2;
        ctx.strokeRect(pocLeft + 0.5, cellTop + 0.5, Math.max(1, pocW - 1), Math.max(1, drawH - 1));
      }

      if (cellHeight >= 11 && profileWidth >= 100) {
        ctx.fillStyle = settings.colors.textColor;
        ctx.font = '8.5px "Roboto Mono", monospace';
        ctx.textBaseline = 'middle';
        const midY = cellTop + drawH / 2 + 0.5;
        ctx.textAlign = 'right';
        ctx.fillText(formatVolume(level.bid), centerAxis - 3, midY);
        ctx.textAlign = 'left';
        ctx.fillText(formatVolume(level.ask), centerAxis + 4, midY);
      }
    } else {
      // Stacked profile anchored to right edge extending leftward
      const totalLen = Math.max(2, (level.total / profile.maxTotal) * profileWidth);
      const askShare = level.total > 0 ? level.ask / level.total : 0.5;
      const askLen = totalLen * askShare;
      const bidLen = totalLen - askLen;
      const barLeft = rightEdge - totalLen;

      ctx.fillStyle = rgba(bidRgb, baseAlpha);
      ctx.fillRect(barLeft, cellTop, bidLen, drawH);
      ctx.fillStyle = rgba(askRgb, baseAlpha);
      ctx.fillRect(barLeft + bidLen, cellTop, askLen, drawH);

      if (isPoc) {
        ctx.strokeStyle = settings.colors.pocBorderColor;
        ctx.lineWidth = 1.2;
        ctx.strokeRect(
          barLeft + 0.5,
          cellTop + 0.5,
          Math.max(1, totalLen - 1),
          Math.max(1, drawH - 1),
        );
      }

      if (cellHeight >= 11 && profileWidth >= 68) {
        ctx.fillStyle = settings.colors.textColor;
        ctx.font = '8.5px "Roboto Mono", monospace';
        ctx.textAlign = 'right';
        ctx.textBaseline = 'middle';
        ctx.fillText(formatVolume(level.total), rightEdge - 3, cellTop + drawH / 2 + 0.5);
      }
    }
  }

  return leftEdge;
}

function drawImbalanceRays(
  ctx: CanvasRenderingContext2D,
  args: RendererLayerArgs,
  rays: ImbalanceRay[],
  maxRightX: number,
  buyImbRgb: [number, number, number],
  sellImbRgb: [number, number, number],
): void {
  if (!rays.length) return;
  const paneTop = args.bounds.top;
  const paneBottom = args.bounds.top + args.bounds.height;

  ctx.save();
  for (const ray of rays) {
    const y = Math.round(args.coords.priceToY(ray.price, args.scale, args.bounds)) + 0.5;
    if (y < paneTop || y > paneBottom) continue;

    const xStart = Math.max(0, args.coords.logicalToX(ray.startIndex + 0.44));
    const xEnd =
      ray.mitigated && ray.endIndex !== null
        ? Math.min(maxRightX, args.coords.logicalToX(ray.endIndex - 0.44))
        : maxRightX;
    if (xEnd <= xStart + 4) continue;

    const rgb = ray.side === 'buy' ? buyImbRgb : sellImbRgb;
    ctx.strokeStyle = rgba(rgb, ray.mitigated ? 0.20 : ray.stacked ? 0.78 : 0.48);
    ctx.lineWidth = ray.mitigated ? 1 : ray.stacked ? 1.6 : 1.1;
    ctx.setLineDash(ray.mitigated ? [3, 3] : []);
    ctx.beginPath();
    ctx.moveTo(xStart, y);
    ctx.lineTo(xEnd, y);
    ctx.stroke();
  }
  ctx.setLineDash([]);
  ctx.restore();
}

function drawCrosshairTable(
  ctx: CanvasRenderingContext2D,
  args: RendererLayerArgs,
  payload: FootprintPayload,
  interval: number,
  settings: FootprintSettings,
  useQuote: boolean,
): void {
  const cursor = args.cursor;
  if (!settings.showCrosshairTable || !cursor) return;
  if (
    cursor.x < 0 ||
    cursor.x > args.coords.width ||
    cursor.y < args.bounds.top ||
    cursor.y > args.bounds.top + args.bounds.height
  ) {
    return;
  }

  const barIndex = Math.round(args.coords.xToLogical(cursor.x));
  if (barIndex < 0 || barIndex >= args.bars.length) return;
  const bar = args.bars[barIndex];
  const barCenterX = args.coords.logicalToX(barIndex);
  const barWidth = Math.max(8, args.coords.bodySpacing() * 0.9);
  if (Math.abs(cursor.x - barCenterX) > Math.max(24, barWidth * 0.6)) return;

  const bucketTime = Math.floor(bar.time / interval) * interval;
  const fp = payload.barsByTime.get(bucketTime);
  if (!fp || !fp.levels.length) return;

  const hoverPrice = args.coords.yToPrice(cursor.y, args.scale, args.bounds);
  let nearestIdx = 0;
  let bestDist = Number.POSITIVE_INFINITY;
  for (let i = 0; i < fp.levels.length; i++) {
    const dist = Math.abs(fp.levels[i].price - hoverPrice);
    if (dist < bestDist) {
      bestDist = dist;
      nearestIdx = i;
    }
  }

  // Only show if cursor is reasonably close to the bar's price range
  if (bestDist > payload.step * 4) return;

  const maxRows = 7;
  const half = Math.floor(maxRows / 2);
  let start = Math.max(0, nearestIdx - half);
  const end = Math.min(fp.levels.length, start + maxRows);
  start = Math.max(0, end - maxRows);
  const rows = fp.levels.slice(start, end);
  if (!rows.length) return;

  const colW = [54, 54, 58, 66];
  const tableW = colW[0] + colW[1] + colW[2] + colW[3] + 16;
  const headerH = 20;
  const rowH = 17;
  const tableH = headerH + rows.length * rowH + 8;

  // Position cleanly near cursor, clamped inside chart pane bounds
  let tx = cursor.x + 18;
  if (tx + tableW > args.coords.width - 10) {
    tx = cursor.x - tableW - 18;
  }
  tx = Math.max(10, Math.min(args.coords.width - tableW - 10, tx));

  let ty = cursor.y - tableH / 2;
  ty = Math.max(
    args.bounds.top + 10,
    Math.min(args.bounds.top + args.bounds.height - tableH - 10, ty),
  );

  const pocPrice = useQuote ? fp.pocPriceQuote : fp.pocPrice;

  ctx.save();
  ctx.shadowColor = 'rgba(0, 0, 0, 0.55)';
  ctx.shadowBlur = 14;
  ctx.shadowOffsetY = 4;
  ctx.fillStyle = 'rgba(11, 11, 13, 0.94)';
  ctx.strokeStyle = '#2a2c35';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.roundRect(tx, ty, tableW, tableH, 5);
  ctx.fill();
  ctx.shadowBlur = 0;
  ctx.shadowOffsetY = 0;
  ctx.stroke();

  // Header
  ctx.font = '600 8.5px Inter, -apple-system, sans-serif';
  ctx.fillStyle = '#7b808c';
  ctx.textBaseline = 'middle';
  const headers = ['BID', 'ASK', 'DELTA', 'PRICE'];
  let colX = tx + 8;
  for (let c = 0; c < headers.length; c++) {
    ctx.textAlign = 'right';
    ctx.fillText(headers[c], colX + colW[c] - 4, ty + headerH / 2 + 1);
    colX += colW[c];
  }

  // Divider below header
  ctx.strokeStyle = '#1f2129';
  ctx.beginPath();
  ctx.moveTo(tx + 1, ty + headerH);
  ctx.lineTo(tx + tableW - 1, ty + headerH);
  ctx.stroke();

  // Rows
  ctx.font = '9px "Roboto Mono", monospace';
  for (let r = 0; r < rows.length; r++) {
    const level = rows[r];
    const rowY = ty + headerH + 4 + r * rowH;
    const isHovered = start + r === nearestIdx;
    const isPoc = pocPrice !== null && level.price === pocPrice;

    if (isHovered) {
      ctx.fillStyle = 'rgba(255, 255, 255, 0.08)';
      ctx.fillRect(tx + 2, rowY, tableW - 4, rowH);
    }
    if (isPoc) {
      ctx.strokeStyle = 'rgba(228, 230, 235, 0.55)';
      ctx.lineWidth = 1;
      ctx.strokeRect(tx + 2.5, rowY + 0.5, tableW - 5, rowH - 1);
    }

    const bid = useQuote ? level.bidQuote : level.bid;
    const ask = useQuote ? level.askQuote : level.ask;
    const delta = useQuote ? level.deltaQuote : level.delta;
    const midY = rowY + rowH / 2 + 0.5;

    let x = tx + 8;
    ctx.textAlign = 'right';
    ctx.fillStyle = settings.colors.bidColor;
    ctx.fillText(formatVolume(bid), x + colW[0] - 4, midY);
    x += colW[0];

    ctx.fillStyle = settings.colors.askColor;
    ctx.fillText(formatVolume(ask), x + colW[1] - 4, midY);
    x += colW[1];

    ctx.fillStyle = delta >= 0 ? settings.colors.deltaPosColor : settings.colors.deltaNegColor;
    ctx.fillText(formatSignedVolume(delta), x + colW[2] - 4, midY);
    x += colW[2];

    ctx.fillStyle = isHovered ? '#ffffff' : '#8d929e';
    ctx.fillText(formatPriceLabel(level.price, payload.step), x + colW[3] - 4, midY);
  }

  ctx.restore();
}

export function renderFootprintFrame(
  ctx: CanvasRenderingContext2D,
  canvas: HTMLCanvasElement,
  args: RendererLayerArgs,
  settings: FootprintSettings,
): void {
  const dpr = args.coords.dpr || 1;
  const width = canvas.width / dpr;
  const height = canvas.height / dpr;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, width, height);

  if (args.priceStyle !== 'footprint') return;

  const payload = args.data as FootprintPayload | undefined;
  if (!args.bars.length) return;

  const { from, to } = args.coords.visibleLogicalRange();
  const startIdx = Math.max(0, Math.floor(from) - 1);
  const endIdx = Math.min(args.bars.length - 1, Math.ceil(to) + 1);
  if (endIdx < startIdx) return;

  const interval = Math.max(1, args.coords.barInterval || 60_000);
  const useQuote = settings.unit === 'quote';
  const bidRgb = hexToRgb(settings.colors.bidColor);
  const askRgb = hexToRgb(settings.colors.askColor);
  const posRgb = hexToRgb(settings.colors.deltaPosColor);
  const negRgb = hexToRgb(settings.colors.deltaNegColor);
  const buyImbRgb = hexToRgb(settings.colors.buyImbalanceColor);
  const sellImbRgb = hexToRgb(settings.colors.sellImbalanceColor);
  const pocColor = settings.colors.pocBorderColor;
  const textColor = settings.colors.textColor;

  const memo = getMemo(canvas);

  ctx.save();
  ctx.beginPath();
  ctx.rect(0, args.bounds.top, args.coords.width, args.bounds.height);
  ctx.clip();

  const hasBars = Boolean(payload && payload.barsByTime.size > 0);
  const step = payload?.step || 0.01;
  const dataVersion = payload?.dataVersion ?? 0;

  // 1. Memoized Visible-Range Volume Profile (right edge)
  let profileLeftEdge = args.coords.width;
  if (hasBars && payload && settings.showProfile) {
    const profileKey = `${startIdx}|${endIdx}|${dataVersion}|${payload.ticksPerRow}|${useQuote}|${args.bars.length}`;
    if (memo.profileKey !== profileKey) {
      memo.profile = computeVisibleRangeProfile(
        args.bars,
        payload.barsByTime,
        interval,
        startIdx,
        endIdx,
        useQuote,
      );
      memo.profileKey = profileKey;
    }
    profileLeftEdge = drawVisibleProfile(
      ctx,
      args,
      memo.profile,
      step,
      settings,
      bidRgb,
      askRgb,
    );
  }

  // 2. Memoized Replay-Safe Imbalance Rays (behind cells)
  if (hasBars && payload && settings.showImbalances && settings.showImbalanceRays) {
    const rayLookback = Math.max(0, startIdx - 35);
    const raysKey = `${rayLookback}|${endIdx}|${dataVersion}|${payload.ticksPerRow}|${useQuote}|${settings.imbalanceRatio}|${settings.imbalanceMinVolume}|${args.bars.length}`;
    if (memo.raysKey !== raysKey) {
      memo.rays = computeImbalanceRays(
        args.bars,
        payload.barsByTime,
        interval,
        step,
        settings.imbalanceRatio,
        settings.imbalanceMinVolume,
        useQuote,
        rayLookback,
        endIdx,
      );
      memo.raysKey = raysKey;
    }
    drawImbalanceRays(ctx, args, memo.rays, profileLeftEdge, buyImbRgb, sellImbRgb);
  }

  // 3. Collect visible footprint bars
  const visibleEntries: Array<{
    index: number;
    x: number;
    barWidth: number;
    footprint: ComputedBarFootprint | undefined;
  }> = [];

  let visibleMaxLevel = 1;
  let matchedCount = 0;

  for (let i = startIdx; i <= endIdx; i++) {
    const bar = args.bars[i];
    const x0 = args.coords.logicalToX(i - 0.44);
    const x1 = args.coords.logicalToX(i + 0.44);
    const x = Math.min(x0, x1);
    const barWidth = Math.max(2, Math.abs(x1 - x0));
    if (x + barWidth < 0 || x > args.coords.width) continue;

    const bucketTime = Math.floor(bar.time / interval) * interval;
    const fp = payload?.barsByTime.get(bucketTime);
    if (fp) {
      matchedCount++;
      const barMax = useQuote ? fp.maxLevelQuote : fp.maxLevelVol;
      if (barMax > visibleMaxLevel) visibleMaxLevel = barMax;
    }
    visibleEntries.push({ index: i, x, barWidth, footprint: fp });
  }

  const sampleWidth = visibleEntries.length > 0 ? visibleEntries[0].barWidth : 0;
  const isCompactZoomOut = sampleWidth < 14;
  const paneTop = args.bounds.top;
  const paneBottom = args.bounds.top + args.bounds.height;

  // 4. Render Footprint Bars (4 modes + POC + Diagonal Imbalance highlights)
  for (const entry of visibleEntries) {
    const bar = args.bars[entry.index];
    const yOpen = args.coords.priceToY(bar.open, args.scale, args.bounds);
    const yClose = args.coords.priceToY(bar.close, args.scale, args.bounds);
    const yHigh = args.coords.priceToY(bar.high, args.scale, args.bounds);
    const yLow = args.coords.priceToY(bar.low, args.scale, args.bounds);
    const isUp = bar.close >= bar.open;

    if (!entry.footprint || isCompactZoomOut) {
      const centerX = entry.x + entry.barWidth / 2;
      const bodyW = Math.max(1, Math.min(entry.barWidth * 0.72, 12));
      const bodyTop = Math.min(yOpen, yClose);
      const bodyH = Math.max(1, Math.abs(yClose - yOpen));
      const rgb = isUp ? askRgb : bidRgb;
      ctx.strokeStyle = rgba(rgb, 0.78);
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(centerX, yHigh);
      ctx.lineTo(centerX, yLow);
      ctx.stroke();
      ctx.fillStyle = rgba(rgb, 0.72);
      ctx.fillRect(centerX - bodyW / 2, bodyTop, bodyW, bodyH);
      continue;
    }

    const fp = entry.footprint;
    const spineWidth = settings.showCandleSpine && entry.barWidth >= 22 ? 4 : 0;
    const contentX = entry.x + spineWidth + (spineWidth > 0 ? 2 : 0);
    const contentW = Math.max(4, entry.barWidth - spineWidth - (spineWidth > 0 ? 2 : 0));

    if (spineWidth > 0) {
      const spineCenter = entry.x + spineWidth / 2;
      const spineRgb = isUp ? askRgb : bidRgb;
      ctx.strokeStyle = rgba(spineRgb, 0.85);
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(spineCenter, yHigh);
      ctx.lineTo(spineCenter, yLow);
      ctx.stroke();

      const bodyTop = Math.min(yOpen, yClose);
      const bodyH = Math.max(1.5, Math.abs(yClose - yOpen));
      ctx.fillStyle = rgba(spineRgb, 0.92);
      ctx.fillRect(entry.x, bodyTop, spineWidth, bodyH);
    }

    const imbalances = settings.showImbalances
      ? detectBarImbalances(fp, step, settings.imbalanceRatio, settings.imbalanceMinVolume, useQuote)
      : null;

    const pocPrice = useQuote ? fp.pocPriceQuote : fp.pocPrice;
    const mode = settings.mode;
    const halfW = contentW / 2;

    for (const level of fp.levels) {
      const topRaw = args.coords.priceToY(level.price + step / 2, args.scale, args.bounds);
      const bottomRaw = args.coords.priceToY(level.price - step / 2, args.scale, args.bounds);
      const cellTop = Math.min(topRaw, bottomRaw);
      const rawH = Math.abs(bottomRaw - topRaw);
      const cellHeight = Math.max(2, rawH);

      if (cellTop + cellHeight < paneTop || cellTop > paneBottom) continue;

      const bid = useQuote ? level.bidQuote : level.bid;
      const ask = useQuote ? level.askQuote : level.ask;
      const total = useQuote ? level.totalQuote : level.total;
      const delta = useQuote ? level.deltaQuote : level.delta;
      if (total <= 0) continue;

      const drawH = Math.max(1, cellHeight - 1);
      const volRatio = Math.min(1, total / visibleMaxLevel);
      const canShowSplitText = cellHeight >= 11 && halfW >= 22;
      const canShowSingleText = cellHeight >= 11 && contentW >= 26;
      const isBuyImb = imbalances?.buyPrices.has(level.price) ?? false;
      const isSellImb = imbalances?.sellPrices.has(level.price) ?? false;

      if (mode === 'split') {
        const bidAlpha = 0.14 + Math.min(0.72, (bid / visibleMaxLevel) * 1.15);
        const askAlpha = 0.14 + Math.min(0.72, (ask / visibleMaxLevel) * 1.15);
        ctx.fillStyle = isSellImb ? rgba(sellImbRgb, 0.34) : rgba(bidRgb, bidAlpha);
        ctx.fillRect(contentX, cellTop, Math.max(1, halfW - 0.5), drawH);
        ctx.fillStyle = isBuyImb ? rgba(buyImbRgb, 0.34) : rgba(askRgb, askAlpha);
        ctx.fillRect(contentX + halfW + 0.5, cellTop, Math.max(1, halfW - 0.5), drawH);

        if (canShowSplitText) {
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          const midY = cellTop + drawH / 2 + 0.5;
          ctx.font = isSellImb
            ? '600 9px "Roboto Mono", monospace'
            : '9px "Roboto Mono", monospace';
          ctx.fillStyle = isSellImb ? settings.colors.sellImbalanceColor : textColor;
          ctx.fillText(formatVolume(bid), contentX + halfW / 2, midY);

          ctx.font = isBuyImb
            ? '600 9px "Roboto Mono", monospace'
            : '9px "Roboto Mono", monospace';
          ctx.fillStyle = isBuyImb ? settings.colors.buyImbalanceColor : textColor;
          ctx.fillText(formatVolume(ask), contentX + halfW + halfW / 2, midY);
        }
      } else if (mode === 'stacked') {
        const barLen = Math.max(2, contentW * Math.pow(volRatio, 0.75));
        const askShare = ask / total;
        const askLen = barLen * askShare;
        const bidLen = barLen - askLen;

        ctx.fillStyle = rgba(askRgb, 0.62);
        ctx.fillRect(contentX, cellTop, askLen, drawH);
        ctx.fillStyle = rgba(bidRgb, 0.62);
        ctx.fillRect(contentX + askLen, cellTop, bidLen, drawH);

        if (isBuyImb || isSellImb) {
          ctx.fillStyle = isBuyImb
            ? settings.colors.buyImbalanceColor
            : settings.colors.sellImbalanceColor;
          ctx.fillRect(contentX, cellTop, 2, drawH);
        }

        if (canShowSingleText) {
          ctx.fillStyle = textColor;
          ctx.font = '9px "Roboto Mono", monospace';
          ctx.textAlign = 'left';
          ctx.textBaseline = 'middle';
          ctx.fillText(formatVolume(total), contentX + 4, cellTop + drawH / 2 + 0.5);
        }
      } else if (mode === 'stacked-delta') {
        const barLen = Math.max(2, contentW * Math.pow(volRatio, 0.75));
        const deltaStrength = Math.abs(delta) / total;
        const deltaRgb = delta >= 0 ? posRgb : negRgb;

        ctx.fillStyle = rgba(deltaRgb, 0.22 + deltaStrength * 0.65);
        ctx.fillRect(contentX, cellTop, barLen, drawH);

        if (isBuyImb || isSellImb) {
          ctx.fillStyle = isBuyImb
            ? settings.colors.buyImbalanceColor
            : settings.colors.sellImbalanceColor;
          ctx.fillRect(contentX, cellTop, 2, drawH);
        }

        if (canShowSingleText) {
          ctx.fillStyle = textColor;
          ctx.font = '9px "Roboto Mono", monospace';
          ctx.textAlign = 'left';
          ctx.textBaseline = 'middle';
          ctx.fillText(formatSignedVolume(delta), contentX + 4, cellTop + drawH / 2 + 0.5);
        }
      } else {
        const dominantRgb = ask >= bid ? askRgb : bidRgb;
        ctx.fillStyle = rgba(dominantRgb, 0.14 + volRatio * 0.74);
        ctx.fillRect(contentX, cellTop, Math.max(1, contentW - 1), drawH);

        if (isBuyImb || isSellImb) {
          ctx.strokeStyle = isBuyImb
            ? settings.colors.buyImbalanceColor
            : settings.colors.sellImbalanceColor;
          ctx.lineWidth = 1;
          ctx.strokeRect(
            contentX + 0.5,
            cellTop + 0.5,
            Math.max(1, contentW - 2),
            Math.max(1, drawH - 1),
          );
        }

        if (canShowSingleText) {
          ctx.fillStyle = textColor;
          ctx.font = '9px "Roboto Mono", monospace';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(formatVolume(total), contentX + contentW / 2, cellTop + drawH / 2 + 0.5);
        }
      }

      if (settings.showPoc && pocPrice !== null && level.price === pocPrice) {
        ctx.strokeStyle = pocColor;
        ctx.lineWidth = 1.25;
        ctx.strokeRect(
          contentX + 0.5,
          cellTop + 0.5,
          Math.max(1, contentW - 1),
          Math.max(1, drawH - 1),
        );
      }
    }

    // Per-bar institutional Delta & Total Volume footer below the bar's lowest cell
    if (contentW >= 46 && fp.levels.length > 0) {
      const lowestLevel = fp.levels[fp.levels.length - 1];
      const barDelta = useQuote ? fp.barDeltaQuote : fp.barDelta;
      const barTotal = useQuote
        ? fp.totalBidQuote + fp.totalAskQuote
        : fp.totalBid + fp.totalAsk;
      const footerY = Math.min(
        paneBottom - 16,
        args.coords.priceToY(lowestLevel.price - step / 2, args.scale, args.bounds) + 10,
      );
      if (footerY > paneTop + 14 && footerY < paneBottom - 4) {
        ctx.font = '600 8.5px "Roboto Mono", monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle =
          barDelta >= 0 ? settings.colors.deltaPosColor : settings.colors.deltaNegColor;
        ctx.fillText(
          `Δ ${formatSignedVolume(barDelta)}`,
          contentX + contentW / 2,
          footerY,
        );
        if (contentW >= 68 && footerY + 11 < paneBottom - 2) {
          ctx.font = '8px "Roboto Mono", monospace';
          ctx.fillStyle = '#8b909c';
          ctx.fillText(formatVolume(barTotal), contentX + contentW / 2, footerY + 11);
        }
      }
    }
  }

  // 5. Floating Crosshair Price-Level Table
  if (hasBars && payload && !isCompactZoomOut) {
    drawCrosshairTable(ctx, args, payload, interval, settings, useQuote);
  }

  ctx.restore();

  // 6. Subtle status / LOD / data-source badge (positioned clear of Volume legend)
  const badgeText =
    !hasBars && args.pending.length > 0
      ? 'Loading Volume Footprint…'
      : !hasBars && payload?.statusMessage
        ? payload.statusMessage
        : isCompactZoomOut && matchedCount > 0
          ? 'Volume Footprint · Zoom in to view price-level numbers'
          : payload?.estimated && matchedCount > 0
            ? 'Volume Footprint · Estimated Intrabar Tick Volume'
            : null;

  if (badgeText) {
    ctx.save();
    ctx.font = '10px Inter, -apple-system, sans-serif';
    const textW = ctx.measureText(badgeText).width;
    const bx = 12;
    const by = args.bounds.top + 62;
    const bw = textW + 16;
    const bh = 22;
    ctx.fillStyle = 'rgba(11, 11, 13, 0.86)';
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.10)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(bx, by, bw, bh, 4);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#a3a7b0';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(badgeText, bx + 8, by + bh / 2 + 0.5);
    ctx.restore();
  }

  ctx.textAlign = 'start';
}
