import type { IpcChannel, IpcRequest } from '../../shared/ipc-contract';
import { boundedString, noPayload, objectOf, type PayloadValidator } from './payload-validation';

/**
 * The validator for every channel's request payload, keyed by channel.
 *
 * The mapped type is what ties the two registries together: a channel added
 * to `IpcContract` with no validator here is a missing-property error, and a
 * validator whose accepted type does not match that channel's request type is
 * a type error on this object. There is no path to registering a handler for
 * a channel whose payload nobody validates.
 */
export type RequestValidators = {
  readonly [C in IpcChannel]: PayloadValidator<IpcRequest<C>>;
};

/**
 * The diagnostic echo takes one non-empty message. The upper bound is small
 * and deliberate: a diagnostic channel has no reason to carry a large
 * payload, and bounding it here means the bound is enforced in the main
 * process rather than trusted of the renderer.
 */
const ECHO_MESSAGE_MAX_LENGTH = 1024;

export const REQUEST_VALIDATORS: RequestValidators = {
  'app:echo': objectOf({
    message: boundedString({ minLength: 1, maxLength: ECHO_MESSAGE_MAX_LENGTH }),
  }),
  // Asking for the versions is the whole request, so anything the renderer
  // sends alongside it is a payload the contract does not describe.
  'app:versions': noPayload,
};
