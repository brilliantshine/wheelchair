(function () {
  'use strict';
  function create(options) {
    const el = (tag, cls, text) => {
      const n = document.createElement(tag);
      if (cls) n.className = cls;
      if (text !== undefined) n.textContent = text;
      return n;
    };
    const button = el('button', 'schedule-toggle');
    button.type = 'button';
    button.setAttribute('aria-expanded', 'false');
    const panel = el('div', 'schedule-panel');
    panel.hidden = true;
    let thread = options.threadId || null,
      rows = [],
      zone = '',
      loaded = false,
      loading = false,
      error = '',
      opened = false,
      seq = 0,
      edit = null,
      cancel = null,
      highlighted = null;
    const seen = new Set();
    const api = () => '/wheelchair/api/threads/' + encodeURIComponent(thread) + '/project-lead-schedules';
    const action = (label, cls, fn) => {
      const b = el('button', cls, label);
      b.type = 'button';
      b.addEventListener('click', fn);
      return b;
    };
    const localDate = (iso, z) => {
      if (!iso) return '';
      const p = new Intl.DateTimeFormat('en-CA', {
        timeZone: z,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      }).formatToParts(new Date(iso));
      return ['year', 'month', 'day'].map((k) => p.find((x) => x.type === k).value).join('-');
    };
    const dayNames = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    function repeat(days) {
      if (!days) return 'Once';
      const d = [...days].sort((a, b) => a - b);
      if (d.join() === '0,1,2,3,4,5,6') return 'Every day';
      if (d.join() === '1,2,3,4,5') return 'Every weekday';
      if (d.length === 1) return 'Every week on ' + dayNames[d[0]];
      return d.map((x) => dayNames[x]).join(', ');
    }
    function when(row) {
      if (!row.next_at) return 'No next time';
      const z = row.zone || zone;
      const date = localDate(row.next_at, z);
      const today = localDate(new Date().toISOString(), z);
      const next = new Date(today + 'T00:00:00Z');
      next.setUTCDate(next.getUTCDate() + 1);
      const tomorrow = next.toISOString().slice(0, 10);
      const label =
        date === today
          ? 'Today'
          : date === tomorrow
            ? 'Tomorrow'
            : new Intl.DateTimeFormat('en-US', {
                timeZone: z,
                weekday: 'long',
                month: 'short',
                day: 'numeric',
              }).format(new Date(row.next_at));
      const time = new Intl.DateTimeFormat('en-US', {
        timeZone: z,
        hour: 'numeric',
        minute: '2-digit',
      }).format(new Date(row.next_at));
      // A row names its zone whenever the viewing device is in another one (D6).
      return label + ', ' + time + (sameZone(z, Intl.DateTimeFormat().resolvedOptions().timeZone) ? '' : ' ' + readableZone(z));
    }
    // Two names for one zone (US/Pacific, America/Los_Angeles) resolve to the same id here.
    function sameZone(a, b) {
      const id = (z) => { try { return new Intl.DateTimeFormat('en-US', { timeZone: z }).resolvedOptions().timeZone; } catch (_) { return z; } };
      return a === b || id(a) === id(b);
    }
    function readableZone(z) {
      try {
        return (
          new Intl.DateTimeFormat('en-US', { timeZone: z, timeZoneName: 'longGeneric' })
            .formatToParts(new Date())
            .find((part) => part.type === 'timeZoneName')?.value || z
        );
      } catch (_) {
        return z;
      }
    }
    function zoneName(z) {
      return !z || sameZone(z, Intl.DateTimeFormat().resolvedOptions().timeZone) ? 'Local time' : readableZone(z);
    }
    function setThread(id) {
      if (thread === id) return;
      thread = id;
      seq++;
      rows = [];
      loaded = loading = false;
      error = '';
      edit = cancel = null;
      opened = false;
      highlighted = null;
      seen.clear();
      options.onChange?.();
      render();
      if (thread) void load();
    }
    async function load() {
      if (!thread) return;
      const target = thread,
        n = ++seq;
      loading = true;
      error = '';
      render();
      try {
        const res = await fetch(api());
        const data = await res.json().catch(() => ({}));
        if (target !== thread || n !== seq) return;
        if (!res.ok) throw new Error(data.detail || data.error || 'http ' + res.status);
        rows = data.schedules || [];
        zone = data.zone || '';
        loaded = true;
        options.onChange?.();
      } catch (e) {
        if (target !== thread || n !== seq) return;
        error = e.message;
      } finally {
        if (target === thread && n === seq) {
          loading = false;
          render();
        }
      }
    }
    function close(restore) {
      if (!opened) return;
      opened = false;
      edit = cancel = null;
      render();
      if (restore && button.isConnected) button.focus();
    }
    function open(id) {
      if (!thread) return;
      options.onOpen?.();
      opened = true;
      highlighted = id || null;
      edit = cancel = null;
      render();
      void load();
    }
    function field(label, node) {
      const l = el('label', 'schedule-field', label);
      l.append(node);
      return l;
    }
    function beginEdit(row) {
      const date = localDate(row.next_at, row.zone) || row.date;
      edit = {
        row,
        base: row,
        instruction: row.instruction,
        date,
        time: row.time,
        days: row.days,
        initialDate: date,
        conflict: null,
        error: '',
      };
      cancel = null;
      render();
    }
    // Fields the user did not touch follow the newer record, so saving over it cannot undo a change made elsewhere.
    function followConflict(e, row) {
      const sorted = (days) => JSON.stringify(days && [...days].sort((a, b) => a - b));
      const date = localDate(row.next_at, row.zone) || row.date;
      if (e.instruction === e.base.instruction) e.instruction = row.instruction;
      if (sorted(e.days) === sorted(e.base.days)) e.days = row.days;
      if (e.date === e.initialDate) e.date = date;
      if (e.time === e.base.time) e.time = row.time;
      e.initialDate = date;
      e.base = e.conflict = row;
    }
    async function save() {
      const e = edit,
        target = thread;
      if (!e) return;
      const row = e.base;
      const body = { revision: e.row.revision };
      if (e.instruction !== row.instruction) body.instruction = e.instruction;
      if (
        JSON.stringify(e.days && [...e.days].sort((a, b) => a - b)) !==
        JSON.stringify(row.days && [...row.days].sort((a, b) => a - b))
      )
        body.days = e.days;
      if (e.date !== e.initialDate || (row.days && !e.days)) body.date = e.date;
      if (e.time !== row.time) body.time = e.time;
      try {
        const res = await fetch(api() + '/' + encodeURIComponent(row.schedule_id), {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        });
        const out = await res.json().catch(() => ({}));
        if (thread !== target || edit !== e) return;
        if (res.status === 409 && out.schedule) {
          followConflict(e, out.schedule);
          e.error = '';
          render();
          return;
        }
        if (!res.ok) throw new Error(out.detail || out.error || 'http ' + res.status);
        edit = null;
        await load();
      } catch (err) {
        if (thread === target && edit === e) {
          e.error = err.message;
          render();
        }
      }
    }
    async function confirmCancel() {
      const c = cancel,
        target = thread;
      if (!c) return;
      try {
        const res = await fetch(api() + '/' + encodeURIComponent(c.row.schedule_id) + '/cancel', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ handoffs: c.handoffs.map((h) => h.delegation_id) }),
        });
        const out = await res.json().catch(() => ({}));
        if (thread !== target || cancel !== c) return;
        if (res.status === 409 && out.handoffs) {
          c.handoffs = out.handoffs;
          c.changed = true;
          render();
          return;
        }
        if (!res.ok) throw new Error(out.detail || out.error || 'http ' + res.status);
        cancel = edit = null;
        await load();
      } catch (err) {
        if (thread === target && cancel === c) {
          c.error = err.message;
          render();
        }
      }
    }
    function render() {
      const active = document.activeElement,
        focus = panel.contains(active) ? active.dataset.focus : null,
        start = active && typeof active.selectionStart === 'number' ? active.selectionStart : null;
      button.textContent = 'Scheduled';
      if (loaded) button.append(el('span', 'schedule-count', String(rows.length)));
      button.append(document.createTextNode(opened ? ' ▴' : ' ▾'));
      button.setAttribute('aria-expanded', String(opened));
      panel.hidden = !opened;
      if (!opened) {
        panel.textContent = '';
        return;
      }
      panel.textContent = '';
      const head = el('div', 'schedule-head');
      head.append(el('strong', '', edit ? 'Change schedule' : 'Scheduled work'));
      const meta = el('span', 'schedule-meta', edit ? '' : zoneName(zone));
      meta.append(action('×', 'schedule-close', () => close(true)));
      head.append(meta);
      panel.append(head);
      if (loading && !loaded) panel.append(el('div', 'schedule-status', 'Loading scheduled work…'));
      else if (error && !edit && !cancel) {
        const box = el('div', 'schedule-status');
        box.setAttribute('role', 'alert');
        box.append(
          document.createTextNode('Could not load scheduled work: ' + error + ' '),
          action('Retry', '', load),
        );
        panel.append(box);
      } else if (edit) {
        const e = edit,
          form = el('div', 'schedule-edit');
        form.append(
          el(
            'p',
            '',
            zoneName(e.base.zone) === 'Local time'
              ? 'Times are in your local time.'
              : 'Times are in ' + readableZone(e.base.zone) + '.',
          ),
        );
        if (e.conflict) {
          const conflict = el('div', 'schedule-conflict');
          conflict.append(
            el('strong', '', 'This changed since you opened it'),
            el('p', '', e.conflict.instruction + ' · ' + repeat(e.conflict.days) + ' · ' + when(e.conflict)),
          );
          conflict.append(
            action('Save over it', '', () => {
              e.row = e.conflict;
              e.conflict = null;
              void save();
            }),
            action('Discard', '', () => {
              edit = null;
              void load();
            }),
          );
          form.append(conflict);
        }
        const what = el('textarea');
        what.value = e.instruction;
        what.maxLength = 2000;
        what.dataset.focus = 'instruction';
        what.addEventListener('input', () => (e.instruction = what.value));
        form.append(field('What should the project lead do?', what));
        const select = el('select');
        select.dataset.focus = 'repeat';
        const presets = [
          ['once', 'Once'],
          ['daily', 'Every day'],
          ['weekdays', 'Every weekday'],
          ['weekly', 'Every week on the chosen day'],
        ];
        const kindOf = (days) =>
          !days
            ? 'once'
            : days.length === 7
              ? 'daily'
              : [...days].sort((a, b) => a - b).join() === '1,2,3,4,5'
                ? 'weekdays'
                : days.length === 1
                  ? 'weekly'
                  : 'custom';
        const kind = kindOf(e.days);
        // The draft keeps its custom days, so choosing another repeat, even across a redraw, can still go back to them.
        if (kind === 'custom') e.customDays = e.days;
        const customDays = e.customDays;
        if (customDays) presets.push(['custom', repeat(customDays)]);
        for (const [v, label] of presets) {
          const o = el('option', '', label);
          o.value = v;
          select.append(o);
        }
        select.value = kind;
        select.addEventListener('change', () => {
          e.days =
            select.value === 'once'
              ? null
              : select.value === 'daily'
                ? [0, 1, 2, 3, 4, 5, 6]
                : select.value === 'weekdays'
                  ? [1, 2, 3, 4, 5]
                  : select.value === 'weekly'
                    ? [new Date(e.date + 'T00:00:00Z').getUTCDay()]
                    : customDays;
        });
        form.append(field('Repeats', select));
        const split = el('div', 'schedule-split'),
          date = el('input');
        date.type = 'date';
        date.value = e.date;
        date.dataset.focus = 'date';
        date.addEventListener('input', () => {
          e.date = date.value;
          if (select.value === 'weekly' && e.date) e.days = [new Date(e.date + 'T00:00:00Z').getUTCDay()];
        });
        const time = el('input');
        time.type = 'time';
        time.value = e.time;
        time.dataset.focus = 'time';
        time.addEventListener('input', () => (e.time = time.value));
        split.append(field('Next date', date), field('Time', time));
        form.append(split);
        for (const t of e.base.threads || [])
          form.append(
            el(
              'div',
              'schedule-thread',
              (t.title || t.thread_id) +
                ' · ' +
                (t.target_finish_label || '') +
                (t.boundary_note ? ' · ' + t.boundary_note : ''),
            ),
          );
        if ((e.base.threads || []).length) form.append(el('p', '', 'Ask the project lead to change this'));
        if (e.error) form.append(el('div', 'schedule-error', e.error));
        const actions = el('div', 'schedule-edit-actions');
        actions.append(
          action('Cancel schedule', 'schedule-danger', () => {
            cancel = { row: e.base, handoffs: e.base.handoffs || [] };
            edit = null;
            render();
          }),
          action('Keep as is', '', () => {
            edit = null;
            void load();
          }),
          action('Save changes', 'schedule-primary', save),
        );
        form.append(actions);
        panel.append(form);
      } else if (cancel) {
        const c = cancel,
          box = el('div', 'schedule-confirm');
        box.append(
          el('strong', '', 'Cancel schedule?'),
          el(
            'p',
            '',
            c.changed && c.handoffs.length
              ? 'The handoffs changed. Confirm again to stop driving these threads:'
              : c.handoffs.length
                ? 'The project lead will stop driving these threads:'
                : 'It will not run again. No threads will be stopped.',
          ),
        );
        if (c.handoffs.length) {
          const list = el('ul');
          for (const h of c.handoffs) list.append(el('li', '', h.title));
          box.append(list);
        }
        if (c.error) box.append(el('p', 'schedule-error', c.error));
        box.append(
          action('Keep schedule', '', () => {
            cancel = null;
            void load();
          }),
          action('Cancel schedule', 'schedule-danger', confirmCancel),
        );
        panel.append(box);
      } else if (loaded && !rows.length) {
        const empty = el('div', 'schedule-status');
        empty.append(
          el('strong', '', 'No scheduled work yet'),
          el('p', '', 'Ask the project lead to schedule work for this project.'),
        );
        panel.append(empty);
      } else
        for (const row of rows) {
          const box = el('div', 'schedule-row' + (row.schedule_id === highlighted ? ' highlighted' : ''));
          box.dataset.scheduleId = row.schedule_id;
          box.append(
            el('strong', '', row.title),
            el('div', 'schedule-detail', 'Next: ' + when(row) + ' · ' + repeat(row.days)),
          );
          if (row.state === 'waiting') box.append(el('div', 'schedule-detail', row.waiting || 'Waiting'));
          if (row.state === 'running') box.append(el('div', 'schedule-detail', 'Running'));
          if (row.start_error) box.append(el('div', 'schedule-error', 'Could not start: ' + row.start_error));
          for (const t of row.threads || []) {
            const line = el('div', 'schedule-detail');
            line.append(document.createTextNode('Thread: '));
            const a = el('a', '', t.title || t.thread_id);
            a.href = '/wheelchair/app/thread?id=' + encodeURIComponent(t.thread_id);
            line.append(a);
            box.append(
              line,
              el(
                'div',
                'schedule-detail',
                'Finish: ' + (t.target_finish_label || '') + (t.boundary_note ? ' · ' + t.boundary_note : ''),
              ),
            );
            if (t.stopped_at) box.append(el('div', 'schedule-detail', 'Stopped until you agree again'));
          }
          const actions = el('div', 'schedule-actions');
          actions.append(
            action('Change', '', () => beginEdit(row)),
            action('Cancel schedule', 'schedule-danger', () => {
              cancel = { row, handoffs: row.handoffs || [] };
              render();
            }),
          );
          box.append(actions);
          panel.append(box);
        }
      if (focus) {
        const next = panel.querySelector('[data-focus="' + focus + '"]');
        if (next) {
          next.focus();
          if (start !== null && next.setSelectionRange && next.type !== 'date' && next.type !== 'time')
            next.setSelectionRange(start, start);
        }
      }
    }
    button.addEventListener('click', () => (opened ? close(false) : open()));
    document.addEventListener('click', (e) => {
      const path = e.composedPath();
      if (opened && !path.includes(button) && !path.includes(panel)) close(false);
    });
    document.addEventListener(
      'keydown',
      (e) => {
        if (e.key === 'Escape' && opened && panel.isConnected && !panel.hidden) {
          e.preventDefault();
          e.stopImmediatePropagation();
          close(true);
        }
      },
      true,
    );
    const refresh = () => {
      if (thread && (opened || loaded) && document.visibilityState !== 'hidden') void load();
    };
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    render();
    if (thread) void load();
    return {
      button,
      panel,
      load,
      open,
      close,
      isOpen: () => opened,
      has: (id) => rows.some((r) => r.schedule_id === id),
      zoneNote: (z) => (zoneName(z) === 'Local time' ? '' : readableZone(z)),
      setThread,
      noteRunLines(ids) {
        let fresh = false;
        for (const id of ids || [])
          if (!seen.has(id)) {
            seen.add(id);
            fresh = true;
          }
        if (fresh) void load();
      },
    };
  }
  window.WCSchedules = { create };
})();
