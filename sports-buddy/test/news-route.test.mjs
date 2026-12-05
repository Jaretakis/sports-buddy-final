import test from 'node:test';
import assert from 'node:assert/strict';
import {copyFile, mkdir, mkdtemp, rm, writeFile} from 'node:fs/promises';
import {spawnSync} from 'node:child_process';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const serveFile = fileURLToPath(new URL('../serve.py', import.meta.url));
const route = '/apps/nfl/data/news-insights.json';
const sharedBytes = '{"reviewedAt":"2026-10-29T13:00:00Z","source":"maintained-weekly-digest"}\n';
const bundledBytes = '{"reviewedAt":"2026-10-22T13:00:00Z","source":"bundled-fallback"}\n';

// The real Handler chooses and opens files. Only HTTP socket/header emission is
// replaced so these isolated tests need no listening port or network connection.
const probe = `
import importlib.util, json, sys
from pathlib import Path
root = Path(sys.argv[1])
spec = importlib.util.spec_from_file_location('sports_buddy_test_server', root / 'serve.py')
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)
class Probe(module.Handler):
    def send_response(self, code, message=None): self.status = code
    def send_header(self, name, value): self.output_headers[name] = value
    def end_headers(self): pass
    def send_error(self, code, message=None, explain=None): self.status = code
out = []
for request in json.loads(sys.argv[2]):
    handler = Probe.__new__(Probe)
    handler.path = request
    handler.directory = str(root)
    handler.headers = {}
    handler.status = None
    handler.output_headers = {}
    stream = handler.send_head()
    try: body = stream.read().decode('utf-8') if stream else None
    finally:
        if stream: stream.close()
    out.append({'status': handler.status, 'headers': handler.output_headers, 'body': body})
print(json.dumps(out))
`;

async function fixture(t, {nested = false, shared = true} = {}) {
  const temporary = await mkdtemp(path.join(tmpdir(), 'sports-buddy-news-route-'));
  t.after(() => rm(temporary, {recursive: true, force: true}));
  const workspace = path.join(temporary, 'si212');
  const root = path.join(workspace, nested ? 'assignments/final-project' : 'sports-buddy-local');
  await mkdir(path.join(root, 'apps/nfl/data'), {recursive: true});
  await copyFile(serveFile, path.join(root, 'serve.py'));
  await writeFile(path.join(root, 'apps/nfl/data/news-insights.json'), bundledBytes);
  await writeFile(path.join(root, 'index.html'), '<p>Public Sports Buddy</p>');
  if (shared) {
    const directory = path.join(workspace, 'nfl-buddy-local/data');
    await mkdir(directory, {recursive: true});
    await writeFile(path.join(directory, 'news-insights.json'), sharedBytes);
  }
  return root;
}

function send(root, requests = [route]) {
  const result = spawnSync('python3', ['-c', probe, root, JSON.stringify(requests)], {encoding: 'utf8'});
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout);
}

test('news route serves the maintained digest in the direct sibling app layout', async t => {
  const [response] = send(await fixture(t));
  assert.equal(response.status, 200);
  assert.equal(response.body, sharedBytes);
  assert.equal(response.headers['Content-Type'], 'application/json');
  assert.equal(Number(response.headers['Content-Length']), Buffer.byteLength(sharedBytes));
});

test('news route serves the maintained digest after moving the app into assignments', async t => {
  const [response] = send(await fixture(t, {nested: true}));
  assert.equal(response.status, 200);
  assert.equal(response.body, sharedBytes, 'Nested final-project must read the maintained digest above assignments.');
});

test('news route falls back to bundled JSON when the maintained digest is absent', async t => {
  for (const nested of [false, true]) {
    const [response] = send(await fixture(t, {nested, shared: false}));
    assert.equal(response.status, 200);
    assert.equal(response.body, bundledBytes);
  }
});

test('shared news wiring leaves traversal, hidden files and adjacent project paths blocked', async t => {
  const requests = ['/../nfl-buddy-local/data/news-insights.json', '/%2e%2e/nfl-buddy-local/data/news-insights.json', '/.env', '/.git/config', '/nfl-buddy-local/data/news-insights.json', '/serve.py'];
  const responses = send(await fixture(t, {nested: true}), requests);
  assert.equal(responses.length, requests.length);
  for (const response of responses) {
    assert.equal(response.status, 404);
    assert.equal(response.body, null);
  }
});
