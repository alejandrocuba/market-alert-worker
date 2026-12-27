import { verifyTestSecret } from "./auth";
import { parseConfig } from "./config";
import { checkIntraday } from "./jobs/checkIntraday";
import { syncDailyState } from "./jobs/syncDailyState";
import { getBaseline, getHealthState, getTickerState } from "./storage";
import type { WorkerEnv } from "./types";

const DAILY_CRON = "0 22 * * 1-5";
const INTRADAY_CRON = "*/15 14-21 * * 1-5";

export default {
  async scheduled(controller: ScheduledController, env: WorkerEnv, _ctx: ExecutionContext): Promise<void> {
    console.log(
      JSON.stringify({
        event: "cron_triggered",
        cron: controller.cron,
        scheduledTime: new Date(controller.scheduledTime).toISOString(),
      }),
    );

    if (controller.cron === DAILY_CRON) {
      await syncDailyState(env);
      return;
    }

    if (controller.cron === INTRADAY_CRON) {
      await checkIntraday(env);
      return;
    }

    console.warn(JSON.stringify({ event: "unknown_cron", cron: controller.cron }));
  },

  async fetch(request: Request, env: WorkerEnv, _ctx: ExecutionContext): Promise<Response> {
    try {
      const authorized = await verifyTestSecret(request, env.TEST_SECRET);
      if (!authorized) {
        return Response.json({ error: "Unauthorized" }, { status: 401 });
      }

      const url = new URL(request.url);
      const action = url.searchParams.get("action");

      if (action === "sync_daily") {
        if (request.method !== "POST") {
          return Response.json(
            { error: "Method Not Allowed" },
            { status: 405, headers: { Allow: "POST" } },
          );
        }
        const result = await syncDailyState(env);
        return Response.json({ action: "sync_daily", ...result });
      }

      if (action === "check") {
        if (request.method !== "POST") {
          return Response.json(
            { error: "Method Not Allowed" },
            { status: 405, headers: { Allow: "POST" } },
          );
        }
        const force = url.searchParams.get("force") === "true";
        const result = await checkIntraday(env, { forceOutsideMarketHours: force });
        return Response.json({ action: "check", force, ...result });
      }

      if (request.method !== "GET") {
        return Response.json(
          { error: "Method Not Allowed" },
          { status: 405, headers: { Allow: "GET" } },
        );
      }

      const config = parseConfig(env);
      const [baselines, states, health] = await Promise.all([
        Promise.all(config.tickers.map((symbol) => getBaseline(env.MARKET_ALERT_STATE, symbol))),
        Promise.all(config.tickers.map((symbol) => getTickerState(env.MARKET_ALERT_STATE, symbol))),
        getHealthState(env.MARKET_ALERT_STATE),
      ]);

      return Response.json({
        tickers: config.tickers,
        baselines,
        states,
        health,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      console.error(JSON.stringify({ event: "fetch_unhandled_error", error: message }));
      return Response.json({ error: "Internal server error" }, { status: 500 });
    }
  },
} satisfies ExportedHandler<Env>;
