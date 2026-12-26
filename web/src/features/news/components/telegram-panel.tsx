import { Panel } from "@/components/page/panel";
import type { Groups } from "../lib/types";
import { telegramOff } from "../lib/views";
import classes from "./news-page.module.css";

/** Which of the owner's Telegram groups are in the feed, and how to change that. */
export function TelegramPanel({ groups }: { groups: Groups }) {
  const { lost, names } = groups;
  return (
    <Panel
      note="Only in this app, on this computer. Messages are read from Telegram while it runs, and aren’t stored."
      title="Your Telegram groups"
    >
      <p className={classes.state}>
        {telegramOff(groups) ?? "Connected, and new messages arrive by themselves."}
      </p>
      {names.length ? (
        <ul aria-label="Your Telegram groups" className={classes.accounts}>
          {names.map((name, place) => (
            // Two groups can have the same name
            <li key={`${place} ${name}`}>
              <div>
                <b>{name}</b>
                {lost.includes(name) ? (
                  <span className={classes.quiet}>Telegram doesn’t let you read this one now</span>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      ) : null}
      <p className={classes.quiet}>
        To sign in or change the groups, run npm run telegram. To sign out, run npm run
        telegram:out.
      </p>
    </Panel>
  );
}
