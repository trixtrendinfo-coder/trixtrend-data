import test from 'node:test';
import assert from 'node:assert/strict';
import { GitHubStore } from './github-store.mjs';
import { reportWeekFor, runWeeklyReport } from './weekly-telegram.mjs';

const week = { from: '2026-11-16', through: '2026-11-21' };
const stateFile = 'telegram-weeks/2026-11-16.json';

function fixture(publish = true) {
  const files = new Map();
  const calls = { collect: 0, render: 0, send: 0 };
  let version = 0;
  const store = {
    async read(name) { return files.get(name); },
    async writeChecked(name, value, _, expectedSha) {
      assert.equal(name, stateFile);
      if (files.get(name)?.sha !== expectedSha) throw new Error('Concurrent update');
      const sha = String(++version);
      files.set(name, { value, sha });
      return sha;
    }
  };
  return { files, calls, options: { week, store, publish,
    async marketContextFor(period) {
      assert.deepEqual(period, week);
      return 'Several market volatility indicators rose over the week.';
    },
    async collectReport(options) {
      calls.collect++;
      assert.equal(options.publish, false);
      assert.deepEqual(options.reportWeek, week);
      return { weeklyReport: { ...week, performancePercent: 2.60310224, closedTrades: 10,
        commentary: { wins: 7, losses: 3, midweekReturnPercent: -0.6,
          worstReturnPercent: -0.9, bestReturnPercent: 2.60310224 } } };
    },
    async render({ period, performance, closedTrades }) {
      calls.render++;
      assert.match(period, /16.*21 Nov 2026/);
      assert.equal(performance, '+2.60%');
      assert.equal(closedTrades, 10);
      return Buffer.from('test photo');
    },
    async send({ chatId, caption }) {
      calls.send++;
      assert.equal(chatId, '@TrixTrendAlgoMonitor');
      assert.match(caption, /Weekly return \+2\.60%\nClosed trades 10/);
      assert.match(caption, /a very good week for the strategy, which recovered from -0\.60% at midweek to finish at \+2\.60%/);
      assert.match(caption, /7 finished in profit and 3 at a loss\. Several market volatility indicators rose/);
      assert.equal(files.get(stateFile).value.status, 'pending');
      return { messageId: 87 };
    }
  } };
}

test('scheduled reports use the Vilnius Sunday and cover only its completed report week', () => {
  const now = new Date('2026-11-22T08:30:00Z');
  assert.deepEqual(reportWeekFor({ scheduled: true, now }), week);
  assert.equal(reportWeekFor({ scheduled: true, now, firstWeek: '2026-11-23' }), null);
  assert.equal(reportWeekFor({ scheduled: true, now: new Date('2026-11-22T22:01:00Z') }), null);
  assert.deepEqual(reportWeekFor({ now: new Date('2026-11-22T22:01:00Z') }), week);
  assert.deepEqual(reportWeekFor({ scheduled: true, now: new Date('2027-03-28T07:30:00Z') }),
    { from: '2027-03-22', through: '2027-03-27' });
  assert.deepEqual(reportWeekFor({ now, weekOf: '2026-11-09' }), { from: '2026-11-09', through: '2026-11-14' });
  assert.throws(() => reportWeekFor({ now, weekOf: '2026-11-17' }), /Monday/);
  assert.throws(() => reportWeekFor({ now, weekOf: '2026-11-23' }), /completed/);
});

test('preview generates the exact card and caption without claiming a week or sending', async () => {
  const f = fixture(false);
  const result = await runWeeklyReport(f.options);
  assert.equal(result.status, 'preview');
  assert.deepEqual(result.weeklyReport, { ...week, performancePercent: 2.60310224, closedTrades: 10 });
  assert.match(result.caption, /https:\/\/www\.trixtrend\.com\/quant-gold/);
  assert.equal(f.files.size, 0);
  assert.deepEqual(f.calls, { collect: 1, render: 1, send: 0 });
});

test('every caption comments on the result when market context is unavailable', async () => {
  const scenarios = [
    [1.51, 10, 'It was a very good week for the strategy, which finished the week at +1.51%.'],
    [1.504, 10, 'The strategy finished the week at +1.50%.'],
    [1.5, 10, 'The strategy finished the week at +1.50%.'],
    [1.08, 8, 'The strategy finished the week at +1.08%.'],
    [-2.5, 10, 'It was a difficult week for the strategy, which finished the week at -2.50%.'],
    [-0.001, 10, 'The strategy finished the week broadly flat.'],
    [0, 0, 'No trades closed this week.']
  ];
  for (const [performancePercent, closedTrades, expectedComment] of scenarios) {
    const { options } = fixture(false);
    const result = await runWeeklyReport({ ...options,
      async collectReport() { return { weeklyReport: { ...week, performancePercent, closedTrades } }; },
      async render() { return Buffer.from('test photo'); },
      async marketContextFor() { return null; }
    });
    assert.equal(result.caption.split('\n\n')[2], expectedComment);
  }
});

test('captions distinguish weekly paths even when return and trade count match', async () => {
  const scenarios = [
    [1.08, { wins: 4, losses: 4, midweekReturnPercent: -0.56, worstReturnPercent: -1.64, bestReturnPercent: 1.89 },
      'The strategy recovered from -0.56% at midweek to finish at +1.08%. Of the trades closed, 4 finished in profit and 4 at a loss.'],
    [1.08, { wins: 5, losses: 2, midweekReturnPercent: 0.76, worstReturnPercent: 0, bestReturnPercent: 1.74 },
      'The strategy finished at +1.08% after reaching +1.74% earlier in the week. Of the trades closed, 5 finished in profit and 2 at a loss.'],
    [-0.72, { wins: 4, losses: 4, midweekReturnPercent: 0.32, worstReturnPercent: -0.86, bestReturnPercent: 0.57 },
      'It was a difficult week for the strategy, which gave back its midweek gain of +0.32% and finished at -0.72%. Of the trades closed, 4 finished in profit and 4 at a loss.'],
    [-0.72, { wins: 2, losses: 6, midweekReturnPercent: -1.23, worstReturnPercent: -1.54, bestReturnPercent: 0 },
      'It was a difficult week for the strategy, which recovered from an intraweek low of -1.54% to finish at -0.72%. Of the trades closed, 2 finished in profit and 6 at a loss.']
  ];
  for (const [performancePercent, commentary, expectedComment] of scenarios) {
    const { options } = fixture(false);
    const result = await runWeeklyReport({ ...options,
      async collectReport() { return { weeklyReport: { ...week, performancePercent, closedTrades: 8, commentary } }; },
      async render() { return Buffer.from('test photo'); },
      async marketContextFor() { return null; }
    });
    assert.equal(result.caption.split('\n\n')[2], expectedComment);
  }
});

test('atomic weekly claim prevents both concurrent and subsequent duplicate posts', async () => {
  const f = fixture();
  const attempts = await Promise.allSettled([runWeeklyReport(f.options), runWeeklyReport(f.options)]);
  assert.equal(attempts.filter(entry => entry.status === 'fulfilled').length, 1);
  assert.equal(f.calls.send, 1);
  assert.deepEqual(f.files.get(stateFile).value, { ...week, status: 'sent', messageId: 87 });
  assert.deepEqual(await runWeeklyReport(f.options), { status: 'already sent', messageId: 87 });
  assert.equal(f.calls.send, 1);
});

test('confirmed rejection permits a retry; unconfirmed delivery stays pending', async () => {
  const rejected = fixture();
  await assert.rejects(runWeeklyReport({ ...rejected.options,
    send: async () => { throw Object.assign(new Error('Rejected'), { deliveryState: 'rejected' }); }
  }), /Rejected/);
  assert.equal(rejected.files.get(stateFile).value.status, 'failed');
  assert.equal((await runWeeklyReport(rejected.options)).status, 'sent');

  const unknown = fixture();
  await assert.rejects(runWeeklyReport({ ...unknown.options, send: async () => { throw new Error('Timed out'); } }), /unconfirmed/);
  assert.equal(unknown.files.get(stateFile).value.status, 'pending');
  await assert.rejects(runWeeklyReport(unknown.options), /pending/);
  assert.equal(unknown.calls.send, 0);
});

test('inconsistent collection and render failure never claim a week', async () => {
  const f = fixture();
  await assert.rejects(runWeeklyReport({ ...f.options,
    collectReport: async () => ({ weeklyReport: { ...week, through: '2026-11-20', performancePercent: 1, closedTrades: 2 } })
  }), /did not verify/);
  await assert.rejects(runWeeklyReport({ ...f.options, render: async () => { throw new Error('Render failed'); } }), /Render failed/);
  assert.equal(f.files.size, 0);
  assert.equal(f.calls.send, 0);
});

test('GitHub weekly writes send the expected version with no recapture or retries', async () => {
  const calls = [];
  const store = new GitHubStore({ repository: 'test/repo', token: 'fake', fetcher: async (url, request) => {
    calls.push({ url, request });
    return { ok: true, json: async () => ({ content: { sha: 'new-sha' } }) };
  } });
  const pending = { ...week, status: 'pending' };
  assert.equal(await store.writeChecked(stateFile, pending, 'Test'), 'new-sha');
  const creation = JSON.parse(calls[0].request.body);
  assert.equal(calls[0].request.method, 'PUT');
  assert.equal(creation.sha, undefined);
  assert.deepEqual(JSON.parse(Buffer.from(creation.content, 'base64')), pending);
  await store.writeChecked(stateFile, { ...week, status: 'sent', messageId: 87 }, 'Test', 'new-sha');
  assert.equal(JSON.parse(calls[1].request.body).sha, 'new-sha');
  assert.equal(calls.length, 2);
  await assert.rejects(store.writeChecked('telegram-weeks/../secret.json', {}, 'Test'), /not allowed/);
});
