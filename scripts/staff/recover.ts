import { runRecover, terminalPrompt } from './cli';

process.exitCode = await runRecover({
  argv: process.argv.slice(2),
  env: process.env,
  io: {
    out: (line) => process.stdout.write(`${line}\n`),
    err: (line) => process.stderr.write(`${line}\n`),
    prompt: process.stdin.isTTY ? terminalPrompt : undefined,
  },
});
