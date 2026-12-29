export function formatDuration(ms: number): string {
  if (!ms || ms < 0) return '—';
  const totalSeconds = Math.round(ms / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  if (hours > 0) return `${hours}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}

export function formatLongDuration(ms: number): string {
  const totalMinutes = Math.round(ms / 60000);
  if (totalMinutes < 60) return `${totalMinutes} мин`;
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return minutes ? `${hours} ч ${minutes} мин` : `${hours} ч`;
}

export function plural(count: number, one: string, few: string, many: string): string {
  const mod10 = count % 10;
  const mod100 = count % 100;
  if (mod10 === 1 && mod100 !== 11) return one;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 10 || mod100 >= 20)) return few;
  return many;
}

export function trackCountLabel(count: number): string {
  return `${count} ${plural(count, 'трек', 'трека', 'треков')}`;
}

export function timeAgo(timestamp: number, locale: 'ru' | 'en' = 'ru'): string {
  if (!timestamp) return '';
  const diff = Date.now() - timestamp;
  const minutes = Math.floor(diff / 60000);
  if (minutes < 1) return locale === 'ru' ? 'только что' : 'just now';
  if (minutes < 60) return locale === 'ru' ? `${minutes} мин назад` : `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return locale === 'ru' ? `${hours} ч назад` : `${hours} h ago`;
  const days = Math.floor(hours / 24);
  if (days < 30) return locale === 'ru' ? `${days} дн назад` : `${days} d ago`;
  return new Date(timestamp).toLocaleDateString(locale === 'ru' ? 'ru-RU' : 'en-US', { day: 'numeric', month: 'short' });
}

export function initials(value: string): string {
  return value
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word[0]?.toUpperCase() ?? '')
    .join('');
}

export function sourceLabel(source: string): string {
  switch (source) {
    case 'audius':
      return 'Audius';
    case 'archive':
      return 'Archive.org';
    case 'itunes':
      return 'iTunes';
    case 'deezer':
      return 'Deezer';
    case 'yandex':
      return 'Яндекс Музыка';
    case 'vk':
      return 'VK';
    case 'spotify':
      return 'Spotify';
    case 'sefon':
      return 'SeFon';
    case 'local':
      return 'Устройство';
    default:
      return source || 'Каталог';
  }
}

/**
 * Реально прослушанное время. Секунды показываем только на коротких
 * отрезках — так видно, что счёт идёт «секунда в секунду».
 */
export function formatListened(seconds: number, locale: 'ru' | 'en' = 'ru'): string {
  const total = Math.max(0, Math.round(seconds));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const rest = total % 60;
  if (hours > 0) {
    return locale === 'ru'
      ? `${hours} ч ${minutes} мин`
      : `${hours} h ${minutes} min`;
  }
  if (minutes > 0) {
    return locale === 'ru' ? `${minutes} мин ${rest} с` : `${minutes} min ${rest} s`;
  }
  return locale === 'ru' ? `${rest} с` : `${rest} s`;
}

/** Короткая метка дня для графика активности: «27», «пн». */
export function dayLabel(iso: string, locale: 'ru' | 'en' = 'ru'): string {
  const parts = iso.split('-');
  if (parts.length < 3) return iso;
  const date = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
  if (Number.isNaN(date.getTime())) return iso;
  return locale === 'ru'
    ? ['вс', 'пн', 'вт', 'ср', 'чт', 'пт', 'сб'][date.getDay()]
    : ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][date.getDay()];
}
