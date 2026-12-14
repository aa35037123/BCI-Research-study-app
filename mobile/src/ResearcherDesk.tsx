import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TextInput, useWindowDimensions, View } from 'react-native';
import { Dashboard, request } from './api';
import { EXPERIMENT_DAYS, sessionSchedule } from './experiments';
import { SURVEY_QUESTIONS } from './survey';
import { surveyCsv } from '../shared/research-export.mjs';
import { requestParticipantAccessCode } from './amplify';

const C = { ink: '#24223C', muted: '#716E83', purple: '#6450B4', pale: '#EEEAF9', bg: '#F7F6FA', line: '#E7E4EE', green: '#28705D', greenPale: '#EAF4EF' };
const date = (value?: string) => value ? new Date(value).toLocaleDateString() : 'Not submitted';
const completeSurvey = (p: Dashboard) => p.survey?.complete === true || p.survey?.version === 2;
function Action({ title, onPress, disabled = false }: { title: string; onPress: () => void; disabled?: boolean }) {
  return <Pressable accessibilityRole="button" accessibilityLabel={title} disabled={disabled} onPress={onPress} style={[s.button, disabled && { opacity: 0.5 }]}><Text style={s.buttonText}>{title}</Text></Pressable>;
}
export function ResearcherDesk({ token, onLogout, sessionError }: { token: string; onLogout: () => void; sessionError: string }) {
  const { width } = useWindowDimensions();
  const [records, setRecords] = useState<Dashboard[]>([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<'all' | 'survey' | 'uploads' | 'withdrawn'>('all');
  const [selectedId, setSelectedId] = useState<string>();
  const [downloading, setDownloading] = useState<string>();
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [enrolling, setEnrolling] = useState(false);
  const [enrollmentMessage, setEnrollmentMessage] = useState('');
  const generation = useRef(0);
  const load = useCallback(async () => {
    const current = ++generation.current;
    setLoading(true); setError('');
    try {
      const result = await request<{ participants: Dashboard[] }>('/api/research/', token);
      if (current === generation.current) setRecords(result.participants);
    } catch (e) { if (current === generation.current) { setRecords([]); setError((e as Error).message); } }
    finally { if (current === generation.current) setLoading(false); }
  }, [token]);
  useEffect(() => { void load(); return () => { generation.current++; }; }, [load]);
  const visible = records.filter(p => p.participant_id.toLowerCase().includes(search.trim().toLowerCase()) && (filter === 'all' || filter === 'survey' && !completeSurvey(p) || filter === 'uploads' && (p.experiment_archives?.length || 0) < (p.experiment_schedule || EXPERIMENT_DAYS).length || filter === 'withdrawn' && p.status === 'withdrawn'));
  const selected = visible.find(p => p.participant_id === selectedId) || visible[0];
  const schedule = selected?.experiment_schedule || EXPERIMENT_DAYS;
  async function addParticipant() {
    setEnrolling(true); setError(''); setEnrollmentMessage('');
    try {
      const result = await request<{ username: string }>('/api/research/participants/', token, { username, email });
      setUsername(result.username);
      await load();
      setEnrollmentMessage('Participant enrolled. Choose Send setup email to let them set their access code.');
    } catch (e) { setError((e as Error).message); }
    finally { setEnrolling(false); }
  }
  async function sendSetupEmail() {
    setEnrolling(true); setError(''); setEnrollmentMessage('');
    try {
      await requestParticipantAccessCode(username);
      setEnrollmentMessage('Setup requested. If this username has an enrolled email, Amplify will send its Reset your password message.');
    } catch (e) { setError((e as Error).message); }
    finally { setEnrolling(false); }
  }
  async function download(id: string, name: string) {
    const current = generation.current;
    setDownloading(id); setError('');
    try {
      const { url } = await request<{ url: string }>(`/api/research/experiment-archives/${id}/`, token);
      if (current === generation.current) { const anchor = document.createElement('a'); anchor.href = url; anchor.download = name; anchor.click(); }
    } catch (e) { if (current === generation.current) setError((e as Error).message); }
    finally { if (current === generation.current) setDownloading(undefined); }
  }

  function exportSurveys() {
    const csv = surveyCsv(records, SURVEY_QUESTIONS.map(q => q.key), EXPERIMENT_DAYS.length);
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const link = document.createElement('a'); link.href = url; link.download = `motor-study-surveys-${new Date().toISOString().slice(0, 10)}.csv`; link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return <ScrollView contentContainerStyle={[s.page, width < 700 && { padding: 20 }]}>
    <View style={[s.row, { flexWrap: 'wrap' }]}><View style={{ flex: 1, minWidth: 210, gap: 8 }}><Text style={s.eyebrow}>MOTORSTUDY · PRIVATE RESEARCHER SPACE</Text><Text accessibilityRole="header" style={s.heading}>Researcher dashboard</Text><Text style={s.body}>Review participant submissions and download private study files.</Text></View><Action title="Sign out" onPress={onLogout} /></View>
    <View style={s.notice}><Text style={s.body}>Fictional showcase data · Participant access codes are chosen privately by each participant.</Text></View>
    <View style={s.card}>
      <Text accessibilityRole="header" style={s.section}>Add participant</Text>
      <Text style={s.body}>Create a login or link an existing Auth account to this study.</Text>
      <TextInput accessibilityLabel="Participant username" placeholder="Participant username, e.g. weichehsu" value={username} onChangeText={setUsername} autoCapitalize="none" autoCorrect={false} editable={!enrolling} maxLength={64} style={s.input} />
      <TextInput accessibilityLabel="Participant delivery email" placeholder="Delivery email" value={email} onChangeText={setEmail} autoCapitalize="none" autoCorrect={false} keyboardType="email-address" editable={!enrolling} maxLength={254} style={s.input} />
      <View style={[s.row, { flexWrap: 'wrap' }]}>
        <Action title="Add or link participant" onPress={() => { void addParticipant(); }} disabled={enrolling || !username.trim() || !email.trim()} />
        <Action title="Send setup email" onPress={() => { void sendSetupEmail(); }} disabled={enrolling || !username.trim()} />
      </View>
      {enrollmentMessage ? <Text accessibilityLiveRegion="polite" style={s.body}>{enrollmentMessage}</Text> : null}
    </View>
    <View style={[s.row, { flexWrap: 'wrap' }]}>{[
      ['Participants', records.length], ['Surveys complete', records.filter(completeSurvey).length], ['ZIP files received', records.reduce((n, p) => n + (p.experiment_archives?.length || 0), 0)],
    ].map(([label, count]) => <View key={label} style={s.metric}><Text style={s.body}>{label}</Text><Text style={s.value}>{count}</Text></View>)}</View>
    <View style={[s.row, { flexWrap: 'wrap' }]}><Action title={loading ? 'Refreshing records…' : 'Refresh records'} onPress={() => { void load(); }} disabled={loading} /><Action title="Export survey CSV" onPress={exportSurveys} disabled={loading || !records.length} /></View>
    {(error || sessionError) ? <Text accessibilityRole="alert" style={s.error}>{error || sessionError}</Text> : null}
    {loading && <View style={s.row}><ActivityIndicator color={C.purple} /><Text style={s.body}>Loading private participant records…</Text></View>}
    <View style={[s.columns, width < 1050 && { flexDirection: 'column' }]}>
      <View style={[s.card, { flex: 0.8 }]}>
        <Text accessibilityRole="header" style={s.section}>Participants</Text>
        <TextInput accessibilityLabel="Search participant ID" placeholder="Search participant ID" value={search} onChangeText={setSearch} autoCapitalize="none" autoCorrect={false} style={s.input} />
        <View accessibilityRole="radiogroup" accessibilityLabel="Filter participants" style={[s.row, { flexWrap: 'wrap', gap: 8 }]}>{([
          ['all', 'All'], ['survey', 'Survey pending'], ['uploads', 'Uploads pending'], ['withdrawn', 'Withdrawn'],
        ] as const).map(([key, label]) => <Pressable key={key} accessibilityRole="radio" accessibilityLabel={label} aria-checked={filter === key} onPress={() => setFilter(key)} style={[s.filter, filter === key && { backgroundColor: C.purple }]}><Text style={{ color: filter === key ? 'white' : C.purple, fontSize: 12 }}>{label}</Text></Pressable>)}</View>
        <Text style={s.small}>{visible.length} participant{visible.length === 1 ? '' : 's'} shown</Text>
        {!loading && !visible.length && <Text style={s.body}>No participants match your search and filters.</Text>}
        {visible.map(p => <Pressable key={p.participant_id} accessibilityRole="button" accessibilityLabel={`View participant ${p.participant_id}`} aria-pressed={selected?.participant_id === p.participant_id} onPress={() => setSelectedId(p.participant_id)} style={[s.participant, selected?.participant_id === p.participant_id && { borderColor: C.purple, backgroundColor: '#FAF8FE' }]}><View style={[s.row, { flexWrap: 'wrap' }]}><Text style={s.title}>{p.participant_id}</Text><Text style={s.small}>{p.status}</Text></View><Text style={s.small}>Survey {p.survey?.answered_count || (p.survey ? 2 : 0)}/{SURVEY_QUESTIONS.length} · ZIPs {p.experiment_archives?.length || 0}/{(p.experiment_schedule || EXPERIMENT_DAYS).length}</Text></Pressable>)}
      </View>
      {selected && <View accessibilityLabel={`Participant details ${selected.participant_id}`} style={[s.card, { flex: 1.5 }]}>
        <View style={[s.row, { flexWrap: 'wrap' }]}><Text accessibilityRole="header" style={s.section}>Participant {selected.participant_id}</Text><Text style={s.status}>{selected.status.toUpperCase()}</Text></View>
        <Text style={s.body}>Joined {date(selected.joined_at)} · {selected.tasks.filter(t => t.completed_at).length}/{selected.tasks.length} study tasks complete</Text>
        <View style={s.sectionBlock}><Text accessibilityRole="header" style={s.section}>Survey responses</Text><Text style={s.body}>{selected.survey?.answered_count || (selected.survey ? 2 : 0)} of {SURVEY_QUESTIONS.length} questions answered{selected.survey ? ` · Submitted ${date(selected.survey.submitted_at)}` : ''}</Text>
          {selected.survey?.expanded_at && <Text style={s.small}>Expanded survey completed {date(selected.survey.expanded_at)}</Text>}
          {SURVEY_QUESTIONS.map(q => <View key={q.key} style={s.answer}><Text style={[s.body, { flex: 1 }]}>{q.title}</Text><Text style={s.title}>{selected.survey?.[q.key] != null ? `${selected.survey[q.key]} / 5` : 'Not answered'}</Text></View>)}
        </View>
        <View style={s.sectionBlock}><Text accessibilityRole="header" style={s.section}>Experiment uploads</Text><Text style={s.body}>{selected.experiment_archives?.length || 0} of {schedule.length} sessions uploaded · ZIP files up to 1 GiB each</Text>
          {schedule.map(day => { const archive = selected.experiment_archives?.find(a => a.day === day.key); return <View key={day.key} style={s.file}>
            <View style={[s.row, { alignItems: 'flex-start' }]}><View style={{ flex: 1, gap: 5 }}><Text style={s.title}>{day.label}</Text><Text style={s.small}>{sessionSchedule(day)} · CT</Text></View><Text style={[s.small, { color: archive ? C.green : C.muted }]}>{archive ? 'ZIP received' : 'Awaiting upload'}</Text></View>
            {archive && <><Text style={s.body}>{archive.original_name}</Text><Text style={s.small}>{archive.size < 1048576 ? `${(archive.size / 1024).toFixed(1)} KB` : `${(archive.size / 1048576).toFixed(1)} MB`} · Received {date(archive.created_at)}</Text><Action title={`Download ZIP ${selected.participant_id} ${day.label}`} disabled={!!downloading} onPress={() => { void download(archive.id, archive.original_name); }} /></>}
          </View>; })}
        </View>
      </View>}
    </View>
  </ScrollView>;
}
const s = StyleSheet.create({
  page: { padding: 36, gap: 24, backgroundColor: C.bg, flexGrow: 1 }, row: { flexDirection: 'row', alignItems: 'center', gap: 14, justifyContent: 'space-between' },
  columns: { flexDirection: 'row', alignItems: 'flex-start', gap: 24 }, card: { width: '100%', backgroundColor: 'white', padding: 24, borderRadius: 18, borderWidth: 1, borderColor: C.line, gap: 16 },
  heading: { fontSize: 30, fontWeight: '700', color: C.ink }, eyebrow: { fontSize: 10, letterSpacing: 1, color: C.purple, fontWeight: '700' }, section: { fontSize: 20, fontWeight: '600', color: C.ink }, title: { fontSize: 13, fontWeight: '600', color: C.ink }, body: { fontSize: 13, lineHeight: 21, color: C.muted }, small: { fontSize: 11, lineHeight: 18, color: C.muted },
  notice: { padding: 18, borderRadius: 12, backgroundColor: C.pale }, metric: { flex: 1, minWidth: 135, backgroundColor: 'white', padding: 20, borderRadius: 14, gap: 8 }, value: { fontSize: 32, fontWeight: '600', color: C.purple },
  button: { minHeight: 44, borderRadius: 9, backgroundColor: C.pale, padding: 12, alignItems: 'center', justifyContent: 'center' }, buttonText: { color: C.purple, fontSize: 12, fontWeight: '600', textAlign: 'center' },
  input: { minHeight: 48, borderWidth: 1, borderColor: C.line, borderRadius: 9, padding: 12, fontSize: 14, color: C.ink }, filter: { minHeight: 44, padding: 10, justifyContent: 'center', borderRadius: 8, borderWidth: 1, borderColor: C.line }, participant: { borderWidth: 1, borderColor: C.line, borderRadius: 10, padding: 14, gap: 8 }, status: { color: C.purple, backgroundColor: C.pale, borderRadius: 7, padding: 8, fontSize: 10, fontWeight: '600' },
  sectionBlock: { gap: 12, paddingTop: 18, borderTopWidth: 1, borderTopColor: C.line }, answer: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: C.line }, file: { gap: 9, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: C.line }, error: { color: '#A63243', fontSize: 13, lineHeight: 21 },
});
