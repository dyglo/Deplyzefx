import * as Vela from '@luxalgo/vela';
import { registerRendererLayer } from '@luxalgo/vela/plugin';
import { getDrawingToolIcon } from './lib/icons/drawing-tools.ts';
import type { Drawing, DrawingPoint, DrawingTypeKey, Projector } from '@luxalgo/vela';

const api = Vela as unknown as {
  registerDrawingType: (meta: Record<string, any>) => void;
  drawingTypes: () => Array<Record<string, any>>;
};

export const CUSTOM_DRAWING_LAYER = 'toolrail-custom-drawings';

const CUSTOM_TYPES = [
  // Existing custom tools (all enabled)
  { id: 'tv_trianglepattern', label: 'Triangle pattern', group: 'patterns', kind: 'triangle', min: 4, max: 4, mode: 'click' },
  { id: 'tv_cycliclines', label: 'Cyclic lines', group: 'lines', kind: 'cyclic', min: 2, max: 2, mode: 'click' },
  { id: 'tv_timecycles', label: 'Time cycles', group: 'lines', kind: 'time-cycles', min: 2, max: 2, mode: 'drag' },
  { id: 'tv_sineline', label: 'Sine line', group: 'lines', kind: 'sine', min: 2, max: 2, mode: 'drag' },
  { id: 'tv_sector', label: 'Sector', group: 'measure', kind: 'sector', min: 3, max: 3, mode: 'click' },
  { id: 'tv_arrowmarker', label: 'Arrow marker', group: 'shapes', kind: 'arrow-marker', min: 2, max: 2, mode: 'drag' },
  { id: 'tv_doublecurve', label: 'Double curve', group: 'shapes', kind: 'double-curve', min: 4, max: 4, mode: 'click' },
  { id: 'tv_pin', label: 'Pin', group: 'annotations', kind: 'pin', min: 1, max: 1, mode: 'click' },

  // Newly enabled & implemented tools (0 disabled tools across the entire rail)
  { id: 'tv_pitchfan', label: 'Pitchfan', group: 'fib', kind: 'pitchfan', min: 3, max: 3, mode: 'click' },
  { id: 'tv_threedrives', label: 'Three drives pattern', group: 'patterns', kind: 'three-drives', min: 6, max: 6, mode: 'click' },
  { id: 'tv_elliotttriangle', label: 'Elliott triangle wave (ABCDE)', group: 'patterns', kind: 'elliott-triangle', min: 5, max: 5, mode: 'click' },
  { id: 'tv_elliottwxy', label: 'Elliott double combo wave (WXY)', group: 'patterns', kind: 'elliott-wxy', min: 4, max: 4, mode: 'click' },
  { id: 'tv_elliottwxyxz', label: 'Elliott triple combo wave (WXYXZ)', group: 'patterns', kind: 'elliott-wxyxz', min: 6, max: 6, mode: 'click' },
  { id: 'tv_positionforecast', label: 'Position forecast', group: 'measure', kind: 'forecast', min: 2, max: 2, mode: 'drag' },
  { id: 'tv_barspattern', label: 'Bars pattern', group: 'measure', kind: 'bars-pattern', min: 2, max: 2, mode: 'drag' },
  { id: 'tv_ghostfeed', label: 'Ghost feed', group: 'measure', kind: 'ghost-feed', min: 2, max: 2, mode: 'drag' },
  { id: 'tv_anchoredvp', label: 'Anchored volume profile', group: 'measure', kind: 'anchored-vp', min: 1, max: 1, mode: 'click' },
  { id: 'tv_anchoredtext', label: 'Anchored text', group: 'annotations', kind: 'anchored-text', min: 1, max: 1, mode: 'click' },
  { id: 'tv_table', label: 'Table', group: 'annotations', kind: 'table', min: 1, max: 1, mode: 'click' },
  { id: 'tv_image', label: 'Image', group: 'annotations', kind: 'image', min: 2, max: 2, mode: 'drag' },
  { id: 'tv_post', label: 'Post', group: 'annotations', kind: 'post', min: 1, max: 1, mode: 'click' },
  { id: 'tv_idea', label: 'Idea', group: 'annotations', kind: 'idea', min: 1, max: 1, mode: 'click' },
] as const;

type CustomId = (typeof CUSTOM_TYPES)[number]['id'];
type CustomMeta = (typeof CUSTOM_TYPES)[number];
const CUSTOM_BY_ID = new Map<string, CustomMeta>(CUSTOM_TYPES.map((tool) => [tool.id, tool]));

function stripLabel(label: string) {
  return label.replace(/<[^>]*>/g, '').replace(/&amp;/g, '&').trim();
}
function normalizedKey(label: string) {
  return stripLabel(label).replace(/&/g, ' and ').toLowerCase().replace(/[^a-z0-9]/g, '');
}

const standardStyle =
  api.drawingTypes().find((meta) => meta.type === 'trendline')?.defaultStyle ?? {
    lineColor: '#d1d4dc',
    lineWidth: 2,
    lineStyle: 'solid',
  };

const TEXT_TOOL_IDS = new Set<CustomId>([
  'tv_pin',
  'tv_arrowmarker',
  'tv_anchoredtext',
  'tv_table',
  'tv_image',
  'tv_post',
  'tv_idea',
  'tv_positionforecast',
]);

const FILL_TOOL_IDS = new Set<CustomId>([
  'tv_trianglepattern',
  'tv_sector',
  'tv_timecycles',
  'tv_threedrives',
  'tv_elliotttriangle',
  'tv_positionforecast',
  'tv_anchoredvp',
  'tv_table',
  'tv_image',
  'tv_post',
  'tv_idea',
]);

const DEFAULT_PLACEHOLDER: Partial<Record<CustomId, string>> = {
  tv_pin: 'Pin note',
  tv_anchoredtext: 'Anchored note',
  tv_table: 'Bias | Bullish\nEntry | Market\nTarget | +2R',
  tv_image: 'Chart snapshot',
  tv_post: 'Market Structure\nKey zone holding above support',
  tv_idea: 'Trade Idea · Long\nBreakout retest confirmation',
  tv_positionforecast: 'Target',
};

const imageCache = new Map<string, HTMLImageElement | 'error'>();

class ToolRailDrawing extends (Vela.Drawing as unknown as typeof Drawing) {
  readonly type: DrawingTypeKey;
  private readonly toolId: CustomId;
  private readonly minimum: number;
  private readonly maximum: number;
  private readonly mode: 'click' | 'drag' | 'freehand';
  private values: Record<string, unknown> = {};

  constructor(tool: CustomMeta, init: Record<string, any>) {
    super({ ...init, type: tool.id } as any);
    this.type = tool.id as unknown as DrawingTypeKey;
    this.toolId = tool.id;
    this.minimum = tool.min;
    this.maximum = tool.max;
    this.mode = tool.mode;
    this.values = { ...(init.props ?? {}) };
  }

  anchorSchema() {
    return {
      min: this.minimum,
      max: this.maximum,
      slots: Array.from({ length: this.maximum }, (_, i) => ({
        role: `Point ${i + 1}`,
        free: 'both' as const,
      })),
    };
  }

  placementMode() {
    return this.mode;
  }

  hitTest(px: number, py: number, proj: Projector, tol: number) {
    const pts = this.handlePoints(proj);
    if (pts.some(([x, y]) => Math.hypot(px - x, py - y) <= tol + 4)) return true;

    if ((this.toolId === 'tv_cycliclines' || this.toolId === 'tv_timecycles') && pts.length >= 2) {
      const step = Math.abs(pts[1][0] - pts[0][0]);
      if (step > 1 && Math.abs(px - (pts[0][0] + Math.round((px - pts[0][0]) / step) * step)) <= tol) return true;
    }

    if (this.toolId === 'tv_sineline' && pts.length >= 2) {
      const [a, b] = pts;
      const period = Math.max(2, Math.abs(b[0] - a[0]));
      const expectedY = (a[1] + b[1]) / 2 + (Math.abs(b[1] - a[1]) / 2) * Math.sin(((px - a[0]) * Math.PI * 2) / period);
      if (Math.abs(py - expectedY) <= tol) return true;
    }

    if (this.toolId === 'tv_anchoredvp' && pts.length >= 1) {
      if (Math.abs(px - pts[0][0]) <= tol + 4) return true;
      if (px >= pts[0][0] && px <= pts[0][0] + 92 && Math.abs(py - pts[0][1]) <= 70) return true;
    }

    if (
      (this.toolId === 'tv_anchoredtext' ||
        this.toolId === 'tv_table' ||
        this.toolId === 'tv_post' ||
        this.toolId === 'tv_idea') &&
      pts.length >= 1
    ) {
      const box = cardBoundsOf(this.toolId, pts[0]);
      if (px >= box.x - tol && px <= box.x + box.w + tol && py >= box.y - tol && py <= box.y + box.h + tol) {
        return true;
      }
    }

    if ((this.toolId === 'tv_image' || this.toolId === 'tv_positionforecast' || this.toolId === 'tv_barspattern' || this.toolId === 'tv_ghostfeed') && pts.length >= 2) {
      const minX = Math.min(pts[0][0], pts[1][0]);
      const maxX = Math.max(pts[0][0], pts[1][0]);
      const minY = Math.min(pts[0][1], pts[1][1]);
      const maxY = Math.max(pts[0][1], pts[1][1]);
      if (px >= minX - tol && px <= maxX + tol && py >= minY - tol && py <= maxY + tol) return true;
    }

    if (this.toolId === 'tv_trianglepattern' && pts.length >= 4 && pointInPolygon(px, py, polygonOf(this.toolId, pts))) return true;
    if (this.toolId === 'tv_sector' && pts.length >= 3 && pointInPolygon(px, py, polygonOf(this.toolId, pts))) return true;
    if (this.toolId === 'tv_pitchfan' && pts.length >= 3) {
      return pitchfanRays(pts).some(([a, b]) => segmentDistance(px, py, a[0], a[1], b[0], b[1]) <= tol);
    }

    return segmentsOf(this.toolId, pts).some(([a, b]) => segmentDistance(px, py, a[0], a[1], b[0], b[1]) <= tol);
  }

  hitHandle(px: number, py: number, proj: Projector, tol: number) {
    const pts = this.handlePoints(proj);
    let best = -1;
    let distance = tol;
    pts.forEach(([x, y], i) => {
      const d = Math.hypot(px - x, py - y);
      if (d <= distance) {
        best = i;
        distance = d;
      }
    });
    return best;
  }

  handlePoints(proj: Projector): Array<[number, number]> {
    return this.anchors.flatMap((point) => {
      const y = proj.yOf(point.price, this.paneId);
      return y == null ? [] : [[proj.xOf(point.time), y] as [number, number]];
    });
  }

  bounds(proj: Projector) {
    const pts = this.handlePoints(proj);
    if (!pts.length) return null;
    if (
      this.toolId === 'tv_anchoredtext' ||
      this.toolId === 'tv_table' ||
      this.toolId === 'tv_post' ||
      this.toolId === 'tv_idea'
    ) {
      return cardBoundsOf(this.toolId, pts[0]);
    }
    const xs = pts.map((p) => p[0]);
    const ys = pts.map((p) => p[1]);
    const x = Math.min(...xs);
    const y = Math.min(...ys);
    return { x, y, w: Math.max(1, Math.max(...xs) - x), h: Math.max(1, Math.max(...ys) - y) };
  }

  priceRange() {
    if (!this.anchors.length) return null;
    const values = this.anchors.map((p) => p.price);
    return { min: Math.min(...values), max: Math.max(...values) };
  }

  schema(): any {
    const fields: any[] = [
      { path: 'style.lineColor', label: 'Color', kind: 'color', group: 'line' },
      { path: 'style.lineWidth', label: 'Thickness', kind: 'number', min: 1, max: 8, step: 1, group: 'line' },
      { path: 'style.lineStyle', label: 'Line style', kind: 'lineStyle', group: 'line' },
    ];
    if (FILL_TOOL_IDS.has(this.toolId)) {
      fields.push(
        { path: 'style.fillColor', label: 'Background', kind: 'color', group: 'fill' },
        { path: 'style.fillOpacity', label: 'Background opacity', kind: 'opacity', min: 0, max: 1, step: 0.05, group: 'fill' },
      );
    }
    if (TEXT_TOOL_IDS.has(this.toolId)) {
      fields.push({
        path: 'text.value',
        label: this.toolId === 'tv_image' ? 'Image URL or Caption' : this.toolId === 'tv_table' ? 'Rows (Key | Value)' : 'Text',
        kind: 'text',
        group: 'text',
      });
    }
    return { fields, textIsContent: this.toolId === 'tv_pin' || this.toolId === 'tv_anchoredtext' };
  }

  placeholderText() {
    return DEFAULT_PLACEHOLDER[this.toolId] ?? null;
  }

  protected writeProps() {
    return Object.keys(this.values).length ? { ...this.values } : undefined;
  }

  protected readProps(props: Record<string, unknown>) {
    this.values = { ...props };
  }

  get toolValues() {
    return this.values;
  }
}

function cardBoundsOf(type: CustomId, origin: [number, number]) {
  const [x, y] = origin;
  if (type === 'tv_anchoredtext') return { x: x - 6, y: y - 24, w: 128, h: 28 };
  if (type === 'tv_table') return { x, y, w: 164, h: 78 };
  if (type === 'tv_post') return { x, y, w: 184, h: 62 };
  if (type === 'tv_idea') return { x, y, w: 180, h: 58 };
  return { x: x - 12, y: y - 12, w: 24, h: 24 };
}

function pitchfanRays(pts: Array<[number, number]>): Array<[[number, number], [number, number]]> {
  if (pts.length < 3) return [];
  const [a, b, c] = pts;
  const ratios = [0, 0.25, 0.5, 0.75, 1];
  return ratios.map((r) => {
    const tx = b[0] + (c[0] - b[0]) * r;
    const ty = b[1] + (c[1] - b[1]) * r;
    const dx = tx - a[0];
    const dy = ty - a[1];
    return [a, [a[0] + dx * 2.4, a[1] + dy * 2.4]] as [[number, number], [number, number]];
  });
}

function segmentsOf(type: CustomId, pts: Array<[number, number]>) {
  if (type === 'tv_trianglepattern' && pts.length >= 4) {
    return [
      [pts[0], pts[2]],
      [pts[1], pts[3]],
    ] as Array<[[number, number], [number, number]]>;
  }
  if (type === 'tv_sector' && pts.length >= 3) {
    return [
      [pts[0], pts[1]],
      [pts[0], pts[2]],
      [pts[1], pts[2]],
    ] as Array<[[number, number], [number, number]]>;
  }
  if (type === 'tv_pin' || type === 'tv_anchoredtext' || type === 'tv_table' || type === 'tv_post' || type === 'tv_idea' || type === 'tv_anchoredvp') {
    return [];
  }
  if (type === 'tv_sineline' || type === 'tv_timecycles' || type === 'tv_cycliclines') {
    return pts.length > 1 ? [[pts[0], pts[1]] as [[number, number], [number, number]]] : [];
  }
  if (type === 'tv_doublecurve' && pts.length >= 4) {
    const sampled: Array<[number, number]> = [];
    for (let i = 0; i <= 24; i++) {
      const t = i / 24;
      const u = 1 - t;
      sampled.push([
        u ** 3 * pts[0][0] + 3 * u ** 2 * t * pts[2][0] + 3 * u * t ** 2 * pts[3][0] + t ** 3 * pts[1][0],
        u ** 3 * pts[0][1] + 3 * u ** 2 * t * pts[2][1] + 3 * u * t ** 2 * pts[3][1] + t ** 3 * pts[1][1],
      ]);
    }
    return sampled.slice(1).map((p, i) => [sampled[i], p] as [[number, number], [number, number]]);
  }
  return pts.slice(1).map((p, i) => [pts[i], p] as [[number, number], [number, number]]);
}

function polygonOf(type: CustomId, pts: Array<[number, number]>) {
  return type === 'tv_trianglepattern' ? [pts[0], pts[2], pts[3], pts[1]] : pts.slice(0, 3);
}

function pointInPolygon(x: number, y: number, points: Array<[number, number]>) {
  if (points.length < 3) return false;
  let inside = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const [xi, yi] = points[i];
    const [xj, yj] = points[j];
    const crosses = (yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi;
    if (crosses) inside = !inside;
  }
  return inside;
}

function segmentDistance(px: number, py: number, ax: number, ay: number, bx: number, by: number) {
  const dx = bx - ax;
  const dy = by - ay;
  const length = dx * dx + dy * dy;
  const t = length ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / length)) : 0;
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

for (const tool of CUSTOM_TYPES) {
  api.registerDrawingType({
    type: tool.id,
    group: tool.group,
    label: tool.label,
    icon: getDrawingToolIcon(normalizedKey(tool.label)),
    defaultStyle: {
      ...standardStyle,
      ...(FILL_TOOL_IDS.has(tool.id) ? { fillColor: '#BE5334', fillOpacity: 0.14 } : {}),
      ...(tool.kind === 'time-cycles' ? { fillColor: '#38c0fd', fillOpacity: 0 } : {}),
    },
    create: (init: Record<string, any>) => new ToolRailDrawing(tool, init),
  });
}

function pointOf(anchor: DrawingPoint, args: any): [number, number] | null {
  const y = args.coords.priceToY(anchor.price, args.scale, args.bounds);
  return y == null || !Number.isFinite(y) ? null : [args.coords.timeToX(anchor.time), y];
}

function configure(ctx: CanvasRenderingContext2D, style: any) {
  ctx.strokeStyle = style.lineColor ?? '#d1d4dc';
  ctx.lineWidth = Math.max(1, style.lineWidth ?? 2);
  ctx.globalAlpha *= style.opacity ?? 1;
  ctx.setLineDash(style.lineStyle === 'dashed' ? [7, 5] : style.lineStyle === 'dotted' ? [2, 4] : []);
}

function drawLine(ctx: CanvasRenderingContext2D, a: [number, number], b: [number, number]) {
  ctx.beginPath();
  ctx.moveTo(...a);
  ctx.lineTo(...b);
  ctx.stroke();
}

function drawRoundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.lineTo(x + w - rr, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rr);
  ctx.lineTo(x + w, y + h - rr);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
  ctx.lineTo(x + rr, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rr);
  ctx.lineTo(x, y + rr);
  ctx.quadraticCurveTo(x, y, x + rr, y);
  ctx.closePath();
}

function drawTag(ctx: CanvasRenderingContext2D, x: number, y: number, label: string, color: string) {
  ctx.save();
  ctx.setLineDash([]);
  ctx.font = '600 10px Inter, sans-serif';
  const tw = ctx.measureText(label).width;
  drawRoundRect(ctx, x - tw / 2 - 5, y - 9, tw + 10, 17, 4);
  ctx.fillStyle = '#14161c';
  ctx.fill();
  ctx.strokeStyle = color;
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.fillStyle = color;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, x, y - 0.5);
  ctx.restore();
}

function arrowHead(ctx: CanvasRenderingContext2D, a: [number, number], b: [number, number]) {
  const angle = Math.atan2(b[1] - a[1], b[0] - a[0]);
  const size = 9;
  ctx.beginPath();
  ctx.moveTo(...b);
  ctx.lineTo(b[0] - size * Math.cos(angle - 0.42), b[1] - size * Math.sin(angle - 0.42));
  ctx.moveTo(...b);
  ctx.lineTo(b[0] - size * Math.cos(angle + 0.42), b[1] - size * Math.sin(angle + 0.42));
  ctx.stroke();
}

function paintDrawing(ctx: CanvasRenderingContext2D, doc: any, args: any, alpha = 1, selected = false) {
  if (doc.visible === false) return;
  const type = doc.type as CustomId;
  const meta = CUSTOM_BY_ID.get(type);
  if (!meta) return;
  const pts = (doc.anchors ?? []).map((a: DrawingPoint) => pointOf(a, args)).filter((p: any) => p) as Array<[number, number]>;
  if (!pts.length) return;

  ctx.save();
  configure(ctx, doc.style ?? {});
  ctx.globalAlpha *= alpha;
  const accent = doc.style?.lineColor ?? '#d1d4dc';
  const fillCol = doc.style?.fillColor ?? '#BE5334';
  const fillOp = doc.style?.fillOpacity ?? 0.14;

  const closeFill = (vertices: Array<[number, number]>) => {
    if (vertices.length < 3) return;
    ctx.beginPath();
    ctx.moveTo(...vertices[0]);
    for (const p of vertices.slice(1)) ctx.lineTo(...p);
    ctx.closePath();
    ctx.save();
    ctx.fillStyle = fillCol;
    ctx.globalAlpha = alpha * fillOp;
    ctx.fill();
    ctx.restore();
    ctx.stroke();
  };

  switch (meta.kind) {
    case 'triangle':
      if (pts.length >= 4) {
        closeFill([pts[0], pts[2], pts[3], pts[1]]);
        drawLine(ctx, pts[0], pts[2]);
        drawLine(ctx, pts[1], pts[3]);
      } else if (pts.length >= 2) {
        for (let i = 1; i < pts.length; i++) drawLine(ctx, pts[i - 1], pts[i]);
      }
      break;

    case 'sector':
      if (pts.length >= 3) {
        const [origin, p1, p2] = pts;
        const r = Math.max(8, Math.hypot(p1[0] - origin[0], p1[1] - origin[1]));
        const a1 = Math.atan2(p1[1] - origin[1], p1[0] - origin[0]);
        const a2 = Math.atan2(p2[1] - origin[1], p2[0] - origin[0]);
        ctx.beginPath();
        ctx.moveTo(origin[0], origin[1]);
        ctx.arc(origin[0], origin[1], r, a1, a2, false);
        ctx.closePath();
        ctx.save();
        ctx.fillStyle = fillCol;
        ctx.globalAlpha = alpha * fillOp;
        ctx.fill();
        ctx.restore();
        ctx.stroke();
      } else if (pts.length === 2) {
        drawLine(ctx, pts[0], pts[1]);
      }
      break;

    case 'arrow-marker':
      if (pts.length >= 2) {
        drawLine(ctx, pts[0], pts[1]);
        arrowHead(ctx, pts[0], pts[1]);
        const value = doc.text?.value;
        if (value) {
          ctx.fillStyle = doc.text?.color ?? accent;
          ctx.font = '12px Inter, sans-serif';
          ctx.fillText(value, pts[1][0] + 9, pts[1][1] - 9);
        }
      }
      break;

    case 'double-curve':
      if (pts.length >= 4) {
        ctx.beginPath();
        ctx.moveTo(...pts[0]);
        ctx.bezierCurveTo(...pts[2], ...pts[3], ...pts[1]);
        ctx.stroke();
      } else if (pts.length >= 2) {
        for (let i = 1; i < pts.length; i++) drawLine(ctx, pts[i - 1], pts[i]);
      }
      break;

    case 'pin': {
      const [x, y] = pts[0];
      ctx.beginPath();
      ctx.moveTo(x, y + 4);
      ctx.bezierCurveTo(x - 2, y + 1, x - 9, y - 5, x - 9, y - 11);
      ctx.arc(x, y - 11, 9, Math.PI, 0);
      ctx.bezierCurveTo(x + 9, y - 5, x + 2, y + 1, x, y + 4);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(x, y - 11, 2.4, 0, Math.PI * 2);
      ctx.stroke();
      if (selected && doc.text?.value) {
        ctx.fillStyle = doc.text.color ?? '#d1d4dc';
        ctx.font = '12px Inter, sans-serif';
        ctx.fillText(doc.text.value, x + 10, y - 14);
      }
      break;
    }

    case 'cyclic':
    case 'time-cycles':
      if (pts.length >= 2) {
        const step = Math.abs(pts[1][0] - pts[0][0]);
        if (step > 1) {
          const from = Math.min(pts[0][0], pts[1][0]);
          const to = args.coords.width;
          const top = args.bounds.top;
          const bottom = top + args.bounds.height;
          let i = 0;
          for (let x = from; x <= to && i++ < 500; x += step) {
            if (meta.kind === 'time-cycles' && i % 2 === 0 && (doc.style?.fillOpacity ?? 0) > 0) {
              ctx.save();
              ctx.fillStyle = doc.style?.fillColor ?? '#38c0fd';
              ctx.globalAlpha *= doc.style?.fillOpacity ?? 0;
              ctx.fillRect(x - step, top, step, args.bounds.height);
              ctx.restore();
            }
            ctx.beginPath();
            ctx.moveTo(x, top);
            ctx.lineTo(x, bottom);
            ctx.stroke();
          }
        }
      }
      break;

    case 'sine':
      if (pts.length >= 2) {
        const [a, b] = pts;
        const period = Math.max(2, Math.abs(b[0] - a[0]));
        const amplitude = Math.max(1, Math.abs(b[1] - a[1]) / 2);
        const mid = (a[1] + b[1]) / 2;
        ctx.beginPath();
        for (let x = 0; x <= args.coords.width; x += 2) {
          const y = mid + amplitude * Math.sin(((x - a[0]) * Math.PI * 2) / period);
          if (x === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
      }
      break;

    case 'pitchfan':
      if (pts.length >= 3) {
        const rays = pitchfanRays(pts);
        drawLine(ctx, pts[1], pts[2]);
        rays.forEach(([a, b], idx) => {
          ctx.save();
          if (idx === 1 || idx === 3) ctx.setLineDash([4, 4]);
          drawLine(ctx, a, b);
          ctx.restore();
        });
      } else if (pts.length === 2) {
        drawLine(ctx, pts[0], pts[1]);
      }
      break;

    case 'three-drives': {
      for (let i = 1; i < pts.length; i++) drawLine(ctx, pts[i - 1], pts[i]);
      if (pts.length >= 3) closeFill([pts[0], pts[1], pts[2]]);
      if (pts.length >= 5) closeFill([pts[2], pts[3], pts[4]]);
      const labels = ['1', 'A', '2', 'B', '3', 'C'];
      pts.forEach((p, idx) => drawTag(ctx, p[0], p[1] - 14, labels[idx] ?? String(idx + 1), accent));
      break;
    }

    case 'elliott-triangle': {
      for (let i = 1; i < pts.length; i++) drawLine(ctx, pts[i - 1], pts[i]);
      if (pts.length >= 5) {
        ctx.save();
        ctx.setLineDash([5, 4]);
        drawLine(ctx, pts[0], pts[2]);
        drawLine(ctx, pts[2], pts[4]);
        drawLine(ctx, pts[1], pts[3]);
        ctx.restore();
      }
      const labels = ['A', 'B', 'C', 'D', 'E'];
      pts.forEach((p, idx) => drawTag(ctx, p[0], p[1] + (idx % 2 === 0 ? -14 : 14), labels[idx] ?? '', accent));
      break;
    }

    case 'elliott-wxy': {
      for (let i = 1; i < pts.length; i++) drawLine(ctx, pts[i - 1], pts[i]);
      const labels = ['0', 'W', 'X', 'Y'];
      pts.forEach((p, idx) => drawTag(ctx, p[0], p[1] + (idx % 2 === 1 ? -14 : 14), labels[idx] ?? '', accent));
      break;
    }

    case 'elliott-wxyxz': {
      for (let i = 1; i < pts.length; i++) drawLine(ctx, pts[i - 1], pts[i]);
      const labels = ['0', 'W', 'X', 'Y', 'X', 'Z'];
      pts.forEach((p, idx) => drawTag(ctx, p[0], p[1] + (idx % 2 === 1 ? -14 : 14), labels[idx] ?? '', accent));
      break;
    }

    case 'forecast':
      if (pts.length >= 2) {
        const [a, b] = pts;
        const p0 = doc.anchors?.[0]?.price ?? 0;
        const p1 = doc.anchors?.[1]?.price ?? 0;
        const diff = p1 - p0;
        const pct = p0 !== 0 ? (diff / p0) * 100 : 0;
        const up = diff >= 0;
        const tint = up ? '#089981' : '#F23645';
        const minX = Math.min(a[0], b[0]);
        const minY = Math.min(a[1], b[1]);
        const w = Math.max(24, Math.abs(b[0] - a[0]));
        const h = Math.max(18, Math.abs(b[1] - a[1]));
        drawRoundRect(ctx, minX, minY, w, h, 5);
        ctx.save();
        ctx.fillStyle = tint;
        ctx.globalAlpha = alpha * 0.14;
        ctx.fill();
        ctx.restore();
        ctx.strokeStyle = tint;
        ctx.stroke();
        drawLine(ctx, a, b);
        arrowHead(ctx, a, b);
        const label = `${doc.text?.value || 'Forecast'} ${diff >= 0 ? '+' : ''}${pct.toFixed(2)}%`;
        drawTag(ctx, b[0], b[1] + (up ? -14 : 16), label, tint);
      }
      break;

    case 'bars-pattern':
    case 'ghost-feed':
      if (pts.length >= 2) {
        const [a, b] = pts;
        const steps = meta.kind === 'ghost-feed' ? 14 : 10;
        const dx = (b[0] - a[0]) / steps;
        const dy = (b[1] - a[1]) / steps;
        const barW = Math.max(3, Math.min(9, Math.abs(dx) * 0.58));
        ctx.save();
        ctx.setLineDash([]);
        for (let i = 0; i < steps; i++) {
          const wave = Math.sin(i * 1.45 + (meta.kind === 'ghost-feed' ? 0.7 : 0)) * Math.max(8, Math.abs(b[1] - a[1]) * 0.14);
          const nextWave = Math.sin((i + 1) * 1.45 + (meta.kind === 'ghost-feed' ? 0.7 : 0)) * Math.max(8, Math.abs(b[1] - a[1]) * 0.14);
          const x = a[0] + dx * (i + 0.5);
          const openY = a[1] + dy * i + wave;
          const closeY = a[1] + dy * (i + 1) + nextWave;
          const isUp = closeY <= openY;
          const col = isUp ? '#089981' : '#F23645';
          const highY = Math.min(openY, closeY) - 6;
          const lowY = Math.max(openY, closeY) + 6;
          ctx.strokeStyle = col;
          ctx.fillStyle = col;
          ctx.globalAlpha = alpha * (meta.kind === 'ghost-feed' ? 0.55 : 0.72);
          ctx.lineWidth = 1.2;
          drawLine(ctx, [x, highY], [x, lowY]);
          ctx.fillRect(x - barW / 2, Math.min(openY, closeY), barW, Math.max(2, Math.abs(closeY - openY)));
        }
        ctx.restore();
      }
      break;

    case 'anchored-vp': {
      const [x, y] = pts[0];
      const top = args.bounds.top;
      const bottom = top + args.bounds.height;
      ctx.save();
      ctx.setLineDash([4, 4]);
      drawLine(ctx, [x, top], [x, bottom]);
      ctx.setLineDash([]);
      const rows = 15;
      const rowH = 8;
      const startY = y - (rows * rowH) / 2;
      for (let i = 0; i < rows; i++) {
        const dist = Math.abs(i - (rows - 1) / 2) / ((rows - 1) / 2);
        const weight = Math.exp(-dist * dist * 2.2) * (0.78 + 0.22 * Math.cos(i * 1.9));
        const width = Math.max(10, Math.round(weight * 88));
        const ry = startY + i * rowH;
        const isPoc = i === Math.floor(rows / 2);
        ctx.fillStyle = isPoc ? '#BE5334' : fillCol;
        ctx.globalAlpha = alpha * (isPoc ? 0.78 : 0.34);
        drawRoundRect(ctx, x + 2, ry, width, rowH - 2, 2);
        ctx.fill();
      }
      ctx.restore();
      break;
    }

    case 'anchored-text': {
      const [x, y] = pts[0];
      const text = doc.text?.value || DEFAULT_PLACEHOLDER.tv_anchoredtext!;
      ctx.save();
      ctx.setLineDash([]);
      ctx.font = '500 11px Inter, sans-serif';
      const w = Math.max(76, ctx.measureText(text).width + 20);
      drawRoundRect(ctx, x - 6, y - 24, w, 26, 6);
      ctx.fillStyle = '#15171e';
      ctx.fill();
      ctx.strokeStyle = accent;
      ctx.lineWidth = 1.2;
      ctx.stroke();
      ctx.fillStyle = '#e2e4e9';
      ctx.textBaseline = 'middle';
      ctx.fillText(text, x + 4, y - 11);
      ctx.restore();
      break;
    }

    case 'table': {
      const [x, y] = pts[0];
      const raw = String(doc.text?.value || DEFAULT_PLACEHOLDER.tv_table);
      const rows = raw.split(/\r?\n/).slice(0, 6).map((line) => {
        const [k, v = '—'] = line.split('|').map((s) => s.trim());
        return [k || 'Row', v] as [string, string];
      });
      const rowH = 22;
      const w = 164;
      const h = Math.max(44, rows.length * rowH + 8);
      ctx.save();
      ctx.setLineDash([]);
      drawRoundRect(ctx, x, y, w, h, 7);
      ctx.fillStyle = '#14161cf0';
      ctx.fill();
      ctx.strokeStyle = accent;
      ctx.lineWidth = 1.2;
      ctx.stroke();
      ctx.font = '500 10px Inter, sans-serif';
      rows.forEach(([k, v], idx) => {
        const ry = y + 4 + idx * rowH;
        if (idx > 0) {
          ctx.strokeStyle = '#262932';
          drawLine(ctx, [x + 6, ry], [x + w - 6, ry]);
        }
        ctx.fillStyle = '#8a8f98';
        ctx.textBaseline = 'middle';
        ctx.textAlign = 'left';
        ctx.fillText(k, x + 10, ry + rowH / 2);
        ctx.fillStyle = '#e4e6eb';
        ctx.textAlign = 'right';
        ctx.fillText(v, x + w - 10, ry + rowH / 2);
      });
      ctx.restore();
      break;
    }

    case 'image':
      if (pts.length >= 2) {
        const [a, b] = pts;
        const x = Math.min(a[0], b[0]);
        const y = Math.min(a[1], b[1]);
        const w = Math.max(64, Math.abs(b[0] - a[0]));
        const h = Math.max(48, Math.abs(b[1] - a[1]));
        const val = String(doc.text?.value || DEFAULT_PLACEHOLDER.tv_image).trim();
        ctx.save();
        ctx.setLineDash([]);
        drawRoundRect(ctx, x, y, w, h, 7);
        ctx.fillStyle = '#15171ee8';
        ctx.fill();
        ctx.strokeStyle = accent;
        ctx.lineWidth = 1.3;
        ctx.stroke();
        if (/^(https?:|data:image\/)/i.test(val) && typeof Image !== 'undefined') {
          let cached = imageCache.get(val);
          if (!cached) {
            const img = new Image();
            img.crossOrigin = 'anonymous';
            img.onerror = () => imageCache.set(val, 'error');
            img.src = val;
            imageCache.set(val, img);
            cached = img;
          }
          if (cached !== 'error' && cached.complete && cached.naturalWidth > 0) {
            ctx.save();
            drawRoundRect(ctx, x + 2, y + 2, w - 4, h - 4, 5);
            ctx.clip();
            ctx.drawImage(cached, x + 2, y + 2, w - 4, h - 4);
            ctx.restore();
            ctx.restore();
            break;
          }
        }
        ctx.fillStyle = '#8a8f98';
        ctx.font = '500 10px Inter, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(val.slice(0, 28), x + w / 2, y + h / 2);
        ctx.restore();
      }
      break;

    case 'post':
    case 'idea': {
      const [x, y] = pts[0];
      const raw = String(doc.text?.value || DEFAULT_PLACEHOLDER[type]);
      const [title, body = ''] = raw.split(/\r?\n/);
      const w = 184;
      const h = body ? 58 : 34;
      const badgeColor = meta.kind === 'idea' ? '#089981' : '#BE5334';
      ctx.save();
      ctx.setLineDash([]);
      drawRoundRect(ctx, x, y, w, h, 7);
      ctx.fillStyle = '#14161cf2';
      ctx.fill();
      ctx.strokeStyle = '#2d313d';
      ctx.lineWidth = 1;
      ctx.stroke();
      drawRoundRect(ctx, x + 6, y + 7, 3, h - 14, 1.5);
      ctx.fillStyle = badgeColor;
      ctx.fill();
      ctx.fillStyle = '#e5e7ec';
      ctx.font = '600 11px Inter, sans-serif';
      ctx.textBaseline = 'top';
      ctx.fillText(title.slice(0, 26), x + 16, y + 9);
      if (body) {
        ctx.fillStyle = '#8f94a0';
        ctx.font = '400 10px Inter, sans-serif';
        ctx.fillText(body.slice(0, 30), x + 16, y + 29);
      }
      ctx.restore();
      break;
    }
  }

  ctx.restore();
}

registerRendererLayer({
  id: CUSTOM_DRAWING_LAYER,
  placement: 'above-data',
  create: () => {
    let canvas: HTMLCanvasElement | undefined;
    return {
      mount(node) {
        canvas = node;
      },
      render(args: any) {
        if (!canvas) return;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        const dpr = args.coords.dpr ?? 1;
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, args.coords.width, args.coords.height);
        const data = args.data as { drawings?: any[]; draft?: any; selected?: string[] } | undefined;
        const selectedIds = new Set(data?.selected ?? []);
        ctx.save();
        ctx.beginPath();
        ctx.rect(0, args.bounds.top, args.coords.width, args.coords.height);
        ctx.clip();
        for (const doc of data?.drawings ?? []) paintDrawing(ctx, doc, args, 1, selectedIds.has(doc.id));
        if (data?.draft) paintDrawing(ctx, data.draft, args, 0.65);
        for (const doc of data?.drawings ?? []) {
          if (data?.selected?.includes(doc.id) && CUSTOM_BY_ID.has(doc.type)) {
            const points = (doc.anchors ?? []).map((a: DrawingPoint) => pointOf(a, args)).filter((p: any) => p) as Array<[number, number]>;
            ctx.save();
            ctx.setLineDash([]);
            ctx.fillStyle = '#ffffff';
            ctx.strokeStyle = '#BE5334';
            ctx.lineWidth = 1.6;
            for (const [x, y] of points) {
              ctx.beginPath();
              ctx.arc(x, y, 4, 0, Math.PI * 2);
              ctx.fill();
              ctx.stroke();
            }
            ctx.restore();
          }
        }
        ctx.restore();
      },
    };
  },
});

export function customDrawingPayload(chart: any, draft: any = null, selected: string[] = []) {
  return { drawings: chart.drawings.all(), draft, selected };
}

export function isCustomDrawingType(type: string) {
  return CUSTOM_BY_ID.has(type);
}

export function customToolType(toolLabel: string): string | undefined {
  const key = normalizedKey(toolLabel);
  return CUSTOM_TYPES.find((tool) => normalizedKey(tool.label) === key)?.id;
}

export function pushCustomDrawingData(rendererControl: unknown, chart: any, draft: any = null, selected: string[] = []) {
  const nativeRenderer = (rendererControl as { renderer?: { setNativeData?: (id: string, data: unknown) => void } } | null)?.renderer;
  nativeRenderer?.setNativeData?.(CUSTOM_DRAWING_LAYER, customDrawingPayload(chart, draft, selected));
}
