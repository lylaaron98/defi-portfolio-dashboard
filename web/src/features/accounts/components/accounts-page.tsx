"use client";

import { DataTable } from "@/components/page/data-table";
import { Panel } from "@/components/page/panel";
import { Button, Modal, Stack, Text, Title } from "@mantine/core";
import { useMediaQuery } from "@mantine/hooks";
import { IconUserPlus } from "@tabler/icons-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { type Person, ROLE_NAMES, ROLES } from "../lib/access";
import { AddAccount } from "./add-account";
import { ChangeAccount } from "./change-account";

export function AccountsPage({ people, self }: { people: Person[]; self: string }) {
  const router = useRouter();
  const phone = useMediaQuery("(max-width: 40rem)");
  const [open, setOpen] = useState(false);
  const [picked, setPicked] = useState<Person | null>(null);
  const [said, setSaid] = useState("");

  const show = (person: Person | null) => {
    setPicked(person);
    setSaid("");
    setOpen(true);
  };
  const done = (text: string) => {
    setOpen(false);
    setSaid(text);
    router.refresh();
  };

  return (
    <Stack gap="xl">
      <Stack className="arrive" gap={4}>
        <Title order={1}>Accounts</Title>
        <Text c="dimmed" size="sm">
          Who can sign in, and what they can open. Nobody can sign up by themselves.
        </Text>
      </Stack>
      <Panel
        title="Who can sign in"
        tools={
          <Button
            leftSection={<IconUserPlus aria-hidden size={16} />}
            onClick={() => show(null)}
            radius="xl"
          >
            Add an account
          </Button>
        }
      >
        <DataTable
          columns={[
            { name: "Name", show: ({ name }) => name, sub: ({ email }) => email },
            { name: "Role", show: ({ role }) => ROLE_NAMES[role].label },
            { name: "State", show: ({ blocked }) => (blocked ? "Blocked" : "Can sign in") },
            { name: "Added", show: ({ added }) => added, wide: true },
            {
              name: "Change",
              show: (person) =>
                person.id === self ? (
                  "This is you"
                ) : (
                  <Button
                    aria-label={`Change ${person.name}`}
                    onClick={() => show(person)}
                    radius="xl"
                    size="xs"
                    variant="light"
                  >
                    Change
                  </Button>
                ),
            },
          ]}
          id={({ id }) => id}
          label="Accounts"
          rows={people}
        />
        <Text role="status" size="sm">
          {said}
        </Text>
      </Panel>
      <Panel
        note="The server checks these on every page, not only in the menu. A change works straight away."
        order={2}
        title="What each role opens"
      >
        <DataTable
          across={1}
          columns={[
            { name: "Role", show: (role) => ROLE_NAMES[role].label },
            { name: "Opens", show: (role) => ROLE_NAMES[role].reach },
          ]}
          id={(role) => role}
          label="Roles"
          rows={[...ROLES]}
        />
      </Panel>
      <Modal
        closeButtonProps={{ "aria-label": "Close" }}
        fullScreen={phone}
        onClose={() => setOpen(false)}
        opened={open}
        overlayProps={{ backgroundOpacity: 0.55 }}
        radius={phone ? 0 : "28px"}
        styles={{
          content: { background: "var(--app-raised)" },
          header: { background: "var(--app-raised)" },
          title: { fontSize: "1.25rem", fontWeight: 700 },
        }}
        title={picked ? `Change ${picked.name}` : "Add an account"}
      >
        {picked ? (
          <ChangeAccount key={picked.id} onDone={done} person={picked} />
        ) : (
          <AddAccount onDone={done} />
        )}
      </Modal>
    </Stack>
  );
}
