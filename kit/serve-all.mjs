// Starts the home site, the three desks and DemoVendor in one terminal.
//   npm run serve:all
// Each server's output is labelled with its name, so the staff passwords stay easy to find.
// Built-in modules only: the project still has no dependencies.
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import path from "node:path";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

/** The same commands as the serve:* scripts in package.json. */
const SERVERS = [
  { name: "home", args: ["vendor/agentify-website/scripts/serve_site.mjs", "home", "--port", "8080", "--open-as", "127.0.0.1"] },
  { name: "sandline", args: ["kit/dev-server.mjs", "orgs/sandline-taxi", "--port", "8081", "--open-as", "localhost"] },
  { name: "creekline", args: ["kit/dev-server.mjs", "orgs/creekline-metro", "--host", "::1", "--port", "8083"] },
  { name: "vendor", args: ["demo-vendor/server.mjs", "--port", "8090"] },
  { name: "oasis", args: ["kit/dev-server.mjs", "orgs/oasis-mall", "--port", "8085", "--open-as", "localhost"] },
];

const COLOURS = [36, 33, 35, 32, 34];
const WIDTH = Math.max(...SERVERS.map((s) => s.name.length));
const useColour = process.stdout.isTTY && !process.env.NO_COLOR;

/**
 * Print each line of a stream with the server's name in front.
 *
 * :param stream: The child's stdout or stderr.
 * :param label: The text to put before each line.
 * :param out: Where to write (process.stdout or process.stderr).
 */
function pipe(stream, label, out) {
  createInterface({ input: stream }).on("line", (line) => out.write(`${label} ${line}\n`));
}

const children = [];
let stopping = false;

SERVERS.forEach((server, i) => {
  const tag = `[${server.name.padEnd(WIDTH)}]`;
  const label = useColour ? `\x1b[${COLOURS[i % COLOURS.length]}m${tag}\x1b[0m` : tag;
  const child = spawn(process.execPath, server.args, { cwd: ROOT, env: process.env, stdio: ["ignore", "pipe", "pipe"] });
  pipe(child.stdout, label, process.stdout);
  pipe(child.stderr, label, process.stderr);
  child.on("exit", (code, signal) => {
    if (!stopping) {
      process.stderr.write(`${label} stopped (${signal || `exit code ${code}`}). The other servers keep running.\n`);
    }
  });
  children.push(child);
});

console.log("Starting 5 servers. Open http://127.0.0.1:8080/ . Press Ctrl+C to stop them all.");

/** Stop every server, then exit. */
function stopAll() {
  if (stopping) return;
  stopping = true;
  for (const child of children) {
    if (child.exitCode === null) child.kill();
  }
  setTimeout(() => process.exit(0), 500);
}
process.on("SIGINT", stopAll);
process.on("SIGTERM", stopAll);
