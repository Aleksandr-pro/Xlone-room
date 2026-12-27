import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { getState, useApp } from '../lib/store';
import { formatDuration, initials } from '../lib/format';
import { sourceLabel } from '../lib/format';
import type { Track } from '../lib/types';

type IconName =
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
  | 'more'
  | 'plus'
  | 'close'
  | 'back'
  | 'sparkles'
  | 'widget'
  | 'trash'
  | 'sort'
  | 'check'
  | 'share'
  | 'download'
  | 'refresh'
  | 'wand'
  | 'clock'
  | 'globe'
  | 'edit'
  | 'queue'
  | 'chart';

const PATHS: Record<IconName, string> = {
  home: 'M3 10.5 12 3l9 7.5V21H3z',
  search: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14ZM20 20l-4.2-4.2',
  library: 'M4 4h3v16H4zM9.5 4h3v16h-3zM15 5.5l3.4-.9 3 14.5-3.4.9z',
  import: 'M12 3v11M8 11l4 4 4-4M4 19h16',
  settings: 'M12 8.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7Z M19.4 12a7.4 7.4 0 0 0-.1-1.2l2-1.5-2-3.4-2.3 1a7.5 7.5 0 0 0-2-1.2L14.6 3h-4l-.4 2.6c-.7.3-1.4.7-2 1.2l-2.3-1-2 3.4 2 1.5a7.4 7.4 0 0 0 0 2.4l-2 1.5 2 3.4 2.3-1c.6.5 1.3.9 2 1.2l.4 2.6h4l.4-2.6c.7-.3 1.4-.7 2-1.2l2.3 1 2-3.4-2-1.5c.1-.4.1-.8.1-1.2Z',
  play: 'M8 5.2v13.6L19 12z',
  pause: 'M7 5h3.4v14H7zM13.6 5H17v14h-3.4z',
  next: 'M6 5.2v13.6L15.5 12zM17 5h2.2v14H17z',
  prev: 'M18 5.2v13.6L8.5 12zM4.8 5H7v14H4.8z',
  shuffle: 'M16 4h4v4M20 4l-6.5 6.5M4 20l6.5-6.5M16 20h4v-4M20 20l-5.5-5.5M4 4l4.5 4.5',
  repeat: 'M4 10V8a4 4 0 0 1 4-4h9m0 0-3-3m3 3-3 3M20 14v2a4 4 0 0 1-4 4H7m0 0 3 3m-3-3 3-3',
  repeatOne: 'M4 10V8a4 4 0 0 1 4-4h9m0 0-3-3m3 3-3 3M20 14v2a4 4 0 0 1-4 4H7m0 0 3 3m-3-3 3-3M12 10v4',
  heart: 'M12 20s-7.2-4.5-9-9a5 5 0 0 1 9-3 5 5 0 0 1 9 3c-1.8 4.5-9 9-9 9Z',
  heartFilled: 'M12 20s-7.2-4.5-9-9a5 5 0 0 1 9-3 5 5 0 0 1 9 3c-1.8 4.5-9 9-9 9Z',
  list: 'M4 6h16M4 12h16M4 18h10',
  more: 'M12 6.5a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3ZM12 13.5a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3ZM12 20.5a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3Z',
  plus: 'M12 5v14M5 12h14',
  close: 'M6 6l12 12M18 6L6 18',
  back: 'M15 5l-7 7 7 7',
  sparkles: 'M12 3l1.8 4.7L18.5 9.5 13.8 11.3 12 16l-1.8-4.7L5.5 9.5l4.7-1.8zM18 15l.9 2.3 2.3.9-2.3.9L18 21.4l-.9-2.3-2.3-.9 2.3-.9z',
  widget: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z',
  trash: 'M5 7h14M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3',
  sort: 'M4 6h16M6 12h12M9 18h6',
  check: 'M5 13l4.5 4.5L19 7',
  share: 'M12 16V4m0 0L8 8m4-4 4 4M5 15v3a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-3',
  download: 'M12 4v11m0 0-4-4m4 4 4-4M5 20h14',
  refresh: 'M4 12a8 8 0 0 1 13.7-5.6L20 8m0 0V4m0 4h-4M20 12a8 8 0 0 1-13.7 5.6L4 16m0 0v4m0-4h4',
  wand: 'M6 18 18 6M14 4l1 2 2 1-2 1-1 2-1-2-2-1 2-1zM4.5 13.5 10 19',
  clock: 'M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16ZM12 8v4.5l3 2',
  globe: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18ZM3 12h18M12 3c2.5 3 2.5 15 0 18M12 3c-2.5 3-2.5 15 0 18',
  edit: 'M4 20h4l11-11-4-4L4 16zM14 5l4 4',
  queue: 'M4 6h11M4 11h11M4 16h7M17 13v6M17 13l4 2-4 2',
  chart: 'M5 19V9M12 19V5M19 19v-7',
};

export function Icon({ name, size = 20, filled = false, style }: { name: IconName; size?: number; filled?: boolean; style?: CSSProperties }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill={filled ? 'currentColor' : 'none'}
      stroke={filled ? 'none' : 'currentColor'}
      strokeWidth={1.7}
      strokeLinecap="round"
      strokeLinejoin="round"
      style={style}
      aria-hidden="true"
    >
      <path d={PATHS[name]} />
    </svg>
  );
}

const COVER_GRADIENTS = [
  'linear-gradient(135deg,#7c5cff,#ff5c9d)',
  'linear-gradient(135deg,#22d3ee,#7c5cff)',
  'linear-gradient(135deg,#f59e0b,#ef4444)',
  'linear-gradient(135deg,#34d399,#0ea5e9)',
  'linear-gradient(135deg,#a855f7,#22d3ee)',
  'linear-gradient(135deg,#fb7185,#facc15)',
  'linear-gradient(135deg,#4f46e5,#0ea5e9)',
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
  return (
    <div className={`cover ${className}`} style={style}>
      {url && !failed ? (
        <img src={url} alt="" loading="lazy" onError={() => setFailed(true)} />
      ) : (
        <div className="cover__fallback">{initials(label) || '♪'}</div>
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
}: {
  children: ReactNode;
  active?: boolean;
  solid?: boolean;
  onClick?: () => void;
}) {
  return (
    <button
      className={`chip ${active ? 'chip--active' : ''} ${solid ? 'chip--solid' : ''}`}
      onClick={onClick}
      type="button"
    >
      {children}
    </button>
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

export function Empty({ emoji, title, text, action }: { emoji: string; title: string; text: string; action?: ReactNode }) {
  return (
    <div className="empty">
      <div className="empty__emoji">{emoji}</div>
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
}) {
  const app = useApp();
  const likedNow = liked ?? app.library.liked.includes(track.id);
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
          ) : (
            index !== undefined
              ? index + 1
              : '•'
          )}
        </div>
      ) : null}
      <Cover url={track.artworkUrl} label={track.artist || track.title} size={44} radius={10} />
      <div className="list-item__text">
        <div className="list-item__title">{track.title}</div>
        <div className="list-item__sub">
          {track.artist}
          {track.preview ? <span className="badge badge--preview" style={{ marginLeft: 6 }}>30 c</span> : null}
        </div>
      </div>
      {right}
      {onLike ? (
        <button
          className="icon-btn"
          style={{ width: 32, height: 32, background: 'transparent', border: 'none', color: likedNow ? 'var(--accent-2)' : 'var(--muted)' }}
          onClick={(event) => {
            event.stopPropagation();
            onLike();
          }}
          aria-label="В избранное"
        >
          <Icon name={likedNow ? 'heartFilled' : 'heart'} size={17} filled={likedNow} />
        </button>
      ) : null}
      {onRemove ? (
        <button
          className="icon-btn"
          style={{ width: 32, height: 32, background: 'transparent', border: 'none', color: 'var(--muted)' }}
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
          className="icon-btn"
          style={{ width: 32, height: 32, background: 'transparent', border: 'none', color: 'var(--muted)' }}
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
