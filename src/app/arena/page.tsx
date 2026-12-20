import { runtimeWeb } from "@/features/race-lifecycle/runtime-web";
import { audienceCatalog } from "@/entities/collection/catalog";
import { AudienceProvider } from "@/features/arena-playback/audience-layer";
import { Arena } from "@/features/arena-playback/arena";
import { WalletTrigger } from "@/features/point-wallet/wallet-dialog";
import { LoginDialog } from "@/features/sign-in/auth-entry";
import { PixelButton } from "@/shared/ui/pixel/pixel-ui";
import { pageMetadata } from "../site-metadata";

export const dynamic = "force-dynamic";
export function generateMetadata() {
  return pageMetadata("/arena");
}

export default function ArenaPage() {
  const login = <LoginDialog trigger={<PixelButton variant="default">계정 확인하고 받기</PixelButton>} />;
  return (
    <AudienceProvider catalog={audienceCatalog}>
      <Arena version={runtimeWeb()?.self.version} login={login} reward={<WalletTrigger />} />
    </AudienceProvider>
  );
}
