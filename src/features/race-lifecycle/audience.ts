import { randomBytes, randomUUID } from "node:crypto";
import type { AudienceEvent, AudienceMember, AudienceSelf } from "../../shared/audience";
import { isPublicNickname } from "../../shared/nickname/policy";
import type { CheerLogin } from "./cheers";

const guest: Pick<AudienceMember, "avatar" | "title"> = { avatar: "default", title: null };
const VIEW_KEEPALIVE_MS = 4000;
const REFRESH_MS = 4000;
const MAX_CHANGES = 256;

export type AudienceLogin = () => Promise<CheerLogin | null>;
export type AudienceProfile = CheerLogin & {
  avatar: string;
  title: string | null;
  remainingMs: number;
};
export type ReadAudience = (tokens: string[]) => Promise<AudienceProfile[]>;

export type ReadAudienceName = (login: CheerLogin) => Promise<string | null>;

type Connection<T> = {
  listener: T;
  member: AudienceMember;
  login?: CheerLogin;
  retry?: AudienceLogin;
  identifying?: ReturnType<AudienceLogin>;
  arenaClockOffset?: number;
  validUntil: number;
  refreshAt: number;
};

function frame(event: AudienceEvent) {
  return `event: audience\ndata: ${JSON.stringify(event)}\n\n`;
}

// One registry owns the metrics count, admission order and proof lifetime.
export function createAudience<T>(now: () => number, read?: ReadAudience) {
  const connections = new Map<string, Connection<T>>();
  // A one-shot keepalive POST may follow EventSource.close(), even during authentication.
  const departed = new Map<string, {
    owner: CheerLogin | ReturnType<AudienceLogin>; closedAt: number; until: number;
  }>();
  const proofs = new Map<string, string>();
  let order = 0;
  let sequence = 0;
  let refreshing = false;
  const changes: string[] = [];

  function record(event: AudienceEvent) {
    if (changes.length === MAX_CHANGES) changes.shift();
    changes.push(frame(event));
  }

  async function identifyConnection(proof: string, connection: Connection<T>, identify: AudienceLogin) {
    connection.retry = undefined;
    try {
      connection.identifying = Promise.resolve().then(identify);
      const login = await connection.identifying;
      if (login && connections.get(proof) === connection) connection.login = login;
    } catch {
      // Only transient failures retry. A confirmed guest needs a new authenticated stream.
      if (connections.get(proof) === connection) {
        connection.retry = identify;
        connection.refreshAt = now() + REFRESH_MS;
      }
    } finally {
      connection.identifying = undefined;
    }
  }

  function join(listener: T, identify?: AudienceLogin, arenaOpenedAt?: number): AudienceSelf {
    const key = randomUUID();
    const proof = randomBytes(32).toString("base64url");
    const member = { key, order: ++order, ...guest };
    const arenaClockOffset = arenaOpenedAt === undefined ? undefined : arenaOpenedAt - now();
    const connection: Connection<T> = { member, listener, arenaClockOffset, validUntil: 0, refreshAt: 0 };
    connections.set(proof, connection);
    proofs.set(key, proof);
    record({ type: "join", sequence: ++sequence, member });
    if (identify && read) void identifyConnection(proof, connection, identify);
    return { key, proof };
  }

  function leave(proof: string) {
    const connection = connections.get(proof);
    if (!connection) return;
    const { arenaClockOffset, validUntil } = connection;
    const owner = connection.login ?? connection.identifying;
    const at = now();
    if (arenaClockOffset !== undefined && owner && (!validUntil || at < validUntil)) {
      departed.set(proof, {
        owner, closedAt: Math.floor(at + arenaClockOffset),
        until: Math.min(at + VIEW_KEEPALIVE_MS, validUntil || Infinity),
      });
      setTimeout(() => departed.delete(proof), VIEW_KEEPALIVE_MS).unref();
    }
    connections.delete(proof);
    proofs.delete(connection.member.key);
    record({ type: "leave", sequence: ++sequence, key: connection.member.key });
    if (!connections.size) changes.length = 0;
  }

  function appearance(connection: Connection<T>, { avatar, title } = guest) {
    const old = connection.member;
    if (old.avatar === avatar && old.title === title) return;
    connection.member = { key: old.key, order: old.order, avatar, title };
    record({ type: "appearance", sequence: ++sequence, member: connection.member });
  }

  // Poll independently of the race read. Never apply a late result to a replacement connection.
  async function refresh() {
    if (!read) return;
    const start = now();
    const batch = new Map<string, Connection<T>>();
    const tokens = new Set<string>();
    for (const [proof, connection] of connections) {
      if (connection.retry && connection.refreshAt <= start) {
        void identifyConnection(proof, connection, connection.retry);
      }
      if (!connection.login) continue;
      if (connection.validUntil && connection.validUntil <= start) {
        connection.login = undefined;
        appearance(connection);
      } else if (!refreshing && connection.refreshAt <= start) {
        batch.set(proof, connection);
        tokens.add(connection.login.token);
      }
    }
    if (!batch.size) return;
    refreshing = true;
    try {
      let rows: AudienceProfile[] | undefined;
      try {
        rows = await read([...tokens]);
      } catch {
        // A failed lookup must not interrupt the public race.
      }
      const profiles = new Map(rows?.map(row => [row.token, row]));
      for (const [proof, connection] of batch) {
        const login = connection.login;
        if (!login || connections.get(proof) !== connection) continue;
        const profile = profiles.get(login.token);
        connection.refreshAt = start + REFRESH_MS;
        if (profile && profile.userId === login.userId && start + profile.remainingMs > now()) {
          connection.validUntil = start + profile.remainingMs;
          appearance(connection, profile);
        } else {
          // A missing session is final. A temporary read failure may recover on the next poll.
          if (rows) connection.login = undefined;
          connection.validUntil = 0;
          appearance(connection);
        }
      }
    } finally {
      refreshing = false;
    }
  }

  function snapshot() {
    return frame({ type: "snapshot", sequence, members: Array.from(connections.values(), c => c.member) });
  }

  function changesAfter(cursor: number) {
    const count = sequence - cursor;
    if (!count) return "";
    return count > changes.length ? snapshot() : changes.slice(-count).join("");
  }

  function audienceKey(login: CheerLogin, proof: string, arenaOnly = false) {
    const connection = connections.get(proof);
    if (connection?.login && (!arenaOnly || connection.arenaClockOffset !== undefined) && connection.validUntil > now() &&
        connection.login.userId === login.userId && connection.login.token === login.token) return connection.member.key;
  }

  async function viewProof(login: CheerLogin, proof: string) {
    // The view transaction checks the DB session itself. It need not wait for
    // the first batched avatar refresh, which may never run on immediate exit.
    const connection = connections.get(proof);
    const owner = await Promise.resolve(connection?.login ?? connection?.identifying ?? departed.get(proof)?.owner)
      .catch(() => null);
    if (!owner || owner.userId !== login.userId || owner.token !== login.token) return;
    const prior = departed.get(proof);
    if (prior && prior.until > now()) return { closedAt: prior.closedAt };
    const active = connections.get(proof);
    if (active?.arenaClockOffset !== undefined && active.login === owner && (!active.validUntil || active.validUntil > now())) {
      return { closedAt: undefined };
    }
  }

  async function nickname(key: string, lookup: ReadAudienceName) {
    const proof = proofs.get(key);
    const login = proof && connections.get(proof)?.login;
    if (!login || audienceKey(login, proof) !== key) return null;
    const value = await lookup(login);
    return audienceKey(login, proof) === key && isPublicNickname(value) ? value : null;
  }

  return { connections, join, leave, refresh, snapshot, changesAfter, nickname, audienceKey, viewProof, get sequence() { return sequence; } };
}
