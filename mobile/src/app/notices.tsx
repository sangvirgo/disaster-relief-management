import { Redirect } from 'expo-router';
import { NoticesScreen } from '../features/citizen/screens/NoticesScreen';
import { useAuthStore } from '../store/authStore';

export default function NoticesRoute() {
  const isCitizen = useAuthStore((state) => state.isCitizen);
  return isCitizen() ? <Redirect href="/" /> : <NoticesScreen />;
}
