/**
 * Состояние приложения: сохранение на устройстве, сессия и вызовы ядра.
 * Вся бизнес-логика — в Rust. Здесь только обёртка и хранение.
 */

const STATE_KEY = 'kontur.state.v1';
const SESSION_KEY = 'kontur.session.v1';

export class KonturError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'KonturError';
    this.code = code;
  }
}

export class Kontur {
  /**
   * @param {{ call: (request: object) => any }} core
   * @param {Storage} storage
   */
  constructor(core, storage) {
    this.core = core;
    this.storage = storage;
    this.state = null;
    this.session = null;
    this.maps = {};
    this.catalogs = {};
    this.mapTitles = [];
    this.designations = [];
    this.palette = [];
    this.shapes = [];
    this.school = '';
    this.version = '';
    this.initialized = false;
  }

  /** Загружает сохранённые данные и возвращает ответ ядра. */
  boot() {
    const saved = this.#readJson(STATE_KEY);
    const sessionUserId = this.storage.getItem(SESSION_KEY) || null;
    const response = this.core.call({
      cmd: 'boot',
      state: saved,
      sessionUserId,
    });
    if (!response.ok) throw new KonturError(response.error, response.message);
    this.state = response.state;
    this.session = response.session;
    this.maps = response.maps;
    this.catalogs = response.catalogs;
    this.mapTitles = response.mapTitles || [];
    this.designations = response.designations || [];
    this.palette = response.palette || [];
    this.shapes = response.shapes || [];
    this.school = response.school || '';
    this.version = response.version || '';
    this.initialized = Boolean(response.initialized);
    if (!this.session) this.storage.removeItem(SESSION_KEY);
    return response;
  }

  /**
   * Отправляет команду в ядро.
   * @param {string} cmd
   * @param {object} [args]
   */
  call(cmd, args = {}) {
    const response = this.core.call({ cmd, now: new Date().toISOString(), ...args });
    if (!response.ok) {
      throw new KonturError(response.error || 'ERROR', response.message || 'Не удалось выполнить действие');
    }
    if (response.state) this.#saveState(response.state);
    if (Object.hasOwn(response, 'session')) this.#saveSession(response.session);
    if (typeof response.school === 'string') this.school = response.school;
    if (typeof response.initialized === 'boolean') this.initialized = response.initialized;
    return response.data;
  }

  #saveState(state) {
    this.state = state;
    this.storage.setItem(STATE_KEY, JSON.stringify(state));
  }

  #saveSession(session) {
    this.session = session || null;
    if (this.session?.userId) {
      this.storage.setItem(SESSION_KEY, this.session.userId);
    } else {
      this.storage.removeItem(SESSION_KEY);
    }
  }

  #readJson(key) {
    const raw = this.storage.getItem(key);
    if (!raw) return null;
    try {
      return JSON.parse(raw);
    } catch {
      this.storage.removeItem(key);
      return null;
    }
  }

  /** Обозначение по коду — из каталога ядра. */
  designation(code) {
    for (const group of this.designations) {
      const found = (group.items || []).find((item) => item.code === code);
      if (found) return found;
    }
    return null;
  }

  /** Все обозначения плоским списком. */
  get allDesignations() {
    return this.designations.flatMap((group) => group.items || []);
  }

  get role() {
    return this.session?.role || null;
  }

  get me() {
    return this.session || null;
  }

  hasUsers() {
    return (this.state?.users?.length || 0) > 0;
  }

  /** Сброс данных приложения (для тестов и «Начать заново»). */
  reset() {
    this.storage.removeItem(STATE_KEY);
    this.storage.removeItem(SESSION_KEY);
    this.state = null;
    this.session = null;
  }
}
