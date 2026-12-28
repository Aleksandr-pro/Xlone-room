/** Оболочка приложения и навигация между экранами. */

import { Kontur } from '../store.js';
import { closeAllSheets, h } from './components.js';
import { clear } from './dom.js';
import { toast } from './toast.js';
import { authScreen } from './screens/auth.js';
import { adminScreen } from './screens/admin.js';
import { teacherScreen } from './screens/teacher.js';
import { assignmentFormScreen } from './screens/assignment-form.js';
import { studentScreen } from './screens/student.js';
import { editorScreen } from './screens/editor.js';
import { reviewScreen } from './screens/review.js';
import { profileScreen } from './screens/profile.js';

const ROLE_BY_SCREEN = {
  admin: 'admin',
  teacher: 'teacher',
  'assignment-new': 'teacher',
  'assignment-edit': 'teacher',
  student: 'student',
  editor: 'student',
  review: ['teacher', 'student'],
};

export class Application {
  /**
   * @param {{ call: (request: object) => any }} core
   * @param {Storage} storage
   */
  constructor(core, storage) {
    this.kontur = new Kontur(core, storage);
    this.storage = storage;
    this.sheets = [];
    this.root = document.getElementById('app');
    this.route = null;
    this.teacherTab = 'assignments';
    this.mapView = null;
    this.toast = toast;
  }

  start() {
    this.kontur.boot();
    this.route = this.defaultRoute();
    this.render();
    window.konturBack = () => {
      const route = this.route?.name;
      if (!this.sheets.length && ['auth', 'admin', 'student', 'teacher'].includes(route)) return false;
      if (!this.sheets.length && !route) return false;
      this.back();
      return true;
    };
    // Файл, выбранный в нативном диалоге, попадает в открытое поле вставки.
    window.konturFileText = (text) => {
      const handler = window.__konturFileTarget;
      if (typeof handler === 'function') handler(String(text || ''));
    };
  }

  defaultRoute() {
    const role = this.kontur.role;
    if (role === 'admin') return { name: 'admin' };
    if (role === 'teacher') return { name: 'teacher', tab: 'assignments' };
    if (role === 'student') return { name: 'student' };
    return { name: 'auth', mode: this.kontur.hasUsers() ? 'login' : 'welcome' };
  }

  go(route) {
    closeAllSheets(this);
    if (route.name === 'teacher') this.teacherTab = route.tab || this.teacherTab;
    this.route = route;
    this.render();
    window.scrollTo?.(0, 0);
  }

  refresh() {
    this.render();
  }

  back() {
    if (this.sheets.length) {
      const close = this.sheets.pop();
      close?.();
      return;
    }
    const route = this.route;
    if (!route) return;
    if (route.name === 'editor' || (route.name === 'review' && route.own)) {
      this.go({ name: 'student' });
    } else if (route.name === 'review') {
      this.go({ name: 'teacher', tab: 'reviews' });
    } else if (route.name === 'assignment-new' || route.name === 'assignment-edit') {
      this.go({ name: 'teacher', tab: 'assignments' });
    } else if (route.name === 'profile') {
      this.go(this.homeRoute());
    } else if (route.name === 'auth') {
      this.go({ name: 'auth', mode: 'login' });
    } else {
      this.go(this.homeRoute());
    }
  }

  homeRoute() {
    const role = this.kontur.role;
    if (role === 'admin') return { name: 'admin' };
    if (role === 'teacher') return { name: 'teacher', tab: this.teacherTab };
    if (role === 'student') return { name: 'student' };
    return { name: 'auth', mode: 'login' };
  }

  render() {
    this.mapView?.destroy();
    this.mapView = null;
    closeAllSheets(this);

    const route = this.#guarded(this.route || this.defaultRoute());
    this.route = route;
    const screen = this.#screen(route);

    this.root.className = route.name === 'editor' ? 'app app--full' : 'app';
    clear(this.root);
    this.root.append(screen);
    document.title = titleFor(route);
  }

  #guarded(route) {
    const required = ROLE_BY_SCREEN[route.name];
    if (!required) return route;
    const role = this.kontur.role;
    const allowed = Array.isArray(required) ? required.includes(role) : required === role;
    return allowed ? route : this.defaultRoute();
  }

  #screen(route) {
    switch (route.name) {
      case 'auth':
        return authScreen(this, route.mode || 'login');
      case 'admin':
        return adminScreen(this);
      case 'teacher':
        return teacherScreen(this);
      case 'assignment-new':
        return assignmentFormScreen(this, null);
      case 'assignment-edit':
        return assignmentFormScreen(this, route.id);
      case 'student':
        return studentScreen(this);
      case 'editor':
        return editorScreen(this, route.id);
      case 'review':
        return reviewScreen(this, { id: route.id, assignmentId: route.assignmentId, own: route.own });
      case 'profile':
        return profileScreen(this);
      default:
        return h('main.main', {}, h('div.empty', { text: 'Экран не найден' }));
    }
  }
}

function titleFor(route) {
  switch (route.name) {
    case 'teacher':
      return 'Контур · кабинет учителя';
    case 'student':
      return 'Контур · мои задания';
    case 'admin':
      return 'Контур · администратор';
    case 'editor':
      return 'Контур · карта';
    default:
      return 'Контур';
  }
}
