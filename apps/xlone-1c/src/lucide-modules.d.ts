// Типы для пофайловых ESM-импортов иконок Lucide (node-формат [[tag, attrs], ...]).
declare module 'lucide/dist/esm/icons/*.mjs' {
  const node: Array<[string, Record<string, string | number>]>;
  export default node;
}

