// Offline smoke tests for a TESTING helper. No test enables integration or pairs a client.
import assert from 'node:assert/strict';
import {spawn, spawnSync} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {once} from 'node:events';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {createInterface} from 'node:readline';
import {fileURLToPath} from 'node:url';

const tools = JSON.parse(readFileSync(new URL('./tools.json', import.meta.url), 'utf8'));
const exe = resolve(process.argv[2] || fileURLToPath(
  new URL('../dist/Kritado-Windows-test/assistant/Kritado.Assistant.exe', import.meta.url)));
const connection = ['--connection', randomUUID()];
const env = {...process.env, KRITADO_TEST_PROFILE: resolve('.build', randomUUID())};
const cli = (args, input = '') => {
  const result = spawnSync(exe, [...args, ...connection, '--json'], {env, input, encoding: 'utf8', timeout: 8000});
  assert.ifError(result.error);
  assert.equal(result.stderr, '');
  assert.equal(result.status, 1);
  return JSON.parse(result.stdout);
};

assert.deepEqual(cli(['tasks', 'today']), {ok: false, error: 'disabled'});
assert.equal(cli(['tasks', 'search', 'bread', '--limit', '2', '--list-id', 'inbox']).error, 'disabled');
assert.equal(cli(['tasks', 'search', 'bread', '--limit', '26']).error, 'invalid_arguments');
assert.equal(cli(['tasks', 'add', 'Pick up bread']).error, 'disabled');
assert.equal(cli(['tasks', 'add', '--credential', 'no']).error, 'invalid_arguments');
assert.equal(cli(['tasks', 'complete', 'example']).error, 'invalid_arguments');
assert.equal(cli(['tasks', 'add', '--stdin'], '{"title":"a","title":"b"}').error, 'invalid_arguments');
assert.equal(cli(['tasks', 'add', '--stdin'], '{"title":12}').error, 'invalid_arguments');
assert.equal(cli(['tasks', 'add', '--stdin'], '{"title":"a"}' + ' '.repeat(65536)).error, 'invalid_arguments');
assert.equal(cli(['tasks', 'add', '--stdin'], Buffer.from([0xff])).error, 'invalid_arguments');
const requestId = randomUUID();
const write = cli(['journal', 'add', '--stdin'], JSON.stringify({body: 'A new entry 🌅', requestId}));
assert.deepEqual(write, {ok: false, error: 'disabled', requestId});
assert.equal(cli(['requests', 'status', requestId]).error, 'disabled');

const oversized = spawnSync(exe, ['mcp', ...connection], {
  env, encoding: 'utf8', input: 'x'.repeat(131073) + '\n', timeout: 8000
});
assert.ifError(oversized.error);
assert.equal(oversized.status, 1);
assert.equal(oversized.stdout + oversized.stderr, '');

const server = spawn(exe, ['mcp', ...connection], {env, stdio: 'pipe', timeout: 15000});
const exited = once(server, 'exit');
const lines = createInterface({input: server.stdout})[Symbol.asyncIterator]();
let stderr = '';
server.stderr.on('data', chunk => { stderr += chunk; });
let nextId = 0;
const send = (method, params, id) => server.stdin.write(JSON.stringify({jsonrpc: '2.0', id, method, params}) + '\n');
const request = async (method, params) => {
  send(method, params, ++nextId);
  const response = await lines.next();
  assert(!response.done, 'MCP server unexpectedly closed stdout');
  const {id, result, error} = JSON.parse(response.value);
  assert.equal(id, nextId);
  assert.equal(error, undefined);
  return result;
};

try {
  const session = await request('initialize', {
    protocolVersion: '2025-11-25', capabilities: {}, clientInfo: {name: 'offline-smoke', version: '1'}
  });
  assert.equal(session.serverInfo.name, 'kritado');
  assert(session.capabilities.tools);
  send('notifications/initialized', {});
  const {tools: advertised} = await request('tools/list', {});
  assert.deepEqual(advertised.map(t => t.name), tools.map(t => t.name));
  for (const [index, tool] of advertised.entries()) {
    assert.deepEqual(tool.inputSchema, tools[index].inputSchema);
    const readOnly = tool.name === 'get_request_status' || !tool.inputSchema.required.includes('requestId');
    assert.equal(tool.annotations.readOnlyHint, readOnly);
  }
  for (const [name, args, expected] of [
    ['list_today', {}, 'disabled'],
    ['list_today', {limit: 26}, 'invalid_arguments'],
    ['add_task', {title: 'Missing request ID'}, 'invalid_arguments'],
    ['add_task', {title: 'Pause', requestId}, 'disabled'],
    ['unknown', {}, 'invalid_arguments']
  ]) {
    const call = await request('tools/call', {name, arguments: args});
    assert(call.isError);
    assert.deepEqual(call.structuredContent, {ok: false, error: expected});
    assert.deepEqual(JSON.parse(call.content[0].text), call.structuredContent);
  }
  server.stdin.end();
  assert.equal((await exited)[0], 0);
  assert.equal(stderr, '');
  console.log('Passed CLI, malformed input, disabled access, MCP handshake, catalog, dispatch and shutdown.');
} finally {
  if (server.exitCode === null) server.kill();
}
