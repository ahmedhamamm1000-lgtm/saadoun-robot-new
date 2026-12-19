import test from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyLoginIdentifier,
  getSyntheticEmailForUsername,
  inspectLinkedProviders,
  isSyntheticLocalEmail,
  isValidUsername,
  sanitizeUsernameInput,
} from './accountLinking';

test('sanitizeUsernameInput normalizes and strips disallowed characters', () => {
  assert.equal(sanitizeUsernameInput('  Ahmed_Hamam! '), 'ahmed_hamam');
  assert.equal(sanitizeUsernameInput('User.Name-99'), 'user.name-99');
  assert.equal(isValidUsername('ab'), false);
  assert.equal(isValidUsername('ahmed_99'), true);
});

test('inspectLinkedProviders accurately detects Google and password linking', () => {
  const googleOnly = inspectLinkedProviders([{ providerId: 'google.com' }], 'ahmed@gmail.com');
  assert.equal(googleOnly.hasGoogle, true);
  assert.equal(googleOnly.hasPassword, false);
  assert.equal(googleOnly.isSyntheticEmail, false);

  const both = inspectLinkedProviders(
    [{ providerId: 'google.com' }, { providerId: 'password' }],
    'ahmed@gmail.com'
  );
  assert.equal(both.hasGoogle, true);
  assert.equal(both.hasPassword, true);

  const synthetic = inspectLinkedProviders(
    [{ providerId: 'password' }],
    getSyntheticEmailForUsername('bolt_user')
  );
  assert.equal(synthetic.hasGoogle, false);
  assert.equal(synthetic.hasPassword, true);
  assert.equal(isSyntheticLocalEmail(synthetic.email), true);
});

test('classifyLoginIdentifier distinguishes email, username, and invalid input', () => {
  assert.deepEqual(classifyLoginIdentifier('Ahmed@Gmail.com'), {
    kind: 'email',
    value: 'ahmed@gmail.com',
  });
  assert.deepEqual(classifyLoginIdentifier('Ahmed_2026'), {
    kind: 'username',
    value: 'ahmed_2026',
  });
  assert.equal(classifyLoginIdentifier('a').kind, 'invalid');
  assert.equal(classifyLoginIdentifier('bad@email').kind, 'invalid');
});
