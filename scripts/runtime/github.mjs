import { createHash } from "node:crypto";

const branch = "runtime-production";
const path = "compose.prod.yaml";
const imageSlot = "${RUNTIME_IMAGE:?RUNTIME_IMAGE}";
const versionSlot = "${RUNTIME_VERSION:?RUNTIME_VERSION}";

function check(ok) {
  if (!ok) throw new Error("unconfirmed Git operation");
}

function sha(value) {
  check(typeof value === "string" && /^[a-f0-9]{40}$/.test(value));
  return value;
}

// Only the job's repository and token are used for GitHub requests. The
// manager supplies identities, never an endpoint, ref name, file or command.
export function github(env, command, request) {
  const repository = env.GITHUB_REPOSITORY;
  check(env.GITHUB_TOKEN && /^[a-zA-Z0-9_-]+\/[a-zA-Z0-9_-][a-zA-Z0-9_.-]*$/.test(repository));
  const root = "https://api.github.com/repos/" + repository;
  const prefix = "ghcr.io/" + repository.toLowerCase() + "@sha256:";
  if (command.source) {
    sha(command.source);
    check(command.image?.startsWith(prefix) && /^[a-f0-9]{64}$/.test(command.image.slice(prefix.length)));
  }

  async function api(route, body, method = body ? "POST" : "GET") {
    const response = await request(root + route, {
      method, redirect: "error", cache: "no-store", signal: AbortSignal.timeout(15000),
      headers: { Authorization: "Bearer " + env.GITHUB_TOKEN, "Content-Type": "application/json",
        Accept: "application/vnd.github+json" },
      body: body && JSON.stringify(body),
    });
    if (route === "/git/ref/heads/" + branch && response.status === 404) return null;
    check(response.ok);
    return response.json();
  }
  async function ref(name) {
    const result = await api("/git/ref/heads/" + name);
    if (!result && name === branch) return null;
    check(result.ref === "refs/heads/" + name && result.object.type === "commit");
    return sha(result.object.sha);
  }
  async function template(source) {
    const file = await api("/contents/" + path + "?ref=" + sha(source));
    check(file.path === path && file.type === "file" && !file.submodule_git_url &&
      file.encoding === "base64" && typeof file.content === "string" && file.content.length < 100000);
    const bytes = Buffer.from(file.content, "base64");
    check(bytes.length === file.size && bytes.length <= 65536);
    const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    check(text.includes(imageSlot) && text.includes(versionSlot) && !text.includes(env.GITHUB_TOKEN));
    return text;
  }
  async function manifest(q) {
    const source = sha(q.source);
    check(typeof q.version === "string" && /^[a-f0-9]{64}$/.test(q.version) && typeof q.rollback === "boolean");
    if (q.parent !== null) sha(q.parent);
    const image = prefix + q.version;
    if (!q.rollback) {
      check(q.pending.split(":")[1].startsWith("release-" + source + "-"));
      if (command.source) check(command.source === source && command.image === image);
    } else check(command.action !== "install" && q.parent !== null);
    const main = await ref("main");
    if (source !== main) {
      // After reservation or switch, finish the pinned release if main advanced normally.
      const comparison = await api("/compare/" + source + "..." + main + "?per_page=1");
      check(comparison.status === "ahead" && comparison.merge_base_commit.sha === source);
    }
    const content = (await template(source)).replace(imageSlot, image).replace(versionSlot, JSON.stringify(q.version));
    check(!/\$\{RUNTIME_(IMAGE|VERSION)/.test(content) &&
      createHash("sha256").update(content).digest("hex") === q.digest);
    return content;
  }
  async function verify(q) {
    const content = await manifest(q);
    const commit = await api("/git/commits/" + sha(q.commit));
    check(commit.sha === q.commit && commit.parents.length === (q.parent ? 1 : 0) &&
      (!q.parent || commit.parents[0].sha === q.parent));
    const tree = await api("/git/trees/" + sha(commit.tree.sha));
    check(tree.sha === commit.tree.sha && tree.truncated === false && tree.tree.length === 1);
    const [file] = tree.tree;
    const blob = createHash("sha1").update("blob " + Buffer.byteLength(content) + "\0").update(content).digest("hex");
    check(file.type === "blob" && file.mode === "100644" && file.path === path && file.sha === blob);
  }

  return async function execute(q, stillCurrent) {
    check(q.repository === repository && command.action !== "cancel");
    switch (q.kind) {
      case "main": return ref("main");
      case "template":
        check(q.source === command.source && q.pending === null);
        return template(q.source);
      case "head": {
        const head = await ref(branch);
        if ("commit" in q && head === q.commit) await verify(q);
        return head;
      }
      case "commit": {
        const content = await manifest(q);
        check(await ref(branch) === q.parent);
        await stillCurrent();
        const tree = await api("/git/trees", { tree: [{ path, mode: "100644", type: "blob", content }] });
        const commit = await api("/git/commits", {
          message: "Pin runtime manifest", tree: sha(tree.sha), parents: q.parent ? [q.parent] : [],
        });
        return sha(commit.sha);
      }
      case "publish": {
        await verify(q);
        const head = await ref(branch);
        if (head === q.commit) return head;
        check(head === q.parent);
        await stillCurrent();
        if (head) await api("/git/refs/heads/" + branch, { sha: q.commit, force: false }, "PATCH");
        else await api("/git/refs", { ref: "refs/heads/" + branch, sha: q.commit });
        check(await ref(branch) === q.commit);
        return q.commit;
      }
      default: throw new Error("unsupported Git operation");
    }
  };
}
