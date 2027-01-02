import assert from 'node:assert/strict'

export function sessions(name: string) {
  let answer = `Latest on ${name}`
  let exited = false
  let reads = 0
  const item = {
    uid: 'task',
    owner: { botId: 'bot' },
    number: 3,
    title: 'Check release',
    status: 'needs_you',
    question: { text: 'Review this build' },
    chat: { id: 'chat', title: 'Build discussion' }
  }
  const terminal = {
    worktreeId: 'workspace',
    worktreePath: '/fixture',
    title: 'Shell',
    connected: true,
    handle: 'shell',
    incarnationId: 'first',
    writable: true,
    verdict: 'live'
  }
  return (method: string, params: Record<string, unknown>) => {
    switch (method) {
      case 'bots.chats':
        return {
          bot: 'bot',
          chats: Array.from({ length: 1200 }, (_, n) => ({
            id: n ? `chat-${n}` : 'chat',
            title: `Discussion ${n}`
          }))
        }
      case 'bots.work.list':
        return {
          items: [
            {
              id: 'job',
              title: 'Build packages',
              state: 'working',
              progressNote: `Compiling on ${name}`
            }
          ]
        }
      case 'bots.items.owner.list':
        return params.closedCursor === 'closed'
          ? { items: [{ ...item, uid: 'old', title: 'Archived work', status: 'done' }] }
          : { items: [item], nextClosedCursor: 'closed' }
      case 'bots.items.owner.show':
        assert.equal(params.item, 'task')
        return {
          item: { ...item, description: 'Review the package', doneMeans: 'All checks pass' },
          events: []
        }
      case 'session.tabs.list':
        assert.equal(params.worktree, 'id:workspace')
        return {
          worktree: 'workspace',
          snapshotVersion: 1,
          publicationEpoch: 'published',
          tabs: [
            {
              type: 'agent-session',
              id: 'tab',
              sessionId: 'chat',
              title: 'Workspace conversation',
              agent: 'codex',
              viewerOnly: true
            },
            { type: 'browser', id: 'browser', title: 'Filtered browser' },
            { type: 'file', id: 'file', title: 'Filtered file' }
          ]
        }
      case 'agentSession.history': {
        const older = params.direction === 'before'
        if (older) {
          assert.deepEqual(params.cursor, { epoch: 'journal', sequence: 40 })
        }
        return {
          ok: true,
          page: {
            sessionId: params.sessionId,
            epoch: 'journal',
            fence: 4,
            hasOlder: !older,
            window: { oldest: { epoch: 'journal', sequence: older ? 1 : 40 } },
            items: [
              {
                itemId: 'reply',
                body: {
                  kind: 'message',
                  role: 'assistant',
                  blocks: [
                    {
                      type: 'text',
                      text: older ? 'Earlier answer' : ++reads === 2 ? 'Fresh reply' : answer
                    }
                  ]
                }
              }
            ]
          }
        }
      }
      case 'agentSession.send':
        assert.deepEqual((params.envelope as { sessionId: string }).sessionId, 'chat')
        assert.equal((params.body as { blocks: { text: string }[] }).blocks[0].text, 'Hello Alpha')
        answer = `Delivered on ${name}`
        return { ok: true }
      case 'terminal.list':
        return {
          terminals: [{ ...terminal, handle: 'read', writable: false }, terminal],
          truncated: false
        }
      case 'terminal.read':
        return {
          terminal: {
            handle: params.terminal,
            status: exited ? 'exited' : 'running',
            tail: ['x'.repeat(70000), exited ? 'Exited' : `Output on ${name}`]
          }
        }
      case 'terminal.send':
        assert.equal(params.terminal, 'shell')
        assert.equal(params.expectedIncarnationId, 'first')
        assert.equal(params.text, 'fixture input')
        assert.equal(params.requireWriteSettlement, true)
        assert.equal(params.enter, true)
        exited = true
        return { send: { accepted: true } }
      case 'updater.getStatus':
        assert.equal(name, 'Alpha')
        return {
          runtimeId: name,
          appVersion: '1.4.329',
          status: { state: 'available', version: '1.4.330' }
        }
      default:
        throw new Error(`Unexpected remote method ${method}`)
    }
  }
}
