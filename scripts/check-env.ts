import { loadEnvConfig } from "@next/env";
import { getEnv } from "../src/lib/env";

loadEnvConfig(process.cwd());

try {
  getEnv();
  console.log("Required FreshMade environment variables are present.");
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
