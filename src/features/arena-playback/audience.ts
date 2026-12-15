import type { AudienceEvent, AudienceMember, AudiencePending, AudienceSelf, AudienceTransition } from "../../shared/audience";

export type AudienceState = {
  selfKey: string | undefined;
  sequence: number;
  members: readonly AudienceMember[];
};

function validMember(member: AudienceMember) {
  return member && typeof member.key === "string" && !!member.key &&
    Number.isSafeInteger(member.order) && member.order > 0 &&
    typeof member.avatar === "string" && (member.title === null || typeof member.title === "string");
}

// Private events change the local identity. Both roster channels share a cursor.
export function createAudienceStore() {
  const listeners = new Set<() => void>();
  let proof: string | undefined;
  let confirmed = false;
  let selfKey: string | undefined;
  let awaitingSnapshot = false;
  let admission = 0;
  let state: AudienceState | null = null;

  function publish(next: AudienceState | null) {
    state = next;
    for (const listener of listeners) listener();
  }

  function receive(value: unknown) {
    const event = value as AudienceEvent;
    if (!proof || !event || !Number.isSafeInteger(event.sequence) || event.sequence < 0) return false;
    const { sequence } = event;
    if (awaitingSnapshot && event.type !== "snapshot") return false;
    if (state && sequence < state.sequence) return !awaitingSnapshot;
    if (state && sequence === state.sequence && !awaitingSnapshot) return true;
    let members: AudienceMember[];
    if (event.type === "snapshot") {
      members = event.members;
      if (!Array.isArray(members) || !members.every((m, i) => validMember(m) && (!i || m.order > members[i - 1].order))) {
        return false;
      }
      const keys = new Set(members.map(m => m.key));
      if (keys.size !== members.length || (selfKey && !keys.has(selfKey))) return false;
    } else {
      if (!state || sequence !== state.sequence + 1) return false;
      members = [...state.members];
      if (event.type === "leave") {
        const index = members.findIndex(m => m.key === event.key);
        if (index < 0 || event.key === selfKey) return false;
        members.splice(index, 1);
      } else {
        if (!validMember(event.member)) return false;
        const index = members.findIndex(m => m.key === event.member.key);
        if (event.type === "join") {
          if (index !== -1 || event.member.order <= (members.at(-1)?.order ?? 0)) return false;
          members.push(event.member);
        } else if (event.type === "appearance" && members[index]?.order === event.member.order) {
          members[index] = event.member;
        } else return false;
      }
    }
    if (awaitingSnapshot && selfKey) admission++;
    awaitingSnapshot = false;
    publish({ selfKey, sequence, members });
    return true;
  }

  function changeKey(key: string | undefined) {
    selfKey = key;
    awaitingSnapshot = true;
    // Drop a revoked marker immediately. Only the following snapshot can seat the new key.
    publish(state?.selfKey ? { ...state, selfKey: undefined } : state);
    return true;
  }

  return {
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    getSnapshot: () => state,
    getProof: () => proof,
    getAdmission: () => admission,
    getCheerProof: () => state?.selfKey ? proof : undefined,
    receivePending(value: unknown) {
      const next = value as AudiencePending;
      if (proof || !next || typeof next.proof !== "string" || !next.proof) return false;
      proof = next.proof;
      publish(state);
      return true;
    },
    receiveSelf(value: unknown) {
      const next = value as AudienceSelf;
      if (confirmed || !next || typeof next.key !== "string" || !next.key ||
          typeof next.proof !== "string" || !next.proof || (proof && proof !== next.proof)) return false;
      proof = next.proof;
      confirmed = true;
      return changeKey(next.key);
    },
    receiveTransition(value: unknown) {
      const next = value as AudienceTransition;
      if (!confirmed || !next || (next.key !== null && (typeof next.key !== "string" || !next.key))) return false;
      return changeKey(next.key ?? undefined);
    },
    receive,
    clear() {
      if (!proof && !state) return;
      proof = selfKey = undefined;
      confirmed = awaitingSnapshot = false;
      publish(null);
    },
  };
}

export type AudienceStore = ReturnType<typeof createAudienceStore>;

type Side = "left" | "right";
export type AudienceSeat = { section: "front" | Side; row: number; column: number };

// Each row supplies its actual column count. Side columns run from the scoreboard toward the camera.
export function audienceSeats(frontRows: readonly number[], sideRows: readonly number[]) {
  const seats: AudienceSeat[] = [];
  frontRows.forEach((width, row) => {
    const center = Math.floor(width / 2);
    for (let i = 0; i < width; i++) {
      const column = i % 2 ? center - Math.ceil(i / 2) : center + i / 2;
      seats.push({ section: "front", row, column });
    }
  });
  sideRows.forEach((width, row) => {
    for (let column = 0; column < width; column++) {
      seats.push({ section: "left", row, column }, { section: "right", row, column });
    }
  });
  return seats;
}

// Keep geometry indices stable for the renderer, projection and seat inspector.
export function audienceSeatOrder(seats: readonly AudienceSeat[]) {
  const bySection: Record<AudienceSeat["section"], number[]> = { front: [], left: [], right: [] };
  seats.forEach(({ section }, index) => bySection[section].push(index));
  const order: number[] = [];
  for (let i = 0; order.length < seats.length; i++) {
    for (const index of [bySection.front[2 * i], bySection.left[i], bySection.right[i], bySection.front[2 * i + 1]]) {
      if (index !== undefined) order.push(index);
    }
  }
  return order;
}

export type AudiencePlacement = {
  seats: (AudienceMember | null)[];
  waiting: Map<string, Side>;
};

// Seat indices reference audienceSeats(). The roster always arrives in admission order.
export function seatAudience(
  members: readonly AudienceMember[], selfKey: string | undefined, priority: readonly number[], previous?: AudiencePlacement,
): AudiencePlacement {
  const capacity = priority.length;
  const selected = new Map(members.slice(0, capacity).map(member => [member.key, member]));
  if (capacity > 0 && selfKey && !selected.has(selfKey)) {
    const self = members.find(member => member.key === selfKey);
    if (self) {
      selected.delete(members[capacity - 1].key);
      selected.set(selfKey, self);
    }
  }
  const waiting = new Map<string, Side>();
  for (const { key, order } of members) {
    if (!selected.has(key)) waiting.set(key, order % 2 ? "left" : "right");
  }
  const seats = Array<AudienceMember | null>(capacity).fill(null);
  previous?.seats.forEach((old, index) => {
    if (old && index < capacity && selected.has(old.key)) {
      seats[index] = selected.get(old.key)!;
      selected.delete(old.key);
    }
  });
  let index = 0;
  for (const member of selected.values()) {
    while (seats[priority[index]]) index++;
    seats[priority[index++]] = member;
  }
  return { seats, waiting };
}
