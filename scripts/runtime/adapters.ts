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

export function adapters(save: Ports["save"], manage: Ports["manage"], request = fetch, config = required) {
  const coolify = origin(config("COOLIFY_ORIGIN")) + "/api/v1";
  const resource = identifier(config("COOLIFY_APP_UUID"));
  const app = origin(config("RUNTIME_ORIGIN")) + "/api/runtime/control";

  async function api(url: string, key: string, body?: unknown) {
    const response = await request(url, {
      method: body ? "POST" : "GET", redirect: "error", signal: AbortSignal.timeout(15000), cache: "no-store",
      headers: { Authorization: "Bearer " + config(key), "Content-Type": "application/json", Accept: "application/json" },
      body: body ? JSON.stringify(body) : undefined,
    });
    // Only an explicit refusal is retryable. A timeout/5xx can hide an accepted job.
    if (url.startsWith(coolify + "/deploy?") && [401, 403].includes(response.status)) return null;
    if (!response.ok && !(url === app && response.status === 409)) throw new Error("remote request failed");
    return response.json();
  }
  const ports: Omit<Ports, "main" | "head" | "commit" | "publish"> = {
    save, manage,
    wait: () => sleep(2000),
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
  return { ports };
}
