/**
 * The boundary validators for inbound IPC payloads.
 *
 * These run in the main process, on the untrusted value the renderer sent,
 * before any handler body sees it. Types are erased at runtime, so the
 * request type of a channel proves nothing about what actually arrives: a
 * compromised or simply buggy renderer can send anything the structured
 * clone algorithm can carry. Every channel therefore has a validator here,
 * and the mapped type over `IpcChannel` makes a channel with no validator a
 * compile error.
 *
 * Hand-written rather than schema-library-driven: the repository has no
 * validation library in its dependencies, and the payloads this task needs
 * are small enough that a few combinators cost less than a new runtime
 * dependency shipped into both processes. A schema library can replace the
 * combinators below without touching a single call site, because the
 * registrar only ever sees `PayloadValidator`.
 */

/** The outcome of validating one value: the accepted value, or the reason. */
export type ValidationOutcome<T> =
  { readonly ok: true; readonly value: T } | { readonly ok: false; readonly reason: string };

/** Validates one untrusted value and narrows it to `T`. */
export type PayloadValidator<T> = (raw: unknown) => ValidationOutcome<T>;

const invalid = (reason: string): ValidationOutcome<never> => ({ ok: false, reason });

/**
 * A short description of a rejected value for the failure message. It names
 * the type only, never the value, so a rejection cannot echo renderer data
 * back out through a log line.
 */
const describe = (value: unknown): string => {
  if (value === null) {
    return 'null';
  }
  if (Array.isArray(value)) {
    return 'an array';
  }
  return typeof value;
};

/**
 * A structured clone of a renderer object arrives as a plain object. Anything
 * with a different prototype (a class instance, an array, a `Map`) is not a
 * payload shape this app accepts, and refusing it also refuses an attempt to
 * smuggle a `__proto__` or accessor-bearing object through the boundary.
 */
const isPlainObject = (value: unknown): value is Record<string, unknown> => {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const prototype = Object.getPrototypeOf(value) as unknown;
  return prototype === Object.prototype || prototype === null;
};

export interface BoundedStringOptions {
  readonly minLength: number;
  readonly maxLength: number;
}

/**
 * A string of a bounded length. Every renderer-supplied string is bounded,
 * so no channel can be handed an unbounded allocation.
 */
export const boundedString =
  ({ minLength, maxLength }: BoundedStringOptions): PayloadValidator<string> =>
  (raw) => {
    if (typeof raw !== 'string') {
      return invalid(`expected a string, received ${describe(raw)}`);
    }
    if (raw.length < minLength) {
      return invalid(`expected at least ${minLength} character(s), received ${raw.length}`);
    }
    if (raw.length > maxLength) {
      return invalid(`expected at most ${maxLength} character(s), received ${raw.length}`);
    }
    return { ok: true, value: raw };
  };

/** One validator per declared field of `T`. */
type FieldValidators<T> = { readonly [K in keyof T]-?: PayloadValidator<T[K]> };

/**
 * An object with exactly the declared fields. An undeclared property is a
 * rejection rather than something quietly dropped, so a payload that does not
 * match the contract never reaches a handler, and the accepted value is
 * rebuilt field by field rather than passed through.
 */
export const objectOf =
  <T extends Record<string, unknown>>(fields: FieldValidators<T>): PayloadValidator<T> =>
  (raw) => {
    if (!isPlainObject(raw)) {
      return invalid(`expected an object, received ${describe(raw)}`);
    }

    const declared = Object.keys(fields);
    for (const key of Object.keys(raw)) {
      if (!declared.includes(key)) {
        return invalid(`unexpected property "${key}"`);
      }
    }

    const accepted: Record<string, unknown> = {};
    for (const key of declared) {
      const outcome = fields[key as keyof T](raw[key]);
      if (!outcome.ok) {
        return invalid(`property "${key}": ${outcome.reason}`);
      }
      accepted[key] = outcome.value;
    }

    return { ok: true, value: accepted as T };
  };

/**
 * No payload at all, for a channel whose request is `void`.
 *
 * Accepts only `undefined`, which is what the registrar hands a validator
 * when the call carried no request argument. A channel that asks for nothing
 * is still validated rather than skipped: without this, "no request" would
 * have to mean "accept anything", and the one place every inbound payload is
 * checked would have a hole in it.
 */
export const noPayload: PayloadValidator<void> = (raw) => {
  if (raw !== undefined) {
    return invalid(`expected no payload, received ${describe(raw)}`);
  }
  return { ok: true, value: undefined };
};
