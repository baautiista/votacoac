#!/usr/bin/env node
// Read-only check of the PUBLISHED site, before and after a deploy. It only sends GET requests:
// it never logs in, votes or writes anything.
//   node rehearsal/verify-production.mjs [--url https://votacoac.es] [--expect-schema 4] [--screens carpeta]
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
import path from 'node:path';

const arg = (name, fallback) => { const i = process.argv.indexOf('--' + name); return i > 0 ? process.argv[i + 1] : fallback; };
const base = arg('url', 'https://votacoac.es').replace(/\/$/, '');
const expectSchema = arg('expect-schema', null); const screens = arg('screens', null);
let failures = 0; const results = [];
const check = (ok, label, detail = '') => { results.push({ ok: !!ok, label, detail }); if (!ok) failures++; console.log(`${ok ? '✓' : '✗'} ${label}${detail ? ' · ' + detail : ''}`); };
const get = async p => { const t = performance.now(); try { const r = await fetch(base + p, { signal: AbortSignal.timeout(15000) }); const text = await r.text(); let data = text; try { data = JSON.parse(text); } catch {} return { status: r.status, data, headers: r.headers, ms: Math.round(performance.now() - t) }; } catch (e) { return { status: 0, error: String(e), ms: Math.round(performance.now() - t) }; } };

console.log(`Comprobación de solo lectura de ${base}\n`);
const home = await get('/');
check(home.status === 200 && /votaCOAC|VotaCOAC/i.test(home.data), 'la portada carga', `${home.ms} ms`);
const health = await get('/api/health');
check(health.status === 200 && health.data.ok, 'el servidor y la base de datos responden', `esquema ${health.data?.schema} · ${health.ms} ms`);
if (expectSchema) check(String(health.data?.schema) === String(expectSchema), `migraciones aplicadas hasta el esquema ${expectSchema}`);
const state = await get('/api/state');
const catalog = state.data?.catalog;
check(state.status === 200 && catalog, 'el estado público responde', `${state.ms} ms · ${Math.round(JSON.stringify(state.data || '').length / 1024)} KB`);
if (catalog) {
  check(catalog.edition?.demo === false, 'la edición publicada es la real, no la demostración', catalog.edition?.name);
  check(!/ensayo/i.test(catalog.edition?.name + catalog.edition?.notice), 'no hay rastro del entorno de ensayo');
  const perfs = catalog.sessions.flatMap(s => s.performances);
  check(perfs.length > 0, 'calendario cargado', `${catalog.groups.length} agrupaciones · ${catalog.sessions.length} sesiones · ${perfs.length} actuaciones`);
  const ids = catalog.groups.map(g => g.id); check(new Set(ids).size === ids.length, 'sin agrupaciones duplicadas');
  const first = perfs.map(p => Date.parse(p.actTime)).sort((a, b) => a - b)[0];
  check(Number.isFinite(first), 'primera actuación', new Date(first).toLocaleString('es-ES', { timeZone: 'Europe/Madrid' }) + ' (hora de Madrid)');
  check(state.data?.competition?.config?.stage === 'antes', 'la web está en modo previo al concurso', `stage = ${state.data?.competition?.config?.stage}`);
  check(!JSON.stringify(state.data).includes('fantasy') || state.data?.competition?.config?.modules?.fantasy !== true, 'Fantasy no aparece activo');
  check((state.data?.counts?.votes ?? 0) >= 0, 'votos registrados en producción', String(state.data?.counts?.votes));
}
const live = await get('/api/live');
if (live.status === 404) check(false, 'existe el estado del directo (/api/live)', 'la versión publicada todavía no tiene el directo');
else {
  check(live.status === 200, 'el estado del directo responde', `${live.ms} ms · caché ${live.headers?.get('cache-control')}`);
  check(live.data?.contest?.started === false, 'VOTACIONES CERRADAS: el concurso no está iniciado', `started = ${live.data?.contest?.started}`);
  check((live.data?.openPerformances || []).length === 0, 'ninguna actuación con votación abierta', JSON.stringify(live.data?.openPerformances || []));
  check(!!live.data?.contest?.startsAt, 'cuenta atrás con fecha real', live.data?.contest?.startsAt);
}
for (const p of ['/manifest.webmanifest', '/sw.js']) { const r = await get(p); check(r.status === 200, `PWA: ${p}`, String(r.status)); }
const admin = await get('/api/admin/live'); check([401, 403].includes(admin.status), 'el panel del directo exige ser administrador', String(admin.status));

if (screens) {
  const { chromium, devices } = createRequire(import.meta.url)('playwright');
  mkdirSync(screens, { recursive: true }); const browser = await chromium.launch();
  for (const [name, opts] of [['movil', devices['iPhone 13']], ['ordenador', { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 }]]) {
    const ctx = await browser.newContext(opts); const page = await ctx.newPage(); const errors = []; page.on('pageerror', e => errors.push(String(e)));
    await page.goto(base + '/', { waitUntil: 'networkidle' }); await page.waitForTimeout(1500);
    const file = path.join(screens, `produccion-portada-${name}.png`); await page.screenshot({ path: file });
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
    check(!overflow && !errors.length, `portada en ${name} sin errores ni desplazamiento horizontal`, path.basename(file) + (errors.length ? ' · ' + errors[0] : ''));
    await ctx.close();
  }
  await browser.close();
}
console.log(failures ? `\n${failures} comprobaciones fallidas de ${results.length}.` : `\nLas ${results.length} comprobaciones han pasado.`);
process.exit(failures ? 1 : 0);
