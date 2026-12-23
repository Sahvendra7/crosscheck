import { CHART_STYLE } from "./report-chart.js";

/** The Morning Report's one stylesheet: light, system fonts, no external file. Text is at least 4.5:1 on white. */
const BASE_STYLE = `
:root { color-scheme: light; }
* { box-sizing: border-box; }
body { margin: 0 auto; max-width: 70rem; padding: 1.5rem 1rem 3rem; background: #fff; color: #1a1d21;
  font: 16px/1.6 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; }
header { padding-bottom: 1rem; border-bottom: 1px solid #d0d4da; }
.eyebrow { margin: 0 0 .5rem; color: #4a515b; font-size: .8rem; font-weight: 600; letter-spacing: .08em; text-transform: uppercase; }
h1 { margin: 0 0 1rem; max-width: 60rem; font-size: clamp(1.5rem, 3.4vw, 2.1rem); line-height: 1.2; font-weight: 700; }
h2 { font-size: 1.3rem; margin: 2.5rem 0 .75rem; border-bottom: 2px solid #d0d4da; padding-bottom: .25rem; }
h3 { font-size: 1rem; margin: 1.25rem 0 .25rem; }
a { color: #0b4f9c; }
code { font-family: ui-monospace, Menlo, Consolas, monospace; font-size: .9em; }
p, ul { margin: .5rem 0; }
li, p, code { overflow-wrap: anywhere; }
td code, th code { overflow-wrap: inherit; }
li { margin: .25rem 0; }
.muted, .empty { color: #4a515b; }
.facts { display: grid; grid-template-columns: repeat(auto-fit, minmax(14rem, 1fr)); gap: .75rem 1.5rem; margin: 1rem 0; padding: 0; }
.facts dt { color: #4a515b; font-size: .8rem; }
.facts dd { margin: 0; font-weight: 600; overflow-wrap: anywhere; }
.kpis { display: grid; grid-template-columns: repeat(auto-fit, minmax(9rem, 1fr)); gap: .5rem; margin: 1.5rem 0 0; padding: 0; }
@media (min-width: 60rem) { .kpis { grid-template-columns: repeat(5, 1fr); } }
.kpis div { border: 1px solid #d0d4da; border-radius: 6px; padding: .5rem .75rem; }
.kpis dt { color: #4a515b; font-size: .8rem; }
.kpis dd { margin: 0; font-size: 1.35rem; font-weight: 600; }
.badge, .banner { border: 2px solid; border-radius: 6px; padding: .5rem .75rem; font-weight: 600; overflow-wrap: anywhere; }
.badge.ok { color: #0f5323; background: #e6f4ea; }
.badge.bad { color: #8a1010; background: #fdeaea; }
.banner { color: #6b4200; background: #fff4db; }
.chain p { margin: .25rem 0; }
.panel { border: 1px solid #d0d4da; border-radius: 6px; padding: .5rem 1rem 1rem; background: #f8f9fa; }
.scroll { overflow-x: auto; }
table { border-collapse: collapse; width: 100%; }
th, td { border: 1px solid #d0d4da; padding: .35rem .6rem; text-align: left; vertical-align: top; }
th { background: #f1f3f5; white-space: nowrap; }
td { min-width: 5rem; overflow-wrap: break-word; }
@media print {
  body { max-width: none; padding: 0; font-size: 11px; }
  .scroll { overflow: visible; }
  td { min-width: 0; overflow-wrap: anywhere; }
  tr, .kpis div, .panel, .badge, .banner { break-inside: avoid; }
  h2, h3 { break-after: avoid; }
  * { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
}`;

export const STYLE = `${BASE_STYLE}${CHART_STYLE}`;
