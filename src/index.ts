#!/usr/bin/env node
// Local stdio MCP server for your own Withings data. No telemetry, no hosted backend.
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { call, toUnix, flattenMeasures, MEASURE_TYPES } from "./withings.ts";

const server = new McpServer({ name: "withings", version: "0.1.0" });
const range = {
  start_date: z.string().describe("YYYY-MM-DD, inclusive"),
  end_date: z.string().describe("YYYY-MM-DD, inclusive"),
};
const ro = { readOnlyHint: true, openWorldHint: true };
const json = (data: unknown) => ({
  content: [{ type: "text" as const, text: JSON.stringify(data) }],
});

server.registerTool(
  "get_body_measures",
  {
    description:
      "Scale and body-composition readings (weight, fat %, fat mass, muscle, water, bone, visceral fat, BMR...), one row per weigh-in, oldest first. Note: bioimpedance body-fat is approximate; compare trends, not single readings.",
    inputSchema: {
      ...range,
      types: z
        .array(z.number().int())
        .optional()
        .describe(`Withings meastype ids; default all of ${JSON.stringify(MEASURE_TYPES)}`),
    },
    annotations: ro,
  },
  async ({ start_date, end_date, types }) => {
    const groups = await call(
      "/measure",
      {
        action: "getmeas",
        category: "1",
        meastypes: (types ?? Object.keys(MEASURE_TYPES).map(Number)).join(","),
        startdate: toUnix(start_date),
        enddate: toUnix(end_date, true),
      },
      "measuregrps",
    );
    return json(flattenMeasures(groups));
  },
);

const daily = (
  name: string,
  description: string,
  path: string,
  action: string,
  listKey: string,
  fields?: string,
) =>
  server.registerTool(
    name,
    { description, inputSchema: range, annotations: ro },
    async ({ start_date, end_date }) => {
      toUnix(start_date); // throws on a bad date format
      toUnix(end_date);
      return json(
        await call(
          path,
          {
            action,
            startdateymd: start_date,
            enddateymd: end_date,
            ...(fields ? { data_fields: fields } : {}),
          },
          listKey,
        ),
      );
    },
  );

daily(
  "get_activity",
  "Daily activity: steps, distance, calories, active minutes by intensity, heart-rate zones.",
  "/v2/measure",
  "getactivity",
  "activities",
  "steps,distance,elevation,soft,moderate,intense,active,calories,totalcalories,hr_average,hr_min,hr_max,hr_zone_0,hr_zone_1,hr_zone_2,hr_zone_3",
);
daily(
  "get_sleep_summary",
  "Nightly sleep summary: durations by stage, sleep score, wake-ups, heart rate, HRV, breathing.",
  "/v2/sleep",
  "getsummary",
  "series",
  "total_sleep_time,total_timeinbed,sleep_efficiency,sleep_latency,deepsleepduration,lightsleepduration,remsleepduration,wakeupcount,wakeupduration,sleep_score,hr_average,hr_min,rr_average,rmssd_average",
);
daily(
  "get_workouts",
  "Workouts recorded by Withings devices or synced apps.",
  "/v2/measure",
  "getworkouts",
  "series",
);

server.registerTool(
  "get_devices",
  { description: "Linked Withings devices with battery level and last sync.", annotations: ro },
  async () => json((await call("/v2/user", { action: "getdevice" })).devices),
);

await server.connect(new StdioServerTransport());
