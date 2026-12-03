// @vitest-environment node

const authMocks = vi.hoisted(() => {
  process.env.JWT_SECRET = 'unit-test-access-token-secret-with-sufficient-length';
  process.env.JWT_REFRESH_SECRET = 'unit-test-refresh-token-secret-with-sufficient-length';
  return { obtenerEstadoSesionToken: vi.fn() };
});

vi.mock('@/modules/identidad', () => ({
  obtenerEstadoSesionToken: authMocks.obtenerEstadoSesionToken
}));

import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  extractToken,
  generateAccessToken,
  generateRefreshToken,
  generateToken,
  validarSesionPayload,
  verifyRefreshToken,
  verifyToken
} from '@/lib/auth/auth';

const user = {
  id: 'user-1',
  username: 'maria',
  name: 'Maria',
  lastName: 'Lopez',
  nick: 'Mari',
  email: 'maria@example.com',
  role: 'admin',
  sessionVersion: 4
};

const activeSession = {
  ...user,
  role: 'ADMIN',
  sesionVigente: true
};

beforeEach(() => {
  authMocks.obtenerEstadoSesionToken.mockReset();
});

describe('validarSesionPayload', () => {
  it('rechaza payloads sin identidad, versión numérica o sesión vinculada', async () => {
    expect(await validarSesionPayload({ id: 0, sessionVersion: 4, sid: 'sid-1' })).toBe(false);
    expect(await validarSesionPayload({ id: 'user-1', sessionVersion: '4', sid: 'sid-1' })).toBe(
      false
    );
    expect(await validarSesionPayload({ id: 'user-1', sessionVersion: 4 })).toBe(false);
    expect(authMocks.obtenerEstadoSesionToken).not.toHaveBeenCalled();
  });

  it('rechaza sesiones inexistentes, desactualizadas, con otro rol o revocadas', async () => {
    authMocks.obtenerEstadoSesionToken.mockResolvedValueOnce(null);
    expect(
      await validarSesionPayload({ id: 'user-1', sessionVersion: 4, sid: 'sid-1', role: 'admin' })
    ).toBe(false);

    authMocks.obtenerEstadoSesionToken.mockResolvedValueOnce({
      ...activeSession,
      sessionVersion: 3
    });
    expect(
      await validarSesionPayload({ id: 'user-1', sessionVersion: 4, sid: 'sid-1', role: 'admin' })
    ).toBe(false);

    authMocks.obtenerEstadoSesionToken.mockResolvedValueOnce({ ...activeSession, role: 'cajero' });
    expect(
      await validarSesionPayload({ id: 'user-1', sessionVersion: 4, sid: 'sid-1', role: 'admin' })
    ).toBe(false);

    authMocks.obtenerEstadoSesionToken.mockResolvedValueOnce({
      ...activeSession,
      sesionVigente: false
    });
    expect(
      await validarSesionPayload({ id: 'user-1', sessionVersion: 4, sid: 'sid-1', role: 'admin' })
    ).toBe(false);
  });

  it('acepta una sesión vigente y compara el rol sin distinguir mayúsculas', async () => {
    authMocks.obtenerEstadoSesionToken.mockResolvedValue(activeSession);

    await expect(
      validarSesionPayload({ id: 'user-1', sessionVersion: 4, sid: 'sid-1', role: 'admin' })
    ).resolves.toBe(true);
    expect(authMocks.obtenerEstadoSesionToken).toHaveBeenCalledWith('user-1', 'sid-1');
  });
});

describe('tokens de sesión', () => {
  it('genera y verifica tokens de acceso y actualización con la sesión vigente', async () => {
    authMocks.obtenerEstadoSesionToken.mockResolvedValue(activeSession);

    const accessToken = await generateAccessToken(user, 'sid-1');
    await expect(verifyToken(accessToken)).resolves.toMatchObject({
      id: 'user-1',
      sid: 'sid-1',
      sessionVersion: 4
    });

    const refreshToken = await generateRefreshToken(user, 'sid-1');
    await expect(verifyRefreshToken(refreshToken)).resolves.toMatchObject({
      id: 'user-1',
      sid: 'sid-1',
      sessionVersion: 4
    });

    expect(generateToken).toBe(generateAccessToken);
  });

  it('rechaza tokens inválidos y no emite tokens para cuentas inactivas', async () => {
    await expect(verifyToken('no-es-un-jwt')).resolves.toBeNull();
    await expect(verifyRefreshToken('no-es-un-jwt')).resolves.toBeNull();

    authMocks.obtenerEstadoSesionToken.mockResolvedValue(null);
    await expect(generateAccessToken(user, 'sid-1')).rejects.toThrow('La cuenta no está activa');
  });
});

describe('extractToken', () => {
  it('prioriza Bearer, usa la cookie como alternativa y rechaza valores ausentes', () => {
    expect(extractToken({ headers: { authorization: 'Bearer access-token' } })).toBe(
      'access-token'
    );
    expect(
      extractToken({
        headers: { authorization: 'Basic credentials' },
        cookies: { token: 'cookie' }
      })
    ).toBe('cookie');
    expect(extractToken({ headers: { authorization: 'bearer lowercase' } })).toBeNull();
    expect(extractToken({})).toBeNull();
  });
});
