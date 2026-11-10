// Chart.js setup: one look for every chart, in light and dark, with fixed series colours.
import { fmt, h } from '../lib.js';

const css = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
export const seriesColor = (slot) => css(`--series-${slot + 1}`);
export const MAX_SERIES = 8;

const baseOptions = (yFormat, stacked) => ({
  responsive: true,
  maintainAspectRatio: false,
  animation: false,
  interaction: { mode: 'index', intersect: false },
  plugins: {
    legend: { labels: { color: css('--muted'), boxWidth: 12, boxHeight: 12, usePointStyle: true } },
    tooltip: { callbacks: { label: (c) => `${c.dataset.label}: ${yFormat(c.raw)}` } },
  },
  scales: {
    x: { stacked, grid: { display: false }, ticks: { color: css('--muted'), maxRotation: 0, autoSkip: true, maxTicksLimit: 8 } },
    y: { stacked, beginAtZero: true, grid: { color: css('--grid') }, border: { display: false }, ticks: { color: css('--muted'), callback: yFormat } },
  },
});

export function chartCard(title, build) {
  const canvas = h('canvas', { role: 'img', 'aria-label': `${title} chart. The same figures are in the table below.` });
  const card = h('section', { class: 'chart-card' }, h('h2', {}, title), h('div', { class: 'chart-box' }, canvas));
  // Chart.js measures its parent, so it starts once the view is on the page.
  document.addEventListener('view-mounted', () => build(canvas), { once: true });
  return card;
}

export function lineChart(canvas, labels, series, yFormat = fmt.compact) {
  return new window.Chart(canvas, {
    type: 'line',
    data: { labels, datasets: series.map((s) => ({ label: s.label, data: s.data, borderColor: s.color, backgroundColor: s.color, borderWidth: 2, pointRadius: labels.length > 24 ? 0 : 3, pointHoverRadius: 5, spanGaps: true, tension: 0.15, ...s.extra })) },
    options: baseOptions(yFormat, false),
  });
}

export function stackedBars(canvas, labels, series, yFormat = fmt.compact) {
  return new window.Chart(canvas, {
    type: 'bar',
    data: { labels, datasets: series.map((s) => ({ label: s.label, data: s.data, backgroundColor: s.color, borderColor: css('--surface'), borderWidth: 1, maxBarThickness: 40 })) },
    options: baseOptions(yFormat, true),
  });
}
