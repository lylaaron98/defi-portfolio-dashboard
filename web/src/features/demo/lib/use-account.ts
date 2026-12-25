"use client";

import { ownBook } from "@/features/own-figures/lib/figures";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { type AccountInUse, COOKIE, pickedIn } from "./account";

const YEAR = 365 * 86_400;

function pick(account: AccountInUse) {
  const secure = window.location.protocol === "https:" ? "; secure" : "";
  document.cookie = `${COOKIE}=${account}; path=/; max-age=${YEAR}; samesite=lax${secure}`;
}

/** Changes the account in use, then has the server draw the page again for it. */
export function useSwitchAccount() {
  const router = useRouter();
  const [switching, start] = useTransition();
  const [asked, setAsked] = useState<AccountInUse | null>(null);
  return {
    /** The one being opened, or null when nothing is changing. */
    opening: switching ? asked : null,
    open: (account: AccountInUse) => {
      pick(account);
      setAsked(account);
      start(() => router.refresh());
    },
  };
}

/** Keeps the page on the account that was picked, wherever it was picked. */
export function useKeepAccount(account: AccountInUse) {
  const router = useRouter();
  useEffect(() => {
    // Figures added before there was a demo open as they did then
    if (!pickedIn(document.cookie) && account === "demo" && ownBook.savedText()) {
      pick("real");
      router.refresh();
    }
    const check = () => {
      const picked = pickedIn(document.cookie);
      // Another tab changed it
      if (document.visibilityState === "visible" && picked && picked !== account) router.refresh();
    };
    document.addEventListener("visibilitychange", check);
    return () => document.removeEventListener("visibilitychange", check);
  }, [account, router]);
}
