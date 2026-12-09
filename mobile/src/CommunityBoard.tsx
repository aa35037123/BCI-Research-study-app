import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Forum } from './api';

export function CommunityBoard({ forum, sharing, onToggleSharing, busy, disabled, compact = false, onOpen }: {
  forum?: Forum; sharing?: { enabled: boolean; alias: string }; onToggleSharing: () => void;
  busy: boolean; disabled: boolean; compact?: boolean; onOpen: () => void;
}) {
  if (!forum) return <View style={s.card}><Text style={s.body}>The community board is loading. Refresh study data to try again.</Text></View>;
  return <View style={{ gap: 20 }}>
    <View style={s.card}>
      <Text style={s.eyebrow}>COMMUNITY · RESULT BOARD</Text>
      <Text accessibilityRole="header" style={s.heading}>Experiments, shared.</Text>
      <Text style={s.body}>Explore fictional experiments from the community, one contributor at a time. Separate aliases represent participants; survey answers and original files stay private.</Text>
      {!forum.suppressed && <View style={s.summary}>
        <View><Text style={s.number}>{forum.participant_count}</Text><Text style={s.body}>contributors sharing results</Text></View>
        <View><Text style={s.number}>{forum.survey_completion_rate}%</Text><Text style={s.body}>survey completion · {forum.survey_completed_count} of {forum.participant_count} complete</Text></View>
      </View>}
      {forum.suppressed && <View style={s.empty}><Text style={s.title}>A little more company first</Text><Text style={s.body}>{forum.message}</Text></View>}
      {!compact && sharing && <View style={s.sharing}>
        <Text style={s.title}>{sharing.enabled ? disabled ? 'Your shared card is hidden' : 'Your results are shared' : 'Your results are private'}</Text>
        {disabled && <Text style={s.body}>Only active, consented participants can appear on the board.</Text>}
        <Text style={s.body}>Your board alias: {sharing.alias}. Sharing shows your latest session metrics and survey completion progress. It does not show your login ID, answers, file names, or original CSV.</Text>
        <Pressable accessibilityRole="button" accessibilityLabel={sharing.enabled ? 'Stop sharing my results' : 'Share my results'}
          disabled={busy || (!sharing.enabled && disabled)} onPress={onToggleSharing}
          style={[s.button, (busy || (!sharing.enabled && disabled)) && { opacity: 0.5 }]}>
          <Text style={s.buttonText}>{busy ? 'Saving…' : sharing.enabled ? 'Stop sharing my results' : 'Share my results'}</Text>
        </Pressable>
      </View>}
      <Text style={s.small}>Fictional data only · Latest upload per contributor · The board needs at least {forum.minimum_group_size} sharing contributors. Withdrawal removes a contributor's card.</Text>
    </View>
    {!forum.suppressed && (compact ? forum.cards.slice(0, 1) : forum.cards).map(card => <View key={card.alias} style={s.card}>
      <View style={s.cardTop}>
        <View style={s.avatar}><Text style={s.avatarText}>{card.alias.slice(-2)}</Text></View>
        <View style={{ flex: 1, gap: 3 }}><Text accessibilityRole="header" style={s.title}>{card.alias}</Text><Text style={s.small}>Shared experiment · Synthetic records</Text></View>
        <View style={s.badge}><Text style={s.badgeText}>{card.survey.completed ? 'SURVEY COMPLETE' : 'SURVEY IN PROGRESS'}</Text></View>
      </View>
      <View style={s.survey}>
        <View style={s.row}><Text style={s.title}>Survey progress</Text><Text style={s.percent}>{card.survey.completion_rate}%</Text></View>
        <View accessibilityRole="progressbar" accessibilityLabel={`${card.alias} survey completion`} accessibilityValue={{ min: 0, max: 100, now: card.survey.completion_rate }} style={s.track}><View style={[s.fill, { width: `${card.survey.completion_rate}%` }]} /></View>
        <Text style={s.small}>{card.survey.answered_count} of {card.survey.question_count} questions answered · Answers stay private</Text>
      </View>
      <Text style={s.eyebrow}>EXPERIMENT RESULTS</Text>
      {card.results.map(result => <View key={result.session} style={s.result}>
        <View style={s.row}><Text style={s.title}>{result.session === 'OFF_nested' ? 'OFF · training validation' : `${result.session} · held-out replay`}</Text><Text style={s.percent}>{(result.window_balanced_accuracy * 100).toFixed(1)}%</Text></View>
        <Text style={s.small}>Balanced accuracy · {result.n_trials} trials · {(result.window_coverage * 100).toFixed(1)}% coverage</Text>
      </View>)}
    </View>)}
    {compact && <Pressable accessibilityRole="button" accessibilityLabel="Open community board" onPress={onOpen} style={s.button}><Text style={s.buttonText}>Explore the community board →</Text></Pressable>}
  </View>;
}

const s = StyleSheet.create({
  card: { backgroundColor: '#FFFFFF', borderRadius: 18, padding: 24, borderWidth: 1, borderColor: '#E7E4EE', gap: 15 },
  eyebrow: { fontSize: 10, fontWeight: '700', letterSpacing: 1.2, color: '#716E83' },
  heading: { fontSize: 27, fontWeight: '700', letterSpacing: -0.6, color: '#24223C' },
  title: { fontSize: 14, fontWeight: '600', color: '#24223C', lineHeight: 21 }, body: { fontSize: 13, color: '#716E83', lineHeight: 22 },
  small: { fontSize: 11, color: '#716E83', lineHeight: 18 }, number: { fontSize: 30, fontWeight: '600', color: '#6450B4' },
  summary: { flexDirection: 'row', flexWrap: 'wrap', gap: 28, backgroundColor: '#F7F6FA', borderRadius: 12, padding: 18 },
  sharing: { gap: 12, borderTopWidth: 1, borderTopColor: '#E7E4EE', paddingTop: 18 }, empty: { backgroundColor: '#F7F6FA', padding: 18, borderRadius: 12, gap: 8 },
  button: { minHeight: 46, padding: 14, borderRadius: 10, backgroundColor: '#EEEAF9', alignItems: 'center', justifyContent: 'center' },
  buttonText: { color: '#6450B4', fontSize: 13, fontWeight: '600' },
  cardTop: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 12 },
  avatar: { width: 42, height: 42, borderRadius: 14, backgroundColor: '#EEEAF9', alignItems: 'center', justifyContent: 'center' }, avatarText: { color: '#6450B4', fontWeight: '700' },
  badge: { backgroundColor: '#EAF4EF', borderRadius: 6, padding: 7 }, badgeText: { fontSize: 9, fontWeight: '700', color: '#28705D' },
  survey: { gap: 9, backgroundColor: '#F7F6FA', borderRadius: 12, padding: 16 },
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  percent: { fontSize: 16, fontWeight: '700', color: '#6450B4' },
  track: { height: 6, borderRadius: 6, overflow: 'hidden', backgroundColor: '#E7E4EE' }, fill: { height: '100%', backgroundColor: '#6450B4' },
  result: { borderTopWidth: 1, borderTopColor: '#E7E4EE', paddingTop: 14, gap: 5 },
});
