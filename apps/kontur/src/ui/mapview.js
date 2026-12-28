/**
 * Рабочее поле карты: контур, сетка, отметки ученика, масштабирование.
 * Умеет рисовать и в режиме просмотра (учитель), и в режиме работы (ученик).
 */

const DEFAULT_COLOR = '#233746';

export const TOOLS = [
  { id: 'pan', icon: '✥', label: 'Двигать карту' },
  { id: 'point', icon: '●', label: 'Точка' },
  { id: 'line', icon: '〰', label: 'Линия' },
  { id: 'text', icon: 'Т', label: 'Подпись' },
  { id: 'area', icon: '▱', label: 'Область' },
  { id: 'erase', icon: '✕', label: 'Удалить' },
];

export class MapView {
  /**
   * @param {HTMLCanvasElement} canvas
   * @param {object} options
   */
  constructor(canvas, options = {}) {
    this.canvas = canvas;
    this.map = options.map || { rings: [], aspect: 1.6 };
    this.marks = options.marks || [];
    this.legend = options.legend || [];
    this.activeLegendId = options.activeLegendId || null;
    this.tool = options.tool || 'point';
    this.editable = options.editable !== false;
    this.onMarksChange = options.onMarksChange || (() => {});
    this.onNeedLabel = options.onNeedLabel || null;

    this.zoom = 1;
    this.pan = { x: 0, y: 0 };
    this.pointers = new Map();
    this.drag = null;
    this.size = { width: 0, height: 0 };
    this.ctx = typeof canvas.getContext === 'function' ? canvas.getContext('2d') : null;

    this.#bind();
    this.resize();
    this.fit();
  }

  setMap(map) {
    this.map = map || { rings: [], aspect: 1.6 };
    this.fit();
    this.draw();
  }

  setMarks(marks) {
    this.marks = marks || [];
    this.draw();
  }

  setLegend(legend) {
    this.legend = legend || [];
    this.draw();
  }

  setActiveLegend(id) {
    this.activeLegendId = id || null;
  }

  setTool(tool) {
    this.tool = tool;
  }

  destroy() {
    this.destroyed = true;
    this.observer?.disconnect?.();
    window.removeEventListener('resize', this.handleResize);
  }

  handleResize = () => {
    this.resize();
    this.draw();
  };

  resize() {
    const rect = this.canvas.getBoundingClientRect?.() || { width: 0, height: 0 };
    const width = Math.max(1, Math.round(rect.width || this.canvas.width || 320));
    const height = Math.max(1, Math.round(rect.height || this.canvas.height || 320));
    const dpr = window.devicePixelRatio || 1;
    this.size = { width, height };
    this.dpr = dpr;
    if (this.canvas.width !== Math.round(width * dpr) || this.canvas.height !== Math.round(height * dpr)) {
      this.canvas.width = Math.round(width * dpr);
      this.canvas.height = Math.round(height * dpr);
    }
  }

  /** Прямоугольник карты на экране при текущем масштабе. */
  rect() {
    const aspect = this.map.aspect || 1.6;
    const { width, height } = this.size;
    const padding = 14;
    const availableWidth = Math.max(40, width - padding * 2);
    const availableHeight = Math.max(40, height - padding * 2);
    const baseWidth = Math.min(availableWidth, availableHeight * aspect);
    const baseHeight = baseWidth / aspect;
    const zoom = this.zoom;
    const w = baseWidth * zoom;
    const h = baseHeight * zoom;
    return {
      x: (width - w) / 2 + this.pan.x,
      y: (height - h) / 2 + this.pan.y,
      width: w,
      height: h,
    };
  }

  fit() {
    this.zoom = 1;
    this.pan = { x: 0, y: 0 };
    this.draw();
  }

  zoomBy(factor, anchor) {
    const next = Math.min(12, Math.max(1, this.zoom * factor));
    if (next === this.zoom) return;
    const rect = this.rect();
    const point = anchor || { x: this.size.width / 2, y: this.size.height / 2 };
    const relX = (point.x - rect.x) / rect.width;
    const relY = (point.y - rect.y) / rect.height;
    this.zoom = next;
    const after = this.rect();
    this.pan.x += point.x - (after.x + relX * after.width);
    this.pan.y += point.y - (after.y + relY * after.height);
    this.#clampPan();
    this.draw();
  }

  #clampPan() {
    const rect = this.rect();
    const limitX = Math.max(0, rect.width / 2);
    const limitY = Math.max(0, rect.height / 2);
    const freeX = Math.max(0, (rect.width - this.size.width) / 2) + 40;
    const freeY = Math.max(0, (rect.height - this.size.height) / 2) + 40;
    this.pan.x = Math.max(-limitX - freeX, Math.min(limitX + freeX, this.pan.x));
    this.pan.y = Math.max(-limitY - freeY, Math.min(limitY + freeY, this.pan.y));
  }

  toScreen(nx, ny) {
    const rect = this.rect();
    return { x: rect.x + nx * rect.width, y: rect.y + ny * rect.height };
  }

  fromScreen(x, y) {
    const rect = this.rect();
    return {
      x: Math.min(1, Math.max(0, (x - rect.x) / rect.width)),
      y: Math.min(1, Math.max(0, (y - rect.y) / rect.height)),
    };
  }

  legendItemFor(id) {
    return this.legend.find((item) => item.id === id) || null;
  }

  colorFor(mark) {
    const item = this.legendItemFor(mark.legendId);
    return item?.color || DEFAULT_COLOR;
  }

  shapeFor(mark) {
    const item = this.legendItemFor(mark.legendId);
    return item?.shape || 'dot';
  }

  draw() {
    const ctx = this.ctx;
    if (!ctx) return;
    const dpr = this.dpr || 1;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, this.size.width, this.size.height);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, this.size.width, this.size.height);

    const rect = this.rect();
    // Море и фон рабочего поля.
    ctx.fillStyle = '#f3f7f8';
    ctx.fillRect(rect.x, rect.y, rect.width, rect.height);

    this.#drawGrid(ctx, rect);
    this.#drawRings(ctx, rect);
    for (const mark of this.marks) this.#drawMark(ctx, mark, rect);
    this.#drawScale(ctx, rect);
  }

  #drawGrid(ctx, rect) {
    ctx.save();
    ctx.strokeStyle = '#dde6e9';
    ctx.lineWidth = 1;
    ctx.setLineDash([3, 5]);
    for (let i = 1; i < 10; i += 1) {
      const x = rect.x + (rect.width * i) / 10;
      const y = rect.y + (rect.height * i) / 10;
      ctx.beginPath();
      ctx.moveTo(x, rect.y);
      ctx.lineTo(x, rect.y + rect.height);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(rect.x, y);
      ctx.lineTo(rect.x + rect.width, y);
      ctx.stroke();
    }
    ctx.restore();
  }

  #drawRings(ctx, rect) {
    ctx.save();
    ctx.beginPath();
    for (const ring of this.map.rings || []) {
      if (!ring.length) continue;
      ring.forEach(([nx, ny], index) => {
        const x = rect.x + nx * rect.width;
        const y = rect.y + ny * rect.height;
        if (index === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.closePath();
    }
    ctx.fillStyle = '#e7edef';
    ctx.fill('evenodd');
    ctx.strokeStyle = '#95a4ad';
    ctx.lineWidth = Math.max(1, 1.2 * Math.min(this.zoom, 3));
    ctx.stroke();
    ctx.restore();
  }

  #drawMark(ctx, mark, rect) {
    const color = this.colorFor(mark);
    const first = mark.points[0];
    if (!first) return;
    ctx.save();
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = 2.5;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';

    if (mark.tool === 'line' || mark.tool === 'area') {
      ctx.beginPath();
      mark.points.forEach(([nx, ny], index) => {
        const x = rect.x + nx * rect.width;
        const y = rect.y + ny * rect.height;
        if (index === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      if (mark.tool === 'area') {
        ctx.closePath();
        ctx.fillStyle = withAlpha(color, 0.22);
        ctx.fill();
      }
      ctx.stroke();
      if (mark.label) this.#drawLabel(ctx, mark, rect, 'middle');
      ctx.restore();
      return;
    }

    if (mark.tool === 'text') {
      this.#drawLabel(ctx, mark, rect, 'start', true);
      ctx.restore();
      return;
    }

    // Точка.
    const x = rect.x + first[0] * rect.width;
    const y = rect.y + first[1] * rect.height;
    const radius = 7;
    ctx.beginPath();
    const shape = this.shapeFor(mark);
    if (shape === 'triangle') {
      ctx.moveTo(x, y - radius);
      ctx.lineTo(x + radius, y + radius);
      ctx.lineTo(x - radius, y + radius);
      ctx.closePath();
    } else if (shape === 'square') {
      ctx.rect(x - radius + 1, y - radius + 1, radius * 2 - 2, radius * 2 - 2);
    } else if (shape === 'star') {
      for (let i = 0; i < 10; i += 1) {
        const angle = (Math.PI / 5) * i - Math.PI / 2;
        const r = i % 2 === 0 ? radius + 2 : radius - 2;
        const px = x + Math.cos(angle) * r;
        const py = y + Math.sin(angle) * r;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
    } else {
      ctx.arc(x, y, radius, 0, Math.PI * 2);
    }
    ctx.fill();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2;
    ctx.stroke();

    if (mark.label) this.#drawLabel(ctx, mark, rect, 'start');
    ctx.restore();
  }

  #drawLabel(ctx, mark, rect, align, strong = false) {
    const anchor = mark.points[mark.points.length - 1];
    const x = rect.x + anchor[0] * rect.width;
    const y = rect.y + anchor[1] * rect.height;
    const offsetX = mark.tool === 'point' ? 11 : 4;
    const offsetY = mark.tool === 'point' ? -1 : -10;
    ctx.save();
    ctx.font = `${strong ? 600 : 500} 13px -apple-system, "Segoe UI", Roboto, sans-serif`;
    ctx.textAlign = align;
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 3.5;
    ctx.strokeStyle = 'rgba(255,255,255,0.9)';
    ctx.strokeText(mark.label, x + offsetX, y + offsetY);
    ctx.fillStyle = strong ? this.colorFor(mark) : '#16202a';
    ctx.fillText(mark.label, x + offsetX, y + offsetY);
    ctx.restore();
  }

  #drawScale(ctx, rect) {
    ctx.save();
    ctx.fillStyle = '#9aa8b0';
    ctx.font = '11px -apple-system, "Segoe UI", Roboto, sans-serif';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'bottom';
    const label = this.map.title ? `${this.map.title}` : '';
    if (label) ctx.fillText(label, rect.x + rect.width - 6, rect.y + rect.height - 6);
    ctx.restore();
  }

  hitTest(x, y) {
    const rect = this.rect();
    let best = null;
    let bestDistance = Infinity;
    for (const mark of this.marks) {
      const points = mark.points.map(([nx, ny]) => ({
        x: rect.x + nx * rect.width,
        y: rect.y + ny * rect.height,
      }));
      if (mark.tool === 'point' || mark.tool === 'text') {
        const point = points[0];
        const distance = Math.hypot(point.x - x, point.y - y);
        if (distance < 24 && distance < bestDistance) {
          best = mark;
          bestDistance = distance;
        }
      } else {
        for (let i = 1; i < points.length; i += 1) {
          const distance = distanceToSegment({ x, y }, points[i - 1], points[i]);
          if (distance < 16 && distance < bestDistance) {
            best = mark;
            bestDistance = distance;
          }
        }
      }
    }
    return best;
  }

  #bind() {
    const canvas = this.canvas;
    this.handleResize = this.handleResize.bind(this);
    window.addEventListener('resize', this.handleResize);
    if (typeof ResizeObserver === 'function') {
      this.observer = new ResizeObserver(() => this.handleResize());
      this.observer.observe(canvas);
    }

    canvas.addEventListener('pointerdown', (event) => this.#onPointerDown(event));
    canvas.addEventListener('pointermove', (event) => this.#onPointerMove(event));
    canvas.addEventListener('pointerup', (event) => this.#onPointerUp(event));
    canvas.addEventListener('pointercancel', (event) => this.#onPointerUp(event));
    canvas.addEventListener('wheel', (event) => {
      if (!this.editable) return;
      event.preventDefault();
      this.zoomBy(event.deltaY < 0 ? 1.12 : 1 / 1.12, this.#localPoint(event));
    }, { passive: false });
    canvas.addEventListener('gesturestart', (event) => event.preventDefault());
  }

  #localPoint(event) {
    const rect = this.canvas.getBoundingClientRect?.() || { left: 0, top: 0 };
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  }

  #onPointerDown(event) {
    if (this.destroyed) return;
    this.canvas.setPointerCapture?.(event.pointerId);
    this.pointers.set(event.pointerId, this.#localPoint(event));
    if (this.pointers.size === 2) {
      const [a, b] = [...this.pointers.values()];
      this.pinch = { distance: Math.hypot(a.x - b.x, a.y - b.y), zoom: this.zoom };
      this.drag = null;
      return;
    }
    const point = this.#localPoint(event);
    if (!this.editable || this.tool === 'pan') {
      this.drag = { kind: 'pan', start: point, pan: { ...this.pan }, moved: false };
      return;
    }
    if (this.tool === 'point' || this.tool === 'text') {
      this.drag = { kind: 'tap', start: point, moved: false };
      return;
    }
    if (this.tool === 'erase') {
      this.drag = { kind: 'tap', start: point, moved: false };
      return;
    }
    this.drag = { kind: 'draw', start: point, points: [this.fromScreen(point.x, point.y)], moved: false };
  }

  #onPointerMove(event) {
    if (this.destroyed) return;
    if (!this.pointers.has(event.pointerId)) return;
    const point = this.#localPoint(event);
    this.pointers.set(event.pointerId, point);

    if (this.pointers.size === 2 && this.pinch) {
      const [a, b] = [...this.pointers.values()];
      const distance = Math.hypot(a.x - b.x, a.y - b.y);
      const factor = distance / Math.max(1, this.pinch.distance);
      this.zoom = Math.min(12, Math.max(1, this.pinch.zoom * factor));
      this.#clampPan();
      this.draw();
      return;
    }

    if (!this.drag) return;
    if (this.drag.kind === 'pan') {
      this.pan.x = this.drag.pan.x + (point.x - this.drag.start.x);
      this.pan.y = this.drag.pan.y + (point.y - this.drag.start.y);
      this.drag.moved = true;
      this.#clampPan();
      this.draw();
      return;
    }
    if (this.drag.kind === 'draw') {
      this.drag.moved = true;
      const normalized = this.fromScreen(point.x, point.y);
      const last = this.drag.points[this.drag.points.length - 1];
      if (Math.hypot(normalized.x - last[0], normalized.y - last[1]) > 0.004) {
        this.drag.points.push([normalized.x, normalized.y]);
        this.#drawDraft();
      }
    }
  }

  #onPointerUp(event) {
    if (this.destroyed) return;
    const point = this.#localPoint(event);
    this.pointers.delete(event.pointerId);
    if (this.pointers.size < 2) this.pinch = null;
    const drag = this.drag;
    this.drag = null;
    if (!drag) {
      if (this.tool === 'pan') this.draw();
      return;
    }
    if (drag.kind === 'tap') {
      const moved = Math.hypot(point.x - drag.start.x, point.y - drag.start.y) > 12;
      if (moved) return;
      this.#handleTap(point);
      return;
    }
    if (drag.kind === 'draw') {
      if (drag.points.length >= 2) {
        this.#commit({
          tool: this.tool === 'area' ? 'area' : 'line',
          points: simplifyPoints(drag.points),
          label: '',
        });
      } else {
        this.draw();
      }
    }
  }

  #drawDraft() {
    this.draw();
    const ctx = this.ctx;
    if (!ctx || !this.drag) return;
    const rect = this.rect();
    ctx.save();
    ctx.strokeStyle = this.#activeColor();
    ctx.lineWidth = 2.5;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    this.drag.points.forEach(([nx, ny], index) => {
      const x = rect.x + nx * rect.width;
      const y = rect.y + ny * rect.height;
      if (index === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.stroke();
    ctx.restore();
  }

  #activeColor() {
    return this.legendItemFor(this.activeLegendId)?.color || DEFAULT_COLOR;
  }

  #handleTap(point) {
    const normalized = this.fromScreen(point.x, point.y);
    const rect = this.rect();
    const inside = point.x >= rect.x && point.x <= rect.x + rect.width && point.y >= rect.y && point.y <= rect.y + rect.height;
    if (!inside) return;
    if (this.tool === 'erase') {
      const hit = this.hitTest(point.x, point.y);
      if (hit) {
        this.marks = this.marks.filter((mark) => mark.id !== hit.id);
        this.draw();
        this.onMarksChange(this.marks);
      }
      return;
    }
    if (!this.onNeedLabel) {
      this.#commit({ tool: this.tool, points: [[normalized.x, normalized.y]], label: '' });
      return;
    }
    this.onNeedLabel({ x: normalized.x, y: normalized.y, tool: this.tool }, (label) => {
      this.#commit({ tool: this.tool, points: [[normalized.x, normalized.y]], label: label || '' });
    });
  }

  #commit(draft) {
    const mark = {
      id: `m${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
      tool: draft.tool,
      points: draft.points.map(([x, y]) => [round(x), round(y)]),
      label: draft.label || '',
      legendId: this.activeLegendId || null,
      createdAt: new Date().toISOString(),
    };
    this.marks = [...this.marks, mark];
    this.draw();
    this.onMarksChange(this.marks);
  }
}

function round(value) {
  return Math.round(value * 10000) / 10000;
}

function withAlpha(hex, alpha) {
  const value = hex.replace('#', '');
  const r = parseInt(value.slice(0, 2), 16);
  const g = parseInt(value.slice(2, 4), 16);
  const b = parseInt(value.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function distanceToSegment(point, a, b) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  if (dx === 0 && dy === 0) return Math.hypot(point.x - a.x, point.y - a.y);
  const t = Math.max(0, Math.min(1, ((point.x - a.x) * dx + (point.y - a.y) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(point.x - (a.x + t * dx), point.y - (a.y + t * dy));
}

/** Прореживание линии: оставляем точки не чаще 0.6% ширины карты. */
export function simplifyPoints(points) {
  if (points.length <= 2) return points;
  const out = [points[0]];
  for (const point of points.slice(1, -1)) {
    const last = out[out.length - 1];
    if (Math.hypot(point[0] - last[0], point[1] - last[1]) > 0.008) out.push(point);
  }
  out.push(points[points.length - 1]);
  return out;
}
