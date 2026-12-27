// SVG-иконки Lucide (ISC) — вместо эмодзи во всём интерфейсе.
// Импортируются по одному файлу из пакета `lucide`, чтобы в бандл попадали
// только используемые иконки (tree-shaking на уровне файла).

import ArrowDownToLine from 'lucide/dist/esm/icons/arrow-down-to-line.mjs';
import ArrowLeftRight from 'lucide/dist/esm/icons/arrow-left-right.mjs';
import ArrowUpFromLine from 'lucide/dist/esm/icons/arrow-up-from-line.mjs';
import Bath from 'lucide/dist/esm/icons/bath.mjs';
import BookOpen from 'lucide/dist/esm/icons/book-open.mjs';
import Boxes from 'lucide/dist/esm/icons/boxes.mjs';
import Cable from 'lucide/dist/esm/icons/cable.mjs';
import Calculator from 'lucide/dist/esm/icons/calculator.mjs';
import Camera from 'lucide/dist/esm/icons/camera.mjs';
import Check from 'lucide/dist/esm/icons/check.mjs';
import ChevronLeft from 'lucide/dist/esm/icons/chevron-left.mjs';
import ChevronRight from 'lucide/dist/esm/icons/chevron-right.mjs';
import ClipboardCheck from 'lucide/dist/esm/icons/clipboard-check.mjs';
import Cog from 'lucide/dist/esm/icons/cog.mjs';
import Copy from 'lucide/dist/esm/icons/copy.mjs';
import Database from 'lucide/dist/esm/icons/database.mjs';
import Download from 'lucide/dist/esm/icons/download.mjs';
import Droplets from 'lucide/dist/esm/icons/droplets.mjs';
import Eye from 'lucide/dist/esm/icons/eye.mjs';
import EyeOff from 'lucide/dist/esm/icons/eye-off.mjs';
import FlaskConical from 'lucide/dist/esm/icons/flask-conical.mjs';
import Gauge from 'lucide/dist/esm/icons/gauge.mjs';
import Hammer from 'lucide/dist/esm/icons/hammer.mjs';
import Hexagon from 'lucide/dist/esm/icons/hexagon.mjs';
import House from 'lucide/dist/esm/icons/house.mjs';
import Info from 'lucide/dist/esm/icons/info.mjs';
import Layers from 'lucide/dist/esm/icons/layers.mjs';
import LayoutGrid from 'lucide/dist/esm/icons/layout-grid.mjs';
import Lightbulb from 'lucide/dist/esm/icons/lightbulb.mjs';
import List from 'lucide/dist/esm/icons/list.mjs';
import MapPin from 'lucide/dist/esm/icons/map-pin.mjs';
import BadgePercent from 'lucide/dist/esm/icons/badge-percent.mjs';
import Package from 'lucide/dist/esm/icons/package.mjs';
import Percent from 'lucide/dist/esm/icons/percent.mjs';
import Users from 'lucide/dist/esm/icons/users.mjs';
import PackageMinus from 'lucide/dist/esm/icons/package-minus.mjs';
import PackageOpen from 'lucide/dist/esm/icons/package-open.mjs';
import PackageCheck from 'lucide/dist/esm/icons/package-check.mjs';
import PackagePlus from 'lucide/dist/esm/icons/package-plus.mjs';
import Pencil from 'lucide/dist/esm/icons/pencil.mjs';
import Plus from 'lucide/dist/esm/icons/plus.mjs';
import RotateCcw from 'lucide/dist/esm/icons/rotate-ccw.mjs';
import RefreshCw from 'lucide/dist/esm/icons/refresh-cw.mjs';
import Ruler from 'lucide/dist/esm/icons/ruler.mjs';
import Save from 'lucide/dist/esm/icons/save.mjs';
import ScanBarcode from 'lucide/dist/esm/icons/scan-barcode.mjs';
import Search from 'lucide/dist/esm/icons/search.mjs';
import Settings from 'lucide/dist/esm/icons/settings.mjs';
import Share2 from 'lucide/dist/esm/icons/share-2.mjs';
import ShieldCheck from 'lucide/dist/esm/icons/shield-check.mjs';
import Smartphone from 'lucide/dist/esm/icons/smartphone.mjs';
import ShowerHead from 'lucide/dist/esm/icons/shower-head.mjs';
import SlidersHorizontal from 'lucide/dist/esm/icons/sliders-horizontal.mjs';
import Spline from 'lucide/dist/esm/icons/spline.mjs';
import Star from 'lucide/dist/esm/icons/star.mjs';
import Trash from 'lucide/dist/esm/icons/trash.mjs';
import Undo2 from 'lucide/dist/esm/icons/undo-2.mjs';
import Upload from 'lucide/dist/esm/icons/upload.mjs';
import Warehouse from 'lucide/dist/esm/icons/warehouse.mjs';
import Wrench from 'lucide/dist/esm/icons/wrench.mjs';
import X from 'lucide/dist/esm/icons/x.mjs';

type IconNode = Array<[string, Record<string, string | number>]>;

const REGISTRY: Record<string, IconNode> = {
  'arrow-down-to-line': ArrowDownToLine as IconNode,
  'arrow-left-right': ArrowLeftRight as IconNode,
  'arrow-up-from-line': ArrowUpFromLine as IconNode,
  bath: Bath as IconNode,
  'book-open': BookOpen as IconNode,
  boxes: Boxes as IconNode,
  cable: Cable as IconNode,
  calculator: Calculator as IconNode,
  camera: Camera as IconNode,
  check: Check as IconNode,
  'chevron-left': ChevronLeft as IconNode,
  'chevron-right': ChevronRight as IconNode,
  'clipboard-check': ClipboardCheck as IconNode,
  cog: Cog as IconNode,
  copy: Copy as IconNode,
  database: Database as IconNode,
  download: Download as IconNode,
  droplets: Droplets as IconNode,
  eye: Eye as IconNode,
  'eye-off': EyeOff as IconNode,
  'flask-conical': FlaskConical as IconNode,
  gauge: Gauge as IconNode,
  hammer: Hammer as IconNode,
  hexagon: Hexagon as IconNode,
  home: House as IconNode,
  info: Info as IconNode,
  layers: Layers as IconNode,
  'layout-grid': LayoutGrid as IconNode,
  lightbulb: Lightbulb as IconNode,
  list: List as IconNode,
  'map-pin': MapPin as IconNode,
  'badge-percent': BadgePercent as IconNode,
  package: Package as IconNode,
  percent: Percent as IconNode,
  'package-check': PackageCheck as IconNode,
  'package-minus': PackageMinus as IconNode,
  'package-open': PackageOpen as IconNode,
  'package-plus': PackagePlus as IconNode,
  pencil: Pencil as IconNode,
  plus: Plus as IconNode,
  'refresh-cw': RefreshCw as IconNode,
  'rotate-ccw': RotateCcw as IconNode,
  ruler: Ruler as IconNode,
  save: Save as IconNode,
  'scan-barcode': ScanBarcode as IconNode,
  search: Search as IconNode,
  settings: Settings as IconNode,
  'share-2': Share2 as IconNode,
  'shield-check': ShieldCheck as IconNode,
  smartphone: Smartphone as IconNode,
  'shower-head': ShowerHead as IconNode,
  'sliders-horizontal': SlidersHorizontal as IconNode,
  spline: Spline as IconNode,
  star: Star as IconNode,
  trash: Trash as IconNode,
  'undo-2': Undo2 as IconNode,
  upload: Upload as IconNode,
  warehouse: Warehouse as IconNode,
  wrench: Wrench as IconNode,
  users: Users as IconNode,
  x: X as IconNode,
};

export type IconName = keyof typeof REGISTRY;

function escapeAttr(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/"/g, '&quot;');
}

/** Inline SVG иконки Lucide. filled=true — залитая версия (для звезды избранного). */
export function icon(name: string, size = 20, filled = false): string {
  const node = REGISTRY[name] ?? REGISTRY.package;
  const inner = node
    .map(([tag, attrs]) => {
      const a = Object.entries(attrs)
        .map(([k, v]) => `${k}="${escapeAttr(String(v))}"`)
        .join(' ');
      return `<${tag} ${a}/>`;
    })
    .join('');
  return `<svg class="lucide-icon" width="${size}" height="${size}" viewBox="0 0 24 24" fill="${filled ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${inner}</svg>`;
}

// ---------- Иконки категорий ----------

/** Ключи иконок, доступные в пикере категорий. */
export const CATEGORY_ICON_KEYS = [
  'spline', 'shower-head', 'gauge', 'cog', 'bath', 'hexagon', 'package',
  'wrench', 'hammer', 'droplets', 'ruler', 'boxes', 'cable', 'warehouse',
] as const;

/** Легаси-эмодзи в старых бэкапах → ключи иконок (миграция без потери данных). */
const LEGACY_EMOJI_ICONS: Record<string, string> = {
  '🔩': 'spline',
  '🚿': 'shower-head',
  '🔧': 'wrench',
  '⚙️': 'cog',
  '⚙': 'cog',
  '🚽': 'bath',
  '📎': 'hexagon',
  '📦': 'package',
  '🛠️': 'wrench',
  '💡': 'lightbulb',
  '🔌': 'cable',
  '🏠': 'home',
  '⭐': 'star',
};

export function normalizeCategoryIcon(value: string | undefined | null): string {
  const v = (value ?? '').trim();
  if (LEGACY_EMOJI_ICONS[v]) return LEGACY_EMOJI_ICONS[v];
  if ((CATEGORY_ICON_KEYS as readonly string[]).includes(v)) return v;
  if (REGISTRY[v]) return v;
  return 'package';
}

/** SVG иконка категории по её ключу (или легаси-эмодзи из старого бэкапа). */
export function categoryIcon(value: string | undefined | null, size = 22): string {
  return icon(normalizeCategoryIcon(value), size);
}
