import {
  AuthError,
  getCurrentUser,
  loadData,
  plural,
  signIn,
  signOut,
  signUp,
  validateSignIn,
  validateSignUp,
} from './store.js';
import { initials, initChrome, setFlash } from './ui.js';

const FIELD_INPUTS = {
  name: 'authName',
  email: 'authEmail',
  password: 'authPassword',
  confirm: 'authConfirm',
};

const FIELD_ERRORS = {
  name: 'nameError',
  email: 'emailError',
  password: 'passwordError',
  confirm: 'confirmError',
};

let mode = 'login';
let ui = {};

const byId = (id) => document.getElementById(id);

function resolveNext() {
  const candidate = new URLSearchParams(window.location.search).get('next');
  return candidate === 'historique.html' ? 'historique.html' : 'index.html';
}

function clearErrors() {
  for (const [field, inputId] of Object.entries(FIELD_INPUTS)) {
    const input = byId(inputId);
    const error = byId(FIELD_ERRORS[field]);
    input?.removeAttribute('aria-invalid');
    if (error) {
      error.hidden = true;
      error.textContent = '';
    }
  }
  ui.formError.hidden = true;
  ui.formError.textContent = '';
}

function showFormError(message) {
  ui.formError.textContent = message;
  ui.formError.hidden = false;
}

function showErrors(errors) {
  let firstInvalid = null;
  for (const [field, message] of Object.entries(errors)) {
    const input = byId(FIELD_INPUTS[field]);
    const error = byId(FIELD_ERRORS[field]);
    if (!input || !error) continue;
    input.setAttribute('aria-invalid', 'true');
    error.textContent = message;
    error.hidden = false;
    if (!firstInvalid) firstInvalid = input;
  }
  firstInvalid?.focus();
}

function setLoading(loading) {
  ui.authSubmit.disabled = loading;
  ui.authSubmit.classList.toggle('is-loading', loading);
  ui.authSubmit.setAttribute('aria-busy', String(loading));
  ui.authSubmitLabel.textContent = loading
    ? 'Un instant…'
    : mode === 'signup'
      ? 'Créer mon espace local'
      : 'Se connecter';
}

function setMode(nextMode, { clearPasswords = true } = {}) {
  mode = nextMode === 'signup' ? 'signup' : 'login';
  const isSignup = mode === 'signup';

  for (const tab of ui.tabs) {
    const selected = tab.dataset.authTab === mode;
    tab.setAttribute('aria-selected', String(selected));
    tab.tabIndex = selected ? 0 : -1;
    if (selected) ui.authForm.setAttribute('aria-labelledby', tab.id);
  }

  ui.nameField.hidden = !isSignup;
  ui.confirmField.hidden = !isSignup;
  ui.authName.disabled = !isSignup;
  ui.authConfirm.disabled = !isSignup;
  ui.authName.required = isSignup;
  ui.authConfirm.required = isSignup;
  ui.authPassword.autocomplete = isSignup ? 'new-password' : 'current-password';

  ui.authHeading.textContent = isSignup ? 'Ouvre ton espace' : 'Ravi de te revoir';
  ui.authSubtitle.textContent = isSignup
    ? 'Un compte local, créé en quelques secondes sur cet appareil. Tes données ne partent nulle part.'
    : 'Retrouve tes sessions, tes tâches et ton rythme, directement dans ce navigateur.';

  if (clearPasswords) {
    ui.authPassword.value = '';
    ui.authConfirm.value = '';
  }
  for (const button of ui.passwordToggles) {
    button.setAttribute('aria-pressed', 'false');
    const target = byId(button.dataset.toggleFor);
    if (target) target.type = 'password';
  }
  clearErrors();
  setLoading(false);
}

function handleTabKeys(event) {
  if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
  event.preventDefault();
  const index = ui.tabs.indexOf(event.currentTarget);
  let nextIndex = index;
  if (event.key === 'ArrowRight') nextIndex = (index + 1) % ui.tabs.length;
  if (event.key === 'ArrowLeft') nextIndex = (index - 1 + ui.tabs.length) % ui.tabs.length;
  if (event.key === 'Home') nextIndex = 0;
  if (event.key === 'End') nextIndex = ui.tabs.length - 1;
  ui.tabs[nextIndex]?.focus();
  setMode(ui.tabs[nextIndex].dataset.authTab);
}

async function handleSubmit(event) {
  event.preventDefault();
  clearErrors();

  const payload = {
    name: ui.authName.value,
    email: ui.authEmail.value,
    password: ui.authPassword.value,
    confirm: ui.authConfirm.value,
  };
  const errors = mode === 'signup' ? validateSignUp(payload) : validateSignIn(payload);
  if (Object.keys(errors).length) {
    showErrors(errors);
    return;
  }

  setLoading(true);
  try {
    const user = mode === 'signup' ? await signUp(payload) : await signIn(payload);
    const first = String(user.name).trim().split(/\s+/)[0] || user.name;
    setFlash(
      mode === 'signup'
        ? `Bienvenue ${first} ! Ton espace local est prêt.`
        : `Content de te revoir, ${first}.`,
      'success',
    );
    window.location.href = resolveNext();
  } catch (error) {
    setLoading(false);
    if (error instanceof AuthError) {
      if (error.field && FIELD_ERRORS[error.field]) showErrors({ [error.field]: error.message });
      else showFormError(error.message);
    } else {
      console.error('[élan] Erreur de connexion :', error);
      showFormError('Une erreur inattendue est survenue. Réessaie dans un instant.');
    }
  }
}

function renderSignedIn(user) {
  ui.authCard.hidden = true;
  ui.signedInCard.hidden = false;

  const data = loadData();
  const sessions = data.sessions.length;
  const openTasks = data.tasks.filter((task) => !task.done).length;

  ui.signedInAvatar.textContent = initials(user.name);
  ui.signedInName.textContent = user.name;
  ui.signedInEmail.textContent = user.email;
  ui.signedInStats.textContent = `${plural(sessions, 'séance enregistrée', 'séances enregistrées')} · ${plural(openTasks, 'tâche en cours', 'tâches en cours')} dans cet espace.`;

  ui.signedOutBtn.addEventListener('click', () => {
    signOut();
    setFlash('Tu es déconnecté·e. À bientôt !', 'info');
    window.location.reload();
  });
}

function bindEvents() {
  for (const tab of ui.tabs) {
    tab.addEventListener('click', () => setMode(tab.dataset.authTab));
    tab.addEventListener('keydown', handleTabKeys);
  }

  for (const [field, inputId] of Object.entries(FIELD_INPUTS)) {
    const input = byId(inputId);
    input?.addEventListener('input', () => {
      if (input.getAttribute('aria-invalid') !== 'true') return;
      input.removeAttribute('aria-invalid');
      const error = byId(FIELD_ERRORS[field]);
      if (error) {
        error.hidden = true;
        error.textContent = '';
      }
    });
  }

  for (const button of ui.passwordToggles) {
    button.addEventListener('click', () => {
      const target = byId(button.dataset.toggleFor);
      if (!target) return;
      const show = button.getAttribute('aria-pressed') !== 'true';
      button.setAttribute('aria-pressed', String(show));
      target.type = show ? 'text' : 'password';
      target.focus({ preventScroll: true });
    });
  }

  ui.authForm.addEventListener('submit', handleSubmit);
}

function init() {
  ui = {
    authCard: byId('authCard'),
    signedInCard: byId('signedInCard'),
    authForm: byId('authForm'),
    tabs: [...document.querySelectorAll('[data-auth-tab]')],
    authHeading: byId('authHeading'),
    authSubtitle: byId('authSubtitle'),
    nameField: byId('nameField'),
    confirmField: byId('confirmField'),
    authName: byId('authName'),
    authEmail: byId('authEmail'),
    authPassword: byId('authPassword'),
    authConfirm: byId('authConfirm'),
    passwordToggles: [...document.querySelectorAll('[data-toggle-for]')],
    authSubmit: byId('authSubmit'),
    authSubmitLabel: byId('authSubmitLabel'),
    formError: byId('formError'),
    signedInAvatar: byId('signedInAvatar'),
    signedInName: byId('signedInName'),
    signedInEmail: byId('signedInEmail'),
    signedInStats: byId('signedInStats'),
    signedOutBtn: byId('signedOutBtn'),
  };

  initChrome();

  const user = getCurrentUser();
  if (user) {
    renderSignedIn(user);
    return;
  }

  bindEvents();
  setMode('login');
}

init();
