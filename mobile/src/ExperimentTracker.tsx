import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Dashboard, ExperimentArchive, ExperimentDay, request } from './api';
import days from '../shared/experiment-days.json';

export const EXPERIMENT_DAYS = days as { key: ExperimentDay; label: string }[];
export function ExperimentTracker({ data, token, onUpload, compact = false }: { data: Dashboard; token: string; onUpload: (day?: ExperimentDay) => void; compact?: boolean }) {
  const [error, setError] = useState('');
  const [downloading, setDownloading] = useState<string>();
  const archives = data.experiment_archives || [];
  const uploaded = EXPERIMENT_DAYS.filter(day => archives.some(a => a.day === day.key)).length;
  const percent = Math.round(uploaded * 100 / EXPERIMENT_DAYS.length);
  const closed = ['invited', 'withdrawn'].includes(data.status);
  async function download(archive: ExperimentArchive) {
    setDownloading(archive.id); setError('');
    try {
      const file = await request<{ url: string }>(`/api/me/experiment-archives/${archive.id}/`, token);
      const link = document.createElement('a'); link.href = file.url; link.download = archive.original_name; link.click();
    } catch (e) { setError((e as Error).message); }
    finally { setDownloading(undefined); }
  }
  return <View style={s.card}>
    <Text style={s.eyebrow}>EXPERIMENT DATA · UPLOAD TRACKER</Text>
    <View style={s.row}><Text accessibilityRole="header" style={s.heading}>Your experiment uploads</Text><Text style={s.percent}>{percent}%</Text></View>
    <Text style={s.body}>{uploaded} of 3 experiment days uploaded</Text>
    <View accessibilityRole="progressbar" accessibilityLabel="Experiment upload completion" aria-valuemin={0} aria-valuemax={3} aria-valuenow={uploaded} aria-valuetext={`${uploaded} of 3 experiment days uploaded`} style={s.track}><View style={[s.fill, { width: `${percent}%` }]} /></View>
    <Text style={s.small}>Upload one ZIP for each day. The bar grows after each file is saved successfully. Your archives stay private.</Text>
    {error ? <Text accessibilityRole="alert" style={{ color: '#A63243' }}>{error}</Text> : null}
    {EXPERIMENT_DAYS.map((day, index) => {
      const archive = archives.find(a => a.day === day.key);
      return <View key={day.key} style={s.day}>
        <View style={s.row}><View style={[s.number, archive && s.numberDone]}><Text style={[s.numberText, archive && { color: '#28705D' }]}>{index + 1}</Text></View>
          <View style={{ flex: 1, gap: 4 }}><Text accessibilityRole="header" style={s.title}>{day.label}</Text><Text style={[s.small, archive && { color: '#28705D' }]}>{archive ? 'ZIP received' : 'Not uploaded yet'}</Text></View>
        </View>
        {archive && !compact && <View style={{ gap: 5 }}><Text style={s.body}>{archive.original_name}</Text><Text style={s.small}>{(archive.size / 1024 / 1024).toFixed(1)} MB · Received {new Date(archive.created_at).toLocaleDateString()}</Text></View>}
        {!archive ? <Pressable accessibilityRole="button" accessibilityLabel={`Upload ZIP for ${day.label}`} onPress={() => onUpload(day.key)} disabled={closed} style={[s.button, closed && { opacity: 0.5 }]}><Text style={s.buttonText}>Upload ZIP</Text></Pressable>
          : !compact && <Pressable accessibilityRole="button" accessibilityLabel={`Download ZIP for ${day.label}`} disabled={!!downloading} onPress={() => { void download(archive); }} style={s.button}><Text style={s.buttonText}>{downloading === archive.id ? 'Downloading…' : 'Download ZIP'}</Text></Pressable>}
      </View>;
    })}
    {uploaded === 3 && <Text style={[s.title, { color: '#28705D' }]}>All three experiment days are uploaded.</Text>}
  </View>;
}
const s = StyleSheet.create({
  card: { backgroundColor: '#FFFFFF', borderRadius: 18, padding: 24, borderWidth: 1, borderColor: '#E7E4EE', gap: 16 },
  eyebrow: { fontSize: 10, letterSpacing: 1, fontWeight: '700', color: '#716E83' },
  heading: { fontSize: 22, fontWeight: '700', color: '#24223C', flexShrink: 1 },
  percent: { fontSize: 28, fontWeight: '600', color: '#6450B4' }, title: { fontSize: 14, fontWeight: '600', color: '#24223C' },
  body: { fontSize: 13, lineHeight: 21, color: '#716E83' }, small: { fontSize: 11, lineHeight: 18, color: '#716E83' },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 14 },
  track: { height: 10, borderRadius: 8, backgroundColor: '#E7E4EE', overflow: 'hidden' }, fill: { height: '100%', backgroundColor: '#6450B4', borderRadius: 8 },
  day: { borderTopWidth: 1, borderTopColor: '#E7E4EE', paddingTop: 18, gap: 12 },
  number: { width: 34, height: 34, borderRadius: 17, backgroundColor: '#EEEAF9', alignItems: 'center', justifyContent: 'center' },
  numberDone: { backgroundColor: '#EAF4EF' }, numberText: { color: '#6450B4', fontWeight: '700' },
  button: { minHeight: 44, borderRadius: 9, backgroundColor: '#EEEAF9', padding: 12, justifyContent: 'center', alignItems: 'center' }, buttonText: { color: '#6450B4', fontSize: 13, fontWeight: '600' },
});
