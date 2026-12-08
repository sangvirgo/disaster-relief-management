import { Redirect } from 'expo-router';
import { NoticesScreen } from '../features/citizen/screens/NoticesScreen';
import { useAuthStore } from '../store/authStore';

export default function NoticesRoute() {
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated);
  const isLoading = useAuthStore((state) => state.isLoading);
  if (!isLoading && !isAuthenticated) {
    return <Redirect href="/login" />;
  }
  return <NoticesScreen />;
}
