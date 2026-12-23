import { createHistory } from '@kubohiroya/turbowarp-algorithm-trace';
const colors = ['#1d6483', '#026451', '#924119', '#6d479d', '#8d234b', '#415e14', '#3a5191', '#795601', '#454848'];
const ended = (r) => r.drawn ?? r.failed ?? r.cancelled;
export function timeline(m, limit = 1024) {
    const rows = [...m.tasks].map(([id, t]) => ({ id, t: { ...t } }));
    const completed = rows.filter((r) => ended(r.t) !== undefined).sort((a, b) => ended(a.t) - ended(b.t));
    const origin = Math.min(...rows.map((r) => r.t.queued ?? Infinity));
    // Share the inspector history budget. Only terminal events enter the cursor;
    // the pixel buffer remains in the job. A frame stores its prefix totals.
    const history = createHistory({ limit, capacity: 4 * 1024 * 1024 });
    let bytes = 0, work = 0, sequence = 0;
    for (const { id, t } of completed) {
        if (t.worker || m.mode === 'gpu')
            bytes += t.bytes ?? 0;
        if (t.finished !== undefined && t.started !== undefined)
            work += Math.max(0, t.finished - t.started);
        history.append({
            version: 1, runId: 'parallel-' + m.job, sequence: ++sequence,
            targetId: m.targetId, threadId: m.threadId, name: 'parallel', op: 'mark',
            diff: { task: id, bytes, work },
        }, ended(t) - origin);
    }
    const ends = completed.slice(history.dropped);
    const last = ends.at(-1);
    const elapsed = Math.max(0.001, (last ? ended(last.t) : performance.now()) - origin);
    const frames = [{ bytes: 0, work: 0, task: 0 }];
    const order = new Map();
    for (const { event } of history.frames) {
        const frame = event.diff;
        frames.push(frame);
        order.set(frame.task, frames.length - 1);
    }
    return { rows, ends, origin, elapsed, frames, order, dropped: history.dropped };
}
// The observer reads task metadata only. Replay never resubmits a job or touches its counters.
export function observe(host, job, comparison, stage) {
    const doc = host.ownerDocument;
    const box = doc.createElement('section');
    box.setAttribute('aria-label', '並列処理の記録');
    box.style.cssText =
        'pointer-events:auto;background:#f2f8f9;color:#122f40;font:13px/1.45 system-ui;box-shadow:0 3px 22px #1235;border-radius:9px;padding:8px;overflow:auto;box-sizing:border-box;text-align:left;' +
            (stage
                ? 'position:absolute;inset:2%;z-index:30'
                : 'position:fixed;bottom:14px;right:14px;width:min(600px,95vw);max-height:85vh;z-index:10000');
    const head = doc.createElement('strong'), chart = doc.createElement('canvas'), details = doc.createElement('div');
    chart.width = 960;
    chart.height = 340;
    chart.style.width = '100%';
    chart.style.display = 'block';
    const controls = doc.createElement('div');
    controls.style.cssText = 'display:flex;gap:4px;align-items:center;flex-wrap:wrap';
    const slider = doc.createElement('input');
    slider.type = 'range';
    slider.min = '0';
    slider.setAttribute('aria-label', '完了したタスクの数');
    slider.style.cssText = 'flex:1;min-width:60px';
    let model = timeline(job.metrics), index = model.ends.length, follow = true, playing = false, disposed = false;
    let timer;
    const close = () => {
        disposed = true;
        clearTimeout(timer);
        box.remove();
    };
    const button = (text, fn) => {
        const b = doc.createElement('button');
        b.textContent = text;
        b.type = 'button';
        b.onclick = fn;
        b.style.cssText =
            'cursor:pointer;background:#113e56;color:white;border:0;border-radius:4px;padding:4px 7px;font-size:12px';
        controls.append(b);
        return b;
    };
    const select = (n) => {
        follow = playing = false;
        index = Math.max(0, Math.min(n, model.ends.length));
        paint();
    };
    button('前へ', () => select(index - 1));
    controls.append(slider);
    button('次へ', () => select(index + 1));
    const play = button('再生', () => {
        if (playing) {
            select(index);
            return;
        }
        follow = false;
        playing = true;
        if (index === model.ends.length)
            index = 0;
        refresh();
    });
    button('最新', () => {
        follow = true;
        playing = false;
        refresh();
    });
    button('閉じる', close);
    slider.oninput = () => select(Number(slider.value));
    box.append(head, chart, controls, details);
    host.append(box);
    const g = chart.getContext('2d');
    // Upload the image only on a new completion. The replay cursor crops this cached bitmap.
    const bitmap = doc.createElement('canvas');
    let version = -1;
    const paint = () => {
        const { rows, ends, frames, origin, elapsed, order } = model;
        const frame = frames[index], focus = ends[index - 1]?.t;
        const stop = follow ? Infinity : focus ? ended(focus) : origin;
        const lanes = Number.isInteger(job.count) && job.count > 0 && job.count <= 8 ? job.count : 1, h = 238 / lanes;
        const x = (v) => 72 + Math.min(1, Math.max(0, (v - origin) / elapsed)) * 600;
        slider.max = String(ends.length);
        slider.value = String(index);
        play.textContent = playing ? '停止' : '再生';
        head.textContent =
            '#' +
                job.metrics.job +
                '  ' +
                job.metrics.mode +
                '  ·  ' +
                job.state +
                '  ·  残り ' +
                (rows.length - index - model.dropped) +
                ' / ' +
                rows.length +
                '  ·  ' +
                frame.bytes +
                ' B' + (model.dropped ? '  ·  履歴から除外 ' + model.dropped + '件' : '');
        g.clearRect(0, 0, 960, 340);
        g.font = '19px sans-serif';
        g.fillStyle = '#103248';
        g.fillText('待機 ░   計算 ▰   受渡し ▨   中止・失敗 ×', 10, 25);
        g.fillText('担当行 / タスク', 717, 25);
        for (let i = 0; i < lanes; i++) {
            const y = 42 + i * h;
            g.fillStyle = '#dfe9ee';
            g.fillRect(72, y, 600, h - 3);
            g.fillStyle = '#103248';
            g.fillText(job.count ? 'W' + (i + 1) : job.metrics.mode === 'gpu' ? 'GPU' : 'CPU', 5, y + h / 2 + 6);
        }
        const band = (a, b, y, color, pattern = false) => {
            if (a === undefined || b === undefined || a > stop)
                return;
            const left = x(a), right = x(Math.min(stop, b));
            g.fillStyle = color;
            g.fillRect(left, y, Math.max(1, right - left), h - 4);
            if (pattern) {
                g.fillStyle = '#fff9';
                for (let j = left + 2; j < right; j += 6)
                    g.fillRect(j, y, 2, h - 4);
            }
        };
        if (ends.length !== version && job.image.length && job.size <= 1024) {
            bitmap.width = bitmap.height = job.size;
            bitmap.getContext('2d')?.putImageData(new ImageData(job.image, job.size), 0, 0);
            version = ends.length;
        }
        for (const { id, t } of rows) {
            const lane = t.worker ?? 0;
            const y = 42 + Math.max(0, lane - 1) * h;
            if (t.assigned === undefined || t.assigned > stop)
                continue;
            band(t.assigned, t.started, y, '#a7bfcb', true);
            band(t.finished, t.drawn, y, '#d18324', true);
            band(t.started, t.finished, y, colors[lane]);
            if ((t.cancelled ?? t.failed ?? Infinity) <= stop) {
                g.fillStyle = '#b13734';
                g.fillText('×', x(t.cancelled ?? t.failed), y + h / 2 + 6);
            }
            if ((order.get(id) ?? Infinity) > index)
                continue;
            const top = 42 + (238 * t.start) / job.size, height = (238 * (t.end - t.start)) / job.size;
            g.fillStyle = colors[lane];
            g.fillRect(720, top, 220, Math.max(1, height));
            if (t.drawn !== undefined && bitmap.width === job.size) {
                g.drawImage(bitmap, 0, t.start, job.size, t.end - t.start, 810, top, 130, Math.max(1, height));
            }
            if (height > 20) {
                g.fillStyle = 'white';
                g.fillText('#' + id + ' W' + lane, 723, top + 20, 84);
            }
            if (frame.task === id) {
                g.strokeStyle = '#ffbf24';
                g.lineWidth = 3;
                g.strokeRect(720, top, 220, Math.max(2, height));
                g.strokeRect(x(t.assigned), y, Math.max(3, x(ended(t)) - x(t.assigned)), h - 4);
            }
        }
        g.fillStyle = '#103248';
        g.fillText('0 ms', 72, 312);
        g.fillText(elapsed.toFixed(2) + ' ms', 554, 312);
        if (focus && focus.assigned !== undefined && focus.queued !== undefined) {
            g.fillStyle = '#758faa';
            g.fillRect(x(focus.queued), 278, Math.max(1, x(focus.assigned) - x(focus.queued)), 5);
        }
        const span = focus ? ended(focus) - origin : 0;
        const util = span > 0 && job.metrics.mode !== 'gpu' ? ((100 * frame.work) / lanes / span).toFixed(1) + '%' : '—';
        details.textContent =
            (focus
                ? '#' +
                    frame.task +
                    '  W' +
                    focus.worker +
                    '  行 [' +
                    focus.start +
                    ', ' +
                    focus.end +
                    ')  ' +
                    (focus.cancelled !== undefined ? '中止' : focus.failed !== undefined ? '失敗' : '完了')
                : '開始') +
                '  ·  稼働率 ' +
                util +
                '  ·  ' +
                comparison +
                ' ' +
                (job.error || (!rows.length ? '記録なし' : ends.length + model.dropped < rows.length ? '未完了の区間あり' : ''));
    };
    function refresh() {
        clearTimeout(timer);
        if (disposed)
            return;
        if (follow) {
            model = timeline(job.metrics);
            index = model.ends.length;
        }
        if (playing) {
            index = Math.min(index + 1, model.ends.length);
            if (index === model.ends.length)
                playing = false;
        }
        paint();
        if (playing || (follow && job.state === 'running'))
            timer = setTimeout(refresh, playing ? 300 : 100);
    }
    refresh();
    return close;
}
