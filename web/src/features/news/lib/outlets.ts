"use client";

import { kept } from "@/lib/kept";
import { z } from "zod";
import type { Account } from "./following";

/** What an outlet mostly writes about. */
export type Desk = "business" | "world";
export interface Outlet extends Account {
  desk: Desk;
  /** It writes about money and little else, so its posts count as financial unless they look like something else. */
  money?: boolean;
}

const outlet = (desk: Desk, name: string, handle: string, id: string, money = false): Outlet => ({
  desk,
  money,
  name,
  handle,
  did: `did:plc:${id}`,
});

/**
 * News outlets' own Bluesky accounts, nearly all under the outlet's own web address. They're known by the lasting
 * name, so nobody else can take one over by taking its address.
 */
export const OUTLETS: Outlet[] = [
  outlet("business", "Reuters", "reuters.com", "jbvnehrrdqoulco4rf5gxg5r"),
  outlet("business", "Bloomberg", "bloomberg.com", "uewxgchsjy4kmtu7dcxa77us"),
  outlet("business", "CNBC", "cnbc.com", "m7ks2xhfuku7errrtfjux2lg"),
  outlet("business", "Wall Street Journal", "wsj.com", "i3fhjvvkbmirhyu4aeihhrnv"),
  outlet("business", "Financial Times", "financialtimes.com", "5u54z2qgkq43dh2nzwzdbbhb"),
  outlet("business", "MarketWatch", "marketwatch.com", "mkvth2qwl7mohbagow7macxl", true),
  outlet("business", "Yahoo Finance", "yahoofinance.com", "sqbswn3lalcc2dlh2k7zdpuw", true),
  outlet("business", "The Economist", "economist.com", "mhzk3blh4pfxo3fqh2meowbb"),
  outlet("business", "Nikkei Asia", "asia.nikkei.com", "chrnwu7dgtrbnqjboekecqrg"),
  outlet("business", "Business Insider", "businessinsider.com", "azsiq6a5plbpa7ekw7pdrnum"),
  outlet("business", "Fortune", "fortune.com", "cl7awuutp2yyt7umofer4djk"),
  outlet("business", "The Information", "theinformation.com", "2zrav4rcsqjxswz6yxo45uiw", true),
  outlet("business", "TechCrunch", "techcrunch.com", "vtpyqvwce4x6gpa5dcizqecy"),
  outlet("business", "Decrypt", "decrypt.co", "iqoyar2mdkpg6mskhmri3nr6", true),
  outlet("business", "Protos", "protos.com", "ve55o6p6n6zmc4i4dik3yo77", true),
  // Passes on stories from CoinDesk, Cointelegraph and others, about one an hour
  outlet("business", "Crypto News", "crypto.at.thenote.app", "ef3pb4ayru3qffqsovyl3kb5", true),
  outlet("business", "Unusual Whales", "unusualwhales.bsky.social", "7l75ck5g4b5k6gxqaq5rejit"),
  outlet("business", "Nick Timiraos", "nicktimiraos.bsky.social", "wntfmdnhjbogre6y5tuhm3et"),
  outlet("world", "Associated Press", "apnews.com", "a67zdrt4nl2tv2qojpngogbq"),
  outlet("world", "New York Times", "nytimes.com", "eclio37ymobqex2ncko63h4r"),
  outlet("world", "Washington Post", "washingtonpost.com", "k5nskatzhyxersjilvtnz4lh"),
  outlet("world", "The Guardian", "theguardian.com", "vovinwhtulbsx4mwfw26r5ni"),
  outlet("world", "Al Jazeera", "aljazeera.com", "2lofqead276vtc5647ye7sl2"),
  outlet("world", "CNN", "cnn.com", "dzezcmpb3fhcpns4n4xm4ur5"),
  outlet("world", "NPR", "npr.org", "ln72v57ivz2g46uqf4xxqiuh"),
  outlet("world", "Politico", "politico.com", "yf6hctt2ug3qyfty4in64yob"),
];

/** Whether outlets' posts about anything else show too. Only this browser knows. */
export const generalNews = kept<boolean>("news-general", z.boolean(), false);

/** The ones this person switched off. Only this browser knows. */
export const outletsOff = kept<string[]>("news-outlets-off", z.array(z.string()), []);

export const switchOutlet = (did: string, on: boolean) =>
  outletsOff.save([...outletsOff.current().filter((each) => each !== did), ...(on ? [] : [did])]);
