import { PG_UNIQUE_VIOLATION, isUniqueViolation } from './unique-violation';

describe('isUniqueViolation', () => {
  it('is true for an error with the Postgres unique-violation code', () => {
    const error = Object.assign(new Error('insert failed'), { code: '23505' });

    expect(isUniqueViolation(error)).toBe(true);
  });

  it('is false for an error with only a "duplicate key value" message', () => {
    const error = new Error('duplicate key value violates unique constraint');

    expect(isUniqueViolation(error)).toBe(false);
  });

  it('is false for an error with another Postgres code', () => {
    const error = Object.assign(new Error('fk'), { code: '23503' });

    expect(isUniqueViolation(error)).toBe(false);
  });

  it('is true for a plain object carrying the code', () => {
    expect(isUniqueViolation({ code: '23505' })).toBe(true);
  });

  it.each([null, undefined, '23505', 23505])(
    'is false for the non-object %p',
    (value) => {
      expect(isUniqueViolation(value)).toBe(false);
    },
  );

  it('exports the code it matches', () => {
    expect(PG_UNIQUE_VIOLATION).toBe('23505');
  });
});
