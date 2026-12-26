"use client";

import { amount, weekday } from "@/lib/format";
import {
  IconBrandBluesky,
  IconMessages,
  IconBuildingBank,
  IconNews,
  IconPlayerPlayFilled,
} from "@tabler/icons-react";
import Image from "next/image";
import { useState } from "react";
import { howLongAgo } from "../lib/real-news";
import { apart, type Story } from "../lib/stories";
import type { Release } from "../lib/types";
import classes from "./feed.module.css";

/** A message in a chat can be far longer than a post. */
const LONG = 600;
const ICONS = { official: IconBuildingBank, site: IconNews, social: IconBrandBluesky };

/**
 * A picture straight from Bluesky's own servers. It isn't resized by this site, which has a free limit, and
 * goes away if it can't be shown.
 */
function Picture({ address, size }: { address: string; size: [number, number] }) {
  const [broken, setBroken] = useState(false);
  return broken ? null : (
    <Image
      alt=""
      height={size[1]}
      onError={() => setBroken(true)}
      referrerPolicy="no-referrer"
      src={address}
      unoptimized
      width={size[0]}
    />
  );
}

/** Who wrote it: their own picture, or a sign for what kind of source it is. */
export function Face({ release: { app, face, kind } }: { release: Release }) {
  const Icon = app ? IconMessages : ICONS[kind];
  return (
    <span className={classes.face} data-kind={kind}>
      <Icon aria-hidden size={20} stroke={1.7} />
      {face ? <Picture address={face} key={face} size={[44, 44]} /> : null}
    </span>
  );
}

export function FeedItem({ story: { lead, others }, now }: { story: Story; now?: number }) {
  const [whole, setWhole] = useState(false);
  const { by, delay, kind, link, post, publisher, published, seen, summary, title, topic, why } =
    lead;
  const words = whole || title.length <= LONG ? title : `${title.slice(0, LONG - 100).trimEnd()}…`;
  return (
    <li>
      <Face release={lead} />
      <article>
        <div className={classes.from}>
          <b>{publisher}</b>
          <span>{topic ?? by}</span>
          <span>{now && lead.at ? howLongAgo(now - lead.at, lead.day) : weekday(lead.day)}</span>
        </div>
        <h3>
          {link ? (
            <a href={link} rel="noreferrer" target="_blank">
              {words}
            </a>
          ) : (
            words
          )}
        </h3>
        {words === title ? null : (
          <button className={classes.whole} onClick={() => setWhole(true)} type="button">
            Show all of it
          </button>
        )}
        {summary ? <p>{summary}</p> : null}
        <Card release={lead} />
        {why?.length ? (
          <ul aria-label="What it’s about" className={classes.why}>
            {why.map((each) => (
              <li key={each}>{each}</li>
            ))}
          </ul>
        ) : null}
        <div className={classes.when}>
          {kind === "official" ? <b>Straight from the source</b> : null}
          {kind === "social" ? <b>Not confirmed</b> : null}
          <span>
            Out {published}
            {seen ? ", " : ""}
          </span>
          {seen ? <span>seen {seen}</span> : null}
          {delay ? <span>({delay === "at once" ? delay : `${delay} later`})</span> : null}
          {post && post !== link ? (
            <a href={post} rel="noreferrer" target="_blank">
              See the post
            </a>
          ) : null}
        </div>
        {others.length ? <Others lead={lead} others={others} /> : null}
      </article>
    </li>
  );
}

/** The post's picture, and the page it links to. */
function Card({ release: { link, picture, post, story, video } }: { release: Release }) {
  if (!picture && !story) return null;
  return (
    <a
      className={classes.card}
      href={(video ? post : story?.link) ?? link}
      rel="noreferrer"
      target="_blank"
    >
      {picture ? (
        <span className={classes.picture}>
          <Picture address={picture} size={[1200, 630]} />
          {video ? (
            <i>
              <IconPlayerPlayFilled aria-hidden size={22} />
            </i>
          ) : null}
        </span>
      ) : null}
      <span className={classes.page}>
        {story?.title ? <strong>{story.title}</strong> : null}
        <small>
          {video
            ? "Watch on Bluesky"
            : story
              ? (story.site ?? "Read the story")
              : "See the picture on Bluesky"}
        </small>
      </span>
    </a>
  );
}

/** Who else has the story, and who had it first. */
function Others({ lead, others }: { lead: Release; others: Release[] }) {
  const [first] = others;
  const started = lead.at ?? 0;
  const early = (first.at ?? 0) < started;
  const rest = others.length - 1;
  return (
    <details className={classes.others}>
      <summary>
        Also from {first.publisher}
        {rest ? ` and ${amount(rest)} more` : ""}
        {early ? `, which had it ${apart(started, first.at ?? 0)}` : ""}
      </summary>
      <ul aria-label="The same story elsewhere">
        {others.map(({ at, id, kind, link, publisher, title }) => (
          <li key={id}>
            <a href={link} rel="noreferrer" target="_blank">
              {title}
            </a>
            <span className={classes.quiet}>
              {publisher}, {apart(started, at ?? 0)}
              {kind === "social" ? ". Not confirmed" : ""}
            </span>
          </li>
        ))}
      </ul>
    </details>
  );
}
