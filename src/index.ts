import { bootstrap } from "@constatic/base";
import { env } from "#env";
import "./server/health.js";

await bootstrap({
	meta: import.meta,
	env,
});
