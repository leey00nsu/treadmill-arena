import { audienceCatalog } from "@/entities/collection/catalog";
import { AudienceProvider } from "@/features/arena-playback/audience-layer";
import { Arena } from "@/features/arena-playback/arena";
import { WalletDialog, WalletTrigger } from "@/features/point-wallet/wallet-dialog";
import { LoginDialog } from "@/features/sign-in/auth-entry";
import { PixelButton } from "@/shared/ui/pixel/pixel-ui";

export const metadata = { title: "경기장 | Treadmill Arena" };

export default function ArenaPage() {
  const login = <LoginDialog trigger={<PixelButton variant="default">로그인하고 받기</PixelButton>} />;
  return (
    <WalletDialog login={login}>
      <AudienceProvider catalog={audienceCatalog}>
        <Arena reward={<WalletTrigger />} />
      </AudienceProvider>
    </WalletDialog>
  );
}
