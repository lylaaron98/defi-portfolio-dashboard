import { Alert, Paper, Stack, Text, ThemeIcon, Title } from "@mantine/core";
import { IconBrandDatabricks } from "@tabler/icons-react";
import { LoginForm } from "./login-form";

export function LoginPage({ working, next }: { working: boolean; next: string }) {
  return (
    <main style={{ display: "grid", minHeight: "100dvh", padding: 16, placeItems: "center" }}>
      <Paper
        className="glass-panel arrive"
        maw={420}
        p={{ base: "lg", sm: 36 }}
        radius="28px"
        w="100%"
      >
        <Stack gap="xl">
          <Stack gap="md">
            <ThemeIcon color="champagne" radius="md" size={42}>
              <IconBrandDatabricks aria-hidden size={24} />
            </ThemeIcon>
            <div>
              <Title order={1} size="h2">
                Sign in to <span translate="no">PulseFi</span>
              </Title>
              <Text c="dimmed" mt={4} size="sm">
                Only an admin can add an account.
              </Text>
            </div>
          </Stack>
          {working ? (
            <LoginForm next={next} />
          ) : (
            <Alert
              color="red"
              radius="lg"
              role="alert"
              title="Sign-in isn’t working"
              variant="light"
            >
              The app stays shut until it’s fixed. If you run it, check the sign-in settings and the
              accounts database.
            </Alert>
          )}
        </Stack>
      </Paper>
    </main>
  );
}
