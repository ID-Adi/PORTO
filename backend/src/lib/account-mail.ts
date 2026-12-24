/** Email akun pawa.my.id. Semua argumen berasal dari kode, bukan dari input pengguna. */
export function accountMail(title: string, intro: string, code?: string) {
  const notes = code
    ? ["Kode berlaku selama 10 menit dan hanya bisa dipakai sekali.",
      "Jangan bagikan kode ini kepada siapa pun. Abaikan email ini jika kamu tidak memintanya."]
    : ["Jika bukan kamu yang melakukannya, segera reset password di https://pawa.my.id/change-password."];
  const paragraph = (value: string, color: string) =>
    `<p style="margin:0 0 16px;font:14px/1.6 Arial,sans-serif;color:${color}">${value}</p>`;
  return {
    fromName: "pawa.my.id",
    subject: title,
    text: [intro, ...(code ? ["", code] : []), "", ...notes].join("\n"),
    html: `<!doctype html><html lang="id"><body style="margin:0;padding:24px;background:#f4f4f5">
<table role="presentation" width="100%" style="max-width:480px;margin:0 auto;background:#ffffff;border:1px solid #d4d4d8"><tr><td style="padding:24px">
<p style="margin:0 0 24px;font:12px monospace;color:#52525b">pawa.my.id</p>
<h1 style="margin:0 0 16px;font:600 20px/1.3 Arial,sans-serif;color:#18181b">${title}</h1>
${paragraph(intro, "#18181b")}
${code ? `<p style="margin:0 0 16px;padding:16px;border:1px solid #d4d4d8;text-align:center;font:600 28px monospace;letter-spacing:6px;color:#18181b">${code}</p>` : ""}
${notes.map(note => paragraph(note, "#52525b")).join("\n")}
</td></tr></table></body></html>`,
  };
}
