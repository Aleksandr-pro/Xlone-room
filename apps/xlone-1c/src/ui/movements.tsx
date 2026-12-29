// Журнал движений Xlone 1C на компонентах OpenUI (@openuidev/react-components):
// ThemeProvider (общая тема с каталогом), Card, Button, Chips, IconButton.
// React-«остров»: vanilla-слой владеет состоянием и фильтрами.

import { useMemo } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import type { ComponentType } from 'react';
// Глубокие импорты — как в catalog.tsx (корневой экспорт тянет всю библиотеку).
import { Button } from '../../node_modules/@openuidev/react-components/dist/components/Button/Button.mjs';
import { Card } from '../../node_modules/@openuidev/react-components/dist/components/Card/Card.mjs';
import { Chips } from '../../node_modules/@openuidev/react-components/dist/components/Chips/Chips.mjs';
import { IconButton } from '../../node_modules/@openuidev/react-components/dist/components/IconButton/IconButton.mjs';
import { ThemeProvider } from '../../node_modules/@openuidev/react-components/dist/components/ThemeProvider/ThemeProvider.mjs';
import ArrowDownToLine from 'lucide-react/dist/esm/icons/arrow-down-to-line.mjs';
import ArrowLeftRight from 'lucide-react/dist/esm/icons/arrow-left-right.mjs';
import ArrowUpFromLine from 'lucide-react/dist/esm/icons/arrow-up-from-line.mjs';
import BadgePercent from 'lucide-react/dist/esm/icons/badge-percent.mjs';
import ClipboardCheck from 'lucide-react/dist/esm/icons/clipboard-check.mjs';
import Package from 'lucide-react/dist/esm/icons/package.mjs';
import Trash from 'lucide-react/dist/esm/icons/trash.mjs';
import Undo2 from 'lucide-react/dist/esm/icons/undo-2.mjs';
import Users from 'lucide-react/dist/esm/icons/users.mjs';
import X from 'lucide-react/dist/esm/icons/x.mjs';
import type { LucideProps } from 'lucide-react';
import { fmtMoney, fmtQty } from '../core/calc';
import type { Movement } from '../core/types';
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

export interface MovementsProps {
  movements: Movement[]; // уже отфильтрованы vanilla-слоем
  typeFilter: string; // all | in | out | adjust | writeoff
  filteredItemName?: string;
  hasAny: boolean;
  hidePrices: boolean;
  currency: string;
  theme: 'dark' | 'light';
  onTypeFilter: (t: string) => void;
  onUndo: () => void;
  onClearItemFilter: () => void;
}

export function MovementsView(props: MovementsProps) {
  const money = (n: number) => (props.hidePrices ? '•••' : fmtMoney(n, props.currency));

  const groups = useMemo(() => {
    const map = new Map<string, Movement[]>();
    for (const m of props.movements) {
      const day = new Date(m.date).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' });
      const arr = map.get(day);
      if (arr) arr.push(m);
      else map.set(day, [m]);
    }
    return [...map.entries()];
  }, [props.movements]);

  const row = (m: Movement) => {
    const Ic = MOV_ICONS[m.type] ?? Package;
    const deltaTxt = m.qtyDelta > 0 ? `+${fmtQty(m.qtyDelta)}` : fmtQty(m.qtyDelta);
    return (
      <Card key={m.id} variant="card" width="full" className="mov-card">
        <span className={`mov-ic2 ${m.type}`}><Ic size={19} /></span>
        <span style={{ flex: 1, minWidth: 0 }}>
          <span className="n" style={{ display: 'block' }}>{m.itemName}</span>
          <span className="m" style={{ display: 'flex' }}>
            <span>{MOV_LABELS[m.type] ?? m.type}{m.reason ? ` • ${m.reason}` : ''} • осталось {fmtQty(m.qtyAfter)} {m.unit}</span>
          </span>
          {m.discountAmount && m.discountAmount > 0 ? (
            <span className="m" style={{ display: 'flex' }}>
              <BadgePercent size={13} />
              <span>Скидка −{money(m.discountAmount)}{m.discountPct ? ` (${fmtQty(m.discountPct)}%)` : ''}{m.clientName ? ` • ${m.clientName}` : ''}</span>
            </span>
          ) : m.clientName ? (
            <span className="m" style={{ display: 'flex' }}>
              <Users size={13} /><span>{m.clientName}</span>
            </span>
          ) : null}
          {m.note ? <span className="m" style={{ display: 'flex' }}>{m.note}</span> : null}
        </span>
        <span className={m.qtyDelta >= 0 ? 'delta-pos' : 'delta-neg'}>{deltaTxt}</span>
      </Card>
    );
  };

  return (
    <ThemeProvider mode={props.theme} darkTheme={OPENUI_DARK} lightTheme={OPENUI_LIGHT}>
      <div className="xl1c-movements">
        <div>
          <h2 className="screen-title">Движения склада</h2>
          <p className="screen-sub">История приходов, расходов, списаний и инвентаризаций</p>
        </div>

        {props.filteredItemName ? (
          <Card variant="sunk" width="full" className="mov-filter-card">
            <span style={{ flex: 1 }}>Товар: <b>{props.filteredItemName}</b></span>
            <Button variant="secondary" size="small" iconLeft={<X size={15} />} onClick={props.onClearItemFilter}>
              Сбросить
            </Button>
          </Card>
        ) : null}

        <div className="catalog-chips">
          <Chips
            items={[
              { value: 'all', label: 'Все' },
              { value: 'in', label: 'Приход', icon: <ArrowDownToLine size={14} /> },
              { value: 'out', label: 'Расход', icon: <ArrowUpFromLine size={14} /> },
              { value: 'adjust', label: 'Инвентар.', icon: <ClipboardCheck size={14} /> },
              { value: 'writeoff', label: 'Списание', icon: <Trash size={14} /> },
            ]}
            selected={[props.typeFilter]}
            type="single"
            onToggle={(v) => props.onTypeFilter(v)}
          />
        </div>

        {props.hasAny && (
          <Button variant="secondary" size="medium" iconLeft={<Undo2 size={16} />} onClick={props.onUndo}>
            Отменить последнее движение
          </Button>
        )}

        {props.movements.length === 0 ? (
          <Card variant="card" width="full" className="mov-empty">
            <div className="big"><ArrowLeftRight size={44} strokeWidth={1.2} /></div>
            <h3>Пока тихо</h3>
            <p>Движения появятся, когда вы сделаете приход или расход товара.</p>
          </Card>
        ) : (
          groups.map(([day, items]) => (
            <div key={day} style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div className="day-head">{day}</div>
              {items.map(row)}
            </div>
          ))
        )}
      </div>
    </ThemeProvider>
  );
}

// ------- Монтирование React-острова внутри vanilla-оболочки -------

let movRoot: Root | null = null;
let movContainer: HTMLElement | null = null;

export function renderMovements(container: HTMLElement, props: MovementsProps): void {
  if (movRoot && movContainer !== container) {
    movRoot.unmount();
    movRoot = null;
    movContainer = null;
  }
  if (!movRoot) {
    movRoot = createRoot(container);
    movContainer = container;
  }
  movRoot.render(<MovementsView {...props} />);
}

export function unmountMovements(): void {
  if (movRoot) {
    movRoot.unmount();
    movRoot = null;
    movContainer = null;
  }
}
