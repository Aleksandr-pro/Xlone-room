import { useCallback } from 'react';
import { useApp } from './store';

export type Locale = 'ru' | 'en';

/** Перевод «на месте»: ru-строка — ключ, en-строка — перевод. */
export function useT(): (ru: string, en: string) => string {
  const app = useApp();
  const locale = app.library.settings.locale;
  // Стабильная функция: иначе любой useEffect с `t` в зависимостях
  // перезапускается на каждый рендер и уходит в бесконечный цикл.
  return useCallback((ru: string, en: string) => (locale === 'en' ? en : ru), [locale]);
}

export function useLocale(): Locale {
  const app = useApp();
  return app.library.settings.locale;
}
