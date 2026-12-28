// One instance per authenticated conversation. An authoritative history may
// remove rows hidden on another device; keep events that arrived during that GET.
export function createTimeline(chatId, emit) {
  let records = new Map(), serial = 0, lastLoad = 0;
  const arrived = new Map(), hidden = new Set(), deleted = new Map(), read = new Map();
  function publish() {
    emit([...records.values()].sort((a,b) => Date.parse(a.createdAt) - Date.parse(b.createdAt)
      || a.id.localeCompare(b.id)));
  }
  function decorate(row) {
    const old = records.get(row.id);
    const deletedForAllAt = deleted.get(row.id) || row.deletedForAllAt || old?.deletedForAllAt;
    return {
      ...row, readAt: read.get(row.id) || row.readAt || old?.readAt || null,
      ...(deletedForAllAt ? { text:"این پیام حذف شده است", deletedForAllAt } : {})
    };
  }
  return {
    pendingReads: new Set(),
    begin() { return ++serial; },
    history(start, rows) {
      if (start < lastLoad) return;
      lastLoad = start;
      const next = new Map();
      for (const row of rows) {
        if (row.chatId === chatId && !hidden.has(row.id)) next.set(row.id, decorate(row));
      }
      for (const [id,n] of arrived) {
        if (n <= start) arrived.delete(id);
        else if (!next.has(id) && records.has(id)) next.set(id, records.get(id));
      }
      records = next;
      publish();
    },
    message(row) {
      if (row.chatId !== chatId || hidden.has(row.id)) return;
      arrived.set(row.id, ++serial);
      records.set(row.id, decorate(row));
      publish();
    },
    hide(id) {
      hidden.add(id);
      arrived.delete(id);
      records.delete(id);
      publish();
    },
    remove(id, date) {
      deleted.set(id, date);
      if (records.has(id)) {
        records.set(id, decorate(records.get(id)));
        publish();
      }
    },
    receipt(ids, date) {
      if (!date || !Array.isArray(ids)) return;
      for (const id of ids) {
        read.set(id, date);
        if (records.has(id)) records.set(id, decorate(records.get(id)));
      }
      publish();
    }
  };
}

// A read acknowledgement covers just the incoming rows actually put on screen.
// Observe both the scroll container and the page viewport (implicit root).
export function watchVisibleMessages(pane, acknowledge, pending = new Set()) {
  const elements = [...pane.querySelectorAll("[data-unread-id]")];
  if (!elements.length) return () => {};
  const view = pane.ownerDocument, win = view.defaultView;
  let closed = false, frame, retry;
  function scan() {
    if (closed || view.hidden) return;
    const rect = pane.getBoundingClientRect();
    const ids = elements.filter(el => {
      if (!el.isConnected || !el.dataset.unreadId || pending.has(el.dataset.unreadId)) return false;
      const b = el.getBoundingClientRect();
      return b.width > 0 && b.height > 0 &&
        Math.min(rect.bottom, b.bottom, win.innerHeight) > Math.max(0, rect.top, b.top) &&
        Math.min(rect.right, b.right, win.innerWidth) > Math.max(0, rect.left, b.left);
    }).map(el => el.dataset.unreadId).slice(0,200);
    if (ids.length) {
      for (const id of ids) pending.add(id);
      acknowledge(ids).catch(() => {
        for (const id of ids) pending.delete(id);
        if (!closed) {
          clearTimeout(retry);
          retry = setTimeout(schedule, 5000);
        }
      });
    }
  }
  function schedule() {
    if (closed) return;
    win.cancelAnimationFrame(frame);
    frame = win.requestAnimationFrame(scan);
  }
  const observer = win.IntersectionObserver ? new win.IntersectionObserver(schedule) : null;
  elements.forEach(el => observer?.observe(el));
  view.addEventListener("visibilitychange",schedule);
  win.addEventListener("focus",schedule);
  win.addEventListener("scroll",schedule,true);
  win.addEventListener("resize",schedule);
  schedule();
  return () => {
    closed = true;
    clearTimeout(retry);
    win.cancelAnimationFrame(frame);
    observer?.disconnect();
    view.removeEventListener("visibilitychange",schedule);
    win.removeEventListener("focus",schedule);
    win.removeEventListener("scroll",schedule,true);
    win.removeEventListener("resize",schedule);
  };
}
