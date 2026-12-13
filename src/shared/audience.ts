// Only the opening stream receives this pair. Never include it in public updates.
export type AudienceSelf = { key: string; proof: string };

export type AudienceMember = {
  key: string;
  order: number;
  avatar: string;
  title: string | null;
};

export type AudienceEvent =
  | { type: "snapshot"; sequence: number; members: AudienceMember[] }
  | { type: "join" | "appearance"; sequence: number; member: AudienceMember }
  | { type: "leave"; sequence: number; key: string };
