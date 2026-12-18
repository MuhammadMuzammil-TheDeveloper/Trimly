import { create } from 'zustand';

import useAuthStore from './useAuthStore';
import service, { classify, isAmbiguous } from '../services/salonApplicationService';
import { requestId } from '../services/apiRequest';
import { accountOf } from '../utils/bookingUtils';
import { messageOf } from '../utils/responseUtils';
import { MAX_GALLERY, STATUS } from '../utils/salonApplication';

// The owner's salon applications. Nothing here runs on mount: a draft is created only by
// begin(), which a deliberate tap calls. Writes (save, upload, submit) run one at a time.
// Each one remembers the account, session and application it was requested for, checks
// again before it runs and after every await, and is dropped if any of them changed.
let listPending = null;
let chain = Promise.resolve();
let creation = null;      // { key, body, uncertain } kept until a creation attempt is settled
let submitting = null;    // { id, run }
let opened = 0;
let attemptSeq = 0;       // ids an unresolved create so a decision can be bound to that exact attempt
let listSeq = 0;         // newest list request; an older answer is ignored
let dataVersion = 0;      // bumps on every adopted write or detail, so older reads can be told apart
const added = new Map();  // id -> dataVersion when a row was adopted locally
let generation = 0;       // bumps on sign-out or account change

const empty = { items: [], loaded: false, loading: false, error: '', recovery: null,
  current: null, currentError: '', busy: '', conflict: null, conflictFailed: false };

const session = () => ({ token: useAuthStore.getState().token, account: accountOf(useAuthStore.getState()) });
const enqueue = task => { const run = chain.then(task, task); chain = run.catch(() => {}); return run; };
const stale = () => Object.assign(new Error('This action was cancelled because the application or account changed.'), { stale: true });
const denied = message => Object.assign(new Error(message), { denied: true });
const EDITABLE = [STATUS.DRAFT, STATUS.REJECTED];
const newer = (next, base) => Number.isInteger(next.revision) && Number.isInteger(base.revision) && next.revision > base.revision;
const older = (next, base) => Number.isInteger(next.revision) && Number.isInteger(base.revision) && next.revision < base.revision;
const known = app => !!app?.id && Number.isInteger(app.revision) && app.status !== STATUS.UNKNOWN;

const useSalonApplicationStore = create((set, get) => {
  // A listed draft counts only if the server bound our key to it (the real backend does not echo it).
  const echoed = async attempt => {
    try {
      const items = await get().load();
      const hit = (items || []).find(item => item.requestKey && item.requestKey === attempt.key);
      return hit && known(hit) ? hit : null;
    } catch { return null; }
  };
  const mine = account => accountOf(useAuthStore.getState()) === account;
  // Captured when the action is requested.
  // `expect` is the application the caller meant; a different open one cancels the action.
  const intent = expect => { const id = get().current?.id || ''; return { ...session(), gen: generation, id, mismatch: !!expect && expect !== id }; };
  const alive = ctx => mine(ctx.account) && generation === ctx.gen && !!ctx.id && get().current?.id === ctx.id;
  const guard = ctx => { if (!alive(ctx)) throw stale(); };

  const upsert = app => {
    dataVersion += 1; added.set(app.id, dataVersion);
    set(state => ({
      items: state.items.some(item => item.id === app.id)
        ? state.items.map(item => (item.id === app.id && !older(app, item) ? app : item)) : [app, ...state.items],
    }));
  };
  // A copy older than the one already shown never replaces it (status, permissions and revision stay together).
  const adopt = app => {
    const shown = get().current;
    if (shown?.id === app.id && older(app, shown)) return shown;
    upsert(app); set({ current: app, conflict: null, conflictFailed: false, currentError: '' }); return app;
  };
  const editableNow = base => {
    if (!Number.isInteger(base.revision)) throw denied('The application version is unknown. Reload it first.');
    if (!EDITABLE.includes(base.status) || base.canEdit === false) throw denied('The server does not allow edits to this application right now.');
  };

  // The server copy of one application, for a conflict. A wrong or failed read is shown as such.
  const readConflict = async ctx => {
    try {
      const server = await service.get(session().token, ctx.id);
      if (alive(ctx)) set({ conflict: server, conflictFailed: false });
    } catch {
      if (alive(ctx)) set({ conflict: null, conflictFailed: true });
    }
  };

  return {
    ...empty,

    load: () => {
      const { token, account } = session();
      if (!token) return Promise.resolve();
      // Share a request only if nothing changed since it started; otherwise ask again.
      if (listPending?.account === account && listPending.gen === generation && listPending.ver === dataVersion) return listPending.run;
      const gen = generation;
      const ver = dataVersion;
      const seq = ++listSeq;
      const fresh = () => mine(account) && generation === gen;
      set({ loading: true, error: '' });
      const run = service.list(token)
        .then(items => {
          if (!fresh() || seq !== listSeq) return null;   // a newer request or another account owns the state now
          const have = new Map(get().items.map(item => [item.id, item]));
          const seen = new Set();
          const merged = items.map(item => {
            seen.add(item.id);
            const old = have.get(item.id);
            if (!old) return item;
            if (older(item, old)) return old;             // a stale summary never undoes newer work
            if (!item.detail && old.detail && item.revision === old.revision) {
              return { ...old, status: item.status, rejectionReason: item.rejectionReason, canEdit: item.canEdit, canSubmit: item.canSubmit };
            }
            return item;
          });
          // A row adopted after this request began may be missing from its answer; older rows that are absent are gone.
          const kept = get().items.filter(item => !seen.has(item.id) && (added.get(item.id) || 0) > ver);
          const rows = [...kept, ...merged];
          set({ items: rows, loading: false, loaded: true, error: '' });
          return rows;
        })
        .catch(error => {
          if (fresh() && seq === listSeq) set({ loading: false, loaded: false, error: messageOf(error, 'Your applications could not be loaded.') });
          return null;
        })
        .finally(() => { if (listPending?.run === run) listPending = null; });
      listPending = { account, gen, ver, run };
      return run;
    },

    open: async id => {
      const { token, account } = session();
      const gen = generation;
      const mark = ++opened;
      const fresh = () => mine(account) && generation === gen && mark === opened;
      set({ currentError: '', conflict: null, conflictFailed: false, ...(get().current?.id === id ? {} : { current: null }) });
      try {
        const app = await service.get(token, id);
        if (!fresh()) throw stale();                 // a superseded read returns nothing usable
        return adopt(app);
      } catch (error) {
        if (error.stale) throw error;
        if (fresh()) set({ currentError: messageOf(error, 'The application could not be loaded.') });
        throw error;
      }
    },

    close: () => { opened += 1;  set({ current: null, currentError: '', conflict: null, conflictFailed: false }); },

    // Creates the one draft for a deliberate start. After a lost reply the outcome stays
    // uncertain, and only that same key and original body may settle it: recover() replays them.
    // A different form never silently inherits an unresolved attempt: it must recover or discard.
    begin: async (fields, options = {}) => {
      if (get().busy) return null;
      const { token, account } = session();
      const gen = generation;
      const mark = opened;                         // the form that asked; a close or another open changes it
      const fresh = () => mine(account) && generation === gen;
      const body = JSON.stringify(fields);
      if (creation?.uncertain) {
        if (options.discardId && options.discardId === creation.id) { creation = null; set({ recovery: null }); }   // consumed exactly once
        else if (options.formId && creation.formId === options.formId && creation.account === account) return get().recover({ adopt: true });
        else {   // another form, or no form identity: a matching name or body is never enough
          throw Object.assign(new Error('An earlier new salon could not be confirmed yet. Check it first, or start a new one.'), { recoveryRequired: true });
        }
      }
      set({ busy: 'creating' });
      let attempt = null;
      // A confirmed create that arrives after the form is gone is listed, never opened.
      const late = app => { creation = null; set({ recovery: null }); upsert(app); return Object.assign(stale(), { created: app }); };
      try {
        if (!creation || creation.body !== body) creation = { key: 'app-' + requestId(), body, uncertain: false, formId: options.formId || '', name: String(fields?.name || ''), account, id: ++attemptSeq };
        attempt = creation;
        const app = await service.create(token, fields, attempt.key);
        if (!fresh() || creation !== attempt) throw stale();
        if (app.status !== STATUS.DRAFT || !known(app)) {   // a brand-new key must give a new draft
          throw Object.assign(new Error('The server returned an unexpected record.'), { unconfirmed: true });
        }
        if (opened !== mark) throw late(app);
        creation = null; set({ recovery: null });
        return adopt(app);
      } catch (error) {
        if (error.stale || (error.unconfirmed && !attempt)) throw error;
        if (!fresh() || creation !== attempt) throw stale();   // a stale attempt never touches newer state
        if (error.unconfirmed || isAmbiguous(error)) {
          attempt.uncertain = true; error.unconfirmed = true;
          set({ recovery: { formId: attempt.formId, name: attempt.name, id: attempt.id } });
          const hit = await echoed(attempt);
          if (hit && fresh() && creation === attempt) { if (opened !== mark) throw late(hit); creation = null; set({ recovery: null }); return adopt(hit); }
          if (!fresh() || creation !== attempt) throw stale();
        } else { creation = null; set({ recovery: null }); }
        throw error;
      } finally {
        if (get().busy === 'creating') set({ busy: '' });
      }
    },

    // Explicit recovery of an uncertain create: same key, same original body, nothing else.
    // The server may answer with the record's current state. Only a valid answer settles it.
    recover: async (options = {}) => {
      const attempt = creation;
      if (!attempt?.uncertain || get().busy && !options.adopt) return null;
      const mark = opened;
      const { token, account } = session();
      const gen = generation;
      const fresh = () => mine(account) && generation === gen && creation === attempt;
      const prior = get().busy;
      set({ busy: 'recovering' });
      try {
        let app = await echoed(attempt);
        if (!fresh()) throw stale();
        if (!app) app = await service.create(token, JSON.parse(attempt.body), attempt.key);
        if (!fresh()) throw stale();
        if (!known(app)) throw Object.assign(new Error('The server returned an unexpected record.'), { unconfirmed: true });
        creation = null; set({ recovery: null });
        if (options.adopt && opened === mark) return adopt(app);
        upsert(app);                                       // listed for this owner; no other form's record is touched
        if (options.adopt) throw Object.assign(stale(), { created: app });
        return app;
      } catch (error) {
        if (error.stale) throw error;
        if (!fresh()) throw stale();
        if (error.unconfirmed || isAmbiguous(error)) error.unconfirmed = true;
        else { creation = null; set({ recovery: null }); }   // a definite refusal ends the attempt
        throw error;
      } finally {
        if (get().busy === 'recovering') set({ busy: prior === 'creating' ? prior : '' });
      }
    },

    // The owner chose not to recover: forget the unresolved attempt (a later create uses a new key).
    discardRecovery: () => { creation = null; set({ recovery: null }); },

    save: (fields, applicationId) => {
      const ctx = intent(applicationId);
      if (ctx.mismatch) return Promise.reject(stale());
      if (!ctx.id) return Promise.reject(new Error('Open an application first.'));
      return enqueue(async () => {
        guard(ctx);
        const base = get().current;
        editableNow(base);
        if (!Object.keys(fields).length) return base;
        set({ busy: 'saving' });
        try {
          let app = await service.save(session().token, ctx.id, base.revision, fields);
          if (app.id !== ctx.id) throw new Error('The server answered for a different application.');
          if (!newer(app, base)) {   // no proof of a newer revision: trust only a fresh read
            guard(ctx);
            app = await service.get(session().token, ctx.id);
            if (!newer(app, base)) throw Object.assign(new Error('The server did not confirm the save.'), { unconfirmed: true });
          }
          guard(ctx);
          return adopt(app);
        } catch (error) {
          if (classify(error) === 'STALE' && alive(ctx)) await readConflict(ctx);
          throw error;
        } finally {
          if (mine(ctx.account) && generation === ctx.gen) set({ busy: '' });
        }
      });
    },

    // One file per call, in order. The reply is verified by the service (same application,
    // purpose, stored asset, newer revision). After an uncertain outcome the detail is read and
    // shown, but the upload is never reported as done and never re-sent automatically.
    upload: (asset, purpose = 'STOREFRONT', applicationId) => {
      const ctx = intent(applicationId);
      if (ctx.mismatch) return Promise.reject(stale());
      if (!ctx.id) return Promise.reject(new Error('Open an application first.'));
      return enqueue(async () => {
        guard(ctx);
        const base = get().current;
        editableNow(base);
        if (purpose === 'GALLERY' && base.photos?.gallery?.length >= MAX_GALLERY) {
          throw Object.assign(new Error('The gallery is full (8 photos). Remove one first.'), { denied: true });
        }
        set({ busy: 'uploading' });
        try {
          const { application } = await service.uploadPhoto(session().token, ctx.id, { asset, purpose, revision: base.revision });
          guard(ctx);
          return adopt(application);
        } catch (error) {
          if (classify(error) === 'STALE' && alive(ctx)) await readConflict(ctx);
          else if ((isAmbiguous(error) || error.unconfirmed) && alive(ctx)) {
            try {
              const seen = await service.get(session().token, ctx.id);
              if (alive(ctx) && seen.revision >= base.revision) adopt(seen);
            } catch { /* leave what is shown */ }
            error.unconfirmed = true;
          }
          throw error;
        } finally {
          if (mine(ctx.account) && generation === ctx.gen) set({ busy: '' });
        }
      });
    },

    // Removes one stored photo. Success needs a newer revision that no longer lists the asset.
    removePhoto: (assetId, applicationId) => {
      const ctx = intent(applicationId);
      if (ctx.mismatch) return Promise.reject(stale());
      if (!ctx.id) return Promise.reject(new Error('Open an application first.'));
      return enqueue(async () => {
        guard(ctx);
        const base = get().current;
        editableNow(base);
        set({ busy: 'removing' });
        try {
          const app = await service.removePhoto(session().token, ctx.id, assetId, base.revision);
          guard(ctx);
          const listed = p => !!p && [p.storefront, p.cover, ...(p.gallery || [])].some(x => x?.assetId === assetId);
          if (app.id !== ctx.id || !newer(app, base) || !app.photosKnown || listed(app.photos)) {
            throw Object.assign(new Error('The server did not confirm the removal.'), { unconfirmed: true });
          }
          return adopt(app);
        } catch (error) {
          if (classify(error) === 'STALE' && alive(ctx)) await readConflict(ctx);
          else if ((isAmbiguous(error) || error.unconfirmed) && alive(ctx)) {
            try { const seen = await service.get(session().token, ctx.id); if (alive(ctx) && seen.revision >= base.revision) adopt(seen); } catch { /* keep */ }
            error.unconfirmed = true;
          }
          throw error;
        } finally {
          if (mine(ctx.account) && generation === ctx.gen) set({ busy: '' });
        }
      });
    },

    // Success means the same application is now PENDING on a newer revision.
    submit: applicationId => {
      const ctx = intent(applicationId);
      if (ctx.mismatch) return Promise.reject(stale());
      if (!ctx.id) return Promise.reject(new Error('Open an application first.'));
      if (submitting?.id === ctx.id) return submitting.run;
      const confirmed = (app, base) => app.id === base.id && app.status === STATUS.PENDING && newer(app, base);
      const run = enqueue(async () => {
        guard(ctx);
        const base = get().current;
        editableNow(base);
        if (base.canSubmit === false) {   // may be stale: trust only a fresh read
          let fresh = null;
          try { fresh = await service.get(session().token, ctx.id); } catch { /* fall through */ }
          guard(ctx);
          if (fresh && fresh.revision >= base.revision) adopt(fresh);
          if (!fresh || fresh.canSubmit === false) {
            throw Object.assign(denied('The server says this application cannot be submitted yet. Check what is missing.'), { missingFields: fresh?.missingFields || [] });
          }
        }
        const live = get().current;
        set({ busy: 'submitting' });
        try {
          const app = await service.submit(session().token, ctx.id, live.revision);
          if (confirmed(app, live)) { guard(ctx); return adopt(app); }
          throw Object.assign(new Error('The server did not confirm the submission.'), { unconfirmed: true });
        } catch (error) {
          if (error.stale || error.denied) throw error;
          if (isAmbiguous(error) || error.unconfirmed) {
            try {   // a recovery read counts only for this application, PENDING, on a newer revision
              guard(ctx);
              const app = await service.get(session().token, ctx.id);
              if (confirmed(app, live) && alive(ctx)) return adopt(app);
            } catch { /* still unknown */ }
            error.unconfirmed = true;
          }
          throw error;
        } finally {
          if (mine(ctx.account) && generation === ctx.gen) set({ busy: '' });
        }
      }).finally(() => { if (submitting?.run === run) submitting = null; });
      submitting = { id: ctx.id, run };
      return run;
    },

    // Keep my edits on top of the newer server copy, or drop them for it.
    resolveConflict: keepMine => {
      const server = get().conflict;
      if (server) adopt(server);
      return keepMine;
    },
    reloadConflict: async () => { const ctx = intent(); if (ctx.id) await readConflict(ctx); },

    reset: () => {
      generation += 1; opened += 1; listSeq += 1; dataVersion += 1; added.clear();
      listPending = null; chain = Promise.resolve(); creation = null; submitting = null;
      set(empty);
    },
  };
});

useAuthStore.subscribe?.((state, previous) => {
  if (accountOf(state) !== accountOf(previous)) useSalonApplicationStore.getState().reset();
});

export default useSalonApplicationStore;
