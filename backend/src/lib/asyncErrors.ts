/**
 * Express 4 مش بيلقط `throw` جوه async handler: الـPromise المرفوضة بتفضل
 * من غير معالج، فالعملية كلها بتقع ومفيش أي رد للعميل. الملف ده بيلف كل
 * handler مرة واحدة على مستوى الـLayer، فالـreject بيتحوّل لـ`next(err)`
 * ويوصل للـerror middleware بدل ما يقتل السيرفر.
 *
 * الاعتماد على `Layer.prototype.handle` هو نفس اللي `express-async-errors`
 * بيعمله، والبديل كان تعديل ٤٣ handler بإيد واحدة واحدة.
 */

type Handler = ((...args: unknown[]) => unknown) & { __asyncWrapped?: boolean };

// eslint-disable-next-line @typescript-eslint/no-var-requires
const Layer = require('express/lib/router/layer');

const wrapped = new WeakMap<object, Handler>();

function wrap(fn: Handler): Handler {
  if (typeof fn !== 'function' || fn.__asyncWrapped) return fn;

  // error middleware (٤ وسائط) بيتساب زي ما هو.
  if (fn.length === 4) return fn;

  const patched = function (this: unknown, ...args: unknown[]) {
    const next = args[2] as ((err?: unknown) => void) | undefined;
    try {
      const result = fn.apply(this, args);
      if (result && typeof (result as Promise<unknown>).then === 'function') {
        (result as Promise<unknown>).catch((err) => {
          if (typeof next === 'function') next(err);
          else throw err;
        });
      }
      return result;
    } catch (err) {
      if (typeof next === 'function') {
        next(err);
        return undefined;
      }
      throw err;
    }
  } as Handler;

  patched.__asyncWrapped = true;
  return patched;
}

let installed = false;

export function installAsyncErrorHandling(): void {
  if (installed) return;
  installed = true;

  Object.defineProperty(Layer.prototype, 'handle', {
    configurable: true,
    enumerable: true,
    get(this: object) {
      return wrapped.get(this);
    },
    set(this: object, fn: Handler) {
      wrapped.set(this, wrap(fn));
    },
  });
}

installAsyncErrorHandling();
