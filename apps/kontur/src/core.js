/**
 * Мост к ядру на Rust (WebAssembly).
 *
 * Ядро экспортирует три функции: kontur_alloc, kontur_free и kontur_call.
 * Обмен — строка JSON: интерфейс отправляет команду, ядро возвращает ответ.
 */

/** @typedef {(request: object) => any} CoreCall */

/**
 * @param {WebAssembly.Exports} exports
 * @returns {{ call: CoreCall }}
 */
export function createCore(exports) {
  const decoder = new TextDecoder();
  const encoder = new TextEncoder();

  function write(bytes) {
    const pointer = exports.kontur_alloc(bytes.length);
    new Uint8Array(exports.memory.buffer, pointer, bytes.length).set(bytes);
    return { pointer, length: bytes.length };
  }

  function read(pointer) {
    const view = new DataView(exports.memory.buffer);
    const length = view.getUint32(pointer, true);
    const payload = new Uint8Array(exports.memory.buffer, pointer + 4, length);
    return { text: decoder.decode(payload.slice()), total: length + 4 };
  }

  return {
    call(request) {
      const input = write(encoder.encode(JSON.stringify(request)));
      const outputPointer = exports.kontur_call(input.pointer, input.length);
      const output = read(outputPointer);
      exports.kontur_free(outputPointer, output.total);
      exports.kontur_free(input.pointer, input.length);
      return JSON.parse(output.text);
    },
  };
}

/**
 * Загружает ядро из файла.
 * @param {string} url
 */
export async function loadCore(url = 'vendor/kontur_core.wasm') {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Не удалось загрузить ядро: ${response.status}`);
  const bytes = await response.arrayBuffer();
  const { instance } = await WebAssembly.instantiate(bytes, {});
  return createCore(instance.exports);
}
