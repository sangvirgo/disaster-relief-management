import { DonationScreen } from '../features/donation/screens/DonationScreen';
import { useAuthStore } from '../store/authStore';

export default function DonationsRoute() {
  const actorId = useAuthStore((state) => state.user?.id ?? null);
  const authLoading = useAuthStore((state) => state.isLoading);
  return authLoading ? null : <DonationScreen key={actorId ?? 'guest'} />;
}
