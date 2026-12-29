// Каталог товаров Xlone 1C на компонентах OpenUI (@openuidev/react-components):
// ThemeProvider (токены --openui-*), Card, Button, Input, Chips, IconButton.
// Иконки — Lucide (SVG). React-«остров» внутри vanilla-оболочки приложения:
// vanilla-слой владеет состоянием склада, каталог только отображает и шлёт колбэки.

import { useEffect, useMemo, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
// Глубокие импорты компонентов OpenUI: корневой экспорт пакета реэкспортирует
// всю библиотеку (charts/markdown/KaTeX), и Rollup тянет её целиком (+1.5 МБ шрифтов).
// Прямые пути в dist/ берут только нужные компоненты того же пакета.
import { Button } from '../../node_modules/@openuidev/react-components/dist/components/Button/Button.mjs';
import { Card } from '../../node_modules/@openuidev/react-components/dist/components/Card/Card.mjs';
import { Chips } from '../../node_modules/@openuidev/react-components/dist/components/Chips/Chips.mjs';
import { IconButton } from '../../node_modules/@openuidev/react-components/dist/components/IconButton/IconButton.mjs';
import { Input } from '../../node_modules/@openuidev/react-components/dist/components/Input/Input.mjs';
import { ThemeProvider } from '../../node_modules/@openuidev/react-components/dist/components/ThemeProvider/ThemeProvider.mjs';
import { OPENUI_DARK, OPENUI_LIGHT } from './openuiTheme';
// Lucide — по одному файлу иконки (root-импорт тянет все ~1600 иконок в бандл).
import Bath from 'lucide-react/dist/esm/icons/bath.mjs';
import Boxes from 'lucide-react/dist/esm/icons/boxes.mjs';
import Cable from 'lucide-react/dist/esm/icons/cable.mjs';
import Cog from 'lucide-react/dist/esm/icons/cog.mjs';
import Droplets from 'lucide-react/dist/esm/icons/droplets.mjs';
import Gauge from 'lucide-react/dist/esm/icons/gauge.mjs';
import Hammer from 'lucide-react/dist/esm/icons/hammer.mjs';
import Hexagon from 'lucide-react/dist/esm/icons/hexagon.mjs';
import House from 'lucide-react/dist/esm/icons/house.mjs';
import LayoutGrid from 'lucide-react/dist/esm/icons/layout-grid.mjs';
import List from 'lucide-react/dist/esm/icons/list.mjs';
import MapPin from 'lucide-react/dist/esm/icons/map-pin.mjs';
import Package from 'lucide-react/dist/esm/icons/package.mjs';
import PackageMinus from 'lucide-react/dist/esm/icons/package-minus.mjs';
import PackageOpen from 'lucide-react/dist/esm/icons/package-open.mjs';
import PackagePlus from 'lucide-react/dist/esm/icons/package-plus.mjs';
import Pencil from 'lucide-react/dist/esm/icons/pencil.mjs';
import Plus from 'lucide-react/dist/esm/icons/plus.mjs';
import RotateCcw from 'lucide-react/dist/esm/icons/rotate-ccw.mjs';
import Ruler from 'lucide-react/dist/esm/icons/ruler.mjs';
import ScanBarcode from 'lucide-react/dist/esm/icons/scan-barcode.mjs';
import Search from 'lucide-react/dist/esm/icons/search.mjs';
import ShowerHead from 'lucide-react/dist/esm/icons/shower-head.mjs';
import SlidersHorizontal from 'lucide-react/dist/esm/icons/sliders-horizontal.mjs';
import Spline from 'lucide-react/dist/esm/icons/spline.mjs';
import Star from 'lucide-react/dist/esm/icons/star.mjs';
import Warehouse from 'lucide-react/dist/esm/icons/warehouse.mjs';
import Wrench from 'lucide-react/dist/esm/icons/wrench.mjs';
import type { ComponentType } from 'react';
import type { LucideProps } from 'lucide-react';
import type { Category, FieldDef, Item } from '../core/types';
import type { ItemFilter } from '../core/store';
import { dnToInchLabel, fmtMoney, fmtQty, formatFieldDisplay, marginPct, packLabel, stockStatus } from '../core/calc';
import '../styles/catalog.css';

type IconComp = ComponentType<LucideProps>;

const CATEGORY_ICONS: Record<string, IconComp> = {
  spline: Spline,
  'shower-head': ShowerHead,
  gauge: Gauge,
  cog: Cog,
  bath: Bath,
  hexagon: Hexagon,
  package: Package,
  wrench: Wrench,
  hammer: Hammer,
  droplets: Droplets,
  ruler: Ruler,
  boxes: Boxes,
  cable: Cable,
  warehouse: Warehouse,
  home: House,
};

function CategoryGlyph({ iconKey, color, size = 24 }: { iconKey: string; color: string; size?: number }) {
  const Cmp = CATEGORY_ICONS[iconKey] ?? Package;
  return <Cmp size={size} color={color} strokeWidth={1.8} />;
}

function hexToRgba(hex: string, alpha: number): string {
  const m = /^#([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return `rgba(148,163,184,${alpha})`;
  const n = parseInt(m[1], 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${alpha})`;
}

export interface CatalogProps {
  items: Item[]; // уже отфильтрованы vanilla-слоем (без поискового запроса)
  totalActive: number;
  hasAnyItems: boolean;
  categories: Category[];
  categoryCounts: Record<string, number>;
  favCount: number;
  fields: FieldDef[];
  filter: ItemFilter;
  initialQuery: string;
  resetKey: number;
  listMode: 'cards' | 'rows';
  theme: 'dark' | 'light';
  currency: string;
  hidePrices: boolean;
  // Модули из настроек: что показывать в каталоге
  showStock: boolean;
  barcodeScanner: boolean;
  packsEnabled: boolean;
  photosEnabled: boolean;
  favoritesEnabled: boolean;
  onOpenItem: (id: string) => void;
  onToggleFav: (id: string) => void;
  onMovement: (id: string, type: 'in' | 'out') => void;
  onScanSearch: () => void;
  onOpenFilter: () => void;
  onCategory: (categoryId: string) => void;
  onSort: (sort: ItemFilter['sort']) => void;
  onQuery: (q: string) => void;
  onListMode: (mode: 'cards' | 'rows') => void;
  onReset: () => void;
  onAddItem: () => void;
}

const SORT_LABELS: Array<[ItemFilter['sort'], string]> = [
  ['name', 'По названию'],
  ['priceAsc', 'Цена: дешевле'],
  ['priceDesc', 'Цена: дороже'],
  ['qtyAsc', 'Остаток: меньше'],
  ['qtyDesc', 'Остаток: больше'],
  ['updated', 'Сначала изменённые'],
  ['created', 'Сначала новые'],
];

function itemMatchesLocal(item: Item, categories: Category[], q: string): boolean {
  const query = q.trim().toLowerCase();
  if (!query) return true;
  const catName = categories.find((c) => c.id === item.categoryId)?.name ?? '';
  const parts = [item.name, item.sku, item.barcode, item.brand, item.location, item.supplier, item.note, catName];
  for (const v of Object.values(item.fields)) parts.push(String(v));
  return parts.join(' ').toLowerCase().includes(query);
}

function fieldChips(item: Item, fields: FieldDef[]): Array<{ key: string; label: string; value: string }> {
  const out: Array<{ key: string; label: string; value: string }> = [];
  for (const f of fields) {
    if (f.inList === false) continue;
    if (f.categoryId !== null && f.categoryId !== item.categoryId) continue;
    const v = item.fields[f.id];
    if (v === undefined || v === '' || v === 0 || v === false) continue;
    let disp = formatFieldDisplay(v, f.type === 'diameter' ? undefined : f.unit);
    if (f.type === 'diameter' && typeof v === 'number') disp = `DN${fmtQty(v)} · ${dnToInchLabel(v)}`;
    out.push({ key: f.id, label: f.label, value: disp });
  }
  return out;
}

function Catalog(props: CatalogProps) {
  const [q, setQ] = useState(props.initialQuery);
  const [mode, setMode] = useState<'cards' | 'rows'>(props.listMode);

  useEffect(() => {
    setQ(props.initialQuery);
    // Сброс фильтров снаружи (resetKey) подтягивает актуальный запрос.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.resetKey]);
  useEffect(() => {
    setMode(props.listMode);
  }, [props.listMode]);

  const visible = useMemo(
    () => props.items.filter((i) => itemMatchesLocal(i, props.categories, q)),
    [props.items, props.categories, q],
  );

  const money = (n: number) => (props.hidePrices ? '•••' : fmtMoney(n, props.currency));
  const catById = (id: string) => props.categories.find((c) => c.id === id);
  const activeFilter =
    props.filter.status !== 'all' || props.filter.minPrice !== null ||
    props.filter.maxPrice !== null || props.filter.brand !== '' || props.filter.showArchived;

  const chipItems = [
    { value: '', label: `Все · ${props.totalActive}` },
    ...(props.favoritesEnabled ? [{
      value: 'fav',
      label: `Избранное · ${props.favCount}`,
      icon: <Star size={14} />,
    }] : []),
    ...props.categories.map((c) => ({
      value: c.id,
      label: `${c.name} · ${props.categoryCounts[c.id] ?? 0}`,
      icon: <CategoryGlyph iconKey={c.icon} color={c.color} size={15} />,
    })),
  ];

  const renderThumb = (item: Item, size = 24) => {
    const cat = catById(item.categoryId);
    const photos = item.photos && item.photos.length ? item.photos : item.photo ? [item.photo] : [];
    if (props.photosEnabled && photos.length) {
      return (
        <>
          <img src={photos[0]} alt="" />
          {photos.length > 1 && <span className="photo-count-badge">{photos.length} фото</span>}
        </>
      );
    }
    return <CategoryGlyph iconKey={cat?.icon ?? 'package'} color={cat?.color ?? '#94a3b8'} size={size} />;
  };

  const renderCard = (item: Item) => {
    const st = stockStatus(item);
    const cat = catById(item.categoryId);
    const margin = marginPct(item.priceBuy, item.priceSell);
    const chips = fieldChips(item, props.fields);
    const sub = [item.sku ? `Арт. ${item.sku}` : '', item.brand, item.barcode].filter(Boolean).join(' · ');
    const pl = props.packsEnabled ? packLabel(item) : '';
    return (
      <Card key={item.id} variant="card" width="full" className={`product-card ${st.level}`}>
        <div className="pc-main">
          <button type="button" className="pc-thumb" aria-label={item.name}
            style={{ backgroundColor: props.photosEnabled && (item.photos?.length || item.photo) ? undefined : hexToRgba(cat?.color ?? '#334155', 0.14) }}
            onClick={() => props.onOpenItem(item.id)}>
            {renderThumb(item)}
          </button>
          <div className="pc-info" onClick={() => props.onOpenItem(item.id)}>
            <div className="pc-name">{item.name}</div>
            {!!sub && <div className="pc-sub">{sub}</div>}
            <div className="pc-meta">
              <span className={`pill ${st.level}`}>{st.label}</span>
              {cat && <span className="meta-cat">{cat.name}</span>}
              {item.location && (
                <span className="meta-loc"><MapPin size={13} />{item.location}</span>
              )}
            </div>
          </div>
          {props.favoritesEnabled && (
            <button type="button" className={`star-btn ${item.favorite ? 'on' : ''}`}
              aria-label="В избранное" onClick={() => props.onToggleFav(item.id)}>
              <Star size={20} fill={item.favorite ? 'currentColor' : 'none'} />
            </button>
          )}
        </div>

        {chips.length > 0 && (
          <div className="pc-fields">
            {chips.slice(0, 3).map((c) => (
              <span key={c.key} className="field-tag">{c.label}: <b>{c.value}</b></span>
            ))}
            {chips.length > 3 && <span className="field-tag more">+{chips.length - 3} ещё</span>}
          </div>
        )}

        <div className="pc-bottom">
          <div className="pc-price">
            {item.priceSell > 0 ? (
              <>
                <div className="sell">{money(item.priceSell)}</div>
                {item.priceBuy > 0 && !props.hidePrices && (
                  <div className="buy">закупка {money(item.priceBuy)}{margin !== 0 && <> · <span className="margin">маржа {fmtQty(margin)}%</span></>}</div>
                )}
              </>
            ) : (
              <div className="sell unset">цена не задана</div>
            )}
          </div>
          {props.showStock && (
            <div className="pc-stock">
              <div className="qty">{fmtQty(item.qty)} <span className="unit">{item.unit}</span></div>
              {!!pl && <div className="pack">{pl}</div>}
            </div>
          )}
        </div>

        <div className="pc-actions">
          <Button variant="secondary" size="medium" className="qa qa-in"
            iconLeft={<PackagePlus size={17} />} onClick={() => props.onMovement(item.id, 'in')}>
            Приход
          </Button>
          <Button variant="secondary" size="medium" className="qa qa-out"
            iconLeft={<PackageMinus size={17} />} onClick={() => props.onMovement(item.id, 'out')}>
            Расход
          </Button>
          <Button variant="tertiary" size="medium"
            iconLeft={<Pencil size={16} />} onClick={() => props.onOpenItem(item.id)}>
            Карточка
          </Button>
        </div>
      </Card>
    );
  };

  const renderRow = (item: Item) => {
    const st = stockStatus(item);
    const cat = catById(item.categoryId);
    const sub = [item.sku, item.brand, cat?.name].filter(Boolean).join(' · ');
    return (
      <Card key={item.id} variant="card" width="full" className={`product-row-card ${st.level} ${st.level === 'out' ? 'out' : ''}`}
        onClick={() => props.onOpenItem(item.id)}>
        <div className="pc-thumb" style={{ backgroundColor: props.photosEnabled && (item.photos?.length || item.photo) ? undefined : hexToRgba(cat?.color ?? '#334155', 0.14) }}>
          {renderThumb(item, 20)}
        </div>
        <div className="grow">
          <div className="n">{item.name}</div>
          {!!sub && <div className="m">{sub}</div>}
        </div>
        <div className="right">
          <div className="p">{item.priceSell > 0 ? money(item.priceSell) : '—'}</div>
          {props.showStock && <div className="q">{fmtQty(item.qty)} {item.unit}</div>}
        </div>
      </Card>
    );
  };

  const handleQuery = (v: string) => {
    setQ(v);
    props.onQuery(v);
  };
  const handleMode = (m: 'cards' | 'rows') => {
    setMode(m);
    props.onListMode(m);
  };

  return (
    <ThemeProvider mode={props.theme} darkTheme={OPENUI_DARK} lightTheme={OPENUI_LIGHT}>
      <div className="xl1c-catalog">
        <div>
          <h2 className="catalog-title">Товары</h2>
          <p className="catalog-sub">
            {visible.length} из {props.totalActive} позиций{q.trim() ? ` · запрос «${q.trim()}»` : ''}
          </p>
        </div>

        <div className="catalog-search">
          <span className="search-ic"><Search size={20} /></span>
          <Input size="large" type="search" placeholder="Название, артикул, штрихкод, бренд..."
            value={q} autoComplete="off"
            onChange={(e) => handleQuery(e.target.value)} />
          {props.barcodeScanner && (
            <IconButton variant="tertiary" size="medium" className="scan-btn"
              icon={<ScanBarcode size={21} />} aria-label="Сканировать штрихкод"
              onClick={props.onScanSearch} />
          )}
        </div>

        <div className="catalog-chips">
          <Chips items={chipItems} selected={[props.filter.categoryId ?? '']} type="single"
            onToggle={(v) => props.onCategory(v)} />
        </div>

        <div className="catalog-toolbar">
          <Button variant="secondary" size="medium" iconLeft={<SlidersHorizontal size={17} />}
            onClick={props.onOpenFilter}>
            Фильтр{activeFilter && <span className="filter-dot" />}
          </Button>
          <select className="catalog-sort" value={props.filter.sort}
            onChange={(e) => props.onSort(e.target.value as ItemFilter['sort'])}
            aria-label="Сортировка">
            {SORT_LABELS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
          <div className="view-toggle">
            <button type="button" className={mode === 'cards' ? 'active' : ''} aria-label="Карточками"
              onClick={() => handleMode('cards')}><LayoutGrid size={18} /></button>
            <button type="button" className={mode === 'rows' ? 'active' : ''} aria-label="Списком"
              onClick={() => handleMode('rows')}><List size={18} /></button>
          </div>
        </div>

        {visible.length === 0 ? (
          <div className="catalog-empty">
            <div className="empty-ic"><PackageOpen size={44} strokeWidth={1.2} /></div>
            {!props.hasAnyItems ? (
              <>
                <h3>Склад пуст</h3>
                <p>Добавьте первый товар — трубу, кран или смеситель. Диаметр, резьбу и штуки в коробке можно включить одним касанием в настройках полей.</p>
                <div className="empty-btns">
                  <Button variant="primary" size="large" iconLeft={<Plus size={18} />} onClick={props.onAddItem}>
                    Добавить товар
                  </Button>
                </div>
              </>
            ) : (
              <>
                <h3>Ничего не нашлось</h3>
                <p>Попробуйте другой запрос или сбросьте фильтры — товар может скрываться в другой категории либо в архиве.</p>
                <div className="empty-btns">
                  <Button variant="secondary" size="large" iconLeft={<RotateCcw size={17} />} onClick={props.onReset}>
                    Сбросить фильтры
                  </Button>
                </div>
              </>
            )}
          </div>
        ) : mode === 'cards' ? (
          visible.map(renderCard)
        ) : (
          visible.map(renderRow)
        )}
      </div>
    </ThemeProvider>
  );
}

// ------- Монтирование React-острова внутри vanilla-оболочки -------

let catalogRoot: Root | null = null;
let catalogContainer: HTMLElement | null = null;

export function renderCatalog(container: HTMLElement, props: CatalogProps): void {
  if (catalogRoot && catalogContainer !== container) {
    catalogRoot.unmount();
    catalogRoot = null;
    catalogContainer = null;
  }
  if (!catalogRoot) {
    catalogRoot = createRoot(container);
    catalogContainer = container;
  }
  catalogRoot.render(<Catalog {...props} />);
}

export function unmountCatalog(): void {
  if (catalogRoot) {
    catalogRoot.unmount();
    catalogRoot = null;
    catalogContainer = null;
  }
}
