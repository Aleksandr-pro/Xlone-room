// Главная Xlone 1C на компонентах OpenUI (@openuidev/react-components):
// ThemeProvider (общая тема с каталогом), Card, Button.
// React-«остров»: vanilla-слой владеет состоянием и считает статистику,
// остров только отображает и шлёт колбэки (функционал не меняется).

import { createRoot, type Root } from 'react-dom/client';
import type { ComponentType } from 'react';
// Глубокие импорты — как в catalog.tsx (корневой экспорт тянет всю библиотеку).
import { Button } from '../../node_modules/@openuidev/react-components/dist/components/Button/Button.mjs';
import { Card } from '../../node_modules/@openuidev/react-components/dist/components/Card/Card.mjs';
import { ThemeProvider } from '../../node_modules/@openuidev/react-components/dist/components/ThemeProvider/ThemeProvider.mjs';
import ArrowDownToLine from 'lucide-react/dist/esm/icons/arrow-down-to-line.mjs';
import ArrowUpFromLine from 'lucide-react/dist/esm/icons/arrow-up-from-line.mjs';
import BadgePercent from 'lucide-react/dist/esm/icons/badge-percent.mjs';
import ChevronRight from 'lucide-react/dist/esm/icons/chevron-right.mjs';
import ClipboardCheck from 'lucide-react/dist/esm/icons/clipboard-check.mjs';
import Database from 'lucide-react/dist/esm/icons/database.mjs';
import Download from 'lucide-react/dist/esm/icons/download.mjs';
import Lightbulb from 'lucide-react/dist/esm/icons/lightbulb.mjs';
import Package from 'lucide-react/dist/esm/icons/package.mjs';
import PackageCheck from 'lucide-react/dist/esm/icons/package-check.mjs';
import PackagePlus from 'lucide-react/dist/esm/icons/package-plus.mjs';
import Plus from 'lucide-react/dist/esm/icons/plus.mjs';
import SettingsIcon from 'lucide-react/dist/esm/icons/settings.mjs';
import Trash from 'lucide-react/dist/esm/icons/trash.mjs';
import TriangleAlert from 'lucide-react/dist/esm/icons/triangle-alert.mjs';
import Users from 'lucide-react/dist/esm/icons/users.mjs';
import type { LucideProps } from 'lucide-react';
import { fmtMoney, fmtQty, stockStatus } from '../core/calc';
import type { Item, Movement } from '../core/types';
import { categoryIcon } from './icons';
import { OPENUI_DARK, OPENUI_LIGHT } from './openuiTheme';
import '../styles/islands.css';

type IconComp = ComponentType<LucideProps>;

const MOV_ICONS: Record<string, IconComp> = {
  in: ArrowDownToLine,
  out: ArrowUpFromLine,
  adjust: ClipboardCheck,
  writeoff: Trash,
};
const MOV_LABELS: Record<string, string> = {
  in: 'Приход',
  out: 'Расход',
  adjust: 'Инвентаризация',
  writeoff: 'Списание',
};

export interface HomeCategoryRow {
  id: string;
  name: string;
  color: string;
  icon: string;
  count: number;
  sellTotal: number;
}

export interface HomeProps {
  orgName: string;
  dateLine: string;
  hasItems: boolean;
  hidePrices: boolean;
  currency: string;
  discountsEnabled: boolean;
  pendingUpdateTag: string | null;
  stats: {
    skuCount: number;
    totalUnits: number;
    buyTotal: number;
    sellTotal: number;
    profitTotal: number;
    favCount: number;
    discountTotal: number;
  };
  lowItems: Item[];
  categories: HomeCategoryRow[];
  recent: Movement[];
  theme: 'dark' | 'light';
  onAddItem: () => void;
  onOpenItem: (id: string) => void;
  onExportCsv: () => void;
  onBackup: () => void;
  onGotoItems: () => void;
  onGotoMovements: () => void;
  onGotoSettings: () => void;
  onOpenUpdate: () => void;
}

export function HomeView(props: HomeProps) {
  const money = (n: number) => (props.hidePrices ? '•••' : fmtMoney(n, props.currency));
  const st = props.stats;
  const maxCat = Math.max(1, ...props.categories.map((c) => c.sellTotal));

  const banner = props.pendingUpdateTag ? (
    <Card variant="card" width="full" className="home-update" onClick={props.onOpenUpdate}>
      <span className="mov-ic2 out"><PackageCheck size={20} /></span>
      <span className="home-update-tx">
        <b>Вышло обновление {props.pendingUpdateTag.replace('xlone1c-v', 'v')}</b>
        <small>Нажмите, чтобы посмотреть и установить. Данные не пострадают.</small>
      </span>
      <ChevronRight size={18} />
    </Card>
  ) : null;

  const welcome = (
    <Card variant="card" width="full">
      <div className="welcome-ic"><PackagePlus size={26} /></div>
      <div className="welcome-title">Склад пока пуст — и это правильно</div>
      <p className="hint-text">
        Категории и поля уже настроены под сантехнику. Осталось только добавить свои настоящие товары:
      </p>
      <ol className="welcome-steps">
        <li>Нажмите «Добавить товар» ниже — или плюс на нижнем экране</li>
        <li>Укажите остаток, цены и штуки в коробке, если товар в упаковках</li>
        <li>Нужны другие характеристики — диаметр, резьба, материал, давление? Это в Настройки → Поля товара</li>
      </ol>
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
        <Button variant="primary" size="large" iconLeft={<Plus size={18} />} onClick={props.onAddItem}>
          Добавить товар
        </Button>
        <Button variant="secondary" size="large" iconLeft={<SettingsIcon size={17} />} onClick={props.onGotoSettings}>
          Категории и поля
        </Button>
      </div>
    </Card>
  );

  const statTile = (label: string, value: string, hint: React.ReactNode, cls = '') => (
    <Card variant="card" width="full" className="stat-tile">
      <div className="k">{label}</div>
      <div className={`v ${cls}`}>{value}</div>
      <div className="hint">{hint}</div>
    </Card>
  );

  const recentRow = (m: Movement) => {
    const Ic = MOV_ICONS[m.type] ?? Package;
    const deltaTxt = m.qtyDelta > 0 ? `+${fmtQty(m.qtyDelta)}` : fmtQty(m.qtyDelta);
    return (
      <div key={m.id} className="home-mov-row">
        <span className={`mov-ic2 ${m.type}`}><Ic size={18} /></span>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div className="n">{m.itemName}</div>
          <div className="m">
            {MOV_LABELS[m.type] ?? m.type}
            {m.reason ? ` • ${m.reason}` : ''}
            {` • осталось ${fmtQty(m.qtyAfter)} ${m.unit}`}
          </div>
          {m.discountAmount && m.discountAmount > 0 ? (
            <div className="m">
              <BadgePercent size={13} />
              <span>Скидка −{money(m.discountAmount)}{m.discountPct ? ` (${fmtQty(m.discountPct)}%)` : ''}{m.clientName ? ` • ${m.clientName}` : ''}</span>
            </div>
          ) : m.clientName ? (
            <div className="m"><Users size={13} /><span>{m.clientName}</span></div>
          ) : null}
          {m.note ? <div className="m">{m.note}</div> : null}
        </div>
        <span className={m.qtyDelta >= 0 ? 'delta-pos' : 'delta-neg'}>{deltaTxt}</span>
      </div>
    );
  };

  return (
    <ThemeProvider mode={props.theme} darkTheme={OPENUI_DARK} lightTheme={OPENUI_LIGHT}>
      <div className="xl1c-home">
        <div>
          <h2 className="screen-title">Привет!</h2>
          <p className="screen-sub">{props.orgName} • {props.dateLine}</p>
        </div>
        {banner}
        {!props.hasItems ? welcome : (
          <>
            <div className="home-stats">
              {statTile('Позиций', String(st.skuCount), <>избранных: {st.favCount}</>)}
              {statTile('Единиц на складе', fmtQty(st.totalUnits), 'всех товаров суммарно', 'accent')}
              {statTile('Сумма по закупке', money(st.buyTotal), 'затраты на товар')}
              {statTile('Сумма по продаже', money(st.sellTotal), (
                <>
                  потенциальная прибыль: {money(st.profitTotal)}
                  {props.discountsEnabled && st.discountTotal > 0 ? ` • скидок дадено: ${money(st.discountTotal)}` : ''}
                </>
              ), 'good')}
            </div>

            <div className="home-actions">
              <Button variant="primary" size="large" iconLeft={<Plus size={18} />} onClick={props.onAddItem}>Товар</Button>
              <Button variant="secondary" size="large" iconLeft={<Download size={17} />} onClick={props.onExportCsv}>Экспорт CSV</Button>
              <Button variant="secondary" size="large" iconLeft={<Package size={17} />} onClick={props.onGotoItems}>К товарам</Button>
              <Button variant="secondary" size="large" iconLeft={<Database size={17} />} onClick={props.onBackup}>Бэкап</Button>
            </div>

            {props.lowItems.length > 0 && (
              <Card variant="card" width="full">
                <div className="section-head">
                  <TriangleAlert size={18} />
                  <span>Заканчивается / нет в наличии</span>
                  <span className="muted">({props.lowItems.length})</span>
                </div>
                {props.lowItems.slice(0, 6).map((i) => (
                  <button key={i.id} type="button" className="home-row" onClick={() => props.onOpenItem(i.id)}>
                    <span className={`status-dot ${stockStatus(i).level}`} />
                    <span style={{ flex: 1, minWidth: 0 }}>
                      <span className="t" style={{ display: 'block' }}>{i.name}</span>
                      <span className="d" style={{ display: 'block' }}>остаток {fmtQty(i.qty)} {i.unit} • мин. {fmtQty(i.minQty)}</span>
                    </span>
                    <ChevronRight size={17} />
                  </button>
                ))}
              </Card>
            )}

            {props.categories.length > 0 && (
              <Card variant="card" width="full">
                <div className="section-head">
                  <span>По категориям</span>
                  <span className="muted">сумма по продаже</span>
                </div>
                {props.categories.map((c) => (
                  <div key={c.id} className="bar-row">
                    <div className="lbl">
                      <span>
                        <span className="inline-ic" style={{ color: c.color }} dangerouslySetInnerHTML={{ __html: categoryIcon(c.icon, 16) }} />
                        {' '}{c.name}
                      </span>
                      <span>{c.count} поз. • {money(c.sellTotal)}</span>
                    </div>
                    <div className="bar-track">
                      <div className="bar-fill" style={{ width: `${Math.round((c.sellTotal / maxCat) * 100)}%`, background: c.color }} />
                    </div>
                  </div>
                ))}
              </Card>
            )}

            <Card variant="card" width="full">
              <div className="section-head">
                <span>Последние движения</span>
                <span className="spacer" />
                <Button variant="tertiary" size="small" onClick={props.onGotoMovements}>Все ›</Button>
              </div>
              {props.recent.length ? props.recent.map(recentRow) : (
                <div className="hint-text">Движений пока нет. Приход, расход и инвентаризация появятся здесь.</div>
              )}
            </Card>

            <Card variant="sunk" width="full">
              <div className="section-head">
                <Lightbulb size={18} />
                <span>Совет</span>
              </div>
              <div className="hint-text">
                Для товара можно включить любые поля: диаметр DN, резьбу, материал, штуки в коробке и многое другое — в{' '}
                <b>Настройки → Поля товара</b>. Там же каталог готовых полей под сантехнику.
              </div>
            </Card>
          </>
        )}
      </div>
    </ThemeProvider>
  );
}

// ------- Монтирование React-острова внутри vanilla-оболочки -------

let homeRoot: Root | null = null;
let homeContainer: HTMLElement | null = null;

export function renderHome(container: HTMLElement, props: HomeProps): void {
  if (homeRoot && homeContainer !== container) {
    homeRoot.unmount();
    homeRoot = null;
    homeContainer = null;
  }
  if (!homeRoot) {
    homeRoot = createRoot(container);
    homeContainer = container;
  }
  homeRoot.render(<HomeView {...props} />);
}

export function unmountHome(): void {
  if (homeRoot) {
    homeRoot.unmount();
    homeRoot = null;
    homeContainer = null;
  }
}
