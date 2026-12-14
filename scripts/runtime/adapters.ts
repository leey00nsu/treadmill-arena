import { setTimeout as sleep } from "node:timers/promises";
import type { Ports, Deployment } from "./controller";

export function required(key: string) {
  const value = process.env[key];
  if (!value) throw new Error("missing configuration");
  return value;
}

function origin(input: string) {
  const value = new URL(input);
  if (value.protocol !== "https:" || value.username || value.password || value.href !== value.origin + "/") {
    throw new Error("invalid origin");
  }
  return value.origin;
}

function identifier(value: string) {
  if (typeof value !== "string" || !/^[a-zA-Z0-9_.-]+$/.test(value)) throw new Error("invalid identifier");
  return value;
}

function sha(value: string) {
  if (!/^[a-f0-9]{40}$/.test(value)) throw new Error("invalid commit");
  return value;
}

export function adapters(save: Ports["save"], manage: Ports["manage"], request = fetch, config = required) {
  const branch = "runtime-production";
  const repository = config("RUNTIME_REPOSITORY");
  if (!/^[a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+$/.test(repository)) throw new Error("invalid repository");
  const repo = "https://api.github.com/repos/" + repository;
  const git = repo + "/git";
  const coolify = origin(config("COOLIFY_ORIGIN")) + "/api/v1";
  const resource = identifier(config("COOLIFY_APP_UUID"));
  const app = origin(config("RUNTIME_ORIGIN")) + "/api/runtime/control";

  async function api(url: string, key: string, body?: unknown, method = body ? "POST" : "GET", optional = false) {
    const response = await request(url, {
      method, redirect: "error", signal: AbortSignal.timeout(15000), cache: "no-store",
      headers: { Authorization: "Bearer " + config(key), "Content-Type": "application/json", Accept: "application/json" },
      body: body ? JSON.stringify(body) : undefined,
    });
    // Only an explicit refusal is retryable. A timeout/5xx can hide an accepted job.
    if (url.startsWith(coolify + "/deploy?") && [401, 403].includes(response.status)) return null;
    if (optional && response.status === 404) return null;
    if (!response.ok && !(url === app && response.status === 409)) throw new Error("remote request failed");
    return response.json();
  }
  const github = (path: string, body?: unknown, method?: string) =>
    api(git + path, "RUNTIME_GIT_TOKEN", body, method);
  const ports: Ports = {
    save, manage,
    wait: () => sleep(2000),
    main: async () => sha((await github("/ref/heads/main")).object.sha),
    async head() {
      const ref = await api(git + "/ref/heads/" + branch, "RUNTIME_GIT_TOKEN", undefined, "GET", true);
      return ref === null ? undefined : sha(ref.object.sha);
    },
    async commit(manifest, parent) {
      const tree = await github("/trees", {
        tree: [{ path: "compose.prod.yaml", mode: "100644", type: "blob", content: manifest }],
      });
      const commit = await github("/commits", {
        message: "Pin runtime manifest", tree: sha(tree.sha), parents: parent ? [parent] : [],
      });
      return sha(commit.sha);
    },
    async publish(commit, parent) {
      if (parent) await github("/refs/heads/" + branch, { sha: sha(commit), force: false }, "PATCH");
      else await github("/refs", { ref: "refs/heads/" + branch, sha: sha(commit) });
    },
    async history() {
      const jobs: Deployment[] = [];
      let count;
      do {
        const page = await api(coolify + "/deployments/applications/" + resource +
          "?take=100&skip=" + jobs.length, "COOLIFY_TOKEN");
        count ??= page.count;
        if (!Number.isSafeInteger(count) || page.count !== count || !Array.isArray(page.deployments) ||
            (!page.deployments.length && jobs.length < count)) throw new Error("incomplete history");
        for (const job of page.deployments) {
          const status = job.status === "finished" ? "finished"
            : ["failed", "cancelled-by-user", "cancelled-by-system"].includes(job.status) ? "failed" : "running";
          jobs.push({ uuid: identifier(job.deployment_uuid), commit: job.commit, status });
        }
      } while (jobs.length < count);
      if (jobs.length !== count || new Set(jobs.map(j => j.uuid)).size !== count) throw new Error("invalid history");
      return jobs;
    },
    async deploy() {
      const result = await api(coolify + "/deploy?uuid=" + resource + "&force=true", "COOLIFY_TOKEN");
      if (result === null) return null;
      if (result.deployments.length !== 1 || result.deployments[0].resource_uuid !== resource) {
        throw new Error("unexpected response");
      }
      return identifier(result.deployments[0].deployment_uuid);
    },
    async publicReady(version) {
      const response = await request(new URL("/api/runtime/ready", app).href, {
        redirect: "error", cache: "no-store", signal: AbortSignal.timeout(4000),
      });
      if (response.status !== 200) return false;
      const data = await response.json();
      return data.status === "ready" && data.version === version;
    },
    control: command => api(app, "RUNTIME_DEPLOY_TOKEN", command),
  };
  async function template(source: string) {
    const file = await api(repo + "/contents/compose.prod.yaml?ref=" + sha(source), "RUNTIME_GIT_TOKEN");
    if (file.encoding !== "base64" || file.type !== "file") throw new Error("missing template");
    return Buffer.from(file.content, "base64").toString("utf8");
  }
  return { ports, template };
}
