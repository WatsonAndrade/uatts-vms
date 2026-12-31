declare module 'onvif' {
  type Callback<T = unknown> = (err: Error | null, result: T) => void

  export class Cam {
    hostname: string
    port: number
    constructor(
      options: { hostname: string; port?: number; username?: string; password?: string; timeout?: number },
      callback: (this: Cam, err: Error | null) => void,
    )
    profiles?: Array<{ name: string; $: { token: string } }>
    getDeviceInformation(cb: Callback<{ manufacturer: string; model: string }>): void
    getStreamUri(opts: { protocol: string; profileToken?: string }, cb: Callback<{ uri: string }>): void
    continuousMove(opts: { x?: number; y?: number; zoom?: number; profileToken?: string }, cb?: Callback): void
    getPresets(opts: { profileToken?: string }, cb: Callback<Record<string, string | number>>): void
    setPreset(opts: { profileToken?: string; presetName: string }, cb: Callback): void
    gotoPreset(opts: { profileToken?: string; preset: string }, cb: Callback): void
    removePreset(opts: { profileToken?: string; presetToken: string }, cb: Callback): void
    stop(opts: { panTilt?: boolean; zoom?: boolean; profileToken?: string }, cb?: Callback): void
  }

  export const Discovery: {
    probe(
      options: { timeout?: number; resolve?: boolean; device?: string },
      cb: Callback<Cam[]>,
    ): void
  }
}
