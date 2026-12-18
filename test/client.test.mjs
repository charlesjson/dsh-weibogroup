import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mkdtemp, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createArchiveClient } from '../dist/api/client.js'
import document from '../dist/contracts/openapi.json' with { type: 'json' }

test('archive client is independent of Harness and re-reads rotated credentials for each call', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'weibo-client-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const connectionFile = join(dir, 'connection.json')
  const token = suffix => 'wg_ai_' + suffix.repeat(43)
  const store = async apiToken => writeFile(connectionFile, JSON.stringify({ baseUrl: 'https://archive.example', apiToken }), { mode: 0o600 })
  const seen = []
  const client = createArchiveClient({ connectionFile, timeoutMs: 1000, maxResponseBytes: 100000, maxMessages: 1000 }, async (_url, init) => {
    seen.push(init.headers.authorization)
    return Response.json(document.paths['/api/v1/accounts'].get.responses['200'].content['application/json'].example)
  })
  await store(token('a'))
  assert.equal((await client.call('listAccounts', {}, new AbortController().signal)).isError, undefined)
  await store(token('b'))
  assert.equal((await client.call('listAccounts', {}, new AbortController().signal)).isError, undefined)
  assert.deepEqual(seen, [`Bearer ${token('a')}`, `Bearer ${token('b')}`])
  const cancelled = new AbortController()
  cancelled.abort(new Error('cancelled before connecting'))
  await assert.rejects(client.call('listAccounts', {}, cancelled.signal), /cancelled before connecting/)
  await assert.rejects(client.openExport('unused-job-id', cancelled.signal), /cancelled before connecting/)
  assert.equal(seen.length, 2, 'cancelled queries and downloads must not make a request')
  assert.ok(client.tools.find(tool => tool.name === 'listUserMessageStats').inputSchema.properties.from)
  assert.ok(client.tools.find(tool => tool.name === 'getKeywordStats').inputSchema.properties.to)
})

test('validates live Go viewer response shapes across all 8 previously failing read tools', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'weibo-contracts-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const connectionFile = join(dir, 'connection.json')
  await writeFile(connectionFile, JSON.stringify({ baseUrl: 'https://archive.example', apiToken: 'wg_ai_' + 'k'.repeat(43) }), { mode: 0o600 })

  const sampleProfile = {
    uid: '1234567890',
    screenName: '测试用户',
    gender: 'f',
    birthday: null,
    location: '北京',
    education: null,
    workExperience: null,
    sunshineCredit: 4,
    registeredAt: '2020-01-01',
    statusesCount: 120,
    friendsCount: 50,
    followersCount: 300,
    description: 'bio',
    profileUrl: 'https://weibo.com/u/1234567890',
    avatarUrl: 'https://tvax1.sinaimg.cn/avatar.jpg',
    avatarHdUrl: null,
    weiboLevel: 7,
    memberLevel: 3,
    verified: 0,
    verifiedType: -1,
    verifiedReason: null,
    scrapedAt: 1700000000,
    updatedAt: 1700000000,
  }

  const payloads = {
    '/api/v1/users/1234567890': { user: sampleProfile },
    '/api/v1/users/batch': { users: [sampleProfile], missingUids: [] },
    '/api/v1/accounts/acc1/groups/grp1/members': { members: [sampleProfile], total: 1 },
    '/api/v1/users': { users: [sampleProfile], total: 1 },
    '/api/v1/groups': {
      groups: [{
        accountId: 'acc1',
        groupId: 'grp1',
        name: '测试群',
        avatarUrl: 'https://tvax1.sinaimg.cn/group.jpg',
        tracked: true,
        displayOrder: 1,
        messageCount: 100,
        firstMessageTime: 1700000000,
        lastMessageTime: 1700001000,
        newestMid: '5001',
        oldestMid: '4001',
        lastPollAt: 1700001000,
        gapFilledAt: null,
        active: true,
        openGapCount: 0,
        hasOpenGap: false,
        readMessageId: '5000',
        readMessageTime: 1700000900,
        unreadCount: 1,
        firstUnreadMessageId: '5001',
      }],
      nextCursor: null,
    },
    '/api/v1/monitor-rules': {
      rules: [{
        id: 1,
        platform: 'telegram',
        name: '红包提醒',
        keywords: [],
        matchType: 'contains',
        messageTypes: ['red_envelope'],
        sourceAccounts: [],
        sourceGroups: [],
        sourceSenderUids: [],
        sourceSenderNames: [],
        ingestSources: ['realtime', 'latest-poll'],
        enabled: 1,
        destinations: [],
        createdAt: 1700000000,
        updatedAt: 1700000000,
        hitCount: 0,
      }],
      pagination: { truncated: false, nextOffset: null },
    },
    '/api/v1/analytics/user-messages': {
      users: [{
        uid: '1234567890',
        screenName: '测试用户',
        avatarUrl: 'https://tvax1.sinaimg.cn/avatar.jpg',
        msgCount: 42,
        lastMessageTime: 1700001000,
      }],
      nextOffset: null,
    },
    '/api/v1/messages': {
      messages: [{
        accountId: 'acc1',
        groupId: 'grp1',
        groupName: '测试群',
        messageId: '5001',
        messageTime: 1700001000,
        senderUid: '1234567890',
        senderName: '测试用户',
        senderAvatarUrl: null,
        senderProfileUrl: null,
        content: '英伟达公告',
        messageType: 321,
        subType: 0,
        mediaType: 0,
        recallStatus: 0,
        isRecalled: false,
        isSystem: false,
        messageKind: 'text',
        assets: [],
        quote: null,
        search: {
          score: 0.9,
          mode: 'lexical',
          matchSource: 'lexical',
          lexicalScore: 0.9,
          semanticScore: null,
          snippet: '英伟达公告',
          highlights: [{ field: 'content', start: 0, end: 3, matchedText: '英伟达' }],
          snippetHighlights: [{ start: 0, end: 3 }],
        },
      }],
      nextCursor: null,
      search: {
        requestedMode: 'lexical',
        appliedMode: 'lexical',
        semanticApplied: false,
        fallbackReason: null,
        embeddingModel: null,
        candidateLimit: null,
        semanticCandidateCount: 0,
        lexicalCandidateCount: 1,
        candidateSetTruncated: false,
        tookMs: 12,
        indexCoverage: 1,
      },
      pagination: { complete: true, pagesFetched: 1, returnedMessageCount: 1, truncated: false },
    },
  }

  const client = createArchiveClient({ connectionFile, timeoutMs: 1000, maxResponseBytes: 100000, maxMessages: 1000 }, async url => {
    const pathname = new URL(url).pathname
    assert.ok(pathname in payloads, 'unexpected path: ' + pathname)
    return Response.json(payloads[pathname])
  })

  for (const [name, args] of [
    ['getUserProfile', { uid: '1234567890' }],
    ['getUsersBatch', { uids: ['1234567890'] }],
    ['listGroupMembers', { accountId: 'acc1', groupId: 'grp1' }],
    ['listUsers', {}],
    ['listGroups', {}],
    ['listMonitorRules', {}],
    ['listUserMessageStats', { accountId: 'acc1' }],
    ['searchMessages', { accountId: 'acc1', q: '英伟达' }],
  ]) {
    const res = await client.call(name, args, new AbortController().signal)
    assert.equal(res.isError, undefined, name + ' failed schema validation: ' + JSON.stringify(res))
  }
})

test('response validation permits additive upstream fields while keeping input and bounds strict', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'weibo-additive-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const connectionFile = join(dir, 'connection.json')
  await writeFile(connectionFile, JSON.stringify({ baseUrl: 'https://archive.example', apiToken: 'wg_ai_' + 'm'.repeat(43) }), { mode: 0o600 })

  const baseSearchPayload = () => ({
    messages: [{
      accountId: 'acc1',
      groupId: 'grp1',
      groupName: '测试群',
      messageId: '5001',
      messageTime: 1700001000,
      senderUid: '1234567890',
      senderName: '测试用户',
      senderAvatarUrl: null,
      senderProfileUrl: null,
      content: '测试',
      messageType: 321,
      subType: null,
      mediaType: 0,
      recallStatus: null,
      isRecalled: false,
      isSystem: false,
      messageKind: 'text',
      assets: [],
      futureField: 'extra',
    }],
    nextCursor: null,
    search: {
      requestedMode: 'lexical',
      appliedMode: 'lexical',
      semanticApplied: false,
      fallbackReason: null,
      embeddingModel: null,
      candidateLimit: null,
      semanticCandidateCount: 0,
      lexicalCandidateCount: 1,
      candidateSetTruncated: false,
      tookMs: 12,
      futureDiag: true,
    },
    pagination: { complete: true, pagesFetched: 1, returnedMessageCount: 1, truncated: false },
  })

  let nextPayload = baseSearchPayload()
  const client = createArchiveClient({ connectionFile, timeoutMs: 1000, maxResponseBytes: 100000, maxMessages: 1000 }, async () => Response.json(nextPayload))

  await assert.rejects(
    client.call('searchMessages', { accountId: 'acc1', unexpectedArg: true }, new AbortController().signal),
    /McpToolInputError|invalid arguments/,
  )

  const okRes = await client.call('searchMessages', { accountId: 'acc1', q: '测试' }, new AbortController().signal)
  assert.equal(okRes.isError, undefined, JSON.stringify(okRes))

  nextPayload = baseSearchPayload()
  nextPayload.search.indexCoverage = 1.5
  const badBounds = await client.call('searchMessages', { accountId: 'acc1', q: '测试' }, new AbortController().signal)
  assert.equal(badBounds.isError, true)
  assert.equal(JSON.parse(badBounds.content[0].text).code, 'UPSTREAM_INVALID_RESPONSE')

  nextPayload = baseSearchPayload()
  delete nextPayload.pagination
  const badMissing = await client.call('searchMessages', { accountId: 'acc1', q: '测试' }, new AbortController().signal)
  assert.equal(badMissing.isError, true)
  assert.equal(JSON.parse(badMissing.content[0].text).code, 'UPSTREAM_INVALID_RESPONSE')
})
