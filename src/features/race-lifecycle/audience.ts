import { randomBytes, randomUUID } from "node:crypto";
import { ANONYMOUS_AVATAR, type AudienceEvent, type AudienceMember } from "../../shared/audience";
import { isPublicNickname } from "../../shared/nickname/policy";
import type { CheerLogin } from "./cheers";

const guest: Pick<AudienceMember, "avatar" | "title"> = { avatar: ANONYMOUS_AVATAR, title: null };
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

type Spectator<T> = {
  member: AudienceMember;
  subscribers: Set<Connection<T>>;
  revision: number;
};
type Connection<T> = {
  listener: T;
  spectator?: Spectator<T>;
  login?: CheerLogin;
  retry?: AudienceLogin;
  identifying?: ReturnType<AudienceLogin>;
  arenaClockOffset?: number; arenaRate?: number;
  validUntil: number;
  refreshAt: number;
  lookupRevision?: number;
  suspended?: boolean;
};

type Channel = "audience" | "audience-preview";

export function createAudience<T>(now: () => number, read?: ReadAudience) {
  const connections = new Map<string, Connection<T>>();
  const roster = new Map<string, Spectator<T>>();
  const accounts = new Map<string, Spectator<T>>();
  // A one-shot keepalive POST may follow EventSource.close(), even during authentication.
  const departed = new Map<string, {
    owner: CheerLogin | ReturnType<AudienceLogin>; closedAt: number; until: number;
  }>();
  let order = 0;
  let sequence = 0;
  let revision = 0;
  const changes: string[] = [];

  function record(event: AudienceEvent) {
    if (changes.length === MAX_CHANGES) changes.shift();
    changes.push(JSON.stringify(event));
  }

  function admit(connection: Connection<T>, profile?: AudienceProfile, version = 0) {
    const { avatar, title } = profile ?? guest;
    let spectator = profile && accounts.get(profile.userId);
    if (!spectator) {
      const member = { key: randomUUID(), order: ++order, avatar, title };
      spectator = { member, subscribers: new Set(), revision: version };
      roster.set(member.key, spectator);
      if (profile) accounts.set(profile.userId, spectator);
      record({ type: "join", sequence: ++sequence, member });
    } else if (version > spectator.revision) {
      // A slower lookup for another session must not undo a newer appearance.
      spectator.revision = version;
      const old = spectator.member;
      if (old.avatar !== avatar || old.title !== title) {
        spectator.member = { ...old, avatar, title };
        record({ type: "appearance", sequence: ++sequence, member: spectator.member });
      }
    }
    spectator.subscribers.add(connection);
    connection.spectator = spectator;
  }

  function detach(connection: Connection<T>) {
    const spectator = connection.spectator;
    if (!spectator) return;
    connection.spectator = undefined;
    spectator.subscribers.delete(connection);
    if (spectator.subscribers.size) return;
    const { key } = spectator.member;
    roster.delete(key);
    if (connection.login) accounts.delete(connection.login.userId);
    record({ type: "leave", sequence: ++sequence, key });
  }

  async function identifyConnection(proof: string, connection: Connection<T>, identify: AudienceLogin) {
    connection.retry = undefined;
    try {
      connection.identifying = Promise.resolve().then(identify);
      const login = await connection.identifying;
      if (connections.get(proof) !== connection) return;
      if (login) connection.login = login;
      else admit(connection);
    } catch {
      if (connections.get(proof) === connection) {
        connection.retry = identify;
        connection.refreshAt = now() + REFRESH_MS;
      }
    } finally {
      connection.identifying = undefined;
    }
  }

  function updateClock(proof: string, time: number, rate: number) {
    const member = connections.get(proof);
    if (member) {
      member.arenaRate = rate;
      member.arenaClockOffset = time - now() * rate;
    }
  }

  function join(listener: T, identify?: AudienceLogin | CheerLogin, arenaOpenedAt?: number) {
    const proof = randomBytes(32).toString("base64url");
    const arenaClockOffset = arenaOpenedAt === undefined ? undefined : arenaOpenedAt - now();
    const connection: Connection<T> = { listener, arenaClockOffset, validUntil: Infinity, refreshAt: 0 };
    connections.set(proof, connection);
    if (typeof identify === "function") void identifyConnection(proof, connection, identify);
    else if (identify) connection.login = identify;
    else admit(connection);
    return { proof, get key() { return connection.spectator?.member.key; } };
  }

  function leave(proof: string, keepalive = true) {
    const connection = connections.get(proof);
    if (!connection) return;
    const { arenaClockOffset, validUntil } = connection;
    const owner = connection.login ?? connection.identifying;
    const at = now();
    if (keepalive && arenaClockOffset !== undefined && owner && !connection.suspended && at < validUntil) {
      departed.set(proof, {
        owner, closedAt: Math.floor(at * (connection.arenaRate ?? 1) + arenaClockOffset),
        until: Math.min(at + VIEW_KEEPALIVE_MS, validUntil),
      });
      setTimeout(() => departed.delete(proof), VIEW_KEEPALIVE_MS).unref();
    }
    connections.delete(proof);
    detach(connection);
    if (!connections.size) changes.length = 0;
  }

  // A proof has exactly one connection and cannot be rebound to a replacement login.
  async function refresh() {
    const start = now();
    const batch = new Map<string, Connection<T>>();
    const tokens = new Set<string>();
    for (const [proof, connection] of connections) {
      if (connection.retry && connection.refreshAt <= start) {
        void identifyConnection(proof, connection, connection.retry);
      }
      if (!connection.login) continue;
      if (connection.validUntil <= start) {
        detach(connection);
        connection.login = undefined;
      } else if (read && connection.refreshAt <= start) {
        tokens.add(connection.login.token);
      }
    }
    if (!read || !tokens.size) return;
    const version = ++revision;
    // A newly opened tab can trigger a second read for an in-flight session.
    // Its result supersedes the older read for every tab using that token.
    for (const [proof, connection] of connections) {
      if (!connection.login || !tokens.has(connection.login.token)) continue;
      connection.lookupRevision = version;
      connection.refreshAt = Infinity;
      batch.set(proof, connection);
    }
    let rows: AudienceProfile[] | undefined;
    try {
      rows = await read([...tokens]);
    } catch {
      // Suspend only these connections until a successful retry, within the original expiry.
    }
    const profiles = new Map(rows?.map(row => [row.token, row]));
    const at = now();
    const invalid: Connection<T>[] = [];
    for (const [proof, connection] of batch) {
      const login = connection.login;
      if (!login || connections.get(proof) !== connection || connection.lookupRevision !== version) continue;
      connection.refreshAt = start + REFRESH_MS;
      const profile = profiles.get(login.token);
      if (profile && profile.userId === login.userId && connection.validUntil > at && start + profile.remainingMs > at) {
        connection.validUntil = Math.min(connection.validUntil, start + profile.remainingMs);
        connection.suspended = false;
        admit(connection, profile, version);
      } else invalid.push(connection);
    }
    // Attach valid replacements first so revoking an earlier session in this batch
    // cannot issue a spurious leave/join or move an account to the back of the queue.
    for (const connection of invalid) {
      detach(connection);
      connection.suspended = true;
      if (rows || connection.validUntil <= at) connection.login = undefined;
    }
  }

  const members = () => Array.from(roster.values(), s => s.member);

  function snapshot(channel: Channel = "audience") {
    const event: AudienceEvent = { type: "snapshot", sequence, members: members() };
    return `event: ${channel}\ndata: ${JSON.stringify(event)}\n\n`;
  }

  function changesAfter(cursor: number, channel: Channel = "audience") {
    const count = sequence - cursor;
    if (!count) return "";
    if (count > changes.length) return snapshot(channel);
    return changes.slice(-count).map(data => `event: ${channel}\ndata: ${data}\n\n`).join("");
  }

  function audienceKey(login: CheerLogin, proof: string) {
    const connection = connections.get(proof);
    if (connection?.login && connection.arenaClockOffset !== undefined && connection.validUntil > now() &&
        connection.login.userId === login.userId && connection.login.token === login.token) {
      return connection.spectator?.member.key;
    }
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
    if (active?.arenaClockOffset !== undefined && active.login === owner && !active.suspended && active.validUntil > now()) {
      return { closedAt: undefined };
    }
  }

  async function nickname(key: string, lookup: ReadAudienceName) {
    const spectator = roster.get(key);
    if (!spectator) return null;
    const tried = new Set<string>();
    for (const connection of spectator.subscribers) {
      const { login } = connection;
      if (!login || connection.validUntil <= now() || tried.has(login.token)) continue;
      const value = await lookup(login);
      // If this tab left during the lookup, another tab may still use the same session.
      if (connection.spectator !== spectator || connection.validUntil <= now()) continue;
      if (isPublicNickname(value)) return value;
      tried.add(login.token);
    }
    return null;
  }

  return {
    connections, updateClock, join, leave, refresh, members, snapshot, changesAfter, nickname, audienceKey, viewProof,
    get sequence() { return sequence; },
    get count() { return roster.size; },
  };
}
