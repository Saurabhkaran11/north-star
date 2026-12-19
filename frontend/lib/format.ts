export const num = (n: number | null | undefined, digits = 0) =>
  n == null || Number.isNaN(n) ? "n/a" : n.toLocaleString("en", { maximumFractionDigits: digits, minimumFractionDigits: digits });
export const plural = (n: number, word: string) => `${num(n)} ${word}${n === 1 ? "" : "s"}`;
export const credits = (n: number) => plural(n, "credit");
export const percent = (part: number, whole: number) => (whole ? `${num((100 * part) / whole)}%` : "n/a");
export const seconds = (s: number | null | undefined) =>
  s == null ? "n/a" : s < 0.1 ? "under 0.1s" : s < 90 ? `${num(s, 1)}s` : s < 5400 ? `${Math.floor(Math.round(s) / 60)} min ${Math.round(s) % 60}s` : `${num(s / 3600, 1)} hours`;
export const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
export function median(xs: number[]) {
  if (!xs.length) return null;
  const sorted = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}
export const when = (iso: string) =>
  new Date(iso).toLocaleString("en", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
export const clock = (iso: string) => new Date(iso).toLocaleTimeString("en");
export const day = (iso: string) => new Date(iso).toLocaleDateString("en", { month: "short", day: "numeric" });
export function ago(iso: string, now: number) {
  const s = (now - new Date(iso).getTime()) / 1000;
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return `${Math.floor(s / 86400)} d ago`;
}
export const shortAddress = (a: string) => (a.length > 20 ? `${a.slice(0, 10)}…${a.slice(-6)}` : a);
export const shorten = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text);
export const sentence = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** Cells that a spreadsheet would run as a formula are prefixed, because they can hold other people's text. */
export function toCsv(rows: unknown[][]) {
  const cell = (value: unknown) => {
    const text = String(value ?? "");
    const safe = typeof value === "string" && /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
    return `"${safe.replace(/"/g, '""')}"`;
  };
  return rows.map((row) => row.map(cell).join(",")).join("\n");
}
export function download(filename: string, text: string, type = "text/plain") {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const link = Object.assign(document.createElement("a"), { href: url, download: filename });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
