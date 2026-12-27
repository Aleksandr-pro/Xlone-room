// Сохранение файлов: на телефоне — через AndroidBridge в Downloads/Xlone1C,
// в браузере — обычная загрузка Blob. Паттерн тот же, что в XL3D/SU репозитория.

declare global {
  interface Window {
    AndroidBridge?: {
      saveBase64File(fileName: string, mimeType: string, base64Data: string): void;
      showToast(message: string): void;
      getAppVersion(): string;
      requestCamera?(): void;
      downloadUpdate?(url: string): void;
    };
  }
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

export function saveFileToDevice(filename: string, data: BlobPart | Uint8Array, mime: string): void {
  if (typeof window !== 'undefined' && window.AndroidBridge?.saveBase64File) {
    if (typeof data === 'string') {
      window.AndroidBridge.saveBase64File(filename, mime, bytesToBase64(new TextEncoder().encode(data)));
      return;
    }
    if (data instanceof Uint8Array) {
      window.AndroidBridge.saveBase64File(filename, mime, bytesToBase64(data));
      return;
    }
    if (data instanceof ArrayBuffer) {
      window.AndroidBridge.saveBase64File(filename, mime, bytesToBase64(new Uint8Array(data)));
      return;
    }
  }
  const blob = new Blob([data as BlobPart], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export function toastNative(message: string): void {
  try { window.AndroidBridge?.showToast?.(message); } catch { /* noop */ }
}

/** Скачать и предложить установить обновление APK. true — ушло в нативный загрузчик. */
export function downloadUpdate(url: string): boolean {
  try {
    if (typeof window !== 'undefined' && window.AndroidBridge?.downloadUpdate) {
      window.AndroidBridge.downloadUpdate(url);
      return true;
    }
  } catch { /* fallback ниже */ }
  if (typeof window !== 'undefined') window.open(url, '_blank');
  return false;
}

/** Версия из Android (versionName), в браузере — пустая строка. */
export function appVersionNative(): string {
  try {
    return (typeof window !== 'undefined' && window.AndroidBridge?.getAppVersion?.()) || '';
  } catch {
    return '';
  }
}

export function stampNow(): string {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}`;
}
