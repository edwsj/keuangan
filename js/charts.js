// Tiny SVG charts: grouped columns and a single line. No dependencies.
// Marks follow fixed specs: columns <= 24px with 4px rounded tops, 2px gaps,
// 2px lines with ringed end-dots, hairline grid, one tooltip per x position.
import { moneyShort, money } from './ui.js';

const NS = 'http://www.w3.org/2000/svg';
const PAD = { top: 12, right: 10, bottom: 26, left: 44 };

function niceTicks(min, max, count = 4) {
  if (min === max) max = min + 1;
  const span = max - min;
  const raw = span / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw);
  const lo = Math.floor(min / step) * step;
  const hi = Math.ceil(max / step) * step;
  const ticks = [];
  for (let v = lo; v <= hi + step / 2; v += step) ticks.push(Math.round(v));
  return ticks;
}

function el(tag, attrs = {}, parent) {
  const n = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
  parent && parent.appendChild(n);
  return n;
}

/** Column with a 4px rounded data-end and a square baseline end. Works for negative values too. */
function columnPath(x, w, y0, y1) {
  const r = Math.min(4, w / 2, Math.abs(y1 - y0));
  if (y1 <= y0) {
    return `M${x},${y0} V${y1 + r} Q${x},${y1} ${x + r},${y1} H${x + w - r} Q${x + w},${y1} ${x + w},${y1 + r} V${y0} Z`;
  }
  return `M${x},${y0} V${y1 - r} Q${x},${y1} ${x + r},${y1} H${x + w - r} Q${x + w},${y1} ${x + w},${y1 - r} V${y0} Z`;
}

function legend(series) {
  const d = document.createElement('div');
  d.className = 'chart-legend';
  for (const s of series) {
    const item = document.createElement('span');
    const key = document.createElement('i');
    key.style.background = `var(${s.color})`;
    item.append(key, document.createTextNode(s.name));
    d.appendChild(item);
  }
  return d;
}

function setupTooltip(wrap) {
  const tip = document.createElement('div');
  tip.className = 'chart-tip';
  tip.hidden = true;
  wrap.appendChild(tip);
  return {
    show(x, title, rows) {
      tip.replaceChildren();
      const h = document.createElement('div');
      h.className = 'tt';
      h.textContent = title;
      tip.appendChild(h);
      for (const r of rows) {
        const line = document.createElement('div');
        line.className = 'tr';
        const key = document.createElement('i');
        if (r.color) key.style.background = `var(${r.color})`;
        else key.className = 'none';
        const v = document.createElement('b');
        v.textContent = r.value;
        const l = document.createElement('span');
        l.textContent = r.label;
        line.append(key, v, l);
        tip.appendChild(line);
      }
      tip.hidden = false;
      // Sit beside the hovered x (never on top of it), inside the chart.
      const w = wrap.clientWidth;
      const tw = tip.offsetWidth;
      const left = x > w / 2 ? x - tw - 14 : x + 14;
      tip.style.left = `${Math.max(0, Math.min(w - tw, left))}px`;
    },
    hide() { tip.hidden = true; },
  };
}

function frame(container, height) {
  container.replaceChildren();
  const wrap = document.createElement('div');
  wrap.className = 'chart-wrap';
  container.appendChild(wrap);
  const W = Math.max(260, container.clientWidth || 320);
  const svg = el('svg', { viewBox: `0 0 ${W} ${height}`, width: '100%', height, role: 'img' });
  wrap.appendChild(svg);
  return { wrap, svg, W, H: height };
}

function yAxis(svg, ticks, y, W) {
  const g = el('g', { class: 'axis' }, svg);
  for (const t of ticks) {
    el('line', { x1: PAD.left, x2: W - PAD.right, y1: y(t), y2: y(t), class: t === 0 ? 'zero' : 'grid' }, g);
    const lbl = el('text', { x: PAD.left - 6, y: y(t) + 4, 'text-anchor': 'end' }, g);
    lbl.textContent = moneyShort(t).replace(',0 ', ' ');
  }
}
function xLabels(svg, labels, xCenter, H, every = 1) {
  const g = el('g', { class: 'axis' }, svg);
  labels.forEach((l, i) => {
    if (i % every && i !== labels.length - 1) return;
    const t = el('text', { x: xCenter(i), y: H - 8, 'text-anchor': 'middle' }, g);
    t.textContent = l;
  });
}

/**
 * Grouped columns.
 * data: { labels: [...], titles: [...], series: [{ name, color: '--series-1', values: [...] }], extra?: (i) => [{label, value}] }
 */
export function columnChart(container, data, { height = 200, ariaLabel = '' } = {}) {
  const { wrap, svg, W, H } = frame(container, height);
  svg.setAttribute('aria-label', ariaLabel);
  if (data.series.length > 1) wrap.insertBefore(legend(data.series), svg);
  const n = data.labels.length;
  const all = data.series.flatMap((s) => s.values);
  const ticks = niceTicks(Math.min(0, ...all), Math.max(0, ...all));
  const lo = ticks[0], hi = ticks[ticks.length - 1];
  const plotH = H - PAD.top - PAD.bottom;
  const y = (v) => PAD.top + ((hi - v) / (hi - lo)) * plotH;
  const band = (W - PAD.left - PAD.right) / n;
  const gap = 2;
  const k = data.series.length;
  const barW = Math.min(24, (band * 0.7 - gap * (k - 1)) / k);
  const groupW = barW * k + gap * (k - 1);
  const xCenter = (i) => PAD.left + band * i + band / 2;
  yAxis(svg, ticks, y, W);

  const marks = el('g', {}, svg);
  data.series.forEach((s, si) => {
    s.values.forEach((v, i) => {
      if (!v) return;
      const x = xCenter(i) - groupW / 2 + si * (barW + gap);
      el('path', { d: columnPath(x, barW, y(0), y(v)), style: `fill:var(${s.color})` }, marks);
    });
  });
  xLabels(svg, data.labels, xCenter, H, n > 8 ? 2 : 1);

  // Reference line (e.g. average): dashed, secondary ink, named at its end.
  if (data.refLine) {
    const ry = y(data.refLine.value);
    el('line', { x1: PAD.left, x2: W - PAD.right, y1: ry, y2: ry, class: 'ref' }, svg);
    const t = el('text', { x: W - PAD.right, y: ry - 5, 'text-anchor': 'end', class: 'ref-label' }, svg);
    t.textContent = data.refLine.label;
  }

  // Hover / tap: highlight the band and show every series at that x.
  const tip = setupTooltip(wrap);
  const hl = el('rect', { class: 'band-hl', y: PAD.top, height: plotH, width: band, x: 0, opacity: 0 }, svg);
  svg.insertBefore(hl, marks);
  const pick = (evt) => {
    const rect = svg.getBoundingClientRect();
    const px = ((evt.clientX - rect.left) / rect.width) * W;
    const i = Math.floor((px - PAD.left) / band);
    if (i < 0 || i >= n) { tip.hide(); hl.setAttribute('opacity', 0); return; }
    hl.setAttribute('x', PAD.left + band * i);
    hl.setAttribute('opacity', 1);
    const rows = data.series.map((s) => ({ color: s.color, value: money(s.values[i]), label: s.name }));
    if (data.extra) rows.push(...data.extra(i));
    tip.show((xCenter(i) / W) * rect.width, data.titles ? data.titles[i] : data.labels[i], rows);
  };
  svg.addEventListener('pointermove', pick);
  svg.addEventListener('pointerdown', pick);
  svg.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') { tip.hide(); hl.setAttribute('opacity', 0); } });
}

/**
 * Single-series line with a light area wash.
 * data: { labels, titles, values, name, color: '--series-1', extra?: (i) => [{label, value}] }
 */
export function lineChart(container, data, { height = 200, ariaLabel = '' } = {}) {
  const { wrap, svg, W, H } = frame(container, height);
  svg.setAttribute('aria-label', ariaLabel);
  const n = data.values.length;
  const ticks = niceTicks(Math.min(0, ...data.values), Math.max(0, ...data.values));
  const lo = ticks[0], hi = ticks[ticks.length - 1];
  const plotH = H - PAD.top - PAD.bottom;
  const y = (v) => PAD.top + ((hi - v) / (hi - lo)) * plotH;
  const plotW = W - PAD.left - PAD.right - 14; // room for the end dot
  const x = (i) => PAD.left + 6 + (n === 1 ? plotW / 2 : (plotW * i) / (n - 1));
  yAxis(svg, ticks, y, W);

  const pts = data.values.map((v, i) => [x(i), y(v)]);
  const line = pts.map((p, i) => `${i ? 'L' : 'M'}${p[0]},${p[1]}`).join(' ');
  el('path', { d: `${line} L${pts[n - 1][0]},${y(Math.max(lo, 0))} L${pts[0][0]},${y(Math.max(lo, 0))} Z`, class: 'area', style: `fill:var(${data.color})` }, svg);
  el('path', { d: line, class: 'line', style: `stroke:var(${data.color})` }, svg);
  const last = pts[n - 1];
  el('circle', { cx: last[0], cy: last[1], r: 4, class: 'dot', style: `fill:var(${data.color})` }, svg);
  xLabels(svg, data.labels, (i) => x(i), H, n > 8 ? 2 : 1);

  const tip = setupTooltip(wrap);
  const cross = el('line', { class: 'crosshair', y1: PAD.top, y2: PAD.top + plotH, x1: 0, x2: 0, opacity: 0 }, svg);
  const hover = el('circle', { r: 4, class: 'dot', opacity: 0, style: `fill:var(${data.color})` }, svg);
  const pick = (evt) => {
    const rect = svg.getBoundingClientRect();
    const px = ((evt.clientX - rect.left) / rect.width) * W;
    const i = Math.max(0, Math.min(n - 1, Math.round(((px - PAD.left - 6) / plotW) * (n - 1))));
    cross.setAttribute('x1', pts[i][0]); cross.setAttribute('x2', pts[i][0]); cross.setAttribute('opacity', 1);
    hover.setAttribute('cx', pts[i][0]); hover.setAttribute('cy', pts[i][1]); hover.setAttribute('opacity', 1);
    const rows = [{ color: data.color, value: money(data.values[i]), label: data.name }];
    if (data.extra) rows.push(...data.extra(i));
    tip.show((pts[i][0] / W) * rect.width, data.titles ? data.titles[i] : data.labels[i], rows);
  };
  svg.addEventListener('pointermove', pick);
  svg.addEventListener('pointerdown', pick);
  svg.addEventListener('pointerleave', (e) => {
    if (e.pointerType === 'mouse') { tip.hide(); cross.setAttribute('opacity', 0); hover.setAttribute('opacity', 0); }
  });
}

/** Collapsible data table under a chart (the accessible / exact-value view). */
export function tableView(headers, rows) {
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  return `
    <details class="table-view"><summary>Tampilkan tabel</summary>
      <div class="tbl-scroll"><table>
        <thead><tr>${headers.map((h, i) => `<th${i ? ' class="r"' : ''}>${esc(h)}</th>`).join('')}</tr></thead>
        <tbody>${rows.map((r) => `<tr>${r.map((c, i) => `<td${i ? ' class="r num"' : ''}>${esc(c)}</td>`).join('')}</tr>`).join('')}</tbody>
      </table></div>
    </details>`;
}
