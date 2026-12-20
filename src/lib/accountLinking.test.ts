import test from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyLoginIdentifier,
  getSyntheticEmailForUsername,
  inspectLinkedProviders,
  isSyntheticLocalEmail,
  isUnverifiedAdminEmailAccount,
  isValidUsername,
  sanitizeUsernameInput,
} from './accountLinking';

test('sanitizeUsernameInput normalizes and strips disallowed characters', () => {
  assert.equal(sanitizeUsernameInput('  Ahmed_Hamam! '), 'ahmed_hamam');
  assert.equal(sanitizeUsernameInput('User.Name-99'), 'user.name-99');
  assert.equal(isValidUsername('ab'), false);
  assert.equal(isValidUsername('ahmed_99'), true);
});

test('inspectLinkedProviders accurately detects Google and password linking and prefers real email', () => {
  const googleOnly = inspectLinkedProviders([{ providerId: 'google.com', email: 'ahmed@gmail.com' }], 'ahmed@gmail.com');
  assert.equal(googleOnly.hasGoogle, true);
  assert.equal(googleOnly.hasPassword, false);
  assert.equal(googleOnly.isSyntheticEmail, false);

  const both = inspectLinkedProviders(
    [{ providerId: 'google.com', email: 'ahmed@gmail.com' }, { providerId: 'password', email: 'ahmed@gmail.com' }],
    'ahmed@gmail.com'
  );
  assert.equal(both.hasGoogle, true);
  assert.equal(both.hasPassword, true);

  const syntheticWithGoogle = inspectLinkedProviders(
    [{ providerId: 'password' }, { providerId: 'google.com', email: 'owner@gmail.com' }],
    getSyntheticEmailForUsername('bolt_user')
  );
  assert.equal(syntheticWithGoogle.email, 'owner@gmail.com');
  assert.equal(syntheticWithGoogle.isSyntheticEmail, false);

  const synthetic = inspectLinkedProviders(
    [{ providerId: 'password' }],
    getSyntheticEmailForUsername('bolt_user')
  );
  assert.equal(synthetic.hasGoogle, false);
  assert.equal(synthetic.hasPassword, true);
  assert.equal(isSyntheticLocalEmail(synthetic.email), true);
});

test('classifyLoginIdentifier distinguishes email, @username, username, and invalid input', () => {
  assert.deepEqual(classifyLoginIdentifier('Ahmed@Gmail.com'), {
    kind: 'email',
    value: 'ahmed@gmail.com',
  });
  assert.deepEqual(classifyLoginIdentifier('@Ahmed_2026'), {
    kind: 'username',
    value: 'ahmed_2026',
  });
  assert.deepEqual(classifyLoginIdentifier('Ahmed_2026'), {
    kind: 'username',
    value: 'ahmed_2026',
  });
  assert.equal(classifyLoginIdentifier('a').kind, 'invalid');
  assert.equal(classifyLoginIdentifier('@a').kind, 'invalid');
  assert.equal(classifyLoginIdentifier('bad@email').kind, 'invalid');
});

test('isUnverifiedAdminEmailAccount detects duplicate unverified accounts sharing admin email', () => {
  assert.equal(isUnverifiedAdminEmailAccount('ahmedhamamm1000@gmail.com', false, 'ahmedhamamm1000@gmail.com'), true);
  assert.equal(isUnverifiedAdminEmailAccount('AhmedHamamm1000@Gmail.com', false, 'ahmedhamamm1000@gmail.com'), true);
  assert.equal(isUnverifiedAdminEmailAccount('ahmedhamamm1000@gmail.com', true, 'ahmedhamamm1000@gmail.com'), false);
  assert.equal(isUnverifiedAdminEmailAccount('other@gmail.com', false, 'ahmedhamamm1000@gmail.com'), false);
});
