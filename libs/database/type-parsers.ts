import { CustomTypesConfig, types } from 'pg';

type TypeParser<I, T> = (value: I) => T;

const timestampOid: number = types.builtins.TIMESTAMP;
const int8Oid: number = types.builtins.INT8;
const wallTime = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}(\.\d+)?$/;
const parseTimestamp = types.getTypeParser(timestampOid, 'text');

// 'infinity', '-infinity' and BC dates keep node-pg's parsing.
const parseTimestampAsUtc = (value: string) =>
  wallTime.test(value)
    ? new Date(`${value.replace(' ', 'T')}Z`)
    : parseTimestamp(value);

function getTypeParser<T>(
  oid: number,
  format?: 'text',
): TypeParser<string, T | string>;
function getTypeParser<T>(
  oid: number,
  format: 'binary',
): TypeParser<Buffer, T | string>;
function getTypeParser(oid: number, format: 'text' | 'binary' = 'text') {
  if (format === 'binary') return types.getTypeParser(oid, 'binary');
  if (oid === timestampOid) return parseTimestampAsUtc;
  if (oid === int8Oid) return Number;
  return types.getTypeParser(oid, 'text');
}

// node-pg parses TIMESTAMP in the process's time zone and INT8 as a string:
// https://github.com/brianc/node-pg-types/blob/v2.2.0/lib/textParsers.js#L167-L175
export const typeParsers: CustomTypesConfig = { getTypeParser };
