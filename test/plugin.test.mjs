import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SERVER_ENTRY = path.join(ROOT, 'scripts/sophon-mcp-server.mjs');
const EXPECTED_SKILLS = [
  'doc-pii-secret-scan',
  'doc-prompt-injection-guard',
  'doc-redline-audit',
  'doc-safe-ingest',
  'ooxml-leak-audit',
  'ooxml-lineage-tracer',
  'ooxml-number-reconcile',
  'ooxml-progressive-context',
  'ooxml-quality-gate',
  'ooxml-safe-sanitize',
  'ooxml-semantic-diff',
  'pdf-redaction-audit',
  'unicode-invisible-scanner',
];

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    c ^= buf[i];
    for (let k = 0; k < 8; k += 1) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makeTinyXlsxBase64() {
  const parts = [
    ['[Content_Types].xml', '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>'],
    ['_rels/.rels', '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"/>'],
    [
      'xl/workbook.xml',
      '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Assumptions" sheetId="1" r:id="rId1"/><sheet name="Summary" sheetId="2" r:id="rId2"/></sheets><definedNames><definedName name="TaxRate">Assumptions!$B$1</definedName></definedNames></workbook>',
    ],
    [
      'xl/_rels/workbook.xml.rels',
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/></Relationships>',
    ],
    [
      'xl/worksheets/sheet1.xml',
      '<worksheet><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>TaxRate</t></is></c><c r="B1"><v>0.25</v></c></row></sheetData></worksheet>',
    ],
    [
      'xl/worksheets/sheet2.xml',
      '<worksheet><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>Net</t></is></c><c r="B1"><f>1000*(1-TaxRate)</f><v>750</v></c></row></sheetData></worksheet>',
    ],
  ];
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const [name, data] of parts) {
    const nb = Buffer.from(name, 'utf8');
    const raw = Buffer.from(data, 'utf8');
    const comp = zlib.deflateRawSync(raw);
    const crc = crc32(raw);
    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0);
    lh.writeUInt16LE(20, 4);
    lh.writeUInt16LE(8, 8);
    lh.writeUInt32LE(crc, 14);
    lh.writeUInt32LE(comp.length, 18);
    lh.writeUInt32LE(raw.length, 22);
    lh.writeUInt16LE(nb.length, 26);
    locals.push(lh, nb, comp);
    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0);
    ch.writeUInt16LE(20, 4);
    ch.writeUInt16LE(20, 6);
    ch.writeUInt16LE(8, 10);
    ch.writeUInt32LE(crc, 16);
    ch.writeUInt32LE(comp.length, 20);
    ch.writeUInt32LE(raw.length, 24);
    ch.writeUInt16LE(nb.length, 28);
    ch.writeUInt32LE(offset, 42);
    centrals.push(ch, nb);
    offset += lh.length + nb.length + comp.length;
  }
  const cd = Buffer.concat(centrals);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(parts.length, 8);
  eocd.writeUInt16LE(parts.length, 10);
  eocd.writeUInt32LE(cd.length, 12);
  eocd.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cd, eocd]).toString('base64');
}

test('plugin.json, package.json, mcp_config.json, and all 13 skills validate cleanly', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  const plugin = JSON.parse(fs.readFileSync(path.join(ROOT, 'plugin.json'), 'utf8'));
  const mcpCfg = JSON.parse(fs.readFileSync(path.join(ROOT, 'mcp_config.json'), 'utf8'));

  assert.equal(plugin.name, 'cue-office');
  assert.equal(plugin.version, pkg.version);
  assert.equal(plugin.license, 'MIT');
  assert.ok(plugin.description.length <= 220, `plugin.json description should stay <=220 chars for marketplace cards (got ${plugin.description.length})`);
  for (const term of ['word', '.docx', 'excel', '.xlsx', 'powerpoint', '.pptx', 'pdf', 'spreadsheet', 'redline', 'redaction', 'sanitize']) {
    assert.ok(plugin.description.toLowerCase().includes(term), `plugin.json description missing marketplace search term: ${term}`);
  }
  assert.ok(fs.existsSync(path.join(ROOT, plugin.logo)), 'plugin logo asset must exist');
  assert.equal(plugin.suggestedPrompts.length, 3);

  const serverCfg = mcpCfg.mcpServers['cue-office'];
  assert.ok(serverCfg, 'mcp_config.json must register cue-office server');
  assert.equal(serverCfg.command, 'node');
  assert.equal(serverCfg.args[0], '${PLUGIN_ROOT}/scripts/sophon-mcp-server.mjs');
  assert.equal(serverCfg.tools.trace_ooxml_lineage.eager, true);
  assert.equal(serverCfg.tools.reconcile_ooxml_numbers.eager, true);
  assert.equal(serverCfg.tools.scan_document_pii_and_secrets.eager, true);
  assert.equal(serverCfg.tools.scan_document_prompt_injection.eager, true);
  assert.equal(serverCfg.tools.prepare_document_for_llm.eager, true);
  assert.equal(serverCfg.tools.audit_document_revisions_and_comments.eager, true);
  assert.equal(serverCfg.tools.sanitize_ooxml_for_sharing.eager, true);
  assert.equal(serverCfg.tools.verify_ooxml_quality.eager, true);
  assert.equal(serverCfg.tools.open_cue_office_inspector.eager, true);

  const actualSkills = fs
    .readdirSync(path.join(ROOT, 'skills'), { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name)
    .sort();
  assert.deepEqual(actualSkills, EXPECTED_SKILLS);

  for (const skill of EXPECTED_SKILLS) {
    const md = fs.readFileSync(path.join(ROOT, 'skills', skill, 'SKILL.md'), 'utf8');
    assert.match(md, new RegExp(`^---[\\s\\S]*?name:\\s*${skill}\\b`), `${skill} frontmatter name mismatch`);
    assert.match(md, /untrusted/i, `${skill} must instruct untrusted document data handling`);
  }
});

test('bundled local stdio MCP server serves v1.14.4 (17 read-only tools, 4 resources, 12 prompts, strict-CSP UI, live Redline audit, Safe LLM Prep, Injection firewall, PII scan, reconcile, trace & verify)', async () => {
  const proc = spawn(process.execPath, [SERVER_ENTRY], { stdio: ['pipe', 'pipe', 'pipe'] });
  const responses = [];
  proc.stdout.setEncoding('utf8');
  let buf = '';
  proc.stdout.on('data', (chunk) => {
    buf += chunk;
    const lines = buf.split('\n');
    buf = lines.pop() || '';
    for (const l of lines) {
      if (l.trim()) responses.push(JSON.parse(l));
    }
  });

  const xlsxB64 = makeTinyXlsxBase64();
  const requests = [
    { jsonrpc: '2.0', id: 1, method: 'initialize', params: {} },
    { jsonrpc: '2.0', id: 2, method: 'tools/list' },
    { jsonrpc: '2.0', id: 3, method: 'prompts/list' },
    { jsonrpc: '2.0', id: 4, method: 'resources/read', params: { uri: 'ui://cue-office/inspector.html' } },
    {
      jsonrpc: '2.0',
      id: 5,
      method: 'tools/call',
      params: { name: 'trace_ooxml_lineage', arguments: { ooxml_base64: xlsxB64, target: 'Summary!B1' } },
    },
    {
      jsonrpc: '2.0',
      id: 6,
      method: 'tools/call',
      params: { name: 'verify_ooxml_quality', arguments: { ooxml_base64: xlsxB64 } },
    },
    {
      jsonrpc: '2.0',
      id: 7,
      method: 'tools/call',
      params: { name: 'reconcile_ooxml_numbers', arguments: { source_base64: xlsxB64, target_base64: xlsxB64 } },
    },
    {
      jsonrpc: '2.0',
      id: 8,
      method: 'tools/call',
      params: { name: 'scan_document_pii_and_secrets', arguments: { document_base64: xlsxB64 } },
    },
    {
      jsonrpc: '2.0',
      id: 9,
      method: 'tools/call',
      params: { name: 'scan_document_prompt_injection', arguments: { document_base64: xlsxB64 } },
    },
    {
      jsonrpc: '2.0',
      id: 10,
      method: 'tools/call',
      params: { name: 'prepare_document_for_llm', arguments: { document_base64: xlsxB64, policy: 'rag_ingest' } },
    },
    {
      jsonrpc: '2.0',
      id: 11,
      method: 'tools/call',
      params: { name: 'audit_document_revisions_and_comments', arguments: { document_base64: xlsxB64 } },
    },
    {
      jsonrpc: '2.0',
      id: 12,
      method: 'tools/call',
      params: { name: 'sanitize_ooxml_for_sharing', arguments: { ooxml_base64: xlsxB64, preset: 'external_share', dry_run: true } },
    },
  ];
  for (const r of requests) proc.stdin.write(JSON.stringify(r) + '\n');
  proc.stdin.end();
  await new Promise((resolve) => proc.on('close', resolve));

  assert.equal(responses.length, requests.length);
  const byId = new Map(responses.map((r) => [r.id, r]));

  assert.equal(byId.get(1).result.serverInfo.version, '1.14.4');
  const tools = byId.get(2).result.tools;
  assert.equal(tools.length, 17);
  assert.ok(tools.every((t) => t.annotations.readOnlyHint === true && t.annotations.destructiveHint === false));
  assert.equal(byId.get(3).result.prompts.length, 12);

  const html = byId.get(4).result.contents[0].text;
  assert.equal(byId.get(4).result.contents[0].mimeType, 'text/html;profile=mcp-app');
  assert.ok(html.includes('Content-Security-Policy'));
  assert.ok(html.includes('Run Lineage Demo'));
  assert.ok(html.includes('Run Reconcile Demo'));
  assert.ok(html.includes('Run PII Leak Demo'));
  assert.ok(html.includes('demo-injection'));
  assert.ok(html.includes('demo-prepare'));
  assert.ok(html.includes('demo-redline'));
  assert.ok(html.includes('demo-sanitize'));
  assert.ok(!html.includes('innerHTML'));
  assert.ok(!/(?<!\.)\bFunction\b(?!\.prototype\b)/.test(html));

  const traceOut = byId.get(5).result.structuredContent;
  assert.equal(traceOut.valid_ooxml_package, true);
  assert.equal(traceOut.target, 'Summary!B1');
  assert.ok(traceOut.lineage.upstream_precedents.some((x) => x.node === 'Assumptions!B1'));

  const verifyOut = byId.get(6).result.structuredContent;
  assert.equal(verifyOut.passed, true);
  assert.equal(verifyOut.score, 100);

  const reconcileOut = byId.get(7).result.structuredContent;
  assert.equal(reconcileOut.valid_ooxml_pair, true);
  assert.equal(reconcileOut.passed, true);

  const piiOut = byId.get(8).result.structuredContent;
  assert.equal(piiOut.valid_document, true);
  assert.equal(piiOut.zero_echo_masked, true);
  assert.equal(piiOut.risk_level, 'clean');

  const injOut = byId.get(9).result.structuredContent;
  assert.equal(injOut.valid_document, true);
  assert.equal(injOut.defanged_output, true);
  assert.equal(injOut.risk_level, 'clean');

  const prepOut = byId.get(10).result.structuredContent;
  assert.equal(prepOut.valid_document, true);
  assert.equal(prepOut.verdict, 'ALLOW_WITH_SANITIZATION');
  assert.equal(prepOut.allowed_for_llm, true);
  assert.equal(prepOut.trust_score, 100);
  assert.ok(prepOut.quarantined_summary.hidden_layers_dropped >= 1);

  const redlineOut = byId.get(11).result.structuredContent;
  assert.equal(redlineOut.valid_document, true);
  assert.equal(redlineOut.verdict, 'NO_REVIEW_ARTIFACTS_DETECTED');
  assert.equal(redlineOut.review_hygiene_score, 100);
  assert.equal(redlineOut.manual_review_required, true);

  const sanOut = byId.get(12).result.structuredContent;
  assert.equal(sanOut.ok, true);
  assert.equal(sanOut.engine_version, '1.12.0');
  assert.equal(sanOut.before_vs_after.verified_clean, true);
});
