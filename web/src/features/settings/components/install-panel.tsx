import { Panel } from "@/components/page/panel";
import { List, Text, Title } from "@mantine/core";
import classes from "./install-panel.module.css";

const PHONES = [
  {
    name: "iPhone, in Safari",
    steps: [
      "Open this site and tap the three dots beside the address, then Share.",
      "Scroll down and tap Add to Home Screen.",
      "Leave Open as Web App on, then tap Add.",
    ],
  },
  {
    name: "Android, in Chrome",
    steps: [
      "Open this site and tap the three dots at the top.",
      "Tap Add to home screen, or Install app if that’s what it says.",
      "Tap Install.",
    ],
  },
];

/** How to put the app on a phone. It hides itself in the installed app. */
export function InstallPanel({ order = 1 }: { order?: number }) {
  return (
    <div className={classes.install}>
      <Panel
        note="Gives the app its own icon and the whole screen. It’s free, needs no app store, and always opens the latest version. It still needs the internet."
        order={order}
        title="Install on your phone"
      >
        <div className={classes.phones}>
          {PHONES.map(({ name, steps }) => (
            <div key={name}>
              <Title mb="xs" order={3} size="h5">
                {name}
              </Title>
              <List size="sm" spacing={4} type="ordered">
                {steps.map((step) => (
                  <List.Item key={step}>{step}</List.Item>
                ))}
              </List>
            </div>
          ))}
        </div>
        <Text c="dimmed" size="sm" style={{ textWrap: "pretty" }}>
          On an iPhone, the installed app keeps its own copy of the figures you add, apart from
          Safari’s. To move them, download a backup in Safari, then bring it back in the app. Both
          are under Your own figures.
        </Text>
      </Panel>
    </div>
  );
}
