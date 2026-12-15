// Private to one subscription. Only the confirmed key may be shared between tabs.
export type AudiencePending = { proof: string };
export type AudienceSelf = AudiencePending & { key: string };
export type AudienceTransition = { key: string | null };

export type AudienceMember = {
  key: string;
  order: number;
  avatar: string;
  title: string | null;
};

// Both audience-preview and audience use the same public roster and sequence.
export type AudienceEvent =
  | { type: "snapshot"; sequence: number; members: AudienceMember[] }
  | { type: "join" | "appearance"; sequence: number; member: AudienceMember }
  | { type: "leave"; sequence: number; key: string };
