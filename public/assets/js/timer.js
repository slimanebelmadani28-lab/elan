import {
  DEFAULT_SETTINGS,
  LIMITS,
  MODE_META,
  addDays,
  capitalize,
  dateKey,
  durationForMode,
  formatClock,
  formatDuration,
  getCurrentUser,
  loadData,
  plural,
  resetCurrentData,
  saveData,
  startOfDay,
  startOfWeek,
  uid,
} from './store.js';
import { closeDialog, escapeHtml, initChrome, openDialog, showToast } from './ui.js';
import { ambientSupported, initAmbient, playChime, setAmbientSound, setAmbientVolume } from './audio.js';

const RING_RADIUS = 146;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;
const WEEK_INITIALS = ['L', 'M', 'M', 'J', 'V', 'S', 'D'];
const WEEK_NAMES = ['lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi', 'dimanche'];

let data = loadData();
let ticker = null;
let ui = {};

const byId = (id) => document.getElementById(id);

function prefersReducedMotion() {
  return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
}

/* ------------------------------------------------------------------ */
/* Initialisation                                                      */
/* ------------------------------------------------------------------ */

function init() {
  ui = {
    timerCard: byId('timerCard'),
    modeButtons: [...document.querySelectorAll('[data-mode-btn]')],
    timerKicker: byId('timerModeLabel'),
    timerStatus: byId('timerStatus'),
    timerDisplay: byId('timerDisplay'),
    timerHint: byId('timerHint'),
    dialProgress: byId('dialProgress'),
    toggleBtn: byId('toggleBtn'),
    toggleLabel: byId('toggleLabel'),
    resetBtn: byId('resetBtn'),
    skipBtn: byId('skipBtn'),
    activeTaskChip: byId('activeTaskChip'),
    activeTaskTitle: byId('activeTaskTitle'),
    goalPanel: byId('goalPanel'),
    goalRing: byId('goalRing'),
    goalPercent: byId('goalPercent'),
    goalCount: byId('goalCount'),
    goalTarget: byId('goalTarget'),
    goalSegments: byId('goalSegments'),
    goalMessage: byId('goalMessage'),
    taskForm: byId('taskForm'),
    taskInput: byId('taskInput'),
    taskError: byId('taskError'),
    taskList: byId('taskList'),
    taskEmpty: byId('taskEmpty'),
    taskCount: byId('taskCount'),
    weekSummary: byId('weekSummary'),
    miniWeek: byId('miniWeek'),
    todayLabel: byId('todayLabel'),
    greetingSlot: byId('greetingSlot'),
    settingsDialog: byId('settingsDialog'),
    settingsForm: byId('settingsForm'),
    settingsError: byId('settingsError'),
    settingsSubmit: byId('settingsSubmit'),
    defaultSettingsBtn: byId('defaultSettingsBtn'),
    exportDataBtn: byId('exportDataBtn'),
    resetDataBtn: byId('resetDataBtn'),
    setFocus: byId('setFocus'),
    setShort: byId('setShort'),
    setLong: byId('setLong'),
    setLongEvery: byId('setLongEvery'),
    setDailyGoal: byId('setDailyGoal'),
    setAutoBreaks: byId('setAutoBreaks'),
    setAutoFocus: byId('setAutoFocus'),
    setSound: byId('setSound'),
    setNotifications: byId('setNotifications'),
    notificationsNote: byId('notificationsNote'),
    soundSwitches: Object.fromEntries(
      [...document.querySelectorAll('[data-sound-toggle]')].map((button) => [button.dataset.soundToggle, button]),
    ),
    ambientVolume: byId('ambientVolume'),
    volumeValue: byId('volumeValue'),
    ambientUnsupported: byId('ambientUnsupported'),
  };

  try {
    initChrome();
  } catch (error) {
    console.error('[élan] Erreur de navigation :', error);
  }

  initAmbient(data.ambient);
  setupAmbient();
  bindEvents();

  const timer = data.timer;
  if (timer.status === 'running' && timer.endsAt <= Date.now()) {
    finishCurrent(Date.now());
  } else {
    if (timer.status === 'running') ensureTicker();
    renderAll();
  }

  handleQueryParams();
}

function handleQueryParams() {
  const params = new URLSearchParams(window.location.search);
  if (params.get('reglages') === '1') {
    openSettings();
    params.delete('reglages');
    const query = params.toString();
    window.history.replaceState({}, '', `${window.location.pathname}${query ? `?${query}` : ''}${window.location.hash}`);
  }
}

/* ------------------------------------------------------------------ */
/* Minuteur : état & actions                                           */
/* ------------------------------------------------------------------ */

function ensureTicker() {
  if (ticker === null) ticker = window.setInterval(tick, 250);
}

function stopTicker() {
  if (ticker !== null) {
    window.clearInterval(ticker);
    ticker = null;
  }
}

function tick() {
  if (data.timer.status !== 'running') {
    stopTicker();
    return;
  }
  const now = Date.now();
  if (data.timer.endsAt <= now) {
    finishCurrent(now);
    return;
  }
  renderTimerDisplay();
}

function toggleTimer() {
  if (data.timer.status === 'running') pauseTimer();
  else startOrResumeTimer();
}

function startOrResumeTimer() {
  const now = Date.now();
  const timer = data.timer;
  if (timer.status === 'idle') {
    timer.totalSec = durationForMode(data.settings, timer.mode);
    timer.remainingSec = timer.totalSec;
    timer.runStartedAt = now;
    timer.sessionStartedAt = now;
  }
  if (!Number.isFinite(timer.remainingSec) || timer.remainingSec <= 0) timer.remainingSec = timer.totalSec;
  timer.status = 'running';
  timer.endsAt = now + timer.remainingSec * 1000;
  saveData(data);
  ensureTicker();
  renderAll();
}

function pauseTimer() {
  const now = Date.now();
  const timer = data.timer;
  if (timer.status !== 'running') return;
  const remainingMs = timer.endsAt - now;
  if (remainingMs <= 0) {
    finishCurrent(now);
    return;
  }
  timer.remainingSec = Math.max(1, Math.ceil(remainingMs / 1000));
  timer.status = 'paused';
  timer.endsAt = null;
  stopTicker();
  saveData(data);
  renderAll();
}

function resetTimer() {
  const timer = data.timer;
  timer.status = 'idle';
  timer.endsAt = null;
  timer.runStartedAt = null;
  timer.sessionStartedAt = null;
  timer.totalSec = durationForMode(data.settings, timer.mode);
  timer.remainingSec = timer.totalSec;
  stopTicker();
  saveData(data);
  renderAll();
}

function nextModeAfter(mode, cycleStep) {
  if (mode === 'focus') {
    const count = cycleStep + 1;
    if (count >= data.settings.longEvery) return { mode: 'long', cycleStep: 0 };
    return { mode: 'short', cycleStep: count };
  }
  if (mode === 'long') return { mode: 'focus', cycleStep: 0 };
  return { mode: 'focus', cycleStep };
}

function skipTimer() {
  const timer = data.timer;
  const next = nextModeAfter(timer.mode, timer.cycleStep);
  timer.mode = next.mode;
  timer.cycleStep = next.cycleStep;
  timer.status = 'idle';
  timer.endsAt = null;
  timer.runStartedAt = null;
  timer.sessionStartedAt = null;
  timer.totalSec = durationForMode(data.settings, timer.mode);
  timer.remainingSec = timer.totalSec;
  stopTicker();
  saveData(data);
  renderAll();
  showToast(`Session passée. Direction : ${MODE_META[next.mode].label.toLowerCase()}.`, { duration: 2800 });
}

function setTimerMode(mode) {
  if (!(mode in MODE_META) || data.timer.mode === mode) return;
  const timer = data.timer;
  timer.mode = mode;
  timer.status = 'idle';
  timer.endsAt = null;
  timer.runStartedAt = null;
  timer.sessionStartedAt = null;
  if (mode === 'long') timer.cycleStep = 0;
  timer.totalSec = durationForMode(data.settings, mode);
  timer.remainingSec = timer.totalSec;
  stopTicker();
  saveData(data);
  renderAll();
}

function finishCurrent(now = Date.now()) {
  const timer = data.timer;
  if (timer.status !== 'running') return;

  const finishedMode = timer.mode;
  const scheduledEnd = Number.isFinite(timer.endsAt) ? timer.endsAt : now;
  const completedAt = scheduledEnd <= now ? scheduledEnd : now;
  const plannedSec = Math.max(1, Number(timer.totalSec) || durationForMode(data.settings, finishedMode));
  const startedAt = Number.isFinite(timer.sessionStartedAt) ? timer.sessionStartedAt : completedAt - plannedSec * 1000;
  const todayBefore = countTodaySessions();
  const next = nextModeAfter(finishedMode, timer.cycleStep);
  const nextMode = next.mode;

  let loggedMinutes = 0;
  if (finishedMode === 'focus') {
    const task = data.tasks.find((item) => item.id === timer.selectedTaskId && !item.done) ?? null;
    loggedMinutes = Math.max(1, Math.round(plannedSec / 60));
    data.sessions.unshift({
      id: uid('ses'),
      mode: 'focus',
      startedAt,
      completedAt,
      durationMin: loggedMinutes,
      taskId: task?.id ?? null,
      taskName: task?.title ?? null,
    });
    data.sessions.sort((a, b) => b.completedAt - a.completedAt);
  }

  timer.mode = nextMode;
  timer.cycleStep = next.cycleStep;
  timer.status = 'idle';
  timer.endsAt = null;
  timer.runStartedAt = null;
  timer.sessionStartedAt = null;
  timer.totalSec = durationForMode(data.settings, nextMode);
  timer.remainingSec = timer.totalSec;
  if (timer.selectedTaskId && !data.tasks.some((item) => item.id === timer.selectedTaskId && !item.done)) {
    timer.selectedTaskId = null;
  }

  const autoStart = nextMode === 'focus' ? data.settings.autoStartFocus : data.settings.autoStartBreaks;
  if (autoStart) {
    const startAt = Date.now();
    timer.status = 'running';
    timer.runStartedAt = startAt;
    timer.sessionStartedAt = startAt;
    timer.endsAt = startAt + timer.remainingSec * 1000;
  }

  saveData(data);
  if (autoStart) ensureTicker();
  else stopTicker();
  renderAll();

  const goalToday = countTodaySessions();
  const goalJustMet = finishedMode === 'focus' && todayBefore < data.settings.dailyGoal && goalToday >= data.settings.dailyGoal;

  if (data.settings.soundAlert) {
    playChime(finishedMode === 'focus' ? 'focus-end' : 'break-end');
  }
  notifyCompletion(finishedMode, nextMode, autoStart);

  let message;
  if (finishedMode === 'focus') {
    message = goalJustMet
      ? 'Session enregistrée. Objectif du jour atteint !'
      : `Session de ${loggedMinutes} min enregistrée. Place à la ${MODE_META[nextMode].label.toLowerCase()}.`;
  } else if (autoStart) {
    message = 'Pause terminée. La concentration reprend automatiquement.';
  } else {
    message = 'Pause terminée. Un nouveau créneau t’attend.';
  }
  showToast(message, { tone: finishedMode === 'focus' ? 'success' : 'info', duration: 6000 });
}

function notifyCompletion(finishedMode, nextMode, autoStart) {
  if (!data.settings.notifications) return;
  if (!('Notification' in window) || Notification.permission !== 'granted') return;
  const title = finishedMode === 'focus' ? 'Session terminée — place à la pause' : 'Pause terminée';
  let body;
  if (finishedMode === 'focus') {
    body = autoStart
      ? `${MODE_META[nextMode].label} lancée automatiquement.`
      : nextMode === 'long'
        ? 'Tu as enchaîné plusieurs sessions : offre-toi une vraie pause longue.'
        : 'C’est le moment de t’étirer, de respirer et de boire un peu d’eau.';
  } else {
    body = autoStart ? 'Ta prochaine session de concentration vient de démarrer.' : 'Un nouveau créneau de concentration t’attend quand tu es prêt·e.';
  }
  try {
    new Notification(title, { body, tag: 'elan-timer', icon: 'assets/img/favicon.svg' });
  } catch {
    /* Certaines plateformes refusent les notifications locales : le toast reste affiché. */
  }
}

/* ------------------------------------------------------------------ */
/* Rendu du minuteur                                                   */
/* ------------------------------------------------------------------ */

function renderAll() {
  renderModeUI();
  renderTimerDisplay();
  renderGoal();
  renderTasks();
  renderActiveTask();
  renderWeekStrip();
  renderGreeting();
}

function renderModeUI() {
  const timer = data.timer;
  const meta = MODE_META[timer.mode];
  ui.timerCard.dataset.mode = timer.mode;
  for (const button of ui.modeButtons) {
    button.setAttribute('aria-pressed', String(button.dataset.modeBtn === timer.mode));
  }
  ui.timerKicker.textContent = meta.kicker;
  const shownSeconds = timer.status === 'idle' ? durationForMode(data.settings, timer.mode) : timer.totalSec;
  const minutes = Math.max(1, Math.round(shownSeconds / 60));
  ui.timerHint.textContent = `${minutes} min · ${meta.hint}`;
}

function remainingLabel(seconds) {
  const safe = Math.max(0, Math.round(seconds));
  const minutes = Math.floor(safe / 60);
  const rest = safe % 60;
  return `Temps restant : ${minutes} minute${minutes > 1 ? 's' : ''} ${rest} seconde${rest > 1 ? 's' : ''}`;
}

function renderTimerDisplay() {
  const timer = data.timer;
  const totalMs = Math.max(1, timer.totalSec * 1000);
  let remainingMs;
  if (timer.status === 'running') remainingMs = Math.max(0, timer.endsAt - Date.now());
  else remainingMs = Math.max(0, timer.remainingSec * 1000);

  const seconds = timer.status === 'running' ? Math.ceil(remainingMs / 1000) : Math.max(0, timer.remainingSec);
  const elapsedRatio = timer.status === 'idle' ? 0 : Math.min(1, Math.max(0, 1 - remainingMs / totalMs));

  if (ui.dialProgress) {
    ui.dialProgress.style.strokeDashoffset = String(RING_CIRCUMFERENCE * (1 - elapsedRatio));
  }

  const clock = formatClock(seconds);
  if (ui.timerDisplay.textContent !== clock) {
    ui.timerDisplay.textContent = clock;
    ui.timerDisplay.setAttribute('aria-label', remainingLabel(seconds));
  }

  ui.timerCard.dataset.status = timer.status;

  const statusText = timer.status === 'running' ? 'En cours' : timer.status === 'paused' ? 'En pause' : 'Prête à commencer';
  if (ui.timerStatus.textContent !== statusText) ui.timerStatus.textContent = statusText;

  const label = timer.status === 'running' ? 'Mettre en pause' : timer.status === 'paused' ? 'Reprendre' : 'Démarrer';
  if (ui.toggleLabel.textContent !== label) ui.toggleLabel.textContent = label;
  ui.toggleBtn.setAttribute(
    'aria-label',
    timer.status === 'running'
      ? 'Mettre le minuteur en pause'
      : timer.status === 'paused'
        ? 'Reprendre le minuteur'
        : `Démarrer la session de ${MODE_META[timer.mode].label.toLowerCase()}`,
  );

  ui.resetBtn.disabled = timer.status === 'idle' && timer.remainingSec === timer.totalSec;

  const title = timer.status === 'idle' ? 'Élan — Minuteur de concentration' : `${clock} · ${MODE_META[timer.mode].label} — Élan`;
  if (document.title !== title) document.title = title;
}

/* ------------------------------------------------------------------ */
/* Objectif du jour                                                    */
/* ------------------------------------------------------------------ */

function todaysSessions() {
  const today = dateKey();
  return data.sessions.filter((session) => session.mode === 'focus' && dateKey(session.completedAt) === today);
}

function countTodaySessions() {
  return todaysSessions().length;
}

function renderGoal() {
  const count = countTodaySessions();
  const goal = data.settings.dailyGoal;
  const percent = Math.min(100, Math.round((count / goal) * 100));

  ui.goalCount.textContent = String(count);
  ui.goalTarget.textContent = String(goal);
  ui.goalPercent.textContent = `${percent} %`;
  ui.goalRing.style.setProperty('--goal-deg', `${percent * 3.6}deg`);
  ui.goalRing.setAttribute('aria-valuenow', String(Math.min(count, goal)));
  ui.goalRing.setAttribute('aria-valuemax', String(goal));
  ui.goalRing.setAttribute('aria-valuetext', `${count} séances terminées sur un objectif de ${goal}`);

  ui.goalSegments.style.setProperty('--segments', String(goal));
  ui.goalSegments.innerHTML = Array.from(
    { length: goal },
    (_, index) => `<span class="goal-seg${index < count ? ' is-filled' : ''}"></span>`,
  ).join('');

  const complete = count >= goal;
  ui.goalPanel.classList.toggle('is-complete', complete);

  if (complete) {
    ui.goalMessage.textContent =
      count === goal
        ? 'Objectif atteint. Tu peux t’arrêter là ou continuer sur ta lancée.'
        : 'Objectif dépassé, belle journée de concentration !';
  } else if (count === 0) {
    ui.goalMessage.textContent = 'Chaque session compte. La première lance la journée.';
  } else if (goal - count === 1) {
    ui.goalMessage.textContent = 'Encore une séance pour valider ta journée.';
  } else {
    ui.goalMessage.textContent = `Encore ${goal - count} séances pour valider ta journée.`;
  }
}

/* ------------------------------------------------------------------ */
/* Tâches                                                              */
/* ------------------------------------------------------------------ */

function shortTitle(title, max = 38) {
  const value = String(title);
  return value.length > max ? `${value.slice(0, max - 1)}…` : value;
}

function taskStats(taskId) {
  const sessions = data.sessions.filter((session) => session.taskId === taskId);
  const minutes = sessions.reduce((sum, session) => sum + session.durationMin, 0);
  return { count: sessions.length, minutes };
}

function taskMeta(task) {
  const stats = taskStats(task.id);
  if (!stats.count) return 'Aucune séance pour l’instant';
  return `${plural(stats.count, 'séance')} · ${formatDuration(stats.minutes)}`;
}

function renderTasks() {
  const tasks = [...data.tasks].sort((a, b) => {
    if (a.done !== b.done) return Number(a.done) - Number(b.done);
    if (a.done) return (b.completedAt ?? 0) - (a.completedAt ?? 0);
    return a.createdAt - b.createdAt;
  });
  const openCount = data.tasks.filter((task) => !task.done).length;
  ui.taskCount.textContent = String(openCount);
  ui.taskCount.setAttribute('aria-label', plural(openCount, 'tâche à faire', 'tâches à faire'));

  if (!tasks.length) {
    ui.taskList.innerHTML = '';
    ui.taskEmpty.hidden = false;
    return;
  }
  ui.taskEmpty.hidden = true;

  const selectedId = data.timer.selectedTaskId;
  ui.taskList.innerHTML = tasks
    .map((task) => {
      const selected = selectedId === task.id && !task.done;
      const meta = taskMeta(task);
      const safeTitle = escapeHtml(task.title);
      return `
        <li class="task-item${task.done ? ' is-done' : ''}${selected ? ' is-active' : ''}" data-task-id="${escapeHtml(task.id)}">
          <label class="task-check" title="${task.done ? 'Marquer comme à faire' : 'Marquer comme terminée'}">
            <input type="checkbox" data-task-toggle="${escapeHtml(task.id)}" ${task.done ? 'checked' : ''} aria-label="Marquer « ${safeTitle} » comme ${task.done ? 'à faire' : 'terminée'}">
            <span class="checkmark" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg></span>
          </label>
          <button type="button" class="task-main" data-task-select="${escapeHtml(task.id)}" ${task.done ? 'disabled' : ''} aria-pressed="${selected}" title="${task.done ? 'Tâche terminée' : selected ? 'Tâche associée au minuteur' : 'Associer cette tâche au minuteur'}">
            <span class="task-title">${safeTitle}</span>
            <span class="task-meta">${escapeHtml(meta)}</span>
          </button>
          <button type="button" class="task-delete" data-task-delete="${escapeHtml(task.id)}" aria-label="Supprimer la tâche « ${safeTitle} »" title="Supprimer">
            <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h16M9 7V5h6v2M7 7l1 12h8l1-12M10 11v5M14 11v5"/></svg>
          </button>
        </li>`;
    })
    .join('');
}

function renderActiveTask() {
  const timer = data.timer;
  const task = data.tasks.find((item) => item.id === timer.selectedTaskId && !item.done) ?? null;
  if (!task && timer.selectedTaskId) timer.selectedTaskId = null;
  ui.activeTaskTitle.textContent = task ? task.title : 'Aucune tâche sélectionnée';
  ui.activeTaskChip.classList.toggle('has-task', Boolean(task));
  ui.activeTaskChip.setAttribute(
    'aria-label',
    task ? `Tâche active : ${task.title}. Cliquer pour changer de tâche.` : 'Aucune tâche active. Cliquer pour en choisir une.',
  );
}

function setTaskError(message) {
  ui.taskError.textContent = message;
  ui.taskError.hidden = !message;
  if (message) ui.taskInput.setAttribute('aria-invalid', 'true');
  else ui.taskInput.removeAttribute('aria-invalid');
}

function handleTaskSubmit(event) {
  event.preventDefault();
  const title = ui.taskInput.value.trim().replace(/\s+/g, ' ');
  if (!title) {
    setTaskError('Écris une tâche avant de l’ajouter.');
    ui.taskInput.focus();
    return;
  }
  if (title.length > 80) {
    setTaskError('80 caractères maximum.');
    ui.taskInput.focus();
    return;
  }
  const task = { id: uid('task'), title, done: false, createdAt: Date.now(), completedAt: null };
  data.tasks.push(task);
  if (!data.timer.selectedTaskId) data.timer.selectedTaskId = task.id;
  saveData(data);
  ui.taskInput.value = '';
  setTaskError('');
  renderTasks();
  renderActiveTask();
  ui.taskInput.focus();
}

function handleTaskListChange(event) {
  const checkbox = event.target instanceof Element ? event.target.closest('input[data-task-toggle]') : null;
  if (!checkbox) return;
  const task = data.tasks.find((item) => item.id === checkbox.dataset.taskToggle);
  if (!task) return;
  task.done = checkbox.checked;
  task.completedAt = task.done ? Date.now() : null;
  if (task.done && data.timer.selectedTaskId === task.id) data.timer.selectedTaskId = null;
  if (task.done && !data.timer.selectedTaskId) {
    const nextOpen = data.tasks.find((item) => !item.done && item.id !== task.id);
    if (nextOpen) data.timer.selectedTaskId = nextOpen.id;
  }
  saveData(data);
  renderTasks();
  renderActiveTask();
  const freshToggle = [...ui.taskList.querySelectorAll('input[data-task-toggle]')].find(
    (input) => input.dataset.taskToggle === task.id,
  );
  freshToggle?.focus({ preventScroll: true });
}

function handleTaskListClick(event) {
  if (!(event.target instanceof Element)) return;

  const deleteButton = event.target.closest('[data-task-delete]');
  if (deleteButton) {
    const id = deleteButton.dataset.taskDelete;
    const index = data.tasks.findIndex((item) => item.id === id);
    if (index < 0) return;
    const [removed] = data.tasks.splice(index, 1);
    const wasSelected = data.timer.selectedTaskId === removed.id;
    if (wasSelected) data.timer.selectedTaskId = null;
    saveData(data);
    renderTasks();
    renderActiveTask();
    showToast(`« ${shortTitle(removed.title, 34)} » supprimée.`, {
      actionLabel: 'Annuler',
      onAction: () => {
        if (data.tasks.some((item) => item.id === removed.id)) return;
        data.tasks.splice(Math.min(index, data.tasks.length), 0, removed);
        if (wasSelected && !removed.done && !data.timer.selectedTaskId) data.timer.selectedTaskId = removed.id;
        saveData(data);
        renderTasks();
        renderActiveTask();
      },
    });
    return;
  }

  const selectButton = event.target.closest('[data-task-select]');
  if (selectButton && !selectButton.disabled) {
    const id = selectButton.dataset.taskSelect;
    const task = data.tasks.find((item) => item.id === id && !item.done);
    if (!task) return;
    data.timer.selectedTaskId = id;
    saveData(data);
    renderTasks();
    renderActiveTask();
    const freshSelect = [...ui.taskList.querySelectorAll('[data-task-select]')].find(
      (button) => button.dataset.taskSelect === id,
    );
    freshSelect?.focus({ preventScroll: true });
  }
}

/* ------------------------------------------------------------------ */
/* Semaine & salutation                                                */
/* ------------------------------------------------------------------ */

function renderWeekStrip() {
  const now = new Date();
  const weekStart = startOfWeek(now);
  const weekEnd = addDays(weekStart, 7);
  const minutesByDay = Array(7).fill(0);
  let count = 0;
  let total = 0;

  for (const session of data.sessions) {
    if (session.mode !== 'focus') continue;
    const day = startOfDay(session.completedAt);
    if (day < weekStart || day >= weekEnd) continue;
    const index = Math.round((day - weekStart) / 86400000);
    if (index < 0 || index > 6) continue;
    minutesByDay[index] += session.durationMin;
    total += session.durationMin;
    count += 1;
  }

  const todayIndex = (now.getDay() + 6) % 7;
  const max = Math.max(1, ...minutesByDay);
  ui.miniWeek.innerHTML = minutesByDay
    .map((minutes, index) => {
      const height = minutes ? Math.max(8, Math.round((minutes / max) * 100)) : 0;
      const label = `${WEEK_NAMES[index]}${index === todayIndex ? ' (aujourd’hui)' : ''} : ${formatDuration(minutes)}`;
      return `<div class="mini-day${index === todayIndex ? ' is-today' : ''}" title="${escapeHtml(label)}"><div class="mini-track"><div class="mini-fill" style="height:${height}%"></div></div><span>${WEEK_INITIALS[index]}</span></div>`;
    })
    .join('');

  ui.weekSummary.textContent = count
    ? `${plural(count, 'séance')} · ${formatDuration(total)} de concentration depuis lundi.`
    : 'Pas encore de séance cette semaine. Le premier pas compte.';
}

function renderGreeting() {
  const now = new Date();
  const user = getCurrentUser();
  const hello = now.getHours() < 18 ? 'Bonjour' : 'Bonsoir';
  const first = user ? String(user.name).trim().split(/\s+/)[0] || user.name : '';
  ui.greetingSlot.textContent = first ? `${hello}, ${first}.` : `${hello}.`;
  ui.todayLabel.textContent = capitalize(
    new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' }).format(now),
  );
}

/* ------------------------------------------------------------------ */
/* Sons d'ambiance                                                     */
/* ------------------------------------------------------------------ */

function setSwitch(button, on) {
  if (!button) return;
  button.setAttribute('aria-checked', String(Boolean(on)));
}

function readSwitch(button) {
  return button?.getAttribute('aria-checked') === 'true';
}

function setupAmbient() {
  const supported = ambientSupported();
  if (ui.ambientUnsupported) ui.ambientUnsupported.hidden = supported;

  for (const [name, button] of Object.entries(ui.soundSwitches)) {
    const on = Boolean(data.ambient.active[name]);
    setSwitch(button, on);
    button.disabled = !supported;
    button.closest('.sound-row')?.classList.toggle('is-on', on);
  }

  const volume = Math.round(Math.min(1, Math.max(0, data.ambient.volume)) * 100);
  ui.ambientVolume.value = String(volume);
  ui.ambientVolume.disabled = !supported;
  ui.volumeValue.textContent = `${volume} %`;
}

function handleSoundToggle(button) {
  const name = button.dataset.soundToggle;
  if (!(name in data.ambient.active)) return;
  if (!ambientSupported()) {
    showToast('Ton navigateur ne prend pas en charge la synthèse audio.', { tone: 'error' });
    return;
  }
  const on = !readSwitch(button);
  setSwitch(button, on);
  button.closest('.sound-row')?.classList.toggle('is-on', on);
  data.ambient.active[name] = on;
  setAmbientSound(name, on);
  saveData(data);
}

function handleVolumeInput() {
  const value = Number(ui.ambientVolume.value);
  const volume = Math.min(1, Math.max(0, (Number.isFinite(value) ? value : 50) / 100));
  data.ambient.volume = volume;
  ui.volumeValue.textContent = `${Math.round(volume * 100)} %`;
  setAmbientVolume(volume);
  saveData(data);
}

/* ------------------------------------------------------------------ */
/* Réglages                                                            */
/* ------------------------------------------------------------------ */

const SETTINGS_RULES = [
  { key: 'focus', input: 'setFocus', error: 'errFocus', min: LIMITS.focus.min, max: LIMITS.focus.max, unit: 'minutes' },
  { key: 'short', input: 'setShort', error: 'errShort', min: LIMITS.short.min, max: LIMITS.short.max, unit: 'minutes' },
  { key: 'long', input: 'setLong', error: 'errLong', min: LIMITS.long.min, max: LIMITS.long.max, unit: 'minutes' },
  {
    key: 'longEvery',
    input: 'setLongEvery',
    error: 'errLongEvery',
    min: LIMITS.longEvery.min,
    max: LIMITS.longEvery.max,
    unit: 'séances',
  },
  {
    key: 'dailyGoal',
    input: 'setDailyGoal',
    error: 'errDailyGoal',
    min: LIMITS.dailyGoal.min,
    max: LIMITS.dailyGoal.max,
    unit: 'séances',
  },
];

function clearSettingsErrors() {
  for (const rule of SETTINGS_RULES) {
    const input = byId(rule.input);
    const error = byId(rule.error);
    if (input) input.removeAttribute('aria-invalid');
    if (error) {
      error.hidden = true;
      error.textContent = '';
    }
  }
  ui.settingsError.hidden = true;
  ui.settingsError.textContent = '';
}

function showSettingsError(message) {
  ui.settingsError.textContent = message;
  ui.settingsError.hidden = false;
}

function syncSettingsForm() {
  const settings = data.settings;
  clearSettingsErrors();
  for (const rule of SETTINGS_RULES) {
    const input = byId(rule.input);
    if (input) input.value = String(settings[rule.key]);
  }
  setSwitch(ui.setAutoBreaks, settings.autoStartBreaks);
  setSwitch(ui.setAutoFocus, settings.autoStartFocus);
  setSwitch(ui.setSound, settings.soundAlert);

  const notificationsAvailable = 'Notification' in window;
  setSwitch(ui.setNotifications, notificationsAvailable && settings.notifications);
  ui.setNotifications.disabled = !notificationsAvailable;
  ui.notificationsNote.textContent = notificationsAvailable
    ? 'Une alerte système est envoyée à la fin d’une session (autorisation du navigateur requise).'
    : 'Les notifications ne sont pas prises en charge par ce navigateur.';
}

function openSettings() {
  openDialog('settingsDialog');
  syncSettingsForm();
  ui.settingsDialog.querySelector('.modal-body')?.scrollTo(0, 0);
}

function validateSettingsForm() {
  clearSettingsErrors();
  const values = {};
  let firstInvalid = null;

  for (const rule of SETTINGS_RULES) {
    const input = byId(rule.input);
    const error = byId(rule.error);
    const raw = input.value.trim();
    const number = Number(raw);
    let message = '';

    if (raw === '' || !Number.isFinite(number)) message = 'Saisis un nombre.';
    else if (!Number.isInteger(number)) message = 'Utilise un nombre entier.';
    else if (number < rule.min || number > rule.max) message = `Choisis entre ${rule.min} et ${rule.max} ${rule.unit}.`;

    if (message) {
      input.setAttribute('aria-invalid', 'true');
      error.textContent = message;
      error.hidden = false;
      if (!firstInvalid) firstInvalid = input;
    } else {
      values[rule.key] = number;
    }
  }

  return { values, firstInvalid };
}

async function handleSettingsSubmit(event) {
  event.preventDefault();
  const { values, firstInvalid } = validateSettingsForm();
  if (firstInvalid) {
    firstInvalid.focus();
    return;
  }

  let wantsNotifications = readSwitch(ui.setNotifications);
  if (wantsNotifications) {
    if (!('Notification' in window)) {
      setSwitch(ui.setNotifications, false);
      showSettingsError('Les notifications ne sont pas prises en charge par ce navigateur.');
      return;
    }
    if (Notification.permission === 'denied') {
      setSwitch(ui.setNotifications, false);
      showSettingsError('Les notifications sont bloquées pour ce site. Autorise-les dans les réglages du navigateur, puis réessaie.');
      return;
    }
    if (Notification.permission === 'default') {
      ui.settingsSubmit.disabled = true;
      try {
        const permission = await Notification.requestPermission();
        if (permission !== 'granted') {
          wantsNotifications = false;
          setSwitch(ui.setNotifications, false);
          showSettingsError('Autorisation refusée : les alertes système restent désactivées.');
          return;
        }
      } catch {
        wantsNotifications = false;
        setSwitch(ui.setNotifications, false);
        showSettingsError('Impossible de demander l’autorisation de notification dans ce contexte.');
        return;
      } finally {
        ui.settingsSubmit.disabled = false;
      }
    }
  }

  data.settings = {
    ...data.settings,
    ...values,
    autoStartBreaks: readSwitch(ui.setAutoBreaks),
    autoStartFocus: readSwitch(ui.setAutoFocus),
    soundAlert: readSwitch(ui.setSound),
    notifications: wantsNotifications,
  };

  const timer = data.timer;
  if (timer.status === 'idle') {
    timer.totalSec = durationForMode(data.settings, timer.mode);
    timer.remainingSec = timer.totalSec;
  }
  if (timer.cycleStep >= data.settings.longEvery) timer.cycleStep = 0;

  saveData(data);
  closeDialog(ui.settingsDialog);
  renderAll();
  showToast('Réglages enregistrés.', { tone: 'success', duration: 3000 });
}

function restoreDefaultSettingsForm() {
  clearSettingsErrors();
  for (const rule of SETTINGS_RULES) {
    const input = byId(rule.input);
    if (input) input.value = String(DEFAULT_SETTINGS[rule.key]);
  }
  setSwitch(ui.setAutoBreaks, DEFAULT_SETTINGS.autoStartBreaks);
  setSwitch(ui.setAutoFocus, DEFAULT_SETTINGS.autoStartFocus);
  setSwitch(ui.setSound, DEFAULT_SETTINGS.soundAlert);
  setSwitch(ui.setNotifications, false);
}

function exportData() {
  const payload = {
    app: 'Élan',
    version: 1,
    exportedAt: new Date().toISOString(),
    settings: data.settings,
    ambient: data.ambient,
    tasks: data.tasks,
    sessions: data.sessions,
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `elan-donnees-${dateKey()}.json`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1200);
  showToast('Export JSON téléchargé.', { tone: 'success' });
}

function eraseAllData() {
  const confirmed = window.confirm(
    'Effacer toutes tes tâches, séances et réglages locaux ? Cette action est irréversible.',
  );
  if (!confirmed) return;
  stopTicker();
  data = resetCurrentData();
  initAmbient(data.ambient);
  setupAmbient();
  closeDialog(ui.settingsDialog);
  renderAll();
  showToast('Tes données locales ont été effacées.', { tone: 'info' });
}

/* ------------------------------------------------------------------ */
/* Événements                                                          */
/* ------------------------------------------------------------------ */

function bindSwitch(button, onChange) {
  button?.addEventListener('click', () => {
    const next = !readSwitch(button);
    setSwitch(button, next);
    onChange(next);
  });
}

function bindEvents() {
  ui.toggleBtn.addEventListener('click', toggleTimer);
  ui.resetBtn.addEventListener('click', resetTimer);
  ui.skipBtn.addEventListener('click', skipTimer);

  for (const button of ui.modeButtons) {
    button.addEventListener('click', () => setTimerMode(button.dataset.modeBtn));
  }

  ui.taskForm.addEventListener('submit', handleTaskSubmit);
  ui.taskInput.addEventListener('input', () => {
    if (!ui.taskError.hidden) setTaskError('');
  });
  ui.taskList.addEventListener('change', handleTaskListChange);
  ui.taskList.addEventListener('click', handleTaskListClick);

  ui.activeTaskChip.addEventListener('click', () => {
    ui.taskInput.scrollIntoView({ behavior: prefersReducedMotion() ? 'auto' : 'smooth', block: 'center' });
    ui.taskInput.focus({ preventScroll: true });
  });

  for (const button of Object.values(ui.soundSwitches)) {
    button.addEventListener('click', () => handleSoundToggle(button));
  }
  ui.ambientVolume.addEventListener('input', handleVolumeInput);

  document.querySelectorAll('[data-open-dialog="settingsDialog"]').forEach((button) => {
    button.addEventListener('click', (event) => {
      event.preventDefault();
      openSettings();
    });
  });

  ui.settingsForm.addEventListener('submit', handleSettingsSubmit);
  ui.defaultSettingsBtn.addEventListener('click', restoreDefaultSettingsForm);
  ui.exportDataBtn.addEventListener('click', exportData);
  ui.resetDataBtn.addEventListener('click', eraseAllData);
  bindSwitch(ui.setAutoBreaks, () => {});
  bindSwitch(ui.setAutoFocus, () => {});
  bindSwitch(ui.setSound, () => {});
  bindSwitch(ui.setNotifications, () => {});

  document.addEventListener('keydown', handleGlobalKeys);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) tick();
  });
  window.addEventListener('focus', () => tick());
}

function handleGlobalKeys(event) {
  if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
  if (document.querySelector('dialog[open]')) return;
  const target = event.target instanceof Element ? event.target : null;
  if (target?.closest('input, textarea, select, button, a, [contenteditable="true"], [role="switch"], [role="menu"]')) return;

  if (event.code === 'Space') {
    event.preventDefault();
    toggleTimer();
  } else if (event.key.toLowerCase() === 'r') {
    event.preventDefault();
    resetTimer();
  } else if (event.key.toLowerCase() === 's') {
    event.preventDefault();
    skipTimer();
  }
}

init();
