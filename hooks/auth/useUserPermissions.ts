import { useAuth } from '@/contexts/AuthContext';

export interface UserPermission {
  id: number;
  name: string;
  description: string;
  module: string;
  action: string;
}

export function useUserPermissions() {
  const {
    user,
    userPermissions,
    permissionsLoading,
    hasPermission,
    hasAnyPermission,
    hasAllPermissions,
    refreshPermissions
  } = useAuth();

  return {
    userPermissions,
    isAdministrator: user?.role.toLowerCase() === 'administrador',
    isLoading: permissionsLoading,
    error: null,
    hasPermission,
    hasAnyPermission,
    hasAllPermissions,
    fetchUserPermissions: refreshPermissions,
    refreshPermissions
  };
}

export default useUserPermissions;
