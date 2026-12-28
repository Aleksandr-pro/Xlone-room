/** Короткое сообщение внизу экрана. */

let timer = 0;

export function toast(message, options = {}) {
  const node = document.getElementById('toast');
  if (!node) return;
  node.textContent = String(message);
  node.classList.toggle('toast--error', Boolean(options.error));
  node.classList.add('toast--on');
  clearTimeout(timer);
  timer = window.setTimeout(() => node.classList.remove('toast--on'), options.duration ?? 2400);
}

export function toastError(error) {
  toast(error?.message || String(error), { error: true, duration: 3200 });
}
