"use client";

import { useCountUp } from "@/lib/motion/tween";

const format = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });

/** An amount in dollars that counts up when it first appears. */
export function Dollars({ value }: { value: number }) {
  return format.format(useCountUp(value));
}
