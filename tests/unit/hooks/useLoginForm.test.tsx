import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import type { KeyboardEvent, RefObject } from 'react';
import { toast } from 'sonner';
import { EMAIL_DOMAIN } from '@/lib/constants/email';
import { useLoginForm } from '@/hooks/auth/useLoginForm';

const navigation = vi.hoisted(() => {
  const replace = vi.fn();
  return { replace, router: { replace } };
});

vi.mock('next/navigation', () => ({ useRouter: () => navigation.router }));
vi.mock('sonner', () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() }
}));

function response(data: unknown, ok = true) {
  return { ok, json: async () => data };
}

function installFetch(
  handler: (
    url: string,
    init?: RequestInit
  ) => ReturnType<typeof response> | Promise<ReturnType<typeof response>>
) {
  const request = vi.fn((input: RequestInfo | URL, init?: RequestInit) =>
    handler(String(input), init)
  );
  vi.stubGlobal('fetch', request);
  return request;
}

function mountLoginForm() {
  return renderHook(useLoginForm);
}

function keyEvent(key: string, value: string): KeyboardEvent<HTMLInputElement> {
  return {
    key,
    preventDefault: vi.fn(),
    currentTarget: { value }
  } as unknown as KeyboardEvent<HTMLInputElement>;
}

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  document.documentElement.classList.remove('dark');
  window.history.replaceState({}, '', '/login');
  installFetch(url => {
    if (url === '/api/auth/check-users') return response({ success: true, hasUsers: true });
    if (url === '/api/auth/check') return response({}, false);
    return response({ success: true });
  });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('inicio de sesión y sesión existente', () => {
  it('carga usuarios, redirige sesiones activas y maneja fallos de inicialización', async () => {
    const request = installFetch(url => {
      if (url === '/api/auth/check-users') return response({ success: true, hasUsers: false });
      if (url === '/api/auth/check') {
        return response({ authenticated: true });
      }
      return response({});
    });
    const { result } = mountLoginForm();

    await waitFor(() => expect(result.current.hasUsers).toBe(false));
    await waitFor(() => expect(navigation.replace).toHaveBeenCalledWith('/dashboard'));
    expect(request).toHaveBeenCalledWith('/api/auth/check-users', { credentials: 'include' });

    installFetch(() => {
      throw new Error('servidor sin conexión');
    });
    const failed = mountLoginForm();
    await waitFor(() => expect(failed.result.current.hasUsers).toBe(true));
  });

  it('exige usuario y contraseña antes de enviar', async () => {
    const request = vi.fn();
    vi.stubGlobal('fetch', request);
    const { result } = mountLoginForm();

    await act(async () => result.current.handleLogin());

    expect(toast.error).toHaveBeenCalledWith('Complete usuario y contrasena');
    expect(request.mock.calls.some(([url]) => String(url) === '/api/auth/login')).toBe(false);
  });

  it('normaliza el correo y respeta rutas de retorno seguras', async () => {
    window.history.replaceState({}, '', '/login?redirect=%2Forders%3Fpage%3D2');
    let checks = 0;
    const request = installFetch(url => {
      if (url === '/api/auth/check-users') return response({ success: true, hasUsers: true });
      if (url === '/api/auth/check') {
        checks += 1;
        return response({}, checks > 1);
      }
      if (url === '/api/auth/login') return response({ success: true, user: { role: 'cajero' } });
      return response({});
    });
    const { result } = mountLoginForm();
    act(() => result.current.setLoginData({ email: ' maria ', password: ' clave ' }));

    await act(async () => result.current.handleLogin());

    const login = request.mock.calls.find(([url]) => url === '/api/auth/login');
    expect(JSON.parse(login?.[1]?.body as string)).toEqual({
      email: `maria${EMAIL_DOMAIN}`,
      password: 'clave'
    });
    expect(localStorage.getItem('userRole')).toBe('cajero');
    expect(localStorage.getItem('auth_role_hint')).toBe('cajero');
    expect(navigation.replace).toHaveBeenCalledWith('/orders?page=2');
  });

  it.each(['https://outside.test', '/login', '/login?return=1', ''])(
    'usa dashboard como destino seguro para redirect=%s',
    async redirect => {
      window.history.replaceState(
        {},
        '',
        redirect ? `/login?redirect=${encodeURIComponent(redirect)}` : '/login'
      );
      let checks = 0;
      installFetch(url => {
        if (url === '/api/auth/check-users') return response({ success: true, hasUsers: true });
        if (url === '/api/auth/check') return response({}, ++checks > 1);
        if (url === '/api/auth/login') return response({ success: true, user: {} });
        return response({});
      });
      const { result } = mountLoginForm();
      act(() => result.current.setLoginData({ email: 'user@example.com', password: 'secret' }));

      await act(async () => result.current.handleLogin());

      expect(navigation.replace).toHaveBeenCalledWith('/dashboard');
    }
  );

  it('muestra errores del servidor, fuerza cambio de contraseña y atrapa fallos de red', async () => {
    const request = installFetch(url => {
      if (url === '/api/auth/check-users') return response({ success: true, hasUsers: true });
      if (url === '/api/auth/check') return response({}, false);
      return response({ success: false, message: 'Credenciales inválidas' });
    });
    const rejected = mountLoginForm();
    act(() => rejected.result.current.setLoginData({ email: 'user@example.com', password: 'bad' }));
    await act(async () => rejected.result.current.handleLogin());
    expect(toast.error).toHaveBeenCalledWith('Credenciales inválidas');
    expect(rejected.result.current.loading).toBe(false);

    request.mockImplementation(async url => {
      if (String(url) === '/api/auth/check-users')
        return response({ success: true, hasUsers: true });
      if (String(url) === '/api/auth/check') return response({}, false);
      return response({ success: true, user: { forcePasswordChange: true } });
    });
    const forced = mountLoginForm();
    act(() =>
      forced.result.current.setLoginData({ email: 'user@example.com', password: 'secret' })
    );
    await act(async () => forced.result.current.handleLogin());
    expect(navigation.replace).toHaveBeenCalledWith('/change-password');
    expect(toast.info).toHaveBeenCalledWith('Debés cambiar tu contraseña antes de continuar', {
      duration: 5000
    });

    installFetch(url => {
      if (url === '/api/auth/check-users') return response({ success: true, hasUsers: true });
      if (url === '/api/auth/check') return response({}, false);
      throw new Error('fallo de red');
    });
    const network = mountLoginForm();
    act(() =>
      network.result.current.setLoginData({ email: 'user@example.com', password: 'secret' })
    );
    await act(async () => network.result.current.handleLogin());
    expect(toast.error).toHaveBeenCalledWith('Error de red o servidor');
  });
});

describe('recuperación y alta del primer usuario', () => {
  it('valida RUN, transmite el modo pedido, bloquea doble envío y resetea el flujo', async () => {
    let resolveRequest!: (value: ReturnType<typeof response>) => void;
    const request = installFetch(url => {
      if (url === '/api/auth/check-users') return response({ success: true, hasUsers: true });
      if (url === '/api/auth/check') return response({}, false);
      return new Promise<ReturnType<typeof response>>(resolve => {
        resolveRequest = resolve;
      });
    });
    const { result } = mountLoginForm();

    await act(async () => {
      result.current.setRecoveryRun(' 123 ');
      await result.current.handlePasswordRecovery(undefined, 'whatsapp');
    });
    expect(toast.error).toHaveBeenCalledWith('Ingresa un RUN/CI válido');
    expect(request.mock.calls.some(([url]) => url === '/api/auth/reset-password')).toBe(false);

    act(() => result.current.setRecoveryRun(' 1234 '));
    let recovery!: Promise<void>;
    await act(async () => {
      recovery = result.current.handlePasswordRecovery(undefined, 'usuarios');
      await Promise.resolve();
      await result.current.handlePasswordRecovery(undefined, 'whatsapp');
      resolveRequest(response({ success: true }));
      await recovery;
    });

    expect(result.current.recoveryComplete).toBe(true);
    expect(result.current.recoveryMode).toBe('usuarios');
    const resetRequest = request.mock.calls.find(([url]) => url === '/api/auth/reset-password');
    expect(JSON.parse(resetRequest?.[1]?.body as string)).toEqual({
      run: '1234',
      modo: 'usuarios'
    });

    act(() => result.current.resetRecovery());
    expect(result.current.recoveryRun).toBe('');
    expect(result.current.recoveryComplete).toBe(false);
    expect(result.current.recoveryMode).toBe('whatsapp');
  });

  it('muestra mensajes de recuperación fallida y captura errores de conexión o JSON', async () => {
    const request = installFetch(url => {
      if (url === '/api/auth/check-users') return response({ success: true, hasUsers: true });
      if (url === '/api/auth/check') return response({}, false);
      if (url === '/api/auth/reset-password') {
        return response({ success: false, message: 'RUN no encontrado' }, false);
      }
      return response({ success: false, message: 'RUN no encontrado' }, false);
    });
    const { result } = mountLoginForm();
    await waitFor(() => expect(result.current.hasUsers).toBe(true));
    act(() => result.current.setRecoveryRun('123456'));

    await act(async () => result.current.handlePasswordRecovery());
    expect(toast.error).toHaveBeenCalledWith('RUN no encontrado');
    expect(result.current.recoveryLoading).toBe(false);

    request.mockImplementation(async url => {
      if (String(url) === '/api/auth/check-users')
        return response({ success: true, hasUsers: true });
      if (String(url) === '/api/auth/check') return response({}, false);
      throw new Error('connection failed');
    });
    await act(async () => result.current.handlePasswordRecovery());
    expect(toast.error).toHaveBeenCalledWith(
      'No se pudo conectar al servidor. Intenta nuevamente.'
    );

    request.mockImplementation(async url => {
      if (String(url) === '/api/auth/check-users')
        return response({ success: true, hasUsers: true });
      if (String(url) === '/api/auth/check') return response({}, false);
      return { ok: false, json: async () => Promise.reject(new Error('invalid JSON')) };
    });
    await act(async () => result.current.handlePasswordRecovery());
    expect(toast.error).toHaveBeenCalledWith('No se pudo procesar la recuperación');
  });

  it('valida el CI de alta y registra la primera cuenta con datos normalizados', async () => {
    const request = installFetch(url => {
      if (url === '/api/auth/check-users') return response({ success: true, hasUsers: false });
      if (url === '/api/auth/check') return response({}, false);
      return response({ success: true });
    });
    const { result } = mountLoginForm();
    await waitFor(() => expect(result.current.hasUsers).toBe(false));
    act(() => {
      result.current.setShowRegisterModal(true);
      result.current.setRegisterData({
        nombre: ' Ana ',
        apellido: ' Pérez ',
        email: ' ana ',
        ci: ' 123 '
      });
    });
    await act(async () => result.current.handleRegister());
    expect(toast.error).toHaveBeenCalledWith('El CI debe tener al menos 4 caracteres');
    expect(request.mock.calls.some(([url]) => url === '/api/auth/register-first-user')).toBe(false);

    act(() =>
      result.current.setRegisterData({
        nombre: ' Ana ',
        apellido: ' Pérez ',
        email: ' ana ',
        ci: ' 1234 '
      })
    );
    await act(async () => result.current.handleRegister());
    expect(result.current.showRegisterModal).toBe(false);
    expect(result.current.hasUsers).toBe(true);
    expect(result.current.registerData.nombre).toBe('');
    const registerRequest = request.mock.calls.find(
      ([url]) => url === '/api/auth/register-first-user'
    );
    expect(JSON.parse(registerRequest?.[1]?.body as string)).toEqual({
      nombre: 'Ana',
      apellido: 'Pérez',
      email: `ana${EMAIL_DOMAIN}`,
      ci: '1234',
      password: '1234'
    });
  });

  it('presenta errores del servidor o internos al registrar', async () => {
    const request = installFetch(url => {
      if (url === '/api/auth/check-users') return response({ success: true, hasUsers: false });
      if (url === '/api/auth/check') return response({}, false);
      return response({ success: false, message: 'Correo en uso' });
    });
    const { result } = mountLoginForm();
    act(() =>
      result.current.setRegisterData({ nombre: 'A', apellido: 'B', email: 'a@b.cl', ci: '1234' })
    );
    await act(async () => result.current.handleRegister());
    expect(toast.error).toHaveBeenCalledWith('Correo en uso');

    request.mockImplementation(async url => {
      if (String(url) === '/api/auth/check-users')
        return response({ success: true, hasUsers: false });
      if (String(url) === '/api/auth/check') return response({}, false);
      throw new Error('network');
    });
    await act(async () => result.current.handleRegister());
    expect(toast.error).toHaveBeenCalledWith('Error interno del servidor');
    expect(result.current.registerLoading).toBe(false);
  });
});

describe('tema y teclado', () => {
  it('cicla entre tema claro, oscuro y sistema', async () => {
    const { result } = mountLoginForm();
    await waitFor(() => expect(result.current.hasUsers).toBe(true));
    expect(result.current.theme).toBe('system');

    act(() => result.current.toggleTheme());
    expect(result.current.theme).toBe('light');
    expect(document.documentElement.classList.contains('dark')).toBe(false);
    act(() => result.current.toggleTheme());
    expect(result.current.theme).toBe('dark');
    expect(document.documentElement.classList.contains('dark')).toBe(true);
    act(() => result.current.toggleTheme());
    expect(result.current.theme).toBe('system');
    expect(localStorage.getItem('theme')).toBe('system');
  });

  it('avanza campos al pulsar Enter y valida el orden de usuario, contraseña y envío', async () => {
    const request = installFetch(url => {
      if (url === '/api/auth/check-users') return response({ success: true, hasUsers: true });
      if (url === '/api/auth/check') return response({}, false);
      return response({ success: true, user: {} });
    });
    const { result } = mountLoginForm();
    const focus = vi.fn();
    const nextRef = { current: { focus } } as unknown as RefObject<HTMLInputElement | null>;
    result.current.emailInputRef.current = { focus } as unknown as HTMLInputElement;
    const empty = keyEvent('Enter', '   ');
    act(() => result.current.handleKeyDown(empty, nextRef));
    expect(empty.preventDefault).toHaveBeenCalled();
    expect(toast.error).toHaveBeenCalledWith('Por favor complete este campo antes de continuar');

    act(() => result.current.handleKeyDown(keyEvent('Enter', 'Ana'), nextRef));
    expect(focus).toHaveBeenCalledOnce();
    act(() => result.current.handleKeyDown(keyEvent('Tab', 'Ana'), nextRef));
    expect(toast.error).toHaveBeenCalledTimes(1);

    const noUser = keyEvent('Enter', 'secret');
    act(() => result.current.handlePasswordKeyDown(noUser));
    expect(toast.error).toHaveBeenCalledWith('Por favor complete el campo de usuario');

    act(() => result.current.setLoginData({ email: 'ana@example.com', password: '' }));
    act(() => result.current.handlePasswordKeyDown(keyEvent('Enter', '   ')));
    expect(toast.error).toHaveBeenCalledWith('Por favor complete el campo de contraseña');

    act(() => {
      result.current.submitButtonRef.current = {} as HTMLButtonElement;
      result.current.setLoginData({ email: 'ana@example.com', password: 'secret' });
    });
    act(() => result.current.handlePasswordKeyDown(keyEvent('Enter', 'secret')));
    await waitFor(() =>
      expect(request.mock.calls.some(([url]) => String(url) === '/api/auth/login')).toBe(true)
    );
  });
});
