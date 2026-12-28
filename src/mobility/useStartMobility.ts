import { useState } from 'react';
import { Alert } from 'react-native';
import { useRouter } from 'expo-router';
import { useApp } from '../context/AppContext';
import { startMobilitySession } from '../data/database';

/** Opens a planned session, or the one already in progress. */
export function useStartMobility() {
  const router = useRouter(); const { refresh } = useApp(); const [busy, setBusy] = useState(false);
  const start = async (planSessionId: string) => {
    if (busy) return;
    setBusy(true);
    try { await startMobilitySession(planSessionId); refresh(); router.push('/mobility/session'); }
    catch (error) { Alert.alert('Mobility not started', (error as Error).message); }
    finally { setBusy(false); }
  };
  return { start, busy };
}
