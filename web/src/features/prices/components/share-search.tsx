"use client";

import { Autocomplete, Text } from "@mantine/core";
import { useDebouncedValue } from "@mantine/hooks";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { z } from "zod";
import { askSite } from "../lib/ask-site";
import { type Share, shareSchema } from "../lib/shares";

const answerSchema = z.object({ shares: z.array(shareSchema) });
const PAUSE = 300;

interface ShareSearchProps {
  label: string;
  onPick: (share: Share) => void;
}

/** Finds a US share or fund by its symbol or its name. */
export function ShareSearch({ label, onPick }: ShareSearchProps) {
  const [text, setText] = useState("");
  const [settled] = useDebouncedValue(text.trim(), PAUSE);
  const { data, error, isFetching } = useQuery({
    enabled: settled !== "",
    queryKey: ["shares", settled],
    queryFn: ({ signal }) =>
      askSite(`/api/prices/search?${new URLSearchParams({ text: settled })}`, answerSchema, signal),
    retry: false,
    staleTime: 5 * 60_000,
  });
  const shares = text.trim() ? (data?.shares ?? []) : [];
  const nothing =
    settled !== "" && settled === text.trim() && !isFetching && data && !shares.length;

  return (
    <Autocomplete
      aria-label={label}
      data={shares.map(({ symbol }) => symbol)}
      error={error?.message}
      // The site has already picked out what matches, by name as well as by symbol
      filter={({ options }) => options}
      maw={420}
      maxLength={50}
      onChange={setText}
      onKeyDown={({ key, currentTarget }) => {
        // Enter takes the first match, unless the arrow keys have already chosen one
        const chosen = currentTarget.getAttribute("aria-activedescendant");
        if (key !== "Enter" || chosen || !shares.length) return;
        onPick(shares[0]);
        setText(shares[0].symbol);
        currentTarget.blur();
      }}
      onOptionSubmit={(symbol) => {
        const share = shares.find((each) => each.symbol === symbol);
        if (share) onPick(share);
      }}
      placeholder="Look up a share, such as AAPL"
      radius="xl"
      renderOption={({ option }) => (
        <div>
          <Text fw={700} size="sm" translate="no">
            {option.value}
          </Text>
          <Text c="dimmed" size="xs">
            {shares.find((each) => each.symbol === option.value)?.name}
          </Text>
        </div>
      )}
      description={nothing ? "No US share or fund matches that." : undefined}
      inputWrapperOrder={["label", "input", "description", "error"]}
      value={text}
      w="100%"
    />
  );
}
