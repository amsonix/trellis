// Minimal MCP stdio client: initialize, then call one tool, print the result.
// Usage: node mcp-call.mjs <cli-root> <tool> <json-args>
import { spawn } from 'node:child_process';

const [root, tool, argsJson] = process.argv.slice(2);
const child = spawn(process.execPath, [`${root}/bin/trellis-mcp.mjs`], {
  stdio: ['pipe', 'pipe', 'pipe']
});

let buffer = '';
const pending = new Map();
child.stdout.on('data', (chunk) => {
  buffer += chunk.toString();
  const lines = buffer.split('\n');
  buffer = lines.pop();
  for (const line of lines) {
    if (!line.trim()) continue;
    const message = JSON.parse(line);
    const resolve = pending.get(message.id);
    if (resolve) {
      pending.delete(message.id);
      resolve(message);
    }
  }
});

function send(message) {
  child.stdin.write(`${JSON.stringify(message)}\n`);
}

function request(id, method, params) {
  return new Promise((resolve) => {
    pending.set(id, resolve);
    send({ jsonrpc: '2.0', id, method, params });
  });
}

const init = await request(1, 'initialize', {
  protocolVersion: '2025-06-18',
  capabilities: {},
  clientInfo: { name: 'repro', version: '0' }
});
send({ jsonrpc: '2.0', method: 'notifications/initialized', params: {} });
const called = await request(2, 'tools/call', { name: tool, arguments: JSON.parse(argsJson) });
console.log(JSON.stringify({ init: init.result?.serverInfo, called }, null, 2));
child.kill();
setTimeout(() => process.exit(0), 50);
