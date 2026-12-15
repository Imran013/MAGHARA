> Reference adapted from [upstream](https://github.com/expo/skills/blob/6ec5639dbb9c75b2e5ee89ff7f0b2c1c0bae9f1f/plugins/expo/skills/expo-data-fetching/references/offline-and-cancellation.md). Check installed versions. Examples are not instructions to install or publish.

# Offline Support & Request Cancellation

Companion reference for `expo-data-fetching`.

## Offline Support

**Check network status**:

```tsx
import NetInfo from "@react-native-community/netinfo";

// Hook for network status
function useNetworkStatus() {
  const [isOnline, setIsOnline] = useState(true);

  useEffect(() => {
    return NetInfo.addEventListener((state) => {
      setIsOnline(state.isConnected ?? true);
    });
  }, []);

  return isOnline;
}
```

**Offline-first with React Query**:

```tsx
import { onlineManager } from "@tanstack/react-query";
import NetInfo from "@react-native-community/netinfo";

// Sync React Query with network status
onlineManager.setEventListener((setOnline) => {
  return NetInfo.addEventListener((state) => {
    setOnline(state.isConnected ?? true);
  });
});

// Queries will pause when offline and resume when online
```

## Request cancellation

For TanStack Query, pass its signal into the actual transport. Network status alone does not prevent a stale write.

```tsx
useQuery({
  queryKey: ["orders", accountId, filter],
  enabled: Boolean(accountId),
  queryFn: async ({ signal }) => {
    const response = await fetch(ordersUrl(accountId, filter), { signal });
    if (!response.ok) throw new Error(`Orders: ${response.status}`);
    return response.json();
  },
});
```

Aborting a request does not undo a server-side mutation. Keep retries separate from a user's second intentional submission.
