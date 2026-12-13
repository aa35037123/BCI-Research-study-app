import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { resetResearcherPassword } from './amplify';

export function ResearcherPasswordSetup({ onBack }: { onBack: () => void }) {
  const [token, setToken] = useState(() => new URL(window.location.href).searchParams.get('token') || '');
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    const url = new URL(window.location.href); url.searchParams.delete('token'); url.searchParams.delete('error');
    window.history.replaceState({}, '', url.pathname + url.search);
  }, []);
  async function save() {
    if (password.length < 12 || password.length > 256) { setError('Use a password between 12 and 256 characters.'); return; }
    if (password !== confirmation) { setError('The passwords do not match.'); return; }
    setBusy(true); setError('');
    try { await resetResearcherPassword(token, password); setDone(true); setToken(''); setPassword(''); setConfirmation(''); }
    catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  }
  return <ScrollView contentContainerStyle={s.page}><View style={s.card}>
    <Text style={s.brand}>motorstudy</Text><Text style={s.eyebrow}>PRIVATE RESEARCHER ACCESS</Text>
    <Text accessibilityRole="header" style={s.heading}>{done ? 'Your password is ready' : 'Set your researcher password'}</Text>
    <Text style={s.body}>{done ? 'Sign in with your researcher email and the password you chose.' : 'Choose a private password for your researcher account. This link does not change your account permissions.'}</Text>
    {error ? <Text accessibilityRole="alert" style={s.error}>{error}</Text> : null}
    {!done && !token && <Text accessibilityRole="alert" style={s.error}>This password link is invalid. Request a new link from researcher sign-in.</Text>}
    {!done && token && <>
      <Text style={s.label}>New password</Text><TextInput accessibilityLabel="New password" value={password} onChangeText={setPassword} secureTextEntry autoCapitalize="none" autoCorrect={false} editable={!busy} maxLength={256} style={s.input} />
      <Text style={s.label}>Confirm password</Text><TextInput accessibilityLabel="Confirm password" value={confirmation} onChangeText={setConfirmation} secureTextEntry autoCapitalize="none" autoCorrect={false} editable={!busy} maxLength={256} style={s.input} />
      <Pressable accessibilityRole="button" accessibilityLabel="Save researcher password" disabled={busy} onPress={() => { void save(); }} style={s.button}>{busy ? <ActivityIndicator color="white" /> : <Text style={s.buttonText}>Save researcher password</Text>}</Pressable>
    </>}
    <Pressable accessibilityRole="button" accessibilityLabel="Back to researcher sign-in" disabled={busy} onPress={() => { window.history.replaceState({}, '', window.location.pathname); onBack(); }} style={s.back}><Text style={s.backText}>Back to researcher sign-in</Text></Pressable>
  </View></ScrollView>;
}
const s = StyleSheet.create({ page: { flexGrow: 1, backgroundColor: '#F7F6FA', padding: 24, justifyContent: 'center', alignItems: 'center' }, card: { width: '100%', maxWidth: 480, padding: 28, borderRadius: 18, backgroundColor: 'white', gap: 16 }, brand: { fontSize: 24, fontWeight: '700', color: '#6450B4' }, eyebrow: { fontSize: 10, fontWeight: '700', letterSpacing: 1, color: '#716E83' }, heading: { fontSize: 27, fontWeight: '600', color: '#24223C' }, body: { fontSize: 14, lineHeight: 23, color: '#716E83' }, label: { fontSize: 12, fontWeight: '600', color: '#24223C' }, input: { minHeight: 48, borderWidth: 1, borderColor: '#E7E4EE', borderRadius: 9, padding: 12, fontSize: 14 }, button: { minHeight: 48, backgroundColor: '#6450B4', borderRadius: 9, alignItems: 'center', justifyContent: 'center', padding: 12 }, buttonText: { color: 'white', fontWeight: '600' }, back: { minHeight: 44, alignItems: 'center', justifyContent: 'center' }, backText: { color: '#6450B4', fontWeight: '600' }, error: { color: '#A63243', fontSize: 13, lineHeight: 21 } });
