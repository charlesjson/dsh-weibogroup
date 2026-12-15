#!/usr/bin/env node
import { existsSync } from 'node:fs'
import { readFile, writeFile, mkdir } from 'node:fs/promises'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..')
if (!process.argv[2]) throw Error('Usage: npm run sync-api -- /path/to/weibogroup')
const sourceRoot = resolve(process.argv[2])
const rawDocument = await readFile(resolve(sourceRoot, 'assets/viewer-docs/openapi.json'), 'utf8')
const parsed = JSON.parse(rawDocument)

// Preserve optional backward-compatible fields for older servers.
const userStatItem = parsed.paths?.['/api/v1/analytics/user-messages']?.get?.responses?.['200']?.content?.['application/json']?.schema?.properties?.users?.items
if (Array.isArray(userStatItem?.required)) {
  userStatItem.required = userStatItem.required.filter((field) => field !== 'avatarUrl')
}

const document = JSON.stringify(parsed, null, 2) + '\n'
await mkdir(resolve(projectRoot, 'src/contracts'), { recursive: true })
await writeFile(resolve(projectRoot, 'src/contracts/openapi.json'), document)

const files = { 'src/http/bounded-fetch.ts': 'bounded-fetch.ts', 'src/http/image-payload.ts': 'image-payload.ts' }
const hashes = {}
let copied = 0
for (const [source, target] of Object.entries(files)) {
  const srcPath = resolve(sourceRoot, source)
  if (!existsSync(srcPath)) continue
  const original = await readFile(srcPath, 'utf8')
  hashes[source] = createHash('sha256').update(original).digest('hex')
  const adapted = original
    .replaceAll("'../utils/helpers.js'", "'./helpers.js'")
    .replace(/^import type \{ OpenAPIV3 \} from 'openapi-types';\r?\n/m, '')
    .replace(/ satisfies OpenAPIV3\.SchemaObject;$/m, ';')
  await writeFile(resolve(projectRoot, 'src/vendor', target), adapted)
  copied++
}
const revision = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: sourceRoot, encoding: 'utf8' }).trim()
const dirty = execFileSync('git', ['status', '--porcelain', '--', 'assets/viewer-docs/openapi.json'], { cwd: sourceRoot, encoding: 'utf8' }).trim().length > 0
const prevProv = existsSync(resolve(projectRoot, 'vendor-provenance.json'))
  ? JSON.parse(await readFile(resolve(projectRoot, 'vendor-provenance.json'), 'utf8'))
  : {}
await writeFile(resolve(projectRoot, 'vendor-provenance.json'), JSON.stringify({
  project: 'weibogroup',
  license: 'ISC',
  revision,
  dirty,
  openapiSha256: createHash('sha256').update(document).digest('hex'),
  files: Object.keys(hashes).length > 0 ? hashes : (prevProv.files ?? {}),
}, null, 2) + '\n')
console.log(`Synced API contract (${Object.keys(parsed.paths ?? {}).length} paths) and ${copied} shared modules from ${revision}${dirty ? ' (working changes)' : ''}`)
