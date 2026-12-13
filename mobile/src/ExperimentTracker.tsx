import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Dashboard, ExperimentArchive, ExperimentDay, request } from './api';
import { EXPERIMENT_DAYS, sessionSchedule } from './experiments';

export function ExperimentTracker({ data, token, onUpload, onViewAll, compact = false }: { data: Dashboard; token: string; onUpload: (day?: ExperimentDay) => void; onViewAll?: () => void; compact?: boolean }) {
  const [error, setError] = useState('');
  const [downloading, setDownloading] = useState<string>();
  const [filter, setFilter] = useState<'all' | 'offline' | 'online'>('all');
  const sessions = data.experiment_schedule || EXPERIMENT_DAYS;
  const archives = data.experiment_archives || [];
  const uploaded = sessions.filter(day => archives.some(a => a.day === day.key)).length;
  const percent = sessions.length ? Math.round(uploaded * 100 / sessions.length) : 0;
  const closed = ['invited', 'withdrawn'].includes(data.status);
  const visible = compact ? sessions.filter(day => !archives.some(a => a.day === day.key)).slice(0, 2) : sessions.filter(day => filter === 'all' || day.kind === filter);
  async function download(archive: ExperimentArchive) {
    setDownloading(archive.id); setError('');
    try {
      const file = await request<{ url: string }>(`/api/me/experiment-archives/${archive.id}/`, token);
      const link = document.createElement('a'); link.href = file.url; link.download = archive.original_name; link.click();
    } catch (e) { setError((e as Error).message); }
    finally { setDownloading(undefined); }
  }
  return <View style={s.card}>
    <Text style={s.eyebrow}>EXPERIMENT SCHEDULE · UPLOAD TRACKER</Text>
    <View style={s.row}><Text accessibilityRole="header" style={s.heading}>Your experiment sessions</Text><Text style={s.percent}>{percent}%</Text></View>
    <Text style={s.body}>{uploaded} of {sessions.length} experiment sessions uploaded</Text>
    <View accessibilityRole="progressbar" accessibilityLabel="Experiment upload completion" aria-valuemin={0} aria-valuemax={sessions.length} aria-valuenow={uploaded} aria-valuetext={`${uploaded} of ${sessions.length} experiment sessions uploaded`} style={s.track}><View style={[s.fill, { width: `${percent}%` }]} /></View>
    <View style={[s.row, { justifyContent: 'flex-start', flexWrap: 'wrap' }]}>{(['offline', 'online'] as const).map(kind => <Text key={kind} style={s.summary}>{kind === 'offline' ? 'Offline' : 'Online'} · {sessions.filter(d => d.kind === kind && archives.some(a => a.day === d.key)).length}/{sessions.filter(d => d.kind === kind).length} uploaded</Text>)}</View>
    <Text style={s.small}>Fictional demo schedule · October–December 2026 · Central Time (CT). Upload one ZIP after each session. Your progress updates when the file is saved; archives stay private.</Text>
    {!compact && <View accessibilityRole="radiogroup" accessibilityLabel="Session type" style={[s.row, { gap: 8 }]}>{(['all', 'offline', 'online'] as const).map(kind => <Pressable key={kind} accessibilityRole="radio" accessibilityLabel={kind === 'all' ? 'All sessions' : `${kind === 'offline' ? 'Offline' : 'Online'} sessions`} aria-checked={filter === kind} onPress={() => setFilter(kind)} style={[s.filter, filter === kind && s.filterActive]}><Text style={[s.buttonText, filter === kind && { color: 'white' }]}>{kind === 'all' ? 'All' : kind === 'offline' ? 'Offline' : 'Online'} ({sessions.filter(d => kind === 'all' || d.kind === kind).length})</Text></Pressable>)}</View>}
    {compact && visible.length > 0 && <Text style={s.title}>Next sessions to upload</Text>}
    {error ? <Text accessibilityRole="alert" style={{ color: '#A63243' }}>{error}</Text> : null}
    {visible.map(day => {
      const archive = archives.find(a => a.day === day.key);
      return <View key={day.key} style={s.day}>
        <View style={s.row}><View style={[s.number, archive && s.numberDone]}><Text style={[s.numberText, archive && { color: '#28705D' }]}>{day.number}</Text></View>
          <View style={{ flex: 1, gap: 5 }}><Text accessibilityRole="header" style={s.title}>{day.label}</Text><Text style={s.schedule}>{sessionSchedule(day)}</Text><Text style={[s.small, archive && { color: '#28705D' }]}>{archive ? 'ZIP received' : 'Not uploaded yet'}</Text></View>
        </View>
        {archive && !compact && <View style={{ gap: 5 }}><Text style={s.body}>{archive.original_name}</Text><Text style={s.small}>{archive.size < 1048576 ? `${(archive.size / 1024).toFixed(1)} KB` : `${(archive.size / 1048576).toFixed(1)} MB`} · Received {new Date(archive.created_at).toLocaleDateString()}</Text></View>}
        {!archive ? <Pressable accessibilityRole="button" accessibilityLabel={`Upload ZIP for ${day.label}`} onPress={() => onUpload(day.key)} disabled={closed} style={[s.button, closed && { opacity: 0.5 }]}><Text style={s.buttonText}>Upload ZIP</Text></Pressable>
          : !compact && <Pressable accessibilityRole="button" accessibilityLabel={`Download ZIP for ${day.label}`} disabled={!!downloading} onPress={() => { void download(archive); }} style={s.button}><Text style={s.buttonText}>{downloading === archive.id ? 'Downloading…' : 'Download ZIP'}</Text></Pressable>}
      </View>;
    })}
    {uploaded === sessions.length && <Text style={[s.title, { color: '#28705D' }]}>All {sessions.length} experiment sessions are uploaded.</Text>}
    {compact && onViewAll && <Pressable accessibilityRole="button" accessibilityLabel="View all experiment sessions" onPress={onViewAll} style={s.button}><Text style={s.buttonText}>View all {sessions.length} sessions</Text></Pressable>}
  </View>;
}
const s = StyleSheet.create({
  card: { backgroundColor: '#FFFFFF', borderRadius: 18, padding: 24, borderWidth: 1, borderColor: '#E7E4EE', gap: 16 },
  eyebrow: { fontSize: 10, letterSpacing: 1, fontWeight: '700', color: '#716E83' },
  heading: { fontSize: 22, fontWeight: '700', color: '#24223C', flexShrink: 1 },
  percent: { fontSize: 28, fontWeight: '600', color: '#6450B4' }, title: { fontSize: 14, fontWeight: '600', color: '#24223C' },
  body: { fontSize: 13, lineHeight: 21, color: '#716E83' }, small: { fontSize: 11, lineHeight: 18, color: '#716E83' },
  schedule: { color: '#6450B4', fontSize: 12, lineHeight: 20, fontWeight: '500' }, summary: { fontSize: 12, color: '#6450B4', backgroundColor: '#EEEAF9', borderRadius: 8, padding: 10 },
  filter: { flex: 1, minHeight: 44, borderRadius: 9, borderWidth: 1, borderColor: '#E7E4EE', alignItems: 'center', justifyContent: 'center', padding: 8 }, filterActive: { backgroundColor: '#6450B4', borderColor: '#6450B4' },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 14 },
  track: { height: 10, borderRadius: 8, backgroundColor: '#E7E4EE', overflow: 'hidden' }, fill: { height: '100%', backgroundColor: '#6450B4', borderRadius: 8 },
  day: { borderTopWidth: 1, borderTopColor: '#E7E4EE', paddingTop: 18, gap: 12 },
  number: { width: 34, height: 34, borderRadius: 17, backgroundColor: '#EEEAF9', alignItems: 'center', justifyContent: 'center' },
  numberDone: { backgroundColor: '#EAF4EF' }, numberText: { color: '#6450B4', fontWeight: '700' },
  button: { minHeight: 44, borderRadius: 9, backgroundColor: '#EEEAF9', padding: 12, justifyContent: 'center', alignItems: 'center' }, buttonText: { color: '#6450B4', fontSize: 13, fontWeight: '600' },
});
