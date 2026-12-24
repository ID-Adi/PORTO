import { Trash2 } from "lucide-react";
import { priceLabel, type Product } from "@/data/products";
import { Cover } from "../catalog/cover";
import { Button } from "../ui/button";

export function PriceRow({ label, amount }: { label: string; amount: number }) {
  return (
    <div className="flex items-center justify-between gap-3.5 border-t border-line py-4">
      <span>{label}</span><strong>{priceLabel(amount)}</strong>
    </div>
  );
}

type SummaryProps = {
  items: readonly Product[];
  onRemove?: (id: string) => void;
};

export function CartSummary({ items, onRemove }: SummaryProps) {
  const total = items.reduce((sum, item) => sum + item.price, 0);
  return (
    <>
      {items.map(item => (
        <div key={item.id} className="flex items-center gap-3.5 border-t border-line py-4">
          <Cover product={item} thumbnail />
          <div className="flex-1">
            <h3 className="mb-1 font-[580]">{item.name}</h3>
            <span className="text-[13px] text-muted">{priceLabel(item.price)}</span>
          </div>
          {onRemove && (
            <Button variant="outline" size="icon" aria-label={`Hapus ${item.name}`} onClick={() => onRemove(item.id)}>
              <Trash2 />
            </Button>
          )}
        </div>
      ))}
      <PriceRow label="Total" amount={total} />
    </>
  );
}
