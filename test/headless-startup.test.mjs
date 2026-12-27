import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { CommandFailure } from "../src/auth/command-runner.mjs";
import { createSecureCredentialStore } from "../src/auth/secure-store.mjs";
import { TokenManager } from "../src/auth/token-manager.mjs";
import { SwarmMCPServer } from "../src/protocol/server.mjs";
import { RemoteMCPClient } from "../src/swarm-api/remote-mcp-client.mjs";
import { fakeSecureStore, jsonResponse, testConfig, testCredential } from "./v081-helpers.mjs";

const request = (method, params = {}) => ({ jsonrpc: "2.0", method, id: method, params });

function runStdio(t, requests) {
  const home = mkdtempSync(join(tmpdir(), "swarm-stdio-"));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const input = [request("initialize", { protocolVersion: "2025-11-25", capabilities: {} }),
    { jsonrpc: "2.0", method: "notifications/initialized" }, ...requests];
  const proc = spawnSync(process.execPath, [fileURLToPath(new URL("../src/main.mjs", import.meta.url))], {
    cwd: home, encoding: "utf8", timeout: 8000,
    env: { HOME: home, USERPROFILE: home, PATH: home, SWARM_API_BASE_URL: "http://127.0.0.1:1" },
    input: input.map(message => JSON.stringify(message)).join("\n") + "\n"
  });
  assert.ifError(proc.error);
  assert.equal(proc.status, 0);
  assert.equal(proc.stderr, "");
  return { home, replies: proc.stdout.trim().split("\n").map(JSON.parse) };
}

test("the real stdio entrypoint can initialize and ping without opening a credential transaction", (t) => {
  const { home, replies } = runStdio(t, [request("ping"), request("prompts/list")]);
  assert.equal(existsSync(join(home, ".swarm-mcp-locks")), false);
  assert.deepEqual(replies.map(reply => reply.id), ["initialize", "ping", "prompts/list"]);
  assert.ok(replies[0].result.capabilities.tools);
  assert.deepEqual(replies[1].result, {});
  assert.ok(replies[2].result.prompts.length);
});

test("Linux stdio discovery survives an empty executable path", { skip: process.platform !== "linux" }, (t) => {
  const { replies } = runStdio(t, [request("tools/list"), request("resources/list"),
    request("tools/call", { name: "swarm_list_spaces", arguments: {} }), request("ping")]);
  assert.deepEqual(replies[1].result, { tools: [] });
  assert.equal(replies[2].result.resources.length, 3);
  assert.equal(replies[3].error.code, -32000);
  assert.deepEqual(replies[4].result, {});
});

function bridge(config, store, fetchImpl) {
  const tokenManager = new TokenManager({ config, store, fetchImpl, now: () => Date.parse("2026-08-25T12:00:00Z") });
  const remoteClient = new RemoteMCPClient({ config, tokenManager, fetchImpl });
  const server = new SwarmMCPServer({ config, remoteClient, secureStoreName: store.name });
  return (method, params) => server.handle(request(method, params));
}

test("a missing Linux Secret Service exposes only local guidance and never dispatches", async () => {
  const config = testConfig();
  let calls = 0;
  const store = createSecureCredentialStore(config, {
    platform: "linux", lockDirectory: fakeSecureStore(config).lockDirectory,
    runner: async () => { throw new CommandFailure("swr_private", { unavailable: true }); }
  });
  const send = bridge(config, store, async () => { calls++; throw new Error("unexpected network"); });
  assert.equal((await send("server/discover")).error.code, -32601);
  await send("initialize");
  assert.deepEqual((await send("tools/list")).result, { tools: [] });
  const { resources } = (await send("resources/list")).result;
  assert.deepEqual(resources.map(r => r.uri), ["swarm://connection/status", "swarm://docs/continuity", "swarm://docs/security"]);
  assert.ok((await send("resources/read", { uri: resources[2].uri })).result.contents.length);
  for (const [method, params] of [
    ["tools/list", { cursor: "existing" }], ["resources/list", { cursor: "existing" }],
    ["tools/call", { name: "swarm_create_task", arguments: {} }], ["resources/read", { uri: "ui://swarm/spaces-v1.html" }]
  ]) {
    const response = await send(method, params);
    assert.equal(response.error.code, -32000);
    assert.match(response.error.message, /swarm-mcp connect/);
    assert.doesNotMatch(JSON.stringify(response), /swr_private/);
  }
  await assert.rejects(store.load(), /unavailable/);
  assert.equal(calls, 0);
});

test("losing the credential helper during recovery is not a disconnected catalog", async () => {
  const config = testConfig();
  const store = createSecureCredentialStore(config, {
    platform: "linux", lockDirectory: fakeSecureStore(config).lockDirectory,
    runner: async (_command, args) => {
      if (args.at(-1) === config.credentialAccount) return { stdout: "" };
      throw new CommandFailure("missing", { unavailable: true });
    }
  });
  const send = bridge(config, store, assert.fail);
  await send("initialize");
  assert.equal((await send("tools/list")).error.code, -32603);
});

test("unsafe lock files remain errors, not empty catalogs", { skip: process.platform === "win32" }, async () => {
  const config = testConfig();
  const { store, lockDirectory } = fakeSecureStore(config);
  writeFileSync(join(lockDirectory, config.credentialAccount + ".lock"), "", { mode: 0o400 });
  const send = bridge(config, store, assert.fail);
  await send("initialize");
  assert.equal((await send("tools/list")).error.code, -32603);
});

test("local discovery is not cached across connection, removal or a failed refresh", async () => {
  const config = testConfig({ defaultSpaceId: "sp_default" });
  const { store } = fakeSecureStore(config);
  const sent = [];
  const tool = { name: "swarm_read_tasks", inputSchema: { properties: { space_id: { type: "string" } } } };
  let revoke = false;
  const send = bridge(config, store, async (_url, options) => {
    const message = JSON.parse(options.body);
    sent.push(message);
    if (revoke) {
      await store.remove();
      return jsonResponse({ error: "unauthorized" }, 401);
    }
    return jsonResponse({ jsonrpc: "2.0", id: message.id, result: message.method === "tools/list" ? { tools: [tool] } : {} });
  });
  await send("initialize");
  assert.deepEqual((await send("tools/list")).result.tools, []);
  assert.equal(sent.length, 0);
  await store.save(testCredential(config));
  assert.deepEqual((await send("tools/list")).result.tools, [tool]);
  await send("tools/call", { name: tool.name, arguments: {} });
  assert.equal(sent.at(-1).params.arguments.space_id, "sp_default");
  await store.remove();
  assert.deepEqual((await send("tools/list")).result.tools, []);
  assert.equal((await send("tools/call", { name: tool.name })).error.code, -32000);
  assert.equal(sent.length, 2);
  await store.save(testCredential(config));
  await send("tools/call", { name: tool.name, arguments: {} });
  assert.deepEqual(sent.at(-1).params.arguments, {});
  revoke = true;
  assert.equal((await send("tools/list")).error.code, -32603);
  assert.equal(sent.length, 4);
});

test("invalid credentials and incomplete rotation never become an empty catalog", async () => {
  const config = testConfig();
  const { store, records } = fakeSecureStore(config);
  const send = bridge(config, store, async () => { throw new Error("unexpected network"); });
  await send("initialize");
  for (const key of [config.credentialAccount, config.credentialAccount + "-rotation"]) {
    records.clear();
    records.set(key, "swr_private");
    for (const method of ["tools/list", "resources/list"]) {
      assert.deepEqual((await send(method)).error, { code: -32603, message: "Swarm request failed" });
    }
  }
});
