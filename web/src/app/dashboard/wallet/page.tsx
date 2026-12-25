import { ROUTES } from "@/lib/constants/routes";
import { guardPage } from "@/server/accounts";
import { WalletForVisitor } from "@/server/own-wallet";

export default async function WalletPage() {
  await guardPage(ROUTES.WALLET);
  return <WalletForVisitor />;
}
