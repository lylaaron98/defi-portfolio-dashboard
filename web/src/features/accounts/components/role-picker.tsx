import { Radio, Stack } from "@mantine/core";
import { ROLE_NAMES, ROLES, type Role } from "../lib/access";

export function RolePicker({ value, onChange }: { value: Role; onChange: (role: Role) => void }) {
  return (
    <Radio.Group label="Role" onChange={(role) => onChange(role as Role)} value={value}>
      <Stack gap="xs" mt="xs">
        {ROLES.map((role) => (
          <Radio
            description={ROLE_NAMES[role].reach}
            key={role}
            label={ROLE_NAMES[role].label}
            value={role}
          />
        ))}
      </Stack>
    </Radio.Group>
  );
}
