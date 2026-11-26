import document from '../contracts/openapi.json' with { type: 'json' }
import type { Tool } from '@modelcontextprotocol/sdk/types.js'
import { buildMcpToolCatalog } from '../vendor/openapi-tools.js'

const QUERY_POLICY = { label: '查询', readOnly: true } as const
const WRITE_POLICIES = {
  reading: { label: '阅读位置', readOnly: false },
  export: { label: '导出任务', readOnly: false },
  monitor: { label: '监控设置', readOnly: false },
  collection: { label: '采集任务', readOnly: false },
} as const

/** One policy controls exposure, host presentation and concurrency hints. */
export function archiveToolPolicy(tool: Tool) {
  if (tool.annotations?.readOnlyHint === true) return QUERY_POLICY
  const capability = tool._meta?.['weibogroup/capability']
  if (capability === 'reading' || capability === 'export' || capability === 'monitor' || capability === 'collection') return WRITE_POLICIES[capability]
  return undefined
}

/** Operation discovery and side-effect policy come from the API contract. */
export function archiveToolCatalog() {
  const all = buildMcpToolCatalog(document)
  const operations = new Map([...all.operations].filter(([, operation]) => archiveToolPolicy(operation.tool)))
  return { operations, tools: [...operations.values()].map(operation => operation.tool) }
}
