/* Small HTML helpers shared by the Morning Report's modules. */

export const DASH = "—";

/** HTML-escapes a value. URL colons become entities, so ledger text never puts a literal URL in the file. */
export function escapeHtml(value: unknown): string {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;")
    .replace(/(https?|ftp):/gi, "$1&#58;");
}

/** An escaped value, or a dash when there is none. */
export const text = (value: unknown): string =>
  value === undefined || value === null || value === "" ? DASH : escapeHtml(value);

/** `cells` are HTML already; every ledger string in them has been escaped. */
export function table(headers: string[], rows: string[][], empty: string): string {
  if (rows.length === 0) return `<p class="empty">${empty}</p>`;
  const head = headers.map((h) => `<th scope="col">${h}</th>`).join("");
  const body = rows.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join("")}</tr>`).join("\n");
  return `<div class="scroll"><table>\n<thead><tr>${head}</tr></thead>\n<tbody>\n${body}\n</tbody>\n</table></div>`;
}

/** `<ul>` of HTML items, or the empty sentence. */
export function list(items: string[], empty: string, className = ""): string {
  if (items.length === 0) return `<p class="empty">${empty}</p>`;
  const attr = className === "" ? "" : ` class="${className}"`;
  return `<ul${attr}>\n${items.map((i) => `<li>${i}</li>`).join("\n")}\n</ul>`;
}

/** One section; `title` and `body` are HTML already. */
export function section(title: string, ...body: string[]): string {
  return `<section>\n<h2>${title}</h2>\n${body.join("\n")}\n</section>`;
}

/** Plain words for a count: `1 job`, `2 jobs`. */
export const plural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;
