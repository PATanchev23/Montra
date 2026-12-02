import { describe, expect, it } from 'vitest';
import { loadEnv } from './env';

const base = { DATABASE_URL: 'postgresql://u:p@localhost:5432/db' };

describe('loadEnv', () => {
  it('applies defaults and splits CORS origins', () => {
    const env = loadEnv({ ...base, CORS_ORIGINS: 'http://a.test, http://b.test,' });
    expect(env.PORT).toBe(4000);
    expect(env.NODE_ENV).toBe('development');
    expect(env.CORS_ORIGINS).toEqual(['http://a.test', 'http://b.test']);
  });

  it('defaults the token lifetimes and rate limits', () => {
    expect(loadEnv(base)).toMatchObject({
      ACCESS_TOKEN_TTL_MINUTES: 15,
      REFRESH_TOKEN_TTL_DAYS: 30,
      AUTH_RATE_LIMIT_MAX: 10,
      REFRESH_RATE_LIMIT_MAX: 30,
    });
    expect(() => loadEnv({ ...base, ACCESS_TOKEN_TTL_MINUTES: '0' })).toThrow(
      /ACCESS_TOKEN_TTL_MINUTES/,
    );
  });

  it('generates a random JWT secret per process outside production', () => {
    const a = loadEnv(base).JWT_SECRET;
    const b = loadEnv({ ...base, JWT_SECRET: '' }).JWT_SECRET;
    expect(a.length).toBeGreaterThanOrEqual(32);
    expect(a).not.toBe(b);
    expect(loadEnv({ ...base, JWT_SECRET: 'x'.repeat(40) }).JWT_SECRET).toBe('x'.repeat(40));
  });

  describe('in production', () => {
    const production = { ...base, NODE_ENV: 'production' };
    const strong = 'q7Vh2mR9xKpL4tWz8nYc3bFd6gJs1aEu0iOo5rTy';

    it('requires a JWT secret', () => {
      expect(() => loadEnv(production)).toThrow(/required in production[\s\S]*JWT_SECRET/);
      expect(() => loadEnv({ ...production, JWT_SECRET: '' })).toThrow(/JWT_SECRET/);
    });

    it.each([
      ['too short', 'q7Vh2mR9xKpL4tWz'],
      ['a placeholder', 'change-me-to-a-long-random-production-secret'],
      ['a repeated character', 'a'.repeat(48)],
      ['low in variety', 'abababababababababababababababab'],
    ])('rejects a secret that is %s', (_label, JWT_SECRET) => {
      expect(() => loadEnv({ ...production, JWT_SECRET })).toThrow(/JWT_SECRET/);
    });

    it('accepts a strong secret as given', () => {
      expect(loadEnv({ ...production, JWT_SECRET: strong }).JWT_SECRET).toBe(strong);
    });
  });

  describe('Stripe', () => {
    it('is off without a secret key', () => {
      expect(loadEnv(base).STRIPE_SECRET_KEY).toBeUndefined();
      expect(loadEnv({ ...base, STRIPE_SECRET_KEY: '' }).STRIPE_SECRET_KEY).toBeUndefined();
    });

    it('takes test keys anywhere and live keys only in production', () => {
      expect(loadEnv({ ...base, STRIPE_SECRET_KEY: 'sk_test_abc' }).STRIPE_SECRET_KEY).toBe(
        'sk_test_abc',
      );
      expect(() => loadEnv({ ...base, STRIPE_SECRET_KEY: 'sk_live_abc' })).toThrow(
        /live key[\s\S]*STRIPE_SECRET_KEY/,
      );
      expect(() => loadEnv({ ...base, STRIPE_SECRET_KEY: 'pk_test_abc' })).toThrow(
        /STRIPE_SECRET_KEY/,
      );
    });
  });

  describe('Ask Montra', () => {
    it('is off without an OpenAI key, with a cheap model and a rate limit by default', () => {
      const env = loadEnv({ ...base, OPENAI_API_KEY: ' ' });
      expect(env.OPENAI_API_KEY).toBeUndefined();
      expect(env.OPENAI_MODEL).toBe('gpt-5.4-mini');
      expect(env.ASSISTANT_RATE_LIMIT_MAX).toBe(20);
    });

    it('takes an OpenAI key and refuses anything else', () => {
      expect(loadEnv({ ...base, OPENAI_API_KEY: 'sk-proj-abc' }).OPENAI_API_KEY).toBe(
        'sk-proj-abc',
      );
      expect(() => loadEnv({ ...base, OPENAI_API_KEY: 'OPENAI_API_KEY:sk-proj-abc' })).toThrow(
        /OPENAI_API_KEY/,
      );
    });
  });

  it('fails fast with a readable message when required config is missing', () => {
    expect(() => loadEnv({})).toThrow(/DATABASE_URL/);
    expect(() => loadEnv({ ...base, PORT: 'abc' })).toThrow(/PORT/);
  });
});
