import { registerRendererLayer } from '@luxalgo/vela/plugin';
import { formatAlertPrice, visibleChartAlerts, type PriceAlert } from './store';

export interface ProjectedAlertLine {
  id: string;
  alert: PriceAlert;
  y: number;
  inBounds: boolean;
}

type ProjectionListener = (
  items: ProjectedAlertLine[],
  converter: ((y: number) => number | null) | null,
) => void;

const DIRTY_SIGNATURE = '__dirty__';

let currentAlerts: PriceAlert[] = [];
let activeProvider = 'oanda';
let activeSymbol = 'XAU_USD';
let draggingAlertId: string | null = null;
let draggingPreviewPrice: number | null = null;
let projectionListener: ProjectionListener | null = null;
let lastSignature = DIRTY_SIGNATURE;
let redrawActiveLayers: Set<() => void> = new Set();

function triggerAlertLayerRedraw(): void {
  if (redrawActiveLayers.size === 0) {
    // If no canvas is mounted yet, ensure stale pills are cleared immediately.
    if (visibleChartAlerts(currentAlerts, activeProvider, activeSymbol).length === 0) {
      lastSignature = '';
      projectionListener?.([], null);
    }
    return;
  }
  for (const fn of redrawActiveLayers) {
    try {
      fn();
    } catch {
      // Ignore if canvas unmounted
    }
  }
}

export function setChartAlertLayerState(
  alerts: PriceAlert[],
  provider: string,
  symbol: string,
): void {
  currentAlerts = alerts;
  activeProvider = provider;
  activeSymbol = symbol;
  lastSignature = DIRTY_SIGNATURE;
  triggerAlertLayerRedraw();
}

export function setChartAlertDragPreview(alertId: string | null, price: number | null): void {
  draggingAlertId = alertId;
  draggingPreviewPrice = price;
  lastSignature = DIRTY_SIGNATURE;
  triggerAlertLayerRedraw();
}

export function setChartAlertProjectionListener(listener: ProjectionListener | null): void {
  projectionListener = listener;
  lastSignature = DIRTY_SIGNATURE;
}

registerRendererLayer({
  id: 'deplyze-price-alerts',
  create() {
    let canvas: HTMLCanvasElement;
    let lastArgs: Parameters<NonNullable<ReturnType<Parameters<typeof registerRendererLayer>[0]['create']>['render']>>[0] | null = null;
    const paint = (args: NonNullable<typeof lastArgs>) => {
      const { coords, scale, bounds } = args;
      const ctx = canvas?.getContext('2d');
      if (!ctx) return;
        const dpr = coords.dpr || 1;
        const cssW = canvas.width / dpr;
        const cssH = canvas.height / dpr;
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, cssW, cssH);

        const matching = visibleChartAlerts(currentAlerts, activeProvider, activeSymbol);

        const projected: ProjectedAlertLine[] = [];
        const converter = (yCss: number): number | null => {
          try {
            const p = coords.yToPrice(yCss, scale, bounds);
            return Number.isFinite(p) ? p : null;
          } catch {
            return null;
          }
        };

        if (matching.length > 0) {
          ctx.save();
          ctx.beginPath();
          ctx.rect(0, bounds.top, coords.width, bounds.height);
          ctx.clip();

          for (const alert of matching) {
            const effectivePrice =
              draggingAlertId === alert.id && draggingPreviewPrice !== null
                ? draggingPreviewPrice
                : alert.price;
            const rawY = coords.priceToY(effectivePrice, scale, bounds);
            if (!Number.isFinite(rawY)) continue;
            const y = Math.round(rawY * dpr) / dpr;
            const inBounds = y >= bounds.top + 4 && y <= bounds.top + bounds.height - 4;
            projected.push({ id: alert.id, alert: { ...alert, price: effectivePrice }, y, inBounds });

            if (!inBounds) continue;
            const isPaused = alert.status === 'paused';
            const lineColor = isPaused ? '#6b7280' : '#3898ff';

            ctx.beginPath();
            ctx.strokeStyle = lineColor;
            ctx.lineWidth = draggingAlertId === alert.id ? 1.5 : 1;
            ctx.setLineDash([5, 4]);
            ctx.moveTo(0, y + 0.5);
            ctx.lineTo(coords.width, y + 0.5);
            ctx.stroke();
            ctx.setLineDash([]);

            // Subtle right-edge price tick marker
            const label = formatAlertPrice(effectivePrice, alert.symbol);
            ctx.font = '600 10px "Roboto Mono", monospace';
            const tw = ctx.measureText(label).width;
            const padX = 5;
            const pillW = tw + padX * 2;
            const pillH = 18;
            const px = Math.max(0, coords.width - pillW);
            const py = y - pillH / 2;
            ctx.fillStyle = isPaused ? '#2b2f3a' : '#1b5fa8';
            ctx.beginPath();
            ctx.roundRect(px, py, pillW, pillH, 3);
            ctx.fill();
            ctx.fillStyle = '#f4f6fa';
            ctx.textBaseline = 'middle';
            ctx.fillText(label, px + padX, y + 0.5);
          }
          ctx.restore();
        }

        const sig = projected
          .map((p) => `${p.id}:${Math.round(p.y * 2)}:${p.alert.price}:${p.alert.status}:${p.inBounds ? 1 : 0}`)
          .join('|');
        if (sig !== lastSignature) {
          lastSignature = sig;
          projectionListener?.(projected, converter);
        }
    };
    const redraw = () => {
      if (lastArgs) paint(lastArgs);
    };
    return {
      mount(element) {
        canvas = element;
        redrawActiveLayers.add(redraw);
      },
      unmount() {
        redrawActiveLayers.delete(redraw);
        lastArgs = null;
      },
      render(args) {
        lastArgs = args;
        paint(args);
      },
    };
  },
});
