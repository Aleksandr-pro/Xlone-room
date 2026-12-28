/** Общая обвязка тестов: jsdom, память вместо localStorage, помощники для нажатий. */

import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { JSDOM } from 'jsdom';

export class MemoryStorage {
  #data = new Map();

  getItem(key) {
    return this.#data.has(key) ? this.#data.get(key) : null;
  }

  setItem(key, value) {
    this.#data.set(key, String(value));
  }

  removeItem(key) {
    this.#data.delete(key);
  }

  clear() {
    this.#data.clear();
  }
}

let dom = null;

export async function setupDom() {
  if (dom) return dom;
  dom = new JSDOM('<!doctype html><html><body><div id="app"></div><div id="toast"></div></body></html>', {
    url: 'https://kontur.local/',
    pretendToBeVisual: true,
  });
  const { window } = dom;
  window.scrollTo = () => {};
  window.HTMLCanvasElement.prototype.getContext = () => null;

  const expose = (name, value) => {
    Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
  };
  expose('window', window);
  expose('document', window.document);
  expose('navigator', window.navigator);
  expose('Node', window.Node);
  expose('HTMLElement', window.HTMLElement);
  expose('Event', window.Event);
  expose('MouseEvent', window.MouseEvent);
  expose('requestAnimationFrame', window.requestAnimationFrame.bind(window));
  expose('cancelAnimationFrame', window.cancelAnimationFrame.bind(window));

  return dom;
}

export async function loadCore() {
  const url = new URL('../../web/vendor/kontur_core.wasm', import.meta.url);
  const bytes = await readFile(resolve(url.pathname));
  const { instance } = await WebAssembly.instantiate(bytes, {});
  const { createCore } = await import('../core.js');
  return createCore(instance.exports);
}

export async function newApp(storage) {
  await setupDom();
  const { Application } = await import('../ui/app.js');
  const core = await loadCore();
  const app = new Application(core, storage || new MemoryStorage());
  app.start();
  window.konturApp = app;
  return app;
}

export function text(root = document) {
  const node = root?.nodeType === 9 ? root.body : root;
  return node?.textContent ? node.textContent.replace(/\s+/g, ' ').trim() : '';
}

export function buttons(root = document) {
  return [...root.querySelectorAll('button')];
}

export function buttonByText(label, root = document) {
  const found = buttons(root).find((element) => element.textContent.replace(/\s+/g, ' ').trim().includes(label));
  if (!found) {
    throw new Error(`Кнопка «${label}» не найдена. Есть: ${buttons(root).map((b) => b.textContent.trim()).join(' | ')}`);
  }
  return found;
}

/** Даёт отработать асинхронным обработчикам (подтверждения, сохранение). */
export function flush() {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

export function click(element) {
  element.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true }));
  return element;
}

export function clickText(label, root = document) {
  return click(buttonByText(label, root));
}

export function sheet() {
  return [...document.querySelectorAll('.sheet')].pop() || null;
}

export function lastSheet() {
  const node = sheet();
  if (!node) throw new Error('Нижний лист не открылся');
  return node;
}

export function fill(node, value) {
  node.value = value;
  node.dispatchEvent(new window.Event('input', { bubbles: true }));
  return node;
}

export function inputs(root = document) {
  return [...root.querySelectorAll('input, textarea, select')];
}

/** Нажатие по карте в редакторе: jsdom не умеет pointer-события, шлём обычные. */
export function tapCanvas(canvas, x, y) {
  const PointerEventCtor = window.PointerEvent || window.MouseEvent;
  for (const type of ['pointerdown', 'pointerup']) {
    const event = new PointerEventCtor(type, { bubbles: true, cancelable: true, clientX: x, clientY: y });
    Object.defineProperty(event, 'pointerId', { value: 1 });
    canvas.dispatchEvent(event);
  }
}

export function toastText() {
  return document.getElementById('toast')?.textContent || '';
}
