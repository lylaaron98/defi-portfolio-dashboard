export interface Channel {
  /** YouTube's lasting name for it. */
  id: string;
  name: string;
  about: string;
}

/** Each address was opened on YouTube to check whose it is. */
export const CHANNELS: Channel[] = [
  { id: "UCIALMKvObZNtJ6AmdCLP7Lg", name: "Bloomberg Television", about: "Business and markets" },
  { id: "UCEAZeUIeJs0IjQiqTCdVSIg", name: "Yahoo Finance", about: "Markets, on US trading days" },
  { id: "UC83jt4dlz1Gjl58fzQrrKZg", name: "CNA", about: "News from Singapore and Asia" },
  { id: "UCNye-wNBqNL5ZzHSJj3l8Bg", name: "Al Jazeera English", about: "World news" },
  { id: "UCknLrEdhRCp1aegoMqRaCZg", name: "DW News", about: "World news from Germany" },
  { id: "UCAzhpt9DmG6PnHXjmJTvRGQ", name: "Federal Reserve", about: "Press conferences" },
];

/** It speaks to the press half an hour after each rate decision, at 14:30 in New York. */
export const FED = CHANNELS[CHANNELS.length - 1].id;

/** YouTube's player for whatever the channel has live, from the address that saves less about who watches. */
export const playerFor = (id: string) =>
  `https://www.youtube-nocookie.com/embed/live_stream?channel=${id}&autoplay=1&playsinline=1`;

export const onYouTube = (id: string) => `https://www.youtube.com/channel/${id}/live`;
