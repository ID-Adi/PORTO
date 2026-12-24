import { ArrowLeft, ArrowRight } from "lucide-react";
import { Button } from "../ui/button";

type CheckoutProps = {
  onSubmit: () => void;
  onBack: () => void;
};

export function CheckoutForm({ onSubmit, onBack }: CheckoutProps) {
  return (
    <form onSubmit={event => { event.preventDefault(); onSubmit(); }}>
      <label className="font-[550]">
        Email penerima
        <input
          className="mt-2 h-[42px] w-full border border-stroke px-3 text-base font-normal sm:text-sm"
          type="email" required placeholder="nama@contoh.com"
        />
      </label>
      <p className="mt-3 mb-[18px] text-[13px] leading-[1.6] text-muted">
        Simulasi saja. Gunakan email contoh. Data tidak akan dikirim atau disimpan.
      </p>
      <Button type="submit" size="full">Selesaikan simulasi <ArrowRight /></Button>
      <Button className="mt-[5px]" variant="secondary" size="full" onClick={onBack}>
        <ArrowLeft /> Kembali ke keranjang
      </Button>
    </form>
  );
}
