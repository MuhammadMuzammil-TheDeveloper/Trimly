// Behaviour checks for owner salon registration. Run from the frontend folder:
//   node --test tests/salonOnboarding.test.cjs
// Real source files run against a synthetic server double; nothing touches a network.
// These are mock-backed checks. They are NOT a live integration pass.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const babel = require('@babel/core');

const SRC = path.join(__dirname, '..', 'src');

function loader(mocks = {}) {
  const cache = new Map();
  const load = file => {
    if (cache.has(file)) return cache.get(file).exports;
    const { code } = babel.transformSync(fs.readFileSync(file, 'utf8'), {
      babelrc: false, configFile: false, filename: file,
      plugins: [
        [require.resolve('@babel/plugin-transform-react-jsx'), { runtime: 'classic' }],
        require.resolve('@babel/plugin-transform-modules-commonjs'),
      ],
    });
    const module = { exports: {} };
    cache.set(file, module);
    const need = spec => {
      if (spec in mocks) return mocks[spec];
      if (!spec.startsWith('.')) return require(spec);
      const target = path.join(path.dirname(file), spec) + '.js';
      const key = path.relative(SRC, target).split(path.sep).join('/').replace(/\.js$/, '');
      return key in mocks ? mocks[key] : load(target);
    };
    new Function('require', 'module', 'exports', code)(need, module, module.exports);
    return module.exports;
  };
  return name => load(path.join(SRC, name + '.js'));
}

const tick = () => new Promise(resolve => setImmediate(resolve));
const OWNER = 'o'.repeat(24);
const APP = 'a'.repeat(24);
const BRANCH = 'b'.repeat(24);
const httpError = (status, message, code, extra = {}) => Object.assign(new Error(message),
  { response: { status, data: { success: false, message, error: { code, message, ...extra } } } });
const lost = () => Object.assign(new Error('timeout of 10000ms exceeded'), { isAxiosError: true });

// ---------- auth double with subscribers ----------
function authDouble(user = { _id: OWNER }) {
  let state = { token: 't', user };
  const listeners = new Set();
  const store = { getState: () => state,
    subscribe: fn => { listeners.add(fn); return () => listeners.delete(fn); },
    switchTo: next => { const old = state; state = next; listeners.forEach(fn => fn(state, old)); } };
  return { __esModule: true, default: store };
}

// ---------- server double ----------
const KARACHI = { type: 'Point', coordinates: [67.0901, 24.9231] };
// A complete, submittable application as the server would hold it.
const READY = { address: 'Shop 8, Example Plaza', area: 'Gulshan-e-Iqbal', city: 'Karachi', location: KARACHI, hasStorefrontPhoto: true };
const HOURS = [{ dayOfWeek: 'MONDAY', openTime: '10:00', closeTime: '20:00', isClosed: false }, { dayOfWeek: 'SUNDAY', isClosed: true }];

// A backend-shaped double (SALON_REGISTRATION_BACKEND_GUIDE.md): the application id is the branch
// id; GET detail returns photos[] and a masked ownerCnic; the list returns summaries only; photo
// uploads reply { photo, application }; a creation key is accepted but NOT echoed on records.
const A24 = n => String(n).padStart(24, 'a');
const FIELD_RULES = { name: v => typeof v === 'string' && v.trim().length >= 3 && v.trim().length <= 100,
  address: v => typeof v === 'string' && v.trim().length >= 5 && v.trim().length <= 300,
  area: v => typeof v === 'string' && v.trim().length >= 2 && v.trim().length <= 100,
  city: v => typeof v === 'string' && v.trim().length >= 2 && v.trim().length <= 100,
  businessPhone: v => v === null || v === '' || /^0\d{10}$/.test(v),
  salonType: v => v === null || ['MEN', 'WOMEN', 'UNISEX'].includes(v),
  description: v => typeof v === 'string' && v.length <= 1000,
  amenities: v => Array.isArray(v) && v.length <= 20 && new Set(v).size === v.length && v.every(x => typeof x === 'string' && x.trim().length >= 1 && x.length <= 40),
  location: v => v === null || (v?.type === 'Point' && Array.isArray(v.coordinates) && v.coordinates.length === 2 && v.coordinates.every(Number.isFinite)),
  openingHours: v => Array.isArray(v) && v.length <= 7 && new Set(v.map(d => d.dayOfWeek)).size === v.length
    && v.every(d => d.isClosed || (d.openTime && d.closeTime && d.openTime < d.closeTime)),
  policy: () => true };

function salonServer() {
  const server = { calls: [], apps: new Map(), keys: new Map(), next: 1, fail: null, hold: null, assets: 1 };
  const error = (status, code, message, details) => httpError(status, message || code, code, details ? { details } : {});
  const photoView = ph => ({ assetId: ph.assetId, purpose: ph.purpose, isPrivate: ph.isPrivate, ...(ph.isPrivate ? {} : { url: 'https://cdn.example/' + ph.assetId + '.jpg' }) });
  const missing = a => {
    const list = [];
    ['name', 'address', 'area', 'city'].forEach(k => { if (!a[k]) list.push(k); });
    if (!a.location) list.push('location');
    if (!a.photos.some(ph => ph.purpose === 'STOREFRONT')) list.push('storefrontPhoto');
    return list;
  };
  const detail = a => {
    const editable = ['DRAFT', 'REJECTED'].includes(a.approvalStatus);
    const missingFields = missing(a);
    return { _id: a.id, branchId: a.id, approvalStatus: a.approvalStatus, revision: a.revision, name: a.name, address: a.address,
      area: a.area, city: a.city, location: a.location, openingHours: a.openingHours, businessPhone: a.businessPhone,
      salonType: a.salonType, description: a.description, amenities: a.amenities, ownerCnic: '*****-*******-1',
      submittedAt: a.submittedAt || null, rejectionReason: a.approvalStatus === 'REJECTED' ? a.rejectionReason : null,
      canEdit: 'canEdit' in a ? a.canEdit : editable, canSubmit: 'canSubmit' in a ? a.canSubmit : editable && missingFields.length === 0,
      missingFields, photos: a.photos.map(photoView) };
  };
  // The real list row: branchId, name, city, area, status and the server's own canEdit/canSubmit; no photos, CNIC or missingFields.
  const summary = a => ({ _id: a.id, branchId: a.id, approvalStatus: a.approvalStatus, revision: a.revision, name: a.name, city: a.city, area: a.area,
    submittedAt: a.submittedAt || null, rejectionReason: a.approvalStatus === 'REJECTED' ? a.rejectionReason : null,
    canEdit: detail(a).canEdit, canSubmit: detail(a).canSubmit,
    ...(server.echoKey && a.requestKey ? { clientRequestKey: a.requestKey } : {}) });
  const view = a => {
    const out = { ...detail(a), ...(server.echoKey && a.requestKey ? { clientRequestKey: a.requestKey } : {}) };
    if (a.omitPermissions) { delete out.canEdit; delete out.canSubmit; }
    return out;
  };
  server.view = view;
  server.add = (extra = {}) => {
    const id = extra.id || A24(server.next++ + 100);
    const { hasStorefrontPhoto, ...rest } = extra;
    const app = { approvalStatus: 'DRAFT', revision: 1, name: 'Studio', address: null, area: null, city: null, location: null,
      openingHours: [], businessPhone: null, salonType: null, description: null, amenities: [], photos: [],
      rejectionReason: null, ...rest, id };
    if (hasStorefrontPhoto) app.photos.push({ assetId: A24(server.assets++ + 900), purpose: 'STOREFRONT', isPrivate: true });
    server.apps.set(id, app);
    return app;
  };
  const guardEditable = a => { if (!['DRAFT', 'REJECTED'].includes(a.approvalStatus)) throw error(409, 'APPLICATION_LOCKED'); };
  const guardRevision = (a, revision) => {
    if (!Number.isInteger(revision)) throw error(400, 'VALIDATION_ERROR', 'revision is required');
    if (revision !== a.revision) throw error(409, 'STALE_REVISION', 'stale', { currentRevision: a.revision });
  };
  server.api = {
    async request({ method, url, headers, params, data }) {
      server.calls.push({ method, url, headers, params, data });
      if (server.hold) await server.hold();
      if (server.fail) { const out = server.fail({ method, url, data, headers }); if (out) throw out; }
      const base = '/api/owner/salon-applications';
      const ok = (payload, status = 200) => ({ status, data: { success: true, data: payload } });
      if (url === base && method === 'GET') return ok({ total: server.apps.size, applications: [...server.apps.values()].map(summary) });
      if (url === base && method === 'POST') {
        const key = headers['Idempotency-Key'];
        if (key !== undefined && !/^[\w.-]{8,100}$/.test(key)) throw error(400, 'VALIDATION_ERROR', 'bad key');
        if (server.keys.has(key)) return ok(view(server.apps.get(server.keys.get(key))));
        const unfinished = [...server.apps.values()].filter(a => ['DRAFT', 'PENDING', 'REJECTED'].includes(a.approvalStatus)).length;
        if (unfinished >= 10) throw error(409, 'TOO_MANY_APPLICATIONS', 'limit');
        for (const k of Object.keys(data)) if (!(k in FIELD_RULES)) throw error(400, 'VALIDATION_ERROR', k + ' is not allowed');
        for (const k of Object.keys(data)) if (!FIELD_RULES[k](data[k])) throw error(400, 'VALIDATION_ERROR', k + ' invalid');
        const app = server.add({ id: undefined, ...data, revision: 1, requestKey: key });
        server.keys.set(key, app.id);
        return ok(view(app), 201);
      }
      const rest = url.slice(base.length + 1).split('/');
      const app = server.apps.get(rest[0]);
      if (!app) throw error(404, 'APPLICATION_NOT_FOUND');
      if (method === 'GET' && rest.length === 1) return ok(view(app));
      if (rest[1] === 'submit') {
        guardEditable(app); guardRevision(app, data.revision);
        const miss = missing(app);
        if (miss.length) throw error(400, 'MISSING_FIELDS', 'missing', { missingFields: miss });
        Object.assign(app, { approvalStatus: 'PENDING', revision: app.revision + 1, submittedAt: '2026-12-18T06:00:00.000Z' });
        return ok(view(app));
      }
      if (rest[1] === 'photos' && method === 'DELETE') {
        guardEditable(app); guardRevision(app, data?.revision);
        const target = app.photos.find(ph => ph.assetId === rest[2]);
        if (!target) throw error(404, 'PHOTO_NOT_FOUND');
        app.photos = app.photos.filter(ph => ph !== target); app.revision += 1;
        return ok(view(app));
      }
      if (method === 'PATCH') {
        guardEditable(app);
        const { revision, ...fields } = data;
        if (!Object.keys(fields).length) throw error(400, 'VALIDATION_ERROR', 'Send at least one field to change');
        for (const k of Object.keys(fields)) if (!(k in FIELD_RULES)) throw error(400, 'VALIDATION_ERROR', k + ' is not allowed');
        guardRevision(app, revision);
        for (const k of Object.keys(fields)) if (!FIELD_RULES[k](fields[k])) throw error(400, 'VALIDATION_ERROR', k + ' invalid');
        Object.assign(app, fields, { revision: app.revision + 1 });
        return ok(view(app));
      }
      throw error(404, 'APPLICATION_NOT_FOUND');
    },
    async post(url, form, config) {
      const fields = Object.fromEntries(form.parts);
      server.calls.push({ method: 'POST', url, form, fields, headers: config.headers, upload: true });
      if (server.hold) await server.hold();
      if (server.fail) { const out = server.fail({ method: 'POST', url, upload: true, fields }); if (out) throw out; }
      const app = server.apps.get(url.split('/')[4]);
      if (!app) throw error(404, 'APPLICATION_NOT_FOUND');
      guardEditable(app); guardRevision(app, Number(fields.revision));
      const type = fields.photo.type;
      if (!['image/jpeg', 'image/png', 'image/webp'].includes(type)) throw error(415, 'UNSUPPORTED_MEDIA_TYPE');
      if (fields.photo.size > 5 * 1024 * 1024) throw error(413, 'FILE_TOO_LARGE');
      const purpose = fields.purpose;
      if (purpose === 'GALLERY' && app.photos.filter(ph => ph.purpose === 'GALLERY').length >= 8) throw error(409, 'GALLERY_FULL');
      const stored = { assetId: A24(server.assets++ + 900), purpose, isPrivate: purpose === 'STOREFRONT' };
      app.photos = purpose === 'GALLERY' ? [...app.photos, stored] : [...app.photos.filter(ph => ph.purpose !== purpose), stored];
      app.revision += 1;
      return { status: 201, data: { success: true, data: { photo: photoView(stored), application: view(app) } } };
    },
    async get(url, config) {
      server.calls.push({ method: 'GET', url, headers: config.headers, content: true });
      if (server.fail) { const out = server.fail({ method: 'GET', url, content: true }); if (out) throw out; }
      return { data: new Uint8Array([137, 80, 78, 71]).buffer, headers: { 'content-type': 'image/png' } };
    },
  };
  return server;
}

// FormData for the node test environment.
global.FormData = class { constructor() { this.parts = []; } append(k, v) { this.parts.push([k, v]); } };

function world(extra = {}) {
  const server = salonServer();
  const auth = authDouble();
  const mocks = { 'services/api': { __esModule: true, default: server.api }, 'store/useAuthStore': auth, ...extra };
  const get = loader(mocks);
  const store = get('store/useSalonApplicationStore').default;
  return { server, auth, store, get, service: get('services/salonApplicationService'), utils: get('utils/salonApplication') };
}
const writes = server => server.calls.filter(c => c.method !== 'GET');
const asset = { uri: 'file:///photo.jpg', mimeType: 'image/jpeg', fileName: 'front.jpg', fileSize: 1000 };

// ======================= flag and navigation =======================
test('flag defaults off and turns on from the comma-separated list', () => {
  const run = value => {
    const before = process.env.EXPO_PUBLIC_M5_FEATURES;
    if (value === undefined) delete process.env.EXPO_PUBLIC_M5_FEATURES; else process.env.EXPO_PUBLIC_M5_FEATURES = value;
    try { return loader()('utils/featureFlags').supports('salonOnboarding'); }
    finally { if (before === undefined) delete process.env.EXPO_PUBLIC_M5_FEATURES; else process.env.EXPO_PUBLIC_M5_FEATURES = before; }
  };
  assert.equal(run(undefined), false);
  assert.equal(run('chatSafety,cancel'), false);
  assert.equal(run('chatSafety, salonOnboarding ,cancel'), true);
});

function supportsForBuild(dev, flags) {
  const previousDev = Object.getOwnPropertyDescriptor(globalThis, '__DEV__');
  const previousFlags = process.env.EXPO_PUBLIC_M5_FEATURES;
  try {
    globalThis.__DEV__ = dev;
    if (flags === undefined) delete process.env.EXPO_PUBLIC_M5_FEATURES;
    else process.env.EXPO_PUBLIC_M5_FEATURES = flags;
    return loader()('utils/featureFlags').supports;
  } finally {
    if (previousDev) Object.defineProperty(globalThis, '__DEV__', previousDev);
    else delete globalThis.__DEV__;
    if (previousFlags === undefined) delete process.env.EXPO_PUBLIC_M5_FEATURES;
    else process.env.EXPO_PUBLIC_M5_FEATURES = previousFlags;
  }
}

test('development enables only salon onboarding by default and preserves explicit flags', () => {
  const dev = supportsForBuild(true);
  assert.equal(dev('salonOnboarding'), true);
  assert.equal(dev('redemption'), false);
  const withFlags = supportsForBuild(true, 'cancel, chatSafety');
  assert.equal(withFlags('salonOnboarding'), true);
  assert.equal(withFlags('chatSafety'), true);
  assert.equal(withFlags('redemption'), false);
});

test('release builds require an explicit salon onboarding flag', () => {
  assert.equal(supportsForBuild(false)('salonOnboarding'), false);
  assert.equal(supportsForBuild(false, 'cancel')('salonOnboarding'), false);
  assert.equal(supportsForBuild(false, 'cancel, salonOnboarding')('salonOnboarding'), true);
});

function navigatorWith(flagOn) {
  const specs = [...fs.readFileSync(path.join(SRC, 'navigation/OwnerTabNavigator.js'), 'utf8')
    .matchAll(/from '(\.\.?\/[^']+)'/g)].map(m => m[1]);
  const mocks = {
    react: require('react'),
    '@react-navigation/bottom-tabs': { createBottomTabNavigator: () => ({ Navigator: 'Tab', Screen: 'TabScreen' }) },
    '@react-navigation/native-stack': { createNativeStackNavigator: () => ({ Navigator: 'Stack', Screen: 'StackScreen' }) },
    'react-native-safe-area-context': { useSafeAreaInsets: () => ({ bottom: 0 }) },
    '@expo/vector-icons': { Ionicons: 'Icon' },
    'utils/featureFlags': { supports: name => flagOn && name === 'salonOnboarding' },
    'constants/Colors': { __esModule: true, default: {} },
  };
  specs.forEach(spec => {
    const key = path.relative(SRC, path.join(SRC, 'navigation', spec)).split(path.sep).join('/');
    if (!(key in mocks)) mocks[key] = { __esModule: true, default: function Stub() {} };
  });
  Object.defineProperty(mocks['screens/Owner/Onboarding/OwnerGate'].default, 'name', { value: 'OwnerGate' });
  return loader(mocks)('navigation/OwnerTabNavigator').default;
}
const treeNames = el => JSON.stringify(el, (k, v) => (typeof v === 'function' ? 'fn:' + v.name : v));

test('flag off keeps the existing owner stack and mounts no onboarding gate', () => {
  const element = navigatorWith(false)();
  assert.equal(element.type.name, 'OwnerStack');
  const names = [];
  const walk = node => { if (!node || typeof node !== 'object') return; if (node.props) { if (node.props.name) names.push(node.props.name); [].concat(node.props.children || []).forEach(walk); } };
  walk(element.type());
  assert.ok(names.includes('OwnerTabs'));
  assert.ok(!names.includes('OwnerApplications'), 'no application screens when the flag is off');
});

test('flag on routes owners through the gate; applications are reachable from the dashboard stack', () => {
  const element = navigatorWith(true)();
  assert.equal(element.type.name, 'OwnerGate');
  const names = [];
  const walk = node => { if (Array.isArray(node)) return node.forEach(walk); if (!node || typeof node !== 'object' || !node.props) return;
    if (node.props.name) names.push(node.props.name); walk(node.props.children); };
  walk(element.props.operating.type());
  walk(element.props.onboarding.type());
  assert.ok(names.includes('OwnerApplications') && names.includes('OwnerApplicationForm'));
  // the registration-only stack cannot reach operations
  const only = [];
  const collect = node => { if (Array.isArray(node)) return node.forEach(collect); if (!node || !node.props) return;
    if (node.props.name) only.push(node.props.name); collect(node.props.children); };
  collect(element.props.onboarding.type());
  assert.deepEqual(only.sort(), ['OwnerApplicationForm', 'OwnerApplications']);
});

// ---- OwnerGate rendered against a tiny hooks runtime ----
function gateWith({ salons, applications, onLoad = () => {}, logout = () => {} }) {
  const slots = [];
  let index = 0;
  const react = { ...require('react'),
    useRef: init => { const i = index++; slots[i] = slots[i] || { current: init }; return slots[i]; },
    useEffect: fn => { if (!slots.__ran) fn(); }, useCallback: fn => fn };
  const owner = () => salons; owner.getState = () => ({ load: onLoad });
  const apps = () => applications; apps.getState = () => ({ load: onLoad });
  const auth = authDouble();
  const authHook = selector => selector(auth.default.getState()); authHook.getState = auth.default.getState;
  const mocks = { react,
    'react-native': { ActivityIndicator: 'Spinner', Pressable: 'Pressable', StyleSheet: { create: x => x }, Text: 'Text', View: 'View' },
    'react-native-safe-area-context': { SafeAreaView: 'Safe' },
    'constants/Colors': { __esModule: true, default: {} },
    'store/useAuthStore': { __esModule: true, default: Object.assign(authHook, { getState: () => ({ ...auth.default.getState(), logout }) }) },
    'store/useOwnerSalonStore': { __esModule: true, default: owner },
    'store/useSalonApplicationStore': { __esModule: true, default: apps } };
  const Gate = loader(mocks)('screens/Owner/Onboarding/OwnerGate').default;
  return {
    render: () => { index = 0; return Gate({ operating: 'OPERATING', onboarding: 'ONBOARDING' }); },
    set: next => { if (next.salons) salons = next.salons; if (next.applications) applications = next.applications; },
  };
}
const S = (over = {}) => ({ salons: [], loaded: false, loading: false, error: '', ...over });
const A = (over = {}) => ({ items: [], loaded: false, loading: false, error: '', ...over });
const text = el => treeNames(el);

test('gate: waiting is a loader, never an empty dashboard or onboarding', () => {
  assert.match(text(gateWith({ salons: S(), applications: A() }).render()), /Spinner/);
  assert.match(text(gateWith({ salons: S({ loaded: true }), applications: A() }).render()), /Spinner/);
});

test('gate: a failed salons list is a retry screen, not "no salons"', () => {
  const out = gateWith({ salons: S({ error: 'boom' }), applications: A({ loaded: true }) }).render();
  assert.match(text(out), /could not load your salons/);
  assert.ok(!/ONBOARDING/.test(text(out)));
});

test('gate: salons known but applications failed with no approved salon is an error', () => {
  const out = gateWith({ salons: S({ loaded: true }), applications: A({ error: 'x' }) }).render();
  assert.match(text(out), /Retry/);
});

test('gate: verified zero salons and zero applications offers registration', () => {
  assert.equal(gateWith({ salons: S({ loaded: true }), applications: A({ loaded: true }) }).render(), 'ONBOARDING');
});

test('gate: an approved salon keeps the dashboard even when applications fail to load', () => {
  assert.equal(gateWith({ salons: S({ loaded: true, salons: [{ _id: BRANCH, approvalStatus: 'APPROVED' }] }), applications: A({ error: 'x' }) }).render(), 'OPERATING');
});

test('gate: once operating, a transient failed refresh does not lock the owner out', () => {
  const gate = gateWith({ salons: S({ loaded: true, salons: [{ _id: BRANCH, approvalStatus: 'APPROVED' }] }), applications: A({ loaded: true }) });
  assert.equal(gate.render(), 'OPERATING');
  gate.set({ salons: S({ error: 'offline', errorKind: 'transient' }) });
  assert.equal(gate.render(), 'OPERATING');
});

// ======================= utils =======================
test('map pin keeps [longitude, latitude] for Karachi and rejects bad numbers', () => {
  const { utils } = world();
  const point = utils.pointFromMapEvent({ nativeEvent: { lngLat: [67.0901, 24.9231] } });
  assert.deepEqual(point.coordinates, [67.0901, 24.9231]);
  assert.equal(utils.pinText(point), '24.92310, 67.09010'); // shown as latitude, longitude
  assert.notDeepEqual(utils.toPoint(24.9231, 67.0901).coordinates, point.coordinates); // reversal is detectable
  for (const bad of [[NaN, 1], [181, 0], [0, 91], ['', 5], [null, null], ['x', 1]]) assert.equal(utils.toPoint(...bad), null);
  assert.equal(utils.pointOf({ type: 'Point', coordinates: [67] }), null);
});

test('set hours need a closing time after opening; unset days are simply not sent', () => {
  const { utils } = world();
  const base = { ...utils.emptyValues(), name: 'Studio', salonType: 'UNISEX', city: 'Karachi', area: 'Clifton', address: 'Shop 8, Plaza', location: KARACHI };
  const all = fn => Object.fromEntries(utils.DAYS.map(day => [day, fn(day)]));
  assert.equal(utils.validate(base, { hasPhoto: true }).hours, undefined);
  assert.match(utils.validate({ ...base, hours: all(() => ({ isClosed: false, openTime: '20:00', closeTime: '10:00' })) }, { hasPhoto: true }).hours, /after opening/);
  assert.match(utils.validate({ ...base, hours: all(() => ({ isClosed: false, openTime: '', closeTime: '' })) }, { hasPhoto: true }).hours, /after opening/);
  const good = all(day => (day === 'SUNDAY' ? { isClosed: true } : { isClosed: false, openTime: '10:00', closeTime: '20:00' }));
  assert.deepEqual(utils.validate({ ...base, hours: good }, { hasPhoto: true }), {});
  const list = utils.hoursToList(good);
  assert.deepEqual(list.find(d => d.dayOfWeek === 'SUNDAY'), { dayOfWeek: 'SUNDAY', isClosed: true });
  assert.equal(list.length, 7);
  assert.equal(utils.hoursToList({ MONDAY: { isClosed: false, openTime: '9:00', closeTime: '17:00' } })[0].openTime, '09:00');
});

test('validation: name length, phone digits (leading zero kept), photo; type is optional', () => {
  const { utils } = world();
  const errors = utils.validate({ ...utils.emptyValues(), name: 'ab', businessPhone: '3001234567' });
  assert.ok(errors.name && errors.businessPhone && errors.location && errors.photo);
  assert.equal(errors.salonType, undefined);
  assert.equal(utils.validate({ ...utils.emptyValues(), businessPhone: '03001234567' }).businessPhone, undefined);
  const body = utils.payloadOf({ ...utils.emptyValues(), name: ' Studio ', businessPhone: '03001234567' });
  assert.equal(body.businessPhone, '03001234567');
  assert.equal(typeof body.businessPhone, 'string');
  assert.equal(body.name, 'Studio');
});

test('requests carry only allow-listed fields and an incomplete draft is allowed', () => {
  const { utils } = world();
  const dirty = { ...utils.emptyValues(), name: 'Studio', cnic: '42101-1234567-8', ownerId: 'x', approvalStatus: 'APPROVED', branchId: 'b' };
  assert.deepEqual(Object.keys(utils.payloadOf(dirty)).sort(), ['name']);
  assert.deepEqual(utils.payloadOf(utils.emptyValues()), {});
  assert.deepEqual(utils.changedKeys({ ...dirty, area: 'DHA' }, dirty), ['area']);
});

test('photos: type and size are checked before any upload', () => {
  const { utils } = world();
  assert.equal(utils.photoProblem(asset), '');
  assert.match(utils.photoProblem({ ...asset, mimeType: 'image/gif' }), /JPEG/);
  assert.match(utils.photoProblem({ ...asset, fileSize: 9 * 1024 * 1024 }), /too large/);
  assert.match(utils.photoProblem(null), /No photo/);
});

test('status actions: pending is read-only, rejected edits, approved opens', () => {
  const { utils } = world();
  assert.deepEqual([utils.nextAction({ status: 'DRAFT' }).kind, utils.nextAction({ status: 'PENDING' }).kind,
    utils.nextAction({ status: 'REJECTED' }).kind, utils.nextAction({ status: 'APPROVED' }).kind,
    utils.nextAction({ status: 'UNKNOWN' }).kind], ['continue', 'refresh', 'continue', 'open', 'retry']);
  assert.equal(utils.nextAction({ status: 'REJECTED' }).label, 'Edit & resubmit');
});

// ======================= service mapping =======================
test('an application id and its branch id stay separate; photos come from the photos array by purpose', () => {
  const { service } = world();
  const app = service.normalizeApplication({ _id: APP, branchId: BRANCH, approvalStatus: 'approved', revision: 4, rejectionReason: '  ',
    ownerCnic: '*****-*******-8',
    photos: [{ assetId: A24(5), purpose: 'GALLERY', isPrivate: false, url: 'https://cdn.example/g.jpg' },
      { assetId: A24(6), purpose: 'STOREFRONT', isPrivate: true }, { assetId: A24(7), purpose: 'COVER', isPrivate: false }] });
  assert.equal(app.id, APP);
  assert.equal(app.branchId, BRANCH);
  assert.equal(app.status, 'APPROVED');
  assert.equal(app.hasStorefront, true);
  assert.equal(app.storefrontAssetId, A24(6));
  assert.equal(app.photos.cover.assetId, A24(7));
  assert.equal(app.photos.gallery.length, 1);
  assert.equal(app.cnicMasked, '*****-*******-8');
  assert.equal(app.rejectionReason, '');
  assert.equal(service.normalizeApplication({ _id: APP, approvalStatus: 'WEIRD' }).status, 'UNKNOWN');
  assert.throws(() => service.normalizeApplication({}), /Unexpected response/);
});

test('list: the full owner list needs no paging; a malformed list is an error, not an empty list', async () => {
  const w = world();
  w.server.add({ id: APP, ...READY });
  w.server.add({ approvalStatus: 'PENDING' });
  const rows = await w.service.default.list('t');
  assert.equal(rows.length, 2);
  assert.equal(w.server.calls[0].params, undefined);          // no page/limit sent
  assert.equal(rows[0].detail, false);                         // a summary: photos and CNIC unknown
  assert.equal(rows[0].photos, null);
  w.server.api.request = async () => ({ data: { success: true, data: { total: 0 } } });
  await assert.rejects(w.service.default.list('t'), /Unexpected response/);
});

test('errors are classified for the screens', () => {
  const { service } = world();
  assert.equal(service.classify(lost()), 'NETWORK');
  assert.equal(service.classify(httpError(409, 'x', 'STALE_REVISION')), 'STALE');
  assert.equal(service.classify(httpError(409, 'x', 'CONFLICT')), 'CONFLICT');
  assert.deepEqual(['APPLICATION_LOCKED', 'INVALID_STATE', 'GALLERY_FULL', 'TOO_MANY_APPLICATIONS'].map(c => service.classify(httpError(409, 'x', c))), ['LOCKED', 'INVALID_STATE', 'GALLERY_FULL', 'TOO_MANY']);
  assert.equal(service.classify(httpError(403, 'x', 'BRANCH_NOT_APPROVED')), 'BRANCH_NOT_APPROVED');
  assert.equal(service.classify(httpError(503, 'x', 'MEDIA_NOT_CONFIGURED')), 'STORAGE');
  assert.deepEqual(service.missingOf(httpError(400, 'x', 'MISSING_FIELDS', { details: { missingFields: ['location', 'storefrontPhoto'] } })), ['location', 'storefrontPhoto']);
  assert.equal(service.classify(httpError(403, 'x', 'PHONE_NOT_VERIFIED')), 'PHONE');
  assert.equal(service.classify(httpError(413, 'x')), 'TOO_LARGE');
  assert.equal(service.classify(httpError(415, 'x')), 'UNSUPPORTED');
  assert.equal(service.classify(httpError(404, 'x')), 'MISSING');
  assert.deepEqual(service.fieldErrorsOf(httpError(400, 'x', 'VALIDATION', { fields: [{ field: 'name', message: 'Too short' }] })), { name: 'Too short' });
});

// ======================= store flows =======================
test('loading the list never creates a draft', async () => {
  const w = world();
  await w.store.getState().load();
  assert.equal(writes(w.server).length, 0);
});

test('begin creates one draft with an idempotency key; fields stay allow-listed', async () => {
  const w = world();
  const app = await w.store.getState().begin({ name: 'Studio' });
  assert.equal(w.store.getState().current.id, app.id);
  const post = writes(w.server)[0];
  assert.ok(post.headers['Idempotency-Key']);
  assert.deepEqual(Object.keys(post.data), ['name']);
  assert.equal(w.server.apps.size, 1);
});

test('a timed-out creation is adopted from the list only if the server echoes our key', async () => {
  const w = world();
  w.server.echoKey = true;
  w.server.fail = ({ method, headers }) => { if (method === 'POST') { w.server.fail = null; w.server.add({ name: 'Studio', requestKey: headers['Idempotency-Key'] }); return lost(); } return null; };
  const app = await w.store.getState().begin({ name: 'Studio' });
  assert.equal(w.server.apps.size, 1);
  assert.equal(w.store.getState().current.id, app.id);
  assert.equal(writes(w.server).length, 1);
});

test('the backend does not echo the key: a lost reply stays uncertain until the same key is replayed', async () => {
  const w = world();
  let key;
  const real = w.server.api.request;
  w.server.api.request = async args => { const out = await real(args); if (args.method === 'POST') { key = args.headers['Idempotency-Key']; throw lost(); } return out; };
  await assert.rejects(w.store.getState().begin({ name: 'Studio' }, { formId: 'f1' }), e => e.unconfirmed === true);
  assert.equal(w.store.getState().current, null);              // the lone new draft is not guessed at
  assert.equal(w.server.apps.size, 1);                          // the server did create it
  w.server.api.request = real;
  const app = await w.store.getState().begin({ name: 'Studio' }, { formId: 'f1' });   // deliberate retry, same body and key
  assert.equal(w.server.apps.size, 1);                          // 200 replay, no duplicate
  assert.equal(writes(w.server).at(-1).headers['Idempotency-Key'], key);
  assert.equal(w.store.getState().current.id, app.id);
  assert.match(key, /^[\w.-]{8,100}$/);
});

test('an unresolved timeout keeps the same key so a retry cannot duplicate', async () => {
  const w = world();
  w.server.fail = ({ method }) => (method === 'POST' ? lost() : null);
  await assert.rejects(w.store.getState().begin({ name: 'Studio' }, { formId: 'f1' }), e => e.unconfirmed === true);
  const first = writes(w.server)[0].headers['Idempotency-Key'];
  w.server.fail = null;
  await w.store.getState().begin({ name: 'Studio' }, { formId: 'f1' });
  const posts = writes(w.server);
  assert.equal(posts[posts.length - 1].headers['Idempotency-Key'], first);
  assert.equal(w.server.apps.size, 1);
});

test('rapid taps create one draft', async () => {
  const w = world();
  await Promise.all([w.store.getState().begin({ name: 'Studio' }), w.store.getState().begin({ name: 'Studio' })]);
  assert.equal(w.server.apps.size, 1);
  assert.equal(writes(w.server).length, 1);
});

test('partial saves send the saved revision and only the changed fields', async () => {
  const w = world();
  w.server.add({ id: APP, revision: 2 });
  await w.store.getState().open(APP);
  await w.store.getState().save({ location: KARACHI, openingHours: HOURS });
  const patch = writes(w.server)[0];
  assert.equal(patch.method, 'PATCH');
  assert.equal(patch.data.revision, 2);
  assert.deepEqual(Object.keys(patch.data).sort(), ['location', 'openingHours', 'revision']);
  assert.deepEqual(patch.data.location.coordinates, [67.0901, 24.9231]);
  assert.equal(w.store.getState().current.revision, 3);
});

test('overlapping saves run one after another, each on the newest revision', async () => {
  const w = world();
  w.server.add({ id: APP, revision: 1 });
  await w.store.getState().open(APP);
  await Promise.all([w.store.getState().save({ name: 'One' }), w.store.getState().save({ area: 'Two' })]);
  const patches = writes(w.server).map(c => c.data.revision);
  assert.deepEqual(patches, [1, 2]);
  assert.equal(w.server.apps.get(APP).revision, 3);
});

test('a stale revision surfaces the server copy and never overwrites it', async () => {
  const w = world();
  w.server.add({ id: APP, revision: 1, name: 'Mine' });
  await w.store.getState().open(APP);
  w.server.apps.get(APP).revision = 5;
  w.server.apps.get(APP).name = 'Elsewhere';
  await assert.rejects(w.store.getState().save({ name: 'Stale edit' }), e => w.service.classify(e) === 'STALE');
  assert.equal(w.server.apps.get(APP).name, 'Elsewhere');
  assert.equal(w.store.getState().conflict.name, 'Elsewhere');
  w.store.getState().resolveConflict(true);
  assert.equal(w.store.getState().current.revision, 5);
  await w.store.getState().save({ name: 'Stale edit' });
  assert.equal(w.server.apps.get(APP).name, 'Stale edit');
});

test('a save answered for another application is not accepted', async () => {
  const w = world();
  w.server.add({ id: APP });
  await w.store.getState().open(APP);
  const real = w.server.api.request;
  w.server.api.request = async args => { const out = await real(args); if (args.method === 'PATCH') out.data.data._id = 'z'.repeat(24); return out; };
  await assert.rejects(w.store.getState().save({ name: 'Xavier' }), /different application/);
});

test('submit goes out once for a double tap and succeeds only for the same application, PENDING', async () => {
  const w = world();
  w.server.add({ id: APP, revision: 3, ...READY });
  await w.store.getState().open(APP);
  const [a, b] = await Promise.all([w.store.getState().submit(), w.store.getState().submit()]);
  assert.equal(a.status, 'PENDING');
  assert.equal(a, b);
  assert.equal(writes(w.server).filter(c => c.url.endsWith('/submit')).length, 1);
  assert.equal(w.store.getState().current.status, 'PENDING');
  assert.equal(w.store.getState().current.canEdit, false);
});

test('a submit answer for a different state or id is not shown as success', async () => {
  const w = world();
  w.server.add({ id: APP, revision: 1, ...READY });
  await w.store.getState().open(APP);
  const real = w.server.api.request;
  // the server answers 'saved as draft' and holds no pending submission
  w.server.api.request = async args => args.url.endsWith('/submit')
    ? { data: { success: true, data: { _id: APP, approvalStatus: 'DRAFT', revision: 1 } } } : real(args);
  await assert.rejects(w.store.getState().submit(), e => e.unconfirmed === true);
  assert.notEqual(w.store.getState().current.status, 'PENDING');
});

test('a submit that times out is confirmed by reading the application', async () => {
  const w = world();
  w.server.add({ id: APP, revision: 1, ...READY });
  await w.store.getState().open(APP);
  const real = w.server.api.request;
  w.server.api.request = async args => {
    const out = await real(args);
    if (args.url.endsWith('/submit')) throw lost();   // the server did act; the reply was lost
    return out;
  };
  const app = await w.store.getState().submit();
  assert.equal(app.status, 'PENDING');
  assert.equal(writes(w.server).filter(c => c.url.endsWith('/submit')).length, 1);
});

test('resubmitting a rejected application reuses the same id', async () => {
  const w = world();
  w.server.add({ id: APP, approvalStatus: 'REJECTED', revision: 6, rejectionReason: 'Photo is blurry', ...READY });
  const opened = await w.store.getState().open(APP);
  assert.equal(opened.rejectionReason, 'Photo is blurry');
  const result = await w.store.getState().submit();
  assert.equal(result.id, APP);
  assert.equal(w.server.apps.size, 1);
});

test('upload sends a real multipart file; the server copy decides it worked', async () => {
  const w = world();
  w.server.add({ id: APP, revision: 2 });
  await w.store.getState().open(APP);
  const app = await w.store.getState().upload(asset, 'STOREFRONT');
  const call = w.server.calls.find(c => c.upload);
  const fields = Object.fromEntries(call.form.parts);
  assert.equal(fields.purpose, 'STOREFRONT');
  assert.equal(fields.revision, '2');
  assert.equal(fields.photo.uri, asset.uri);
  assert.equal(fields.photo.type, 'image/jpeg');
  assert.match(call.headers['Content-Type'], /multipart/);
  assert.equal(app.hasStorefront, true);
});

test('a failed replacement keeps the saved photo and can be retried', async () => {
  const w = world();
  w.server.add({ id: APP, revision: 2, hasStorefrontPhoto: true });
  await w.store.getState().open(APP);
  w.server.fail = ({ upload }) => (upload ? httpError(415, 'bad type') : null);
  await assert.rejects(w.store.getState().upload(asset));
  assert.equal(w.store.getState().current.hasStorefront, true);
  assert.equal(w.store.getState().busy, '');
  w.server.fail = null;
  await w.store.getState().upload(asset);
  assert.equal(w.store.getState().current.hasStorefront, true);
});

test('signing out or switching account mid-request drops the late result', async () => {
  const w = world();
  w.server.add({ id: APP });
  await w.store.getState().open(APP);
  let release;
  w.server.hold = () => new Promise(resolve => { release = resolve; });
  const pending = w.store.getState().save({ name: 'Later' }).catch(() => {});
  await tick();
  w.auth.default.switchTo({ token: 't2', user: { _id: 'q'.repeat(24) } });
  w.server.hold = null; release();
  await pending;
  assert.equal(w.store.getState().current, null);
  assert.deepEqual(w.store.getState().items, []);
});

test('a slow detail read for an old application cannot replace a newer one', async () => {
  const w = world();
  w.server.add({ id: APP, name: 'Old' });
  const other = w.server.add({ name: 'New' });
  let release;
  const real = w.server.api.request;
  w.server.api.request = async args => { if (args.url.endsWith('/' + APP)) await new Promise(r => { release = r; }); return real(args); };
  const slow = w.store.getState().open(APP);
  await tick();
  await w.store.getState().open(other.id);
  release();
  await assert.rejects(slow, e => e.stale === true);   // the superseded read returns nothing usable
  assert.equal(w.store.getState().current.id, other.id);
});

test('actual outbound bodies exclude CNIC, owner, branch and approval fields', async () => {
  const w = world();
  const dirty = { name: 'Studio', cnic: '42101-1234567-8', ownerId: 'x', branchId: 'b', approvalStatus: 'APPROVED',
    status: 'APPROVED', reviewedBy: 'admin', location: KARACHI };
  await w.store.getState().begin(dirty);
  await w.store.getState().save({ ...dirty, area: 'DHA' });
  await w.store.getState().upload(asset, 'STOREFRONT').catch(() => {});
  await w.store.getState().submit().catch(() => {});
  const bodies = writes(w.server).filter(c => c.data).map(c => c.data);
  assert.ok(bodies.length >= 2);
  for (const body of bodies) {
    for (const key of ['cnic', 'ownerId', 'branchId', 'approvalStatus', 'status', 'reviewedBy']) assert.ok(!(key in body), key + ' leaked');
  }
  assert.ok(!JSON.stringify(bodies).includes('42101'));
  assert.ok(!JSON.stringify(writes(w.server).filter(c => c.form).map(c => c.form.parts)).includes('42101'));
});

// ======================= operating requests never use application ids =======================
test('only approved operating salons can be selected; application and branch-less ids are ignored', async () => {
  const auth = authDouble();
  const get = loader({ 'store/useAuthStore': auth,
    'services/statisticsService': { __esModule: true, default: { getOwnerSalons: async () => [{ _id: BRANCH, name: 'Approved' }] } } });
  const salons = get('store/useOwnerSalonStore').default;
  await salons.getState().load();
  salons.getState().select(APP); // a pending application id
  assert.equal(get('store/useOwnerSalonStore').activeSalonId(salons.getState()), BRANCH);
  assert.equal(salons.getState().selectedId, '');
});

test('changing account clears applications', async () => {
  const w = world();
  w.server.add({ id: APP });
  await w.store.getState().load();
  assert.equal(w.store.getState().items.length, 1);
  w.auth.default.switchTo({ token: 't2', user: { _id: 'q'.repeat(24) } });
  assert.equal(w.store.getState().items.length, 0);
  assert.equal(w.store.getState().loaded, false);
});

// ======================= review: five reproduction cases =======================
test('review: a lone PENDING branch cannot open the dashboard or be selected', async () => {
  const prev = process.env.EXPO_PUBLIC_M5_FEATURES;
  process.env.EXPO_PUBLIC_M5_FEATURES = 'salonOnboarding';
  try {
    const get = loader({ 'store/useAuthStore': authDouble(),
      'services/statisticsService': { __esModule: true, default: {
        getOwnerSalons: async () => [{ _id: BRANCH, approvalStatus: 'PENDING' }]
      } } });
    const mod = get('store/useOwnerSalonStore');
    await mod.default.getState().load();
    const state = mod.default.getState();
    assert.equal(mod.activeSalonId(state), '');
    assert.notEqual(get('utils/salonApplication').ownerAccess(state, A({ loaded: true })), 'operating');
  } finally {
    if (prev === undefined) delete process.env.EXPO_PUBLIC_M5_FEATURES;
    else process.env.EXPO_PUBLIC_M5_FEATURES = prev;
  }
});

test('review: successful removal of the last approved branch ends dashboard access', () => {
  const g = gateWith({ salons: S({ loaded: true, salons: [{ _id: BRANCH, approvalStatus: 'APPROVED' }] }),
    applications: A({ loaded: true }) });
  assert.equal(g.render(), 'OPERATING');
  g.set({ salons: S({ loaded: true, salons: [] }) });
  assert.equal(g.render(), 'ONBOARDING');
});

test('review: an edit queued for A never writes to B', async () => {
  const w = world();
  w.server.add({ id: APP });
  const other = w.server.add({ name: 'Second salon' });
  await w.store.getState().open(APP);
  const original = w.server.api.request;
  let release;
  const pause = new Promise(resolve => { release = resolve; });
  w.server.api.request = async args => {
    if (args.method === 'PATCH' && args.data.name === 'first') await pause;
    return original(args);
  };
  const first = w.store.getState().save({ name: 'first' });
  await tick();
  const second = w.store.getState().save({ name: 'intended for A' });
  const settled = Promise.allSettled([first, second]);
  try { await w.store.getState().open(other.id); } finally { release(); }
  await settled;
  assert.equal(other.name, 'Second salon');
  assert.equal(writes(w.server).some(c => c.url.endsWith('/' + other.id)), false);
});

test('review: wrong application in both submit and follow-up GET cannot confirm success', async () => {
  const w = world();
  w.server.add({ id: APP, canSubmit: true });
  await w.store.getState().open(APP);
  const wrong = 'c'.repeat(24);
  w.server.api.request = async () => ({ data: { success: true, data: {
    _id: wrong, approvalStatus: 'PENDING', revision: 5
  } } });
  await assert.rejects(w.store.getState().submit());
  assert.notEqual(w.store.getState().current?.id, wrong);
});

test('review: a lost create response cannot be resolved by an unrelated new draft', async () => {
  const w = world();
  w.server.fail = ({ method }) => {
    if (method !== 'POST') return null;
    w.server.fail = null;
    w.server.add({ name: 'Other location from a second device' });
    return lost();
  };
  await assert.rejects(w.store.getState().begin({ name: 'My location' }), e => e.unconfirmed === true);
  assert.equal(w.store.getState().current, null);
  assert.equal(writes(w.server).length, 1);
});

// ======================= review follow-up =======================
const flagOn = async fn => {
  const prev = process.env.EXPO_PUBLIC_M5_FEATURES;
  process.env.EXPO_PUBLIC_M5_FEATURES = 'salonOnboarding';
  try { return await fn(); } finally { if (prev === undefined) delete process.env.EXPO_PUBLIC_M5_FEATURES; else process.env.EXPO_PUBLIC_M5_FEATURES = prev; }
};
const salonStore = rows => {
  const get = loader({ 'store/useAuthStore': authDouble(),
    'services/statisticsService': { __esModule: true, default: { getOwnerSalons: async () => (typeof rows === 'function' ? rows() : rows) } } });
  return { mod: get('store/useOwnerSalonStore'), get };
};
const row = (id, status, extra = {}) => ({ _id: id, name: 'S' + id[0], approvalStatus: status, ...extra });
const B2 = 'd'.repeat(24);

test('operating store: only explicitly approved, undeleted rows are usable when the flag is on', () => flagOn(async () => {
  const { mod } = salonStore([row(BRANCH, 'APPROVED'), row('e'.repeat(24), 'PENDING'), row('f'.repeat(24), 'DRAFT'),
    row('g'.repeat(24), 'REJECTED'), row('h'.repeat(24), 'APPROVED', { isDeleted: true }), { _id: 'i'.repeat(24) },
    row('j'.repeat(24), 'SOMETHING'), { approvalStatus: 'APPROVED' }]);
  await mod.default.getState().load();
  assert.deepEqual(mod.default.getState().salons.map(s => s._id), [BRANCH]);
  assert.equal(mod.activeSalonId(mod.default.getState()), BRANCH);
  assert.equal(await mod.requireSalon(), BRANCH);
}));

test('operating store: pending only means requireSalon refuses and nothing is selectable', () => flagOn(async () => {
  const { mod } = salonStore([row(BRANCH, 'PENDING')]);
  await assert.rejects(mod.requireSalon(), /No salon is registered/);
  mod.default.getState().select(BRANCH);
  assert.equal(mod.default.getState().selectedId, '');
}));

test('operating store: two approved salons still need an explicit choice among approved ones only', () => flagOn(async () => {
  const { mod } = salonStore([row(BRANCH, 'APPROVED'), row(B2, 'APPROVED'), row('e'.repeat(24), 'PENDING')]);
  await mod.default.getState().load();
  assert.equal(mod.activeSalonId(mod.default.getState()), '');
  mod.default.getState().select('e'.repeat(24));
  assert.equal(mod.default.getState().selectedId, '');
  mod.default.getState().select(B2);
  assert.equal(mod.activeSalonId(mod.default.getState()), B2);
}));

test('operating store: a malformed list is an error, not zero salons', () => flagOn(async () => {
  const { mod } = salonStore({ salons: 'nope' });
  await mod.default.getState().load();
  assert.equal(mod.default.getState().loaded, false);
  assert.ok(mod.default.getState().error);
}));

test('operating store: a removed approval clears a now-invalid selection', () => flagOn(async () => {
  let rows = [row(BRANCH, 'APPROVED'), row(B2, 'APPROVED')];
  const { mod } = salonStore(() => rows);
  await mod.default.getState().load();
  mod.default.getState().select(B2);
  rows = [row(BRANCH, 'APPROVED'), row(B2, 'REJECTED')];
  await mod.default.getState().load();
  assert.equal(mod.default.getState().selectedId, '');
  assert.deepEqual(mod.default.getState().salons.map(s => s._id), [BRANCH]);
}));

test('operating store: flag off keeps the legacy behaviour (status-less rows still work)', async () => {
  const { mod } = salonStore([{ _id: BRANCH, name: 'Legacy' }]);
  await mod.default.getState().load();
  assert.equal(mod.activeSalonId(mod.default.getState()), BRANCH);
});

test('statistics salon list: a missing list is an error only when the flag is on', async () => {
  const api = { get: async () => ({ data: { success: true, data: {} } }) };
  const off = loader({ 'services/api': { __esModule: true, default: api } })('services/statisticsService').default;
  assert.deepEqual(await off.getOwnerSalons('t'), []);
  await flagOn(async () => {
    const on = loader({ 'services/api': { __esModule: true, default: api } })('services/statisticsService').default;
    await assert.rejects(on.getOwnerSalons('t'), /Unexpected response/);
  });
});

test('gate: a confirmed empty list ends access even after a transient failure earlier', () => {
  const gate = gateWith({ salons: S({ loaded: true, salons: [{ _id: BRANCH, approvalStatus: 'APPROVED' }] }), applications: A({ loaded: true }) });
  assert.equal(gate.render(), 'OPERATING');
  gate.set({ salons: S({ error: 'offline', errorKind: 'transient' }) });
  assert.equal(gate.render(), 'OPERATING');
  gate.set({ salons: S({ loaded: true, salons: [] }) });
  assert.equal(gate.render(), 'ONBOARDING');
});

test('gate: an explicit denial removes access', () => {
  const gate = gateWith({ salons: S({ loaded: true, salons: [{ _id: BRANCH, approvalStatus: 'APPROVED' }] }), applications: A({ loaded: true }) });
  assert.equal(gate.render(), 'OPERATING');
  gate.set({ salons: S({ error: 'forbidden', errorKind: 'denied' }) });
  assert.match(text(gate.render()), /Retry/);
});

test('gate: a failed refresh never unmounts onboarding (a dirty draft survives returning from the camera)', () => {
  const gate = gateWith({ salons: S({ loaded: true }), applications: A({ loaded: true }) });
  assert.equal(gate.render(), 'ONBOARDING');
  gate.set({ salons: S({ error: 'offline', errorKind: 'transient' }), applications: A({ error: 'offline' }) });
  assert.equal(gate.render(), 'ONBOARDING');
  gate.set({ salons: S({ loaded: true }), applications: A({ error: 'offline' }) });
  assert.equal(gate.render(), 'ONBOARDING');
});

test('gate: a pending-only list is onboarding, with retry and sign-out reachable on error', () => {
  const pendingOnly = gateWith({ salons: S({ loaded: true, salons: [{ _id: BRANCH, approvalStatus: 'PENDING' }] }), applications: A({ loaded: true }) });
  assert.equal(pendingOnly.render(), 'ONBOARDING');
  const err = text(gateWith({ salons: S({ error: 'x' }), applications: A() }).render());
  assert.match(err, /Retry/);
  assert.match(err, /Sign out/);
});

// ---- queued actions ----
test('a write queued behind another is dropped when the account changes first', async () => {
  const w = world();
  w.server.add({ id: APP });
  await w.store.getState().open(APP);
  let release;
  const real = w.server.api.request;
  w.server.api.request = async args => { if (args.method === 'PATCH' && args.data.name === 'first') await new Promise(r => { release = r; }); return real(args); };
  const first = w.store.getState().save({ name: 'first' }).catch(() => {});
  await tick();
  const second = w.store.getState().save({ area: 'queued' });
  w.auth.default.switchTo({ token: 't2', user: { _id: 'q'.repeat(24) } });
  release();
  await first;
  await assert.rejects(second, e => e.stale === true);
  assert.equal(writes(w.server).filter(c => c.data?.area).length, 0);
});

test('a queued submit and upload for A are dropped after the screen moves to B', async () => {
  const w = world();
  w.server.add({ id: APP });
  const other = w.server.add({ name: 'B' });
  await w.store.getState().open(APP);
  let release;
  const real = w.server.api.request;
  w.server.api.request = async args => { if (args.method === 'PATCH') await new Promise(r => { release = r; }); return real(args); };
  const first = w.store.getState().save({ name: 'x' }).catch(() => {});
  await tick();
  const submit = w.store.getState().submit();
  const upload = w.store.getState().upload(asset);
  await w.store.getState().open(other.id);
  release(); await first;
  await assert.rejects(submit, e => e.stale === true);
  await assert.rejects(upload, e => e.stale === true);
  assert.equal(writes(w.server).some(c => c.url.includes(other.id)), false);
  assert.equal(w.server.apps.get(other.id).approvalStatus, 'DRAFT');
});

// ---- server replies ----
test('a detail read for another application is rejected, not shown', async () => {
  const w = world();
  w.server.add({ id: APP });
  const real = w.server.api.request;
  w.server.api.request = async args => { const out = await real(args); out.data.data._id = 'c'.repeat(24); return out; };
  await assert.rejects(w.store.getState().open(APP), /different application/);
  assert.equal(w.store.getState().current, null);
});

test('a failed or wrong-id conflict read is reported, never silent', async () => {
  const w = world();
  w.server.add({ id: APP, revision: 1 });
  await w.store.getState().open(APP);
  w.server.apps.get(APP).revision = 4;
  const real = w.server.api.request;
  w.server.api.request = async args => { if (args.method === 'GET' && args.url.endsWith('/' + APP)) throw lost(); return real(args); };
  await assert.rejects(w.store.getState().save({ name: 'x' }), e => w.service.classify(e) === 'STALE');
  assert.equal(w.store.getState().conflict, null);
  assert.equal(w.store.getState().conflictFailed, true);
  w.server.api.request = async args => { const out = await real(args); if (args.method === 'GET') out.data.data._id = 'c'.repeat(24); return out; };
  await w.store.getState().reloadConflict();
  assert.equal(w.store.getState().conflictFailed, true);
  w.server.api.request = real;
  await w.store.getState().reloadConflict();
  assert.equal(w.store.getState().conflict.revision, 4);
  assert.equal(w.store.getState().conflictFailed, false);
});

test('explicit server denial blocks writes; an absent permission does not', async () => {
  const w = world();
  w.server.add({ id: APP, canEdit: false });
  await w.store.getState().open(APP);
  await assert.rejects(w.store.getState().save({ name: 'x' }), e => e.denied === true);
  await assert.rejects(w.store.getState().upload(asset), e => e.denied === true);
  assert.equal(writes(w.server).length, 0);

  const v = world();
  v.server.add({ id: APP, canSubmit: false });
  await v.store.getState().open(APP);
  await assert.rejects(v.store.getState().submit(), e => e.denied === true);
  assert.equal(writes(v.server).length, 0);

  const u = world();
  u.server.add({ id: APP, ...READY, omitPermissions: true });
  await u.store.getState().open(APP);
  assert.equal(u.store.getState().current.canSubmit, null);
  assert.equal((await u.store.getState().submit()).status, 'PENDING');
});

test('a pending application cannot be edited or have photos replaced', async () => {
  const w = world();
  w.server.add({ id: APP, approvalStatus: 'PENDING', canEdit: null });
  await w.store.getState().open(APP);
  await assert.rejects(w.store.getState().save({ name: 'x' }), e => e.denied === true);
  await assert.rejects(w.store.getState().upload(asset), e => e.denied === true);
  await assert.rejects(w.store.getState().submit(), e => e.denied === true);
  assert.equal(writes(w.server).length, 0);
});

test('an upload is accepted only for the right purpose, asset and a newer revision', async () => {
  const w = world();
  w.server.add({ id: APP, revision: 2 });
  await w.store.getState().open(APP);
  const reply = (photo, application) => async () => ({ data: { success: true, data: { photo, application } } });
  const stored = { assetId: A24(901), purpose: 'STOREFRONT', isPrivate: true };
  const lists = revision => ({ ...w.server.view(w.server.apps.get(APP)), revision, photos: [stored] });
  w.server.api.post = async () => ({ data: { success: true, data: { assetId: 'x' } } });          // flat, no photo
  await assert.rejects(w.store.getState().upload(asset), e => e.unconfirmed === true);
  w.server.api.post = reply({ ...stored, purpose: 'COVER' }, lists(3));                              // wrong purpose
  await assert.rejects(w.store.getState().upload(asset), /different purpose/);
  w.server.api.post = reply(stored, lists(2));                                                       // same revision
  await assert.rejects(w.store.getState().upload(asset), /did not advance/);
  w.server.api.post = reply(stored, { ...lists(3), photos: [] });                                    // asset not on the application
  await assert.rejects(w.store.getState().upload(asset), /not on the application/);
  w.server.api.post = reply(stored, { ...lists(3), _id: A24(77) });                                  // another application
  await assert.rejects(w.store.getState().upload(asset), /different application/);
  w.server.api.post = reply(stored, lists(3));
  assert.equal((await w.store.getState().upload(asset)).hasStorefront, true);
});

test('a save reply with no newer revision is confirmed by a fresh read', async () => {
  const w = world();
  w.server.add({ id: APP, revision: 2 });
  await w.store.getState().open(APP);
  const real = w.server.api.request;
  w.server.api.request = async args => { const out = await real(args); if (args.method === 'PATCH') out.data.data.revision = 2; return out; };
  const app = await w.store.getState().save({ name: 'okay' });
  assert.equal(app.revision, 3);
});

// ---- uncertain creation ----
test('an uncertain creation replays only the original body and key; newer edits go in a separate PATCH', async () => {
  const w = world();
  const real = w.server.api.request;
  w.server.api.request = async args => { const out = await real(args); if (args.method === 'POST') throw lost(); return out; };
  await assert.rejects(w.store.getState().begin({ name: 'Original' }, { formId: 'form-1' }), e => e.unconfirmed === true);
  const first = writes(w.server)[0].headers['Idempotency-Key'];
  w.server.api.request = real;
  const app = await w.store.getState().begin({ name: 'Edited later' }, { formId: 'form-1' });   // the same form, owner kept typing
  const posts = writes(w.server).filter(c => c.method === 'POST');
  assert.equal(posts.length, 2);
  assert.equal(posts[1].headers['Idempotency-Key'], first);
  assert.deepEqual(posts[1].data, { name: 'Original' });                 // original body, never the new one
  assert.equal(w.server.apps.size, 1);
  assert.equal(w.server.apps.get(app.id).name, 'Original');
});

// ---- form consistency ----
test('optional salon type and opening hours are not required; set days are still checked', () => {
  const { utils } = world();
  const base = { ...utils.emptyValues(), name: 'Studio', city: 'Karachi', area: 'Clifton', address: 'Shop 8, Plaza', location: KARACHI };
  assert.deepEqual(utils.validate(base, { hasPhoto: true }), {});
  assert.match(utils.validate({ ...base, salonType: 'KIDS' }, { hasPhoto: true }).salonType, /Men, Women/);
  assert.match(utils.validate({ ...base, hours: { MONDAY: { isClosed: false, openTime: '10:00', closeTime: '09:00' } } }, { hasPhoto: true }).hours, /after opening/);
  assert.deepEqual(utils.validate({ ...base, hours: { MONDAY: { isClosed: true } } }, { hasPhoto: true }), {});
});

test('minutes such as 09:15 survive loading, editing and sending', () => {
  const { utils } = world();
  const list = [{ dayOfWeek: 'MONDAY', openTime: '09:15', closeTime: '17:45', isClosed: false }];
  const hours = utils.hoursFromList(list);
  assert.deepEqual(utils.hoursToList(hours), list);
  assert.ok(utils.TIME_SLOTS.includes('09:15') && utils.TIME_SLOTS.includes('17:45'));
  assert.equal(utils.time12('09:15'), '9:15 AM');
  assert.deepEqual(utils.validate({ ...utils.emptyValues(), name: 'Studio', city: 'Karachi', area: 'Clifton', address: 'Shop 8, Plaza', location: KARACHI, hours }, { hasPhoto: true }), {});
});

test('clearing sends the documented clear value; omitting sends nothing', () => {
  const { utils } = world();
  const saved = { ...utils.emptyValues(), name: 'Studio', city: 'Karachi', area: 'Clifton', address: 'Shop 8, Plaza', description: 'About us',
    salonType: 'MEN', businessPhone: '03001234567', location: KARACHI, amenities: ['WiFi'], hours: utils.hoursFromList(HOURS) };
  assert.deepEqual(utils.payloadOf(saved, saved), {});
  const cleared = { ...saved, description: '', salonType: '', businessPhone: '', location: null, amenities: [], hours: {} };
  assert.deepEqual(utils.payloadOf(cleared, saved), { businessPhone: null, salonType: null, description: '', location: null, amenities: [], openingHours: [] });
  // never a blank required string, and a blank required field is reported so it can be restored
  const blanked = { ...saved, name: '  ', city: '' };
  assert.deepEqual(utils.payloadOf(blanked, saved), {});
  assert.deepEqual(utils.blockedKeys(blanked, saved).sort(), ['city', 'name']);
  // unset fields on a brand-new draft are omitted, not sent as null
  assert.deepEqual(utils.payloadOf({ ...utils.emptyValues(), name: 'Studio' }), { name: 'Studio' });
});

test('the service strips anything outside the allow-list from real requests', async () => {
  const w = world();
  const app = await w.store.getState().begin({ name: 'Salon', cnic: '1', ownerId: 'o', branchId: 'b', approvalStatus: 'APPROVED' });
  await w.store.getState().save({ area: 'Xyz', status: 'APPROVED', revision: 99 });
  const bodies = writes(w.server).map(c => c.data);
  assert.deepEqual(Object.keys(bodies[0]), ['name']);
  assert.deepEqual(Object.keys(bodies[1]).sort(), ['area', 'revision']);
  assert.equal(bodies[1].revision, app.revision);
});

// ======================= final checks =======================
test('review: unchanged detail does not confirm an unsaved PATCH', async () => {
  const w = world();
  const original = w.server.add({ id: APP, revision: 2, name: 'Original' });
  await w.store.getState().open(APP);
  const real = w.server.api.request;
  w.server.api.request = args => args.method === 'PATCH'
    ? Promise.resolve({ data: { success: true, data: { ...original, _id: APP } } }) : real(args);
  await assert.rejects(w.store.getState().save({ name: 'New name' }));
  assert.equal(w.store.getState().current.name, 'Original');
});

test('review: an old storefront cannot confirm a replacement at the same revision', async () => {
  const w = world();
  w.server.add({ id: APP, revision: 2, hasStorefrontPhoto: true });
  await w.store.getState().open(APP);
  w.server.api.post = async () => ({ data: { success: true, data: { assetId: 'new-photo' } } });
  await assert.rejects(w.store.getState().upload(asset));
  assert.equal(w.store.getState().current.revision, 2);
});

test('review: a late create response after account switch cannot clear the new owner retry key', async () => {
  const w = world();
  let release;
  const wait = new Promise(resolve => { release = resolve; });
  const real = w.server.api.request;
  w.server.api.request = async args => {
    if (args.method === 'POST' && args.data.name === 'First') await wait;
    return real(args);
  };
  const previous = w.store.getState().begin({ name: 'First' }).catch(() => null);
  await tick();
  w.auth.default.switchTo({ token: 't2', user: { _id: 'q'.repeat(24) } });
  w.server.fail = ({ method, data }) => method === 'POST' && data.name === 'Second' ? lost() : null;
  await assert.rejects(w.store.getState().begin({ name: 'Second' }, { formId: 'f1' }));
  const key = writes(w.server).find(c => c.data.name === 'Second').headers['Idempotency-Key'];
  release();
  await previous;
  w.server.fail = null;
  await w.store.getState().begin({ name: 'Second' }, { formId: 'f1' });
  assert.equal(writes(w.server).at(-1).headers['Idempotency-Key'], key);
});

test('a late create reply for a signed-out owner never yields a usable draft', async () => {
  const w = world();
  let release;
  const real = w.server.api.request;
  w.server.api.request = async args => { if (args.method === 'POST') await new Promise(r => { release = r; }); return real(args); };
  const late = w.store.getState().begin({ name: 'First' });
  await tick();
  w.auth.default.switchTo({ token: 't2', user: { id: 'q'.repeat(24) } });
  release();
  await assert.rejects(late, e => e.stale === true);
  assert.equal(w.store.getState().current, null);
});

// ---- the form's account check, with the real login shapes ----
test('stillHere: id-only login, _id-only login, logout and account switch', () => {
  const { utils } = world();
  const state = user => ({ user });
  const mountedRef = { current: true };
  const check = (user, at) => utils.accountStillHere(() => state(user), mountedRef)(at);
  const acct = user => require('node:module') && loader()('utils/bookingUtils').accountOf(state(user));
  const idOnly = { id: 'u'.repeat(24) }; const underscore = { _id: 'v'.repeat(24) };
  assert.equal(acct(idOnly), idOnly.id);
  assert.equal(check(idOnly, acct(idOnly)), true);
  assert.equal(check(underscore, acct(underscore)), true);
  assert.equal(check(null, acct(idOnly)), false);            // logout
  assert.equal(check(underscore, acct(idOnly)), false);      // switch
  assert.equal(check(null, ''), false);                      // an empty account is never "here"
  assert.equal(check(undefined, undefined), false);
  mountedRef.current = false;
  assert.equal(check(idOnly, acct(idOnly)), false);          // form closed
});

// ======================= integration with the real backend contract =======================
const SPEC_RESPONSE = { success: true, data: {
  photo: { assetId: 'bbbbbbbbbbbbbbbbbbbbbbbb', purpose: 'STOREFRONT', isPrivate: true },
  application: { _id: 'aaaaaaaaaaaaaaaaaaaaaaaa', branchId: 'aaaaaaaaaaaaaaaaaaaaaaaa', approvalStatus: 'DRAFT', revision: 3,
    name: 'Example Studio', address: 'Shop 8, Example Plaza', area: 'Gulshan-e-Iqbal', city: 'Karachi',
    location: { type: 'Point', coordinates: [67.0901, 24.9231] }, openingHours: [], ownerCnic: '*****-*******-1',
    photos: [{ assetId: 'bbbbbbbbbbbbbbbbbbbbbbbb', purpose: 'STOREFRONT', isPrivate: true }],
    canEdit: true, canSubmit: true, missingFields: [] } } };

test('photos are read by purpose in any order; a gallery or cover cannot satisfy the storefront', () => {
  const { service, utils } = world();
  const pics = [{ assetId: A24(1), purpose: 'GALLERY', isPrivate: false }, { assetId: A24(2), purpose: 'COVER', isPrivate: false },
    { assetId: A24(3), purpose: 'STOREFRONT', isPrivate: true }, { assetId: A24(4), purpose: 'GALLERY', isPrivate: false }];
  for (const order of [pics, [...pics].reverse(), [pics[2], pics[0], pics[3], pics[1]]]) {
    const app = service.normalizeApplication({ _id: APP, approvalStatus: 'DRAFT', revision: 1, photos: order, ownerCnic: '*****-*******-1' });
    assert.equal(app.storefrontAssetId, A24(3));
    assert.equal(app.photos.cover.assetId, A24(2));
    assert.deepEqual(app.photos.gallery.map(g => g.assetId).sort(), [A24(1), A24(4)]);
  }
  const without = service.normalizeApplication({ _id: APP, approvalStatus: 'DRAFT', revision: 1, photos: [pics[0], pics[1]] });
  assert.equal(without.hasStorefront, false);
  assert.ok(utils.validate(utils.valuesFromApplication(without), { hasPhoto: without.hasStorefront }).photo);
  assert.equal(service.normalizeApplication({ _id: APP, photos: [{ assetId: A24(3), purpose: 'STOREFRONT', isPrivate: false }] }).hasStorefront, false);
  assert.equal(service.normalizeApplication({ _id: APP, photos: [{ assetId: 'bad', purpose: 'STOREFRONT', isPrivate: true }] }).hasStorefront, false);
  assert.equal(service.normalizeApplication({ _id: APP, photos: [], storefrontPhoto: { assetId: A24(3) } }).hasStorefront, false);
});

test('no raw identity is kept; a summary leaves photos and CNIC unknown', () => {
  const { service } = world();
  const app = service.normalizeApplication({ _id: APP, approvalStatus: 'DRAFT', revision: 1, ownerCnic: '42101-1234567-1', cnic: '4210112345671',
    photos: [{ assetId: A24(3), purpose: 'STOREFRONT', isPrivate: true, url: 'https://private.example/x.jpg' }] });
  assert.equal(app.cnicMasked, '');
  assert.ok(!/4210/.test(JSON.stringify(app)));
  assert.ok(!JSON.stringify(app).includes('private.example'));
  const summary = service.normalizeApplication({ _id: APP, approvalStatus: 'DRAFT', revision: 1, name: 'Studio', city: 'Karachi', area: 'Clifton' });
  assert.equal(summary.cnicKnown, false);
  assert.equal(summary.photosKnown, false);
});

test('a summary never overwrites a loaded detail in the list', async () => {
  const w = world();
  w.server.add({ id: APP, ...READY });
  await w.store.getState().load();
  const detail = await w.store.getState().open(APP);
  w.store.getState().close();
  await w.store.getState().load();
  const row = w.store.getState().items.find(i => i.id === APP);
  assert.equal(row.hasStorefront, detail.hasStorefront);
  assert.equal(row.detail, true);
});

test('the documented upload response is accepted and advances the application', async () => {
  const w = world();
  w.server.add({ id: APP, revision: 2, name: 'Example Studio', address: 'Shop 8, Example Plaza', area: 'Gulshan-e-Iqbal', city: 'Karachi', location: KARACHI });
  await w.store.getState().open(APP);
  const real = w.server.api.post;
  w.server.api.post = async (url, form, config) => { await real(url, form, config); return { status: 201, data: SPEC_RESPONSE }; };
  const app = await w.store.getState().upload(asset, 'STOREFRONT');
  assert.equal(app.revision, 3);
  assert.equal(app.storefrontAssetId, 'bbbbbbbbbbbbbbbbbbbbbbbb');
  assert.equal(app.cnicMasked, '*****-*******-1');
  assert.equal(app.canSubmit, true);
  assert.deepEqual(w.utils.validate(w.utils.valuesFromApplication(app), { hasPhoto: app.hasStorefront }), {});
});

test('upload from revision 2, reopen the draft, then submit with revision 3', async () => {
  const w = world();
  w.server.add({ id: APP, revision: 2, ...READY, hasStorefrontPhoto: false });
  await w.store.getState().open(APP);
  await w.store.getState().upload(asset, 'STOREFRONT');
  assert.equal(w.server.calls.find(c => c.upload).fields.revision, '2');
  w.store.getState().close();
  const reopened = await w.store.getState().open(APP);
  assert.equal(reopened.hasStorefront, true);
  assert.equal(reopened.revision, 3);
  await w.store.getState().submit();
  const submit = writes(w.server).find(c => c.url.endsWith('/submit'));
  assert.deepEqual(submit.data, { revision: 3 });
  assert.equal(w.server.apps.get(APP).approvalStatus, 'PENDING');
});

test('the photo content route sends the token only as a header', async () => {
  const w = world();
  w.server.add({ id: APP, ...READY });
  const assetId = w.server.apps.get(APP).photos[0].assetId;
  const uri = await w.service.default.photoContent('secret-token', APP, assetId);
  const call = w.server.calls.find(c => /\/content$/.test(c.url));
  assert.ok(call, 'content was requested');
  assert.ok(!call.url.includes('secret-token'));
  assert.match(uri, /^data:image\//);
  await assert.rejects(w.service.default.photoContent('t', APP, 'not-an-asset'));
});

test('photo rules: exactly 5 MiB passes, one byte more fails, the type is never relabelled', () => {
  const { utils } = world();
  const base = { uri: 'file:///a.jpg', mimeType: 'image/jpeg' };
  assert.equal(utils.MAX_PHOTO_BYTES, 5242880);
  assert.equal(utils.photoProblem({ ...base, fileSize: 5242880 }), '');
  assert.match(utils.photoProblem({ ...base, fileSize: 5242881 }), /5 MB/);
  assert.equal(utils.photoProblem({ ...base, fileSize: undefined }), '');
  assert.ok(utils.photoProblem({ ...base, mimeType: 'image/gif' }));
  assert.equal(utils.photoMime({ uri: 'file:///a.PNG' }), 'image/png');
  assert.equal(utils.photoMime({ uri: 'file:///a.webp' }), 'image/webp');
  assert.ok(utils.photoProblem({ uri: 'file:///a.bmp' }));
});

test('the multipart request carries the real type, one file per request', async () => {
  const w = world();
  w.server.add({ id: APP });
  await w.store.getState().open(APP);
  await w.store.getState().upload({ uri: 'file:///x.png', mimeType: 'image/png', fileName: 'x.jpg' }, 'COVER');
  const photo = w.server.calls.find(c => c.upload).fields.photo;
  assert.equal(photo.type, 'image/png');
  assert.match(photo.name, /\.png$/);
});

test('413 and 415 are separate outcomes, keep the saved photo and are never reposted', async () => {
  const w = world();
  w.server.add({ id: APP, hasStorefrontPhoto: true });
  await w.store.getState().open(APP);
  w.server.fail = ({ upload }) => (upload ? httpError(413, 'big', 'FILE_TOO_LARGE') : null);
  const big = await w.store.getState().upload(asset, 'STOREFRONT').catch(e => e);
  assert.equal(w.service.classify(big), 'TOO_LARGE');
  assert.match(w.service.applicationMessage(big), /5 MB/);
  w.server.fail = ({ upload }) => (upload ? httpError(415, 'type', 'UNSUPPORTED_MEDIA_TYPE') : null);
  const odd = await w.store.getState().upload(asset, 'STOREFRONT').catch(e => e);
  assert.equal(w.service.classify(odd), 'UNSUPPORTED');
  assert.equal(w.store.getState().current.hasStorefront, true);
});

test('replacement keeps one photo per slot; sequential gallery uploads each use the latest revision', async () => {
  const w = world();
  w.server.add({ id: APP, hasStorefrontPhoto: true });
  await w.store.getState().open(APP);
  const first = w.store.getState().current.storefrontAssetId;
  await w.store.getState().upload(asset, 'STOREFRONT');
  assert.notEqual(w.store.getState().current.storefrontAssetId, first);
  assert.equal(w.server.apps.get(APP).photos.filter(p => p.purpose === 'STOREFRONT').length, 1);
  await w.store.getState().upload(asset, 'COVER');
  await w.store.getState().upload(asset, 'COVER');
  assert.equal(w.server.apps.get(APP).photos.filter(p => p.purpose === 'COVER').length, 1);
  for (let i = 0; i < 3; i += 1) await w.store.getState().upload(asset, 'GALLERY');
  assert.equal(w.store.getState().current.photos.gallery.length, 3);
  const revisions = w.server.calls.filter(c => c.upload).map(c => Number(c.fields.revision));
  assert.deepEqual(revisions, [...revisions].sort((x, y) => x - y));
  assert.equal(new Set(revisions).size, revisions.length);
});

test('gallery: a ninth photo is refused before any request', async () => {
  const w = world();
  const rec = w.server.add({ id: APP });
  for (let i = 0; i < 8; i += 1) rec.photos.push({ assetId: A24(500 + i), purpose: 'GALLERY', isPrivate: false });
  await w.store.getState().open(APP);
  await assert.rejects(w.store.getState().upload(asset, 'GALLERY'));
  assert.equal(w.server.calls.filter(c => c.upload).length, 0);
});

test('a photo is removed with the latest revision in the body and confirmed by a newer copy without it', async () => {
  const w = world();
  w.server.add({ id: APP, revision: 4, hasStorefrontPhoto: true });
  await w.store.getState().open(APP);
  const gone = w.store.getState().current.storefrontAssetId;
  const app = await w.store.getState().removePhoto(gone);
  const call = w.server.calls.find(c => c.method === 'DELETE');
  assert.match(call.url, new RegExp(`/photos/${gone}$`));
  assert.deepEqual(call.data, { revision: 4 });
  assert.equal(app.hasStorefront, false);
  assert.equal(app.revision, 5);
  assert.ok(w.utils.validate(w.utils.valuesFromApplication(app), { hasPhoto: app.hasStorefront }).photo);
});

test('an upload whose reply is lost is reconciled from the server and never reposted', async () => {
  const w = world();
  w.server.add({ id: APP, revision: 2 });
  await w.store.getState().open(APP);
  const real = w.server.api.post;
  w.server.api.post = async (url, form, config) => { await real(url, form, config); throw lost(); };
  await assert.rejects(w.store.getState().upload(asset, 'STOREFRONT'), e => e.unconfirmed === true);
  assert.equal(w.store.getState().current.hasStorefront, true);
  assert.equal(w.server.calls.filter(c => c.upload).length, 1);
  assert.equal(w.store.getState().busy, '');
});

test('city is blank until chosen; Karachi is sent only when the owner picks it', async () => {
  const w = world();
  const { utils } = w;
  assert.equal(utils.emptyValues().city, '');
  assert.equal(utils.valuesFromApplication({ city: null }).city, '');
  w.server.add({ id: APP, address: 'Shop 8, Example Plaza', area: 'Clifton', city: null, location: KARACHI });
  const app = await w.store.getState().open(APP);
  const saved = utils.valuesFromApplication(app);
  assert.equal(saved.city, '');
  assert.ok(utils.validate(saved, { hasPhoto: true }).city);
  assert.deepEqual(utils.payloadOf(saved, saved), {});
  await w.store.getState().save(utils.payloadOf({ ...saved, city: ' Karachi ' }, saved));
  assert.equal(writes(w.server).at(-1).data.city, 'Karachi');
});

test('length boundaries at submission', () => {
  const { utils } = world();
  const ok = { ...utils.emptyValues(), name: 'abc', city: 'KC', area: 'AB', address: '12345', location: KARACHI };
  assert.deepEqual(utils.validate(ok, { hasPhoto: true }), {});
  const fail = patch => Object.keys(utils.validate({ ...ok, ...patch }, { hasPhoto: true }));
  assert.deepEqual(fail({ name: 'ab' }), ['name']);
  assert.deepEqual(fail({ name: 'a'.repeat(100) }), []);
  assert.deepEqual(fail({ name: 'a'.repeat(101) }), ['name']);
  assert.deepEqual(fail({ address: '1234' }), ['address']);
  assert.deepEqual(fail({ address: 'a'.repeat(301) }), ['address']);
  assert.deepEqual(fail({ area: 'A' }), ['area']);
  assert.deepEqual(fail({ city: 'K' }), ['city']);
  assert.deepEqual(fail({ city: 'a'.repeat(101) }), ['city']);
  assert.deepEqual(fail({ description: 'a'.repeat(1000) }), []);
  assert.deepEqual(fail({ description: 'a'.repeat(1001) }), ['description']);
  assert.deepEqual(fail({ location: null }), ['location']);
});

test('business phone is 11 digits starting with 0', () => {
  const { utils } = world();
  const bad = value => !!utils.validate({ ...utils.emptyValues(), businessPhone: value }).businessPhone;
  assert.equal(bad('03001234567'), false);
  assert.equal(bad('02134567890'), false);
  assert.equal(bad('3001234567'), true);
  assert.equal(bad('0300123456'), true);
  assert.equal(bad('030012345678'), true);
  assert.equal(bad(''), false);
});

test('each nullable field: omitted when unchanged, its documented clear value on the wire when cleared', async () => {
  const w = world();
  const { utils } = w;
  w.server.add({ id: APP, businessPhone: '03001234567', salonType: 'MEN', description: 'About us', amenities: ['WiFi'], location: KARACHI,
    address: 'Shop 8, Plaza', area: 'Clifton', city: 'Karachi', openingHours: HOURS });
  const app = await w.store.getState().open(APP);
  assert.deepEqual(utils.payloadOf(utils.valuesFromApplication(app), utils.valuesFromApplication(app)), {});
  const clear = async patch => {
    const current = utils.valuesFromApplication(w.store.getState().current);
    await w.store.getState().save(utils.payloadOf({ ...current, ...patch }, current));
    return writes(w.server).at(-1).data;
  };
  const cases = [[{ businessPhone: '' }, 'businessPhone', null], [{ salonType: '' }, 'salonType', null], [{ description: '' }, 'description', ''],
    [{ amenities: [] }, 'amenities', []], [{ location: null }, 'location', null], [{ hours: {} }, 'openingHours', []]];
  for (const [patch, key, value] of cases) {
    const body = await clear(patch);
    assert.ok(key in body, key + ' was dropped');
    assert.deepEqual(body[key], value);
    assert.deepEqual(Object.keys(body).sort(), [key, 'revision'].sort());
  }
});

test('weekly hours: the complete resulting array is sent, untouched saved days included', async () => {
  const w = world();
  const { utils } = w;
  const saved = [{ dayOfWeek: 'MONDAY', openTime: '09:15', closeTime: '17:45', isClosed: false }, { dayOfWeek: 'TUESDAY', openTime: '10:00', closeTime: '18:00', isClosed: false }];
  w.server.add({ id: APP, openingHours: saved });
  const app = await w.store.getState().open(APP);
  const base = utils.valuesFromApplication(app);
  const next = { ...base, hours: { ...base.hours, TUESDAY: { isClosed: false, openTime: '11:00', closeTime: '19:00' }, SUNDAY: { isClosed: true } } };
  const body = utils.payloadOf(next, base);
  const days = body.openingHours.map(d => d.dayOfWeek).sort();
  assert.deepEqual(days, ['MONDAY', 'SUNDAY', 'TUESDAY']);
  assert.deepEqual(body.openingHours.find(d => d.dayOfWeek === 'MONDAY'), saved[0]);
  await w.store.getState().save(body);
  assert.equal(w.server.apps.get(APP).openingHours.length, 3);
});

test('amenities: up to 20 unique trimmed entries of 1-40 characters', () => {
  const { utils } = world();
  assert.ok(utils.amenityProblem([], ''));
  assert.ok(utils.amenityProblem([], 'a'.repeat(41)));
  assert.equal(utils.amenityProblem([], 'a'.repeat(40)), '');
  assert.ok(utils.amenityProblem(['WiFi'], ' wifi '));
  assert.ok(utils.amenityProblem(Array.from({ length: 20 }, (_, i) => 'a' + i), 'new'));
  const base = utils.emptyValues();
  assert.deepEqual(utils.payloadOf({ ...base, amenities: ['WiFi', 'AC'] }, base).amenities, ['WiFi', 'AC']);
  assert.ok(utils.validate({ ...base, amenities: Array.from({ length: 21 }, (_, i) => 'a' + i) }).amenities);
});

test('a revision-only PATCH is never sent', async () => {
  const w = world();
  w.server.add({ id: APP });
  await w.store.getState().open(APP);
  await assert.rejects(w.service.default.save('t', APP, 1, {}), /Nothing to save/);
  assert.equal(writes(w.server).length, 0);
});

test('missing fields map to the step that fixes them', () => {
  const { service, utils } = world();
  assert.equal(utils.stepOfMissing(['name']), 1);
  assert.equal(utils.stepOfMissing(['address', 'city']), 2);
  assert.equal(utils.stepOfMissing(['storefrontPhoto']), 3);
  assert.equal(utils.stepOfMissing(['ownerCnic']), 4);
  const e = httpError(400, 'x', 'MISSING_FIELDS', { details: { missingFields: ['storefrontPhoto', 'ownerCnic'] } });
  assert.deepEqual(service.missingOf(e), ['storefrontPhoto', 'ownerCnic']);
  assert.ok(!/ECONN|stack|mongo/i.test(service.applicationMessage(httpError(500, 'MongoServerError ECONNRESET', 'SERVER_ERROR'))));
});

test('a submit refused for missing fields reports them and leaves the draft', async () => {
  const w = world();
  w.server.add({ id: APP, canSubmit: true });
  await w.store.getState().open(APP);
  const error = await w.store.getState().submit().catch(e => e);
  assert.equal(w.store.getState().current.status, 'DRAFT');
  assert.ok(w.service.missingOf(error).includes('storefrontPhoto') || (error.missingFields || []).includes('storefrontPhoto'));
});

test('a stale canSubmit:false is rechecked with a fresh read before refusing', async () => {
  const w = world();
  const rec = w.server.add({ id: APP, ...READY, canSubmit: false });
  await w.store.getState().open(APP);
  delete rec.canSubmit;
  const done = await w.store.getState().submit();
  assert.equal(done.status, 'PENDING');
});

test('TOO_MANY_APPLICATIONS is a definite refusal; another 409 code is not a stale revision', async () => {
  const w = world();
  w.server.fail = ({ method }) => (method === 'POST' ? httpError(409, 'many', 'TOO_MANY_APPLICATIONS') : null);
  const e = await w.store.getState().begin({ name: 'Studio' }).catch(x => x);
  assert.equal(w.service.classify(e), 'TOO_MANY');
  assert.ok(!e.unconfirmed);
  w.server.fail = null;
  w.server.add({ id: APP, revision: 1 });
  await w.store.getState().open(APP);
  w.server.fail = ({ method }) => (method === 'PATCH' ? httpError(409, 'locked', 'APPLICATION_LOCKED') : null);
  const locked = await w.store.getState().save({ name: 'Another' }).catch(x => x);
  assert.equal(w.service.classify(locked), 'LOCKED');
  assert.equal(w.store.getState().conflict, null);
});

test('flag off: the stores make no request on their own', async () => {
  const w = world();
  assert.equal(w.server.calls.length, 0);
});

// ======================= draft recovery, ordering and My salons =======================
const JPG = { fileName: 'a.jpg', uri: 'file://p.jpg', mimeType: 'image/jpeg' };
// A create the server performed but whose reply never arrived.
const lostCreate = (w, fields) => {
  const real = w.server.api.request;
  w.server.api.request = async args => { const out = await real(args); if (args.method === 'POST' && args.url.endsWith('salon-applications')) throw lost(); return out; };
  return async () => { const store = w.store.getState(); await assert.rejects(store.begin(fields, { formId: 'f1' }), e => e.unconfirmed === true); w.server.api.request = real; };
};
const heldList = w => {
  let release; let ready;
  const gate = new Promise(r => { release = r; });
  const started = new Promise(r => { ready = r; });
  const real = w.server.api.request;
  let armed = true;
  w.server.api.request = async args => {
    const out = await real(args);
    if (armed && args.method === 'GET' && args.url.endsWith('salon-applications')) { armed = false; ready(); await gate; }
    return out;
  };
  return { release, started, restore: () => { w.server.api.request = real; } };
};
const listCalls = w => w.server.calls.filter(c => c.method === 'GET' && c.url.endsWith('salon-applications')).length;
const attemptOf = () => ({ formId: 'f1', original: null, discard: false });
const ctl = w => ({ store: w.store, live: () => true });

test('the real list row carries branchId, canEdit and canSubmit but no photos, CNIC or missingFields', async () => {
  const w = world();
  w.server.add({ id: APP, ...READY });
  w.server.add({ approvalStatus: 'PENDING', ...READY });
  const rows = await w.service.default.list('t');
  assert.equal(rows[0].branchId, APP);
  assert.equal(rows[0].canEdit, true);
  assert.equal(rows[0].canSubmit, true);
  assert.equal(rows[0].detail, false);
  assert.equal(rows[0].photosKnown, false);
  assert.equal(rows[0].cnicKnown, false);
  assert.equal(rows[1].canEdit, false);
});

// ---- 2. late responses ----
test('a list that was slow across a submit cannot turn the pending application back into a draft', async () => {
  const w = world(), st = w.store.getState;
  w.server.add({ id: APP, ...READY });
  await st().open(APP);
  const held = heldList(w);
  const delayed = st().load();
  await held.started;
  await st().submit();
  held.release();
  await delayed;
  assert.equal(w.server.apps.get(APP).approvalStatus, 'PENDING');
  assert.equal(st().current.status, 'PENDING');
  assert.equal(st().items[0].status, 'PENDING');
  assert.equal(st().items[0].canEdit, false);
  assert.equal(st().items[0].revision, st().current.revision);
  assert.equal(st().loading, false);
});

test('a list that was slow across a create keeps the new row; a later list is authoritative', async () => {
  const w = world(), st = w.store.getState;
  const held = heldList(w);
  const delayed = st().load();
  await held.started;
  await st().begin({ name: 'Studio' });
  held.release();
  await delayed;
  assert.equal(st().items.length, 1);
  assert.equal(st().loading, false);
  // a list requested after the row exists is authoritative, so a removed record disappears
  const id = st().items[0].id;
  w.server.apps.delete(id);
  await st().load();
  assert.equal(st().items.length, 0);
});

test('a genuinely newer list still updates approval and rejection', async () => {
  const w = world(), st = w.store.getState;
  w.server.add({ id: APP, ...READY });
  w.server.add({ id: A24(61), approvalStatus: 'PENDING', ...READY });
  await st().open(APP);
  await st().submit();
  Object.assign(w.server.apps.get(APP), { approvalStatus: 'APPROVED', revision: 9 });
  Object.assign(w.server.apps.get(A24(61)), { approvalStatus: 'REJECTED', revision: 4, rejectionReason: 'Blurry' });
  await st().load();
  const byId = Object.fromEntries(st().items.map(i => [i.id, i]));
  assert.equal(byId[APP].status, 'APPROVED');
  assert.equal(byId[A24(61)].status, 'REJECTED');
  assert.equal(byId[A24(61)].rejectionReason, 'Blurry');
});

test('a fresh list request starts even while an older one is pending, and the older failure is ignored', async () => {
  const w = world(), st = w.store.getState;
  w.server.add({ id: APP, ...READY });
  const real = w.server.api.request;
  let release; const gate = new Promise(r => { release = r; });
  let first = true;
  w.server.api.request = async args => {
    if (args.method === 'GET' && args.url.endsWith('salon-applications') && first) { first = false; await gate; throw httpError(500, 'boom'); }
    return real(args);
  };
  const older = st().load();
  await tick();
  await st().open(APP);                      // a detail was adopted since the older request began
  const newer = st().load();
  await newer;
  assert.equal(listCalls(w), 1);              // the newer request really went out while the older one waited
  assert.equal(st().items.length, 1);
  release(); await older;
  assert.equal(st().error, '');              // the older failure does not undo the newer answer
  assert.equal(st().loaded, true);
  assert.equal(st().loading, false);
});

test('a late detail read cannot move the shown application back to an older revision', async () => {
  const w = world(), st = w.store.getState;
  w.server.add({ id: APP, ...READY, revision: 3 });
  await st().open(APP);
  const real = w.server.api.request;
  let release; const gate = new Promise(r => { release = r; });
  w.server.api.request = async args => { const out = await real(args); if (args.method === 'GET' && args.url.endsWith('/' + APP) && gate) { await gate; } return out; };
  const slow = st().open(APP);
  await tick();
  w.server.api.request = real;
  await st().save({ area: 'DHA Phase 6' });
  const mine = st().current.revision;
  release();
  await slow.catch(() => {});
  assert.equal(st().current.revision, mine);
  assert.equal(st().current.area, 'DHA Phase 6');
});

test('an action aimed at another application is cancelled before any request', async () => {
  const w = world(), st = w.store.getState;
  w.server.add({ id: APP, ...READY });
  await st().open(APP);
  const other = A24(77);
  const before = w.server.calls.length;
  await assert.rejects(st().save({ area: 'Elsewhere' }, other), e => e.stale === true);
  await assert.rejects(st().upload(JPG, 'COVER', other), e => e.stale === true);
  await assert.rejects(st().removePhoto(A24(5), other), e => e.stale === true);
  await assert.rejects(st().submit(other), e => e.stale === true);
  assert.equal(w.server.calls.length, before);
});

// ---- 1. recovery of a lost create ----
test('probe 4: a replay that returns a newer server copy produces no PATCH and no clears', async () => {
  const w = world(), st = w.store.getState, u = w.utils;
  await lostCreate(w, { name: 'First salon' })();
  const rec = Array.from(w.server.apps.values())[0];
  Object.assign(rec, { revision: 2, amenities: ['Coffee'], businessPhone: '03001234567', openingHours: HOURS, location: KARACHI });   // another device
  const attempt = attemptOf();
  const snapshot = { ...u.emptyValues(), name: 'First salon' };
  attempt.original = snapshot;                                     // the first, lost attempt
  const out = await u.persistForm({ ...ctl(w), snapshot, saved: u.emptyValues(), attempt, expectId: '' });
  assert.equal(out.created, true);
  assert.deepEqual(writes(w.server).filter(c => c.method === 'PATCH'), []);
  assert.deepEqual(out.values.amenities, ['Coffee']);              // displayed values carry the server fields
  assert.equal(out.values.businessPhone, '03001234567');
  assert.deepEqual(out.saved.location, KARACHI);                   // so does the baseline
  // the next Continue cannot erase them either
  const next = await u.persistForm({ ...ctl(w), snapshot: out.values, saved: out.saved, attempt, expectId: out.app.id });
  assert.equal(writes(w.server).filter(c => c.method === 'PATCH').length, 0);
  assert.equal(next.app.id, out.app.id);
  const posts = writes(w.server).filter(c => c.method === 'POST' && c.url.endsWith('salon-applications'));
  assert.equal(posts.length, 2);
  assert.equal(posts[0].headers['Idempotency-Key'], posts[1].headers['Idempotency-Key']);
  assert.deepEqual(posts[0].data, posts[1].data);
  assert.equal(w.server.apps.size, 1);
});

test('recovery applies only the owner\'s own later edits and keeps unrelated server changes', async () => {
  const w = world(), st = w.store.getState, u = w.utils;
  await lostCreate(w, { name: 'First salon', businessPhone: '03001234567' })();
  Object.assign(Array.from(w.server.apps.values())[0], { revision: 2, amenities: ['Coffee'], location: KARACHI });
  const attempt = attemptOf();
  const original = { ...u.emptyValues(), name: 'First salon', businessPhone: '03001234567' };
  attempt.original = original;
  const snapshot = { ...original, description: 'Calm and clean' };   // the owner kept typing
  const out = await u.persistForm({ ...ctl(w), snapshot, saved: u.emptyValues(), attempt, expectId: '' });
  const patches = writes(w.server).filter(c => c.method === 'PATCH');
  assert.equal(patches.length, 1);
  assert.deepEqual(Object.keys(patches[0].data).sort(), ['description', 'revision']);
  assert.equal(patches[0].data.revision, 2);
  const rec = Array.from(w.server.apps.values())[0];
  assert.deepEqual(rec.amenities, ['Coffee']);
  assert.deepEqual(rec.location, KARACHI);
  assert.equal(rec.businessPhone, '03001234567');
  // the next save sends nothing further
  await u.persistForm({ ...ctl(w), snapshot: out.values, saved: out.saved, attempt, expectId: out.app.id });
  assert.equal(writes(w.server).filter(c => c.method === 'PATCH').length, 1);
});

test('a deliberate clear of a field this form had set survives recovery', async () => {
  const w = world(), u = w.utils;
  await lostCreate(w, { name: 'First salon', businessPhone: '03001234567', description: 'About' })();
  const attempt = attemptOf();
  const original = { ...u.emptyValues(), name: 'First salon', businessPhone: '03001234567', description: 'About' };
  attempt.original = original;
  const snapshot = { ...original, businessPhone: '' };               // cleared by the owner
  await u.persistForm({ ...ctl(w), snapshot, saved: u.emptyValues(), attempt, expectId: '' });
  const patch = writes(w.server).find(c => c.method === 'PATCH');
  assert.deepEqual(Object.keys(patch.data).sort(), ['businessPhone', 'revision']);
  assert.equal(patch.data.businessPhone, null);
  assert.equal(Array.from(w.server.apps.values())[0].description, 'About');
});

test('the same field changed differently on both sides writes nothing until the owner chooses', async () => {
  const w = world(), st = w.store.getState, u = w.utils;
  await lostCreate(w, { name: 'First salon', area: 'Clifton' })();
  Object.assign(Array.from(w.server.apps.values())[0], { revision: 2, area: 'DHA', amenities: ['Coffee'] });
  const attempt = attemptOf();
  const original = { ...u.emptyValues(), name: 'First salon', area: 'Clifton' };
  attempt.original = original;
  const snapshot = { ...original, area: 'Gulshan', description: 'Mine' };
  const out = await u.persistForm({ ...ctl(w), snapshot, saved: u.emptyValues(), attempt, expectId: '' });
  assert.deepEqual(out.conflicts, ['area']);
  assert.equal(writes(w.server).filter(c => c.method === 'PATCH').length, 0);
  assert.equal(st().conflict.id, out.app.id);                        // the existing conflict UI shows it
  // Keep my edits: the saved baseline becomes the server copy, so only my differences are sent
  st().resolveConflict(true);
  await u.persistForm({ ...ctl(w), snapshot: out.values, saved: out.saved, attempt, expectId: out.app.id });
  const patch = writes(w.server).find(c => c.method === 'PATCH');
  assert.deepEqual(Object.keys(patch.data).sort(), ['area', 'description', 'revision']);
  const rec = Array.from(w.server.apps.values())[0];
  assert.equal(rec.area, 'Gulshan');
  assert.deepEqual(rec.amenities, ['Coffee']);                       // an unrelated server change is preserved
});

test('Use the saved version drops only the conflicting local edit', async () => {
  const w = world(), st = w.store.getState, u = w.utils;
  await lostCreate(w, { name: 'First salon', area: 'Clifton' })();
  Object.assign(Array.from(w.server.apps.values())[0], { revision: 2, area: 'DHA' });
  const attempt = attemptOf();
  const original = { ...u.emptyValues(), name: 'First salon', area: 'Clifton' };
  attempt.original = original;
  const snapshot = { ...original, area: 'Gulshan', description: 'Mine' };
  const out = await u.persistForm({ ...ctl(w), snapshot, saved: u.emptyValues(), attempt, expectId: '' });
  const server = u.valuesFromApplication(st().conflict);
  st().resolveConflict(false);
  const values = { ...out.values, ...Object.fromEntries(out.conflicts.map(k => [k, server[k]])) };   // what the form does
  assert.equal(values.area, 'DHA');
  assert.equal(values.description, 'Mine');
  await u.persistForm({ ...ctl(w), snapshot: values, saved: server, attempt, expectId: out.app.id });
  const patch = writes(w.server).find(c => c.method === 'PATCH');
  assert.deepEqual(Object.keys(patch.data).sort(), ['description', 'revision']);
  assert.equal(Array.from(w.server.apps.values())[0].area, 'DHA');
});

test('a retry that returns PENDING or APPROVED is shown, resolves the attempt and is never written again', async () => {
  for (const status of ['PENDING', 'APPROVED']) {
    const w = world(), st = w.store.getState, u = w.utils;
    await lostCreate(w, { name: 'First salon' })();
    Object.assign(Array.from(w.server.apps.values())[0], { approvalStatus: status, revision: 5 });
    const attempt = attemptOf();
    const original = { ...u.emptyValues(), name: 'First salon' };
    attempt.original = original;
    const out = await u.persistForm({ ...ctl(w), snapshot: { ...original, description: 'late edit' }, saved: u.emptyValues(), attempt, expectId: '' });
    assert.equal(out.locked, true);
    assert.equal(out.app.status, status);
    assert.equal(st().recovery, null);
    assert.equal(writes(w.server).filter(c => c.method === 'PATCH' || c.url.endsWith('/submit')).length, 0);
    await assert.rejects(st().save({ area: 'x' }), e => e.denied === true);   // noneditable: no write
    await st().begin({ name: 'Second salon' });                                 // a known submitted salon never blocks the next
    assert.equal(w.server.apps.size, 2);
  }
});

test('a retry that returns REJECTED is not written; the correction flow uses its id, revision and reason', async () => {
  const w = world(), st = w.store.getState, u = w.utils;
  await lostCreate(w, { name: 'First salon' })();
  Object.assign(Array.from(w.server.apps.values())[0], { approvalStatus: 'REJECTED', revision: 6, rejectionReason: 'Photo is blurry', ...READY });
  const attempt = attemptOf();
  attempt.original = { ...u.emptyValues(), name: 'First salon' };
  const out = await u.persistForm({ ...ctl(w), snapshot: { ...u.emptyValues(), name: 'First salon', area: 'Mine' }, saved: u.emptyValues(), attempt, expectId: '' });
  assert.equal(out.locked, true);
  assert.equal(writes(w.server).filter(c => c.method === 'PATCH').length, 0);
  st().close();
  const opened = await st().open(out.app.id);
  assert.equal(opened.rejectionReason, 'Photo is blurry');
  await st().save({ description: 'Fixed' }, out.app.id);
  assert.equal(writes(w.server).find(c => c.method === 'PATCH').data.revision, 6);
});

test('an unresolved create is never bound silently to a different form', async () => {
  const w = world(), st = w.store.getState;
  await lostCreate(w, { name: 'First salon' })();
  assert.equal(st().recovery.name, 'First salon');
  const posts = () => writes(w.server).filter(c => c.method === 'POST' && c.url.endsWith('salon-applications')).length;
  const before = posts();
  await assert.rejects(st().begin({ name: 'Second salon' }, { formId: 'f2' }), e => e.recoveryRequired === true);
  assert.equal(posts(), before);                                  // no hidden replay, no duplicate create
  assert.equal(w.server.apps.size, 1);
  await st().load();                                              // a refresh does not discard the unresolved key
  assert.ok(st().recovery);
  // the owner explicitly checks the earlier salon: the original body and key, nothing else
  const found = await st().recover();
  assert.equal(found.name, 'First salon');
  assert.equal(st().recovery, null);
  assert.equal(w.server.apps.size, 1);
  const replay = writes(w.server).filter(c => c.method === 'POST' && c.url.endsWith('salon-applications')).slice(-1)[0];
  assert.deepEqual(replay.data, { name: 'First salon' });
  const second = await st().begin({ name: 'Second salon' }, { formId: 'f2' });
  assert.notEqual(second.id, found.id);
  assert.equal(w.server.apps.size, 2);
});

test('probe 3: after resuming the first salon from the list, recovering it lets the second salon be created', async () => {
  const w = world(), st = w.store.getState;
  await lostCreate(w, { name: 'First salon' })();
  st().close(); await st().load();
  const id = st().items[0].id;
  await st().open(id);
  await st().save({ address: READY.address, area: READY.area, city: READY.city, amenities: ['Coffee'], businessPhone: '03001234567', openingHours: HOURS, location: KARACHI }, id);
  await st().upload(JPG, 'STOREFRONT', id);
  await st().submit(id);
  st().close(); await st().load();
  await assert.rejects(st().begin({ name: 'Second salon' }), e => e.recoveryRequired === true);   // explicit choice needed
  const recovered = await st().recover();                    // the owner's choice
  assert.equal(recovered.id, id);
  assert.equal(recovered.status, 'PENDING');
  const next = await st().begin({ name: 'Second salon' });
  assert.ok(next.id && next.id !== id);
  const names = w.server.calls.filter(c => c.method === 'POST' && c.url.endsWith('salon-applications')).map(c => c.data.name);
  assert.deepEqual(names, ['First salon', 'First salon', 'Second salon']);
  assert.equal(w.server.apps.get(id).approvalStatus, 'PENDING');
});

test('choosing to start new discards only the unresolved key; the new create uses a new key', async () => {
  const w = world(), st = w.store.getState;
  await lostCreate(w, { name: 'First salon' })();
  const first = writes(w.server)[0].headers['Idempotency-Key'];
  await st().begin({ name: 'Second salon' }, { discardId: st().recovery.id });
  const keys = writes(w.server).filter(c => c.method === 'POST').map(c => c.headers['Idempotency-Key']);
  assert.notEqual(keys[keys.length - 1], first);
  assert.equal(st().recovery, null);
});

test('recovery does nothing for a signed-out or switched account', async () => {
  const w = world(), st = w.store.getState;
  await lostCreate(w, { name: 'First salon' })();
  let release; const gate = new Promise(r => { release = r; });
  const real = w.server.api.request;
  w.server.api.request = async args => { const out = await real(args); if (args.method === 'POST') await gate; return out; };
  const pending = st().recover().catch(e => e);
  await tick();
  w.auth.default.switchTo({ token: 't2', user: { _id: 'q'.repeat(24) } });
  release();
  const error = await pending;
  assert.equal(error.stale, true);
  assert.equal(st().current, null);
  assert.deepEqual(st().items, []);
  assert.equal(st().recovery, null);
  assert.equal(writes(w.server).filter(c => c.method === 'PATCH').length, 0);
});

test('persistForm does not write when the owner changed or another application is open', async () => {
  const w = world(), st = w.store.getState, u = w.utils;
  w.server.add({ id: APP, ...READY });
  await st().open(APP);
  const before = w.server.calls.length;
  const gone = await u.persistForm({ ...ctl(w), snapshot: { ...u.valuesFromApplication(st().current), area: 'Other' }, saved: u.valuesFromApplication(st().current), attempt: attemptOf(), expectId: A24(55) });
  assert.equal(gone.aborted, true);
  assert.equal(w.server.calls.length, before);
  const out = await u.persistForm({ ...ctl(w), snapshot: { ...u.emptyValues(), name: 'Studio' }, saved: u.emptyValues(), attempt: attemptOf(), expectId: '' });
  assert.equal(out.aborted, true);                       // a form that thinks it is new must not write beside an open draft
  assert.equal(writes(w.server).length, 0);
  const lateOwner = await u.persistForm({ store: w.store, snapshot: { ...u.valuesFromApplication(st().current), area: 'Other' }, saved: u.valuesFromApplication(st().current), attempt: attemptOf(), expectId: APP });
  assert.equal(lateOwner.app.area, 'Other');
});

// ---- 3. limit and My salons ----
test('at the limit a new create is refused once, local work is kept and no stale conflict is reported', async () => {
  const w = world(), st = w.store.getState, u = w.utils;
  for (let i = 0; i < 10; i += 1) w.server.add({ id: A24(200 + i), approvalStatus: i < 5 ? 'PENDING' : i < 8 ? 'DRAFT' : 'REJECTED' });
  const snapshot = { ...u.emptyValues(), name: 'Eleventh', area: 'Clifton' };
  const error = await u.persistForm({ ...ctl(w), snapshot, saved: u.emptyValues(), attempt: attemptOf(), expectId: '' }).catch(e => e);
  assert.equal(w.service.classify(error), 'TOO_MANY');
  assert.notEqual(w.service.classify(error), 'STALE');
  assert.ok(!error.unconfirmed);
  assert.equal(st().recovery, null);
  assert.equal(w.server.apps.size, 10);
  await st().load();                                    // one refresh, and the existing rows are there to continue
  assert.equal(st().items.length, 10);
  assert.equal(w.utils.listChoices(st().items).atLimit, true);
});

test('same-key recovery still works at the limit', async () => {
  const w = world(), st = w.store.getState;
  await lostCreate(w, { name: 'First salon' })();
  for (let i = 0; i < 9; i += 1) w.server.add({ id: A24(300 + i) });      // the server is now at its limit
  const found = await st().recover();
  assert.equal(found.name, 'First salon');
  assert.equal(w.server.apps.size, 10);
});

test('My salons choices: pending-only lists, drafts, rejected rows and the limit', () => {
  const { utils } = world();
  const row = (status, extra = {}) => ({ id: 'x'.repeat(24), status, detail: false, missingFields: [], ...extra });
  const pending = utils.listChoices([row('PENDING')], false);
  assert.equal(pending.draft, null);
  assert.equal(pending.label, 'Add another salon');
  assert.equal(pending.atLimit, false);
  assert.equal(utils.listChoices([], false).label, 'Register your salon');
  assert.equal(utils.listChoices([row('DRAFT')], false).label, 'Continue your draft');
  assert.equal(utils.listChoices([row('REJECTED')], false).draft, null);
  assert.equal(utils.listChoices(Array.from({ length: 10 }, (_, i) => row(['DRAFT', 'PENDING', 'REJECTED'][i % 3])), false).atLimit, true);
  assert.equal(utils.listChoices([...Array.from({ length: 9 }, () => row('PENDING')), row('APPROVED')], false).atLimit, false);
  assert.equal(utils.UNFINISHED_LIMIT, 10);
});

test('saved progress claims photo or CNIC gaps only from a verified detail', () => {
  const { utils } = world();
  const summary = { status: 'DRAFT', detail: false, canSubmit: false, missingFields: [] };
  assert.equal(utils.progressLine(summary), 'Saved progress.');
  assert.doesNotMatch(utils.progressLine(summary), /photo|CNIC|Still needed/i);
  assert.equal(utils.progressLine({ ...summary, canSubmit: true }), 'Saved progress. Ready to submit.');
  const verified = { status: 'DRAFT', detail: true, canSubmit: false, missingFields: ['storefrontPhoto', 'ownerCnic'] };
  assert.match(utils.progressLine(verified), /Still needed: storefrontPhoto, ownerCnic/);
  assert.equal(utils.progressLine({ status: 'PENDING', detail: true }), '');
});

test('submitting once leaves one accurate My salons row and refuses a second submit', async () => {
  const w = world(), st = w.store.getState;
  w.server.add({ id: APP, ...READY });
  await st().open(APP);
  const [a, b] = await Promise.all([st().submit(APP), st().submit(APP)]);
  assert.equal(a, b);
  await assert.rejects(st().submit(APP), e => e.denied === true);
  await st().load();
  assert.equal(st().items.length, 1);
  assert.equal(st().items[0].status, 'PENDING');
  assert.equal(writes(w.server).filter(c => c.url.endsWith('/submit')).length, 1);
});

// ======================= edge cases: form identity, one-shot decisions, late creates, stale merges =======================
const patchesOf = w => writes(w.server).filter(c => c.method === 'PATCH');
const postsOf = w => writes(w.server).filter(c => c.method === 'POST' && c.url.endsWith('salon-applications'));
const failBeforeWrite = w => {   // a network failure that never reaches the server
  const real = w.server.api.request;
  w.server.api.request = async args => { if (args.method === 'POST' && args.url.endsWith('salon-applications')) throw lost(); return real(args); };
  return () => { w.server.api.request = real; };
};

test('a different form with an identical first step never claims, adopts or clears the earlier salon', async () => {
  const w = world(), u = w.utils, st = w.store.getState;
  await lostCreate(w, { name: 'Studio' })();
  const old = [...w.server.apps.values()][0];
  Object.assign(old, { revision: 2, location: KARACHI, amenities: ['WiFi'], openingHours: HOURS, businessPhone: '03001234567' });
  st().close();
  const before = writes(w.server).length;
  const error = await u.persistForm({ ...ctl(w), snapshot: { ...u.emptyValues(), name: 'Studio' }, saved: u.emptyValues(),
    attempt: { ...attemptOf(), formId: 'f2' } }).catch(e => e);
  assert.equal(error.recoveryRequired, true);
  assert.equal(writes(w.server).length, before);            // no POST and no PATCH
  assert.equal(st().current, null);
  assert.ok(st().recovery);                                 // the choice is still pending
  assert.deepEqual([old.businessPhone, old.location, old.amenities.length, old.openingHours.length], ['03001234567', KARACHI, 1, 2]);
  // a form with no identity at all is refused the same way, even with an identical body
  await assert.rejects(st().begin({ name: 'Studio' }), e => e.recoveryRequired === true);
  await assert.rejects(st().begin({ name: 'Studio' }, { formId: '' }), e => e.recoveryRequired === true);
  assert.equal(writes(w.server).length, before);
});

test('Check now replays the exact original key and body; the same form still recovers on Continue', async () => {
  const w = world(), u = w.utils, st = w.store.getState;
  await lostCreate(w, { name: 'Studio', area: 'Clifton' })();
  const first = postsOf(w)[0];
  const found = await st().recover();
  const replay = postsOf(w).at(-1);
  assert.equal(replay.headers['Idempotency-Key'], first.headers['Idempotency-Key']);
  assert.deepEqual(replay.data, first.data);
  assert.equal(found.id, [...w.server.apps.keys()][0]);
  assert.equal(w.server.apps.size, 1);
  // the same form (same non-empty id) continuing resumes its own create
  const v = world();
  await lostCreate(v, { name: 'Studio' })();
  const again = await v.store.getState().begin({ name: 'Studio' }, { formId: 'f1' });
  assert.equal(again.id, [...v.server.apps.keys()][0]);
  assert.equal(v.server.apps.size, 1);
});

test('another legitimate location with the same brand can be started after recovery or an explicit choice', async () => {
  const w = world(), st = w.store.getState;
  await lostCreate(w, { name: 'Studio' })();
  await st().recover();
  const second = await st().begin({ name: 'Studio' }, { formId: 'f2' });   // same brand, a different location
  assert.equal(w.server.apps.size, 2);
  assert.notEqual(second.id, [...w.server.apps.keys()][0]);
  const keys = postsOf(w).map(c => c.headers['Idempotency-Key']);
  assert.notEqual(keys[0], keys.at(-1));
});

test('Start new is consumed once: a lost reply on the new request is retried with its own key and creates one salon', async () => {
  for (const mode of ['reply lost after the write', 'network failure before the write']) {
    const w = world(), u = w.utils, st = w.store.getState;
    await lostCreate(w, { name: 'First' })();
    const attempt = { formId: 'f2', original: null, discardId: st().recovery.id };
    const snapshot = { ...u.emptyValues(), name: 'Second' };
    const run = () => u.persistForm({ ...ctl(w), snapshot, saved: u.emptyValues(), attempt, expectId: '' });
    const real = w.server.api.request;
    const tried = [];
    if (mode.startsWith('reply')) w.server.api.request = async args => { const out = await real(args); if (args.method === 'POST') throw lost(); return out; };
    else w.server.api.request = async args => { if (args.method === 'POST') { tried.push(args.headers['Idempotency-Key']); throw lost(); } return real(args); };
    await assert.rejects(run(), e => e.unconfirmed === true);
    assert.equal(attempt.discardId, null, mode);                       // spent as the new attempt began
    assert.equal(attempt.original, snapshot);                          // the second attempt's snapshot survives
    assert.equal(st().recovery.formId, 'f2');                          // and it is the one now unresolved
    w.server.api.request = real;
    await run();                                                       // Continue again
    const posts = postsOf(w);
    const keys = mode.startsWith('reply') ? posts.map(c => c.headers['Idempotency-Key']) : [posts[0].headers['Idempotency-Key'], tried[0], posts[1].headers['Idempotency-Key']];
    assert.equal(keys.length, 3, mode);                                // first, second, replay of the second: no third key
    assert.equal(keys[1], keys[2], mode);
    assert.notEqual(keys[0], keys[1]);
    assert.deepEqual([...w.server.apps.values()].map(a => a.name).sort(), ['First', 'Second'], mode);
    assert.equal(st().recovery, null);
    assert.equal(patchesOf(w).length, 0);
  }
});

test('a decision aimed at another or an already-resolved attempt discards nothing', async () => {
  const w = world(), st = w.store.getState;
  await lostCreate(w, { name: 'First' })();
  const id = st().recovery.id;
  await assert.rejects(st().begin({ name: 'Second' }, { formId: 'f2', discardId: id + 99 }), e => e.recoveryRequired === true);
  assert.equal(st().recovery.id, id);
  assert.equal(postsOf(w).length, 1);
  await st().recover();
  const posts = postsOf(w).length;
  await st().begin({ name: 'Second' }, { formId: 'f2', discardId: id });   // the attempt is resolved; the token does nothing
  assert.equal(postsOf(w).length, posts + 1);
  assert.equal(w.server.apps.size, 2);
});

test('a create confirmed after the form was closed is listed but never becomes another form\'s open salon', async () => {
  const w = world(), st = w.store.getState;
  const other = w.server.add({ name: 'Other draft' });
  let ready, release;
  const gate = new Promise(r => { release = r; }), started = new Promise(r => { ready = r; });
  const real = w.server.api.request;
  w.server.api.request = async args => { const out = await real(args); if (args.method === 'POST') { ready(); await gate; } return out; };
  const result = st().begin({ name: 'First' }, { formId: 'f1' }).catch(e => e);
  await started;
  st().close();
  await st().open(other.id);
  const shown = st().current;
  release();
  const error = await result;
  assert.equal(error.stale, true);
  assert.equal(error.created.name, 'First');
  assert.equal(st().current, shown);                          // the other form's record, untouched
  assert.equal(st().conflict, null);
  assert.equal(st().busy, '');
  assert.equal(st().recovery, null);                          // the attempt is settled
  assert.ok(st().items.some(i => i.id === error.created.id));  // and it is in the owner's list
  assert.equal(writes(w.server).filter(c => c.method !== 'POST').length, 0);   // nothing was patched, uploaded or submitted
});

test('a late create with a lost reply keeps a safe recovery path and touches no other form', async () => {
  const w = world(), st = w.store.getState;
  const other = w.server.add({ name: 'Other draft' });
  let release; const gate = new Promise(r => { release = r; });
  const real = w.server.api.request;
  w.server.api.request = async args => { const out = await real(args); if (args.method === 'POST') { await gate; throw lost(); } return out; };
  const result = st().begin({ name: 'First' }, { formId: 'f1' }).catch(e => e);
  await tick();
  st().close();
  await st().open(other.id);
  release();
  const error = await result;
  assert.equal(error.unconfirmed, true);
  assert.equal(st().current.id, other.id);
  assert.ok(st().recovery);
  w.server.api.request = real;
  const found = await st().recover();                         // explicit, list only
  assert.equal(found.name, 'First');
  assert.equal(st().current.id, other.id);
  assert.equal(w.server.apps.size, 2);
});

test('an adopting recovery that finishes after the form closed lists the record without opening it', async () => {
  const w = world(), st = w.store.getState;
  await lostCreate(w, { name: 'First' })();
  const other = w.server.add({ name: 'Other draft' });
  let release; const gate = new Promise(r => { release = r; });
  const real = w.server.api.request;
  w.server.api.request = async args => { const out = await real(args); if (args.method === 'POST') await gate; return out; };
  const run = st().begin({ name: 'First' }, { formId: 'f1' }).catch(e => e);
  await tick();
  st().close();
  await st().open(other.id);
  release();
  const error = await run;
  assert.equal(error.stale, true);
  assert.equal(st().current.id, other.id);
  assert.ok(st().items.some(i => i.name === 'First'));
  assert.equal(st().recovery, null);
});

test('a form writes only to the application it owns: closed, switched, reopened and signed-out cases', async () => {
  const w = world(), st = w.store.getState, u = w.utils;
  w.server.add({ id: APP, ...READY });
  const other = w.server.add({ id: A24(88), ...READY });
  const edit = app => ({ ...u.valuesFromApplication(app), area: 'Edited' });
  const run = (expectId, extra = {}) => u.persistForm({ ...ctl(w), snapshot: edit(st().current || w.service.normalizeApplication(w.server.view(w.server.apps.get(APP)))), saved: u.valuesFromApplication(w.service.normalizeApplication(w.server.view(w.server.apps.get(APP)))), attempt: attemptOf(), expectId, ...extra });
  await st().open(APP);
  st().close();
  assert.equal((await run(APP)).aborted, true);               // closed
  await st().open(other.id);
  assert.equal((await run(APP)).aborted, true);               // another draft is open
  assert.equal(writes(w.server).length, 0);
  await st().open(APP);
  assert.equal((await run(APP, { live: () => false })).aborted, true);   // the old form is gone
  assert.equal(writes(w.server).length, 0);
  const reopened = await run(APP);                            // the same id in a new, live form
  assert.equal(reopened.aborted, false);
  assert.equal(patchesOf(w).length, 1);
  w.auth.default.switchTo({ token: 't2', user: { _id: 'q'.repeat(24) } });
  assert.equal((await run(APP)).aborted, true);               // signed in as someone else
  assert.equal(patchesOf(w).length, 1);
});

// ---- normal STALE_REVISION: three-way merge ----
const staleSetup = async (extra = {}) => {
  const w = world(), st = w.store.getState, u = w.utils;
  const record = w.server.add({ name: 'First', businessPhone: '03001234567', openingHours: HOURS, ...extra });
  const initial = await st().open(record.id);
  const saved = u.valuesFromApplication(initial);
  return { w, st, u, record, saved };
};
const runForm = (ctx, snapshot, saved, id) => ctx.u.persistForm({ ...ctl(ctx.w), snapshot, saved, expectId: id, attempt: attemptOf() });

test('a stale save merges against the last confirmed copy and waits for the owner; nothing is written', async () => {
  const c = await staleSetup();
  const snapshot = { ...c.saved, name: 'Edited name' };
  Object.assign(c.record, { revision: 2, amenities: ['Coffee'], location: KARACHI, businessPhone: null, openingHours: [] });   // remote edits and clears
  const out = await runForm(c, snapshot, c.saved, c.record.id);
  assert.equal(out.conflicted, true);
  assert.deepEqual(out.conflicts, []);
  assert.equal(out.values.name, 'Edited name');                // my edit sits on the fresh copy
  assert.deepEqual(out.values.amenities, ['Coffee']);
  assert.deepEqual(out.values.location, KARACHI);
  assert.equal(out.values.businessPhone, '');                  // the remote clear is kept, not undone
  assert.deepEqual(c.u.hoursToList(out.values.hours), []);
  assert.deepEqual(out.saved, c.u.valuesFromApplication(c.st().conflict));   // baseline moved with the values
  assert.equal(patchesOf(c.w).length, 1);                      // only the one stale attempt; no silent retry
  assert.equal(c.record.name, 'First');
});

test('Keep my edits sends only my change at the latest revision and preserves remote-only changes', async () => {
  const c = await staleSetup();
  const snapshot = { ...c.saved, name: 'Edited name' };
  Object.assign(c.record, { revision: 2, amenities: ['Coffee'], location: KARACHI, businessPhone: null });
  const out = await runForm(c, snapshot, c.saved, c.record.id);
  const next = c.u.chooseVersion({ keepMine: true, merged: out.values, conflicts: out.conflicts, server: out.saved });
  c.st().resolveConflict(true);
  await runForm(c, next.values, next.saved, c.record.id);
  const patch = patchesOf(c.w).at(-1);
  assert.deepEqual(patch.data, { revision: 2, name: 'Edited name' });
  assert.deepEqual(c.record.amenities, ['Coffee']);
  assert.deepEqual(c.record.location, KARACHI);
  assert.equal(c.record.businessPhone, null);
  assert.equal(c.record.name, 'Edited name');
});

test('the same field changed differently lets the owner choose; Use the saved version keeps the other edits', async () => {
  const c = await staleSetup({ description: 'Original' });
  const snapshot = { ...c.saved, name: 'My name', area: 'My area' };
  Object.assign(c.record, { revision: 2, name: 'Their name' });
  const out = await runForm(c, snapshot, c.saved, c.record.id);
  assert.deepEqual(out.conflicts, ['name']);
  assert.equal(patchesOf(c.w).length, 1);                      // never saved over the conflict
  const theirs = c.u.chooseVersion({ keepMine: false, merged: out.values, conflicts: out.conflicts, server: out.saved });
  assert.equal(theirs.values.name, 'Their name');
  assert.equal(theirs.values.area, 'My area');                 // a non-conflicting local edit stays
  const mine = c.u.chooseVersion({ keepMine: true, merged: out.values, conflicts: out.conflicts, server: out.saved });
  assert.equal(mine.values.name, 'My name');
  // each choice, applied, then an unchanged Continue writes nothing; a deliberate one sends only the owner's difference
  c.st().resolveConflict(false);
  const before = writes(c.w.server).length;
  await runForm(c, theirs.values, theirs.saved, c.record.id);
  assert.ok(writes(c.w.server).length > before);               // 'My area' is a real pending edit
  assert.deepEqual(Object.keys(patchesOf(c.w).at(-1).data).sort(), ['area', 'revision']);
  const after = writes(c.w.server).length;
  const settled = c.u.valuesFromApplication(c.st().current);
  await runForm(c, settled, settled, c.record.id);
  assert.equal(writes(c.w.server).length, after);            // unchanged Continue: no write
});

test('after Keep my edits and a save, an unchanged Continue sends nothing', async () => {
  const c = await staleSetup();
  Object.assign(c.record, { revision: 2, amenities: ['Coffee'] });
  const out = await runForm(c, { ...c.saved, name: 'Edited' }, c.saved, c.record.id);
  const keep = c.u.chooseVersion({ keepMine: true, merged: out.values, conflicts: out.conflicts, server: out.saved });
  c.st().resolveConflict(true);
  const saved = await runForm(c, keep.values, keep.saved, c.record.id);
  const count = writes(c.w.server).length;
  await runForm(c, saved.values, saved.saved, c.record.id);
  assert.equal(writes(c.w.server).length, count);
});

test('a record that became locked is never written, and a changed identity blocks the write', async () => {
  const c = await staleSetup(READY);
  Object.assign(c.record, { approvalStatus: 'PENDING', revision: 3 });
  const error = await runForm(c, { ...c.saved, name: 'Edited' }, c.saved, c.record.id).catch(e => e);
  assert.equal(c.w.service.classify(error), 'LOCKED');
  assert.equal(c.record.name, 'First');
  const count = writes(c.w.server).length;
  await c.st().open(c.record.id);
  await assert.rejects(c.st().save({ area: 'Late' }, c.record.id), e => e.denied === true);   // read-only now
  const other = c.w.server.add({ id: A24(90), ...READY });
  await c.st().open(other.id);
  assert.equal((await runForm(c, { ...c.saved, name: 'Edited' }, c.saved, c.record.id)).aborted, true);
  assert.equal(writes(c.w.server).length, count);
});

for (const applied of [false, true]) {
  test('recovered draft remains bound when the first PATCH times out ' + (applied ? 'after saving' : 'before saving'), async () => {
    const w = world();
    const u = w.utils;
    const attempt = attemptOf();
    const request = w.server.api.request;
    let expectId = '';
    let saved = u.emptyValues();
    let snapshot = { ...saved, name: 'Studio' };
    const save = () => u.persistForm({
      ...ctl(w), attempt, expectId, snapshot, saved,
      onDraftReady: (id, baseline, edits) => {
        expectId = id;
        saved = baseline;
        snapshot = edits;
      },
    });

    w.server.api.request = async args => {
      const result = await request(args);
      if (args.method === 'POST') throw lost();
      return result;
    };
    await assert.rejects(save(), error => error.unconfirmed === true);
    const [record] = w.server.apps.values();
    Object.assign(record, { revision: 2, amenities: ['WiFi'], location: KARACHI });
    snapshot = { ...snapshot, name: 'Studio Plus' };
    w.server.api.request = async args => {
      if (args.method !== 'PATCH') return request(args);
      if (applied) await request(args);
      throw lost();
    };
    await assert.rejects(save(), error => error.isAxiosError === true);
    assert.equal(expectId, record.id);
    assert.equal(saved.name, 'Studio');
    assert.equal(snapshot.name, 'Studio Plus');
    assert.deepEqual(snapshot.amenities, ['WiFi']);
    assert.deepEqual(snapshot.location, KARACHI);

    w.server.api.request = request;
    let result = await save();
    assert.equal(result.aborted, false);
    if (applied) {
      assert.equal(result.conflicted, true);
      const choice = u.chooseVersion({ keepMine: true, merged: result.values, conflicts: result.conflicts, server: result.saved });
      w.store.getState().resolveConflict(true);
      snapshot = choice.values;
      saved = choice.saved;
      const count = writes(w.server).length;
      result = await save();
      assert.equal(writes(w.server).length, count);
    }
    assert.equal(result.aborted, false);
    assert.equal(result.saved.name, 'Studio Plus');
    assert.equal(record.name, 'Studio Plus');
    assert.equal(record.revision, 3);
    assert.deepEqual(record.location, KARACHI);
    assert.deepEqual(record.amenities, ['WiFi']);
    assert.equal(w.server.apps.size, 1);
    const posts = writes(w.server).filter(call => call.method === 'POST');
    assert.equal(posts.length, 2);
    assert.equal(posts[1].headers['Idempotency-Key'], posts[0].headers['Idempotency-Key']);
    for (const call of writes(w.server).filter(call => call.method === 'PATCH')) {
      assert.equal(call.url, '/api/owner/salon-applications/' + record.id);
      assert.deepEqual(call.data, { revision: 2, name: 'Studio Plus' });
    }
  });
}
