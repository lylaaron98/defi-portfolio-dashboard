import { cents } from "@/lib/format";

export interface Vault {
  id: string;
  name: string;
  token: string;
  does: string;
  risk: string;
  /** What it earned over the last year, in percent. */
  rate: number;
  /** Total deposited by everyone. */
  size: number;
  /** Days to wait for a withdrawal. */
  wait: number;
  /** Your deposit, if you have one. */
  deposit: { day: string; paid: number; worth: number; history: number[] } | null;
}

/** What a deposit comes to each month, if the rate never changed. */
export const growth = (deposit: number, rate: number, months: number) =>
  Array.from({ length: months + 1 }, (_, month) =>
    cents(deposit * (1 + rate / 100) ** (month / 12)),
  );
