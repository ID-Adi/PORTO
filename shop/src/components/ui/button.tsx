import type { ComponentProps } from "react";

const variants = {
  primary: "bg-ink text-paper hover:bg-ink/85",
  secondary: "hover:bg-subtle",
  outline: "border border-stroke bg-paper hover:bg-subtle",
  cart: "border border-stroke bg-paper hover:border-ink hover:bg-ink hover:text-paper",
};

const sizes = {
  regular: "h-[38px] px-[15px]",
  full: "h-11 w-full px-[15px]",
  icon: "size-[38px] shrink-0",
  cart: "relative h-8 w-9",
  basket: "h-9 gap-[5px] px-2 xs:gap-[9px] xs:px-2.5 md:h-[38px] md:px-[13px]",
};

type ButtonProps = ComponentProps<"button"> & {
  variant?: keyof typeof variants;
  size?: keyof typeof sizes;
};

export function Button({ variant = "primary", size = "regular", type = "button", className = "", ...props }: ButtonProps) {
  return (
    <button type={type} className={`font-medium disabled:cursor-not-allowed disabled:opacity-50 ${variants[variant]} ${sizes[size]} ${className}`} {...props} />
  );
}
