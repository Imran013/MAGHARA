// WebKit, unlike Chrome, refuses `__Host-` cookies over http://localhost and applies the production
// CSP's `upgrade-insecure-requests` to it, so the iPhone run needs a real https origin. This is a
// loopback TCP-level TLS front for the e2e server with a throwaway self-signed certificate.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { connect } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'node:tls';

const dir = mkdtempSync(join(tmpdir(), 'mg180-tls-'));
const keyFile = join(dir, 'k');
const certFile = join(dir, 'c');
execFileSync(
  'openssl',
  ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1', '-subj', '/CN=localhost'].concat([
    '-keyout',
    keyFile,
    '-out',
    certFile,
  ]),
  { stdio: 'ignore' },
);

createServer({ key: readFileSync(keyFile), cert: readFileSync(certFile) }, (client) => {
  const upstream = connect(3100, '127.0.0.1');
  client.pipe(upstream).pipe(client);
  client.on('error', () => upstream.destroy());
  upstream.on('error', () => client.destroy());
}).listen(3443, '127.0.0.1');
