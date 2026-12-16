import { spawnSync } from "node:child_process";
import {
  closeSync, constants, fsyncSync, lstatSync, mkdirSync, openSync, readdirSync, readFileSync,
  realpathSync, renameSync, rmdirSync, unlinkSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { directVersion } from "../../src/features/race-lifecycle/runtime-direct";
import { isReplayFile, replayId } from "../../src/features/race-lifecycle/replay-volume";

const prefix = ".arena-reset-202612";
const old = prefix + ".old";
const names = ["ready", "moving", "done"] as const;
type Stage = typeof names[number];
type Entry = { inode: string; files: Record<string, string> };
export type Inventory = Record<string, Entry>;

export function requireReset(value: unknown, message: string): asserts value {
  if (!value) throw new Error("Reset refused: " + message);
}

// Same open-file-description lock as supervisor.ts. macOS rehearsals use BSD flock via Python.
export function exclusive(fd: number) {
  const [command, ...args] = process.platform === "darwin"
    ? ["/usr/bin/python3", "-I", "-c", "import fcntl; fcntl.flock(3, fcntl.LOCK_EX | fcntl.LOCK_NB)"]
    : ["/usr/bin/flock", "-n", "3"];
  const result = spawnSync(command, args, {
    stdio: ["ignore", "ignore", "ignore", fd], timeout: 3000, env: { PATH: "/usr/bin:/bin", NODE_ENV: "production" },
  });
  requireReset(result.status === 0, "volume busy or flock unavailable");
}

const directory = (path: string) => openSync(path, constants.O_DIRECTORY | constants.O_RDONLY | constants.O_NOFOLLOW);
function sync(path: string) {
  const fd = directory(path);
  try { fsyncSync(fd); } finally { closeSync(fd); }
}

export class OfflineVolume {
  private readonly locks: number[] = [];
  private readonly device: bigint;
  private readonly owner: bigint;
  private readonly quarantine: string;
  private readonly versions = new Map<string, bigint>();

  constructor(private readonly root: string, private readonly inode: string, private readonly digest: string) {
    requireReset(root !== "/" && resolve(root) === root && realpathSync(root) === root && !/\s|\\/.test(root),
      "noncanonical volume");
    const stat = lstatSync(root, { bigint: true });
    this.device = stat.dev;
    this.owner = stat.uid;
    this.quarantine = join(root, old);
    this.checkRoot();
  }

  private checkRoot() {
    const stat = lstatSync(this.root, { bigint: true });
    requireReset(stat.isDirectory() && stat.dev === this.device && String(stat.ino) === this.inode &&
      stat.uid === this.owner && (Number(stat.mode) & 0o022) === 0, "volume identity or permissions");
    if (process.platform === "linux") {
      const mounts = readFileSync("/proc/self/mountinfo", "utf8").split("\n");
      requireReset(!mounts.some(line => line.split(" ")[4]?.startsWith(this.root + "/")), "nested mount");
    } else requireReset(process.platform === "darwin", "unsupported host");
  }

  private stat(path: string, dir: boolean) {
    const s = lstatSync(path, { bigint: true });
    requireReset(s.dev === this.device && (dir ? s.isDirectory() : s.isFile() && s.nlink === BigInt(1)),
      "unsafe replay path");
    return s;
  }

  lock(version: string) {
    this.locks.push(directory(this.root));
    exclusive(this.locks[0]);
    for (const name of readdirSync(this.root)) {
      if (!name.startsWith(".") || !directVersion.test(name.slice(1))) continue;
      const path = join(this.root, name);
      const s = this.stat(path, false);
      requireReset(s.size === BigInt(0) && s.uid === this.owner, "invalid supervisor lock");
      const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
      this.locks.push(fd);
      exclusive(fd);
      this.versions.set(name, s.ino);
    }
    requireReset(this.versions.has("." + version), "missing supervisor lock");
  }

  close() {
    for (const fd of this.locks) closeSync(fd);
  }

  private inspect(parent: string, name: string): Entry {
    requireReset(replayId.test(name.replace(/^\.tmp-/, "")), "unknown volume entry");
    const path = join(parent, name);
    const stat = this.stat(path, true);
    const files: Entry["files"] = {};
    for (const file of readdirSync(path)) {
      requireReset(isReplayFile(file), "unexpected replay content");
      const s = this.stat(join(path, file), false);
      files[file] = [s.ino, s.size, s.mtimeNs, s.ctimeNs].join("/");
    }
    return { inode: String(stat.ino), files };
  }

  scan() {
    this.checkRoot();
    const live: Inventory = {}, staged: Inventory = {};
    let stage: Stage | undefined, hasOld = false, locks = 0;
    for (const name of readdirSync(this.root)) {
      const path = join(this.root, name);
      const marker = names.find(s => name === prefix + "." + s);
      if (marker) {
        requireReset(!stage && this.stat(path, false).size === BigInt(65) &&
          readFileSync(path, "utf8") === this.digest + "\n", "invalid volume approval");
        stage = marker;
      } else if (this.versions.has(name)) {
        requireReset(this.versions.get(name) === this.stat(path, false).ino, "changed supervisor lock");
        locks++;
      } else if (name === old) {
        this.stat(path, true);
        hasOld = true;
        for (const id of readdirSync(path)) staged[id] = this.inspect(path, id);
      } else live[name] = this.inspect(this.root, name);
    }
    requireReset(stage && locks === this.versions.size && (!hasOld || stage === "moving"), "inconsistent volume");
    return { stage, live, staged, hasOld };
  }

  private advance(from: Stage, to: Stage) {
    renameSync(join(this.root, prefix + "." + from), join(this.root, prefix + "." + to));
    sync(this.root);
  }

  move(inventory: Inventory, checkpoint: () => void) {
    const { stage, live, staged, hasOld } = this.scan();
    requireReset(stage !== "done" && !Object.keys(live).some(id => Object.hasOwn(staged, id)) &&
      isDeepStrictEqual({ ...live, ...staged }, inventory), "replay set changed");
    if (stage === "ready") this.advance("ready", "moving");
    if (!hasOld) {
      mkdirSync(this.quarantine, { mode: 0o700 });
      sync(this.root);
    }
    for (const [name, entry] of Object.entries(live)) {
      requireReset(isDeepStrictEqual(this.inspect(this.root, name), entry), "replay changed");
      renameSync(join(this.root, name), join(this.quarantine, name));
      checkpoint();
    }
    sync(this.quarantine);
    sync(this.root);
    const current = this.scan();
    requireReset(current.stage === "moving" && !Object.keys(current.live).length &&
      isDeepStrictEqual(current.staged, inventory), "incomplete quarantine");
  }

  clean(inventory: Inventory, checkpoint: () => void) {
    const { stage, live, staged, hasOld } = this.scan();
    requireReset(stage !== "ready" && !Object.keys(live).length, "unexpected live data");
    // Only a subset of the committed inventory may remain after interrupted cleanup.
    for (const [name, entry] of Object.entries(staged)) {
      requireReset(inventory[name]?.inode === entry.inode &&
        Object.entries(entry.files).every(([f, stamp]) => inventory[name].files[f] === stamp), "changed quarantine");
    }
    for (const [name, entry] of Object.entries(staged)) {
      const path = join(this.quarantine, name);
      requireReset(isDeepStrictEqual(this.inspect(this.quarantine, name), entry), "quarantine changed");
      for (const file of Object.keys(entry.files)) {
        unlinkSync(join(path, file));
        checkpoint();
      }
      sync(path);
      rmdirSync(path);
    }
    if (hasOld) {
      sync(this.quarantine);
      rmdirSync(this.quarantine);
      sync(this.root);
    }
    if (stage === "moving") this.advance("moving", "done");
    const end = this.scan();
    requireReset(end.stage === "done" && !Object.keys(end.live).length, "cleanup incomplete");
  }
}
