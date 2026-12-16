#!/usr/bin/env node
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { dirname, extname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const PUBLIC = join(ROOT, 'public');
const problems = [];
const notes = [];

function fail(message) {
  problems.push(message);
}

function walk(dir) {
  return readdirSync(dir).flatMap((entry) => {
    const full = join(dir, entry);
    return statSync(full).isDirectory() ? walk(full) : [full];
  });
}

const required = [
  'package.json',
  'README.md',
  '.env.example',
  'Staticfile',
  'settings/config.toml',
  'scripts/serve.mjs',
  'public/index.html',
  'public/historique.html',
  'public/auth.html',
  'public/404.html',
  'public/50x.html',
  'public/assets/css/styles.css',
  'public/assets/img/favicon.svg',
  'public/assets/img/og-cover.png',
  'public/assets/img/icon.svg',
];
for (const file of required) {
  if (!existsSync(join(ROOT, file))) fail(`Fichier requis manquant : ${file}`);
}

const files = walk(PUBLIC);
const htmlFiles = files.filter((file) => extname(file) === '.html');
const jsFiles = files.filter((file) => extname(file) === '.js');
const cssFiles = files.filter((file) => extname(file) === '.css');

const titles = new Set();
for (const file of htmlFiles) {
  const rel = relative(ROOT, file);
  const html = readFileSync(file, 'utf8');
  for (const match of html.matchAll(/<title>([^<]+)<\/title>/gi)) {
    if (titles.has(match[1])) fail(`Titre dupliqué : « ${match[1]} » (${rel})`);
    titles.add(match[1]);
  }
  if (!/<html[^>]+lang="fr"/i.test(html)) fail(`Langue française manquante : ${rel}`);
  if (!/<meta[^>]+name="description"[^>]+content="[^"]+"/i.test(html)) fail(`Meta description manquante : ${rel}`);
  if (!/<meta[^>]+property="og:title"[^>]+content="[^"]+"/i.test(html)) fail(`Balise og:title manquante : ${rel}`);
  if (!/<h1[\s>]/i.test(html)) fail(`Titre h1 manquant : ${rel}`);
  if (/<img(?![^>]*\balt=)/i.test(html)) fail(`Image sans attribut alt : ${rel}`);

  for (const match of html.matchAll(/(?:href|src)="([^"]+)"/gi)) {
    const ref = match[1];
    if (/^(https?:|mailto:|tel:|data:|#|javascript:)/i.test(ref)) {
      if (/^https?:/i.test(ref)) fail(`Ressource externe inattendue dans ${rel} : ${ref}`);
      continue;
    }
    const clean = ref.split('#')[0].split('?')[0];
    if (!clean) continue;
    const target = clean.startsWith('/') ? join(PUBLIC, clean) : resolve(dirname(file), clean);
    if (!existsSync(target)) fail(`Lien ou ressource introuvable dans ${rel} : ${ref}`);
  }
}

for (const file of jsFiles) {
  const rel = relative(ROOT, file);
  try {
    execFileSync(process.execPath, ['--check', file], { stdio: 'pipe' });
  } catch (error) {
    fail(`Erreur de syntaxe JavaScript dans ${rel} :\n${error.stderr?.toString() ?? error.message}`);
  }
  const source = readFileSync(file, 'utf8');
  for (const match of source.matchAll(/(?:from|import)\s*['"](\.[^'"]+)['"]/g)) {
    const target = resolve(dirname(file), match[1]);
    if (!existsSync(target)) fail(`Import introuvable dans ${rel} : ${match[1]}`);
  }
  if (/\b(?:eval|new Function)\s*\(/.test(source)) fail(`Usage de eval détecté dans ${rel}`);
  if (/(?:password|secret|api[_-]?key)\s*[:=]\s*['"][^'"]{6,}['"]/i.test(source)) {
    notes.push(`Vérifie qu'aucun secret n'est présent dans ${rel}`);
  }
}

for (const file of cssFiles) {
  const rel = relative(ROOT, file);
  const css = readFileSync(file, 'utf8');
  for (const match of css.matchAll(/url\((['"]?)([^)'"]+)\1\)/g)) {
    const ref = match[2];
    if (/^(data:|https?:)/i.test(ref)) {
      if (/^https?:/i.test(ref)) fail(`Ressource externe inattendue dans ${rel} : ${ref}`);
      continue;
    }
    const target = ref.startsWith('/') ? join(PUBLIC, ref) : resolve(dirname(file), ref.split('#')[0]);
    if (!existsSync(target)) fail(`Ressource CSS introuvable dans ${rel} : ${ref}`);
  }
  if (/@import\s+url\(\s*['"]?https?:/i.test(css)) fail(`Import CSS externe dans ${rel}`);
}

if (problems.length) {
  console.error(`\n${problems.length} problème(s) détecté(s) :\n`);
  for (const problem of problems) console.error(` - ${problem}`);
  process.exit(1);
}

for (const note of notes) console.log(`Note : ${note}`);
console.log(`OK — ${htmlFiles.length} pages HTML, ${jsFiles.length} modules JS et ${cssFiles.length} feuille(s) CSS validés.`);
