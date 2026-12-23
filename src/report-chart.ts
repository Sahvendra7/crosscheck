/*
 * "Hour by hour": stacked bars of merges, failures and provider fallbacks per UTC hour, as inline SVG.
 * Built only from ledger timestamps, so two renders of one ledger are byte-identical. Nothing from the
 * ledger is printed except numbers and UTC dates this module formats itself.
 */
import type { LedgerEvent } from "./ledger.js";
import { plural, table } from "./html-kit.js";

const HOUR_MS = 3_600_000;
const MAX_BARS = 48;

const SERIES = [
  { key: "merges", label: "Merges", one: "merge", many: "merges", color: "#2a78d6" },
  { key: "failures", label: "Failures", one: "failure", many: "failures", color: "#d03b3b" },
  { key: "fallbacks", label: "Provider fallbacks", one: "provider fallback", many: "provider fallbacks", color: "#eda100" },
] as const;

type SeriesKey = (typeof SERIES)[number]["key"];

/** Which ledger event counts toward which series. */
const SERIES_OF = new Map<string, SeriesKey>([
  ["MERGED", "merges"],
  ["UNIT_FAILED", "failures"],
  ["PROVIDER_FALLBACK", "fallbacks"],
]);

const TEXT = "#1a1d21";
const GRID = "#e7e7e7";
const AXIS = "#c2c2c2";
const LEFT = 40;
const RIGHT = 44;
const TOP = 24;
const PLOT_HEIGHT = 180;
const BOTTOM = 46;
const SLOT = 28;
const BAR = 24;
const GAP = 2;
const MIN_WIDTH = 240;
/** How far past its natural width the SVG may grow with its box. */
const MAX_GROWTH = 1.7;

export interface Bucket {
  /** Start of the bucket, in ms since the epoch, on a UTC hour. */
  start: number;
  merges: number;
  failures: number;
  fallbacks: number;
}

export interface Buckets {
  /** Hours per bucket: 1 unless the run spans more than 48 hours. */
  hours: number;
  items: Bucket[];
}

const totalOf = (b: Bucket): number => b.merges + b.failures + b.fallbacks;

const SWATCH_CSS = SERIES.map((s) => `.swatch.${s.key} { background: ${s.color}; }`).join("\n");

/** The CSS that colours the legend swatches and keeps the chart together when printed. */
export const CHART_STYLE = `
.chart svg { display: block; width: 100%; height: auto; }
.legend { display: flex; flex-wrap: wrap; gap: .25rem 1.25rem; list-style: none; margin: .5rem 0; padding: 0; }
.legend li { display: flex; align-items: center; gap: .4rem; }
.swatch { display: inline-block; width: .9rem; height: .9rem; border-radius: 2px; }
${SWATCH_CSS}
details { margin: .75rem 0; }
summary { cursor: pointer; font-weight: 600; }
@media print {
  .chart { overflow: visible; break-inside: avoid; }
  .chart svg { min-width: 0 !important; max-width: 100% !important; }
}`;

function hourOf(at: string): number | undefined {
  const ms = Date.parse(at);
  return Number.isFinite(ms) ? Math.floor(ms / HOUR_MS) : undefined;
}

interface Stamped {
  hour: number;
  series: SeriesKey | undefined;
  started: boolean;
}

function stampedEvents(events: readonly LedgerEvent[]): Stamped[] {
  return events.flatMap((e) => {
    const hour = hourOf(e.at);
    return hour === undefined ? [] : [{ hour, series: SERIES_OF.get(e.type), started: e.type === "RUN_STARTED" }];
  });
}

/** The earliest hour of a run start or a counted event; of any event when there is neither. */
function firstHour(stamped: Stamped[]): number {
  const anchors = stamped.filter((s) => s.started || s.series !== undefined);
  return (anchors.length > 0 ? anchors : stamped).reduce((min, s) => Math.min(min, s.hour), Infinity);
}

function emptyBucket(hour: number): Bucket {
  return { start: hour * HOUR_MS, merges: 0, failures: 0, fallbacks: 0 };
}

/**
 * One bucket per hour from the start of the run to the last event with a readable time; none when no event has one.
 * The start is the earlier of the first RUN_STARTED and the first merge, failure or fallback, so the hours the jobs
 * sat queued are left out; with neither it is the first event with a readable time.
 */
export function hourBuckets(events: readonly LedgerEvent[]): Buckets | undefined {
  const stamped = stampedEvents(events);
  if (stamped.length === 0) return undefined;
  const first = firstHour(stamped);
  let last = first;
  for (const { hour } of stamped) last = Math.max(last, hour);
  const span = last - first + 1;
  const hours = Math.max(1, Math.ceil(span / MAX_BARS));
  const items = Array.from({ length: Math.ceil(span / hours) }, (_, i) => emptyBucket(first + i * hours));
  for (const { hour, series } of stamped) {
    const bucket = items[Math.floor((hour - first) / hours)];
    if (bucket && series) bucket[series]++;
  }
  return { hours, items };
}

/** A tick step of 1, 2 or 5 times a power of ten that gives at most four gridlines. */
function niceStep(max: number): number {
  let magnitude = 1;
  while (max > 20 * magnitude) magnitude *= 10;
  return [1, 2, 5].map((m) => m * magnitude).find((step) => max <= step * 4) ?? 5 * magnitude;
}

/** The y axis: from zero in equal steps up to the first tick at or above the tallest bar. */
function axisTicks(max: number): number[] {
  const step = niceStep(max);
  const count = Math.max(1, Math.ceil(max / step));
  return Array.from({ length: count + 1 }, (_, i) => i * step);
}

const round = (n: number): number => Number(n.toFixed(2));

const utcStamp = (start: number): string => new Date(start).toISOString().slice(0, 16).replace("T", " ");

interface Geometry {
  width: number;
  height: number;
  /** The value at the top of the plot. */
  top: number;
  /** The x where the plot ends. */
  right: number;
}

const yOf = (value: number, g: Geometry): number => TOP + PLOT_HEIGHT - (value / g.top) * PLOT_HEIGHT;

function gridLines(ticks: number[], g: Geometry): string[] {
  return ticks.flatMap((v) => {
    const y = round(yOf(v, g));
    return [
      `<line x1="${LEFT}" x2="${g.right}" y1="${y}" y2="${y}" stroke="${GRID}" stroke-width="1"/>`,
      `<text x="${LEFT - 6}" y="${round(y + 4)}" text-anchor="end" font-size="11" fill="${TEXT}">${v}</text>`,
    ];
  });
}

function axisLines(g: Geometry): string[] {
  const base = TOP + PLOT_HEIGHT;
  return [
    `<line x1="${LEFT}" x2="${LEFT}" y1="${TOP}" y2="${base}" stroke="${AXIS}" stroke-width="1"/>`,
    `<line x1="${LEFT}" x2="${g.right}" y1="${base}" y2="${base}" stroke="${AXIS}" stroke-width="1"/>`,
  ];
}

/** One rect per non-empty series, stacked from the bottom with a white gap above the first. */
function segmentRects(bucket: Bucket, x: number, g: Geometry): string[] {
  const rects: string[] = [];
  let below = 0;
  for (const s of SERIES) {
    const n = bucket[s.key];
    if (n === 0) continue;
    const full = yOf(below, g) - yOf(below + n, g);
    const height = round(Math.max(below === 0 ? full : full - GAP, 1));
    const title = `${utcStamp(bucket.start)} UTC: ${plural(n, s.one, s.many)}`;
    const y = round(yOf(below + n, g));
    rects.push(`<rect x="${x}" y="${y}" width="${BAR}" height="${height}" fill="${s.color}"><title>${title}</title></rect>`);
    below += n;
  }
  return rects;
}

function barTotal(bucket: Bucket, x: number, g: Geometry): string[] {
  const total = totalOf(bucket);
  if (total === 0) return [];
  const y = round(yOf(total, g) - 4);
  return [`<text x="${x + BAR / 2}" y="${y}" text-anchor="middle" font-size="11" fill="${TEXT}">${total}</text>`];
}

/** The hour under a bar; under the first bar and each new day the date as well. */
function barLabels(bucket: Bucket, previous: Bucket | undefined, x: number): string[] {
  const iso = new Date(bucket.start).toISOString();
  const base = TOP + PLOT_HEIGHT + 14;
  const labels = [`<text x="${x + BAR / 2}" y="${base}" text-anchor="middle" font-size="11" fill="${TEXT}">${iso.slice(11, 13)}</text>`];
  const newDay = previous === undefined || new Date(previous.start).toISOString().slice(0, 10) !== iso.slice(0, 10);
  if (newDay) labels.push(`<text x="${x}" y="${base + 14}" font-size="11" fill="${TEXT}">${iso.slice(0, 10)}</text>`);
  return labels;
}

function barParts(items: Bucket[], g: Geometry): string[] {
  return items.flatMap((bucket, i) => {
    const x = LEFT + i * SLOT + (SLOT - BAR) / 2;
    return [...segmentRects(bucket, x, g), ...barTotal(bucket, x, g), ...barLabels(bucket, items[i - 1], x)];
  });
}

function describe(b: Buckets): string {
  const sum = (key: SeriesKey): number => b.items.reduce((n, item) => n + item[key], 0);
  const counts = SERIES.map((s) => plural(sum(s.key), s.one, s.many)).join(", ");
  const first = utcStamp(b.items[0]?.start ?? 0);
  const last = utcStamp(b.items[b.items.length - 1]?.start ?? 0);
  const size = b.hours === 1 ? "one hour" : `${b.hours} hours`;
  return `Stacked bars, one per ${size} in UTC, from ${first} to ${last}: ${counts}.`;
}

function svgOf(b: Buckets): string {
  const max = b.items.reduce((m, item) => Math.max(m, totalOf(item)), 0);
  const ticks = axisTicks(max);
  const right = LEFT + b.items.length * SLOT;
  const g: Geometry = {
    width: Math.max(MIN_WIDTH, right + RIGHT),
    height: TOP + PLOT_HEIGHT + BOTTOM,
    top: ticks[ticks.length - 1] ?? 1,
    right,
  };
  const body = [...gridLines(ticks, g), ...axisLines(g), ...barParts(b.items, g)];
  const label = describe(b);
  const style = `min-width:${g.width}px;max-width:${round(g.width * MAX_GROWTH)}px`;
  return `<svg viewBox="0 0 ${g.width} ${g.height}" width="${g.width}" height="${g.height}" style="${style}" role="img" aria-label="${label}">\n${body.join("\n")}\n</svg>`;
}

function legend(): string {
  const items = SERIES.map((s) => `<li><span class="swatch ${s.key}"></span>${s.label}</li>`);
  return `<ul class="legend">\n${items.join("\n")}\n</ul>`;
}

function caption(b: Buckets): string {
  const unit = b.hours === 1 ? "one hour" : `${b.hours} hours`;
  return `<p class="muted">Each bar is ${unit}, labelled by its start in UTC. The vertical axis counts events and starts at zero.</p>`;
}

function dataTable(b: Buckets): string {
  const rows = b.items.map((item) => [
    `${utcStamp(item.start)} UTC`,
    String(item.merges),
    String(item.failures),
    String(item.fallbacks),
    String(totalOf(item)),
  ]);
  const grid = table(["Starting (UTC)", "Merges", "Failures", "Provider fallbacks", "Total"], rows, "None recorded.");
  return `<details>\n<summary>The same numbers as a table</summary>\n${grid}\n</details>`;
}

/** The chart, its legend and its table; `None recorded.` when no event has a readable time. */
export function renderHourChart(events: readonly LedgerEvent[]): string {
  const buckets = hourBuckets(events);
  if (buckets === undefined) return '<p class="empty">None recorded.</p>';
  return ['<div class="scroll chart">', svgOf(buckets), "</div>", legend(), caption(buckets), dataTable(buckets)].join("\n");
}
