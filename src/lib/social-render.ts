// Motor de dibujo de los diseños para redes sociales de VotaCOAC.
// Todo se dibuja en el navegador con <canvas>: no se sube nada a ningún servicio
// y no se publica nada automáticamente.

export type SocialFormat = 'post' | 'story' | 'landscape';
export const socialFormats: Record<SocialFormat, { width: number; height: number; label: string; hint: string }> = {
  post: { width: 1080, height: 1350, label: 'Instagram vertical', hint: '1080 × 1350' },
  story: { width: 1080, height: 1920, label: 'Stories', hint: '1080 × 1920' },
  landscape: { width: 1920, height: 1080, label: 'Horizontal', hint: '1920 × 1080' },
};

export interface DesignRow { rank?: string; label: string; detail?: string; value?: string; color?: string; bar?: number }
export interface DesignBlock { title: string; color: string; rows: DesignRow[] }
export interface DesignStat { label: string; value: string; color?: string }
export interface DesignHero { name: string; color: string; eyebrow?: string; lines: string[]; badge?: string }
export interface DesignSpec {
  kicker: string;
  title: string;
  subtitle?: string;
  hero?: DesignHero;
  stats?: DesignStat[];
  rows?: DesignRow[];
  blocks?: DesignBlock[];
  /** Aviso corto al pie del panel, por ejemplo «Veredicto popular, no es el fallo oficial». */
  note?: string;
  /** Mensaje cuando todavía no hay datos suficientes. */
  empty?: string;
  accent?: string;
}

export const brand = { blue: '#3B84FA', navy: '#171344', cream: '#FFFDF7', paper: '#FBF8F2', yellow: '#F2BE26', fuchsia: '#C92168', green: '#8BD557', orange: '#FF7B2E', muted: '#5F5B7A' };
const display = '"Bricolage Grotesque", Outfit, sans-serif';
const body = '"DM Sans", sans-serif';

export async function ensureFonts() {
  if (typeof document === 'undefined' || !document.fonts) return;
  await Promise.all([`800 40px ${display}`, `700 40px ${display}`, `400 20px ${body}`, `600 20px ${body}`, `700 20px ${body}`, `italic 400 40px "Instrument Serif"`].map(font => document.fonts.load(font).catch(() => undefined)));
  await document.fonts.ready;
}

type Ctx = CanvasRenderingContext2D;
const rounded = (c: Ctx, x: number, y: number, w: number, h: number, r: number) => { const radius = Math.min(r, w / 2, h / 2); c.beginPath(); c.moveTo(x + radius, y); c.arcTo(x + w, y, x + w, y + h, radius); c.arcTo(x + w, y + h, x, y + h, radius); c.arcTo(x, y + h, x, y, radius); c.arcTo(x, y, x + w, y, radius); c.closePath(); };
export function wrapText(c: Ctx, text: string, max: number): string[] {
  const output: string[] = []; let line = '';
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const next = line ? `${line} ${word}` : word;
    if (line && c.measureText(next).width > max) { output.push(line); line = word; } else line = next;
  }
  if (line) output.push(line);
  return output.length ? output : [''];
}
/** Reduce el tamaño de letra hasta que el texto cabe en el número de líneas indicado. */
function fitText(c: Ctx, text: string, max: number, maxLines: number, size: number, min: number, weight: string, family: string) {
  let current = size; let lines: string[] = [];
  for (; current >= min; current -= 2) { c.font = `${weight} ${current}px ${family}`; lines = wrapText(c, text, max); if (lines.length <= maxLines && lines.every(l => c.measureText(l).width <= max)) break; }
  if (lines.length > maxLines) { lines = lines.slice(0, maxLines); lines[maxLines - 1] = ellipsis(c, lines[maxLines - 1] + '…', max); }
  return { size: Math.max(current, min), lines };
}
function ellipsis(c: Ctx, text: string, max: number) { if (c.measureText(text).width <= max) return text; let value = text.replace(/…$/, ''); while (value.length > 1 && c.measureText(value + '…').width > max) value = value.slice(0, -1); return value.trimEnd() + '…'; }
const readable = (hex: string) => { const n = parseInt(hex.replace('#', ''), 16); const r = n >> 16 & 255, g = n >> 8 & 255, b = n & 255; return (r * 299 + g * 587 + b * 114) / 1000 > 150 ? brand.navy : '#FFFFFF'; };

function seeded(seed: number) { let value = seed; return () => { value = (value * 9301 + 49297) % 233280; return value / 233280; }; }

function drawBackdrop(c: Ctx, W: number, H: number, accent: string) {
  c.fillStyle = brand.blue; c.fillRect(0, 0, W, H);
  // Brillo suave y confeti discreto, siempre igual para que el resultado sea estable.
  const glow = c.createRadialGradient(W * 0.85, H * 0.08, 10, W * 0.85, H * 0.08, Math.max(W, H) * 0.7);
  glow.addColorStop(0, 'rgba(255,255,255,0.22)'); glow.addColorStop(1, 'rgba(255,255,255,0)'); c.fillStyle = glow; c.fillRect(0, 0, W, H);
  const random = seeded(W * 7 + H); const confetti = [brand.yellow, brand.fuchsia, '#FFFFFF', brand.green, brand.orange];
  for (let i = 0; i < 46; i++) { c.save(); c.globalAlpha = 0.35; c.fillStyle = confetti[i % confetti.length]; c.translate(random() * W, random() * H); c.rotate(random() * Math.PI); c.fillRect(-7, -3, 14, 6); c.restore(); }
  // Banderines del Falla.
  const flag = Math.round(W / 18); const flags = [brand.yellow, brand.fuchsia, '#FFFFFF', brand.green, brand.orange];
  c.strokeStyle = 'rgba(23,19,68,0.35)'; c.lineWidth = 3; c.beginPath(); c.moveTo(0, 6); c.quadraticCurveTo(W / 2, 26, W, 6); c.stroke();
  for (let i = 0; i * flag < W; i++) { const x = i * flag; const sag = 6 + Math.sin((x / W) * Math.PI) * 18; c.fillStyle = flags[i % flags.length]; c.beginPath(); c.moveTo(x + 6, sag); c.lineTo(x + flag - 6, sag); c.lineTo(x + flag / 2, sag + flag * 0.8); c.closePath(); c.fill(); }
  c.fillStyle = accent; c.fillRect(0, H - 14, W, 14);
}

function drawWordmark(c: Ctx, x: number, y: number, size: number) {
  c.textBaseline = 'alphabetic'; c.font = `800 ${size}px ${display}`; c.fillStyle = '#FFFFFF'; c.fillText('vota', x, y);
  let offset = c.measureText('vota').width; c.fillStyle = brand.yellow; c.fillText('COAC', x + offset, y); offset += c.measureText('COAC').width; c.fillStyle = brand.fuchsia; c.fillText('.', x + offset, y);
  return offset + c.measureText('.').width;
}

function drawPill(c: Ctx, text: string, x: number, y: number, size: number, fill: string, align: 'left' | 'right' = 'left') {
  c.font = `800 ${size}px ${body}`; const w = c.measureText(text).width + size * 1.4; const h = size * 1.9; const left = align === 'right' ? x - w : x;
  c.fillStyle = fill; rounded(c, left, y, w, h, h / 2); c.fill(); c.fillStyle = readable(fill); c.textBaseline = 'middle'; c.fillText(text, left + size * 0.7, y + h / 2 + 1); c.textBaseline = 'alphabetic';
  return w;
}

interface Box { x: number; y: number; w: number; h: number }

function drawHero(c: Ctx, hero: DesignHero, box: Box, scale: number) {
  let y = box.y + 30 * scale; const pad = 44 * scale; const inner = box.w - pad * 2;
  if (hero.badge) { drawPill(c, hero.badge, box.x + pad, y, 22 * scale, hero.badge.includes('DIRECTO') ? '#E5243B' : brand.navy); y += 70 * scale; }
  if (hero.eyebrow) { c.font = `800 ${26 * scale}px ${body}`; c.fillStyle = hero.color === brand.yellow ? brand.navy : hero.color; c.fillText(hero.eyebrow.toUpperCase(), box.x + pad, y + 26 * scale); y += 52 * scale; }
  const linesSpace = hero.lines.length * 46 * scale; const available = box.y + box.h - y - linesSpace - 40 * scale;
  const maxLines = Math.max(1, Math.min(4, Math.floor(available / (90 * scale))));
  const fit = fitText(c, hero.name, inner, maxLines, 92 * scale, 40 * scale, '800', display);
  c.fillStyle = brand.navy; c.font = `800 ${fit.size}px ${display}`;
  for (const line of fit.lines) { y += fit.size * 1.02; c.fillText(line, box.x + pad, y); }
  y += 26 * scale; c.fillStyle = hero.color; rounded(c, box.x + pad, y, 120 * scale, 10 * scale, 5 * scale); c.fill(); y += 34 * scale;
  c.font = `500 ${30 * scale}px ${body}`; c.fillStyle = brand.muted;
  for (const line of hero.lines) { const text = ellipsis(c, line, inner); y += 44 * scale; if (y > box.y + box.h - 16 * scale) break; c.fillText(text, box.x + pad, y); }
  return y;
}

function drawStats(c: Ctx, stats: DesignStat[], box: Box, scale: number) {
  const columns = stats.length <= 3 ? stats.length : box.w > 1100 ? Math.min(4, stats.length) : 2; const gap = 18 * scale;
  const rowsCount = Math.ceil(stats.length / columns); const cellW = (box.w - gap * (columns - 1)) / columns; const cellH = Math.min(200 * scale, (box.h - gap * (rowsCount - 1)) / rowsCount);
  stats.forEach((stat, i) => {
    const x = box.x + (i % columns) * (cellW + gap), y = box.y + Math.floor(i / columns) * (cellH + gap); const color = stat.color || brand.blue;
    c.fillStyle = '#FFFFFF'; rounded(c, x, y, cellW, cellH, 22 * scale); c.fill(); c.fillStyle = color; rounded(c, x, y, cellW, 10 * scale, 5 * scale); c.fill();
    const fit = fitText(c, stat.value, cellW - 40 * scale, 1, Math.min(76 * scale, cellH * 0.42), 28 * scale, '800', display);
    c.fillStyle = brand.navy; c.font = `800 ${fit.size}px ${display}`; c.fillText(fit.lines[0], x + 22 * scale, y + 26 * scale + fit.size);
    c.font = `600 ${22 * scale}px ${body}`; c.fillStyle = brand.muted; const labels = wrapText(c, stat.label, cellW - 40 * scale).slice(0, 2);
    labels.forEach((line, j) => c.fillText(line, x + 22 * scale, y + 64 * scale + fit.size + j * 28 * scale));
  });
  return box.y + rowsCount * (cellH + gap);
}

function drawRows(c: Ctx, rows: DesignRow[], box: Box, scale: number, compact = false) {
  if (!rows.length) return box.y;
  const gap = (compact ? 8 : 12) * scale; const ideal = (compact ? 70 : 100) * scale; const rowH = Math.max(46 * scale, Math.min(ideal, (box.h - gap * (rows.length - 1)) / rows.length));
  const big = rowH >= 80 * scale; const nameSize = Math.min(big ? 34 : 28, rowH / 2.6 / scale) * scale; const detailSize = Math.max(16, Math.min(22, rowH / 4 / scale)) * scale;
  rows.forEach((row, i) => {
    const y = box.y + i * (rowH + gap); const color = row.color || brand.blue;
    c.fillStyle = '#FFFFFF'; rounded(c, box.x, y, box.w, rowH, 18 * scale); c.fill();
    if (row.bar != null) { c.save(); rounded(c, box.x, y, box.w, rowH, 18 * scale); c.clip(); c.globalAlpha = 0.16; c.fillStyle = color; c.fillRect(box.x, y, box.w * Math.max(0, Math.min(1, row.bar)), rowH); c.restore(); }
    let x = box.x + 16 * scale;
    if (row.rank) { const size = rowH - 20 * scale; c.fillStyle = color; rounded(c, x, y + 10 * scale, size, size, 14 * scale); c.fill(); c.fillStyle = readable(color); c.font = `800 ${Math.min(36 * scale, size * 0.5)}px ${display}`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(row.rank, x + size / 2, y + rowH / 2 + 1); c.textAlign = 'left'; c.textBaseline = 'alphabetic'; x += size + 16 * scale; }
    else { c.fillStyle = color; rounded(c, x, y + 12 * scale, 8 * scale, rowH - 24 * scale, 4 * scale); c.fill(); x += 26 * scale; }
    let right = box.x + box.w - 22 * scale;
    if (row.value) { c.font = `800 ${Math.min(40 * scale, rowH * 0.42)}px ${display}`; c.fillStyle = brand.navy; c.textAlign = 'right'; c.textBaseline = 'middle'; c.fillText(row.value, right, y + rowH / 2 + 1); right -= c.measureText(row.value).width + 20 * scale; c.textAlign = 'left'; c.textBaseline = 'alphabetic'; }
    const width = right - x; const hasDetail = !!row.detail && rowH >= 58 * scale;
    c.fillStyle = brand.navy; let size = nameSize; c.font = `700 ${size}px ${display}`;
    while (size > nameSize * 0.7 && c.measureText(row.label).width > width) { size -= 1; c.font = `700 ${size}px ${display}`; }
    c.textBaseline = 'middle'; c.fillText(ellipsis(c, row.label, width), x, y + rowH / 2 - (hasDetail ? detailSize * 0.62 : 0));
    if (hasDetail) { c.font = `500 ${detailSize}px ${body}`; c.fillStyle = brand.muted; c.fillText(ellipsis(c, row.detail!, width), x, y + rowH / 2 + nameSize * 0.62); }
    c.textBaseline = 'alphabetic';
  });
  return box.y + rows.length * (rowH + gap);
}

function drawBlocks(c: Ctx, blocks: DesignBlock[], box: Box, scale: number) {
  const columns = blocks.length > 1 && box.w > 900 ? 2 : 1; const gap = 20 * scale; const rowsCount = Math.ceil(blocks.length / columns);
  const blockW = (box.w - gap * (columns - 1)) / columns; const head = 52 * scale; const maxRows = Math.max(1, ...blocks.map(b => b.rows.length));
  const natural = head + 28 * scale + maxRows * 78 * scale; const blockH = Math.min(natural, (box.h - gap * (rowsCount - 1)) / rowsCount);
  blocks.forEach((block, i) => {
    const x = box.x + (i % columns) * (blockW + gap), y = box.y + Math.floor(i / columns) * (blockH + gap);
    c.fillStyle = 'rgba(23,19,68,0.05)'; rounded(c, x, y, blockW, blockH, 22 * scale); c.fill();
    drawPill(c, block.title, x + 16 * scale, y + 14 * scale, 20 * scale, block.color);
    if (!block.rows.length) { c.font = `500 ${22 * scale}px ${body}`; c.fillStyle = brand.muted; c.fillText('Pendiente de datos', x + 22 * scale, y + head + 50 * scale); return; }
    drawRows(c, block.rows.map(r => ({ ...r, color: r.color || block.color })), { x: x + 12 * scale, y: y + head + 16 * scale, w: blockW - 24 * scale, h: blockH - head - 28 * scale }, scale, true);
  });
  return box.y + rowsCount * (blockH + gap);
}

/** Ajusta el panel a su contenido: primero mide en un lienzo auxiliar, después dibuja centrado en el hueco disponible. */
function drawPanelFitted(c: Ctx, spec: DesignSpec, box: Box, scale: number) {
  const scratch = document.createElement('canvas'); scratch.width = c.canvas.width; scratch.height = c.canvas.height;
  const bottom = drawPanel(scratch.getContext('2d')!, spec, box, scale);
  const pad = 28 * scale; const noteH = spec.note ? 54 * scale : 0;
  const wanted = Math.max(box.h * 0.45, bottom - box.y + pad + noteH + 8 * scale);
  const h = spec.empty ? Math.min(box.h, 520 * scale) : Math.min(box.h, wanted);
  drawPanel(c, spec, { ...box, y: box.y + (box.h - h) / 2, h }, scale);
}

function drawPanel(c: Ctx, spec: DesignSpec, box: Box, scale: number): number {
  let bottom = box.y;
  c.save(); c.shadowColor = 'rgba(23,19,68,0.28)'; c.shadowBlur = 40 * scale; c.shadowOffsetY = 16 * scale; c.fillStyle = brand.cream; rounded(c, box.x, box.y, box.w, box.h, 34 * scale); c.fill(); c.restore();
  const pad = 28 * scale; const noteH = spec.note ? 54 * scale : 0;
  const inner: Box = { x: box.x + pad, y: box.y + pad, w: box.w - pad * 2, h: box.h - pad * 2 - noteH };
  if (spec.empty) {
    c.fillStyle = brand.navy; const fit = fitText(c, spec.empty, inner.w - 40 * scale, 5, 44 * scale, 26 * scale, '700', display); c.font = `700 ${fit.size}px ${display}`;
    const start = inner.y + inner.h / 2 - (fit.lines.length * fit.size * 1.2) / 2; fit.lines.forEach((line, i) => c.fillText(line, inner.x + 20 * scale, start + (i + 1) * fit.size * 1.2));
  } else {
    let y = inner.y;
    if (spec.hero) { const heroH = spec.stats || spec.rows ? Math.min(inner.h * 0.58, 620 * scale) : inner.h; y = drawHero(c, spec.hero, { x: inner.x - pad, y, w: inner.w + pad * 2, h: heroH }, scale) + 26 * scale; }
    if (spec.stats?.length) y = drawStats(c, spec.stats, { x: inner.x, y, w: inner.w, h: spec.rows?.length ? Math.min(460 * scale, (inner.y + inner.h - y) * 0.5) : inner.y + inner.h - y }, scale) + 8 * scale;
    if (spec.rows?.length) y = drawRows(c, spec.rows, { x: inner.x, y, w: inner.w, h: inner.y + inner.h - y }, scale);
    if (spec.blocks?.length) y = drawBlocks(c, spec.blocks, { x: inner.x, y, w: inner.w, h: inner.y + inner.h - y }, scale);
    bottom = y;
  }
  if (spec.note) { c.font = `600 ${20 * scale}px ${body}`; c.fillStyle = brand.muted; c.fillText(ellipsis(c, spec.note, inner.w), inner.x, box.y + box.h - pad - 6 * scale); }
  return bottom;
}

export async function renderDesign(spec: DesignSpec, format: SocialFormat): Promise<HTMLCanvasElement> {
  await ensureFonts();
  const { width: W, height: H } = socialFormats[format]; const canvas = document.createElement('canvas'); canvas.width = W; canvas.height = H;
  const c = canvas.getContext('2d'); if (!c) throw new Error('Tu navegador no permite generar imágenes.');
  const accent = spec.accent || brand.yellow; drawBackdrop(c, W, H, accent);
  const scale = format === 'landscape' ? 0.9 : 1; const margin = format === 'landscape' ? 80 : 64;
  if (format === 'landscape') {
    const left = 640; drawWordmark(c, margin, 150, 58); drawPill(c, spec.kicker.toUpperCase(), margin, 196, 22, accent);
    const title = fitText(c, spec.title, left - margin - 20, 5, 82, 44, '800', display); c.fillStyle = '#FFFFFF'; c.font = `800 ${title.size}px ${display}`; let y = 300;
    for (const line of title.lines) { y += title.size * 1.04; c.fillText(line, margin, y); }
    if (spec.subtitle) { c.font = `500 28px ${body}`; c.fillStyle = 'rgba(255,255,255,0.88)'; for (const line of wrapText(c, spec.subtitle, left - margin - 20).slice(0, 3)) { y += 40; c.fillText(line, margin, y); } }
    drawFooter(c, margin, H - 60, left - margin, 'left');
    drawPanelFitted(c, spec, { x: left + 20, y: 90, w: W - left - 20 - margin, h: H - 90 - 70 }, scale);
  } else {
    const story = format === 'story'; const top = story ? 150 : 110;
    drawWordmark(c, margin, top, story ? 64 : 56); drawPill(c, spec.kicker.toUpperCase(), W - margin, top - (story ? 46 : 42), story ? 24 : 21, accent, 'right');
    const title = fitText(c, spec.title, W - margin * 2, story ? 3 : 2, story ? 96 : 80, 44, '800', display); c.fillStyle = '#FFFFFF'; c.font = `800 ${title.size}px ${display}`; let y = top + (story ? 50 : 30);
    for (const line of title.lines) { y += title.size * 1.04; c.fillText(line, margin, y); }
    if (spec.subtitle) { c.font = `500 ${story ? 32 : 28}px ${body}`; c.fillStyle = 'rgba(255,255,255,0.9)'; for (const line of wrapText(c, spec.subtitle, W - margin * 2).slice(0, 2)) { y += story ? 46 : 40; c.fillText(line, margin, y); } }
    const panelTop = y + (story ? 50 : 36); const footer = story ? 210 : 120;
    drawPanelFitted(c, spec, { x: margin - 20, y: panelTop, w: W - (margin - 20) * 2, h: H - panelTop - footer }, scale);
    drawFooter(c, margin, H - (story ? 120 : 52), W - margin * 2, 'split');
  }
  return canvas;
}

function drawFooter(c: Ctx, x: number, y: number, width: number, mode: 'left' | 'split') {
  c.font = `800 38px ${display}`; c.fillStyle = '#FFFFFF'; c.fillText('votacoac.es', x, y);
  c.font = `600 22px ${body}`; c.fillStyle = 'rgba(255,255,255,0.92)';
  if (mode === 'split') { c.textAlign = 'right'; c.fillText('con @carnavalinense', x + width, y - 4); c.textAlign = 'left'; }
  else c.fillText('con @carnavalinense · COAC 2027', x, y + 34);
}

export async function canvasBlob(canvas: HTMLCanvasElement) {
  return new Promise<Blob>((resolve, reject) => canvas.toBlob(value => value ? resolve(value) : reject(new Error('No se ha podido generar el archivo.')), 'image/png'));
}
export async function downloadCanvas(canvas: HTMLCanvasElement, filename: string) {
  const blob = await canvasBlob(canvas); const url = URL.createObjectURL(blob); const anchor = document.createElement('a');
  anchor.href = url; anchor.download = filename; document.body.appendChild(anchor); anchor.click(); anchor.remove(); setTimeout(() => URL.revokeObjectURL(url), 4000);
}
/** Abre el menú de compartir del móvil (Instagram, WhatsApp…). Si no existe, descarga el archivo. */
export async function shareCanvas(canvas: HTMLCanvasElement, filename: string, text = '') {
  const blob = await canvasBlob(canvas); const file = new File([blob], filename, { type: 'image/png' });
  if (navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file], title: 'VotaCOAC 2027', ...(text ? { text } : {}) }); return 'shared' as const; }
    catch (error) { if ((error as Error).name === 'AbortError') return 'cancelled' as const; }
  }
  await downloadCanvas(canvas, filename); return 'downloaded' as const;
}
