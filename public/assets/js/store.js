const NS = 'elan';
const KEYS = {
  accounts: `${NS}.accounts.v1`,
  session: `${NS}.session.v1`,
  data: (owner) => `${NS}.data.${owner}.v1`,
};

export const MODE_META = Object.freeze({
  focus: {
    label: 'Concentration',
    kicker: 'Session de concentration',
    hint: 'une seule chose à la fois',
  },
  short: {
    label: 'Pause courte',
    kicker: 'Pause courte',
    hint: 'respire, étire-toi, bois un verre d’eau',
  },
  long: {
    label: 'Pause longue',
    kicker: 'Pause longue',
    hint: 'déconnecte vraiment quelques minutes',
  },
});

export const DEFAULT_SETTINGS = Object.freeze({
  focus: 25,
  short: 5,
  long: 15,
  longEvery: 4,
  dailyGoal: 8,
  autoStartBreaks: false,
  autoStartFocus: false,
  soundAlert: true,
  notifications: false,
});

export const LIMITS = Object.freeze({
  focus: { min: 1, max: 90 },
  short: { min: 1, max: 60 },
  long: { min: 1, max: 90 },
  longEvery: { min: 2, max: 8 },
  dailyGoal: { min: 1, max: 16 },
});

export class AuthError extends Error {
  constructor(message, field = null) {
    super(message);
    this.name = 'AuthError';
    this.field = field;
  }
}

/* ------------------------------------------------------------------ */
/* Stockage résilient (localStorage, avec repli mémoire)               */
/* ------------------------------------------------------------------ */

const memory = new Map();

function readRaw(key) {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return memory.has(key) ? memory.get(key) : null;
  }
}

function writeRaw(key, value) {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    memory.set(key, value);
  }
}

function removeRaw(key) {
  try {
    window.localStorage.removeItem(key);
  } catch {
    memory.delete(key);
  }
}

function readJSON(key, fallback) {
  const raw = readRaw(key);
  if (!raw) return fallback;
  try {
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

/* ------------------------------------------------------------------ */
/* Utilitaires                                                         */
/* ------------------------------------------------------------------ */

function clampInt(value, min, max, fallback) {
  const number = Number(value);
  if (!Number.isFinite(number)) return fallback;
  return Math.min(max, Math.max(min, Math.round(number)));
}

export function uid(prefix = 'id') {
  const random =
    globalThis.crypto?.getRandomValues
      ? Array.from(globalThis.crypto.getRandomValues(new Uint8Array(6)), (b) => b.toString(16).padStart(2, '0')).join('')
      : Math.random().toString(36).slice(2, 10);
  return `${prefix}_${Date.now().toString(36)}_${random}`;
}

export function durationForMode(settings, mode) {
  const safeMode = mode in MODE_META ? mode : 'focus';
  const defaultMinutes = DEFAULT_SETTINGS[safeMode];
  const limits = LIMITS[safeMode];
  const minutes = clampInt(settings?.[safeMode], limits.min, limits.max, defaultMinutes);
  return minutes * 60;
}

/* ------------------------------------------------------------------ */
/* Dates & formats (locale française, sans dépendance)                 */
/* ------------------------------------------------------------------ */

export function startOfDay(value = new Date()) {
  const date = value instanceof Date ? value : new Date(value);
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

export function addDays(value, days) {
  const date = value instanceof Date ? new Date(value) : new Date(value);
  date.setDate(date.getDate() + days);
  return date;
}

export function startOfWeek(value = new Date()) {
  const date = startOfDay(value);
  const offset = (date.getDay() + 6) % 7;
  return addDays(date, -offset);
}

export function dateKey(value = new Date()) {
  const date = value instanceof Date ? value : new Date(value);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

export function parseDateKey(key) {
  const [year, month, day] = String(key).split('-').map(Number);
  return new Date(year, (month || 1) - 1, day || 1);
}

export function formatClock(totalSeconds) {
  const safe = Math.max(0, Math.round(Number(totalSeconds) || 0));
  const minutes = Math.floor(safe / 60);
  const seconds = safe % 60;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

export function formatDuration(totalMinutes) {
  const minutes = Math.max(0, Math.round(Number(totalMinutes) || 0));
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest ? `${hours} h ${String(rest).padStart(2, '0')}` : `${hours} h`;
}

export function formatTime(timestamp) {
  return new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit' }).format(new Date(timestamp));
}

export function capitalize(text) {
  const value = String(text ?? '');
  return value.charAt(0).toUpperCase() + value.slice(1);
}

export function plural(count, singular, pluralForm = `${singular}s`) {
  return `${count} ${count > 1 ? pluralForm : singular}`;
}

/* ------------------------------------------------------------------ */
/* Données de l'espace courant                                         */
/* ------------------------------------------------------------------ */

function defaultData() {
  return {
    version: 1,
    settings: { ...DEFAULT_SETTINGS },
    ambient: { volume: 0.5, active: { rain: false, wind: false, waves: false } },
    tasks: [],
    sessions: [],
    timer: {
      mode: 'focus',
      remainingSec: 25 * 60,
      totalSec: 25 * 60,
      status: 'idle',
      endsAt: null,
      runStartedAt: null,
      sessionStartedAt: null,
      cycleStep: 0,
      selectedTaskId: null,
    },
  };
}

function normalizeSettings(raw = {}) {
  const settings = { ...DEFAULT_SETTINGS, ...(raw && typeof raw === 'object' ? raw : {}) };
  for (const [key, limits] of Object.entries(LIMITS)) {
    settings[key] = clampInt(settings[key], limits.min, limits.max, DEFAULT_SETTINGS[key]);
  }
  for (const key of ['autoStartBreaks', 'autoStartFocus', 'soundAlert', 'notifications']) {
    settings[key] = Boolean(settings[key]);
  }
  return settings;
}

function normalizeData(raw) {
  const base = defaultData();
  if (!raw || typeof raw !== 'object') return base;

  const settings = normalizeSettings(raw.settings);

  const ambientRaw = raw.ambient && typeof raw.ambient === 'object' ? raw.ambient : {};
  const ambient = {
    volume: Math.min(1, Math.max(0, Number(ambientRaw.volume ?? base.ambient.volume) || 0)),
    active: {
      rain: Boolean(ambientRaw.active?.rain),
      wind: Boolean(ambientRaw.active?.wind),
      waves: Boolean(ambientRaw.active?.waves),
    },
  };

  const tasks = (Array.isArray(raw.tasks) ? raw.tasks : [])
    .filter((task) => task && typeof task === 'object' && typeof task.id === 'string' && typeof task.title === 'string')
    .map((task) => ({
      id: task.id,
      title: task.title.slice(0, 80),
      done: Boolean(task.done),
      createdAt: Number(task.createdAt) || Date.now(),
      completedAt: task.done ? Number(task.completedAt) || Date.now() : null,
    }));

  const sessions = (Array.isArray(raw.sessions) ? raw.sessions : [])
    .filter(
      (session) =>
        session &&
        typeof session === 'object' &&
        typeof session.id === 'string' &&
        Number.isFinite(Number(session.completedAt)) &&
        Number(session.durationMin) > 0,
    )
    .map((session) => ({
      id: session.id,
      mode: 'focus',
      startedAt: Number(session.startedAt) || Number(session.completedAt),
      completedAt: Number(session.completedAt),
      durationMin: Math.max(1, Math.round(Number(session.durationMin))),
      taskId: typeof session.taskId === 'string' ? session.taskId : null,
      taskName: typeof session.taskName === 'string' && session.taskName.trim() ? session.taskName.slice(0, 80) : null,
    }))
    .sort((a, b) => b.completedAt - a.completedAt);

  const timerRaw = raw.timer && typeof raw.timer === 'object' ? raw.timer : {};
  const mode = timerRaw.mode in MODE_META ? timerRaw.mode : 'focus';
  let status = ['idle', 'running', 'paused'].includes(timerRaw.status) ? timerRaw.status : 'idle';
  const defaultSeconds = durationForMode(settings, mode);
  const cycleStep = clampInt(timerRaw.cycleStep, 0, Math.max(0, settings.longEvery - 1), 0);

  let totalSec = clampInt(timerRaw.totalSec, 1, 24 * 3600, defaultSeconds);
  let remainingSec = clampInt(timerRaw.remainingSec, 0, 24 * 3600, defaultSeconds);
  let endsAt = Number(timerRaw.endsAt);
  let sessionStartedAt = Number(timerRaw.sessionStartedAt);
  let runStartedAt = Number(timerRaw.runStartedAt);

  if (status === 'running' && !Number.isFinite(endsAt)) status = 'idle';
  if (status === 'idle') {
    totalSec = defaultSeconds;
    remainingSec = defaultSeconds;
    endsAt = null;
    sessionStartedAt = null;
    runStartedAt = null;
  } else if (status === 'paused') {
    endsAt = null;
    remainingSec = Math.min(totalSec, Math.max(1, remainingSec));
  } else {
    sessionStartedAt = Number.isFinite(sessionStartedAt) ? sessionStartedAt : endsAt - totalSec * 1000;
    runStartedAt = Number.isFinite(runStartedAt) ? runStartedAt : sessionStartedAt;
  }

  const selectedTaskId =
    typeof timerRaw.selectedTaskId === 'string' && tasks.some((task) => task.id === timerRaw.selectedTaskId && !task.done)
      ? timerRaw.selectedTaskId
      : null;

  return {
    version: 1,
    settings,
    ambient,
    tasks,
    sessions,
    timer: { mode, remainingSec, totalSec, status, endsAt, runStartedAt, sessionStartedAt, cycleStep, selectedTaskId },
  };
}

/* ------------------------------------------------------------------ */
/* Comptes locaux & session                                            */
/* ------------------------------------------------------------------ */

export function getAccounts() {
  const accounts = readJSON(KEYS.accounts, []);
  return Array.isArray(accounts) ? accounts.filter((account) => account && typeof account.id === 'string') : [];
}

export function getCurrentUser() {
  const session = readJSON(KEYS.session, null);
  if (!session || typeof session.userId !== 'string') return null;
  const account = getAccounts().find((item) => item.id === session.userId);
  return account ? publicUser(account) : null;
}

function publicUser(account) {
  return { id: account.id, name: account.name, email: account.email, createdAt: account.createdAt };
}

export function getOwnerId() {
  return getCurrentUser()?.id ?? 'guest';
}

export function loadData() {
  return normalizeData(readJSON(KEYS.data(getOwnerId()), null));
}

export function saveData(data) {
  writeRaw(KEYS.data(getOwnerId()), JSON.stringify(data));
}

export function updateData(mutator) {
  const data = loadData();
  const result = mutator(data);
  saveData(data);
  return result ?? data;
}

export function resetCurrentData() {
  removeRaw(KEYS.data(getOwnerId()));
  return loadData();
}

/* ------------------------------------------------------------------ */
/* Authentification locale (PBKDF2 via Web Crypto)                     */
/* ------------------------------------------------------------------ */

function bytesToHex(bytes) {
  return Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

function randomSalt() {
  if (globalThis.crypto?.getRandomValues) {
    return bytesToHex(globalThis.crypto.getRandomValues(new Uint8Array(16)));
  }
  return `${Date.now().toString(16)}${Math.random().toString(16).slice(2)}`.padEnd(32, '0').slice(0, 32);
}

function fallbackHash(input) {
  let a = 0x811c9dc5;
  let b = 0x9e3779b9;
  for (let index = 0; index < input.length; index += 1) {
    const code = input.charCodeAt(index);
    a = Math.imul(a ^ code, 0x01000193);
    b = Math.imul(b ^ code, 0x85ebca6b);
  }
  a = (a ^ (a >>> 16)) >>> 0;
  b = (b ^ (b >>> 13)) >>> 0;
  return `${a.toString(16).padStart(8, '0')}${b.toString(16).padStart(8, '0')}`;
}

function pbkdf2Available() {
  return Boolean(globalThis.crypto?.subtle && globalThis.TextEncoder);
}

async function hashPassword(password, salt, scheme = 'pbkdf2') {
  if (scheme === 'pbkdf2-local') {
    const encoder = new TextEncoder();
    const key = await globalThis.crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, ['deriveBits']);
    const bits = await globalThis.crypto.subtle.deriveBits(
      { name: 'PBKDF2', salt: encoder.encode(salt), iterations: 150000, hash: 'SHA-256' },
      key,
      256,
    );
    return `pbkdf2$${bytesToHex(bits)}`;
  }
  return `local$${fallbackHash(`${salt}:${password}:${salt}`)}`;
}

function normalizeEmail(email) {
  return String(email ?? '').trim().toLowerCase();
}

function validEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email);
}

export function validateSignUp({ name, email, password, confirm }) {
  const errors = {};
  const cleanName = String(name ?? '').trim();
  const cleanEmail = normalizeEmail(email);
  if (cleanName.length < 2) errors.name = 'Indique ton prénom ou un pseudo (2 caractères minimum).';
  else if (cleanName.length > 40) errors.name = '40 caractères maximum.';
  if (!cleanEmail) errors.email = 'Renseigne ton adresse e-mail.';
  else if (!validEmail(cleanEmail)) errors.email = 'Cette adresse e-mail ne semble pas valide.';
  if (String(password ?? '').length < 8) errors.password = 'Choisis un mot de passe de 8 caractères minimum.';
  else if (String(password ?? '').length > 128) errors.password = '128 caractères maximum.';
  if (String(confirm ?? '') !== String(password ?? '')) errors.confirm = 'Les deux mots de passe ne correspondent pas.';
  return errors;
}

export function validateSignIn({ email, password }) {
  const errors = {};
  const cleanEmail = normalizeEmail(email);
  if (!cleanEmail) errors.email = 'Renseigne ton adresse e-mail.';
  else if (!validEmail(cleanEmail)) errors.email = 'Cette adresse e-mail ne semble pas valide.';
  if (!String(password ?? '')) errors.password = 'Renseigne ton mot de passe.';
  return errors;
}

export async function signUp({ name, email, password, confirm }) {
  const errors = validateSignUp({ name, email, password, confirm });
  if (Object.keys(errors).length) throw new AuthError(Object.values(errors)[0], Object.keys(errors)[0]);

  const cleanName = String(name).trim().replace(/\s+/g, ' ');
  const cleanEmail = normalizeEmail(email);
  const accounts = getAccounts();
  if (accounts.some((account) => account.email === cleanEmail)) {
    throw new AuthError('Un compte local utilise déjà cette adresse e-mail.', 'email');
  }

  const salt = randomSalt();
  const scheme = pbkdf2Available() ? 'pbkdf2-local' : 'local';
  const hash = await hashPassword(password, salt, scheme);
  const account = {
    id: uid('usr'),
    name: cleanName,
    email: cleanEmail,
    salt,
    hash,
    createdAt: Date.now(),
  };

  const guestData = readRaw(KEYS.data('guest'));
  if (guestData && !readRaw(KEYS.data(account.id))) {
    writeRaw(KEYS.data(account.id), guestData);
    removeRaw(KEYS.data('guest'));
  }

  accounts.push(account);
  writeRaw(KEYS.accounts, JSON.stringify(accounts));
  writeRaw(KEYS.session, JSON.stringify({ userId: account.id, signedInAt: Date.now() }));
  return publicUser(account);
}

export async function signIn({ email, password }) {
  const errors = validateSignIn({ email, password });
  if (Object.keys(errors).length) throw new AuthError(Object.values(errors)[0], Object.keys(errors)[0]);

  const cleanEmail = normalizeEmail(email);
  const account = getAccounts().find((item) => item.email === cleanEmail);
  if (!account) throw new AuthError('Aucun compte local ne correspond à cette adresse e-mail.', 'email');

  const scheme = String(account.hash ?? '').startsWith('pbkdf2$') ? 'pbkdf2-local' : 'local';
  if (scheme === 'pbkdf2-local' && !pbkdf2Available()) {
    throw new AuthError('La vérification sécurisée est indisponible dans ce contexte. Ouvre le site en HTTPS ou sur localhost.', null);
  }
  const candidate = await hashPassword(password, account.salt, scheme);
  if (candidate !== account.hash) {
    throw new AuthError('Mot de passe incorrect. Vérifie ta saisie.', 'password');
  }

  writeRaw(KEYS.session, JSON.stringify({ userId: account.id, signedInAt: Date.now() }));
  return publicUser(account);
}

export function signOut() {
  removeRaw(KEYS.session);
}

export { validEmail };
