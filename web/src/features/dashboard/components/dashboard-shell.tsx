"use client";

import { setMenuPlace, useMenuPlace } from "@/features/dashboard/lib/menu-place";
import {
  DOCK_ITEMS,
  MORE_ITEMS,
  NAV,
  NAV_GROUPS,
  type NavItem,
  SETTINGS,
} from "@/features/dashboard/lib/navigation";
import { ThemeSwitch } from "@/features/theme/components/theme-switch";
import { ConnectWalletButton } from "@/features/wallet/components/ConnectWalletButton";
import { useWallet } from "@/features/wallet/hooks/useWallet";
import { ROUTES } from "@/lib/constants/routes";
import { useGlide } from "@/lib/motion/use-glide";
import {
  Avatar,
  Box,
  Group,
  Popover,
  Select,
  Stack,
  Text,
  ThemeIcon,
  Tooltip,
  UnstyledButton,
} from "@mantine/core";
import {
  IconBrandDatabricks,
  IconChevronLeft,
  IconChevronRight,
  IconDots,
  IconLayoutBottombar,
  IconLayoutSidebar,
  IconSearch,
} from "@tabler/icons-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { type ReactNode, useRef, useState } from "react";
import classes from "./dashboard-shell.module.css";

/** The dashboard's front page shows the wallet too, so it counts as the Wallet page. */
function useCurrentPage() {
  const pathname = usePathname();
  return pathname === ROUTES.DASHBOARD ? ROUTES.WALLET : pathname;
}

function ItemLink({ item, onClick }: { item: NavItem; onClick?: () => void }) {
  const current = useCurrentPage() === item.href;
  const Icon = item.icon;
  return (
    <Link
      aria-current={current ? "page" : undefined}
      className={classes.item}
      data-current={current || undefined}
      href={item.href}
      onClick={onClick}
      prefetch={false}
    >
      <Icon aria-hidden size={20} stroke={1.5} />
      <span className={classes.label}>{item.label}</span>
    </Link>
  );
}

function SideLink({ item, rail }: { item: NavItem; rail: boolean }) {
  return (
    <Tooltip
      c="var(--app-text)"
      color="var(--app-raised)"
      disabled={!rail}
      label={item.label}
      position="right"
    >
      <div>
        <ItemLink item={item} />
      </div>
    </Tooltip>
  );
}

function Sidebar({ place }: { place: "open" | "rail" | "dock" }) {
  const list = useRef<HTMLDivElement>(null);
  const glide = useGlide(list, "y", useCurrentPage());
  const rail = place === "rail";

  return (
    <aside className={classes.sidebar} inert={place === "dock"}>
      <div className={classes.top}>
        <ThemeIcon className={classes.logo} radius="md" size={42}>
          <IconBrandDatabricks aria-hidden size={24} />
        </ThemeIcon>
        <div className={classes.name}>
          <Text fw={800} lh={1.3} size="xl" translate="no">
            PulseFi
          </Text>
          <Text c="dimmed" size="xs">
            Trading cockpit
          </Text>
        </div>
        <UnstyledButton
          aria-expanded={!rail}
          aria-label={rail ? "Open the menu" : "Narrow the menu"}
          className={classes.toggle}
          onClick={() => setMenuPlace(rail ? "open" : "rail")}
        >
          {rail ? (
            <IconChevronRight aria-hidden size={16} />
          ) : (
            <IconChevronLeft aria-hidden size={16} />
          )}
        </UnstyledButton>
      </div>

      <nav aria-label="Main" className={classes.scroll}>
        <div className={classes.list} ref={list}>
          {glide ? (
            <span
              className={classes.marker}
              data-axis="y"
              data-forward={glide.forward || undefined}
              style={{ top: glide.start, bottom: glide.end }}
            />
          ) : null}
          {NAV_GROUPS.map(({ name, items }) => (
            <div aria-label={name} className={classes.group} key={name} role="group">
              <div aria-hidden className={classes.groupName}>
                <span>{name}</span>
              </div>
              {items.map((item) => (
                <SideLink item={item} key={item.href} rail={rail} />
              ))}
            </div>
          ))}
          <div className={classes.last}>
            <SideLink item={SETTINGS} rail={rail} />
          </div>
        </div>
      </nav>

      <UnstyledButton className={classes.item} onClick={() => setMenuPlace("dock")}>
        <IconLayoutBottombar aria-hidden size={20} stroke={1.5} />
        <span className={classes.label}>Use bottom menu</span>
      </UnstyledButton>
    </aside>
  );
}

function Dock() {
  const list = useRef<HTMLDivElement>(null);
  const current = useCurrentPage();
  const glide = useGlide(list, "x", current);
  const [more, setMore] = useState(false);
  const behindMore = MORE_ITEMS.some((item) => item.href === current);

  return (
    <nav aria-label="Main" className={classes.dock}>
      <div className={classes.dockList} ref={list}>
        {glide ? (
          <span
            className={classes.marker}
            data-axis="x"
            data-forward={glide.forward || undefined}
            style={{ left: glide.start, right: glide.end }}
          />
        ) : null}
        {DOCK_ITEMS.map((item) => (
          <ItemLink item={item} key={item.href} />
        ))}
        <Popover
          classNames={{ dropdown: classes.more }}
          hideDetached={false}
          offset={18}
          onChange={setMore}
          opened={more}
          position="top-end"
          returnFocus
          transitionProps={{ transition: "pop-bottom-right", duration: 220 }}
          trapFocus
        >
          <Popover.Target>
            <UnstyledButton
              className={classes.item}
              data-current={behindMore || undefined}
              onClick={() => setMore((open) => !open)}
            >
              <IconDots aria-hidden size={20} stroke={1.5} />
              <span className={classes.label}>More</span>
            </UnstyledButton>
          </Popover.Target>
          <Popover.Dropdown aria-label="More pages">
            {MORE_ITEMS.map((item) => (
              <ItemLink item={item} key={item.href} onClick={() => setMore(false)} />
            ))}
            <div className={classes.wideOnly}>
              <hr />
              <UnstyledButton
                className={classes.item}
                onClick={() => {
                  setMore(false);
                  setMenuPlace("open");
                }}
              >
                <IconLayoutSidebar aria-hidden size={20} stroke={1.5} />
                <span>Use side menu</span>
              </UnstyledButton>
            </div>
          </Popover.Dropdown>
        </Popover>
      </div>
    </nav>
  );
}

function PageSearch() {
  const router = useRouter();
  return (
    <Select
      aria-label="Search pages"
      className={`${classes.search} gloss-input`}
      comboboxProps={{
        hideDetached: false,
        transitionProps: { transition: "pop-top-left", duration: 180 },
      }}
      data={NAV.map(({ label, href }) => ({ label, value: href }))}
      leftSection={<IconSearch aria-hidden size={16} />}
      nothingFoundMessage="No page with that name"
      onChange={(href) => href && router.push(href)}
      placeholder="Search pages"
      radius="xl"
      rightSection={<span />}
      rightSectionWidth={12}
      searchable
      size="md"
      value={null}
    />
  );
}

function WalletIdentity() {
  const { address } = useWallet();
  return (
    <Group gap="sm" wrap="nowrap">
      <Avatar color="champagne" radius="xl" variant="filled">
        {address ? address.slice(2, 4).toUpperCase() : "PF"}
      </Avatar>
      <Stack gap={0} visibleFrom="sm">
        <Text fw={700} size="sm">
          {address ? "Connected wallet" : "Guest"}
        </Text>
        <Text c="dimmed" size="xs">
          {address ? `${address.slice(0, 6)}...${address.slice(-4)}` : "No wallet connected"}
        </Text>
      </Stack>
    </Group>
  );
}

export function DashboardShell({ children }: { children: ReactNode }) {
  const place = useMenuPlace();
  return (
    <div className={classes.shell}>
      <a className={classes.skip} href="#content">
        Skip to content
      </a>
      <header className={`${classes.header} glass-shell-header`}>
        <PageSearch />
        <Group className={classes.tools} gap="sm" wrap="nowrap">
          <ThemeSwitch />
          <Box visibleFrom="sm">
            <ConnectWalletButton />
          </Box>
          <WalletIdentity />
        </Group>
      </header>
      <Sidebar place={place} />
      <main className={classes.main} id="content">
        {children}
      </main>
      <Dock />
    </div>
  );
}
