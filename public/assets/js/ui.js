import { getCurrentUser, signOut } from './store.js';

const FLASH_KEY = 'elan.flash.v1';

const ICONS = {
  user: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="8" r="3.6"/><path d="M4.8 20a7.2 7.2 0 0 1 14.4 0"/></svg>',
  chevron: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>',
  arrow: '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg>',
  chart: '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 19h16M7 15v-4M12 15V7M17 15v-6"/></svg>',
  logout: '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 5H6.5A1.5 1.5 0 0 0 5 6.5v11A1.5 1.5 0 0 0 6.5 19H10"/><path d="M14 8l4 4-4 4M18 12H9"/></svg>',
};

export function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export function initials(name) {
  const words = String(name ?? '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (!words.length) return '?';
  return words
    .slice(0, 2)
    .map((word) => Array.from(word)[0] ?? '')
    .join('')
    .toUpperCase();
}

/* ------------------------------------------------------------------ */
/* Notifications éphémères                                             */
/* ------------------------------------------------------------------ */

function toastRegion() {
  let region = document.getElementById('toastRegion');
  if (!region) {
    region = document.createElement('div');
    region.id = 'toastRegion';
    region.className = 'toast-region';
    region.setAttribute('role', 'status');
    region.setAttribute('aria-live', 'polite');
    region.setAttribute('aria-atomic', 'false');
    document.body.appendChild(region);
  }
  return region;
}

function dismissToast(node) {
  if (!node || node.dataset.leaving === 'true') return;
  node.dataset.leaving = 'true';
  node.classList.add('is-leaving');
  window.setTimeout(() => node.remove(), 240);
}

export function showToast(message, options = {}) {
  const { tone = 'info', actionLabel = '', onAction = null, duration = actionLabel ? 7000 : 4600 } = options;
  const region = toastRegion();

  while (region.children.length >= 3) region.firstElementChild.remove();

  const toast = document.createElement('div');
  toast.className = 'toast';
  toast.dataset.tone = tone;
  if (tone === 'error') toast.setAttribute('role', 'alert');

  const text = document.createElement('span');
  text.className = 'toast-text';
  text.textContent = message;
  toast.appendChild(text);

  if (actionLabel && typeof onAction === 'function') {
    const action = document.createElement('button');
    action.type = 'button';
    action.textContent = actionLabel;
    action.addEventListener('click', () => {
      onAction();
      dismissToast(toast);
    });
    toast.appendChild(action);
  }

  region.appendChild(toast);
  window.setTimeout(() => dismissToast(toast), duration);
  return toast;
}

export function setFlash(message, tone = 'success') {
  try {
    window.sessionStorage.setItem(FLASH_KEY, JSON.stringify({ message, tone }));
  } catch {
    /* sessionStorage peut être indisponible : le message est simplement ignoré. */
  }
}

export function consumeFlash() {
  try {
    const raw = window.sessionStorage.getItem(FLASH_KEY);
    if (!raw) return;
    window.sessionStorage.removeItem(FLASH_KEY);
    const payload = JSON.parse(raw);
    if (payload?.message) showToast(String(payload.message), { tone: payload.tone || 'success' });
  } catch {
    /* rien à afficher */
  }
}

/* ------------------------------------------------------------------ */
/* Dialogues natifs                                                    */
/* ------------------------------------------------------------------ */

export function openDialog(id) {
  const dialog = document.getElementById(id);
  if (!(dialog instanceof HTMLDialogElement)) return null;
  if (!dialog.open) dialog.showModal();
  return dialog;
}

export function closeDialog(dialog) {
  if (dialog instanceof HTMLDialogElement && dialog.open) dialog.close();
}

function initDialogs() {
  document.addEventListener('click', (event) => {
    const target = event.target instanceof Element ? event.target : null;
    if (!target) return;

    const opener = target.closest('[data-open-dialog]');
    if (opener) {
      openDialog(opener.getAttribute('data-open-dialog'));
      return;
    }

    const closer = target.closest('[data-close-dialog]');
    if (closer) {
      const dialog = closer.closest('dialog');
      closeDialog(dialog);
    }
  });

  for (const dialog of document.querySelectorAll('dialog.modal')) {
    dialog.addEventListener('click', (event) => {
      if (event.target === dialog) closeDialog(dialog);
    });
  }
}

/* ------------------------------------------------------------------ */
/* Navigation & compte                                                 */
/* ------------------------------------------------------------------ */

function initAccount() {
  const slot = document.getElementById('accountSlot');
  if (!slot) return;

  const user = getCurrentUser();
  if (!user) {
    slot.innerHTML = `
      <a class="btn btn-ghost btn-sm account-login" href="auth.html" aria-label="Se connecter">
        ${ICONS.user}
        <span class="login-label">Se connecter</span>
      </a>`;
    return;
  }

  const first = String(user.name).trim().split(/\s+/)[0] || user.name;
  slot.innerHTML = `
    <div class="account-menu">
      <button class="account-trigger" type="button" aria-expanded="false" aria-haspopup="menu" aria-controls="accountPopover" aria-label="Menu du compte de ${escapeHtml(user.name)}">
        <span class="avatar" aria-hidden="true">${escapeHtml(initials(user.name))}</span>
        <span class="account-name">${escapeHtml(first)}</span>
        ${ICONS.chevron}
      </button>
      <div class="account-popover" id="accountPopover" role="menu" aria-label="Compte local" hidden>
        <div class="account-popover-head">
          <span class="avatar avatar--lg" aria-hidden="true">${escapeHtml(initials(user.name))}</span>
          <div class="account-identity">
            <strong>${escapeHtml(user.name)}</strong>
            <span>${escapeHtml(user.email)}</span>
          </div>
        </div>
        <a class="menu-item" role="menuitem" href="auth.html">${ICONS.user}<span>Mon compte</span></a>
        <a class="menu-item" role="menuitem" href="historique.html">${ICONS.chart}<span>Mon historique</span></a>
        <button class="menu-item menu-item--danger" role="menuitem" type="button" data-logout>${ICONS.logout}<span>Se déconnecter</span></button>
      </div>
    </div>`;

  const trigger = slot.querySelector('.account-trigger');
  const menu = slot.querySelector('.account-popover');
  if (!trigger || !menu) return;

  const setOpen = (open) => {
    trigger.setAttribute('aria-expanded', String(open));
    menu.hidden = !open;
  };

  trigger.addEventListener('click', (event) => {
    event.stopPropagation();
    setOpen(menu.hidden);
  });

  trigger.addEventListener('keydown', (event) => {
    if (event.key === 'ArrowDown' && menu.hidden) {
      event.preventDefault();
      setOpen(true);
      menu.querySelector('[role="menuitem"]')?.focus();
    }
  });

  menu.addEventListener('keydown', (event) => {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    event.preventDefault();
    const items = [...menu.querySelectorAll('[role="menuitem"]')];
    const index = items.indexOf(document.activeElement);
    const next = event.key === 'ArrowDown' ? (index + 1) % items.length : (index - 1 + items.length) % items.length;
    items[next]?.focus();
  });

  document.addEventListener('click', (event) => {
    if (!menu.hidden && event.target instanceof Node && !slot.contains(event.target)) setOpen(false);
  });

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !menu.hidden) {
      setOpen(false);
      trigger.focus();
    }
  });

  menu.querySelector('[data-logout]')?.addEventListener('click', () => {
    signOut();
    setFlash('Tu es déconnecté·e. Tes données restent dans ce navigateur.', 'info');
    window.location.reload();
  });
}

export function initChrome() {
  initDialogs();
  initAccount();
  consumeFlash();
}
