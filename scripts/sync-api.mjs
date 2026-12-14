#!/usr/bin/env node
import { readFile, writeFile, mkdir } from 'node:fs/promises'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..')
if (!process.argv[2]) throw Error('Usage: npm run sync-api -- /path/to/weibogroup')
const sourceRoot = resolve(process.argv[2])
const render = `
const fs=require('node:fs'),Fastify=require('fastify'),swagger=require('@fastify/swagger');
const {createOpenApiOptions}=require('./src/viewer/openapi.ts');
const {aiV1Contracts,resolveQueryRouteContract}=require('./src/viewer/contracts/v1/routes.ts');
const {registerContractRoute}=require('./src/viewer/contracts/common.ts');
(async()=>{const app=Fastify();await app.register(swagger,createOpenApiOptions());
for(const contract of aiV1Contracts)registerContractRoute(app,resolveQueryRouteContract('external',contract),{},async()=>({}));
await app.ready();process.stdout.write(JSON.stringify(app.swagger(),null,2)+'\\n');await app.close()})().catch(e=>{console.error(e.message);process.exitCode=1});`
const rawDocument = execFileSync(process.execPath, ['--import', 'tsx'], { cwd: sourceRoot, input: render, encoding: 'utf8' })
const parsed = JSON.parse(rawDocument)

// Ensure additive Go viewer search response fields and backward-compatible
// optionality are represented in the bundled OpenAPI output schemas even when
// upstream contract sources lag behind the Go server.
const searchMatchExtra = {
  matchSource: {
    type: 'string',
    enum: ['lexical', 'semantic', 'hybrid'],
    description: 'Which retrieval channel(s) matched this message.',
  },
  snippetHighlights: {
    type: 'array',
    description: 'UTF-16 character spans relative to snippet.',
    items: {
      type: 'object',
      additionalProperties: false,
      required: ['start', 'end'],
      properties: {
        start: { type: 'integer', minimum: 0 },
        end: { type: 'integer', minimum: 0 },
      },
    },
  },
}
const searchExecutionExtra = {
  tookMs: {
    type: 'integer',
    minimum: 0,
    description: 'Server-side search execution time in milliseconds.',
  },
  embeddingMs: {
    anyOf: [{ type: 'integer', minimum: 0 }, { type: 'null' }],
    description: 'Query embedding latency in milliseconds when semantic/hybrid search ran.',
  },
  embeddingCached: {
    type: 'boolean',
    description: 'True when the query embedding vector was served from the server LRU cache.',
  },
  lexicalCandidateCount: {
    type: 'integer',
    minimum: 0,
    description: 'Number of lexical candidates considered for this query.',
  },
  fallbackDetail: {
    anyOf: [
      { type: 'string', enum: ['timeout', 'rate_limited', 'auth_error', 'network_error'] },
      { type: 'null' },
    ],
    description: 'Granular provider-error detail when semantic/hybrid search fell back to lexical.',
  },
  indexCoverage: {
    anyOf: [{ type: 'number', minimum: 0, maximum: 1 }, { type: 'null' }],
    description: 'Cached semantic index coverage ratio (0..1) when available.',
  },
}
const patchSearchMessageSchema = (messageSchema) => {
  const searchProps = messageSchema?.properties?.search?.properties
  if (searchProps) {
    for (const [key, schema] of Object.entries(searchMatchExtra)) {
      if (!(key in searchProps)) searchProps[key] = schema
    }
  }
}
for (const pathItem of Object.values(parsed.paths ?? {})) {
  for (const method of ['get', 'post', 'put', 'patch', 'delete']) {
    const op = pathItem?.[method]
    const schema = op?.responses?.['200']?.content?.['application/json']?.schema
    if (!schema) continue
    patchSearchMessageSchema(schema.properties?.messages?.items)
  }
}
const messagesGet = parsed.paths?.['/api/v1/messages']?.get
const searchExecProps = messagesGet?.responses?.['200']?.content?.['application/json']?.schema?.properties?.search?.anyOf?.[0]?.properties
if (searchExecProps) {
  for (const [key, schema] of Object.entries(searchExecutionExtra)) {
    if (!(key in searchExecProps)) searchExecProps[key] = schema
  }
}
const qParam = messagesGet?.parameters?.find((p) => p?.in === 'query' && p?.name === 'q')
if (typeof qParam?.description === 'string' && qParam.description.includes('hongbao|system') && !qParam.description.includes('weibo_status')) {
  qParam.description = qParam.description.replace('hongbao|system', 'hongbao|weibo_status|system')
}
if (typeof qParam?.schema?.description === 'string' && qParam.schema.description.includes('hongbao|system') && !qParam.schema.description.includes('weibo_status')) {
  qParam.schema.description = qParam.schema.description.replace('hongbao|system', 'hongbao|weibo_status|system')
}
const userStatItem = parsed.paths?.['/api/v1/analytics/user-messages']?.get?.responses?.['200']?.content?.['application/json']?.schema?.properties?.users?.items
if (Array.isArray(userStatItem?.required)) {
  userStatItem.required = userStatItem.required.filter((field) => field !== 'avatarUrl')
}

const document = JSON.stringify(parsed, null, 2) + '\n'
await mkdir(resolve(projectRoot, 'src/contracts'), { recursive: true })
await writeFile(resolve(projectRoot, 'src/contracts/openapi.json'), document)
const files = { 'src/http/bounded-fetch.ts': 'bounded-fetch.ts', 'src/http/image-payload.ts': 'image-payload.ts' }
const hashes = {}
for (const [source, target] of Object.entries(files)) {
  const original = await readFile(resolve(sourceRoot, source), 'utf8')
  hashes[source] = createHash('sha256').update(original).digest('hex')
  const adapted = original
    .replaceAll("'../utils/helpers.js'", "'./helpers.js'")
    .replace(/^import type \{ OpenAPIV3 \} from 'openapi-types';\r?\n/m, '')
    .replace(/ satisfies OpenAPIV3\.SchemaObject;$/m, ';')
  await writeFile(resolve(projectRoot, 'src/vendor', target), adapted)
}
const revision = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: sourceRoot, encoding: 'utf8' }).trim()
const dirty = execFileSync('git', ['status', '--porcelain', '--', ...Object.keys(files), 'src/viewer/contracts', 'src/viewer/openapi.ts'], { cwd: sourceRoot, encoding: 'utf8' }).trim().length > 0
await writeFile(resolve(projectRoot, 'vendor-provenance.json'), JSON.stringify({ project: 'weibogroup', license: 'ISC', revision, dirty,
  openapiSha256: createHash('sha256').update(document).digest('hex'), files: hashes }, null, 2) + '\n')
console.log(`Synced API contract and ${Object.keys(files).length} shared modules from ${revision}${dirty ? ' (working changes)' : ''}`)
