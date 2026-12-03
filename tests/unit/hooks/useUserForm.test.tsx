import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import type { User } from '@/types/user';
import {
  STAFF_ROLES_USAN_CORREO,
  useUserForm,
  userFormSchema,
  type UserFormValues
} from '@/hooks/staff/useUserForm';

const roleState = vi.hoisted(() => ({
  roles: [] as Array<{ id: number; name: string }>
}));

vi.mock('@/hooks/staff', () => ({
  useRoles: () => ({ roles: roleState.roles, isLoading: false })
}));

const valoresValidos: UserFormValues = {
  run: '12.345.678-k',
  nick: 'mARIA',
  name: 'ana',
  lastName: 'péREZ',
  address: 'calle uno',
  phone: '12345678',
  maritalStatus: 'Soltero',
  afp: 'AFP Uno',
  salary: 0,
  contributions: 0,
  discount: 0,
  housing_discount: false,
  rol_id: '99',
  recoveryEmail: null,
  correo: '',
  password: '',
  foto: '',
  foto_anterior: '',
  biometrico_codigo: '',
  biometrico_huella: false,
  biometrico_facial: false,
  alta_equipo: false,
  dispositivo_alta: ''
};

beforeEach(() => {
  roleState.roles = [];
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

function renderUserForm(
  options: {
    user?: User;
    isEditMode?: boolean;
    onSubmit?: (values: UserFormValues, file?: File) => void | Promise<void>;
  } = {}
) {
  const onSubmit = options.onSubmit ?? vi.fn();
  const hook = renderHook(() =>
    useUserForm({
      user: options.user,
      isEditMode: options.isEditMode,
      onSubmit
    })
  );
  return { ...hook, onSubmit };
}

describe('userFormSchema y datos iniciales', () => {
  it('valida campos requeridos y restringe el código biométrico', () => {
    expect(userFormSchema.safeParse(valoresValidos).success).toBe(true);
    expect(
      userFormSchema.safeParse({ ...valoresValidos, biometrico_codigo: 'codigo inválido' }).success
    ).toBe(false);
    expect(
      userFormSchema.safeParse({ ...valoresValidos, biometrico_codigo: 'a'.repeat(21) }).success
    ).toBe(false);
    expect(userFormSchema.safeParse({ ...valoresValidos, nick: 'ab' }).success).toBe(false);
    expect(STAFF_ROLES_USAN_CORREO).toEqual(new Set(['barman', 'garzon', 'anfitriona', 'cajero']));
  });

  it('capitaliza campos observados y normaliza estados civiles conocidos y desconocidos', async () => {
    const { result } = renderUserForm();
    act(() => {
      result.current.form.setValue('nick', 'mARIA');
      result.current.form.setValue('name', 'ana');
      result.current.form.setValue('lastName', 'péREZ');
      result.current.form.setValue('address', 'calle uno');
    });

    await waitFor(() => {
      expect(result.current.form.getValues('nick')).toBe('Maria');
      expect(result.current.form.getValues('name')).toBe('Ana');
      expect(result.current.form.getValues('lastName')).toBe('Pérez');
      expect(result.current.form.getValues('address')).toBe('Calle uno');
    });
  });

  it.each([
    ['soltera', 'Soltero'],
    ['casada', 'Casado'],
    ['divorciada', 'Divorciado'],
    ['viuda', 'Viudo'],
    ['separada', 'Separado'],
    ['Unión civil', 'Unión civil'],
    ['', '']
  ])('mapea estado civil %s al valor %s', (maritalStatus, expected) => {
    const user = { id: 1, maritalStatus } as unknown as User;
    const { result } = renderUserForm({ user });

    expect(result.current.form.getValues('maritalStatus')).toBe(expected);
  });
});

describe('envío de usuario', () => {
  it('exige correo de recuperación para roles de staff', async () => {
    roleState.roles = [{ id: 1, name: 'Barman' }];
    const { result, onSubmit } = renderUserForm();
    act(() => result.current.form.reset({ ...valoresValidos, rol_id: '1', recoveryEmail: null }));

    await act(async () => {
      await result.current.handleFormSubmit();
    });

    expect(onSubmit).not.toHaveBeenCalled();
    expect(result.current.form.getFieldState('recoveryEmail').error?.message).toBe(
      'El correo de recuperación es obligatorio para este rol'
    );
    expect(result.current.isSubmitting).toBe(false);
  });

  it('normaliza los campos, el RUT y valores monetarios antes de guardar', async () => {
    const onSubmit = vi.fn();
    const { result } = renderUserForm({ onSubmit });
    act(() => {
      result.current.form.reset({ ...valoresValidos, maritalStatus: 'Viudo' });
      result.current.sueldo.setFormattedValue('12000');
      result.current.aporte.setFormattedValue('2500');
      result.current.descuento.setFormattedValue('500');
    });

    await act(async () => {
      await result.current.handleFormSubmit();
    });

    expect(onSubmit).toHaveBeenCalledWith(
      expect.objectContaining({
        run: '12345678K',
        nick: 'Maria',
        name: 'Ana',
        lastName: 'Pérez',
        address: 'Calle Uno',
        maritalStatus: 'Viudo/a',
        salary: 12000,
        contributions: 2500,
        discount: 500,
        biometrico_codigo: ''
      }),
      undefined
    );
    expect(result.current.isSubmitting).toBe(false);
  });

  it('rechaza archivos no permitidos o mayores de cinco megabytes', async () => {
    const { result, onSubmit } = renderUserForm();
    act(() => {
      result.current.form.reset(valoresValidos);
      result.current.setImageFile(new File(['x'], 'documento.pdf', { type: 'application/pdf' }));
    });
    await act(async () => result.current.handleFormSubmit());
    expect(result.current.form.getFieldState('foto').error?.message).toBe(
      'Solo se permiten archivos de imagen (JPG, PNG, GIF, WebP)'
    );
    expect(onSubmit).not.toHaveBeenCalled();

    const oversizedImage = new File([], 'foto.jpg', { type: 'image/jpeg' });
    Object.defineProperty(oversizedImage, 'size', { value: 5 * 1024 * 1024 + 1 });
    act(() => result.current.setImageFile(oversizedImage));
    await act(async () => result.current.handleFormSubmit());
    expect(result.current.form.getFieldState('foto').error?.message).toBe(
      'La imagen no puede superar los 5MB'
    );
  });

  it('conserva la foto anterior, actualiza contraseña al cambiar RUT y captura errores de guardado', async () => {
    const user = {
      id: 7,
      run: '12345678K',
      nick: 'Luna',
      name: 'Ana',
      lastName: 'Pérez',
      address: 'Calle uno',
      phone: '12345678',
      maritalStatus: 'soltera',
      afp: 'AFP Uno',
      salary: 1000,
      contributions: 200,
      discount: 0,
      rol_id: 2,
      foto: '/users/ana.jpg'
    } as unknown as User;
    const onSubmit = vi.fn().mockRejectedValue(new Error('save failed'));
    const { result } = renderUserForm({ user, isEditMode: true, onSubmit });
    act(() => result.current.form.reset({ ...valoresValidos, run: '22.222.222-k' }));

    await act(async () => {
      await result.current.handleFormSubmit();
    });

    expect(onSubmit).toHaveBeenCalledWith(
      expect.objectContaining({
        run: '22222222K',
        password: '22222222K',
        foto_anterior: '/users/ana.jpg'
      }),
      undefined
    );
    expect(result.current.isSubmitting).toBe(false);
  });

  it('envía imágenes admitidas y omite la foto anterior si se adjunta una nueva', async () => {
    const user = { id: 2, run: '12345678K', foto: '/old.jpg' } as unknown as User;
    const image = new File(['image'], 'new.webp', { type: 'image/webp' });
    const onSubmit = vi.fn();
    const { result } = renderUserForm({ user, isEditMode: true, onSubmit });
    act(() => {
      result.current.form.reset(valoresValidos);
      result.current.setImageFile(image);
    });

    await act(async () => result.current.handleFormSubmit());

    expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({ foto_anterior: '' }), image);
  });
});
