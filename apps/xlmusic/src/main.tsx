import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './app';
import './styles/app.css';
import './styles/premium.css';

/**
 * Один шрифтовой и визуальный язык на всё приложение: XLMusic рисует
 * интерфейс собственным китом (src/ui/kit.tsx + styles/app.css), без внешних
 * дизайн-систем — поэтому экраны выглядят одинаково и не «плывут».
 */
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
