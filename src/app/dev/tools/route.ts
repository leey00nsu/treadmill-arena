import { seats } from "@/features/arena-playback/seating";
import { commandLog } from "@/features/local-dev-tools/command-log";
import { faults } from "@/features/local-dev-tools/faults.server";
import { EditError } from "@/features/local-dev-tools/editor";
import { raceFeed } from "@/features/race-lifecycle/current.server";
import { browserSession, localHeaders, readCommand } from "@/shared/local-dev/access";
import { launchId, toolsConfig, withLocalDatabase } from "@/shared/local-dev/database";

export const dynamic = "force-dynamic";

function closed() {
  return new Response(null, { status: 404, headers: { "Cache-Control": "private, no-store" } });
}

async function handle(request: Request) {
  if (process.env.NODE_ENV !== "development") return closed();
  const config = toolsConfig();
  const write = request.method === "POST";
  if (!config || !localHeaders(config, request.headers, write) || new URL(request.url).search) return closed();
  const session = browserSession(config, request);
  if (!session) return closed();
  const command = write ? await readCommand(request) : undefined;
  if (write && !command) return closed();

  if (command) commandLog.request(command);
  try {
    if (command?.action === "reset") {
      const { resetPanel } = await import("@/features/local-dev-tools/reset.server");
      const { cookies, ...result } = await resetPanel(config, request.headers, session.csrf, command);
      const headers = new Headers({ "Cache-Control": "private, no-store" });
      for (const cookie of cookies ?? []) headers.append("Set-Cookie", cookie);
      commandLog.success(command);
      return Response.json(result, { headers, status: result.restarting ? 202 : 200 });
    }
    const { runCrowd, crowdStatus } = await import("@/features/local-dev-tools/crowd.server");
    const { controlLineup, lineupStatus } = await import("@/features/local-dev-tools/lineup.server");
    if (command?.action === "lineup") await controlLineup(config, command);
    if (command?.action === "clock") {
      const { controlClock } = await import("@/features/local-dev-tools/clock.server");
      await controlClock(config, command);
    }
    const shortage = command && command.action !== "clock" && command.action !== "lineup" && "op" in command ? await runCrowd(config, command) : undefined;
    const { cookies, ...status } = await withLocalDatabase(config, write ? "write" : "read", async (client, tx) => {
      if (command && !("op" in command)) {
        const { guardPanelCommand } = await import("@/features/local-dev-tools/clock.server");
        await guardPanelCommand(client, config);
      }
      const { viewerCount, roundNumber, roundDate, dailyRoundNumber, status, asOf, clock, raceId } = await raceFeed.overview(seats.length);
      if (command?.action === "check") await client.query(`
        insert into devtools.commands(request_id, action, result) values ($1, $2, $3)
        on conflict (request_id) do nothing`, [command.requestId, command.action, { asOf, roundNumber, status }]);
      const { accountPanel, listOperators } = await import("@/shared/local-dev/accounts.server");
      const { operatorEditor } = await import("@/features/local-dev-tools/editor.server");
      const { login, status: accounts, cookies } = await accountPanel(client, config, request.headers, session.csrf,
        command && command.action !== "check" && !("op" in command) && !("scope" in command) ? command : undefined);
      const editor = await operatorEditor(tx, login, command && "scope" in command ? command : undefined);
      const operators = "unavailable" in accounts ? [] : await listOperators(client);
      return {
        generation: launchId(config), resetResult: process.env.ARENA_LOCAL_RESET_RESULT,
        lineup: await lineupStatus(client, config, raceId ?? null),
        crowd: await crowdStatus(client, shortage),
        ...accounts, operators, cookies, editor, database: config.database, host: config.host, port: config.port,
        viewerCount, roundNumber, roundDate, dailyRoundNumber, status, asOf, clock, raceId,
      };
    });
    // Publish only after the guarded command has committed.
    if (command?.action === "fault") {
      faults.change(command.scope, command);
      if (command.mode === "expire") status.current = null;
    }
    const headers = new Headers({ "Cache-Control": "private, no-store" });
    for (const cookie of cookies) headers.append("Set-Cookie", cookie);
    if (session.setCookie) headers.set("Set-Cookie", session.setCookie);
    if (command) commandLog.success(command, command.action === "bet" && command.op === "next"
      ? status.crowd.betting.pending?.shortage : shortage);
    const after = request.headers.get("x-arena-events");
    const events = after !== null && /^\d{1,16}$/.test(after) ? commandLog.after(Number(after)) : undefined;
    return Response.json({ ...status, events, faults: status.editor ? faults.read(status.editor.scope) : {}, csrf: session.csrf }, { headers });
  } catch (error) {
    if (command) commandLog.failure(command, error);
    if (error instanceof EditError) {
      return Response.json({ error: error.message }, { status: 409, headers: { "Cache-Control": "private, no-store" } });
    }
    return closed();
  }
}

export { handle as GET, handle as POST, closed as OPTIONS, closed as HEAD, closed as PATCH, closed as DELETE, closed as PUT };
