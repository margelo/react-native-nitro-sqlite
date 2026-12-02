import { expect } from 'chai'

export async function expectRejection(
  operation: Promise<unknown>,
  message?: string | RegExp,
): Promise<void> {
  let rejected = false
  try {
    await operation
  } catch (error) {
    rejected = true
    if (typeof message === 'string') expect(String(error)).to.contain(message)
    else if (message) expect(String(error)).to.match(message)
  }
  expect(rejected, 'Expected the operation to reject').to.equal(true)
}
