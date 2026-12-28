// P4-45: owner statistics behind m7Charts. The real service, container and screens run together;
// only the HTTP client, the session and the salon list are replaced.
const test = require('node:test');
const assert = require('node:assert/strict');
const ui = require('./support/ui.cjs');
const fixtures = require('./support/m7Fixtures.cjs');

const { loader, deferred, nodes, text, all, pressText, labelled, native, hookRuntime, session, base, tick } = ui;
const { ids, stats, errors } = fixtures;

const SALONS = [{ _id: ids.branch, name: 'Gulshan Cuts' }, { _id: ids.otherBranch, name: 'Clifton Studio' }];
const OWNER = { _id: ids.owner, roles: ['SALON_OWNER'] };
const copy = value => structuredClone(value);

// Renders function components in place and keeps their state between renders.
function deepView(Root, props, mount) {
  const hosts = new Map();
  const seen = new Set();
  const draw = (node, path) => {
    if (Array.isArray(node)) return node.map((child, i) => draw(child, `${path}.${child?.props?.key ?? i}`));
    if (!node || typeof node !== 'object') return node;
    if (typeof node.type === 'function') {
      const key = `${path}/${node.type.name}`;
      seen.add(key);
      if (!hosts.has(key)) { const own = {}; hosts.set(key, { own, view: mount(node.type, own) }); }
      const host = hosts.get(key);
      Object.keys(host.own).forEach(name => delete host.own[name]);
      Object.assign(host.own, node.props);
      return draw(host.view.render(), key);
    }
    if (node.type === 'Modal' && !node.props.visible) return null;
    return { ...node, props: { ...node.props, children: draw(node.props?.children, `${path}/${String(node.type)}`) } };
  };
  return {
    render() {
      seen.clear();
      const tree = draw({ type: Root, props }, '');
      for (const [key, host] of hosts) if (!seen.has(key)) { host.view.unmount(); hosts.delete(key); }
      return tree;
    },
    unmount() { hosts.forEach(host => host.view.unmount()); hosts.clear(); },
  };
}

function app({ flag = true, user = OWNER, salons = SALONS, branchId = ids.branch, width = 360, fontScale = 1 } = {}) {
  const { store, sign } = session({ token: 'tokA', isAuthenticated: true, user });
  const { react, mount } = hookRuntime();
  const calls = [];
  const salon = { salons, branchId, loading: false, error: '', reloads: 0,
    select(id) { salon.branchId = id; }, load: async () => { salon.reloads++; } };
  const load = loader({ ...base, react,
    'react-native': { ...native, useWindowDimensions: () => ({ width, height: 720, fontScale }) },
    'utils/featureFlags': { supports: name => flag && name === 'm7Charts' },
    'store/useAuthStore': { __esModule: true, default: store },
    'hooks/useReviewPage': { useReviewSalon: () => salon },
    'services/api': { __esModule: true, default: { get: (url, config) => {
      const call = { url, config, ...deferred() };
      calls.push(call);
      return call.promise;
    } } } });
  const view = deepView(load('screens/Owner/Hub/OwnerAnalyticsContainer').default, { navigation: { goBack() {} } }, mount);
  const h = { calls, sign, salon, load, view,
    tree: async () => { let tree; for (let i = 0; i < 6; i++) { tree = view.render(); await tick(); } return tree; },
    words: async () => text(await h.tree()),
    reply: async (body, call = calls.at(-1)) => { call.resolve({ data: copy(body) }); return h.tree(); },
    fail: async (error, call = calls.at(-1)) => { call.reject(error); return h.tree(); },
    period: async label => { pressText(await h.tree(), label).props.onPress(); return h.tree(); },
    refresh: async () => { refreshOf(await h.tree()).onRefresh(); return h.tree(); },
    close: () => view.unmount() };
  return h;
}

const refreshOf = tree => nodes(tree).map(n => n.props?.refreshControl).find(Boolean)?.props;
const charts = tree => nodes(tree).filter(n => /^Bar chart/.test(n.props?.accessibilityLabel || ''));
const valueRows = tree => nodes(tree).filter(n => n.props?.testID === 'trend-row').map(text);
const openValues = async h => { pressText(await h.tree(), 'Show all values').props.onPress(); return h.tree(); };
const loaded = async (body, options) => {
  const h = app(options);
  await h.tree();
  const tree = await h.reply(body);
  return { h, tree, words: text(tree) };
};
const change = (body, edit) => { const next = copy(body); edit(next.data); return next; };
const silent = words => { assert.doesNotMatch(words, /PKR|Rs\.|No completed visits/); };

// ---------- request ----------
test('one signed-in request supplies both charts', async () => {
  const { h, tree } = await loaded(stats());
  assert.equal(h.calls.length, 1);
  assert.equal(h.calls[0].url, '/api/owner/statistics');
  assert.deepEqual(h.calls[0].config, { headers: { Authorization: 'Bearer tokA' }, params: { branchId: ids.branch, period: 'week' } });
  assert.equal(charts(tree).length, 2);
  h.close();
});

test('changing the period asks once for that period and updates figures and charts together', async () => {
  const { h } = await loaded(stats());
  let tree = await h.period('Year');
  assert.deepEqual(h.calls.map(c => c.config.params.period), ['week', 'year']);
  silent(text(tree));
  tree = await h.reply(change(stats({ period: 'year' }), d => {
    d.revenueTrend[0] = { label: 'Jan', revenue: 800, appointments: 1 };
    d.summary.totalRevenue = 4000; d.summary.completedAppointments = 4; d.summary.totalAppointments = 5;
  }));
  assert.match(text(tree), /PKR 4,000/);
  assert.match(text(tree), /Last 12 months/);
  assert.equal(charts(tree).length, 2);
  h.close();
});

// ---------- acceptance scenario and buckets ----------
test('rc3 acceptance: 5 appointments, 3 completed visits, PKR 3,200, and nothing charted for tomorrow', async () => {
  const { h, tree, words } = await loaded(stats({ period: 'week', tomorrowPending: true }));
  assert.match(words, /Completed booking value \(PKR\)/);
  assert.match(words, /PKR 3,200/);
  assert.match(words, /Total appointments.*? 5\b/);
  assert.match(words, /Completed visits 3\b/);
  assert.doesNotMatch(words, /revenue|earning|cash collected/i);
  assert.match(words, /not cash received/i);
  assert.match(words, /1 PM 1 appointment\b/);
  assert.match(charts(tree)[0].props.accessibilityLabel, /Highest: Tue, PKR 2,300/);
  assert.match(charts(tree)[1].props.accessibilityLabel, /Highest: Tue, 2 visits/);
  assert.deepEqual(valueRows(await openValues(h)), ['Wed PKR 0 0', 'Thu PKR 0 0', 'Fri PKR 0 0', 'Sat PKR 0 0', 'Sun PKR 0 0',
    'Mon PKR 900 1', 'Tue PKR 2,300 2']);
  h.close();
});

for (const [period, label, count] of [['week', null, 7], ['month', 'Month', 4], ['year', 'Year', 12]]) {
  test(`${period}: ${count} buckets in the order the server sent`, async () => {
    const h = app();
    await h.tree();
    if (label) await h.period(label);
    await h.reply(stats({ period }));
    const rows = valueRows(await openValues(h));
    assert.equal(rows.length, count);
    assert.deepEqual(rows.map(row => row.split(' PKR')[0]), stats({ period }).data.revenueTrend.map(row => row.label));
    h.close();
  });

  test(`${period}: any other number of buckets is not charted`, async () => {
    const h = app();
    await h.tree();
    if (label) await h.period(label);
    const tree = await h.reply(change(stats({ period }), d => { d.revenueTrend.shift(); }));
    assert.equal(charts(tree).length, 0);
    assert.match(text(tree), /Charts are unavailable/);
    h.close();
  });
}

test('twelve months that start mid-year keep the server order', async () => {
  const h = app();
  await h.tree();
  await h.period('Year');
  const labels = ['Aug', 'Sep', 'Oct', 'Nov', 'Dec', 'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul'];
  await h.reply(change(stats({ period: 'year' }), d => { d.revenueTrend.forEach((row, i) => { row.label = labels[i]; }); }));
  assert.deepEqual(valueRows(await openValues(h)).map(row => row.slice(0, 3)), labels);
  h.close();
});

test('each chart has its own scale, and visit counts never get fractional ticks', async () => {
  const { h, tree } = await loaded(stats());
  const ticks = chart => nodes(chart).filter(n => n.props?.testID === 'tick').map(text);
  assert.deepEqual(ticks(charts(tree)[0]), ['3,000', '2,000', '1,000', '0']);
  assert.deepEqual(ticks(charts(tree)[1]), ['2', '1', '0']);
  h.close();
});

test('stepping or tapping a bar reads its exact value in both charts', async () => {
  const { h, tree } = await loaded(stats());
  labelled(tree, /^Previous day/).props.onPress();
  let words = await h.words();
  assert.match(words, /Mon PKR 900/);
  assert.match(words, /Mon 1 visit\b/);
  nodes(charts(await h.tree())[1]).filter(n => n.type === 'Pressable')[0].props.onPress();
  words = await h.words();
  assert.match(words, /Wed PKR 0/);
  assert.match(words, /Wed 0 visits/);
  h.close();
});

// ---------- zero, missing and malformed ----------
test('a real zero period shows zeros and says there were no completed visits', async () => {
  const { h, tree, words } = await loaded(stats({ empty: true }));
  assert.match(words, /PKR 0\b/);
  assert.match(words, /Completed visits 0\b/);
  assert.match(words, /No completed visits in the last 7 days/);
  assert.equal(charts(tree).length, 0);
  assert.match(words, /No ratings yet/);
  h.close();
});

test('visits that were fully discounted still chart the visits', async () => {
  const { h, tree, words } = await loaded(change(stats(), d => {
    d.revenueTrend.forEach(row => { row.revenue = 0; }); d.summary.totalRevenue = 0;
  }));
  assert.equal(charts(tree).length, 2);
  assert.match(words, /Completed visits 3\b/);
  h.close();
});

const BAD_TRENDS = {
  'missing trend': d => { delete d.revenueTrend; },
  'trend is not a list': d => { d.revenueTrend = {}; },
  'null row': d => { d.revenueTrend[2] = null; },
  'missing label': d => { delete d.revenueTrend[2].label; },
  'blank label': d => { d.revenueTrend[2].label = ' '; },
  'missing amount': d => { delete d.revenueTrend[2].revenue; },
  'null amount': d => { d.revenueTrend[2].revenue = null; },
  'text amount': d => { d.revenueTrend[6].revenue = '2300'; },
  'negative amount': d => { d.revenueTrend[2].revenue = -1; },
  'not-a-number amount': d => { d.revenueTrend[2].revenue = NaN; },
  'infinite amount': d => { d.revenueTrend[2].revenue = Infinity; },
  'missing count': d => { delete d.revenueTrend[2].appointments; },
  'fractional count': d => { d.revenueTrend[2].appointments = 0.5; },
  'negative count': d => { d.revenueTrend[2].appointments = -1; },
  'text count': d => { d.revenueTrend[6].appointments = '2'; },
};
for (const [name, edit] of Object.entries(BAD_TRENDS)) {
  test(`unreadable chart rows are never drawn as zero: ${name}`, async () => {
    const { h, tree, words } = await loaded(change(stats(), edit));
    assert.equal(charts(tree).length, 0);
    assert.match(words, /Charts are unavailable/);
    assert.doesNotMatch(words, /No completed visits/);
    assert.match(words, /Test Barber/, 'other valid sections stay');
    pressText(tree, 'Try again').props.onPress();
    await h.tree();
    assert.equal(h.calls.length, 2);
    h.close();
  });
}

const BAD_REPLIES = {
  'success is false': body => { body.success = false; },
  'no data': body => { delete body.data; },
  'data is a list': body => { body.data = []; },
  'another salon': body => { body.data.branchId = ids.otherBranch; },
  'an empty salon id': body => { body.data.branchId = null; },
  'another period': body => { body.data.period = 'month'; },
  'no period': body => { delete body.data.period; },
  'no summary': body => { delete body.data.summary; },
  'summary amount missing': body => { delete body.data.summary.totalRevenue; },
  'summary amount negative': body => { body.data.summary.totalRevenue = -5; },
  'summary count as text': body => { body.data.summary.completedAppointments = '3'; },
  'more completed than appointments': body => { body.data.summary.totalAppointments = 1; },
};
for (const [name, edit] of Object.entries(BAD_REPLIES)) {
  test(`a reply that cannot be trusted is an error with a retry: ${name}`, async () => {
    const body = copy(stats());
    edit(body);
    const { h, tree, words } = await loaded(body);
    silent(words);
    assert.equal(charts(tree).length, 0);
    assert.match(words, /Couldn't load analytics/);
    pressText(tree, 'Try again').props.onPress();
    await h.tree();
    assert.match(text(await h.reply(stats())), /PKR 3,200/);
    h.close();
  });
}

test('an older server that sends no branchId is still accepted', async () => {
  const { h, tree, words } = await loaded(stats({ legacy: true }));
  assert.match(words, /PKR 3,200/);
  assert.equal(charts(tree).length, 2);
  h.close();
});

test('an unreadable list or rating is named as such, and the charts stay', async () => {
  const { h, tree, words } = await loaded(change(stats(), d => { delete d.peakHours; d.topBarbers = [{ name: 'X' }]; d.rating = { average: 9, count: 1 }; }));
  assert.equal(charts(tree).length, 2);
  assert.match(words, /Peak hours could not be read/);
  assert.match(words, /Barber performance could not be read/);
  assert.match(words, /Average rating .*Unavailable/);
  h.close();
});

// ---------- contradictory totals ----------
test('the 365-day against 12-month server fault hides the contradictory figures and keeps the rest', async () => {
  const h = app();
  await h.tree();
  await h.period('Year');
  const tree = await h.reply(stats({ period: 'year', yearGap: true }));
  const words = text(tree);
  assert.equal(charts(tree).length, 0);
  assert.match(words, /do not match/);
  assert.doesNotMatch(words, /4,400|PKR 3,200 /);
  assert.match(words, /Total appointments.*? 5\b/);
  assert.match(words, /4 PM/);
  assert.ok(pressText(tree, 'Try again'));
  h.close();
});

test('a visit count that disagrees with the chart is not shown either', async () => {
  const { h, tree } = await loaded(change(stats(), d => { d.summary.completedAppointments = 2; }));
  assert.equal(charts(tree).length, 0);
  assert.match(text(tree), /do not match/);
  h.close();
});

test('a booking value that disagrees with the chart by one rupee is not shown', async () => {
  const { h, tree } = await loaded(change(stats(), d => { d.summary.totalRevenue = 3201; }));
  assert.equal(charts(tree).length, 0);
  assert.match(text(tree), /do not match/);
  assert.doesNotMatch(text(tree), /3,201/);
  h.close();
});

// Whole paisa on both sides, so the answer never depends on how large the amounts are.
const issueFor = (amounts, total) => {
  const read = loader({})('utils/ownerAnalytics').readSalonStatistics;
  const body = change(stats(), d => {
    d.revenueTrend.forEach((row, i) => { row.revenue = amounts[i] ?? 0; });
    d.summary.totalRevenue = total;
  });
  return read(body, { branchId: ids.branch, period: 'week' }).chartIssue;
};

test('one paisa apart is a mismatch at every size, in both directions', () => {
  for (const amount of [0, 0.29, 1.1, 100, 1000, 3200, 99999.99, 1234567, 98765432.1]) {
    const more = Math.round(amount * 100 + 1) / 100;
    assert.equal(issueFor([amount], more), 'MISMATCH', `chart ${amount}, total ${more}`);
    assert.equal(issueFor([more], amount), 'MISMATCH', `chart ${more}, total ${amount}`);
    assert.equal(issueFor([amount], amount), '', `both ${amount}`);
  }
});

test('decimal amounts with the same paisa total agree', () => {
  assert.equal(issueFor([0.1, 0.2], 0.3), '');
  assert.equal(issueFor([1.1, 2.2], 3.3), '');
  assert.equal(issueFor([0.1, 0.1, 0.1, 0.1, 0.1, 0.1, 0.1], 0.7), '');
  assert.equal(issueFor([899.99, 1500.01, 800], 3200), '');
  assert.equal(issueFor([0.1, 0.2], 0.31), 'MISMATCH');
  assert.equal(issueFor([0.1, 0.2], 0.29), 'MISMATCH');
});

test('decimal amounts that add up to the paisa are not a mismatch', async () => {
  const { h, tree, words } = await loaded(change(stats(), d => {
    d.revenueTrend[4].revenue = 0.1; d.revenueTrend[5].revenue = 0.2; d.revenueTrend[6].revenue = 0.3; d.summary.totalRevenue = 0.6;
  }));
  assert.equal(charts(tree).length, 2);
  assert.match(words, /PKR 0\.60/);
  h.close();
});

// ---------- overlapping requests ----------
test('a slow answer for the previous salon is never shown under the new one', async () => {
  const h = app();
  await h.tree();
  h.salon.select(ids.otherBranch);
  await h.tree();
  assert.deepEqual(h.calls.map(c => c.config.params.branchId), [ids.branch, ids.otherBranch]);
  let words = text(await h.reply(stats({ tomorrowPending: true }), h.calls[0]));
  silent(words);
  words = text(await h.reply(stats({ branchId: ids.otherBranch, empty: true }), h.calls[1]));
  assert.match(words, /Clifton Studio/);
  assert.match(words, /PKR 0\b/);
  h.close();
});

test('leaving a loaded salon clears its figures at once', async () => {
  const { h } = await loaded(stats());
  h.salon.select(ids.otherBranch);
  silent(text(h.view.render()));
  h.close();
});

test('rapid period changes show only the last one, whatever order answers arrive in', async () => {
  const h = app();
  await h.tree();
  await h.period('Month');
  await h.period('Year');
  await h.reply(stats({ period: 'year' }), h.calls[2]);
  await h.reply(stats({ period: 'month', empty: true }), h.calls[1]);
  const words = text(await h.fail(errors.server, h.calls[0]));
  assert.match(words, /Last 12 months/);
  assert.match(words, /PKR 3,200/);
  h.close();
});

test('pull to refresh keeps the figures while it reads, and only the newest refresh counts', async () => {
  const { h } = await loaded(stats());
  await h.refresh();
  let tree = await h.refresh();
  assert.equal(h.calls.length, 3);
  assert.equal(refreshOf(tree).refreshing, true);
  assert.match(text(tree), /PKR 3,200/);
  tree = await h.reply(stats({ empty: true }), h.calls[2]);
  assert.match(text(tree), /PKR 0\b/);
  tree = await h.reply(stats(), h.calls[1]);
  assert.match(text(tree), /PKR 0\b/);
  assert.equal(refreshOf(tree).refreshing, false);
  h.close();
});

test('a refresh that fails says so beside the figures already shown', async () => {
  const { h } = await loaded(stats());
  await h.refresh();
  const words = text(await h.fail(errors.network));
  assert.match(words, /Not refreshed/);
  assert.match(words, /PKR 3,200/);
  h.close();
});

test('a refresh that is refused removes the figures', async () => {
  const { h } = await loaded(stats());
  await h.refresh();
  silent(text(await h.fail(errors.statsForbidden)));
  h.close();
});

// ---------- account ----------
test('another account never sees the previous owner\'s figures, loaded or late', async () => {
  const { h } = await loaded(stats());
  h.sign({ token: 'tokB', user: { _id: ids.otherAccount, roles: ['SALON_OWNER'] } });
  silent(text(h.view.render()));
  await h.tree();
  assert.equal(h.calls.at(-1).config.headers.Authorization, 'Bearer tokB');
  h.close();
  const late = app();
  await late.tree();
  late.sign({ token: 'tokB', user: { _id: ids.otherAccount, roles: ['SALON_OWNER'] } });
  silent(text(await late.reply(stats(), late.calls[0])));
  late.close();
});

test('signing out during a request drops its answer and asks for nothing more', async () => {
  const h = app();
  await h.tree();
  h.sign({ token: null, user: null, isAuthenticated: false });
  silent(text(await h.reply(stats())));
  assert.equal(h.calls.length, 1);
  h.close();
});

test('losing the owner role removes the figures and drops a late answer', async () => {
  const { h } = await loaded(stats());
  await h.refresh();
  h.sign({ user: { ...OWNER, roles: ['CUSTOMER'] } });
  const words = text(await h.reply(stats()));
  silent(words);
  assert.match(words, /owner access/i);
  assert.equal(h.calls.length, 2);
  h.close();
});

test('a new token for the same account keeps the work in progress', async () => {
  const h = app();
  await h.tree();
  h.sign({ token: 'tokA2' });
  assert.match(text(await h.reply(stats())), /PKR 3,200/);
  assert.equal(h.calls.length, 1);
  await h.refresh();
  assert.equal(h.calls[1].config.headers.Authorization, 'Bearer tokA2');
  h.close();
});

test('an answer after leaving the screen changes nothing', async () => {
  const h = app();
  await h.tree();
  h.close();
  h.calls[0].resolve({ data: copy(stats()) });
  await tick();
  assert.equal(h.calls.length, 1);
});

// ---------- failures ----------
for (const [name, error] of [['forbidden', errors.statsForbidden], ['not approved', errors.middlewareNotApproved], ['not found', errors.statsBranchNotFound]]) {
  test(`${name}: figures go, another salon can be chosen, and access can be checked again`, async () => {
    const h = app();
    await h.tree();
    let tree = await h.fail(error);
    silent(text(tree));
    pressText(tree, 'Check again').props.onPress();
    tree = await h.tree();
    assert.equal(h.salon.reloads, 1, 'the salon list is read again');
    assert.equal(h.calls.length, 2, 'then the statistics once');
    tree = await h.fail(error);
    pressText(tree, 'Choose another salon').props.onPress();
    tree = await h.tree();
    labelled(tree, /Clifton Studio/).props.onPress();
    await h.tree();
    assert.equal(h.calls.at(-1).config.params.branchId, ids.otherBranch);
    h.close();
  });
}

test('with one salon a refusal does not offer a choice that does not exist', async () => {
  const h = app({ salons: [SALONS[0]] });
  await h.tree();
  const tree = await h.fail(errors.statsForbidden);
  assert.equal(pressText(tree, 'Choose another salon'), undefined);
  assert.ok(pressText(tree, 'Check again'));
  h.close();
});

test('with several salons and none chosen the owner is asked, and the first is not used', async () => {
  const h = app({ branchId: '' });
  const tree = await h.tree();
  assert.equal(h.calls.length, 0);
  pressText(tree, 'Choose a salon').props.onPress();
  labelled(await h.tree(), /Gulshan Cuts/).props.onPress();
  await h.tree();
  assert.equal(h.calls[0].config.params.branchId, ids.branch);
  h.close();
});

for (const [name, error, pattern] of [
  ['offline', errors.network, /connection/i],
  ['timeout', { isAxiosError: true, code: 'ECONNABORTED', message: 'timeout of 10000ms exceeded' }, /too long/i],
  ['server error', errors.server, /server/i],
  ['session refused', errors.unauthenticated, /sign in/i],
]) {
  test(`${name}: a clear message, no figures, and a retry that works`, async () => {
    const h = app();
    await h.tree();
    const tree = await h.fail(error);
    assert.match(text(tree), pattern);
    assert.doesNotMatch(text(tree), /10000ms|Network Error|status code/);
    silent(text(tree));
    pressText(tree, 'Try again').props.onPress();
    await h.tree();
    assert.match(text(await h.reply(stats())), /PKR 3,200/);
    h.close();
  });
}

// ---------- layout ----------
test('large amounts and long names are written in full', async () => {
  const name = 'The Very Long Named Gentlemen Grooming Lounge and Spa, Gulshan-e-Iqbal Block 13';
  const { h, tree, words } = await loaded(change(stats(), d => {
    d.revenueTrend[5].revenue = 12345678; d.revenueTrend[6].revenue = 0; d.summary.totalRevenue = 12345678;
  }), { salons: [{ _id: ids.branch, name }, SALONS[1]], width: 320, fontScale: 2 });
  assert.match(words, /PKR 12,345,678/);
  assert.ok(words.includes(name));
  const cut = all(tree, 'Text').filter(n => n.props.numberOfLines && !['tick', 'bucket'].includes(n.props.testID)).map(text);
  assert.deepEqual(cut, [], 'nothing outside the axes is cut short');
  h.close();
});

test('month labels are thinned on a narrow screen, never dropped from the values', async () => {
  const shown = async (width, fontScale) => {
    const h = app({ width, fontScale });
    await h.tree();
    await h.period('Year');
    const tree = await h.reply(stats({ period: 'year' }));
    const labels = nodes(charts(tree)[0]).filter(n => n.props?.testID === 'bucket').map(text);
    const rows = valueRows(await openValues(h)).length;
    h.close();
    return { labels, rows };
  };
  const wide = await shown(412, 1);
  const narrow = await shown(320, 2);
  assert.equal(wide.labels.length, 12);
  assert.ok(narrow.labels.length < 12 && narrow.labels.at(-1) === 'Dec');
  assert.equal(narrow.rows, 12);
});

test('controls are at least 44 high and say what they do', async () => {
  const { h, tree } = await loaded(stats());
  const flat = style => Object.assign({}, ...[style].flat(9).filter(Boolean));
  const inPlot = new Set(charts(tree).flatMap(nodes));
  for (const control of nodes(tree).filter(n => n.type === 'Pressable' && !inPlot.has(n))) {
    const value = control.props.style;
    const style = flat(typeof value === 'function' ? value({ pressed: false }) : value);
    const slop = (control.props.hitSlop || 0) * 2;
    assert.ok(Math.max(style.minHeight || 0, style.height || 0) + slop >= 44, text(control) || control.props.accessibilityLabel);
    assert.ok(control.props.accessibilityRole);
  }
  assert.equal(pressText(tree, 'Week').props.accessibilityState.selected, true);
  h.close();
});

// ---------- flag ----------
test('flag off: the existing screen, one request and no new wording', async () => {
  const { h, tree, words } = await loaded(stats(), { flag: false });
  assert.match(words, /Total Revenue/);
  assert.match(words, /Rs\. 3,200/);
  assert.match(words, /Revenue trend/);
  assert.match(words, /Test Barber/);
  assert.doesNotMatch(words, /Completed booking value|Show all values/);
  assert.equal(charts(tree).length, 0);
  assert.equal(refreshOf(tree), undefined);
  assert.equal(h.calls.length, 1);
  h.close();
});

test('flag off: a reply is passed through unchecked, as before', async () => {
  const { h, words } = await loaded(stats({ period: 'year', yearGap: true }), { flag: false });
  assert.match(words, /Rs\. 4,400/);
  h.close();
});

test('m7Charts is off by default and joins the features already listed', () => {
  const before = process.env.EXPO_PUBLIC_M5_FEATURES;
  const read = value => { process.env.EXPO_PUBLIC_M5_FEATURES = value; return loader()('utils/featureFlags').supports; };
  try {
    assert.equal(read('')('m7Charts'), false);
    assert.equal(read('salonOnboarding,redemption')('m7Charts'), false);
    const on = read('salonOnboarding,m7Charts');
    assert.equal(on('m7Charts') && on('salonOnboarding'), true);
  } finally {
    if (before === undefined) delete process.env.EXPO_PUBLIC_M5_FEATURES; else process.env.EXPO_PUBLIC_M5_FEATURES = before;
  }
});

// ---------- barber statistics share the service and are not part of this ----------
test('barber statistics are returned untouched with the flag on or off', async () => {
  for (const flag of [false, true]) {
    const h = app({ flag });
    const service = h.load('services/statisticsService').default;
    const body = { success: true, data: { period: 'year', summary: { totalRevenue: 1 }, revenueTrend: [] } };
    const own = service.getBarberStatistics('t', 'year');
    h.calls.at(-1).resolve({ data: body });
    assert.equal(await own, body.data);
    const staff = service.getOwnerBarberStatistics('t', ids.barber, ids.branch, 'year');
    h.calls.at(-1).resolve({ data: body });
    assert.equal(await staff, body.data);
    assert.deepEqual(h.calls.map(c => c.url), ['/api/barber/statistics', `/api/owner/barbers/${ids.barber}/statistics`]);
  }
});
