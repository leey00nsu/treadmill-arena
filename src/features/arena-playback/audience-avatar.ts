import { ANONYMOUS_AVATAR, type AudienceMember } from "../../shared/audience";
import { outfit, type Catalog } from "../collection/catalog";

// One 24px silhouette for the WebGL atlas, edge indicator and seat dialog.
export const anonymousAvatar = {
  name: "익명 관중",
  fill: "#dce1e8b3",
  path: "M9 1h6v1h2v2h1v6h-1v2h-2v1H9v-1H7v-2H6V4h1V2h2zM7 15h10v1h3v2h2v2h1v4H1v-4h1v-2h2v-2h3z",
};

export function seatOutfit(catalog: Catalog, member: AudienceMember) {
  return member.avatar === ANONYMOUS_AVATAR
    ? { avatar: anonymousAvatar, title: undefined }
    : outfit(catalog, member);
}
