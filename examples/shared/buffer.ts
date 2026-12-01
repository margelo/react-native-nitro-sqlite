import { Buffer } from 'buffer'

// The portable Buffer package predates Node's base64url spelling. MikroORM uses
// that spelling for cursors; its decoder already accepts the URL-safe alphabet.
if (!Buffer.isEncoding('base64url')) {
  const toString = Buffer.prototype.toString
  Buffer.prototype.toString = function (
    this: Buffer,
    encoding?: string,
    start?: number,
    end?: number,
  ) {
    if (encoding !== 'base64url')
      return toString.call(this, encoding, start, end)
    return toString
      .call(this, 'base64', start, end)
      .replaceAll('+', '-')
      .replaceAll('/', '_')
      .replace(/[=]+$/, '')
  }
  Buffer.from = new Proxy(Buffer.from, {
    apply(target, receiver, arguments_) {
      if (arguments_[1] === 'base64url') arguments_[1] = 'base64'
      return Reflect.apply(target, receiver, arguments_)
    },
  })
  Buffer.byteLength = new Proxy(Buffer.byteLength, {
    apply(target, receiver, arguments_) {
      if (arguments_[1] === 'base64url') arguments_[1] = 'base64'
      return Reflect.apply(target, receiver, arguments_)
    },
  })
  const isEncoding = Buffer.isEncoding
  Buffer.isEncoding = (encoding) =>
    encoding === 'base64url' || isEncoding(encoding)
}

export { Buffer }
