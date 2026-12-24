export type TextPart = string | { label: string; url: URL };

/** Memecah teks menjadi bagian biasa dan tautan http(s). Tanda baca di ujung alamat tidak ikut menjadi tautan. */
export function textParts(text: string): TextPart[] {
  const parts: TextPart[] = [];
  let end = 0;
  for (const match of text.matchAll(/\bhttps?:\/\/[^\s<>"']+/gi)) {
    let label = match[0].replace(/[.,;:!?]+$/, "");
    while (label.endsWith(")") && label.split(")").length > label.split("(").length) label = label.slice(0, -1).replace(/[.,;:!?]+$/, "");
    if (!URL.canParse(label)) continue;
    if (match.index > end) parts.push(text.slice(end, match.index));
    parts.push({ label, url: new URL(label) });
    end = match.index + label.length;
  }
  if (end < text.length) parts.push(text.slice(end));
  return parts;
}
