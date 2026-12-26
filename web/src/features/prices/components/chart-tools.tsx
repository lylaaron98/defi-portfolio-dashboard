"use client";

import {
  ActionIcon,
  Button,
  Checkbox,
  CloseButton,
  Group,
  Popover,
  SegmentedControl,
  Stack,
  Text,
  UnstyledButton,
} from "@mantine/core";
import {
  IconArrowBackUp,
  IconCheck,
  IconMathFunction,
  IconPencil,
  IconTargetArrow,
  IconTrash,
} from "@tabler/icons-react";
import { type ReactNode, useRef, useState } from "react";
import type { Drawings } from "../hooks/use-drawings";
import type { Candle } from "../lib/candles";
import { dollars } from "../lib/chart-data";
import { moment } from "../lib/chart-look";
import { chartStyle } from "../lib/chart-style";
import { type Tool, TOOL_NAMES, TOOLS } from "../lib/drawings";
import {
  type Signal,
  STRATEGY_NAMES,
  strategy as strategyOf,
  type StrategyName,
} from "../lib/strategies";
import { study, STUDY_NAMES } from "../lib/studies";
import classes from "./chart-tools.module.css";

/** Inside the chart's own panel, because full screen covers everything outside it. */
function Choices({
  label,
  count,
  icon,
  children,
}: {
  label: string;
  count: number;
  icon: ReactNode;
  children: (close: () => void) => ReactNode;
}) {
  const [opened, setOpened] = useState(false);
  const list = useRef<HTMLDivElement>(null);
  return (
    <Popover
      hideDetached={false}
      onChange={setOpened}
      opened={opened}
      position="bottom-end"
      radius="lg"
      shadow="lg"
      transitionProps={{
        onEntered: () => list.current?.scrollIntoView({ block: "nearest", behavior: "smooth" }),
      }}
      trapFocus
      width={320}
      withinPortal={false}
    >
      <Popover.Target>
        <Button
          aria-label={count ? `${label}, ${count} on` : label}
          className={classes.button}
          leftSection={icon}
          onClick={() => setOpened(!opened)}
          radius="xl"
          size="xs"
          variant={count ? "filled" : "light"}
        >
          <span>{label}</span>
        </Button>
      </Popover.Target>
      <Popover.Dropdown aria-label={label} className={classes.choices} data-choices ref={list}>
        {children(() => setOpened(false))}
      </Popover.Dropdown>
    </Popover>
  );
}

export function ChartTools({ drawing, onDraw }: { drawing: boolean; onDraw: () => void }) {
  const style = chartStyle.use();
  const pick = (strategy: StrategyName | null) => chartStyle.save({ ...style, strategy });
  return (
    <>
      <Choices
        count={style.strategy ? 1 : 0}
        icon={<IconTargetArrow aria-hidden size={16} />}
        label="Strategies"
      >
        {(close) => (
          <Stack gap={2}>
            {STRATEGY_NAMES.map((name) => {
              const { label, about } = strategyOf(name);
              const on = style.strategy === name;
              return (
                <UnstyledButton
                  aria-pressed={on}
                  className={classes.choice}
                  key={name}
                  onClick={() => {
                    pick(on ? null : name);
                    close();
                  }}
                >
                  <Text fw={600} size="sm">
                    {label}
                  </Text>
                  {on ? <IconCheck aria-hidden size={16} /> : null}
                  <Text c="dimmed" size="xs">
                    {about}
                  </Text>
                </UnstyledButton>
              );
            })}
          </Stack>
        )}
      </Choices>
      <Choices
        count={style.studies.length}
        icon={<IconMathFunction aria-hidden size={16} />}
        label="Indicators"
      >
        {() => (
          <Checkbox.Group
            aria-label="Indicators"
            onChange={(next) =>
              // Always in the same order, whichever was picked first
              chartStyle.save({
                ...style,
                studies: STUDY_NAMES.filter((name) => next.includes(name)),
              })
            }
            value={style.studies}
          >
            <Stack gap="sm" p={6}>
              {STUDY_NAMES.map((name) => (
                <Checkbox
                  description={study(name).about}
                  key={name}
                  label={study(name).label}
                  size="sm"
                  value={name}
                />
              ))}
            </Stack>
          </Checkbox.Group>
        )}
      </Choices>
      <Button
        aria-expanded={drawing}
        aria-label="Draw"
        className={classes.button}
        leftSection={<IconPencil aria-hidden size={16} />}
        onClick={onDraw}
        radius="xl"
        size="xs"
        variant={drawing ? "filled" : "light"}
      >
        <span>Draw</span>
      </Button>
    </>
  );
}

export function DrawingTools({ drawings, onClose }: { drawings: Drawings; onClose: () => void }) {
  const { tool, selected, list, undo } = drawings;
  return (
    <Group aria-label="Drawing tools" className={classes.drawing} gap="xs" role="group">
      <SegmentedControl
        aria-label="What to draw"
        data={TOOL_NAMES.map((name) => ({ value: name, label: TOOLS[name].label }))}
        onChange={(next) => drawings.pick(next as Tool)}
        radius="xl"
        size="xs"
        value={tool ?? ""}
      />
      <Group gap={6} wrap="nowrap">
        <ActionIcon
          aria-label="Undo"
          disabled={!undo}
          onClick={undo}
          radius="xl"
          size="lg"
          variant="light"
        >
          <IconArrowBackUp size={16} />
        </ActionIcon>
        <Button
          disabled={!list.length}
          leftSection={<IconTrash aria-hidden size={14} />}
          onClick={() => (selected ? drawings.remove(selected) : drawings.clear())}
          radius="xl"
          size="xs"
          variant="light"
        >
          {selected ? "Delete" : "Clear all"}
        </Button>
        <CloseButton aria-label="Close the drawing tools" onClick={onClose} radius="xl" />
      </Group>
      <Text aria-live="polite" c="dimmed" className={classes.how} size="xs">
        {tool
          ? TOOLS[tool].how
          : selected
            ? "Drag it or its ends to move it. Tap anywhere else when you’re done."
            : "Pick what to draw. Tap something you’ve drawn to move or delete it."}
      </Text>
    </Group>
  );
}

/** What the chosen strategy looks for, and where it last found it. */
export function StrategyNote({
  name,
  signals,
  candles,
  daily,
  works,
  onShorter,
}: {
  name: StrategyName;
  signals: Signal[];
  candles: Candle[];
  daily: boolean;
  /** False when the candles are too long for it. */
  works: boolean;
  onShorter: () => void;
}) {
  const { label, buy, sell } = strategyOf(name);
  const style = chartStyle.use();
  const last = signals[signals.length - 1];
  return (
    <div aria-label={`${label} strategy`} className={classes.strategy} role="group">
      <Text size="sm">
        <b>{label}.</b> <b className={classes.buy}>Buy</b> when {buy}.{" "}
        <b className={classes.sell}>Sell</b> when {sell}.
      </Text>
      <CloseButton
        aria-label={`Remove ${label}`}
        onClick={() => chartStyle.save({ ...style, strategy: null })}
        radius="xl"
        size="sm"
      />
      {works ? (
        <Text c="dimmed" size="xs">
          {last
            ? `${signals.length} ${signals.length === 1 ? "signal" : "signals"} on this chart. Latest: ${last.side} at ${dollars(candles[last.index].close)}, ${moment(candles[last.index].time, daily)}. `
            : "No signals on these candles. "}
          A textbook rule to study, not advice. The marks don’t say if it made money.
        </Text>
      ) : (
        <Group gap="xs">
          <Text c="dimmed" size="xs">
            It works within one day, so it needs shorter candles.
          </Text>
          <Button onClick={onShorter} radius="xl" size="compact-xs" variant="light">
            Use 5-minute candles
          </Button>
        </Group>
      )}
    </div>
  );
}
