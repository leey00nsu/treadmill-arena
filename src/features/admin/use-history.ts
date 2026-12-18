import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { AdminLogs, AdminPoints } from "@/entities/admin/types";
import { pollHistory } from "./history-poll";
import { useAdminAccess, AdminError, request } from "./client";

type Page = AdminLogs | AdminPoints;
type Query = { path: string; period: string; revision: string };
type Read = Query & { cursor?: string; asOf?: string; ledgerCount?: string; restarted?: boolean };
type Result = { read: Read; page?: Page; latest?: Page; extended?: boolean; failed?: boolean; pollFailed?: boolean };

function visibleRow(box: HTMLDivElement | null) {
  if (!box || box.scrollTop === 0) return;
  const top = box.getBoundingClientRect().top;
  const rows = Array.from(box.querySelectorAll("details"));
  const row = rows.find(el => el.getBoundingClientRect().bottom > top + 2);
  if (row) return { key: row.dataset.key, offset: row.getBoundingClientRect().top - top };
}

function append(page: Page, next: Page): Page {
  if ("totals" in page && "totals" in next) {
    return { ...page, items: [...page.items, ...next.items], nextCursor: next.nextCursor };
  }
  if ("collectionStartedAt" in page && "collectionStartedAt" in next) {
    return { ...page, items: [...page.items, ...next.items], nextCursor: next.nextCursor };
  }
  throw new Error("Unexpected history page");
}

export function useHistory(query: Query, automatic: boolean) {
  const access = useAdminAccess();
  const box = useRef<HTMLDivElement>(null);
  const anchor = useRef<ReturnType<typeof visibleRow>>(undefined);
  const [read, setRead] = useState<Read>(query);
  const [result, setResult] = useState<Result>();
  const page = result?.read.path === query.path ? result.page : undefined;
  const pending = !!query.path && result?.read !== read;

  // A cursor belongs to exactly one filter. Ledger detail changes retain the totals' clock.
  if (query.path !== read.path || query.revision !== read.revision) {
    const pin = query.path.startsWith("points?") && query.period === read.period && query.revision === read.revision;
    const prior = result?.page;
    const snapshot = prior && "ledgerCount" in prior ? prior : read;
    setRead(pin ? { ...query, asOf: snapshot.asOf, ledgerCount: snapshot.ledgerCount } : query);
    if (query.path !== read.path) setResult(undefined);
  }

  useEffect(() => {
    // Resuming a hidden dashboard must not append an already loaded cursor twice.
    if (!pending) return;
    const controller = new AbortController();
    const { signal } = controller;
    async function load() {
      const { path, cursor, asOf } = read;
      const suffix = cursor ? "&cursor=" + cursor : asOf ? "&asOf=" + encodeURIComponent(asOf) + "&ledgerCount=" + read.ledgerCount : "";
      try {
        const next = await request<Page>(access, path + suffix, signal);
        if (signal.aborted) return;
        const saved = cursor ? undefined : visibleRow(box.current);
        anchor.current = saved;
        setResult(old => {
          if (old?.page && cursor) return { read, page: append(old.page, next), latest: old.latest, extended: true };
          // Never chase a missing/expired row through unbounded pages. Keep the
          // reader's snapshot and offer an explicit jump when the page won't fit.
          if (old?.page && saved) {
            const index = next.items.findIndex(item => item.key === saved.key);
            if (index < 0 || (next.nextCursor && next.items.length - index < 16)) {
              return { read, page: old.page, latest: next, extended: old.extended };
            }
          }
          return { read, page: next };
        });
      } catch (error) {
        if (signal.aborted) return;
        if ((cursor || asOf) && error instanceof AdminError && error.code === "LEDGER_CHANGED") {
          setResult(undefined);
          setRead({ path, period: read.period, revision: read.revision, restarted: true });
          return;
        }
        setResult(old => ({ ...old, read, failed: true }));
      }
    }
    void load();
    return () => controller.abort();
  }, [read, access, pending]);

  useEffect(() => {
    if (!automatic || pending || !read.path || result?.failed) return;
    return pollHistory(async signal => {
      try {
        // Poll a fresh first page. Never append it to a cursor's older snapshot.
        const next = await request<Page>(access, read.path, signal);
        if (signal.aborted) return;
        const root = box.current;
        const reading = root && (root.scrollTop > 0 || root.querySelector("details[open]"));
        setResult(old => {
          if (old?.read !== read) return old;
          if (old.page && (reading || old.extended || old.latest)) {
            return { ...old, latest: next, pollFailed: false };
          }
          return { read, page: next };
        });
      } catch {
        if (!signal.aborted) setResult(old => old?.read === read ? { ...old, pollFailed: true } : old);
      }
    });
  }, [automatic, pending, read, access, result?.failed]);

  useLayoutEffect(() => {
    const root = box.current;
    const saved = anchor.current;
    anchor.current = undefined;
    if (!root || !saved) return;
    const row = Array.from(root.querySelectorAll("details")).find(el => el.dataset.key === saved.key);
    if (row) root.scrollTop += row.getBoundingClientRect().top - root.getBoundingClientRect().top - saved.offset;
  }, [result]);

  function jump() {
    if (!pending && result?.latest) {
      setResult({ read, page: result.latest });
      box.current?.scrollTo(0, 0);
      box.current?.focus();
    }
  }

  return {
    box, page, pending, restarted: read.restarted, failed: !pending && result?.failed, retry: () => setRead({ ...read }),
    pollFailed: !pending && result?.pollFailed,
    jump: !pending && result?.latest ? jump : undefined,
    more: () => { if (!pending && page?.nextCursor) setRead({ ...query, cursor: page.nextCursor }); },
  };
}
