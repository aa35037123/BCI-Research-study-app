import React, { useEffect, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { Dashboard, request } from './api';
import { SURVEY_QUESTIONS } from './survey';

export function ResearcherDesk({ token, onLogout, sessionError }: { token: string; onLogout: () => void; sessionError: string }) {
  const [records, setRecords] = useState<Dashboard[]>([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    let active = true;
    request<{ participants: Dashboard[] }>('/api/research/', token)
      .then(result => { if (active) setRecords(result.participants); })
      .catch(e => { if (active) setError(e.message); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [token]);
  async function download(id: string, name: string, zip = false) {
    try {
      if (zip) {
        const { url } = await request<{ url: string }>(`/api/research/experiment-archives/${id}/`, token);
        const anchor = document.createElement('a'); anchor.href = url; anchor.download = name; anchor.click(); return;
      }
      const file = await request<Blob>(`/api/research/uploads/${id}/`, token);
      const url = URL.createObjectURL(file);
      const anchor = document.createElement('a'); anchor.href = url; anchor.download = name; anchor.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (e) { setError((e as Error).message); }
  }
  return <ScrollView contentContainerStyle={{ padding: 32, gap: 24, backgroundColor: '#F7F6FA', flexGrow: 1 }}>
    <Text accessibilityRole="header" style={{ fontSize: 28, fontWeight: '600' }}>Researcher desk</Text>
    <Text>Fictional study · synthetic records only. Access is granted separately from participant enrollment.</Text>
    <Pressable accessibilityRole="button" accessibilityLabel="Sign out" onPress={onLogout}><Text style={{ color: '#6450B4' }}>Sign out</Text></Pressable>
    {error ? <Text accessibilityRole="alert">{error}</Text> : null}
    {sessionError ? <Text accessibilityRole="alert">{sessionError}</Text> : null}
    {loading ? <Text>Loading study records…</Text> : null}
    {!loading && !records.length && !error ? <Text>No fictional participants have been enrolled.</Text> : null}
    {records.map(p => <View key={p.participant_id} style={{ backgroundColor: 'white', padding: 24, borderRadius: 12, gap: 12 }}>
      <Text accessibilityRole="header" style={{ fontSize: 20 }}>{p.participant_id} · {p.status}</Text>
      <Text>{p.tasks.filter(t => t.completed_at).length} / 3 tasks complete</Text>
      {p.survey && <View style={{ gap: 6 }}><Text>Survey: {p.survey.answered_count || 2} / {p.survey.question_count || 2} questions answered</Text>{SURVEY_QUESTIONS.filter(q => p.survey?.[q.key] != null).map(q => <Text key={q.key}>{q.title} {p.survey![q.key]} / 5</Text>)}</View>}
      <Text>{p.experiment_archives?.length || 0} / 3 experiment days uploaded</Text>
      {p.experiment_archives?.map(a => <View key={a.id} style={{ gap: 6 }}><Text>{a.day.replaceAll('_', ' ')} · {a.original_name} · {(a.size / 1024 / 1024).toFixed(1)} MB</Text><Pressable accessibilityRole="button" accessibilityLabel={`Download ZIP ${p.participant_id} ${a.day}`} onPress={() => download(a.id, a.original_name, true)}><Text style={{ color: '#6450B4' }}>Download ZIP</Text></Pressable></View>)}
      {p.uploads.map(u => <View key={u.id} style={{ gap: 6 }}><Text>{u.session_id} · {u.original_name}</Text>
        <Pressable accessibilityRole="button" accessibilityLabel={`Download CSV ${p.participant_id} ${u.session_id}`} onPress={() => download(u.id, u.original_name)}><Text style={{ color: '#6450B4' }}>Download CSV</Text></Pressable></View>)}
    </View>)}
  </ScrollView>;
}
