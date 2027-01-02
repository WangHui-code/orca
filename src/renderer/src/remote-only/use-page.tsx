import { useEffect, useMemo, useState } from 'react'
import { Button } from '@/components/ui/button'
import { errorMessage } from '#shared/errors/error-message'
import type { WebRuntimeClient } from '../web/runtime/client/web-runtime-client'
import { remoteSession } from './remote-session'
import { readPage, type Content, type Page, type PageCursor } from './session-pages'

const rowsPerPage = 100

export function usePage(client: WebRuntimeClient, page: Page, filter = '') {
  const session = useMemo(() => remoteSession(client), [client])
  const [content, setContent] = useState<Content>()
  const [error, setError] = useState('')
  const [revision, setRevision] = useState(0)
  const [offset, setOffset] = useState(0)
  const [cursor, setCursor] = useState<PageCursor>()
  const [query, setQuery] = useState('')
  const [following, setFollowing] = useState(false)

  useEffect(() => {
    const controller = new AbortController()

    void readPage(session, page, controller.signal, cursor)
      .then((result) => {
        if (!controller.signal.aborted) {
          setContent(result)
        }
      })
      .catch((err: unknown) => {
        if (!controller.signal.aborted) {
          setContent(undefined)
          setFollowing(false)
          setError(errorMessage(err))
        }
      })
    return () => controller.abort()
  }, [session, page, revision, cursor])

  useEffect(() => {
    if (!following || !content || error) {
      return
    }
    const timer = setTimeout(() => setRevision((n) => n + 1), 5000)
    return () => clearTimeout(timer)
  }, [content, following, error])

  function refresh(): void {
    setContent(undefined)
    setOffset(0)
    setError('')
    setRevision((n) => n + 1)
  }
  function goTo(next?: PageCursor): void {
    setCursor(next)
    setFollowing(false)
    setQuery('')
    refresh()
  }
  const search = (filter || query).trim().toLowerCase()
  const matches = useMemo(
    () =>
      search
        ? content?.rows.filter(
            ({ title, detail }) =>
              title.toLowerCase().includes(search) || detail?.toLowerCase().includes(search)
          )
        : content?.rows,
    [search, content]
  )
  const count = matches?.length ?? 0
  const start = Math.min(offset, Math.max(0, Math.floor((count - 1) / rowsPerPage) * rowsPerPage))
  const notices = (
    <>
      {error && (
        <p role="alert" className="wrap-anywhere py-2 text-xs text-destructive">
          {error}
        </p>
      )}
      {!content && !error && (
        <p role="status" className="py-2 text-xs text-muted-foreground">
          Loading…
        </p>
      )}
      {content?.truncated && (
        <p className="py-2 text-xs text-muted-foreground">
          Showing a partial result from this host.
        </p>
      )}
      {content && !count && (
        <p className="py-2 text-xs text-muted-foreground">
          {search ? 'No matching entries.' : 'No entries on this host.'}
        </p>
      )}
    </>
  )
  const pagination = count > rowsPerPage && (
    <nav
      aria-label={`${page.kind} pages`}
      className="flex flex-wrap items-center gap-1 py-1 text-2xs text-muted-foreground"
    >
      <Button
        size="xs"
        variant="ghost"
        disabled={!start}
        onClick={() => setOffset(start - rowsPerPage)}
      >
        Previous
      </Button>
      <span className="tabular-nums">
        {start + 1}–{Math.min(start + rowsPerPage, count)} of {count}
      </span>
      <Button
        size="xs"
        variant="ghost"
        disabled={start + rowsPerPage >= count}
        onClick={() => setOffset(start + rowsPerPage)}
      >
        Next
      </Button>
    </nav>
  )
  return {
    content,
    refresh,
    setError,
    notices,
    pagination,
    offset: start,
    query,
    searchFor: (value: string) => {
      setQuery(value)
      setOffset(0)
    },
    following,
    toggleFollow: () => {
      if (error) {
        refresh()
      }
      setFollowing(!following)
    },
    cursor,
    goTo,
    rows: matches?.slice(start, start + rowsPerPage)
  }
}
