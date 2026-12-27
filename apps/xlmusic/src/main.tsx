import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { ThemeProvider, createTheme } from '@openuidev/react-components/theme';
import { App } from './app';

import '@openuidev/react-ui/styles/button.css';
import '@openuidev/react-ui/styles/card.css';
import '@openuidev/react-ui/styles/chips.css';
import '@openuidev/react-ui/styles/tag.css';
import '@openuidev/react-ui/styles/separator.css';
import './styles/app.css';

/**
 * Тема XLMusic на дизайн-токенах OpenUI: акцент — фиолетово-розовый градиент,
 * поверхности — глубокий графит. Все компоненты OpenUI наследуют эти токены.
 */
const xlTheme = createTheme({
  background: 'oklch(0.14 0.015 285)',
  foreground: 'oklch(0.19 0.02 285)',
  popoverBackground: 'oklch(0.21 0.02 285)',
  elevated: 'oklch(1 0 0 / 0.06)',
  elevatedStrong: 'oklch(1 0 0 / 0.12)',
  sunk: 'oklch(0 0 0 / 0.18)',
  textNeutralPrimary: 'oklch(0.98 0.005 285)',
  textNeutralSecondary: 'oklch(0.72 0.01 285)',
  textNeutralTertiary: 'oklch(0.52 0.01 285)',
  borderDefault: 'oklch(1 0 0 / 0.09)',
  borderInteractive: 'oklch(1 0 0 / 0.16)',
  interactiveAccentDefault: 'oklch(0.62 0.23 293)',
  interactiveAccentHover: 'oklch(0.68 0.21 293)',
  interactiveAccentPressed: 'oklch(0.56 0.23 293)',
  interactiveAccentDisabled: 'oklch(0.62 0.23 293 / 0.4)',
  textAccentPrimary: 'oklch(0.99 0 0)',
  fontBody: "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif",
  fontHeading: "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif",
});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ThemeProvider mode="dark" darkTheme={xlTheme}>
      <App />
    </ThemeProvider>
  </StrictMode>,
);
