import { createInterface } from "node:readline/promises";
import { stdin, stdout } from "node:process";
import { parseItemCaption, parsePrice } from "../src/lib/wa/bot/parse";

const terminal = createInterface({ input: stdin, output: stdout });
console.log("Freshamade WhatsApp local parser simulator. No messages are sent. Type exit to stop.");
while (true) {
  const input = (await terminal.question("Caption or price > ")).trim();
  if (input.toLowerCase() === "exit") break;
  console.log(JSON.stringify({ item: parseItemCaption(input), priceCents: parsePrice(input) }, null, 2));
}
terminal.close();
