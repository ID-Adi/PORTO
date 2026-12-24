import { Dialog } from "radix-ui";
import { useState } from "react";
import { ArrowRight, Check, CircleCheck, ShoppingBag, X } from "lucide-react";
import type { Product } from "@/data/products";
import type { useCollection } from "@/hooks/use-collection";
import { CartSummary, PriceRow } from "./cart/cart-summary";
import { CheckoutForm } from "./cart/checkout-form";
import { Cover } from "./catalog/cover";
import { ProductMeta } from "./catalog/product-card";
import { Button } from "./ui/button";

export type Panel =
  | { view: "product"; product: Product }
  | { view: "cart" | "checkout" | "success" }
  | null;

type Props = {
  panel: NonNullable<Panel>;
  setPanel: (panel: Panel) => void;
  cart: ReturnType<typeof useCollection>;
  add: (product: Product) => void;
};

const messageStyle = "flex flex-col items-center gap-3.5 px-7 pt-12 pb-[30px] text-center";
const iconStyle = "size-[38px] stroke-[1.4]";
const contentStyle = "p-5 sm:p-[26px]";
const titleStyle = "mb-3.5 text-[24px]";

function DialogBody({ panel, setPanel, cart, add }: Props) {
  const close = () => setPanel(null);
  if (panel.view === "product") {
    const { product } = panel;
    return (
      <>
        <Cover product={product} />
        <div className={contentStyle}>
          <ProductMeta product={product} />
          <Dialog.Title className={`mt-[9px] ${titleStyle}`}>{product.name}</Dialog.Title>
          <p className="leading-[1.6] text-muted">{product.description}</p>
          <ul className="my-[18px]">
            {product.includes.map(line => (
              <li key={line} className="flex items-center gap-2 py-[5px]"><Check />{line}</li>
            ))}
          </ul>
          <PriceRow label="Harga" amount={product.price} />
          <Button size="full" onClick={() => add(product)}>
            <ShoppingBag />{cart.ids.includes(product.id) ? "Lihat keranjang" : "Tambah ke keranjang"}
          </Button>
        </div>
      </>
    );
  }

  if (panel.view === "success") {
    return (
      <div className={messageStyle}>
        <CircleCheck className={iconStyle} />
        <Dialog.Title className="text-[24px]">Simulasi berhasil</Dialog.Title>
        <p className="leading-[1.6] text-muted">Checkout selesai. Tidak ada pembayaran, pengiriman file, atau email sungguhan.</p>
        <Button size="full" onClick={close}>Kembali ke toko</Button>
      </div>
    );
  }

  const checkout = panel.view === "checkout";
  return (
    <div className={contentStyle}>
      <Dialog.Title className={titleStyle}>{checkout ? "Checkout" : "Keranjang"}</Dialog.Title>
      {!cart.items.length ? (
        <div className={messageStyle}>
          <ShoppingBag className={iconStyle} />
          <p className="leading-[1.6] text-muted">Keranjangmu masih kosong.</p>
          <Button size="full" onClick={close}>Lanjut belanja</Button>
        </div>
      ) : (
        <>
          <CartSummary items={cart.items} onRemove={checkout ? undefined : cart.toggle} />
          {checkout ? (
            <CheckoutForm
              onSubmit={() => { cart.clear(); setPanel({ view: "success" }); }}
              onBack={() => setPanel({ view: "cart" })}
            />
          ) : (
            <>
              <Button size="full" onClick={() => {
                if (cart.items.some(item => item.price > 0)) window.location.assign("/checkout");
                else setPanel({ view: "checkout" });
              }}>Lanjut ke checkout <ArrowRight /></Button>
              <Button className="mt-[5px]" variant="secondary" size="full" onClick={close}>Lanjut belanja</Button>
            </>
          )}
        </>
      )}
    </div>
  );
}

export function ShopDialog(props: Props) {
  const [returnFocus] = useState(() => document.activeElement);
  return (
    <Dialog.Root open onOpenChange={open => { if (!open) props.setPanel(null); }}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-5 bg-[#11111485]" />
        <Dialog.Content
          key={props.panel.view} aria-describedby={undefined}
          className="fixed top-1/2 left-1/2 z-6 max-h-[90dvh] w-[calc(100vw-28px)] max-w-[480px] -translate-1/2 overflow-auto overscroll-contain bg-paper"
          onCloseAutoFocus={event => {
            event.preventDefault();
            if (returnFocus instanceof HTMLElement && !document.querySelector('[role="dialog"]')) returnFocus.focus();
          }}
        >
          <Dialog.Close className="absolute top-3.5 right-3.5 size-[34px] border border-stroke bg-paper hover:bg-subtle" aria-label="Tutup">
            <X />
          </Dialog.Close>
          <DialogBody {...props} />
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
