import {
  addDays,
  capitalize,
  dateKey,
  formatDuration,
  formatTime,
  getCurrentUser,
  loadData,
  parseDateKey,
  plural,
  saveData,
  startOfDay,
  startOfWeek,
} from './store.js';
import { escapeHtml, initChrome, showToast } from './ui.js';

const PAGE_SIZE = 20;
const RANGE_LABELS = { '7d': '7 jours', '30d': '30 jours', all: 'Tout' };

let data = loadData();
let range = '7d';
let visibleCount = PAGE_SIZE;
let ui = {};

const byId = (id) => document.getElementById(id);

/* ------------------------------------------------------------------ */
/* Formats                                                             */
/* ------------------------------------------------------------------ */

const shortWeekday = new Intl.DateTimeFormat('fr-FR', { weekday: 'short' });
const shortMonth = new Intl.DateTimeFormat('fr-FR', { month: 'short' });
const longMonth = new Intl.DateTimeFormat('fr-FR', { month: 'long', year: 'numeric' });
const fullDay = new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
const fullDayWithYear = new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });

function formatFullDate(date) {
  const sameYear = date.getFullYear() === new Date().getFullYear();
  return (sameYear ? fullDay : fullDayWithYear).format(date);
}

function formatDayHeading(key) {
  const todayKey = dateKey(new Date());
  const yesterdayKey = dateKey(addDays(new Date(), -1));
  if (key === todayKey) return 'Aujourd’hui';
  if (key === yesterdayKey) return 'Hier';
  const date = parseDateKey(key);
  const sameYear = date.getFullYear() === new Date().getFullYear();
  return capitalize((sameYear ? fullDay : fullDayWithYear).format(date));
}

/* ------------------------------------------------------------------ */
/* Statistiques                                                        */
/* ------------------------------------------------------------------ */

function sumMinutes(sessions) {
  return sessions.reduce((sum, session) => sum + session.durationMin, 0);
}

function computeStreaks(dayKeys) {
  const sorted = [...dayKeys].sort();
  let best = 0;
  let run = 0;
  let previous = null;
  for (const key of sorted) {
    if (previous && dateKey(addDays(parseDateKey(previous), 1)) === key) run += 1;
    else run = 1;
    best = Math.max(best, run);
    previous = key;
  }

  let current = 0;
  const set = new Set(dayKeys);
  let cursor = startOfDay(new Date());
  if (!set.has(dateKey(cursor))) cursor = addDays(cursor, -1);
  while (set.has(dateKey(cursor))) {
    current += 1;
    cursor = addDays(cursor, -1);
  }
  return { current, best };
}

function renderStats() {
  const now = new Date();
  const todayStart = startOfDay(now);
  const tomorrowStart = addDays(todayStart, 1);
  const weekStart = startOfWeek(now);

  const focusSessions = data.sessions.filter((session) => session.mode === 'focus');
  const today = focusSessions.filter(
    (session) => session.completedAt >= todayStart.getTime() && session.completedAt < tomorrowStart.getTime(),
  );
  const week = focusSessions.filter((session) => session.completedAt >= weekStart.getTime());
  const totalMinutes = sumMinutes(focusSessions);
  const dayKeys = new Set(focusSessions.map((session) => dateKey(session.completedAt)));
  const streaks = computeStreaks(dayKeys);

  const goal = data.settings.dailyGoal;
  const todayCount = today.length;
  const goalPercent = Math.min(100, Math.round((todayCount / goal) * 100));

  ui.statTodayCount.textContent = String(todayCount);
  ui.statTodayDetail.textContent =
    todayCount >= goal ? `Objectif de ${goal} séances atteint` : `Objectif du jour : ${goal} séances`;
  ui.statTodayBar.style.width = `${goalPercent}%`;
  ui.statTodayProgress.setAttribute('aria-valuenow', String(Math.min(todayCount, goal)));
  ui.statTodayProgress.setAttribute('aria-valuemax', String(goal));

  ui.statWeekValue.textContent = formatDuration(sumMinutes(week));
  ui.statWeekDetail.textContent = `${plural(week.length, 'séance')} depuis lundi`;

  ui.statStreakValue.textContent = plural(streaks.current, 'jour');
  ui.statStreakDetail.textContent = streaks.best
    ? `Meilleure série : ${plural(streaks.best, 'jour')}.`
    : 'Lance une session pour ouvrir la série.';

  ui.statTotalValue.textContent = plural(focusSessions.length, 'séance');
  ui.statTotalDetail.textContent = focusSessions.length
    ? `${formatDuration(totalMinutes)} de concentration cumulée.`
    : 'Ton premier créneau lancera le compteur.';
}

/* ------------------------------------------------------------------ */
/* Périodes & graphique                                                */
/* ------------------------------------------------------------------ */

function buildBuckets(rangeKey, sessions, now = new Date()) {
  if (rangeKey === '7d' || rangeKey === '30d') {
    const size = rangeKey === '7d' ? 7 : 30;
    const today = startOfDay(now);
    const start = addDays(today, -(size - 1));
    const end = addDays(today, 1);
    const todayKey = dateKey(today);

    const buckets = [];
    for (let index = 0; index < size; index += 1) {
      const date = addDays(start, index);
      const key = dateKey(date);
      const faded = rangeKey === '30d' && !(index === size - 1 || (size - 1 - index) % 5 === 0);
      buckets.push({
        key,
        date,
        minutes: 0,
        count: 0,
        isToday: key === todayKey,
        label: rangeKey === '7d' ? shortWeekday.format(date).replace('.', '') : String(date.getDate()),
        fullLabel: capitalize(formatFullDate(date)),
        faded,
      });
    }

    const indexByKey = new Map(buckets.map((bucket, index) => [bucket.key, index]));
    let totalMin = 0;
    let totalCount = 0;
    for (const session of sessions) {
      if (session.completedAt < start.getTime() || session.completedAt >= end.getTime()) continue;
      const bucketIndex = indexByKey.get(dateKey(session.completedAt));
      if (bucketIndex === undefined) continue;
      buckets[bucketIndex].minutes += session.durationMin;
      buckets[bucketIndex].count += 1;
      totalMin += session.durationMin;
      totalCount += 1;
    }

    return {
      buckets,
      startTs: start.getTime(),
      endTs: end.getTime(),
      totalMin,
      totalCount,
      subtitle: rangeKey === '7d' ? 'Les sept derniers jours, jour par jour' : 'Les trente derniers jours, jour par jour',
      unit: 'jour',
      colMin: rangeKey === '7d' ? '30px' : '18px',
      emptyText: `Aucune séance terminée sur les ${size} derniers jours.`,
    };
  }

  const currentMonth = new Date(now.getFullYear(), now.getMonth(), 1);
  const earliest = sessions.length ? Math.min(...sessions.map((session) => session.completedAt)) : now.getTime();
  const earliestDate = new Date(earliest);
  let cursor = new Date(earliestDate.getFullYear(), earliestDate.getMonth(), 1);
  if (cursor > currentMonth) cursor = currentMonth;

  const buckets = [];
  while (cursor <= currentMonth) {
    const date = new Date(cursor);
    buckets.push({
      key: `${date.getFullYear()}-${date.getMonth() + 1}`,
      date,
      minutes: 0,
      count: 0,
      isToday: date.getTime() === currentMonth.getTime(),
      label: `${shortMonth.format(date).replace('.', '')} ${String(date.getFullYear()).slice(-2)}`,
      fullLabel: capitalize(longMonth.format(date)),
      faded: false,
    });
    cursor = new Date(date.getFullYear(), date.getMonth() + 1, 1);
  }
  const end = new Date(currentMonth.getFullYear(), currentMonth.getMonth() + 1, 1);

  let totalMin = 0;
  let totalCount = 0;
  for (const session of sessions) {
    if (session.completedAt < buckets[0].date.getTime() || session.completedAt >= end.getTime()) continue;
    const completed = new Date(session.completedAt);
    const key = `${completed.getFullYear()}-${completed.getMonth() + 1}`;
    const bucket = buckets.find((item) => item.key === key);
    if (!bucket) continue;
    bucket.minutes += session.durationMin;
    bucket.count += 1;
    totalMin += session.durationMin;
    totalCount += 1;
  }

  return {
    buckets,
    startTs: buckets[0].date.getTime(),
    endTs: end.getTime(),
    totalMin,
    totalCount,
    subtitle: totalCount ? 'Mois par mois depuis ta première séance' : 'Mois par mois',
    unit: 'mois',
    colMin: '48px',
    emptyText: 'Aucune séance terminée pour l’instant.',
  };
}

function renderChart(rangeData) {
  ui.chartSubtitle.textContent = rangeData.subtitle;

  if (rangeData.totalCount === 0) {
    ui.chartArea.hidden = true;
    ui.chartEmpty.hidden = false;
    ui.chartMeta.textContent = 'Rien à tracer pour cette période — et c’est très bien ainsi.';
    ui.chartEmptyText.textContent = rangeData.emptyText;
    return;
  }

  ui.chartArea.hidden = false;
  ui.chartEmpty.hidden = true;

  const max = Math.max(...rangeData.buckets.map((bucket) => bucket.minutes), 1);
  const active = rangeData.buckets.filter((bucket) => bucket.minutes > 0);
  const average = active.length ? Math.round(rangeData.totalMin / active.length) : 0;

  if (rangeData.unit === 'jour') {
    ui.chartMeta.textContent = `Total : ${formatDuration(rangeData.totalMin)} · moyenne de ${average} min par jour actif.`;
  } else {
    const best = Math.max(...rangeData.buckets.map((bucket) => bucket.minutes), 0);
    ui.chartMeta.textContent = `Total : ${formatDuration(rangeData.totalMin)} · meilleur mois : ${formatDuration(best)}.`;
  }

  ui.chartArea.style.setProperty('--cols', String(rangeData.buckets.length));
  ui.chartArea.style.setProperty('--col-min', rangeData.colMin);

  ui.chartBars.innerHTML = rangeData.buckets
    .map((bucket) => {
      const percent = bucket.minutes ? Math.max(4, Math.round((bucket.minutes / max) * 100)) : 0;
      const label = `${bucket.fullLabel} : ${formatDuration(bucket.minutes)} de concentration, ${plural(bucket.count, 'séance')}`;
      const fill = bucket.minutes
        ? `<div class="bar-fill" style="height:${percent}%"><span class="bar-tip" aria-hidden="true">${formatDuration(bucket.minutes)}</span></div>`
        : '<div class="bar-fill is-zero" style="height:0%"></div>';
      return `
        <div class="bar-col${bucket.isToday ? ' is-today' : ''}" tabindex="0" role="img" aria-label="${escapeHtml(label)}" title="${escapeHtml(label)}">
          <div class="bar-track">${fill}</div>
          <span class="bar-label${bucket.faded ? ' is-faded' : ''}" aria-hidden="true">${escapeHtml(bucket.label)}</span>
        </div>`;
    })
    .join('');
}

/* ------------------------------------------------------------------ */
/* Liste des séances                                                   */
/* ------------------------------------------------------------------ */

function sessionRow(session) {
  const title = session.taskName || 'Session libre';
  const safeTitle = escapeHtml(title);
  const timeRange = `${formatTime(session.startedAt)} – ${formatTime(session.completedAt)}`;
  return `
    <li class="session-row" data-session-id="${escapeHtml(session.id)}">
      <span class="session-mark" aria-hidden="true">
        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="13" r="7.2"/><path d="M12 9.5V13l2.3 1.7M9.5 3h5M12 3v2.6"/></svg>
      </span>
      <div class="session-main">
        <p class="session-task">${safeTitle}</p>
        <p class="session-meta">${timeRange} · ${session.durationMin} min de concentration</p>
      </div>
      <span class="session-time" aria-hidden="true">${formatTime(session.completedAt)}</span>
      <button type="button" class="icon-btn session-delete" data-delete-session="${escapeHtml(session.id)}" aria-label="Supprimer la séance « ${safeTitle} » de ${formatTime(session.completedAt)}" title="Supprimer la séance">
        <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h16M9 7V5h6v2M7 7l1 12h8l1-12M10 11v5M14 11v5"/></svg>
      </button>
    </li>`;
}

function renderSessions(rangeData) {
  const sessions = data.sessions
    .filter((session) => session.completedAt >= rangeData.startTs && session.completedAt < rangeData.endTs)
    .sort((a, b) => b.completedAt - a.completedAt);

  ui.sessionsTitle.textContent = range === 'all' ? 'Toutes les séances' : 'Séances de la période';
  ui.sessionsCount.textContent = plural(sessions.length, 'séance');
  ui.sessionsSub.textContent = `${RANGE_LABELS[range]} · concentration terminée uniquement`;

  if (!sessions.length) {
    ui.sessionsList.innerHTML = '';
    ui.sessionsEmpty.hidden = false;
    ui.loadMoreBtn.hidden = true;
    return;
  }
  ui.sessionsEmpty.hidden = true;

  const totalsByDay = new Map();
  for (const session of sessions) {
    const key = dateKey(session.completedAt);
    const current = totalsByDay.get(key) ?? { count: 0, minutes: 0 };
    current.count += 1;
    current.minutes += session.durationMin;
    totalsByDay.set(key, current);
  }

  const visible = sessions.slice(0, visibleCount);
  const groups = new Map();
  for (const session of visible) {
    const key = dateKey(session.completedAt);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(session);
  }

  ui.sessionsList.innerHTML = [...groups.entries()]
    .map(([key, daySessions]) => {
      const totals = totalsByDay.get(key) ?? { count: daySessions.length, minutes: sumMinutes(daySessions) };
      return `
        <section class="day-group" aria-label="${escapeHtml(formatDayHeading(key))}">
          <div class="day-head">
            <h3>${escapeHtml(formatDayHeading(key))}</h3>
            <span>${plural(totals.count, 'séance')} · ${formatDuration(totals.minutes)}</span>
          </div>
          <ul class="session-rows">
            ${daySessions.map(sessionRow).join('')}
          </ul>
        </section>`;
    })
    .join('');

  const remaining = sessions.length - visible.length;
  ui.loadMoreBtn.hidden = remaining <= 0;
  ui.loadMoreBtn.textContent = `Afficher plus de séances (${remaining} restante${remaining > 1 ? 's' : ''})`;
}

/* ------------------------------------------------------------------ */
/* Rendu & interactions                                                */
/* ------------------------------------------------------------------ */

function renderRangeButtons() {
  for (const button of ui.rangeButtons) {
    button.setAttribute('aria-pressed', String(button.dataset.range === range));
  }
}

function renderDynamic() {
  const focusSessions = data.sessions.filter((session) => session.mode === 'focus');
  const rangeData = buildBuckets(range, focusSessions);
  renderRangeButtons();
  renderChart(rangeData);
  renderSessions(rangeData);
}

function renderAll() {
  renderStats();
  renderDynamic();
}

function handleRangeChange(nextRange) {
  if (!(nextRange in RANGE_LABELS) || nextRange === range) return;
  range = nextRange;
  visibleCount = PAGE_SIZE;
  renderDynamic();
}

function handleSessionsClick(event) {
  if (!(event.target instanceof Element)) return;
  const button = event.target.closest('[data-delete-session]');
  if (!button) return;
  const id = button.dataset.deleteSession;
  const index = data.sessions.findIndex((session) => session.id === id);
  if (index < 0) return;
  const [removed] = data.sessions.splice(index, 1);
  saveData(data);
  renderAll();
  showToast('Séance supprimée de l’historique.', {
    actionLabel: 'Annuler',
    onAction: () => {
      if (data.sessions.some((session) => session.id === removed.id)) return;
      data.sessions.splice(Math.min(index, data.sessions.length), 0, removed);
      data.sessions.sort((a, b) => b.completedAt - a.completedAt);
      saveData(data);
      renderAll();
    },
  });
}

function init() {
  ui = {
    guestBanner: byId('guestBanner'),
    statTodayCount: byId('statTodayCount'),
    statTodayDetail: byId('statTodayDetail'),
    statTodayBar: byId('statTodayBar'),
    statTodayProgress: byId('statTodayProgress'),
    statWeekValue: byId('statWeekValue'),
    statWeekDetail: byId('statWeekDetail'),
    statStreakValue: byId('statStreakValue'),
    statStreakDetail: byId('statStreakDetail'),
    statTotalValue: byId('statTotalValue'),
    statTotalDetail: byId('statTotalDetail'),
    rangeButtons: [...document.querySelectorAll('[data-range]')],
    chartSubtitle: byId('chartSubtitle'),
    chartMeta: byId('chartMeta'),
    chartArea: byId('chartArea'),
    chartBars: byId('chartBars'),
    chartEmpty: byId('chartEmpty'),
    chartEmptyText: byId('chartEmptyText'),
    sessionsTitle: byId('sessionsTitle'),
    sessionsCount: byId('sessionsCount'),
    sessionsSub: byId('sessionsSub'),
    sessionsList: byId('sessionsList'),
    sessionsEmpty: byId('sessionsEmpty'),
    loadMoreBtn: byId('loadMoreBtn'),
  };

  initChrome();
  data = loadData();

  if (ui.guestBanner) ui.guestBanner.hidden = Boolean(getCurrentUser());

  for (const button of ui.rangeButtons) {
    button.addEventListener('click', () => handleRangeChange(button.dataset.range));
  }
  ui.sessionsList.addEventListener('click', handleSessionsClick);
  ui.loadMoreBtn.addEventListener('click', () => {
    visibleCount += PAGE_SIZE;
    renderDynamic();
  });

  window.addEventListener('storage', (event) => {
    if (!event.key || !event.key.startsWith('elan.data.')) return;
    data = loadData();
    renderAll();
  });

  renderAll();
}

init();
