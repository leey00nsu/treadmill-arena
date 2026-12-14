import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

const inputs = {
  RUNTIME_DB_NETWORK: "fixture-db",
  RUNTIME_PROXY_NETWORK: "fixture-proxy",
  RUNTIME_CONTROLLER_VOLUME: "fixture-controller",
  RUNTIME_REPLAY_VOLUME: "fixture-replays",
  RUNTIME_IMAGE: "example.invalid/arena:fixture",
  RUNTIME_MANAGER_IMAGE: "example.invalid/manager:fixture",
  RUNTIME_VERSION: "fixture",
  DATABASE_URL: "postgresql://db.invalid/fixture",
  RUNTIME_REPOSITORY: "fixture/arena",
  RUNTIME_MANAGER_TOKEN: "fixture-manager",
  RUNTIME_DEPLOY_TOKEN: "fixture-deploy",
  RUNTIME_ORIGIN: "https://arena.invalid",
  COOLIFY_ORIGIN: "https://coolify.invalid",
  COOLIFY_APP_UUID: "fixture-app",
  COOLIFY_TOKEN: "fixture-coolify",
  BETTER_AUTH_URL: "https://arena.invalid",
  BETTER_AUTH_SECRET: "fixture-auth",
  GOOGLE_CLIENT_ID: "fixture-id",
  GOOGLE_CLIENT_SECRET: "fixture-secret",
};

function config(file: string, values: Partial<typeof inputs>) {
  const cwd = mkdtempSync(join(tmpdir(), "arena-compose-"));
  try {
    copyFileSync(file, join(cwd, file));
    writeFileSync(join(cwd, "empty.env"), "");
    const { HOME, PATH, TMPDIR } = process.env;
    const result = spawnSync("docker", [
      "compose", "--env-file", "empty.env", "-f", file, "config", "--format", "json",
    ], {
      cwd, encoding: "utf8", timeout: 15000,
      env: { HOME, PATH, TMPDIR, NODE_ENV: "test", COMPOSE_DISABLE_ENV_FILE: "1", ...values },
    });
    assert.ifError(result.error);
    assert.equal(result.signal, null);
    return result;
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
}

type Resource = { name: string; external?: boolean; internal?: boolean };
type Service = {
  networks: Record<string, { aliases?: string[] } | null>;
  volumes?: { type: string; source: string; target: string; read_only?: boolean }[];
  read_only?: boolean;
  labels: Record<string, string>;
};

type ComposeConfig = {
  networks: Record<string, Resource>;
  volumes: Record<string, Resource>;
  services: Record<string, Service>;
};

function checkService(service: Service, networks: string[], mounts: [string, string, boolean][]) {
  assert.deepEqual(Object.keys(service.networks).sort(), networks);
  assert.deepEqual((service.volumes ?? []).map(({ type, source, target, read_only }) => {
    assert.equal(type, "volume");
    return [source, target, read_only ?? false];
  }), mounts);
}

for (const [file, volume, volumeKey] of [
  ["compose.management.yaml", "controller", "RUNTIME_CONTROLLER_VOLUME"],
  ["compose.prod.yaml", "replays", "RUNTIME_REPLAY_VOLUME"],
] as const) {
  const keys = ["RUNTIME_DB_NETWORK", "RUNTIME_PROXY_NETWORK", volumeKey] as const;

  test(`${file} uses simple external name expressions for Coolify`, () => {
    const source = readFileSync(file, "utf8");
    const names = [...source.matchAll(/^    name: \$\{(\w+)\}$/gm)].map(match => match[1]);
    assert.deepEqual(names.sort(), [...keys].sort());
  });

  for (const proxy of [inputs.RUNTIME_PROXY_NETWORK, inputs.RUNTIME_DB_NETWORK]) {
    test(`${file} preserves external resources and mounts with proxy ${proxy}`, () => {
      const result = config(file, { ...inputs, RUNTIME_PROXY_NETWORK: proxy });
      assert.equal(result.status, 0);
      const { networks, volumes, services }: ComposeConfig = JSON.parse(result.stdout);
      assert.equal(networks.database.external, true);
      assert.equal(networks.database.name, inputs.RUNTIME_DB_NETWORK);
      assert.equal(networks.proxy.external, true);
      assert.equal(networks.proxy.name, proxy);
      assert.equal(volumes[volume].external, true);
      assert.equal(volumes[volume].name, inputs[volumeKey]);
      if (volume === "controller") {
        checkService(services.manager, ["database", "proxy"], [["controller", "/data/controller", false]]);
        assert.equal(services.manager.read_only, true);
        assert.equal(services.manager.labels["traefik.docker.network"], proxy);
      } else {
        assert.equal(networks.internal.internal, true);
        assert.ok(services.web.networks.internal?.aliases?.includes("arena-web"));
        checkService(services.migrate, ["database"], []);
        checkService(services.web, ["database", "internal", "proxy"], [["replays", "/data/replays", true]]);
        checkService(services.runner, ["database", "internal"], [["replays", "/data/replays", false]]);
        assert.equal(services.web.labels["traefik.docker.network"], proxy);
      }
    });
  }

  for (const key of keys) {
    for (const mode of ["missing", "empty"]) {
      test(`${file} rejects ${mode} ${key}`, () => {
        const values: Partial<typeof inputs> = { ...inputs };
        if (mode === "missing") delete values[key];
        else values[key] = "";
        const result = config(file, values);
        assert.notEqual(result.status, 0);
        assert.ok(result.stderr.includes(key), `expected a Compose error for ${key}`);
      });
    }
  }
}
