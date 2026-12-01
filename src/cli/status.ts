import "dotenv/config";
import { CorridorPilotEngine } from "../core/agentEngine.js";

const engine = new CorridorPilotEngine();
const status = await engine.getLiveSystemStatus();
console.log(JSON.stringify(status, null, 2));
