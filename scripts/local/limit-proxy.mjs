// A proxy in front of a local fork's RPC that behaves like the public X Layer nodes, so a test cannot pass for the wrong reason:
//  - eth_getLogs over more than 100 blocks is rejected: "block range greater than 100 max" (the message rpc.xlayer.tech gives)
//  - a JSON-RPC batch of more than 10 calls is rejected: "too many RPC calls in batch request"
// Everything else is forwarded unchanged. Prints a line for every rejection and keeps counts at http://127.0.0.1:PORT/__stats
// Usage: node scripts/local/limit-proxy.mjs [listenPort=8547] [upstream=http://127.0.0.1:8545]
import http from 'node:http';
const PORT = Number(process.argv[2] ?? 8547);
const UP = process.argv[3] ?? 'http://127.0.0.1:8545';
if (!/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(UP)) throw new Error('upstream must be local');
const stats = { forwarded: 0, logsAllowed: 0, logsRejected: 0, batchRejected: 0, maxLogSpan: 0 };
const up = async (body) => (await fetch(UP, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })).json();
let head = 0;
const num = async (tag) => { if (typeof tag === 'string' && tag.startsWith('0x')) return parseInt(tag, 16); if (!head || tag === 'latest') head = parseInt((await up({ jsonrpc: '2.0', id: 0, method: 'eth_blockNumber', params: [] })).result, 16); return tag === 'earliest' ? 0 : head; };
async function one(req) {
  if (req.method === 'eth_getLogs') {
    const f = req.params?.[0] ?? {};
    if (f.blockHash) { stats.logsAllowed++; }
    else {
      const from = await num(f.fromBlock ?? 'latest'), to = await num(f.toBlock ?? 'latest');
      const span = to - from; stats.maxLogSpan = Math.max(stats.maxLogSpan, span);
      if (span > 100) { stats.logsRejected++; console.log(`REJECTED eth_getLogs span ${span} (${from}..${to})`); return { jsonrpc: '2.0', id: req.id, error: { code: -32602, message: 'block range greater than 100 max' } }; }
      stats.logsAllowed++;
    }
  }
  stats.forwarded++;
  return up(req);
}
http.createServer(async (rq, rs) => {
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'content-type', 'access-control-allow-methods': 'POST, OPTIONS' };
  if (rq.method === 'OPTIONS') { rs.writeHead(204, cors); return rs.end(); }
  if (rq.url === '/__stats') { rs.writeHead(200, { ...cors, 'content-type': 'application/json' }); return rs.end(JSON.stringify(stats)); }
  let raw = ''; for await (const c of rq) raw += c;
  try {
    const body = JSON.parse(raw);
    let out;
    if (Array.isArray(body)) {
      if (body.length > 10) { stats.batchRejected++; console.log('REJECTED batch of', body.length); out = { jsonrpc: '2.0', error: { code: -32014, message: 'too many RPC calls in batch request' }, id: null }; }
      else out = await Promise.all(body.map(one));
    } else out = await one(body);
    rs.writeHead(200, { ...cors, 'content-type': 'application/json' }); rs.end(JSON.stringify(out));
  } catch (e) { rs.writeHead(500, cors); rs.end(String(e)); }
}).listen(PORT, '127.0.0.1', () => console.log(`limit proxy on ${PORT} -> ${UP}`));
