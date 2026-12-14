declare module 'no-sleep-app' {
  export default class NoSleepApp {

    constructor(options?: { strategy?: 'wakeLock' | 'video' });

    enable(): Promise<void>;

    disable(): void;
  }
}
