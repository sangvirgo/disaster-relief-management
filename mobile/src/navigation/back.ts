import { useRouter } from 'expo-router';
import { useAuthStore } from '../store/authStore';

export type RoleHomeRoute = '/' | '/team' | '/reviewer';

export function getRoleHomeRoute(): RoleHomeRoute {
  const auth = useAuthStore.getState();
  if (auth.isAuthenticated) {
    if (auth.isVolunteerOrLeader()) return '/team';
    if (auth.usesIntakeHome()) return '/reviewer';
  }
  return '/';
}

export function resetToRoute(
  router: ReturnType<typeof useRouter>,
  route: RoleHomeRoute | '/change-password' | '/login',
): void {
  if (typeof router.canDismiss === 'function' && router.canDismiss()) {
    router.dismissAll();
  }
  router.replace(route);
}

export function goBackOrHome(router: ReturnType<typeof useRouter>): void {
  if (router.canGoBack()) router.back();
  else router.replace(getRoleHomeRoute());
}
