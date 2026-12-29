// Проверка обновлений Xlone 1C по GitHub Releases.
// Релизы собираются CI с тегами вида xlone1c-v1.0.<N>, ассет — XLONE-1C.apk.
// CURRENT_TAG обновляется при каждом релизе вместе с RELEASES_URL в app.ts.

export interface UpdateInfo {
  tag: string;
  version: [number, number, number];
  name: string;
  body: string;
  apkUrl: string;
  pageUrl: string;
}

export const CURRENT_TAG = 'xlone1c-v1.0.22';
export const RELEASES_API = 'https://api.github.com/repos/Aleksandr-pro/Xlone-room/releases?per_page=30';
export const RELEASES_PAGE = 'https://github.com/Aleksandr-pro/Xlone-room/releases';

export function parseTagVersion(tag: string): [number, number, number] | null {
  const m = /^xlone1c-v(\d+)\.(\d+)\.(\d+)$/.exec(tag.trim());
  if (!m) return null;
  return [Number(m[1]), Number(m[2]), Number(m[3])];
}

export function compareVersions(
  a: [number, number, number],
  b: [number, number, number],
): number {
  for (let i = 0; i < 3; i++) {
    if (a[i] !== b[i]) return a[i] > b[i] ? 1 : -1;
  }
  return 0;
}

export function isNewerTag(tag: string, currentTag: string = CURRENT_TAG): boolean {
  const remote = parseTagVersion(tag);
  const current = parseTagVersion(currentTag);
  if (!remote || !current) return false;
  return compareVersions(remote, current) > 0;
}

/**
 * Ищет самый свежий xlone1c-релиз. null — уже актуально.
 * Бросает при сетевой ошибке (нет сети, таймаут, HTTP != 200).
 */
export async function checkForUpdates(
  currentTag: string = CURRENT_TAG,
  timeoutMs = 9000,
): Promise<UpdateInfo | null> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(RELEASES_API, {
      signal: ctrl.signal,
      headers: { Accept: 'application/vnd.github+json' },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const list = (await res.json()) as Array<Record<string, unknown>>;
    for (const rel of list) {
      const tag = String(rel?.tag_name ?? '');
      if (!tag.startsWith('xlone1c-v')) continue;
      // Список идёт от свежих к старым: первый xlone-релиз — самый новый.
      if (!isNewerTag(tag, currentTag)) return null;
      const assets = (rel.assets as Array<Record<string, unknown>> | undefined) ?? [];
      const asset = assets.find((a) => a.name === 'XLONE-1C.apk');
      const version = parseTagVersion(tag);
      if (!version) return null;
      return {
        tag,
        version,
        name: String(rel.name ?? tag),
        body: String(rel.body ?? ''),
        apkUrl: String(asset?.browser_download_url ?? rel.html_url ?? RELEASES_PAGE),
        pageUrl: String(rel.html_url ?? RELEASES_PAGE),
      };
    }
    return null;
  } finally {
    clearTimeout(timer);
  }
}
