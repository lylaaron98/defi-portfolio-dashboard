"use client";

import { kept } from "@/lib/kept";
import { z } from "zod";
import type { Account } from "./following";

/** What an outlet mostly writes about, or that it’s someone whose decisions or words move prices. */
export type Desk = "business" | "world" | "officials";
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
  outlet("business", "Carl Quintanilla", "carlquintanilla.bsky.social", "z6rujpf4u56jfie7aqic2nfg"),
  outlet("business", "Mohamed El-Erian", "elerianm.bsky.social", "ejrscscvkhy7qapuowl7zfad"),
  outlet("business", "Rory Johnston", "roryjohnston.bsky.social", "767ycrlfjmddxgnxsylkfbrd"),
  outlet("world", "Associated Press", "apnews.com", "a67zdrt4nl2tv2qojpngogbq"),
  outlet("world", "New York Times", "nytimes.com", "eclio37ymobqex2ncko63h4r"),
  outlet("world", "Washington Post", "washingtonpost.com", "k5nskatzhyxersjilvtnz4lh"),
  outlet("world", "The Guardian", "theguardian.com", "vovinwhtulbsx4mwfw26r5ni"),
  outlet("world", "Al Jazeera", "aljazeera.com", "2lofqead276vtc5647ye7sl2"),
  outlet("world", "CNN", "cnn.com", "dzezcmpb3fhcpns4n4xm4ur5"),
  outlet("world", "NPR", "npr.org", "ln72v57ivz2g46uqf4xxqiuh"),
  outlet("world", "Politico", "politico.com", "yf6hctt2ug3qyfty4in64yob"),
  outlet("world", "Axios", "axios.com", "f6avy7jkujdhusski5n64joj"),
  // Only people and offices with an account of their own. Donald Trump has none here
  outlet("officials", "Federal Reserve", "federalreserve.gov", "d3vmaxc5ytftnf4gwdwptupg"),
  outlet("officials", "New York Fed", "newyorkfed.org", "xh3dnes3hzkeq5i5m5issbrm"),
  outlet("officials", "Atlanta Fed", "atlantafed.org", "rt7buvg27sw4t56shvhukvwp"),
  outlet("officials", "European Central Bank", "ecb.europa.eu", "vi4avkjbr6ja6eyuhhaj5cx5"),
  outlet("officials", "The White House", "whitehouse-47.bsky.social", "iw2wxg46hm4ezguswhwej6t6"),
  outlet("officials", "JD Vance", "jd-vance-1.bsky.social", "tkspefzlu72575kljanhe3uj"),
  outlet("officials", "Chuck Schumer", "schumer.senate.gov", "zlgotdjaxzuhw4nefvkxxvxa"),
  outlet("officials", "Elizabeth Warren", "warren.senate.gov", "ornpixmpy5ts36lh7hmi7wkp"),
  outlet("officials", "Ro Khanna", "khanna.house.gov", "sawh4vdiw425eeshlqgzxfsd"),
  outlet("officials", "Mark Carney", "mark-carney.bsky.social", "kx375dszrbvqtu7o4xxxmojn"),
  outlet("officials", "European Commission", "ec.europa.eu", "oxo226vi7t2btjokm2buusoy"),
  outlet(
    "officials",
    "Ursula von der Leyen",
    "vonderleyen.ec.europa.eu",
    "wr6esgkuixhvsge3ueraz6yb",
  ),
  outlet("officials", "International Energy Agency", "iea.org", "ppavi77mhpt7smqco4zeswop"),
];

/** Whether outlets' posts about anything else show too. Only this browser knows. */
export const generalNews = kept<boolean>("news-general", z.boolean(), false);

/** The ones this person switched off. Only this browser knows. */
export const outletsOff = kept<string[]>("news-outlets-off", z.array(z.string()), []);

export const switchOutlet = (did: string, on: boolean) =>
  outletsOff.save([...outletsOff.current().filter((each) => each !== did), ...(on ? [] : [did])]);
