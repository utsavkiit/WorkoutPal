import React, { useEffect, useState } from 'react';
import { Alert, Pressable, ScrollView, Share, StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Text, TextInput } from '../src/components/Text';
import { Card, IconButton, PrimaryButton, Screen, ScreenTitle } from '../src/components/ui';
import { useApp } from '../src/context/AppContext';
import { listFriends } from '../src/data/database';
import { refreshFriends } from '../src/data/sync';
import { Friend, MAX_FRIEND_NAME, formatInviteCode } from '../src/nutrition/sharing';
import { acceptInvite, createInvite, disconnectFriend } from '../src/services/friends';
import { useTheme } from '../src/theme';

const message = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** Connect with someone to see each other's food and log meals for one another. */
export default function Friends() {
  const t = useTheme(); const router = useRouter(); const { session, revision, refresh } = useApp();
  const [friends, setFriends] = useState<Friend[]>([]);
  const [name, setName] = useState(''); const [code, setCode] = useState('');
  const [invite, setInvite] = useState<string | null>(null);
  const [busy, setBusy] = useState(false); const [error, setError] = useState<string | null>(null);

  useEffect(() => { let alive = true; listFriends().then(items => { if (alive) { setFriends(items); if (items[0]) setName(current => current || items[0].myName); } }).catch(console.warn); return () => { alive = false; }; }, [revision, session]);
  // Someone may have used the code since the last sync.
  useEffect(() => { if (session) refreshFriends(session).then(refresh).catch(problem => console.warn('[friends] refresh failed:', problem)); }, [session, refresh]);

  const run = async (work: () => Promise<void>) => { setBusy(true); setError(null); try { await work(); } catch (problem) { setError(message(problem)); } finally { setBusy(false); } };
  const create = () => run(async () => { setInvite(await createInvite(name)); });
  const connect = () => run(async () => { if (!session) return; await acceptInvite(session, code, name); setCode(''); refresh(); });
  const share = () => { if (invite) void Share.share({ message: `Connect with me on WorkoutPal. In the app, open Settings, then Friends, and enter this code: ${formatInviteCode(invite)}. It works once and expires in 7 days.` }).catch(console.warn); };
  const disconnect = (friend: Friend) => Alert.alert(`Disconnect from ${friend.name}?`, 'You will stop seeing each other’s food. Meals already added stay in your logs.', [{ text: 'Cancel', style: 'cancel' }, { text: 'Disconnect', style: 'destructive', onPress: () => { void run(async () => { if (!session) return; await disconnectFriend(session, friend.id); refresh(); }); } }]);

  return <Screen>
    <ScrollView testID="friends-scroll" contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" automaticallyAdjustKeyboardInsets>
      <IconButton icon="chevron-back" label="Back" onPress={() => (router.canGoBack() ? router.back() : router.replace('/settings'))} />
      <ScreenTitle testID="screen-friends-title" title="Friends" />
      <Text style={[styles.body, { color: t.secondary }]}>Friends can see each other’s food log and add food to it. Workouts, goals and coaching stay private.</Text>
      {!session ? <Card style={styles.card}>
        <Text style={[styles.label, { color: t.text }]}>Sign in first</Text>
        <Text style={[styles.body, { color: t.secondary }]}>You both need your own account, so meals reach the right person.</Text>
        <PrimaryButton title="Open Settings" kind="secondary" onPress={() => router.replace('/settings')} />
      </Card> : <>
        {friends.map(friend => <Card key={friend.id} style={styles.friend}>
          <Text testID="friend-name" numberOfLines={1} style={[styles.label, { color: t.text, flex: 1 }]}>{friend.name}</Text>
          <Pressable accessibilityRole="button" accessibilityLabel={`Disconnect from ${friend.name}`} disabled={busy} onPress={() => disconnect(friend)} style={styles.disconnect}><Text style={{ color: t.danger, fontWeight: '700' }}>Disconnect</Text></Pressable>
        </Card>)}
        <Card style={styles.card}>
          <Text style={[styles.label, { color: t.text }]}>Your name</Text>
          <TextInput testID="friend-my-name" accessibilityLabel="Your name" value={name} onChangeText={value => { setError(null); setName(value); }} maxLength={MAX_FRIEND_NAME} autoCapitalize="words" textContentType="givenName" placeholder="Shown on meals you add" placeholderTextColor={t.secondary} style={[styles.input, { color: t.text, backgroundColor: t.input }]} />
        </Card>
        {error && <Text testID="friends-error" accessibilityLiveRegion="polite" style={{ color: t.danger }}>{error}</Text>}
        <Card style={styles.card}>
          <Text style={[styles.label, { color: t.text }]}>Invite someone</Text>
          {invite ? <>
            <Text testID="friend-invite-code" selectable style={[styles.code, { color: t.text }]}>{formatInviteCode(invite)}</Text>
            <Text style={[styles.body, { color: t.secondary }]}>Works once and expires in 7 days. Whoever enters it is connected to you.</Text>
            <PrimaryButton testID="share-invite" title="Send code" onPress={share} />
          </> : <PrimaryButton testID="create-invite" title="Create invite code" disabled={busy} onPress={create} />}
        </Card>
        <Card style={styles.card}>
          <Text style={[styles.label, { color: t.text }]}>Have a code?</Text>
          <TextInput testID="friend-code" accessibilityLabel="Invite code" value={code} onChangeText={value => { setError(null); setCode(value); }} autoCapitalize="characters" autoCorrect={false} maxLength={20} placeholder="XXXX-XXXX-XXXX" placeholderTextColor={t.secondary} style={[styles.input, { color: t.text, backgroundColor: t.input }]} />
          <PrimaryButton testID="accept-invite" title="Connect" kind="secondary" disabled={busy || !code.trim()} onPress={connect} />
        </Card>
      </>}
    </ScrollView>
  </Screen>;
}

const styles = StyleSheet.create({
  content: { padding: 16, paddingBottom: 60, gap: 14 },
  body: { fontSize: 15, lineHeight: 21 },
  card: { gap: 12 },
  friend: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 8 },
  disconnect: { minHeight: 44, justifyContent: 'center' },
  label: { fontSize: 17, fontWeight: '700' },
  input: { minHeight: 52, borderRadius: 14, paddingHorizontal: 14, fontSize: 17 },
  code: { fontSize: 24, fontWeight: '800', letterSpacing: 1 },
});
