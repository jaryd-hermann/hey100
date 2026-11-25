import { Alert } from 'react-native';

export function confirmLeave(label: string, onLeave: () => void): void {
  Alert.alert(`Leave ${label}?`, 'You won\u2019t see the group or get its notifications until you rejoin from your profile.', [
    { text: 'Cancel', style: 'cancel' },
    { text: 'Leave', style: 'destructive', onPress: onLeave },
  ]);
}
