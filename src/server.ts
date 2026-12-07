/**
 * Backend for the Remote Browser plugin.
 *
 * Stores the viewer URL on the server, so every device that opens CloudCLI UI gets the same
 * setting. File: $HOME/.config/cloudcli-remote-browser/config.json  ->  { "url": "https://..." }
 *
 *   GET  /config   -> { url }
 *   PUT  /config   { url }  -> { url }   (empty string clears it)
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

interface Config {
  url: string;
}

const CONFIG_DIR = path.join(process.env.HOME || os.homedir(), '.config', 'cloudcli-remote-browser');
const CONFIG_FILE = path.join(CONFIG_DIR, 'config.json');
const MAX_BODY = 16 * 1024;

function readConfig(): Config {
  try {
    const parsed = JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8')) as Partial<Config>;
    return { url: typeof parsed.url === 'string' ? parsed.url : '' };
  } catch {
    return { url: '' };
  }
}

function writeConfig(cfg: Config): void {
  fs.mkdirSync(CONFIG_DIR, { recursive: true });
  const tmp = `${CONFIG_FILE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(cfg, null, 2) + '\n', { mode: 0o600 });
  fs.renameSync(tmp, CONFIG_FILE);
}

/** Accept only absolute http(s) URLs; returns the normalized URL or null. */
function normalizeUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const value = raw.trim();
  if (value === '') return '';
  try {
    const u = new URL(value);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
    if (u.username || u.password) return null; // never store credentials in the URL
    return u.toString();
  } catch {
    return null;
  }
}

function send(res: http.ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(body));
}

function readBody(req: http.IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', (chunk: Buffer) => {
      data += chunk.toString();
      if (data.length > MAX_BODY) {
        reject(new Error('body too large'));
        req.destroy();
      }
    });
    req.on('end', () => resolve(data));
    req.on('error', reject);
  });
}

const server = http.createServer(async (req, res) => {
  const pathname = new URL(req.url || '/', 'http://localhost').pathname.replace(/\/+$/, '') || '/';
  try {
    if (pathname === '/config' && req.method === 'GET') {
      return send(res, 200, readConfig());
    }
    if (pathname === '/config' && (req.method === 'PUT' || req.method === 'POST')) {
      const body = JSON.parse((await readBody(req)) || '{}') as { url?: unknown };
      const url = normalizeUrl(body.url);
      if (url === null) return send(res, 400, { error: 'Enter an absolute http:// or https:// URL without credentials.' });
      const cfg = { url };
      writeConfig(cfg);
      return send(res, 200, cfg);
    }
    return send(res, 404, { error: 'not found' });
  } catch (err) {
    return send(res, 500, { error: err instanceof Error ? err.message : String(err) });
  }
});

server.listen(0, '127.0.0.1', () => {
  const addr = server.address();
  if (addr && typeof addr === 'object') {
    process.stdout.write(JSON.stringify({ ready: true, port: addr.port }) + '\n');
  }
});

process.on('SIGTERM', () => server.close(() => process.exit(0)));
