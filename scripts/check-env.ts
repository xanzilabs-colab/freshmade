import "dotenv/config";
import { getEnv } from "../src/lib/env";

try {
  getEnv();
  console.log("Required Freshamade environment variables are present.");
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
