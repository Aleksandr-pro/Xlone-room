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
 * Тема XLMusic на дизайн-токенах OpenUI: чёрная основа, жёлтый акцент.
 * Поверхности полупрозрачные — в паре с backdrop-filter из app.css они дают
 * эффект «жидкого стекла» и в компонентах OpenUI.
 */
const xlTheme = createTheme({
  background: 'oklch(0.13 0 0)',
  foreground: 'oklch(0.17 0.004 90)',
  popoverBackground: 'oklch(0.2 0.006 90)',
  elevated: 'oklch(1 0 0 / 0.055)',
  elevatedStrong: 'oklch(1 0 0 / 0.12)',
  sunk: 'oklch(0 0 0 / 0.28)',
  textNeutralPrimary: 'oklch(0.98 0.004 90)',
  textNeutralSecondary: 'oklch(0.76 0.006 90)',
  textNeutralTertiary: 'oklch(0.54 0.006 90)',
  borderDefault: 'oklch(1 0 0 / 0.11)',
  borderInteractive: 'oklch(1 0 0 / 0.2)',
  // Жёлтый акцент: тот же, что --gold (#ffd60a) в app.css.
  interactiveAccentDefault: 'oklch(0.88 0.17 96)',
  interactiveAccentHover: 'oklch(0.92 0.15 96)',
  interactiveAccentPressed: 'oklch(0.82 0.17 92)',
  interactiveAccentDisabled: 'oklch(0.88 0.17 96 / 0.4)',
  textAccentPrimary: 'oklch(0.2 0.02 96)',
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
