import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";

// The app only ever reads. Nothing in it may be able to ask a wallet to connect or sign.
const PACKAGES =
  /^(wagmi|viem|ethers|web3|web3modal|permissionless)$|^@(wagmi|rainbow-me|walletconnect|web3modal|reown|metamask|coinbase|base-org|safe-global|gemini-wallet|solana|ethersproject|web3-react|web3-onboard)\//;
const CALLS =
  /\.ethereum\b|eip6963|eth_(requestAccounts|accounts|sign|sendTransaction|sendRawTransaction)|personal_sign|wallet_[a-z]+[A-Z]/;

const web = process.cwd();

it("installs no package that can connect to a wallet", () => {
  const { packages } = JSON.parse(readFileSync(path.join(web, "package-lock.json"), "utf8")) as {
    packages: Record<string, unknown>;
  };
  const names = Object.keys(packages).map((key) => key.split("node_modules/").pop()!);
  expect(names).toContain("next");
  expect(names.filter((name) => PACKAGES.test(name))).toEqual([]);
});

it("has no code that talks to a wallet", () => {
  const files = readdirSync(path.join(web, "src"), { recursive: true, encoding: "utf8" }).filter(
    (file) => /\.(ts|tsx)$/.test(file) && !file.endsWith("no-wallet-code.test.ts"),
  );
  expect(files.length).toBeGreaterThan(50);
  const found = files.filter((file) =>
    CALLS.test(readFileSync(path.join(web, "src", file), "utf8")),
  );
  expect(found).toEqual([]);
});
