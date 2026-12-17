/**
 * Minimal base class mirroring Shiru's reference extension.
 * @typedef {import('../index.d.ts').TorrentSource} TorrentSource
 */

/**
 * @implements {TorrentSource}
 */
export default class AbstractSource {
  /** @type {import('../index.d.ts').SearchFunction} */
  single (options) {
    throw new Error('Source does not implement method #single()')
  }

  /** @type {import('../index.d.ts').SearchFunction} */
  batch (options) {
    throw new Error('Source does not implement method #batch()')
  }

  /** @type {import('../index.d.ts').SearchFunction} */
  movie (options) {
    throw new Error('Source does not implement method #movie()')
  }

  /** @returns {Promise<boolean>} */
  async validate () {
    throw new Error('Source does not implement method #validate()')
  }
}
