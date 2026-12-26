"use client";

import { Mark } from "@/components/brand/mark";
import { AccountMenu } from "@/features/accounts/components/account-menu";
import type { Account } from "@/features/accounts/lib/access";
import { AccountSwitch } from "@/features/demo/components/account-switch";
import type { AccountInUse } from "@/features/demo/lib/account";
import { setMenuPlace, useMenuPlace } from "@/features/dashboard/lib/menu-place";
import { chooseSide, useMenuSide } from "@/features/dashboard/lib/menu-side";
import {
  type Menu,
  type NavItem,
  SIDES,
  type Side,
  dockItems,
  menuFor,
  TWO_SIDED,
  sideOf,
} from "@/features/dashboard/lib/navigation";
import { PriceTicker } from "@/features/prices/components/price-ticker";
import { AlertBanner } from "@/features/signals/components/alert-banner";
import { AlertBell } from "@/features/signals/components/alert-bell";
import { SignalsProvider } from "@/features/signals/components/signals-provider";
import { ThemeSwitch } from "@/features/theme/components/theme-switch";
import { ROUTES } from "@/lib/constants/routes";
import { tabsToFind } from "@/lib/constants/tabs";
import { useGlide } from "@/lib/motion/use-glide";
import {
  Avatar,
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
  IconChevronLeft,
  IconChevronRight,
  IconDots,
  IconLayoutBottombar,
  IconLayoutSidebar,
  IconSearch,
} from "@tabler/icons-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { type ReactNode, useRef, useState, useEffect } from "react";
import classes from "./dashboard-shell.module.css";

/** The dashboard's front page shows the wallet too, so it counts as the Wallet page. */
function useCurrentPage() {
  const pathname = usePathname();
  return pathname === ROUTES.DASHBOARD ? ROUTES.WALLET : pathname;
}

/** Until the side is known, its pages stay out of sight. Then they fade in, as they do on a switch. */
const sided = (side: Side | null) => (side ? "shown" : "waiting");

function ItemLink({
  item,
  side,
  onClick,
}: {
  item: NavItem;
  side: Side | null;
  onClick?: () => void;
}) {
  const current = useCurrentPage() === item.href;
  const Icon = item.icon;
  return (
    <Link
      aria-current={current ? "page" : undefined}
      className={classes.item}
      data-current={current || undefined}
      data-sided={sideOf(item.href) ? sided(side) : undefined}
      href={item.href}
      // Pages are drawn for each visitor, so without this none would be fetched ahead
      prefetch
      onClick={onClick}
    >
      <Icon aria-hidden size={20} stroke={1.5} />
      <span className={classes.label}>{item.label}</span>
    </Link>
  );
}

function RailName({ name, rail, children }: { name: string; rail: boolean; children: ReactNode }) {
  return (
    <Tooltip
      c="var(--app-text)"
      color="var(--app-raised)"
      disabled={!rail}
      label={name}
      position="right"
    >
      <div>{children}</div>
    </Tooltip>
  );
}

function SideSwitch({
  menu,
  side,
  rail = false,
}: {
  menu: Menu;
  side: Side | null;
  rail?: boolean;
}) {
  const page = useCurrentPage();
  if (menu.sides.length < 2) return null;
  const stays = TWO_SIDED.includes(page);
  return (
    <div aria-label="Crypto or stocks" className={classes.sides} data-side={side} role="group">
      {menu.sides.map((name) => {
        const { label, covers, icon: Icon } = SIDES[name];
        return (
          <RailName key={name} name={covers} rail={rail}>
            <Link
              aria-current={side === name || undefined}
              aria-label={covers}
              className={classes.side}
              href={stays ? page : menu.groups(name)[0].items[0].href}
              onClick={(event) => {
                if (!stays) return;
                // Its other parts and what's been loaded stay as they are
                event.preventDefault();
                chooseSide(name);
              }}
              prefetch
            >
              <Icon aria-hidden size={18} stroke={1.5} />
              <span className={classes.label}>{label}</span>
            </Link>
          </RailName>
        );
      })}
    </div>
  );
}

function Sidebar({
  menu,
  place,
  side,
}: {
  menu: Menu;
  place: "open" | "rail" | "dock";
  side: Side | null;
}) {
  const list = useRef<HTMLDivElement>(null);
  const glide = useGlide(list, "y", `${side} ${useCurrentPage()}`);
  const rail = place === "rail";

  return (
    <aside className={classes.sidebar} inert={place === "dock"}>
      <div className={classes.top}>
        <ThemeIcon className={classes.logo} radius="md" size={42}>
          <Mark />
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

      <SideSwitch menu={menu} rail={rail} side={side} />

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
          {menu.groups(side ?? "stocks").map(({ name, items }) => (
            <div aria-label={name} className={classes.group} key={name} role="group">
              <div aria-hidden className={classes.groupName} data-sided={sided(side)}>
                <span>{name}</span>
              </div>
              {items.map((item) => (
                <RailName key={item.href} name={item.label} rail={rail}>
                  <ItemLink item={item} side={side} />
                </RailName>
              ))}
            </div>
          ))}
          <div className={classes.last}>
            {menu.shared.map((item) => (
              <RailName key={item.href} name={item.label} rail={rail}>
                <ItemLink item={item} side={side} />
              </RailName>
            ))}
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

function Dock({ menu, side }: { menu: Menu; side: Side | null }) {
  const list = useRef<HTMLDivElement>(null);
  const current = useCurrentPage();
  const glide = useGlide(list, "x", `${side} ${current}`);
  const [more, setMore] = useState(false);
  const items = dockItems(menu, side ?? "stocks");
  const behindMore = items.more.some((item) => item.href === current);

  return (
    <nav aria-label="Main" className={classes.dock}>
      <div className={classes.dockFrame}>
        <SideSwitch menu={menu} side={side} />
        <div className={classes.dockList} ref={list}>
          {glide ? (
            <span
              className={classes.marker}
              data-axis="x"
              data-forward={glide.forward || undefined}
              style={{ left: glide.start, right: glide.end }}
            />
          ) : null}
          {items.shown.map((item) => (
            <ItemLink item={item} key={item.href} side={side} />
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
              {items.more.map((item) => (
                <ItemLink item={item} key={item.href} onClick={() => setMore(false)} side={side} />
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
      </div>
    </nav>
  );
}

function PageSearch({ menu }: { menu: Menu }) {
  const router = useRouter();
  return (
    <Select
      aria-label="Search pages"
      className={`${classes.search} gloss-input`}
      comboboxProps={{
        hideDetached: false,
        transitionProps: { transition: "pop-top-left", duration: 180 },
      }}
      data={menu.all.flatMap(({ label, href }) => [
        { label, value: href },
        ...tabsToFind(href).map((tab) => ({ label: `${label}: ${tab.label}`, value: tab.href })),
      ])}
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

/** Shown in place of the account while sign-in isn't set up. */
function Guest() {
  return (
    <Group gap="sm" wrap="nowrap">
      <Avatar color="champagne" radius="xl" variant="filled">
        PF
      </Avatar>
      <Stack gap={0} visibleFrom="sm">
        <Text fw={700} size="sm">
          Guest
        </Text>
        <Text c="dimmed" size="xs">
          Sign-in isn’t set up
        </Text>
      </Stack>
    </Group>
  );
}

export function DashboardShell({
  account = null,
  inUse = "demo",
  connected = false,
  children,
}: {
  /** Null when sign-in isn't set up. */
  account?: Account | null;
  /** Whether the pages show the demo's money or the person's own. */
  inUse?: AccountInUse;
  /** Whether this person has connected a source of live prices. */
  connected?: boolean;
  children: ReactNode;
}) {
  const place = useMenuPlace();
  const menu = menuFor(account);
  const last = useMenuSide(useCurrentPage());
  // The side saved in this browser may be one this account can't open
  const side = last && !menu.sides.includes(last) ? menu.sides[0] : last;
  useEffect(() => {
    // So what a page shows matches its menu
    if (side && side !== last) chooseSide(side);
  }, [side, last]);
  return (
    // It sits around every page, so monitors are checked on all of them
    <SignalsProvider watching={connected && inUse === "real"}>
      <div className={classes.shell}>
        <a className={classes.skip} href="#content">
          Skip to content
        </a>
        <header className={`${classes.header} glass-shell-header`}>
          <PageSearch menu={menu} />
          <PriceTicker connected={connected} />
          <AccountSwitch account={inUse} className={classes.inUse} />
          <Group className={classes.tools} gap="sm" wrap="nowrap">
            <ThemeSwitch />
            {menu.shared.some(({ href }) => href === ROUTES.SIGNALS) ? <AlertBell /> : null}
            {account ? <AccountMenu account={account} /> : <Guest />}
          </Group>
        </header>
        <AlertBanner />
        <Sidebar menu={menu} place={place} side={side} />
        <main className={classes.main} id="content">
          {children}
        </main>
        <Dock menu={menu} side={side} />
      </div>
    </SignalsProvider>
  );
}
