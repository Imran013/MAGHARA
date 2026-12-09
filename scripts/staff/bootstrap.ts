import { runBootstrap } from './cli';

process.exitCode = await runBootstrap({
  argv: process.argv.slice(2),
  env: process.env,
  io: {
    out: (line) => process.stdout.write(`${line}\n`),
    err: (line) => process.stderr.write(`${line}\n`),
  },
});
