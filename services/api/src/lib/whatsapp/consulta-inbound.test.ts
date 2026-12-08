import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { fregoConsultaSender } from './consulta-inbound.js';

const frego = '1203925809479385';

describe('fregoConsultaSender', () => {
  it('answers the person who messaged the Frego number', () => {
    assert.equal(
      fregoConsultaSender({
        phoneNumberId: frego,
        fregoPhoneNumberId: frego,
        messages: [{ from: '5519994885914' }],
      }),
      '5519994885914',
    );
  });

  it('ignores a shop number and a status with no message', () => {
    assert.equal(
      fregoConsultaSender({
        phoneNumberId: '1280080331866447',
        fregoPhoneNumberId: frego,
        messages: [{ from: '5519994885914' }],
      }),
      null,
    );
    assert.equal(
      fregoConsultaSender({
        phoneNumberId: frego,
        fregoPhoneNumberId: frego,
        messages: [],
      }),
      null,
    );
  });
});
