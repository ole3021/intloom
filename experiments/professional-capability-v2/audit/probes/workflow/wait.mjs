import { existsSync, writeFileSync } from "node:fs";
import { setTimeout } from "node:timers/promises";
writeFileSync(".active", String(process.pid));
while (!existsSync(".release")) await setTimeout(25);
process.stdout.write("resumed-complete");
