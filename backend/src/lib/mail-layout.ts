/** Kerangka semua email. Tabel dan style inline karena Gmail dan Outlook membuang CSS modern. Semua isi di-escape di sini. */
export type MailContent = {
  brand: { name: string; url: string; tagline: string };
  title: string;
  /** Cuplikan di daftar inbox. */
  preview?: string;
  intro: string;
  badge?: { label: string; tone: "ok" | "wait" | "stop" | "info" };
  /** Tahap yang sudah tercapai, dihitung dari 1. */
  steps?: { labels: string[]; done: number };
  code?: string;
  items?: { name: string; note: string; amount: string }[];
  totals?: { label: string; value: string; strong?: boolean }[];
  facts?: { label: string; value: string }[];
  button?: { label: string; url: string };
  notes?: string[];
};

const escape = (v: string) => v.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
const sans = "font-family:-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif", mono = "font-family:Menlo,Consolas,'Courier New',monospace";
const ink = "#101012", muted = "#64646d", line = "#e4e4e7", subtle = "#f6f6f7", accent = "#ff682e";
const tones = { ok: ["#e7f6ee", "#0b6b43"], wait: ["#fff1ea", "#a8380c"], stop: ["#fdecec", "#a31919"], info: [subtle, ink] } as const;

export function renderMail(m: MailContent) {
  const row = (html: string, padding = "0 32px 24px") => `<tr><td class="pad" style="padding:${padding}">${html}</td></tr>`;
  const table = (html: string, style = "") => `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"${style && ` style="${style}"`}>${html}</table>`;
  const pair = (label: string, value: string, strong = false) => `<tr><td valign="top" style="padding:6px 12px 6px 0;${sans};font-size:${strong ? 16 : 14}px;line-height:1.5;color:${strong ? ink : muted};${strong ? "font-weight:600" : ""}">${escape(label)}</td>
<td valign="top" align="right" style="padding:6px 0;${sans};font-size:${strong ? 18 : 14}px;line-height:1.5;color:${ink};word-break:break-word;${strong ? "font-weight:700" : ""}">${escape(value)}</td></tr>`;
  const parts: string[] = [];

  const [back, front] = m.badge ? tones[m.badge.tone] : [];
  parts.push(row(`${m.badge ? `<span style="display:inline-block;margin:0 0 16px;padding:4px 10px;background:${back};color:${front};${sans};font-size:12px;font-weight:600;line-height:1.5">${escape(m.badge.label)}</span>` : ""}
<h1 style="margin:0 0 12px;${sans};font-size:26px;font-weight:700;line-height:1.25;letter-spacing:-.6px;color:${ink}">${escape(m.title)}</h1>
<p style="margin:0;${sans};font-size:15px;line-height:1.6;color:${muted}">${escape(m.intro)}</p>`, "32px 32px 24px"));
  if (m.steps) {
    const { labels, done } = m.steps, size = Math.floor(100 / labels.length);
    parts.push(row(table(`<tr>${labels.map((label, i) => `<td width="${size}%" valign="top" style="padding:0 ${i < labels.length - 1 ? 6 : 0}px 0 0"><div style="height:4px;font-size:0;line-height:0;background:${i < done ? accent : line}">&nbsp;</div>
<p style="margin:8px 0 0;${sans};font-size:12px;line-height:1.4;color:${i < done ? ink : muted};${i === done - 1 ? "font-weight:600" : ""}">${escape(label)}</p></td>`).join("")}</tr>`)));
  }
  if (m.code) parts.push(row(`<p style="margin:0;padding:22px 12px;background:${subtle};border:1px solid ${line};text-align:center;${mono};font-size:32px;font-weight:700;line-height:1.2;letter-spacing:6px;color:${ink}">${escape(m.code)}</p>`));
  // Tombol sebelum rincian supaya langsung terlihat di layar ponsel.
  if (m.button) parts.push(row(`<table role="presentation" class="full" cellpadding="0" cellspacing="0" border="0"><tr><td align="center" bgcolor="${ink}" style="background:${ink}"><a href="${escape(m.button.url)}" style="display:block;padding:14px 28px;${sans};font-size:15px;font-weight:600;line-height:1.3;color:#ffffff;text-decoration:none">${escape(m.button.label)}</a></td></tr></table>`));
  if (m.items?.length) parts.push(row(table(m.items.map(i => `<tr><td valign="top" style="padding:14px 12px 14px 0;border-top:1px solid ${line};${sans};font-size:15px;font-weight:600;line-height:1.45;color:${ink};word-break:break-word">${escape(i.name)}<br><span style="font-size:13px;font-weight:400;color:${muted}">${escape(i.note)}</span></td>
<td valign="top" align="right" style="padding:14px 0;border-top:1px solid ${line};${sans};font-size:15px;line-height:1.45;color:${ink};white-space:nowrap">${escape(i.amount)}</td></tr>`).join("")), m.totals?.length ? "0 32px 0" : undefined));
  if (m.totals?.length) parts.push(row(table(m.totals.map(t => pair(t.label, t.value, t.strong)).join(""), `border-top:1px solid ${line}`)));
  if (m.facts?.length) parts.push(row(table(`<tr><td style="padding:12px 16px">${table(m.facts.map(f => pair(f.label, f.value)).join(""))}</td></tr>`, `background:${subtle};border:1px solid ${line}`)));
  if (m.notes?.length) parts.push(row(m.notes.map(n => `<p style="margin:0 0 8px;${sans};font-size:13px;line-height:1.6;color:${muted}">${escape(n)}</p>`).join("\n")));

  const html = `<!doctype html><html lang="id"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><meta name="supported-color-schemes" content="light"><title>${escape(m.title)}</title>
<style>@media (max-width:480px){.pad{padding-left:20px!important;padding-right:20px!important}.outer{padding:0!important}.full{width:100%!important}}</style></head>
<body style="margin:0;padding:0;background:#ededf0"><div style="display:none;max-height:0;overflow:hidden;opacity:0">${escape(m.preview ?? m.intro)}</div>
${table(`<tr><td class="outer" align="center" style="padding:32px 12px"><!--[if mso]><table role="presentation" width="560"><tr><td><![endif]-->
${table(`<tr><td style="height:4px;font-size:0;line-height:0;background:${accent}">&nbsp;</td></tr>
<tr><td class="pad" style="padding:20px 32px;border-bottom:1px solid ${line}"><a href="${escape(m.brand.url)}" style="text-decoration:none;color:${ink}"><img src="https://shop.pawa.my.id/mail-logo.png" width="36" height="36" alt="PAWA" style="display:inline-block;vertical-align:middle;border:0;${sans};font-size:12px;font-weight:700;color:${ink}"><span style="display:inline-block;vertical-align:middle;padding-left:12px;${sans};font-size:16px;font-weight:600;color:${ink}">${escape(m.brand.name)}</span></a></td></tr>
${parts.join("\n")}
<tr><td class="pad" style="padding:20px 32px;border-top:1px solid ${line};background:${subtle};${sans};font-size:12px;line-height:1.6;color:${muted}">${escape(m.brand.tagline)}<br><a href="${escape(m.brand.url)}" style="color:${ink}">${escape(m.brand.url.replace("https://", ""))}</a></td></tr>`, "max-width:560px;margin:0 auto;background:#ffffff")}
<!--[if mso]></td></tr></table><![endif]--></td></tr>`, "background:#ededf0")}</body></html>`;

  // Versi teks memuat informasi yang sama untuk klien tanpa HTML. Kode berdiri sendiri di satu baris.
  const block = (rows: string[] | undefined) => rows?.length ? ["", ...rows] : [];
  const text = [m.brand.name, "", m.title, m.intro, ...(m.code ? ["", m.code] : []), ...(m.button ? ["", m.button.label + ":", m.button.url] : []),
    ...block(m.items?.map(i => `- ${i.name} (${i.note}): ${i.amount}`)), ...block(m.totals?.map(t => `${t.label}: ${t.value}`)),
    ...block(m.facts?.map(f => `${f.label}: ${f.value}`)), ...block(m.notes)].join("\n");
  return { html, text };
}

export const shopBrand = { name: "PAWA Shop", url: "https://shop.pawa.my.id", tagline: "Email otomatis dari PAWA Shop tentang akun atau pesananmu." };
export const siteBrand = { name: "pawa.my.id", url: "https://pawa.my.id", tagline: "Email otomatis tentang akun pawa.my.id." };
