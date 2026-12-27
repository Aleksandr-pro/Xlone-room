import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { getState, useApp } from '../lib/store';
import { formatDuration, initials, sourceLabel } from '../lib/format';
import type { Track } from '../lib/types';

/**
 * Иконки XLMusic: единая сетка 24×24, штрих 1.7, скругления — как в системных
 * глифах. Никаких эмодзи: только геометрия, поэтому интерфейс одинаково
 * выглядит на любом телефоне и не «прыгает» от шрифта к шрифту.
 */
export type IconName =
  | 'home'
  | 'search'
  | 'library'
  | 'import'
  | 'settings'
  | 'play'
  | 'pause'
  | 'next'
  | 'prev'
  | 'shuffle'
  | 'repeat'
  | 'repeatOne'
  | 'heart'
  | 'heartFilled'
  | 'list'
  | 'queue'
  | 'more'
  | 'plus'
  | 'close'
  | 'back'
  | 'chevronDown'
  | 'arrowRight'
  | 'external'
  | 'sparkles'
  | 'spark'
  | 'wand'
  | 'widget'
  | 'trash'
  | 'sort'
  | 'filter'
  | 'check'
  | 'checkCircle'
  | 'alert'
  | 'info'
  | 'share'
  | 'download'
  | 'refresh'
  | 'clock'
  | 'history'
  | 'globe'
  | 'radio'
  | 'signal'
  | 'edit'
  | 'chart'
  | 'disc'
  | 'music'
  | 'headphones'
  | 'bolt'
  | 'wave'
  | 'target'
  | 'moon'
  | 'flame'
  | 'tag'
  | 'link'
  | 'layers'
  | 'star';

/** Штриховые контуры (filled = false). */
const PATHS: Record<IconName, string> = {
  home: 'M4 10.9 12 4.2l8 6.7V19a1.6 1.6 0 0 1-1.6 1.6h-3.2v-5.7H8.8v5.7H5.6A1.6 1.6 0 0 1 4 19z',
  search: 'M10.8 4.2a6.6 6.6 0 1 1 0 13.2 6.6 6.6 0 0 1 0-13.2ZM15.6 15.6 20 20',
  library: 'M12 3.6a8.4 8.4 0 1 1 0 16.8 8.4 8.4 0 0 1 0-16.8Zm0 5.4a3 3 0 1 1 0 6 3 3 0 0 1 0-6Z',
  import: 'M12 3.8v10.4m0 0-3.6-3.6M12 14.2l3.6-3.6M4.6 16.4v2.2a1.8 1.8 0 0 0 1.8 1.8h11.2a1.8 1.8 0 0 0 1.8-1.8v-2.2',
  settings: 'M4 8.2h9.4M17.4 8.2H20M4 15.8h4.2M12.2 15.8H20M15.4 8.2a2.2 2.2 0 1 1-4.4 0 2.2 2.2 0 0 1 4.4 0ZM11.8 15.8a2.2 2.2 0 1 1-4.4 0 2.2 2.2 0 0 1 4.4 0Z',
  play: 'M9.2 6.6c0-.9 1-1.5 1.8-1l7.6 5.1c.7.5.7 1.6 0 2.1l-7.6 5.1c-.8.5-1.8-.1-1.8-1z',
  pause: 'M9.2 5.4v13.2M14.8 5.4v13.2',
  next: 'M6.4 6.8c0-.9 1-1.4 1.7-.9l7 4.7c.7.5.7 1.5 0 2l-7 4.7c-.7.5-1.7 0-1.7-.9zM17.8 5.6v12.8',
  prev: 'M17.6 6.8c0-.9-1-1.4-1.7-.9l-7 4.7c-.7.5-.7 1.5 0 2l7 4.7c.7.5 1.7 0 1.7-.9zM6.2 5.6v12.8',
  shuffle: 'M17 4.4h3.4v3.4M20.4 4.4 15 9.8M17 19.6h3.4v-3.4M20.4 19.6 15 14.2M3.6 4.4 8.9 9.7M3.6 19.6l5.3-5.3',
  repeat: 'M4.4 10.4V9a2.6 2.6 0 0 1 2.6-2.6h10.4m0 0-2.8-2.8M17.4 6.4l-2.8 2.8M19.6 13.6V15a2.6 2.6 0 0 1-2.6 2.6H6.6m0 0 2.8 2.8M6.6 17.6l2.8-2.8',
  repeatOne: 'M4.4 10.4V9a2.6 2.6 0 0 1 2.6-2.6h10.4m0 0-2.8-2.8M17.4 6.4l-2.8 2.8M19.6 13.6V15a2.6 2.6 0 0 1-2.6 2.6H6.6m0 0 2.8 2.8M6.6 17.6l2.8-2.8M12 9.6v4.8',
  heart: 'M12 20.1c-.4 0-.8-.2-1.1-.5C7.3 16.4 3.6 13.3 3.6 9.3c0-2.6 2-4.6 4.5-4.6 1.6 0 3 .8 3.9 2 .9-1.2 2.3-2 3.9-2 2.5 0 4.5 2 4.5 4.6 0 4-3.7 7.1-7.3 10.3-.3.3-.7.5-1.1.5Z',
  heartFilled: 'M12 20.1c-.4 0-.8-.2-1.1-.5C7.3 16.4 3.6 13.3 3.6 9.3c0-2.6 2-4.6 4.5-4.6 1.6 0 3 .8 3.9 2 .9-1.2 2.3-2 3.9-2 2.5 0 4.5 2 4.5 4.6 0 4-3.7 7.1-7.3 10.3-.3.3-.7.5-1.1.5Z',
  list: 'M4.4 6.4h15.2M4.4 12h15.2M4.4 17.6h9.6',
  queue: 'M4.4 6.4h10.8M4.4 11.2h10.8M4.4 16h6.4M17.2 12.6v6.2M17.2 12.6l3.2 1.6-3.2 1.6',
  more: 'M12 6.2a1.4 1.4 0 1 1 0-2.8 1.4 1.4 0 0 1 0 2.8ZM12 13.4a1.4 1.4 0 1 1 0-2.8 1.4 1.4 0 0 1 0 2.8ZM12 20.6a1.4 1.4 0 1 1 0-2.8 1.4 1.4 0 0 1 0 2.8Z',
  plus: 'M12 5.2v13.6M5.2 12h13.6',
  close: 'M6.4 6.4 17.6 17.6M17.6 6.4 6.4 17.6',
  back: 'M14.4 5.6 8 12l6.4 6.4',
  chevronDown: 'M6.4 9.6 12 15.2l5.6-5.6',
  arrowRight: 'M4.8 12h14.4M13.6 6.4 19.2 12l-5.6 5.6',
  external: 'M14 4.8h5.2V10M19.2 4.8 11.4 12.6M17 13.6V18a1.6 1.6 0 0 1-1.6 1.6H5.4A1.6 1.6 0 0 1 3.8 18V8a1.6 1.6 0 0 1 1.6-1.6h4.4',
  sparkles: 'M10.4 3.6 12 8l4.4 1.6L12 11.2 10.4 15.6 8.8 11.2 4.4 9.6 8.8 8zM17.6 14.2l.9 2.3 2.3.9-2.3.9-.9 2.3-.9-2.3-2.3-.9 2.3-.9z',
  spark: 'M12 3.4l1.9 5.3 5.3 1.9-5.3 1.9L12 17.8l-1.9-5.3L4.8 10.6l5.3-1.9z',
  wand: 'M5.4 18.6 15 9M17.4 3.6l.7 1.9 1.9.7-1.9.7-.7 1.9-.7-1.9-1.9-.7 1.9-.7zM4.8 10.2l.5 1.3 1.3.5-1.3.5-.5 1.3-.5-1.3L3 12l1.3-.5z',
  widget: 'M4.4 4.4h6v6h-6zM13.6 4.4h6v6h-6zM4.4 13.6h6v6h-6zM13.6 13.6h6v6h-6z',
  trash: 'M4.8 7h14.4M9.6 7V4.6h4.8V7M6.6 7l.9 12.4h9l.9-12.4M10.2 10.8v5.4M13.8 10.8v5.4',
  sort: 'M4.4 6.6h15.2M6.8 12h10.4M9.6 17.4h4.8',
  filter: 'M4.4 6h15.2l-5.8 6.9v6l-3.6-2v-4z',
  check: 'M5.2 12.6 9.6 17 18.8 7.4',
  checkCircle: 'M12 3.6a8.4 8.4 0 1 1 0 16.8 8.4 8.4 0 0 1 0-16.8ZM8.4 12.2l2.5 2.5 4.7-5',
  alert: 'M12 4.2 21 19.4H3zM12 9.6v4.4M12 16.6v.2',
  info: 'M12 3.6a8.4 8.4 0 1 1 0 16.8 8.4 8.4 0 0 1 0-16.8ZM12 10.8v5.4M12 7.6v.2',
  share: 'M12 15.4V4.2m0 0L8.4 7.8M12 4.2l3.6 3.6M4.8 14.2v4a1.8 1.8 0 0 0 1.8 1.8h10.8a1.8 1.8 0 0 0 1.8-1.8v-4',
  download: 'M12 4.2v10.4m0 0-3.6-3.6M12 14.6l3.6-3.6M4.8 19.6h14.4',
  refresh: 'M4.4 12a7.6 7.6 0 0 1 12.9-5.4l2.3 2.3m0 0V4.6m0 4.3h-4.3M19.6 12a7.6 7.6 0 0 1-12.9 5.4l-2.3-2.3m0 0v4.3m0-4.3h4.3',
  clock: 'M12 3.8a8.2 8.2 0 1 1 0 16.4 8.2 8.2 0 0 1 0-16.4ZM12 7.6v4.8l3.2 2',
  history: 'M3.8 12a8.2 8.2 0 1 0 2.4-5.8L3.8 8.6M3.8 4.8v3.8h3.8M12 7.8v4.4l3 1.8',
  globe: 'M12 3.8a8.2 8.2 0 1 1 0 16.4 8.2 8.2 0 0 1 0-16.4ZM3.8 12h16.4M12 3.8c2.2 2.6 2.2 13.8 0 16.4M12 3.8c-2.2 2.6-2.2 13.8 0 16.4',
  radio: 'M12 9.6a2.4 2.4 0 1 1 0 4.8 2.4 2.4 0 0 1 0-4.8ZM7.8 7.8a6 6 0 0 0 0 8.4M16.2 7.8a6 6 0 0 1 0 8.4M4.8 4.8a10.2 10.2 0 0 0 0 14.4M19.2 4.8a10.2 10.2 0 0 1 0 14.4',
  signal: 'M4.8 15.6v3.6M9.6 12.4v6.8M14.4 9.2v10M19.2 6v13.2',
  edit: 'M4.4 19.6h4L19.2 8.8l-4-4L4.4 15.6zM13.8 6.2l4 4',
  chart: 'M5.2 19V9.4M12 19V5M18.8 19v-6.6',
  disc: 'M12 3.6a8.4 8.4 0 1 1 0 16.8 8.4 8.4 0 0 1 0-16.8Zm0 7.2a1.2 1.2 0 1 1 0 2.4 1.2 1.2 0 0 1 0-2.4Z',
  music: 'M9.2 17.4a2.4 2.4 0 1 1-2.4-2.4c.9 0 1.7.5 2.1 1.2h.3zM9.2 16V6.6l9.6-2.2v9.2M18.8 13.6a2.4 2.4 0 1 0 0 4.8 2.4 2.4 0 0 0 0-4.8Z',
  headphones: 'M4.6 15.4v-3a7.4 7.4 0 0 1 14.8 0v3M4.6 14.2h2.2a1 1 0 0 1 1 1v3.2a1 1 0 0 1-1 1H6.2a1.6 1.6 0 0 1-1.6-1.6zM19.4 14.2h-2.2a1 1 0 0 0-1 1v3.2a1 1 0 0 0 1 1h.6a1.6 1.6 0 0 0 1.6-1.6z',
  bolt: 'M13.4 3.4 5.8 13.6h5l-1.2 7 7.6-10.2h-5z',
  wave: 'M3.6 12c1.4 0 1.4-4.4 2.8-4.4S7.8 12 9.2 12s1.4-6.4 2.8-6.4S13.4 12 14.8 12s1.4-4.4 2.8-4.4S19 12 20.4 12',
  target: 'M12 3.8a8.2 8.2 0 1 1 0 16.4 8.2 8.2 0 0 1 0-16.4Zm0 4.2a4 4 0 1 1 0 8 4 4 0 0 1 0-8Zm0 3.2a.8.8 0 1 1 0 1.6.8.8 0 0 1 0-1.6Z',
  moon: 'M20 14.4A8.4 8.4 0 0 1 9.6 4a8.6 8.6 0 1 0 10.4 10.4Z',
  flame: 'M12 3.6c3.2 3 4.8 5.4 4.8 7.8a4.8 4.8 0 0 1-9.6 0c0-1 .3-2 1-3.1.5 1.4 1.4 2.2 2.6 2.4-.6-2.4 0-4.7 1.2-7.1Z',
  tag: 'M4.4 10.6V5.6a1.2 1.2 0 0 1 1.2-1.2h5l9.4 9.4a1.6 1.6 0 0 1 0 2.3l-4.1 4.1a1.6 1.6 0 0 1-2.3 0zM7.8 7.8v.2',
  link: 'M9.8 14.2 14.2 9.8M10.6 6.6l1.4-1.4a3.8 3.8 0 0 1 5.4 5.4l-1.4 1.4M13.4 17.4l-1.4 1.4a3.8 3.8 0 0 1-5.4-5.4l1.4-1.4',
  layers: 'M12 3.8 3.8 8 12 12.2 20.2 8zM3.8 12.6 12 16.8l8.2-4.2M3.8 16.8 12 21l8.2-4.2',
  star: 'M12 3.8l2.6 5.4 5.8.8-4.2 4.1 1 5.9-5.2-2.8-5.2 2.8 1-5.9L3.6 10l5.8-.8z',
};

/** Залитые формы — для кнопок play/pause и «сердец». */
const SOLID: Partial<Record<IconName, string>> = {
  play: 'M9.4 5.9c0-1 1.1-1.6 2-1.1l8 4.9c.8.5.8 1.7 0 2.2l-8 5.1c-.9.5-2-.1-2-1.1z',
  pause: 'M8.2 4.9h1.8c.5 0 .9.4.9.9v12.4c0 .5-.4.9-.9.9H8.2a.9.9 0 0 1-.9-.9V5.8c0-.5.4-.9.9-.9ZM14 4.9h1.8c.5 0 .9.4.9.9v12.4c0 .5-.4.9-.9.9H14a.9.9 0 0 1-.9-.9V5.8c0-.5.4-.9.9-.9Z',
  next: 'M7 6.7c0-1 1.1-1.6 1.9-1l7.4 5c.7.5.7 1.6 0 2.1l-7.4 5c-.8.6-1.9 0-1.9-1zM17.4 5.4h1.6a.8.8 0 0 1 .8.8v11.6a.8.8 0 0 1-.8.8h-1.6a.8.8 0 0 1-.8-.8V6.2c0-.4.4-.8.8-.8Z',
  prev: 'M17 6.7c0-1-1.1-1.6-1.9-1l-7.4 5c-.7.5-.7 1.6 0 2.1l7.4 5c.8.6 1.9 0 1.9-1zM6.6 5.4H5a.8.8 0 0 0-.8.8v11.6c0 .4.4.8.8.8h1.6a.8.8 0 0 0 .8-.8V6.2a.8.8 0 0 0-.8-.8Z',
  heartFilled: PATHS.heartFilled,
  heart: PATHS.heartFilled,
  spark: PATHS.spark,
};

export function Icon({
  name,
  size = 20,
  filled = false,
  strokeWidth = 1.7,
  style,
  className,
}: {
  name: IconName;
  size?: number;
  filled?: boolean;
  strokeWidth?: number;
  style?: CSSProperties;
  className?: string;
}) {
  const solid = filled ? SOLID[name] : undefined;
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill={solid ? 'currentColor' : 'none'}
      stroke={solid ? 'none' : 'currentColor'}
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      style={style}
      className={className}
      aria-hidden="true"
      focusable="false"
    >
      <path d={solid ?? PATHS[name]} />
    </svg>
  );
}

/** Палитра обложек: тёплые песочно-золотые и графитные градиенты. */
const COVER_GRADIENTS = [
  'linear-gradient(140deg,#ffe680,#ffb703)',
  'linear-gradient(140deg,#ffd60a,#ff9f0a)',
  'linear-gradient(140deg,#fff2b8,#ffcf3f)',
  'linear-gradient(140deg,#ffcf3f,#f2b705)',
  'linear-gradient(140deg,#f7e27a,#e0a800)',
  'linear-gradient(140deg,#ffe066,#f5b301)',
];

export function gradientFor(seed: string): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i += 1) hash = (hash * 31 + seed.charCodeAt(i)) % 9973;
  return COVER_GRADIENTS[hash % COVER_GRADIENTS.length];
}

export function Cover({
  url,
  label,
  size,
  radius,
  className = '',
  showPlay,
  onPlay,
}: {
  url?: string;
  label: string;
  size?: number;
  radius?: number;
  className?: string;
  showPlay?: boolean;
  onPlay?: () => void;
}) {
  const [failed, setFailed] = useState(false);
  const style: CSSProperties = {
    width: size,
    height: size,
    borderRadius: radius,
    background: gradientFor(label),
    ['--cover-letter' as any]: `${Math.max(13, Math.round((size ?? 120) / 4.6))}px`,
  };
  const marks = initials(label);
  return (
    <div className={`cover ${className}`} style={style}>
      {url && !failed ? (
        <img src={url} alt="" loading="lazy" onError={() => setFailed(true)} />
      ) : marks ? (
        <div className="cover__fallback">{marks}</div>
      ) : (
        <div className="cover__fallback cover__fallback--icon">
          <Icon name="music" size={Math.max(14, Math.round((size ?? 120) / 3.4))} strokeWidth={1.5} />
        </div>
      )}
      {showPlay ? (
        <button
          className="cover__play"
          onClick={(event) => {
            event.stopPropagation();
            onPlay?.();
          }}
          aria-label="Воспроизвести"
        >
          <Icon name="play" filled />
        </button>
      ) : null}
    </div>
  );
}

export function Chip({
  children,
  active,
  solid,
  onClick,
  title,
}: {
  children: ReactNode;
  active?: boolean;
  solid?: boolean;
  onClick?: () => void;
  title?: string;
}) {
  return (
    <button
      className={`chip ${active ? 'chip--active' : ''} ${solid ? 'chip--solid' : ''}`}
      onClick={onClick}
      type="button"
      title={title}
    >
      {children}
    </button>
  );
}

/** Сегментированный переключатель в стиле «liquid glass». */
export function Segmented<T extends string>({
  items,
  value,
  onChange,
}: {
  items: Array<{ value: T; label: string; icon?: IconName }>;
  value: T;
  onChange: (next: T) => void;
}) {
  return (
    <div className="seg" role="tablist">
      {items.map((item) => (
        <button
          key={item.value}
          type="button"
          role="tab"
          aria-selected={item.value === value}
          className={`seg__item ${item.value === value ? 'seg__item--active' : ''}`}
          onClick={() => onChange(item.value)}
        >
          {item.icon ? <Icon name={item.icon} size={15} /> : null}
          {item.label}
        </button>
      ))}
    </div>
  );
}

export function Section({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section className="section">
      <div className="section__head">
        <h2 className="h2">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

export function Empty({
  icon,
  title,
  text,
  action,
}: {
  icon: IconName;
  title: string;
  text: string;
  action?: ReactNode;
}) {
  return (
    <div className="empty">
      <div className="empty__icon">
        <Icon name={icon} size={22} strokeWidth={1.6} />
      </div>
      <div className="empty__title">{title}</div>
      <div className="empty__text">{text}</div>
      {action ? <div style={{ marginTop: 14 }}>{action}</div> : null}
    </div>
  );
}

export function Sheet({
  open,
  title,
  onClose,
  children,
}: {
  open: boolean;
  title?: string;
  onClose: () => void;
  children: ReactNode;
}) {
  if (!open) return null;
  return (
    <>
      <div className="sheet-backdrop" onClick={onClose} />
      <div className="sheet" role="dialog">
        <div className="sheet__handle" />
        {title ? <h3 className="sheet__title">{title}</h3> : null}
        {children}
      </div>
    </>
  );
}

export function Toggle({ value, onChange }: { value: boolean; onChange: (next: boolean) => void }) {
  return <button className={`toggle ${value ? 'toggle--on' : ''}`} onClick={() => onChange(!value)} aria-pressed={value} />;
}

export function Progress({
  positionMs,
  durationMs,
  onSeek,
  showTimes = true,
}: {
  positionMs: number;
  durationMs: number;
  onSeek?: (ms: number) => void;
  showTimes?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const ratio = durationMs > 0 ? Math.min(1, Math.max(0, positionMs / durationMs)) : 0;

  const seekFromEvent = (clientX: number) => {
    const element = ref.current;
    if (!element || !onSeek || !durationMs) return;
    const rect = element.getBoundingClientRect();
    const next = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
    onSeek(Math.round(next * durationMs));
  };

  return (
    <div className="progress">
      <div
        className="progress__track"
        ref={ref}
        onPointerDown={(event) => {
          event.currentTarget.setPointerCapture(event.pointerId);
          seekFromEvent(event.clientX);
        }}
        onPointerMove={(event) => {
          if (event.buttons) seekFromEvent(event.clientX);
        }}
      >
        <div className="progress__fill" style={{ width: `${ratio * 100}%` }} />
        <div className="progress__knob" style={{ left: `${ratio * 100}%` }} />
      </div>
      {showTimes ? (
        <div className="progress__times">
          <span>{formatDuration(positionMs)}</span>
          <span>{formatDuration(durationMs)}</span>
        </div>
      ) : null}
    </div>
  );
}

export function TrackRow({
  track,
  index,
  playing,
  active,
  onPlay,
  onLike,
  onMore,
  onRemove,
  liked,
  showIndex = true,
  dragHandle,
  right,
  why,
  onArtist,
}: {
  track: Track;
  index?: number;
  playing?: boolean;
  active?: boolean;
  onPlay: () => void;
  onLike?: () => void;
  onMore?: () => void;
  onRemove?: () => void;
  liked?: boolean;
  showIndex?: boolean;
  dragHandle?: ReactNode;
  right?: ReactNode;
  why?: string[];
  onArtist?: (artist: string) => void;
}) {
  const app = useApp();
  const likedNow = liked ?? app.library.liked.includes(track.id);
  const artistName = track.artist.trim();
  const openArtist = (event: React.MouseEvent) => {
    event.stopPropagation();
    if (!artistName) return;
    if (onArtist) onArtist(artistName);
    else window.dispatchEvent(new CustomEvent<string>('xl:artist', { detail: artistName }));
  };
  return (
    <div className={`list-item track-row ${active ? 'track-row--playing' : ''}`} onClick={onPlay}>
      {dragHandle}
      {showIndex ? (
        <div className="track-row__index">
          {playing ? (
            <span className="eq">
              <span />
              <span />
              <span />
            </span>
          ) : index !== undefined ? (
            index + 1
          ) : (
            <span className="track-row__dot" />
          )}
        </div>
      ) : null}
      <Cover url={track.artworkUrl} label={track.artist || track.title} size={44} radius={12} />
      <div className="list-item__text">
        <div className="list-item__title">{track.title}</div>
        <div className="list-item__sub">
          {artistName ? (
            <button className="list-item__artist list-item__artist--link" onClick={openArtist} title={artistName}>
              {track.artist}
            </button>
          ) : null}
          {track.preview ? <span className="badge badge--preview">30 c</span> : null}
          {!track.streamUrl && track.externalUrl ? <span className="badge">каталог</span> : null}
          {why?.map((item) => (
            <span className="why-tag" key={item}>
              {item}
            </span>
          ))}
        </div>
      </div>
      {right}
      {onLike ? (
        <button
          className={`icon-btn icon-btn--flat ${likedNow ? 'icon-btn--liked' : ''}`}
          onClick={(event) => {
            event.stopPropagation();
            onLike();
          }}
          aria-label="В избранное"
        >
          <Icon name="heart" size={17} filled={likedNow} strokeWidth={1.7} />
        </button>
      ) : null}
      {onRemove ? (
        <button
          className="icon-btn icon-btn--flat"
          onClick={(event) => {
            event.stopPropagation();
            onRemove();
          }}
          aria-label="Убрать из плейлиста"
        >
          <Icon name="trash" size={16} />
        </button>
      ) : null}
      {onMore ? (
        <button
          className="icon-btn icon-btn--flat"
          onClick={(event) => {
            event.stopPropagation();
            onMore();
          }}
          aria-label="Ещё"
        >
          <Icon name="more" size={17} />
        </button>
      ) : null}
      <div className="list-item__meta">{track.durationMs ? formatDuration(track.durationMs) : ''}</div>
    </div>
  );
}

export function SourceBadge({ source }: { source: string }) {
  return <span className="badge">{sourceLabel(source)}</span>;
}

export function useNowPlayingId(): string | null {
  const app = useApp();
  return app.player.track?.id ?? null;
}

export function Toasts() {
  const [items, setItems] = useState<Array<{ id: number; text: string }>>([]);
  useEffect(() => {
    let counter = 0;
    const handler = (event: Event) => {
      const detail = (event as CustomEvent<string>).detail;
      counter += 1;
      const id = counter;
      setItems((current) => [...current, { id, text: detail }]);
      setTimeout(() => setItems((current) => current.filter((item) => item.id !== id)), 2600);
    };
    window.addEventListener('xlmusic-toast', handler);
    return () => window.removeEventListener('xlmusic-toast', handler);
  }, []);
  if (!items.length) return null;
  return (
    <div className="toasts">
      {items.map((item) => (
        <div className="toast" key={item.id}>
          {item.text}
        </div>
      ))}
    </div>
  );
}

export function currentQueue(): { ids: string[]; index: number } {
  const state = getState();
  return { ids: state.queue, index: state.queueIndex };
}
