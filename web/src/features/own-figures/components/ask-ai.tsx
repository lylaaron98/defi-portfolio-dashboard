"use client";

import { Alert, Button, Stack, Text, Textarea } from "@mantine/core";
import { IconSparkles } from "@tabler/icons-react";
import { useEffect, useState } from "react";
import type { Kind, Texts } from "../lib/fields";
import { MOST_LETTERS } from "../lib/ai";
import { type Line, Review } from "./review";

type Ready = "asking" | "yes" | "no key" | "elsewhere";

const WHY: Partial<Record<Ready, string>> = {
  "no key":
    "This needs your own Claude API key, which is paid for by use. When you have one, put it in the .env file as ANTHROPIC_API_KEY and start the app again. Never type it into this page.",
  elsewhere:
    "This only works when the app runs on your own computer with npm run local, and it needs your own paid Claude API key. This site is open to anyone, so it holds no key.",
};

/** Turns pasted words into lines to check. The AI never saves anything itself. */
export function AskAi({ kind, onDone }: { kind: Kind; onDone: () => void }) {
  const [ready, setReady] = useState<Ready>("asking");
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const [answer, setAnswer] = useState<{ lines: Line[]; times: number }>({ lines: [], times: 0 });

  useEffect(() => {
    let here = true;
    fetch("/api/read-figures")
      .then((reply) => reply.json())
      .then(({ ready: found }) => here && setReady(found))
      .catch(() => here && setReady("elsewhere"));
    return () => {
      here = false;
    };
  }, []);

  const send = async () => {
    setBusy(true);
    setProblem("");
    setAnswer({ lines: [], times: answer.times + 1 });
    try {
      const reply = await fetch("/api/read-figures", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind, text }),
      });
      const content: { rows?: Texts[]; problem?: string } = await reply.json();
      if (!reply.ok || !content.rows) setProblem(content.problem ?? "That didn’t work. Try again.");
      else if (!content.rows.length) setProblem(`It found no ${kind} in this.`);
      else {
        const lines = content.rows.map((texts, index) => ({ line: index + 1, texts }));
        setAnswer({ lines, times: answer.times + 1 });
      }
    } catch {
      setProblem("The app didn’t answer. Check that it’s still running, then try again.");
    }
    setBusy(false);
  };

  if (ready === "asking") {
    return (
      <Text c="dimmed" size="sm">
        Checking whether AI is set up…
      </Text>
    );
  }
  if (WHY[ready]) {
    return (
      <Alert
        icon={<IconSparkles aria-hidden />}
        radius="lg"
        title="AI isn’t set up here"
        variant="light"
      >
        {WHY[ready]} Typing and uploading work without it.
      </Alert>
    );
  }
  return (
    <Stack gap="md">
      <Textarea
        autosize
        description="Paste a statement, a table or your own notes. It’s sent to Anthropic to be read, and each try costs a little. Leave out account numbers."
        label={`Your ${kind}, in any form`}
        maxLength={MOST_LETTERS}
        maxRows={14}
        minRows={6}
        onChange={(event) => setText(event.currentTarget.value)}
        radius="md"
        value={text}
      />
      <Button
        disabled={!text.trim()}
        leftSection={<IconSparkles aria-hidden size={16} />}
        loading={busy}
        onClick={send}
        radius="xl"
        style={{ alignSelf: "flex-start" }}
      >
        Read it
      </Button>
      {problem ? (
        <Alert color="yellow" radius="lg" role="alert" variant="light">
          {problem}
        </Alert>
      ) : null}
      {answer.lines.length ? (
        <>
          <Text size="sm">
            AI can misread things. Check every line against your own copy before you add it.
          </Text>
          <Review key={answer.times} kind={kind} lines={answer.lines} onDone={onDone} />
        </>
      ) : null}
    </Stack>
  );
}
