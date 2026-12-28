const test = require('node:test');
const assert = require('node:assert/strict');
const { loader, hookRuntime, deferred, settle } = require('./support/ui.cjs');
const { serviceErrors, getCategoryName } = loader()('utils/ownerServiceForm');
const errors = patch => serviceErrors({
  serviceName: 'Cut', servicePrice: '50', serviceDuration: '5',
  serviceCategory: '', serviceCategories: [], ...patch,
});

test('service prices and durations accept inclusive limits and whole numbers only', () => {
  assert.deepEqual(errors({}), {});
  assert.deepEqual(errors({ servicePrice: ' 50000 ', serviceDuration: '240' }), {});
  for (const servicePrice of ['49', '50001', '50.5', '1e2', '']) assert.ok(errors({ servicePrice }).price);
  for (const serviceDuration of ['4', '241', '5.5', '']) assert.ok(errors({ serviceDuration }).duration);
});

test('service names are trimmed and a listed category is required when available', () => {
  const serviceCategories = [{ _id: 'a' }];
  assert.ok(errors({ serviceName: ' ab ' }).name);
  assert.ok(errors({ serviceName: 'x'.repeat(101) }).name);
  assert.ok(errors({ serviceCategories, serviceCategory: 'old' }).category);
  assert.deepEqual(errors({ serviceCategories, serviceCategory: 'a' }), {});
  assert.deepEqual(['Cut', { name: 'Trim' }, null].map(getCategoryName), ['Cut', 'Trim', 'Uncategorized']);
});

function photo(photoContent, stillHere = () => true) {
  const { react, mount } = hookRuntime();
  const hook = loader({
    react, 'store/useAuthStore': { getState: () => ({ token: 'token' }) },
    'services/salonApplicationService': { photoContent },
  })('hooks/useStorefrontPreview').default;
  return mount(hook, { applicationId: 'app', assetId: 'photo', account: 'owner', stillHere });
}

test('a failed private storefront preview retries with the authenticated application and photo', async () => {
  let calls = 0;
  const view = photo(async (...args) => {
    assert.deepEqual(args, ['token', 'app', 'photo']);
    if (++calls === 1) throw Error('offline');
    return 'preview';
  });
  const failed = await settle(view);
  assert.equal(failed.failed, true);
  failed.retry();
  assert.equal((await settle(view)).uri, 'preview');
  assert.equal(calls, 2);
});

test('a late storefront preview is discarded after the owner changes', async () => {
  const read = deferred();
  let owner = 'owner';
  const view = photo(() => read.promise, account => account === owner);
  view.render();
  owner = 'other';
  read.resolve('private');
  assert.equal((await settle(view)).uri, '');
});

test('application list resumes drafts and opens only an approved salon in the operating list', () => {
  const { react, mount } = hookRuntime();
  const actions = [];
  const store = state => Object.assign((select = x => x) => select(state), { getState: () => state });
  const hook = loader({
    react, 'react-native': { AppState: { addEventListener: () => ({ remove() {} }) } },
    '@react-navigation/native': { useRoute: () => ({}), useFocusEffect() {},
      useNavigation: () => ({ navigate: (...args) => actions.push(args) }) },
    'store/useAuthStore': store({}), 'store/useSalonApplicationStore': store({ items: [] }),
    'store/useOwnerSalonStore': store({ salons: [{ _id: 'a' }], select: id => actions.push(id) }),
  })('hooks/useSalonApplications').default;
  const { act } = mount(hook).render();
  act({ status: 'DRAFT', id: 'draft' });
  act({ status: 'APPROVED', branchId: 'other' });
  act({ status: 'APPROVED', branchId: 'a' });
  assert.deepEqual(actions, [['OwnerApplicationForm', { applicationId: 'draft' }], 'a', ['OwnerTabs']]);
});
