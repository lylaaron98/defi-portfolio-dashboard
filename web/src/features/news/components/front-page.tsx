"use client";

import { amount, weekday } from "@/lib/format";
import {
  IconBuildingBank,
  IconBuildingSkyscraper,
  IconCoinBitcoin,
  IconCpu,
  IconGavel,
  IconWorld,
} from "@tabler/icons-react";
import type { ReactNode } from "react";
import { type Area, AREA_NAMES, areaOf } from "../lib/areas";
import { type FrontPage as Picked, headlineOf, outletsOf, pictureOf } from "../lib/front-page";
import { howLongAgo } from "../lib/real-news";
import type { Story } from "../lib/stories";
import type { Release } from "../lib/types";
import type { View } from "../lib/views";
import { Face, Picture } from "./feed-item";
import classes from "./front-page.module.css";
import { ShareTags } from "./share-tags";

const ICONS: Record<Area, typeof IconCpu> = {
  economy: IconBuildingBank,
  tech: IconCpu,
  companies: IconBuildingSkyscraper,
  crypto: IconCoinBitcoin,
  rules: IconGavel,
  world: IconWorld,
};

export const age = ({ at, day }: Release, now?: number) =>
  now && at ? howLongAgo(now - at, day) : weekday(day);

/** Who has it and since when. A post always says that nobody has checked it. */
export function Byline({ story, now }: { story: Story; now?: number }) {
  const { lead } = story;
  const outlets = outletsOf(story);
  return (
    <span className={classes.byline}>
      <span>{outlets > 1 ? `${amount(outlets)} outlets` : lead.publisher}</span>
      <span>{age(lead, now)}</span>
      {lead.kind === "social" ? <span>Not confirmed</span> : null}
    </span>
  );
}

/** A headline that goes to the whole story, or plain words when there's nowhere to go. */
export function Headline({ release }: { release: Release }) {
  const words = headlineOf(release);
  return release.link ? (
    <a href={release.link} rel="noreferrer" target="_blank">
      {words}
    </a>
  ) : (
    words
  );
}

/** The story's own picture, or a sign for what it's about. */
function Backdrop({ story, credit = false }: { story: Story; credit?: boolean }) {
  const area = areaOf(story.lead);
  const Icon = ICONS[area];
  const picture = pictureOf(story);
  return (
    <span className={classes.backdrop} data-area={area}>
      <Icon aria-hidden stroke={1} />
      {picture ? (
        <Picture address={picture.address} key={picture.address} size={[1200, 630]} />
      ) : null}
      {credit && picture?.from ? <small>Picture: {picture.from}</small> : null}
    </span>
  );
}

/** A story over its picture. */
function Cover({ story, now, first = false }: { story: Story; now?: number; first?: boolean }) {
  return (
    <article className={first ? classes.lead : classes.tile}>
      <Backdrop credit story={story} />
      <div className={classes.over}>
        <span className={classes.kind}>{first ? "Top story" : AREA_NAMES[areaOf(story.lead)]}</span>
        <h3>
          <Headline release={story.lead} />
        </h3>
        <Byline now={now} story={story} />
        <ShareTags most={first ? 3 : 2} why={story.lead.why} />
      </div>
    </article>
  );
}

function Leader({ release, now }: { release: Release; now?: number }) {
  const { by, publisher, title, why } = release;
  return (
    <article className={classes.leader}>
      <header>
        <Face release={release} />
        <span>
          <b>{publisher}</b>
          <small>{by}</small>
        </span>
      </header>
      <p>
        {release.link ? (
          <a href={release.link} rel="noreferrer" target="_blank">
            {title}
          </a>
        ) : (
          title
        )}
      </p>
      <footer>
        <ShareTags why={why} />
        <Byline now={now} story={{ lead: { ...release, publisher: "Own post" }, others: [] }} />
      </footer>
    </article>
  );
}

function Section({ title, note, children }: { title: string; note: string; children: ReactNode }) {
  return (
    <section aria-label={title}>
      <h2 className={classes.name}>
        {title} <small>{note}</small>
      </h2>
      {children}
    </section>
  );
}

interface FrontPageProps {
  page: Picked;
  now?: number;
  onView: (view: View) => void;
}

/** The day's news at a glance, above everything in order. */
export function FrontPage({ page, now, onView }: FrontPageProps) {
  const { lead, leaders, sections, tiles } = page;
  if (!lead) return null;
  return (
    <div className={`${classes.front} arrive`}>
      <section aria-label="Top stories" className={classes.top}>
        <Cover first now={now} story={lead} />
        {tiles.length ? (
          <div className={classes.row} data-count={tiles.length}>
            {tiles.map((story) => (
              <Cover key={story.lead.id} now={now} story={story} />
            ))}
          </div>
        ) : null}
      </section>
      {leaders.length ? (
        <Section
          note="Central banks, officials and people you follow, in their own posts"
          title="What leaders are saying"
        >
          <div className={classes.row} data-count={leaders.length}>
            {leaders.map((release) => (
              <Leader key={release.id} now={now} release={release} />
            ))}
          </div>
        </Section>
      ) : null}
      {sections.length ? (
        <div className={classes.row} data-count={sections.length}>
          {sections.map(({ area, stories: [first, ...rest] }) => (
            <section
              aria-label={AREA_NAMES[area]}
              className={classes.section}
              data-area={area}
              key={area}
            >
              <header>
                <h2>{AREA_NAMES[area]}</h2>
                <button
                  aria-label={`See all, ${AREA_NAMES[area]}`}
                  onClick={() => onView(area)}
                  type="button"
                >
                  See all
                </button>
              </header>
              <Backdrop credit story={first} />
              {[first, ...rest].map((story) => (
                <article key={story.lead.id}>
                  <h3>
                    <Headline release={story.lead} />
                  </h3>
                  <Byline now={now} story={story} />
                </article>
              ))}
            </section>
          ))}
        </div>
      ) : null}
    </div>
  );
}
