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
    case 'soundcloud':
      return 'SoundCloud';
    case 'sefon':
      return 'SeFon';
    case 'local':
      return 'Устройство';
    default:
      return source || 'Каталог';
  }
}
