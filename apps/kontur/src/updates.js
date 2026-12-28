/**
 * Обновления без переустановки.
 *
 * APK лежит в релизах GitHub с постоянной подписью, поэтому новая версия
 * ставится поверх старой: данные и аккаунты сохраняются.
 */

const REPO = 'Aleksandr-pro/Xlone-room';
const TAG_PREFIX = 'kontur-v';

export function currentVersionCode() {
  const bridge = window.KonturBridge;
  let raw = window.__KONTUR_VERSION_CODE__ ?? 0;
  if (bridge) {
    raw = typeof bridge.versionCode === 'function' ? bridge.versionCode() : bridge.versionCode ?? raw;
  }
  const value = Number(String(raw).replace(/\D/g, ''));
  return Number.isFinite(value) ? value : 0;
}

export function versionName() {
  const bridge = window.KonturBridge;
  if (!bridge) return '';
  try {
    return typeof bridge.versionName === 'function' ? bridge.versionName() : String(bridge.versionName || '');
  } catch {
    return '';
  }
}

/**
 * @returns {Promise<{version: string, code: number, url: string, notes: string} | null>}
 */
export async function checkForUpdate() {
  try {
    const response = await fetch(`https://api.github.com/repos/${REPO}/releases?per_page=30`, {
      headers: { Accept: 'application/vnd.github+json' },
    });
    if (!response.ok) return null;
    const releases = await response.json();
    if (!Array.isArray(releases)) return null;
    for (const release of releases) {
      const tag = String(release.tag_name || '');
      if (!tag.startsWith(TAG_PREFIX)) continue;
      const code = Number(tag.slice(TAG_PREFIX.length).replace(/\D/g, ''));
      const asset = (release.assets || []).find((item) => String(item.name).toLowerCase().endsWith('.apk'));
      if (!asset) continue;
      return {
        version: tag,
        code: Number.isFinite(code) ? code : 0,
        url: asset.browser_download_url,
        notes: release.body || '',
      };
    }
    return null;
  } catch {
    return null;
  }
}

export function installUpdate(url) {
  const bridge = window.KonturBridge;
  if (typeof bridge?.installApk === 'function') {
    bridge.installApk(url);
    return true;
  }
  window.open(url, '_blank');
  return false;
}
