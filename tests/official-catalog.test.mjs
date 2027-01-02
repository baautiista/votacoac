import test from 'node:test';
import assert from 'node:assert/strict';
import { setup } from './helpers.mjs';
import actual from '../src/lib/catalogue-2027.json' with { type: 'json' };
import official from '../src/lib/coac-2027-official.json' with { type: 'json' };

const administrator = f => f.call('/api/auth/register', 'POST', { email: 'admin@example.test', name: 'Administrador', password: 'A-long-test-password-52' }, null, { 'oai-authenticated-user-email': 'owner@example.test' });
// A catalogue shaped like the one saved in production before the official draw was loaded.
function savedBeforeDraw() {
  const saved = structuredClone(actual);
  for (const w of official.withdrawn.groups) saved.groups.push({ id: w.groupId, name: w.name, category: w.category, author: '', description: '', imageUrl: '', imageHint: '', locality: '', director: '', source: '', needsReview: false, sourceLabel: w.name });
  const renamed = saved.groups.find(g => g.id === 'coac27-comparsa-012'); renamed.name = 'A caparreo';
  const photo = saved.groups.find(g => g.id === 'coac27-coro-011'); photo.imageUrl = 'https://example.test/coro.jpg';
  saved.groups.find(g => g.id === 'coac27-coro-017').author = '';
  saved.edition.votingOpen = false;
  saved.sessions.push({ phase: 'cuartos', id: 'coac27-cuartos-01', name: 'Cuartos · Sesión 1', location: 'Gran Teatro Falla', date: '24 de enero de 2027', time: '20:00 h', performances: [{ id: 'coac27-cuartos-01-01', groupId: 'coac27-coro-011', actTime: '2027-01-24T19:00:00.000Z' }] });
  return saved;
}

test('official catalogue preview lists changes and references to withdrawn groups; loading keeps edition switches, photos and later phases', async () => {
  const f = setup(savedBeforeDraw()); const owner = await administrator(f); const fan = await f.register();
  assert.equal((await f.call('/api/admin/catalog/official', 'GET', undefined, fan.cookie)).status, 403);
  assert.equal((await f.call('/api/favorites', 'PUT', { groupId: 'coac27-coro-016', favorite: true }, fan.cookie)).status, 200);

  const preview = await f.call('/api/admin/catalog/official', 'GET', undefined, owner.cookie);
  assert.equal(preview.status, 200);
  assert.equal(preview.data.upToDate, false);
  assert.deepEqual(preview.data.withdrawn.map(w => w.id).sort(), official.withdrawn.groups.map(w => w.groupId).sort());
  assert.equal(preview.data.withdrawn.find(w => w.id === 'coac27-coro-016').references.favorites, 1);
  assert.equal(preview.data.referencedWithdrawn, true);
  assert.deepEqual(preview.data.renamed, [{ id: 'coac27-comparsa-012', from: 'A caparreo', to: 'A caraperro' }]);
  assert.equal(preview.data.authors.length, 1);

  assert.equal((await f.call('/api/admin/catalog/official', 'POST', { confirmed: true }, owner.cookie)).status, 409);
  const loaded = await f.call('/api/admin/catalog/official', 'POST', { confirmed: true, acknowledgeReferences: true }, owner.cookie);
  assert.equal(loaded.status, 200);
  const { catalog } = (await f.call('/api/state')).data;
  assert.equal(catalog.groups.length, 120);
  assert.equal(catalog.edition.votingOpen, false);
  assert.equal(catalog.groups.find(g => g.id === 'coac27-coro-011').imageUrl, 'https://example.test/coro.jpg');
  assert.equal(catalog.groups.find(g => g.id === 'coac27-comparsa-012').name, 'A caraperro');
  assert.deepEqual(catalog.sessions.map(s => s.id), [...actual.sessions.map(s => s.id), 'coac27-cuartos-01']);
  assert.equal(f.DB.sqlite.prepare('SELECT COUNT(*) AS count FROM favorites').get().count, 1, 'user data is not deleted');
  assert.equal(f.DB.sqlite.prepare("SELECT COUNT(*) AS count FROM admin_audit WHERE action='catalog.update'").get().count, 1);

  const again = await f.call('/api/admin/catalog/official', 'GET', undefined, owner.cookie);
  assert.equal(again.data.upToDate, true);
  f.DB.sqlite.close();
});
