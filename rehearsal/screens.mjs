#!/usr/bin/env node
// Real screenshots of the rehearsal build (mobile and desktop) before and during a contest night.
// Uses the private rehearsal server only. Run after seed.mjs + server.mjs:
//   node rehearsal/screens.mjs --out /path/to/folder [--phase antes|directo|admin|all]
import { createRequire } from 'node:module';
const { chromium, devices } = createRequire(import.meta.url)('playwright');
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const arg = (name, fallback) => { const i = process.argv.indexOf('--' + name); return i > 0 ? process.argv[i + 1] : fallback; };
const base = arg('target', 'http://localhost:8787'); const out = arg('out', path.join(root, 'rehearsal/results/capturas')); const phase = arg('phase', 'all');
if (!/^http:\/\/(localhost|127\.0\.0\.1)/.test(base)) { console.error('Solo contra el ensayo local.'); process.exit(1); }
mkdirSync(out, { recursive: true });
const fans = JSON.parse(readFileSync(path.join(root, 'rehearsal/.data/fans.json'), 'utf8')).fans;
const ADMIN = { email: 'admin@ensayo.votacoac.test', name: 'Administración ensayo', password: 'Ensayo-Admin-2027-largo' };
const post = (url, body, headers = {}) => fetch(base + url, { method: 'POST', headers: { origin: base, 'content-type': 'application/json', 'x-requested-with': 'VotaCOAC', ...headers }, body: JSON.stringify(body) });
let res = await post('/api/auth/login', ADMIN); if (res.status !== 200) res = await post('/api/auth/register', ADMIN, { 'oai-authenticated-user-email': ADMIN.email });
const ownerCookie = res.headers.getSetCookie()[0].split(';')[0];
const control = async (action, extra = {}) => { const cur = await (await fetch(base + '/api/admin/live', { headers: { cookie: ownerCookie } })).json(); return post('/api/admin/live', { action, revision: cur.revision, ...extra }, { cookie: ownerCookie }); };
const cookieFor = value => { const [name, v] = value.split('='); return { name, value: v, domain: 'localhost', path: '/', secure: true, httpOnly: true, sameSite: 'Lax' }; };

const browser = await chromium.launch();
const shots = [];
async function capture(name, { mobile = true, cookie, hash = '', action, full = false } = {}) {
  const context = await browser.newContext(mobile ? { ...devices['iPhone 13'] } : { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
  if (cookie) await context.addCookies([cookieFor(cookie)]);
  const page = await context.newPage(); const errors = [];
  page.on('pageerror', e => errors.push(String(e))); page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(base + '/' + (hash ? '#' + hash : ''), { waitUntil: 'networkidle' });
  await page.waitForTimeout(1500);
  if (action) await action(page);
  const file = path.join(out, `${name}-${mobile ? 'movil' : 'ordenador'}.png`);
  await page.screenshot({ path: file, fullPage: full });
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
  shots.push({ file, errors: errors.filter(e => !/favicon|Failed to load resource.*(404|401)/.test(e)), horizontalOverflow: overflow });
  console.log(`${overflow ? '⚠ desbordamiento horizontal' : '✓'} ${path.basename(file)}${errors.length ? ' · errores: ' + errors.slice(0, 2).join(' | ') : ''}`);
  await context.close();
}
const blocked = [];
const clickText = async (page, re) => { const el = page.getByRole('button', { name: re }).first(); if (!(await el.count())) return false; try { await el.click({ timeout: 4000 }); } catch (e) { const by = /<([^>]+)>…<\/\w+> from .* intercepts pointer events/.exec(String(e))?.[1] || 'otro elemento'; blocked.push(`${re}: tapado por ${by}`); console.log(`  ⚠ no se puede pulsar ${re}: lo tapa <${by}>`); return false; } await page.waitForTimeout(1200); return true; };

if (phase === 'antes' || phase === 'all') {
  await capture('01-portada-antes'); await capture('01-portada-antes', { mobile: false });
  await capture('02-portada-completa-antes', { full: true });
  await capture('03-funciones', { hash: 'funciones' });
}
if (phase === 'directo' || phase === 'all') {
  const state = await (await fetch(base + '/api/state')).json(); const first = state.catalog.sessions.find(s => s.performances.length);
  await control('start_contest', { confirm: 'INICIAR COAC 2027' }); await control('start_session', { sessionId: first.id }); await control('next');
  await new Promise(r => setTimeout(r, 2500));
  await capture('04-portada-directo', { cookie: fans[0].cookie }); await capture('04-portada-directo', { mobile: false, cookie: fans[0].cookie });
  await capture('05-voto-apto-confirmado', { cookie: fans[1].cookie, action: page => clickText(page, /^\s*apto\s*$/i) });
  await capture('06-modo-jurado', { cookie: fans[2].cookie, action: page => clickText(page, /jurado/i) });
  await capture('07-directo', { hash: 'directo', cookie: fans[0].cookie });
  await capture('08-clasificaciones', { hash: 'rankings', cookie: fans[0].cookie });
}
if (phase === 'admin' || phase === 'all') {
  const tab = re => async page => { const nav = page.locator('.admin-nav button, .admin-nav a', { hasText: re }).first(); if (await nav.count()) { await nav.click({ timeout: 4000 }).catch(e => blocked.push(`${re}: ${String(e).slice(0, 80)}`)); await page.waitForTimeout(1500); return; } await clickText(page, re) || await page.getByText(re).first().click({ timeout: 4000 }).catch(() => {}); await page.waitForTimeout(1500); };
  await capture('09-panel-directo', { hash: 'admin', cookie: ownerCookie, action: tab(/directo/i) });
  await capture('09-panel-directo', { hash: 'admin', cookie: ownerCookie, mobile: false, action: tab(/directo/i) });
  await capture('10-panel-seguimiento', { hash: 'admin', cookie: ownerCookie, action: tab(/seguimiento/i) });
  await capture('11-disenos-redes', { hash: 'admin', cookie: ownerCookie, mobile: false, action: tab(/redes/i) });
}
await browser.close();
const bad = shots.filter(s => s.horizontalOverflow || s.errors.length);
if (blocked.length) console.log('Botones tapados:', blocked.join(' · '));
console.log(`\n${shots.length} capturas en ${out}. ${bad.length ? bad.length + ' con avisos.' : 'Sin errores de consola ni desbordamientos.'}`);
