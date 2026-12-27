import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'jsdom',
    globals: true,
    // @openuidev/react-ui публикует ESM без расширений во внутренних импортах —
    // прогоняем пакет через Vite, чтобы он резолвился так же, как в сборке.
    server: {
      deps: {
        inline: [/@openuidev/],
      },
    },
  },
});
