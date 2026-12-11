/**
 * @jest-environment jsdom
 */
import { setIdToken, clearIdToken, getProfile, isTokenExpired, authHeaders } from '../../src/auth';

function fakeToken(payload: Record<string, unknown>): string {
  const encode = (value: unknown) =>
    btoa(JSON.stringify(value)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  return `${encode({ alg: 'RS256', typ: 'JWT' })}.${encode(payload)}.signature`;
}

afterEach(() => clearIdToken());

test('getProfile decodes name, picture and email from the ID token', () => {
  setIdToken(fakeToken({
    sub: 'google-123',
    name: 'Test User',
    email: 'test@example.com',
    picture: 'https://example.com/pic.jpg',
    exp: Math.floor(Date.now() / 1000) + 3600,
  }));
  expect(getProfile()).toMatchObject({
    sub: 'google-123',
    name: 'Test User',
    picture: 'https://example.com/pic.jpg',
  });
  expect(isTokenExpired()).toBe(false);
  expect(authHeaders()).toEqual({ Authorization: expect.stringContaining('Bearer ') });
});

test('an expired token counts as expired', () => {
  setIdToken(fakeToken({ sub: 'google-123', exp: Math.floor(Date.now() / 1000) - 60 }));
  expect(isTokenExpired()).toBe(true);
});

test('no token means no profile and no auth header', () => {
  expect(getProfile()).toBeNull();
  expect(authHeaders()).toEqual({});
});
