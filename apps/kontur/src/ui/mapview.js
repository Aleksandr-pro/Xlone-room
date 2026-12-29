/**
 * Рабочее поле карты: подложка (контур, области, реки, озёра, подписи),
 * метки ученика и рисование.
 *
 * Как это работает пальцем:
 * - знак-точка: касание ставит знак, палец с протяжкой двигает карту;
 * - знак-линия или знак-область: касания ставят вершины, протяжка рисует
 *   линию от руки; пока черновик открыт, карту можно двигать одним пальцем
 *   и «щипком» масштабировать, а вершины добавляются касаниями;
 * - касание готовой метки выделяет её, точку можно перетащить;
 * - инструмент «стереть» убирает метку касанием.
 */

const DEFAULT_COLOR = '#233746';
const INK = '#16202a';
const TAP_SLOP = 9;

export const TOOLS = [
  { id: 'pan', icon: '✥', label: 'Двигать карту' },
  { id: 'draw', icon: '✎', label: 'Рисовать' },
  { id: 'erase', icon: '⌫', label: 'Стереть' },
];

const DASH_PATTERNS = {
  solid: [],
  dashed: [10, 6],
  dotted: [2, 5],
  dashdot: [12, 5, 2, 5],
};

export class MapView {
  /**
   * @param {HTMLCanvasElement} canvas
   * @param {object} options
   */
  constructor(canvas, options = {}) {
    this.canvas = canvas;
    this.map = options.map || { rings: [], aspect: 1.6 };
    this.marks = options.marks || [];
    this.sign = options.sign || null;
    this.tool = options.tool || 'draw';
    this.editable = options.editable !== false;
    this.onMarksChange = options.onMarksChange || (() => {});
    this.onDraftChange = options.onDraftChange || (() => {});
    this.onSelect = options.onSelect || (() => {});

    this.zoom = 1;
    this.pan = { x: 0, y: 0 };
    this.pointers = new Map();
    this.drag = null;
    this.draft = null;
    this.hover = null;
    this.selectedId = options.selectedId || null;
    this.history = [cloneMarks(this.marks)];
    this.historyIndex = 0;
    this.historyKey = '';
    this.historyAt = 0;
    this.onHistoryChange = options.onHistoryChange || (() => {});
    this.size = { width: 0, height: 0 };
    this.dpr = 1;
    this.ctx = typeof canvas.getContext === 'function' ? canvas.getContext('2d') : null;

    this.#bind();
    this.resize();
    this.fit();
  }

  // --- состояние ---------------------------------------------------------

  setMap(map) {
    this.map = map || { rings: [], aspect: 1.6 };
    this.fit();
    this.draw();
  }

  setMarks(marks) {
    this.marks = marks || [];
    if (this.selectedId && !this.marks.some((mark) => mark.id === this.selectedId)) this.selectedId = null;
    this.history = [cloneMarks(this.marks)];
    this.historyIndex = 0;
    this.#notifyHistory();
    this.draw();
  }

  canUndo() {
    return this.historyIndex > 0;
  }

  canRedo() {
    return this.historyIndex < this.history.length - 1;
  }

  undo() {
    if (!this.canUndo()) return false;
    this.historyIndex -= 1;
    this.#applyHistory();
    return true;
  }

  redo() {
    if (!this.canRedo()) return false;
    this.historyIndex += 1;
    this.#applyHistory();
    return true;
  }

  #applyHistory() {
    this.marks = cloneMarks(this.history[this.historyIndex]);
    this.selectedId = null;
    this.draft = null;
    this.#notifyHistory();
    this.draw();
    this.onMarksChange(this.marks);
    this.onSelect(null);
    this.onDraftChange(null);
  }

  #notifyHistory() {
    this.onHistoryChange({ canUndo: this.canUndo(), canRedo: this.canRedo() });
  }

  /** Снимок для отмены. Частые правки одного поля склеиваются в один шаг. */
  #pushHistory(key = '') {
    const now = Date.now();
    const snapshot = cloneMarks(this.marks);
    const mergeable =
      key && key === this.historyKey && now - this.historyAt < 900 && this.historyIndex === this.history.length - 1;
    if (mergeable) {
      this.history[this.historyIndex] = snapshot;
    } else {
      this.history = this.history.slice(0, this.historyIndex + 1);
      this.history.push(snapshot);
      if (this.history.length > 40) this.history.shift();
      this.historyIndex = this.history.length - 1;
    }
    this.historyKey = key;
    this.historyAt = now;
    this.#notifyHistory();
  }

  setSign(sign) {
    this.sign = sign || null;
    this.draw();
  }

  setTool(tool) {
    this.tool = tool;
    if (tool !== 'draw') this.cancelDraft();
    this.draw();
  }

  setSelected(id) {
    this.selectedId = id || null;
    this.draw();
  }

  markById(id) {
    return this.marks.find((mark) => mark.id === id) || null;
  }

  /** Черновик рисования: {kind, points:[[x,y],…]} или null. */
  getDraft() {
    return this.draft ? { kind: this.draft.kind, points: this.draft.points.map(([x, y]) => [x, y]) } : null;
  }

  hasDraft() {
    return Boolean(this.draft);
  }

  cancelDraft() {
    if (!this.draft) return false;
    this.draft = null;
    this.draw();
    this.onDraftChange(null);
    return true;
  }

  undoDraftPoint() {
    if (!this.draft) return false;
    this.draft.points.pop();
    if (!this.draft.points.length) return this.cancelDraft();
    this.draw();
    this.onDraftChange(this.getDraft());
    return true;
  }

  /** Завершает черновик и ставит метку. Возвращает метку или null. */
  finishDraft() {
    if (!this.draft) return null;
    const kind = this.draft.kind;
    const minimum = kind === 'area' ? 3 : 2;
    let points = simplifyPoints(this.draft.points, kind === 'area' ? 0.004 : 0.006);
    // Область нельзя «сплющить» прореживанием до двух вершин.
    if (kind === 'area' && points.length < minimum) points = this.draft.points.map(([x, y]) => [x, y]);
    if (points.length < minimum) return null;
    this.draft = null;
    const mark = this.#commit({ kind, points, label: '' });
    this.onDraftChange(null);
    return mark;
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

  // --- геометрия экрана ---------------------------------------------------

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
    const padding = 12;
    const availableWidth = Math.max(40, width - padding * 2);
    const availableHeight = Math.max(40, height - padding * 2);
    const baseWidth = Math.min(availableWidth, availableHeight * aspect);
    const baseHeight = baseWidth / aspect;
    const w = baseWidth * this.zoom;
    const h = baseHeight * this.zoom;
    return {
      x: (width - w) / 2 + this.pan.x,
      y: (height - h) / 2 + this.pan.y,
      width: w,
      height: h,
    };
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

  // --- отрисовка ----------------------------------------------------------

  draw() {
    const ctx = this.ctx;
    if (!ctx) return;
    const dpr = this.dpr || 1;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, this.size.width, this.size.height);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, this.size.width, this.size.height);

    const rect = this.rect();
    ctx.fillStyle = '#f3f7f8';
    ctx.fillRect(rect.x, rect.y, rect.width, rect.height);

    this.#drawRings(ctx, rect);
    this.#drawLines(ctx, rect, this.map.rivers, { color: '#7fa6d8', width: 1.4 });
    this.#drawLakes(ctx, rect);
    this.#drawLines(ctx, rect, this.map.regions, { color: '#b9c4ca', width: 1, dash: [2, 4] });
    this.#drawLabels(ctx, rect);
    for (const mark of this.marks) this.#drawMark(ctx, mark, rect);
    this.#drawDraft(ctx, rect);
    this.#drawScale(ctx, rect);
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
    ctx.fillStyle = '#eef2f3';
    ctx.fill('evenodd');
    ctx.strokeStyle = '#8b9aa3';
    ctx.lineWidth = Math.max(1, 1.2 * Math.min(this.zoom, 3));
    ctx.stroke();
    ctx.restore();
  }

  #drawLines(ctx, rect, rings, { color, width, dash = [] }) {
    if (!rings || !rings.length) return;
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.setLineDash(dash);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.beginPath();
    for (const ring of rings) {
      ring.forEach(([nx, ny], index) => {
        const x = rect.x + nx * rect.width;
        const y = rect.y + ny * rect.height;
        if (index === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
    }
    ctx.stroke();
    ctx.restore();
  }

  #drawLakes(ctx, rect) {
    if (!this.map.lakes || !this.map.lakes.length) return;
    ctx.save();
    ctx.beginPath();
    for (const ring of this.map.lakes) {
      ring.forEach(([nx, ny], index) => {
        const x = rect.x + nx * rect.width;
        const y = rect.y + ny * rect.height;
        if (index === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.closePath();
    }
    ctx.fillStyle = '#cfe3f2';
    ctx.fill('evenodd');
    ctx.restore();
  }

  #drawLabels(ctx, rect) {
    if (!this.map.labels || !this.map.labels.length) return;
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const label of this.map.labels) {
      const x = rect.x + label.x * rect.width;
      const y = rect.y + label.y * rect.height;
      const size = Math.max(9, Math.min(13, 11 * Math.min(this.zoom, 1.8)));
      ctx.font = `500 ${size}px -apple-system, "Segoe UI", Roboto, sans-serif`;
      const text = String(label.text || '');
      const width = ctx.measureText(text).width;
      ctx.fillStyle = 'rgba(255,255,255,0.72)';
      ctx.fillRect(x - width / 2 - 2, y - size / 2 - 1, width + 4, size + 2);
      ctx.fillStyle = label.kind === 'river' ? '#35618f' : '#4b6472';
      ctx.fillText(text, x, y);
    }
    ctx.restore();
  }

  #drawMark(ctx, mark, rect) {
    const color = mark.color || DEFAULT_COLOR;
    const first = mark.points[0];
    if (!first) return;
    const selected = mark.id === this.selectedId;
    ctx.save();
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = lineWidth(mark.weight);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';

    if (mark.kind === 'line' || mark.kind === 'area') {
      ctx.setLineDash(DASH_PATTERNS[mark.dash] || []);
      ctx.beginPath();
      mark.points.forEach(([nx, ny], index) => {
        const x = rect.x + nx * rect.width;
        const y = rect.y + ny * rect.height;
        if (index === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      if (mark.kind === 'area') {
        ctx.closePath();
        ctx.fillStyle = withAlpha(color, 0.18);
        ctx.fill();
        ctx.fillStyle = color;
      }
      if (selected) {
        ctx.save();
        ctx.strokeStyle = withAlpha(color, 0.28);
        ctx.lineWidth = 9;
        ctx.setLineDash([]);
        ctx.stroke();
        ctx.restore();
        ctx.setLineDash(DASH_PATTERNS[mark.dash] || []);
      }
      ctx.stroke();
      ctx.setLineDash([]);
      if (mark.symbol === 'wind') this.#drawArrow(ctx, mark, rect);
      if (mark.label) this.#drawLabel(ctx, mark, rect, 'center');
      if (selected) this.#drawVertices(ctx, mark, rect, color);
      ctx.restore();
      return;
    }

    const x = rect.x + first[0] * rect.width;
    const y = rect.y + first[1] * rect.height;
    const radius = mark.shape === 'dot' ? 4.5 : 8.5;
    if (selected) {
      ctx.save();
      ctx.beginPath();
      ctx.arc(x, y, radius + 8, 0, Math.PI * 2);
      ctx.fillStyle = withAlpha(color, 0.18);
      ctx.fill();
      ctx.restore();
    }
    this.#drawShape(ctx, x, y, radius, mark.shape, color, mark.letter);
    if (mark.label) this.#drawLabel(ctx, mark, rect, 'start');
    ctx.restore();
  }

  #drawVertices(ctx, mark, rect, color) {
    ctx.save();
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    mark.points.forEach(([nx, ny]) => {
      const x = rect.x + nx * rect.width;
      const y = rect.y + ny * rect.height;
      ctx.beginPath();
      ctx.arc(x, y, 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    });
    ctx.restore();
  }

  #drawDraft(ctx, rect) {
    const draft = this.draft;
    if (!draft || !draft.points.length) return;
    const sign = this.sign || {};
    const color = sign.color || DEFAULT_COLOR;
    const points = draft.points.map(([nx, ny]) => ({ x: rect.x + nx * rect.width, y: rect.y + ny * rect.height }));
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = lineWidth(sign.weight);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.setLineDash(DASH_PATTERNS[sign.dash] || []);
    ctx.beginPath();
    points.forEach((point, index) => {
      if (index === 0) ctx.moveTo(point.x, point.y);
      else ctx.lineTo(point.x, point.y);
    });
    if (draft.kind === 'area' && points.length > 2) {
      ctx.closePath();
      ctx.fillStyle = withAlpha(color, 0.16);
      ctx.fill();
    }
    ctx.stroke();
    ctx.setLineDash([]);

    // Резиновая нить до пальца/курсора.
    const last = points[points.length - 1];
    const tip = this.hover;
    if (tip && points.length) {
      ctx.save();
      ctx.strokeStyle = withAlpha(color, 0.55);
      ctx.lineWidth = 1.6;
      ctx.setLineDash([5, 5]);
      ctx.beginPath();
      ctx.moveTo(last.x, last.y);
      if (draft.kind === 'area' && points.length > 1) {
        ctx.lineTo(tip.x, tip.y);
        ctx.lineTo(points[0].x, points[0].y);
      } else {
        ctx.lineTo(tip.x, tip.y);
      }
      ctx.stroke();
      ctx.restore();
    }

    // Вершины: первая крупнее — по ней видно, где замкнётся область.
    points.forEach((point, index) => {
      ctx.beginPath();
      ctx.arc(point.x, point.y, index === 0 ? 6 : 4, 0, Math.PI * 2);
      ctx.fillStyle = index === 0 ? color : '#ffffff';
      ctx.fill();
      ctx.strokeStyle = color;
      ctx.lineWidth = 2;
      ctx.stroke();
    });
    ctx.restore();
  }

  /** Рисует знак выбранной формы; буква внутри помогает различить руды. */
  #drawShape(ctx, x, y, radius, shape, color, letter) {
    ctx.save();
    ctx.beginPath();
    const filled = shape !== 'ring' && shape !== 'up' && shape !== 'down';
    switch (shape) {
      case 'square':
      case 'area':
        ctx.rect(x - radius + 1, y - radius + 1, radius * 2 - 2, radius * 2 - 2);
        break;
      case 'triangle':
      case 'up':
        ctx.moveTo(x, y - radius - 1);
        ctx.lineTo(x + radius + 1, y + radius);
        ctx.lineTo(x - radius - 1, y + radius);
        ctx.closePath();
        break;
      case 'down':
        ctx.moveTo(x, y + radius + 1);
        ctx.lineTo(x + radius + 1, y - radius);
        ctx.lineTo(x - radius - 1, y - radius);
        ctx.closePath();
        break;
      case 'diamond':
        ctx.moveTo(x, y - radius - 1);
        ctx.lineTo(x + radius + 1, y);
        ctx.lineTo(x, y + radius + 1);
        ctx.lineTo(x - radius - 1, y);
        ctx.closePath();
        break;
      case 'hexagon':
        for (let i = 0; i < 6; i += 1) {
          const angle = (Math.PI / 3) * i - Math.PI / 2;
          const px = x + Math.cos(angle) * (radius + 1);
          const py = y + Math.sin(angle) * (radius + 1);
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
        break;
      case 'star': {
        for (let i = 0; i < 10; i += 1) {
          const angle = (Math.PI / 5) * i - Math.PI / 2;
          const r = i % 2 === 0 ? radius + 2 : radius - 2;
          const px = x + Math.cos(angle) * r;
          const py = y + Math.sin(angle) * r;
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
        break;
      }
      case 'ring':
        ctx.arc(x, y, radius, 0, Math.PI * 2);
        break;
      default:
        ctx.arc(x, y, radius, 0, Math.PI * 2);
        break;
    }
    ctx.fillStyle = color;
    ctx.strokeStyle = filled ? '#ffffff' : color;
    ctx.lineWidth = filled ? 1.6 : 1.8;
    if (filled) {
      ctx.fill();
      ctx.stroke();
    } else {
      ctx.fillStyle = '#ffffff';
      ctx.fill();
      ctx.stroke();
    }
    if (letter) {
      ctx.fillStyle = shape === 'ring' || shape === 'up' || shape === 'down' ? color : '#ffffff';
      const size = letter.length > 1 ? 8 : 9.5;
      ctx.font = `700 ${size}px -apple-system, "Segoe UI", Roboto, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(letter, x, y + 0.5);
    }
    ctx.restore();
  }

  #drawArrow(ctx, mark, rect) {
    if (mark.points.length < 2) return;
    const [ax, ay] = mark.points[mark.points.length - 2];
    const [bx, by] = mark.points[mark.points.length - 1];
    const from = { x: rect.x + ax * rect.width, y: rect.y + ay * rect.height };
    const to = { x: rect.x + bx * rect.width, y: rect.y + by * rect.height };
    const angle = Math.atan2(to.y - from.y, to.x - from.x);
    const size = 8;
    ctx.save();
    ctx.fillStyle = mark.color;
    ctx.beginPath();
    ctx.moveTo(to.x, to.y);
    ctx.lineTo(to.x - Math.cos(angle - 0.4) * size, to.y - Math.sin(angle - 0.4) * size);
    ctx.lineTo(to.x - Math.cos(angle + 0.4) * size, to.y - Math.sin(angle + 0.4) * size);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  #drawLabel(ctx, mark, rect, align) {
    const anchor =
      mark.kind === 'point' ? mark.points[0] : mark.points[Math.floor(mark.points.length / 2)] || mark.points[0];
    const x = rect.x + anchor[0] * rect.width;
    const y = rect.y + anchor[1] * rect.height;
    const offsetX = align === 'start' ? 13 : 0;
    const offsetY = align === 'start' ? -1 : -13;
    ctx.save();
    ctx.font = '500 12.5px -apple-system, "Segoe UI", Roboto, sans-serif';
    ctx.textAlign = align;
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 3.5;
    ctx.strokeStyle = 'rgba(255,255,255,0.92)';
    ctx.strokeText(mark.label, x + offsetX, y + offsetY);
    ctx.fillStyle = INK;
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

  // --- попадание по меткам ------------------------------------------------

  /** Метка под точкой экрана; kind ограничивает поиск одним видом знака. */
  hitTest(x, y, kind = null) {
    const rect = this.rect();
    let best = null;
    let bestDistance = Infinity;
    const screenPoints = (mark) =>
      mark.points.map(([nx, ny]) => ({ x: rect.x + nx * rect.width, y: rect.y + ny * rect.height }));
    for (const mark of this.marks) {
      if (kind && mark.kind !== kind) continue;
      const points = screenPoints(mark);
      if (mark.kind === 'point') {
        const point = points[0];
        const distance = Math.hypot(point.x - x, point.y - y);
        if (distance < 24 && distance < bestDistance) {
          best = mark;
          bestDistance = distance;
        }
        continue;
      }
      if (mark.kind === 'area' && pointInPolygon({ x, y }, points)) {
        best = mark;
        bestDistance = 0;
        continue;
      }
      for (let i = 1; i < points.length; i += 1) {
        const distance = distanceToSegment({ x, y }, points[i - 1], points[i]);
        if (distance < 16 && distance < bestDistance) {
          best = mark;
          bestDistance = distance;
        }
      }
    }
    return best;
  }

  // --- жесты --------------------------------------------------------------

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
    canvas.addEventListener('pointerleave', () => {
      this.hover = null;
      this.draw();
    });
    canvas.addEventListener('wheel', (event) => {
      event.preventDefault();
      this.zoomBy(event.deltaY < 0 ? 1.12 : 1 / 1.12, this.#localPoint(event));
    }, { passive: false });
    canvas.addEventListener('gesturestart', (event) => event.preventDefault());
    canvas.addEventListener('contextmenu', (event) => event.preventDefault());
  }

  #localPoint(event) {
    const rect = this.canvas.getBoundingClientRect?.() || { left: 0, top: 0 };
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  }

  #inside(point) {
    const rect = this.rect();
    return point.x >= rect.x && point.x <= rect.x + rect.width && point.y >= rect.y && point.y <= rect.y + rect.height;
  }

  #pointerDownAt(event) {
    return this.#localPoint(event);
  }

  #onPointerDown(event) {
    if (this.destroyed) return;
    const point = this.#pointerDownAt(event);
    this.hover = point;
    this.pointers.set(event.pointerId, point);
    this.canvas.setPointerCapture?.(event.pointerId);

    if (this.pointers.size >= 2) {
      const [a, b] = [...this.pointers.values()];
      this.pinch = { distance: Math.hypot(a.x - b.x, a.y - b.y), zoom: this.zoom, pan: { ...this.pan } };
      this.drag = null;
      this.draw();
      return;
    }

    if (!this.editable || this.tool === 'pan') {
      this.drag = { kind: 'pan', start: point, pan: { ...this.pan }, moved: false };
      return;
    }

    // Пока черновик открыт, касания ставят вершины — даже рядом с готовыми
    // метками: ученик продолжает рисовать, а не выбирает чужой знак.
    if (this.draft && this.tool === 'draw') {
      this.drag = { kind: 'draft-tap', start: point, pan: { ...this.pan }, moved: false };
      return;
    }

    // Линии и области рисуем всегда, даже если касание попало на готовый
    // знак: ученик ведёт линию от города или озера, а не выбирает метку.
    const drawKind = this.sign?.kind === 'area' ? 'area' : this.sign?.kind === 'line' ? 'line' : 'point';
    const hit =
      this.tool === 'erase'
        ? this.hitTest(point.x, point.y)
        : drawKind === 'point'
          ? this.hitTest(point.x, point.y, 'point')
          : null;

    if (this.tool === 'erase') {
      this.drag = { kind: 'erase', start: point, pan: { ...this.pan }, hitId: hit?.id || null, moved: false };
      return;
    }

    if (hit) {
      if (hit.kind === 'point') {
        this.drag = { kind: 'move', start: point, id: hit.id, origin: [...hit.points[0]], moved: false };
      } else {
        this.drag = { kind: 'tap', start: point, hitId: hit.id, moved: false };
      }
      return;
    }

    const kind = this.sign?.kind === 'area' ? 'area' : this.sign?.kind === 'line' ? 'line' : 'point';

    if (kind === 'point') {
      // Касание ставит знак, протяжка двигает карту.
      this.drag = { kind: 'point', start: point, pan: { ...this.pan }, moved: false };
      return;
    }

    if (!this.#inside(point)) {
      this.drag = { kind: 'pan', start: point, pan: { ...this.pan }, moved: false };
      return;
    }

    const normalized = this.fromScreen(point.x, point.y);
    this.draft = { kind, points: [[normalized.x, normalized.y]] };
    this.drag = { kind: 'draft-draw', start: point, moved: false, freehand: false };
    this.onDraftChange(this.getDraft());
    this.draw();

    // Долгое нажатие на готовой линии или области открывает её для правки —
    // рисование в этот момент отменяется. Точки сюда не входят: они правятся
    // обычным касанием в режиме точек.
    const pressHit = drawKind === 'point' ? null : this.hitTest(point.x, point.y);
    if (pressHit && pressHit.kind !== 'point') {
      this.pressTimer = setTimeout(() => {
        this.pressTimer = null;
        if (this.drag?.kind === 'draft-draw' && !this.drag.moved) {
          this.drag = null;
          this.cancelDraft();
          this.select(pressHit.id);
        }
      }, 450);
    }
  }

  #onPointerMove(event) {
    if (this.destroyed) return;
    const point = this.#localPoint(event);
    const tracked = this.pointers.has(event.pointerId);

    if (!tracked) {
      // Курсор мыши без нажатия: подсказка о следующей вершине.
      if (this.draft) {
        this.hover = point;
        this.draw();
      }
      return;
    }
    this.pointers.set(event.pointerId, point);
    this.hover = point;

    if (this.pointers.size >= 2 && this.pinch) {
      const [a, b] = [...this.pointers.values()];
      const distance = Math.hypot(a.x - b.x, a.y - b.y);
      const factor = distance / Math.max(1, this.pinch.distance);
      this.zoom = Math.min(12, Math.max(1, this.pinch.zoom * factor));
      this.#clampPan();
      this.draw();
      return;
    }

    const drag = this.drag;
    if (!drag) return;
    const moved = Math.hypot(point.x - drag.start.x, point.y - drag.start.y) > TAP_SLOP;

    if (drag.kind === 'pan') {
      this.pan.x = drag.pan.x + (point.x - drag.start.x);
      this.pan.y = drag.pan.y + (point.y - drag.start.y);
      drag.moved = true;
      this.#clampPan();
      this.draw();
      return;
    }

    if (drag.kind === 'point' || drag.kind === 'erase' || drag.kind === 'draft-tap') {
      if (!moved && !drag.moved) return;
      // Палец поехал — это не касание, а перетаскивание карты.
      drag.moved = true;
      this.pan.x = drag.pan.x + (point.x - drag.start.x);
      this.pan.y = drag.pan.y + (point.y - drag.start.y);
      this.#clampPan();
      this.draw();
      return;
    }

    if (drag.kind === 'move') {
      drag.moved = true;
      const normalized = this.fromScreen(point.x, point.y);
      const mark = this.markById(drag.id);
      if (mark) mark.points = [[round(normalized.x), round(normalized.y)]];
      this.draw();
      return;
    }

    if (drag.kind === 'draft-draw') {
      if (!moved && !drag.moved) return;
      if (this.pressTimer) {
        clearTimeout(this.pressTimer);
        this.pressTimer = null;
      }
      drag.moved = true;
      drag.freehand = true;
      const normalized = this.fromScreen(point.x, point.y);
      const last = this.draft.points[this.draft.points.length - 1];
      if (Math.hypot(normalized.x - last[0], normalized.y - last[1]) > 0.004) {
        this.draft.points.push([normalized.x, normalized.y]);
        this.onDraftChange(this.getDraft());
        this.draw();
      }
      return;
    }

    if (drag.kind === 'tap') {
      if (moved) drag.moved = true;
    }
  }

  #onPointerUp(event) {
    if (this.destroyed) return;
    if (this.pressTimer) {
      clearTimeout(this.pressTimer);
      this.pressTimer = null;
    }
    const point = this.#localPoint(event);
    this.pointers.delete(event.pointerId);
    if (this.pointers.size < 2) this.pinch = null;
    const drag = this.drag;
    this.drag = null;

    if (!drag) {
      this.draw();
      return;
    }

    if (drag.kind === 'pan') {
      this.draw();
      return;
    }

    if (drag.kind === 'erase') {
      if (!drag.moved && drag.hitId) this.#removeMark(drag.hitId);
      else this.draw();
      return;
    }

    if (drag.kind === 'point') {
      if (!drag.moved) this.#placePoint(point);
      else this.draw();
      return;
    }

    if (drag.kind === 'tap') {
      if (!drag.moved) this.select(drag.hitId);
      this.draw();
      return;
    }

    if (drag.kind === 'move') {
      if (drag.moved) {
        this.#pushHistory(`move:${drag.id}`);
        this.draw();
        this.onMarksChange(this.marks);
        this.select(drag.id);
      } else {
        this.select(drag.id);
      }
      return;
    }

    if (drag.kind === 'draft-tap') {
      if (!drag.moved) this.#appendVertex(point);
      this.draw();
      return;
    }

    if (drag.kind === 'draft-draw') {
      if (drag.moved && this.draft && this.draft.points.length >= 2) {
        // Линию от руки заканчиваем сразу — дальше только подпись.
        this.finishDraft();
      } else {
        this.draw();
      }
      return;
    }
  }

  // --- действия с метками -------------------------------------------------

  #placePoint(screenPoint) {
    if (!this.#inside(screenPoint)) return;
    const normalized = this.fromScreen(screenPoint.x, screenPoint.y);
    this.#commit({ kind: 'point', points: [[normalized.x, normalized.y]], label: '' });
  }

  #appendVertex(screenPoint) {
    if (!this.draft) return;
    if (!this.#inside(screenPoint)) return;
    const normalized = this.fromScreen(screenPoint.x, screenPoint.y);
    const last = this.draft.points[this.draft.points.length - 1];
    if (Math.hypot(normalized.x - last[0], normalized.y - last[1]) < 0.004) return;
    this.draft.points.push([normalized.x, normalized.y]);
    this.onDraftChange(this.getDraft());
    this.draw();
  }

  select(id) {
    this.selectedId = id || null;
    this.draw();
    this.onSelect(this.selectedId ? this.markById(this.selectedId) : null);
  }

  updateMark(id, patch, { silent = false } = {}) {
    const mark = this.markById(id);
    if (!mark) return null;
    Object.assign(mark, patch);
    this.#pushHistory(`edit:${id}:${Object.keys(patch).sort().join(',')}`);
    this.draw();
    if (!silent) this.onMarksChange(this.marks);
    return mark;
  }

  removeMark(id) {
    this.#removeMark(id);
  }

  #removeMark(id) {
    const before = this.marks.length;
    this.marks = this.marks.filter((mark) => mark.id !== id);
    if (this.marks.length === before) return;
    this.#pushHistory(`remove:${id}`);
    if (this.selectedId === id) {
      this.selectedId = null;
      this.onSelect(null);
    }
    this.draw();
    this.onMarksChange(this.marks);
  }

  #commit({ kind, points, label }) {
    const sign = this.sign || {};
    const shape = kind === 'point' ? sign.shape || 'circle' : kind === 'area' ? 'area' : 'line';
    const mark = {
      id: `m${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
      kind,
      symbol: sign.code || sign.symbol || 'custom',
      title: sign.title || 'Свой знак',
      shape,
      letter: kind === 'point' ? sign.letter || '' : '',
      dash: sign.dash || 'solid',
      color: sign.color || DEFAULT_COLOR,
      weight: sign.weight || 2,
      points: points.map(([x, y]) => [round(x), round(y)]),
      label: label || '',
      createdAt: new Date().toISOString(),
    };
    this.marks = [...this.marks, mark];
    this.#pushHistory(`add:${mark.id}`);
    this.selectedId = mark.id;
    this.draw();
    this.onMarksChange(this.marks);
    this.onSelect(mark, { created: true });
    return mark;
  }
}

function cloneMarks(marks) {
  return (marks || []).map((mark) => ({ ...mark, points: mark.points.map(([x, y]) => [x, y]) }));
}

/** Толщина линии по ступени 1–3. */
function lineWidth(weight) {
  const step = Math.min(3, Math.max(1, Number(weight) || 2));
  return 1.2 + step * 0.8;
}

function round(value) {
  return Math.round(value * 10000) / 10000;
}

export function withAlpha(hex, alpha) {
  const value = String(hex).replace('#', '');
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

function pointInPolygon(point, polygon) {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i, i += 1) {
    const a = polygon[i];
    const b = polygon[j];
    const intersects =
      a.y > point.y !== b.y > point.y &&
      point.x < ((b.x - a.x) * (point.y - a.y)) / (b.y - a.y || 1e-9) + a.x;
    if (intersects) inside = !inside;
  }
  return inside;
}

/** Прореживание линии: соседние точки ближе step по ширине карты не нужны. */
export function simplifyPoints(points, step = 0.006) {
  if (points.length <= 2) return points;
  const out = [points[0]];
  for (const point of points.slice(1, -1)) {
    const last = out[out.length - 1];
    if (Math.hypot(point[0] - last[0], point[1] - last[1]) > step) out.push(point);
  }
  const last = out[out.length - 1];
  const tail = points[points.length - 1];
  if (Math.hypot(tail[0] - last[0], tail[1] - last[1]) > step / 3) out.push(tail);
  return out;
}
