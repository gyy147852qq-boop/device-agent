#!/usr/bin/env node
// Minimal MCP stdio bridge: expose fs.read and fs.list over stdin/stdout.
// `node examples/mcp-stdio/index.js` answers tools/list and tools/call, proving
// the tool registry can back a server without any new dependencies.

import readline from 'node:readline';
import { createRegistry } from '../../packages/core/src/tools.js';

const registry = createRegistry({ root: process.env.DEVICE_AGENT_ROOT || process.cwd() });
const exposed = ['fs.list', 'fs.read'];
const send = (id, payload) => id !== undefined && process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id, ...payload }) + '\n');

for await (const line of readline.createInterface({ input: process.stdin })) {
  let msg;
  try { msg = JSON.parse(line); } catch { continue; }
  if (!msg || msg.id === undefined) continue;          // notifications carry no reply
  if (msg.method === 'initialize')
    send(msg.id, { result: { protocolVersion: '2024-11-05', capabilities: { tools: {} }, serverInfo: { name: 'device-agent', version: '0.1.0' } } });
  else if (msg.method === 'tools/list')
    send(msg.id, { result: { tools: registry.list().filter((t) => exposed.includes(t.name))
      .map(({ name, description, parameters }) => ({ name, description, inputSchema: parameters })) } });
  else if (msg.method === 'tools/call') {
    try { send(msg.id, { result: { content: [{ type: 'text', text: String(await registry.call(msg.params.name, msg.params.arguments ?? {})) }] } }); }
    catch (e) { send(msg.id, { result: { content: [{ type: 'text', text: String(e.message) }], isError: true } }); }
  }
  else send(msg.id, { error: { code: -32601, message: `method not found: ${msg.method}` } });
}
