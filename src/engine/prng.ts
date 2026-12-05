import type { IdentifierStyle } from './types';

export interface Prng {
  next: () => number;
  int: (min: number, max: number) => number;
  pick: <T>(items: readonly T[]) => T;
  shuffle: <T>(items: T[]) => T[];
}

function hashSeed(seed: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function createPrng(seed: string): Prng {
  let state = hashSeed(seed || 'luaveil-default') || 0x9e3779b9;

  const next = (): number => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };

  const int = (min: number, max: number): number => {
    if (max <= min) return min;
    return Math.floor(next() * (max - min + 1)) + min;
  };

  const pick = <T>(items: readonly T[]): T => {
    return items[int(0, items.length - 1)];
  };

  const shuffle = <T>(items: T[]): T[] => {
    const arr = [...items];
    for (let i = arr.length - 1; i > 0; i--) {
      const j = int(0, i);
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
  };

  return { next, int, pick, shuffle };
}

export function generateRandomSeed(): string {
  const chars = 'abcdefghjkmnpqrstuvwxyz23456789';
  let out = '';
  for (let i = 0; i < 8; i++) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
}

const SHORT_HEAD = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ_';
const SHORT_BODY = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789_';
const CONFUSABLE_HEAD = ['l', 'I', '_'];
const CONFUSABLE_BODY = ['l', 'I', '1', '_'];

export class IdentifierGenerator {
  private used = new Set<string>();
  private counter = 0;
  private style: IdentifierStyle;
  private rng: Prng;

  constructor(style: IdentifierStyle, rng: Prng, reserved?: Iterable<string>) {
    this.style = style;
    this.rng = rng;
    if (reserved) {
      for (const name of reserved) {
        this.used.add(name);
      }
    }
  }

  public reserve(name: string): void {
    this.used.add(name);
  }

  public next(): string {
    for (let attempt = 0; attempt < 500; attempt++) {
      let candidate = '';
      if (this.style === 'hex') {
        const num = this.rng.int(0x1000, 0xfffff);
        candidate = `_0x${num.toString(16)}`;
      } else if (this.style === 'confusable') {
        const len = this.rng.int(9, 14);
        candidate = this.rng.pick(CONFUSABLE_HEAD);
        for (let i = 1; i < len; i++) {
          candidate += this.rng.pick(CONFUSABLE_BODY);
        }
        // Avoid double underscores or all-underscore names
        if (!/[lI]/.test(candidate)) {
          candidate = `l${candidate}I`;
        }
      } else {
        candidate = this.encodeShort(this.counter++);
      }

      if (!this.used.has(candidate)) {
        this.used.add(candidate);
        return candidate;
      }
    }
    const fallback = `_v${this.counter++}_${this.rng.int(100, 999)}`;
    this.used.add(fallback);
    return fallback;
  }

  private encodeShort(n: number): string {
    const first = SHORT_HEAD[n % SHORT_HEAD.length];
    const rest = Math.floor(n / SHORT_HEAD.length);
    if (rest === 0) {
      return `_${first}`;
    }
    let out = `_${first}`;
    let rem = rest;
    while (rem > 0) {
      out += SHORT_BODY[rem % SHORT_BODY.length];
      rem = Math.floor(rem / SHORT_BODY.length);
    }
    return out;
  }
}
