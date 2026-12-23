import { describe, expect, it } from "vitest";
import type { LedgerEvent } from "./ledger.js";
import { CHART_STYLE, hourBuckets, renderHourChart } from "./report-chart.js";

/** A time in January 2026, UTC, as the ledger writes it. */
const t = (day: number, hour: number, minute = 0): string => new Date(Date.UTC(2026, 0, day, hour, minute)).toISOString();

const merged = (at: string, n = 1): LedgerEvent => ({ type: "MERGED", at, unitId: `u${n}`, pr: n, mergeSha: "b2b2" });
const failed = (at: string): LedgerEvent => ({ type: "UNIT_FAILED", at, unitId: "u9", reason: "r" });
const fallback = (at: string): LedgerEvent => ({ type: "PROVIDER_FALLBACK", at, unitId: "u8", from: "a", to: "b", reason: "r" });
const queued = (at: string): LedgerEvent => ({ type: "UNIT_QUEUED", at, unitId: "u7" });
const started = (at: string): LedgerEvent => ({ type: "RUN_STARTED", at, runId: "r1" });

describe("hourBuckets", () => {
  it("counts merges, failures and fallbacks per UTC hour and keeps a quiet hour in between", () => {
    const buckets = hourBuckets([
      merged(t(1, 2, 10), 1),
      merged(t(1, 2, 50), 2),
      failed(t(1, 2, 55)),
      queued(t(1, 3, 0)),
      fallback(t(1, 4, 5)),
    ]);
    expect(buckets?.hours).toBe(1);
    expect(buckets?.items.map(({ merges, failures, fallbacks }) => [merges, failures, fallbacks])).toEqual([
      [2, 1, 0],
      [0, 0, 0],
      [0, 0, 1],
    ]);
    expect(buckets?.items.map((b) => new Date(b.start).toISOString())).toEqual([t(1, 2), t(1, 3), t(1, 4)]);
  });

  it("starts at the first run start, not at the hours the jobs sat queued", () => {
    const buckets = hourBuckets([queued(t(1, 0)), started(t(1, 3)), merged(t(1, 4, 5))]);
    expect(buckets?.items.map((b) => new Date(b.start).toISOString())).toEqual([t(1, 3), t(1, 4)]);
    expect(buckets?.items[1]?.merges).toBe(1);
  });

  it("starts earlier than the run start for a merge, failure or fallback recorded before it", () => {
    const buckets = hourBuckets([queued(t(1, 0)), failed(t(1, 2)), started(t(1, 4)), merged(t(1, 4, 5))]);
    expect(buckets?.items.map((b) => new Date(b.start).toISOString())).toEqual([t(1, 2), t(1, 3), t(1, 4)]);
    expect(buckets?.items[0]?.failures).toBe(1);
    const fallbackFirst = hourBuckets([fallback(t(1, 1)), started(t(1, 2))]);
    expect(fallbackFirst?.items[0]?.fallbacks).toBe(1);
  });

  it("ignores a run start without a readable time and keeps the first event when there is no anchor", () => {
    const unreadable = hourBuckets([queued(t(1, 0)), started("nope"), merged(t(1, 2))]);
    expect(unreadable?.items[0]?.start).toBe(Date.UTC(2026, 0, 1, 2));
    const none = hourBuckets([queued(t(1, 0)), queued(t(1, 2))]);
    expect(none?.items).toHaveLength(3);
    expect(none?.items[0]?.start).toBe(Date.UTC(2026, 0, 1, 0));
  });

  it("widens the bucket to whole hours when the run spans more than 48 hours", () => {
    const buckets = hourBuckets([merged(t(1, 0)), failed(t(5, 4)), fallback(t(5, 4, 30))]);
    // 4 days and 5 hours: 101 hourly slots, so 3 hours per bucket and 34 bars.
    expect(buckets?.hours).toBe(3);
    expect(buckets?.items).toHaveLength(34);
    expect(buckets?.items[0]?.merges).toBe(1);
    expect(buckets?.items[33]).toMatchObject({ failures: 1, fallbacks: 1 });
    const exactly48 = hourBuckets([merged(t(1, 0)), merged(t(2, 23))]);
    expect(exactly48?.hours).toBe(1);
    expect(exactly48?.items).toHaveLength(48);
  });

  it("skips events whose time does not parse, and has no buckets without a readable one", () => {
    const skipped = hourBuckets([merged("not a time"), merged(t(1, 5)), failed("")]);
    expect(skipped?.items).toHaveLength(1);
    expect(skipped?.items[0]?.merges).toBe(1);
    expect(hourBuckets([merged("nope")])).toBeUndefined();
    expect(hourBuckets([])).toBeUndefined();
  });

  it("is not fooled by an event type named like an object member", () => {
    const odd = { type: "constructor", at: t(1, 1) } as unknown as LedgerEvent;
    expect(hourBuckets([odd])?.items[0]).toMatchObject({ merges: 0, failures: 0, fallbacks: 0 });
  });
});

describe("renderHourChart", () => {
  const events = [merged(t(1, 2, 10), 1), merged(t(1, 2, 20), 2), failed(t(1, 2, 30)), fallback(t(1, 4, 5)), queued(t(1, 4, 6))];

  it("draws stacked bars with a total, a title per segment and a zero-based axis", () => {
    const html = renderHourChart(events);
    expect(html).toContain('role="img"');
    expect(html).toContain('aria-label="Stacked bars, one per one hour in UTC, from 2026-01-01 02:00 to 2026-01-01 04:00: 2 merges, 1 failure, 1 provider fallback."');
    expect(html).toContain("<title>2026-01-01 02:00 UTC: 2 merges</title>");
    expect(html).toContain("<title>2026-01-01 02:00 UTC: 1 failure</title>");
    expect(html).toContain("<title>2026-01-01 04:00 UTC: 1 provider fallback</title>");
    expect(html).toContain('fill="#2a78d6"');
    expect(html).toContain('fill="#d03b3b"');
    expect(html).toContain('fill="#eda100"');
    // The total sits above its bar; the quiet hour has none.
    expect(html).toMatch(/text-anchor="middle" font-size="11" fill="#1a1d21">3<\/text>/);
    // "1" is a total once (hour 04) and an axis label once; the quiet hour 03 prints no total.
    expect(html.match(/fill="#1a1d21">1<\/text>/g)).toHaveLength(2);
    // y axis from zero, hairline grid, thin bars.
    expect(html).toContain('text-anchor="end" font-size="11" fill="#1a1d21">0</text>');
    expect(html).toContain('stroke="#e7e7e7"');
    expect(html).toContain('stroke="#c2c2c2"');
    for (const [, width] of html.matchAll(/<rect [^>]*width="(\d+)"/g)) expect(Number(width)).toBeLessThanOrEqual(24);
  });

  it("separates stacked segments by a gap and never colours text with a series colour", () => {
    const html = renderHourChart(events);
    const rects = [...html.matchAll(/<rect x="(\d+)" y="([\d.]+)" width="24" height="([\d.]+)" fill="(#\w+)"/g)];
    const [merges, failures] = rects.filter((r) => r[1] === rects[0]?.[1]);
    const mergesTop = Number(merges?.[2]);
    const failuresBottom = Number(failures?.[2]) + Number(failures?.[3]);
    expect(mergesTop - failuresBottom).toBeGreaterThanOrEqual(2);
    expect(html).not.toMatch(/<text[^>]*fill="#(2a78d6|d03b3b|eda100)"/);
  });

  it("lets the SVG grow with its box up to 1.7 times its natural width and never below it", () => {
    const html = renderHourChart(events);
    const [, width] = /<svg viewBox="0 0 (\d+) \d+" width="(\d+)"/.exec(html)?.slice(1) ?? [];
    expect(Number(width)).toBeGreaterThan(0);
    expect(html).toContain(`style="min-width:${width}px;max-width:${Number((Number(width) * 1.7).toFixed(2))}px"`);
    expect(CHART_STYLE).toContain(".chart svg { display: block; width: 100%; height: auto; }");
    expect(CHART_STYLE.split("@media print")[1]).toContain(".chart svg { min-width: 0 !important; max-width: 100% !important; }");
  });

  it("has a legend with swatches and words and a table of the same numbers", () => {
    const html = renderHourChart(events);
    expect(html).toContain('<span class="swatch merges"></span>Merges');
    expect(html).toContain('<span class="swatch failures"></span>Failures');
    expect(html).toContain('<span class="swatch fallbacks"></span>Provider fallbacks');
    expect(html).toContain("<details>");
    expect(html).toContain("<td>2026-01-01 02:00 UTC</td><td>2</td><td>1</td><td>0</td><td>3</td>");
    expect(html).toContain("<td>2026-01-01 03:00 UTC</td><td>0</td><td>0</td><td>0</td><td>0</td>");
    expect(html).toContain("<td>2026-01-01 04:00 UTC</td><td>0</td><td>0</td><td>1</td><td>1</td>");
  });

  it("labels a wide bucket and keeps at most 48 bars", () => {
    const html = renderHourChart([merged(t(1, 0)), merged(t(10, 0))]);
    expect(html).toContain("one per 5 hours in UTC");
    expect(html).toContain("Each bar is 5 hours");
    expect(html.match(/<tr><td>/g)?.length).toBeLessThanOrEqual(48);
  });

  it("draws an empty axis for events that are none of the three kinds", () => {
    const html = renderHourChart([queued(t(1, 1))]);
    expect(html).toContain("<svg");
    expect(html).not.toContain("<rect");
  });

  it("says none recorded when nothing has a readable time", () => {
    expect(renderHourChart([])).toBe('<p class="empty">None recorded.</p>');
    expect(renderHourChart([merged("nope")])).toBe('<p class="empty">None recorded.</p>');
  });

  it("holds no namespace, no URL and is deterministic", () => {
    const html = renderHourChart(events);
    expect(html).not.toContain("xmlns");
    expect(html).not.toMatch(/https?:|<script/i);
    expect(renderHourChart(events)).toBe(html);
  });

  it("rounds the axis up to a tidy top", () => {
    const many = Array.from({ length: 7 }, (_, i) => merged(t(1, 1, i), i + 1));
    const html = renderHourChart(many);
    expect(html).toContain('fill="#1a1d21">8</text>');
    expect(html).toContain('fill="#1a1d21">2</text>');
  });
});
