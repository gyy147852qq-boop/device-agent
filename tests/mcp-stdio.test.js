// The MCP stdio bridge must answer a tools/list request that arrives over a pipe.
//
// This exists because of a specific failure mode: an example can look fine in the
// editor and still never parse a single JSON-RPC line once real stdin/stdout is
// involved. This file makes that class of bug impossible to ship again.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import readline from 'node:readline';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('the MCP stdio bridge answers tools/list and tools/call', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'da-mcp-stdio-'));
  fs.writeFileSync(path.join(root, 'notes.md'), '# notes\nmcp stdio test fixture\n');

  const child = spawn(process.execPath, ['examples/mcp-stdio/index.js'], {
    cwd: repoRoot,
    env: { ...process.env, DEVICE_AGENT_ROOT: root },
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  const pending = new Map();
  readline.createInterface({ input: child.stdout }).on('line', (line) => {
    let msg;
    try { msg = JSON.parse(line); } catch { return; }
    const resolve = pending.get(msg.id);
    if (resolve) { pending.delete(msg.id); resolve(msg); }
  });
  const rpc = (id, method, params) => new Promise((resolve) => {
    pending.set(id, resolve);
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
  });

  try {
    const init = await rpc(1, 'initialize', {});
    assert.equal(init.result.serverInfo.name, 'device-agent');

    const list = await rpc(2, 'tools/list', {});
    assert.deepEqual(list.result.tools.map((t) => t.name).sort(), ['fs.list', 'fs.read']);
    assert.ok(list.result.tools.every((t) => t.inputSchema && typeof t.inputSchema === 'object'));

    const listed = await rpc(3, 'tools/call', { name: 'fs.list', arguments: { path: '.' } });
    assert.notEqual(listed.result.isError, true);
    assert.match(listed.result.content[0].text, /notes\.md/);

    const read = await rpc(4, 'tools/call', { name: 'fs.read', arguments: { path: 'notes.md' } });
    assert.notEqual(read.result.isError, true);
    assert.match(read.result.content[0].text, /mcp stdio test fixture/);
  } finally {
    child.stdin.end();
    child.kill();
  }
});
