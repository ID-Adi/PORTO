import { renderMail, siteBrand } from "./mail-layout.js";

/** Email kode dan pemberitahuan akun. Semua argumen berasal dari kode, bukan dari input pengguna. */
export function accountMail(title: string, intro: string, code?: string, brand = siteBrand) {
  return {
    fromName: brand.name,
    subject: title,
    ...renderMail({
      brand, title, intro, code,
      ...(code ? {} : { button: { label: "Reset password", url: "https://pawa.my.id/change-password" } }),
      notes: code
        ? ["Kode berlaku selama 10 menit dan hanya bisa dipakai sekali.",
          "Jangan bagikan kode ini kepada siapa pun. Abaikan email ini jika kamu tidak memintanya."]
        : ["Jika bukan kamu yang melakukannya, segera reset password."],
    }),
  };
}
