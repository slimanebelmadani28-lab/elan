# Élan — focus timer

Élan is a calm, local-first focus timer built with plain **HTML, CSS and JavaScript (ES modules)**. It needs no framework, no bundler, no backend and no runtime dependencies. Everything — sessions, tasks, settings, ambient sounds and local accounts — lives in the browser.

The visual identity, wording and code are original. The only third-party assets are two self-hosted open-source (SIL OFL) font files.

---

## Quick start

Requirements: **Node.js 20 or newer** and **npm**. Nothing else is required at runtime.

```bash
npm install
npm run dev
```

Then open <http://127.0.0.1:4173>.

| Command | What it does |
| --- | --- |
| `npm install` | Installs dependencies (none besides the generated lockfile) and checks the project metadata. |
| `npm run dev` | Starts the zero-dependency Node static server on `public/` with clean-URL fallback (e.g. `/historique` → `/historique.html`) and a custom 404 page. |
| `npm start` | Same as `npm run dev`. |
| `npm run check` | Runs project validation: required files, French `lang`, SEO tags, internal links and assets, JS syntax, local imports, CSS asset references, no `eval`, no external resources. |

To stop the dev server, press `Ctrl+C`.

> You can also serve the `public/` folder with any static file server (`npx serve public`, `python -m http.server`, nginx, etc.). Opening the HTML files directly with `file://` will not work because ES modules require HTTP(S).

---

## Environment variables

No API keys, tokens or secrets are needed. Copy `.env.example` to `.env` if you want to customize the local dev server:

```bash
cp .env.example .env
```

| Variable | Required | Default | Purpose |
| --- | --- | --- | --- |
| `PORT` | No | `4173` | Port used by `npm run dev`. |
| `HOST` | No | `127.0.0.1` | Interface the local dev server binds to. Use `0.0.0.0` only if you intentionally want to expose it on your network. |
| `SITE_URL` | No | `https://elan.example.com` | Informational placeholder for your production origin. The static HTML files are not templated at runtime; use this value to replace the example domain in the Open Graph / Twitter meta tags before publishing (see [Before production](#before-production)). |

Safe test values are exactly the defaults above. There are no external services to sign up for.

---

## Pages

| Page | File | Description |
| --- | --- | --- |
| Minuteur | `public/index.html` | Main focus timer: concentration / short break / long break modes, daily goal, tasks, weekly mini-chart, ambient sounds and settings dialogs. |
| Historique | `public/historique.html` | Statistics (today vs. goal, weekly total, streaks, all-time total), concentration chart with 7-day / 30-day / all-time ranges, session journal with deletion and undo. |
| Compte | `public/auth.html` | Local sign-in / sign-up tabs, password visibility toggles, inline validation, signed-in summary and sign-out. |
| 404 | `public/404.html` | Friendly not-found page with links back to the app. |
| 50x | `public/50x.html` | Friendly server-error page for static hosts (Wasmer `page50x`). |

Navigation lives in the header on every page: **Minuteur**, **Historique**, plus **Sons d’ambiance** (on the timer page), **Réglages**, and the account slot (guest link or signed-in menu with *Mon compte*, *Mon historique*, *Se déconnecter*).

---

## Features

### Timer
- **Three modes**: Concentration (25 min), Pause courte (5 min), Pause longue (15 min) — durations configurable from 1 to 90 / 60 / 90 minutes.
- **Resilient timer**: state is timestamp-based (`endsAt`) and saved to `localStorage`, so reloading, closing the tab or locking the phone does not lose a running session. A session that expired while the page was closed is completed and logged on return.
- **Cycle logic**: after N concentration sessions (default 4, configurable 2–8) the next break is a long break.
- **Controls**: Start / Pause / Resume / Reset / Skip, with optional auto-start for breaks and for the next focus session.
- **Keyboard shortcuts** (ignored while typing or when a dialog is open): `Space` start/pause, `R` reset, `S` skip.
- **Finish feedback**: subtle Web Audio chime, optional browser notification (permission requested when enabling the setting), and an in-app toast. The document title shows the live countdown.
- **Accessible dial**: SVG progress ring (`stroke-dasharray`/`offset`) with a `role="timer"` clock whose `aria-label` spells out the remaining time; status changes are announced politely.

### Daily goal
- Counts only completed concentration sessions for the current day.
- Animated progress ring, segmented bar (`role="progressbar"` with `aria-valuenow`/`max`/`text`), and encouraging French copy that adapts to progress. Configurable from 1 to 16 sessions (default 8).

### Tasks
- Add tasks (1–80 characters), mark them done or reopen them, delete them with an **Undo** toast, and select one as the active timer task.
- Each task shows how many completed sessions it has and the cumulative focus time.
- Finishing a task automatically selects the next open task. Completed tasks are sorted below open ones.
- Focus is restored to the equivalent control after re-renders, so keyboard and screen-reader users do not lose their place.
- Every completed focus session stores a snapshot of the task id and title (the journal keeps the name even if the task is later deleted).

### Ambient sounds
- Three generated soundscapes — **Pluie fine**, **Vent lointain**, **Vagues calmes** — built with the Web Audio API from filtered stereo noise buffers and slow LFOs. No audio files are downloaded.
- Layers can be combined; a master volume slider (0–100 %) is persisted.
- Audio starts on the first user gesture if sounds were left enabled from a previous visit, respecting browser autoplay rules.
- If the browser lacks Web Audio support, switches are disabled and an explanatory note is shown.

### Settings
- Durations, long-break frequency, daily goal, auto-start options, completion chime and system notifications.
- Client-side validation with inline, accessible error messages (`aria-invalid`, `role="alert"`, focus moved to the first invalid field).
- **Export JSON** of settings, ambient preferences, tasks and sessions.
- **Reset to defaults** in the form and **erase all local data** for the current space (with confirmation).

### History
- Stat cards: today’s completed sessions vs. daily goal (progress bar), focus minutes since Monday, current and best daily streak, all-time session count and cumulative focus time.
- Chart with three ranges: **7 jours** (daily), **30 jours** (daily, with faded labels), **Tout** (monthly buckets from the first session to the current month). Each bar is focusable with a tooltip and a descriptive `aria-label`.
- Journal grouped by day (*Aujourd’hui*, *Hier*, then full dates), 20 sessions per page with a *load more* button.
- Deleting a session updates every statistic and can be undone from the toast.
- Reacts to changes made in another tab via the `storage` event.

### Local accounts
- Guest mode works immediately: data is stored under `elan.data.guest.v1`.
- Creating a local account (name, e-mail, password ≥ 8 characters) migrates the guest data to the new account and stores an account-specific data key.
- Passwords are salted and hashed with **PBKDF2-SHA256, 150 000 iterations** through the Web Crypto API (`crypto.subtle`). A deterministic fallback hash is used only when Web Crypto is unavailable (e.g. non-secure contexts); sign-in from such a context is refused for accounts created with PBKDF2.
- The session is kept in `localStorage` (`elan.session.v1`); signing out swaps back to the guest space without deleting the account.
- Signing in redirects to the timer, or back to the history page when arriving from `auth.html?next=historique.html`.

### Design & accessibility
- Original visual system: warm parchment palette, deep forest-green timer card, vermilion accent, changing accent per mode (focus / short / long). Fonts: **Fraunces** (display) and **DM Sans** (text), self-hosted WOFF2 with their OFL licences in `public/assets/fonts/`.
- Mobile-first responsive layout: single column on phones, two-column workspace on desktop, collapsible labels in the header, horizontally scrollable chart when needed.
- Semantic landmarks (`header`, `nav`, `main`, `aside`, `footer`), a skip link, one `h1` per page, labelled forms, native `<dialog>` modals with backdrop click and Escape, visible focus rings, `aria-pressed` / `aria-expanded` / `aria-current` / `role="switch"` states, and `prefers-reduced-motion` support.
- No external network requests at runtime: fonts, styles, scripts and images are all local.

---

## Project structure

```text
.
├── package.json              # npm scripts; no runtime dependencies
├── package-lock.json         # generated by npm install
├── Staticfile                # Wasmer static-site descriptor (root: public)
├── settings/
│   └── config.toml           # Wasmer static server configuration
├── .env.example              # safe placeholders (no secrets)
├── .gitignore
├── README.md
├── scripts/
│   ├── serve.mjs             # zero-dependency local static dev server
│   └── check.mjs             # project quality/consistency checks
└── public/                   # everything that is deployed
    ├── index.html            # timer page
    ├── historique.html       # history & statistics page
    ├── auth.html             # local account page
    ├── 404.html
    ├── 50x.html
    ├── site.webmanifest
    └── assets/
        ├── css/styles.css
        ├── fonts/            # Fraunces + DM Sans (WOFF2 + OFL licences)
        ├── img/              # favicon.svg, icon.svg, og-cover.png
        └── js/
            ├── store.js      # storage, data normalization, dates, auth, validators
            ├── audio.js      # Web Audio ambient textures and chimes
            ├── ui.js         # header account menu, dialogs, toasts, flash messages
            ├── timer.js      # timer engine, goal, tasks, week strip, settings, sounds
            ├── history.js    # statistics, chart buckets, journal
            └── auth.js       # sign-in / sign-up UI
```

### Data stored in the browser

| Key | Contents |
| --- | --- |
| `elan.accounts.v1` | Local accounts: id, name, e-mail, salt, password hash, creation date. |
| `elan.session.v1` | Currently signed-in local account. |
| `elan.data.guest.v1` | Timer, settings, ambient preferences, tasks and sessions for the guest space. |
| `elan.data.<userId>.v1` | Same structure, scoped to a local account. |
| `elan.flash.v1` | One-shot message shown after a redirect (`sessionStorage`). |

Clearing site data in the browser erases everything, including local accounts. Use **Réglages → Exporter en JSON** for a backup of tasks/sessions/settings (the export does not include account credentials).

---

## Deploying to Wasmer Edge

The repository root is already a valid Wasmer static-site project, mirroring the official static-website template layout:

- `Staticfile` → `root: public`
- `settings/config.toml` → listens on `::` port `8080`, serves `/public`, enables compression, cache-control and security headers, disables directory listing, and maps `./404.html` / `./50x.html` as error pages.

With the [Wasmer CLI](https://wasmer.io/) installed and logged in:

```bash
wasmer deploy
```

Follow the prompts (app name, owner). To try the production setup locally with the Wasmer runtime:

```bash
wasmer run .
```

The app is then served on port `8080`. Any other static host (Netlify, Cloudflare Pages, GitHub Pages, nginx, S3…) works too: publish the `public/` directory. On hosts that do not add `.html` automatically, keep the existing `.html` links as they are — they are used throughout the app.

### Before production

1. **Open Graph / Twitter URLs** — every page currently uses `https://elan.example.com` as a placeholder in `og:image`, `og:url`, `twitter:image` (and `og:url` on subpages). Replace it with your real HTTPS origin. `public/assets/img/og-cover.png` is an original 1200×630 cover you can keep or swap. Because this is a static site, the meta tags are edited directly in the HTML files (search for `elan.example.com`).
2. **Robots / canonical (optional)** — add a `robots.txt`, `sitemap.xml` and canonical links once you know your final URLs. `404.html` and `50x.html` already carry `meta name="robots" content="noindex"`.
3. **Caching** — `settings/config.toml` leaves Wasmer's cache-control headers enabled; on other hosts, serve hashed or versioned assets with long cache lifetimes and HTML with a short one if you change files often.
4. **HTTPS** — required for Web Crypto (`crypto.subtle`) and Notification permissions. `localhost` is treated as a secure context by browsers.
5. **Real accounts / sync** — local accounts are device-scoped and are **not** a substitute for server-side authentication. They store salted PBKDF2 hashes in `localStorage`, which any script running on the page (or anyone with access to the browser profile) can read or overwrite. If you later need multi-device sync or real security, add a backend (the `.env.example` lists commented Supabase placeholders) and replace the `signUp` / `signIn` / `loadData` / `saveData` functions in `public/assets/js/store.js`.
6. **Fonts** — Fraunces and DM Sans are SIL Open Font License 1.1; the licence texts ship in `public/assets/fonts/`. Keep them if you redistribute the fonts.
7. **Notifications** — the system notification icon points to `assets/img/favicon.svg`; replace it if you change branding.

---

## Quality checks

`npm run check` verifies:

- required project files exist (`package.json`, `README.md`, `.env.example`, `Staticfile`, `settings/config.toml`, pages, CSS, JS, images);
- every HTML page declares `lang="fr"`, a meta description, `og:title`, an `h1`, `alt` attributes on images, and a unique `<title>`;
- every local `href`/`src` target exists and no external `http(s)` resources are referenced;
- each JS module passes `node --check`, relative imports resolve, `eval`/`new Function` are absent, and no hard-coded secret patterns are found;
- every CSS `url(...)` and `@import` resolves locally.

Manual smoke tests covered in development: timer start/pause/resume/reset/skip across modes, completion logging (including expired sessions), auto-start, task CRUD + undo, settings validation and persistence, ambient toggles/volume, history ranges/chart/journal/delete + undo, account sign-up → guest data migration → sign-out → sign-in, validation errors, keyboard shortcuts, 404 page, and layout from 360 px phones up to desktop widths.

---

## Notes & limitations

- Everything is client-side: data does not sync between browsers, devices or profiles, and clearing site data removes it.
- The timer relies on `Date.now()` and continues across reloads/tab suspension; if the device clock is changed manually, remaining time follows that change.
- Ambient sounds and chimes require a user gesture before the browser allows audio; completion chimes respect the *Carillon de fin de session* setting.
- The screenshot-friendly “reference” inspiration is limited to the general category (Pomodoro timer with history and account pages); no reference code, copy, assets or visual identity were reused.
- Images are limited to SVGs and one PNG OG cover; everything is local, so the site works offline after the first load (no service worker is registered).
