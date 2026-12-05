import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';

const require = createRequire(import.meta.url);
const { admitNewContact, isWorkContact } = require('../backend/src/services/chatAdmission.cjs');
const agent = { id: 'agent', account_type: 'agent', agency_status: 'approved', is_active: true };
const normal = { ...agent, id: 'ordinary', account_type: 'user', agency_status: 'none' };

function decide(user, listingType, requestedType, fields = {}) {
  const listing = {
    id: 'space', owner_id: 'owner', owner_active: true, owner_is_approved_agent: false,
    status: 'active', legal_hold: false, listing_type: listingType,
    agency_network_consent: true, category: 'parking', ...fields,
  };
  return admitNewContact({
    requesterId: user.id, spaceId: listing.id, requestedType,
    query: async (sql, params) => {
      if (sql.includes('FROM users WHERE')) {
        assert.deepEqual(params, [user.id]);
        assert.match(sql, /FOR SHARE/);
        return { rows: [user] };
      }
      if (sql.includes('WHERE s.id=$1')) {
        assert.deepEqual(params, [listing.id]);
        assert.match(sql, /FOR SHARE OF s,u/);
        return { rows: [listing] };
      }
      if (sql.includes('to_regclass')) return { rows: [{ ready: false }] };
      if (/WHERE s.owner_id=|FROM agency_network_unlocks/.test(sql)) return { rows: [] };
      throw new Error('Unexpected admission query');
    },
  });
}

for (const listingType of ['wanted', 'offer']) {
  test(`ordinary user can contact an ${listingType}`, async () => {
    assert.equal((await decide(normal, listingType, 'personal')).chatType, 'personal');
  });
}
test('agent can contact an offer as an ordinary tenant', async () => {
  assert.equal((await decide(agent, 'offer', 'personal', { agency_network_consent: false })).chatType, 'personal');
});
test('new personal contact follows the closed-listing rule shown on the details page', async () => {
  for (const user of [agent, normal]) {
    await assert.rejects(decide(user, 'offer', 'personal', {status:'rented'}), {code:'CONTACT_DENIED'});
  }
});
test('all supported request categories require work admission for an agent', async () => {
  for (const category of ['parking','storage','warehouse','shop','land','garden','villa','residential','other']) {
    assert.ok(isWorkContact(agent, 'wanted', 'personal'));
    await assert.rejects(decide(agent, 'wanted', 'personal', { category }), { code: 'AGENCY_CONTACT_DENIED' });
  }
});
test('a revoked agent cannot start work contact', async () => {
  await assert.rejects(decide({ ...agent, agency_status: 'rejected' }, 'wanted', 'personal'), { status: 403 });
});
test('ordinary admission enforces ownership, legal hold and account activity', async () => {
  await assert.rejects(decide(normal, 'offer', 'personal', { owner_id: normal.id }), { status: 400 });
  await assert.rejects(decide(normal, 'offer', 'personal', { legal_hold: true }), { status: 403 });
  await assert.rejects(decide(normal, 'offer', 'personal', { owner_active: false }), { status: 403 });
  await assert.rejects(decide({ ...normal, is_active: false }, 'offer', 'personal'), { status: 403 });
});
