import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator, Linking, Modal, Platform, Pressable, RefreshControl, ScrollView,
  StyleSheet, Text, TextInput, useWindowDimensions, View,
} from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { Feather } from '@expo/vector-icons';
import * as DocumentPicker from 'expo-document-picker';
import { AMPLIFY_MODE, API_URL, ApiError, Community, Dashboard, ExperimentDay, request, Task } from './src/api';
import { ExperimentTracker } from './src/ExperimentTracker';
import { EXPERIMENT_DAYS, sessionSchedule } from './src/experiments';
import { uploadExperimentZip, requestParticipantAccessCode, requestResearcherPasswordReset } from './src/amplify';
import { ResearcherPasswordSetup } from './src/ResearcherPasswordSetup';
import { ResearcherDesk } from './src/ResearcherDesk';
import { CommunityBoard } from './src/CommunityBoard';
import { SURVEY_QUESTIONS, SurveyKey } from './src/survey';

const C = { ink: '#24223C', muted: '#716E83', purple: '#6450B4', pale: '#EEEAF9', bg: '#F7F6FA', line: '#E7E4EE', green: '#28705D', greenPale: '#EAF4EF', white: '#FFFFFF', red: '#A63243' };
const websitePreview = process.env.EXPO_PUBLIC_WEBSITE_PREVIEW === 'true';
const showcaseId = process.env.EXPO_PUBLIC_SHOWCASE_PARTICIPANT_ID || '';
const showcaseCode = process.env.EXPO_PUBLIC_SHOWCASE_ACCESS_CODE || '';
const showcaseLogin = AMPLIFY_MODE && !websitePreview && !!showcaseId && !!showcaseCode;
type IconName = React.ComponentProps<typeof Feather>['name'];
type Tab = 'Overview' | 'My tasks' | 'My results' | 'Community';
type Dialog = 'briefing' | 'survey' | 'upload' | 'consent' | 'withdraw' | null;
const nav: { title: Tab; icon: IconName }[] = [{ title: 'Overview', icon: 'grid' }, { title: 'My tasks', icon: 'check-square' }, { title: 'My results', icon: 'bar-chart-2' }, { title: 'Community', icon: 'users' }];
const date = (value: string) => new Date(value.length === 10 ? value + 'T12:00:00Z' : value).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
const pct = (value: number) => `${(value * 100).toFixed(1)}%`;

function Icon({ name, color = C.purple, size = 20 }: { name: IconName; color?: string; size?: number }) {
  return <Feather name={name} color={color} size={size} accessible={false} />;
}
function Button({ title, onPress, secondary = false, disabled = false, loading = false, icon }: { title: string; onPress: () => void; secondary?: boolean; disabled?: boolean; loading?: boolean; icon?: IconName }) {
  return <Pressable accessibilityRole="button" accessibilityLabel={title} accessibilityState={{ disabled: disabled || loading, busy: loading }} disabled={disabled || loading} onPress={onPress} style={({ pressed }) => [s.button, secondary && s.buttonSecondary, (disabled || loading) && { opacity: .55 }, pressed && { opacity: .8 }]}>
    {loading ? <ActivityIndicator color={secondary ? C.purple : C.white} size="small" /> : icon ? <Icon name={icon} size={17} color={secondary ? C.purple : C.white} /> : null}
    <Text style={[s.buttonText, secondary && { color: C.purple }]}>{title}</Text>
  </Pressable>;
}
function Brand({ small = false }: { small?: boolean }) {
  return <View style={s.brand}><View style={s.brandMark} accessibilityElementsHidden><View style={[s.signal, { height: 13 }]} /><View style={[s.signal, { height: 24 }]} /><View style={[s.signal, { height: 18 }]} /></View>
    <View><Text style={s.brandName}>motor<Text style={{ color: C.purple }}>study</Text></Text>{!small && <Text style={s.brandSub}>A little focus. A shared discovery.</Text>}</View></View>;
}
function Tag({ label, green = false }: { label: string; green?: boolean }) {
  return <View style={[s.tag, green && { backgroundColor: C.greenPale }]}><View style={[s.dot, { backgroundColor: green ? C.green : C.purple }]} /><Text style={[s.tagText, green && { color: C.green }]}>{label}</Text></View>;
}
function SectionTitle({ title, eyebrow, detail }: { title: string; eyebrow?: string; detail?: string }) {
  return <View style={{ gap: 7, marginBottom: 22 }}>{eyebrow && <Text style={s.eyebrow}>{eyebrow}</Text>}<Text accessibilityRole="header" style={s.sectionTitle}>{title}</Text>{detail && <Text style={s.body}>{detail}</Text>}</View>;
}
function Notice({ message, error = false, onDismiss }: { message: string; error?: boolean; onDismiss?: () => void }) {
  return <View accessibilityRole="alert" accessibilityLiveRegion="polite" style={[s.notice, error && { backgroundColor: '#FFF0F1', borderColor: '#F0CDD1' }]}>
    <Icon name={error ? 'alert-circle' : 'check-circle'} color={error ? C.red : C.green} size={19} /><Text style={[s.body, { flex: 1, color: error ? C.red : C.green }]}>{message}</Text>
    {onDismiss && <Pressable accessibilityRole="button" accessibilityLabel="Dismiss message" onPress={onDismiss} style={s.iconButton}><Icon name="x" size={18} color={error ? C.red : C.green} /></Pressable>}
  </View>;
}

function Login({ onLogin, initialMessage }: { onLogin: (token: string, role?: string) => void; initialMessage: string }) {
  const { width } = useWindowDimensions();
  const [researcherLogin, setResearcherLogin] = useState(false);
  const [resetFlow, setResetFlow] = useState(() => AMPLIFY_MODE && typeof window !== 'undefined' ? new URL(window.location.href).searchParams.get('auth') : null);
  const [resetSent, setResetSent] = useState(false);
  const [id, setId] = useState('');
  const [code, setCode] = useState('');
  const [visible, setVisible] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(initialMessage);
  async function login() {
    if (websitePreview) return;
    if (!id.trim() || !code) { setError(researcherLogin ? 'Enter your researcher email and password.' : 'Enter your participant ID and access code.'); return; }
    setBusy(true); setError('');
    try { const result = await request<{ token: string; role?: string }>('/api/auth/login/', undefined, { participant_id: id.trim(), access_code: code, ...(AMPLIFY_MODE ? { expected_role: researcherLogin ? 'researcher' : 'participant' } : {}) }); onLogin(result.token, result.role); }
    catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  }
  async function requestPasswordLink() {
    setBusy(true); setError(''); setResetSent(false);
    try { await (researcherLogin ? requestResearcherPasswordReset(id) : requestParticipantAccessCode(id)); setResetSent(true); }
    catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  }
  function switchLogin() { setResearcherLogin(!researcherLogin); setId(''); setCode(''); setError(''); setResetSent(false); }
  if (resetFlow === 'reset' || resetFlow === 'participant-reset') {
    const participant = resetFlow === 'participant-reset';
    return <ResearcherPasswordSetup participant={participant} onBack={() => { setResetFlow(null); setResearcherLogin(!participant); setCode(''); setError(''); }} />;
  }
  return <ScrollView contentContainerStyle={[s.loginPage, width < 800 && { padding: 24 }]} keyboardShouldPersistTaps="handled">
    <View style={{ width: '100%', maxWidth: 1100 }}><Brand /><View style={[s.loginLayout, width < 800 && { flexDirection: 'column', gap: 32 }]}>
      <View style={{ flex: 1, gap: 22 }}><Text style={s.eyebrow}>MOTOR IMAGERY · RESEARCH COMPANION</Text><Text accessibilityRole="header" style={[s.loginHeading, width < 800 && { fontSize: 40 }]}>Small steps.{'\n'}Shared progress.</Text><Text style={[s.body, { maxWidth: 420, fontSize: 17, lineHeight: 27 }]}>Your space to take part, reflect, and see how your contribution fits into the bigger picture.</Text>
        {width >= 800 && <View style={s.orbitArt} accessible accessibilityLabel="Abstract illustration of a shared research community"><View style={s.orbitOuter} /><View style={s.orbitInner} /><View style={s.orbitCenter}><Icon name="activity" size={46} color={C.purple} /></View><View style={[s.orbitDot, { left: 48, top: 30 }]} /><View style={[s.orbitDot, { right: 60, bottom: 16, backgroundColor: '#A7CDB8' }]} /><Text style={s.artCaption}>INDIVIDUAL EXPERIENCES. COLLECTIVE INSIGHT.</Text></View>}
      </View>
      <View style={[s.loginCard, { flex: width >= 800 ? .85 : undefined }]}>
        <Tag label={researcherLogin ? "RESEARCHER SPACE" : "PARTICIPANT SPACE"} /><Text accessibilityRole="header" style={[s.sectionTitle, { fontSize: 28, marginTop: 24 }]}>{researcherLogin ? 'Researcher sign-in' : 'Welcome to the study'}</Text><Text style={[s.body, { marginTop: 10, marginBottom: 24 }]}>{researcherLogin ? 'Use your private email and password to review surveys, upload progress, and study files. Only enrolled researchers have access.' : showcaseLogin ? 'Explore the study with the public demo login below, or enter your own fictional participant credentials.' : 'Sign in with your fictional participant ID and the private access code generated for you.'}</Text>
        {error ? <Notice message={error} error /> : null}
        {websitePreview && <View accessibilityLiveRegion="polite" style={[s.sidebarNote, { marginBottom: 24, gap: 8 }]}><Text style={s.taskTitle}>Website preview</Text><Text style={s.body}>The study server is not connected yet. Sign-in, surveys, uploads, and researcher access will be available after server setup.</Text></View>}
        {showcaseLogin && !researcherLogin && <View style={[s.sidebarNote, { marginBottom: 24, gap: 12 }]}>
          <Text accessibilityRole="header" style={s.taskTitle}>Try the public demo</Text>
          <View style={{ gap: 6 }}><Text selectable style={s.body}>Participant ID: {showcaseId}</Text><Text selectable style={s.body}>Access code: {showcaseCode}</Text></View>
          <Text style={s.caption}>Shared showcase account · Fictional records only. Anyone using this login can see its records and changes.</Text>
          <Button title="Use demo login" secondary disabled={busy} onPress={() => { setId(showcaseId); setCode(showcaseCode); setError(''); }} />
        </View>}
        <Text style={s.label}>{researcherLogin ? 'Researcher email or ID' : 'Participant ID'}</Text><TextInput accessibilityLabel={researcherLogin ? 'Researcher email or ID' : 'Participant ID'} style={s.input} placeholder={researcherLogin ? 'Your researcher email' : 'e.g. DEMO-001'} value={id} onChangeText={setId} autoCapitalize="none" autoCorrect={false} maxLength={150} editable={!busy && !websitePreview} returnKeyType="next" />
        <Text style={s.label}>{researcherLogin ? 'Password' : 'Access code'}</Text><View style={s.passwordRow}><TextInput accessibilityLabel={researcherLogin ? 'Password' : 'Access code'} style={[s.input, { flex: 1, borderWidth: 0, marginBottom: 0 }]} placeholder={researcherLogin ? 'Your private password' : 'Your private demo access code'} value={code} onChangeText={setCode} secureTextEntry={!visible} autoCapitalize="none" autoCorrect={false} maxLength={256} editable={!busy && !websitePreview} onSubmitEditing={login} returnKeyType="go" />
          <Pressable accessibilityRole="button" accessibilityLabel={researcherLogin ? (visible ? 'Hide password' : 'Show password') : (visible ? 'Hide access code' : 'Show access code')} onPress={() => setVisible(!visible)} style={s.iconButton}><Icon name={visible ? 'eye-off' : 'eye'} color={C.muted} /></Pressable></View>
        <Button title={researcherLogin ? 'Open researcher dashboard' : 'Enter my study space'} icon="arrow-right" onPress={login} loading={busy} disabled={websitePreview} />
        {researcherLogin && <><Button title="Set or reset password" secondary disabled={busy} onPress={() => { void requestPasswordLink(); }} />{resetSent && <Text accessibilityLiveRegion="polite" style={s.body}>If this email is enrolled, a password-setup link has been sent. Check your inbox and spam folder.</Text>}<Text style={s.caption}>Creating an account or choosing this sign-in form does not grant researcher permissions.</Text></>}
        {AMPLIFY_MODE && !researcherLogin && !websitePreview && <><Button title="Set or reset access code" secondary disabled={busy} onPress={() => { void requestPasswordLink(); }} />{resetSent && <Text accessibilityLiveRegion="polite" style={s.body}>If your Participant ID has an enrolled email, check your inbox for an access-code link.</Text>}</>}
        {AMPLIFY_MODE && <Button title={researcherLogin ? 'Participant sign in' : 'Researcher sign in'} secondary disabled={busy} onPress={switchLogin} />}
        <View style={[s.infoLine, { marginTop: 24 }]}><Icon name="lock" size={16} color={C.muted} /><Text style={[s.caption, { flex: 1 }]}>{researcherLogin ? 'Private account · Researcher permissions verified on every request.' : 'No real name, email, or phone number needed.'}</Text></View>
        <View style={s.divider} /><Text style={s.caption}>{researcherLogin ? 'Use your enrolled researcher email and password. Choose Set or reset password to request a link. Researcher access is granted privately by the organizer.' : websitePreview ? 'Your access code will be provided once the demo study server is ready.' : showcaseLogin ? 'Choose Use demo login, then Enter my study space. Other participant and researcher credentials are provided privately.' : AMPLIFY_MODE ? 'Use the private credentials provided by the demo organizer. Researchers use their RESEARCH ID in the same form.' : 'First time here? Run the demo seed command and use one of its generated access codes.'}</Text>
        {!websitePreview && !AMPLIFY_MODE && <Pressable accessibilityRole="link" onPress={() => Linking.openURL(API_URL + '/admin/')} style={{ paddingVertical: 16, alignSelf: 'flex-start' }}><Text style={s.textLink}>Researcher sign in ↗</Text></Pressable>}
      </View>
    </View><Text style={[s.caption, { marginTop: 38 }]}>PORTFOLIO DEMO · Fictional records only. Not approved for collecting research or health data.</Text></View>
  </ScrollView>;
}

function CommunityPanel({ community, compact = false }: { community: Community; compact?: boolean }) {
  const { width } = useWindowDimensions();
  return <View style={[s.card, { gap: 18 }]}>
    <View style={s.spaceBetween}><View style={s.infoLine}><View style={s.iconTile}><Icon name="users" /></View><View><Text style={s.eyebrow}>COMMUNITY · AGGREGATED</Text><Text accessibilityRole="header" style={[s.cardTitle, { marginTop: 5 }]}>A shared picture</Text></View></View><Icon name="shield" color={C.muted} /></View>
    <Text style={s.body}>Small contributions, meaningful perspective. These summaries combine fictional study records and never show individual participants.</Text>
    <View style={[s.metricGrid, width < 700 && { flexDirection: 'column' }]}>{community.metrics.map(metric => <View key={metric.key} style={[s.metricBox, { flex: 1 }]}>
      <Text style={s.metricLabel}>{metric.label}</Text>
      {metric.suppressed ? <Text style={[s.body, { marginTop: 14, marginBottom: 8 }]}>{metric.message}</Text> : <><Text style={s.metricValue}>{metric.value}%</Text><Text style={s.caption}>{metric.participant_count} participants contributing</Text></>}
      <Text style={[s.tiny, { marginTop: 12 }]}>{date(metric.period.start)} – {date(metric.period.end)} · UTC</Text>
    </View>)}</View>
    <View style={s.infoLine}><Icon name="lock" size={15} color={C.muted} /><Text style={[s.caption, { flex: 1 }]}>Each summary needs at least {community.minimum_group_size} participants. Groups below that size stay private.</Text></View>
    {!compact && <><View style={[s.divider, { marginVertical: 0 }]} /><Text style={s.caption}>{community.cohort}. Completion rates use this cohort as their denominator. ON1 accuracy uses the latest ON1 row per contributing participant, with equal weight. It is not a measure of clinical benefit or a comparison of individual performance.</Text></>}
  </View>;
}

function TaskList({ data, onOpen, compact = false }: { data: Dashboard; onOpen: (dialog: Dialog) => void; compact?: boolean }) {
  const disabled = ['invited', 'withdrawn'].includes(data.status);
  const descriptions = { briefing: 'Get familiar with the thumb vs. pinkie task.', survey: 'A short check-in about your study experience.', upload: AMPLIFY_MODE ? 'Upload a ZIP for each scheduled experiment session.' : 'Add a fictional session_metrics.csv export.' };
  const icons: Record<Task['code'], IconName> = { briefing: 'book-open', survey: 'edit-3', upload: 'upload-cloud' };
  return <View style={[s.card, { gap: 5 }]}>
    <View style={[s.spaceBetween, { marginBottom: 18 }]}><View><Text style={s.eyebrow}>PERSONAL · YOUR STUDY</Text><Text accessibilityRole="header" style={[s.cardTitle, { marginTop: 6 }]}>Your next steps</Text></View><Text style={s.caption}>{data.tasks.filter(t => !!t.completed_at).length} of {data.tasks.length} done</Text></View>
    {data.tasks.map((task, i) => <View key={task.id} style={[s.taskRow, i < data.tasks.length - 1 && { borderBottomWidth: 1, borderColor: C.line }]}>
      <View style={[s.taskIcon, task.completed_at && { backgroundColor: C.greenPale }]}><Icon name={task.completed_at ? 'check' : icons[task.code]} color={task.completed_at ? C.green : C.purple} size={20} /></View>
      <View style={{ flex: 1, gap: 5 }}><Text style={s.taskTitle}>{task.title}</Text><Text style={s.caption}>{task.completed_at ? `Completed ${date(task.completed_at)}` : descriptions[task.code]}</Text>
        {task.completed_at ? <Text style={[s.tiny, { color: C.green }]}>Completed</Text> : disabled ? <Text style={s.tiny}>{data.status === 'invited' ? 'Available after consent' : 'Unavailable after withdrawal'}</Text> : <Text style={[s.tiny, { color: C.purple }]}>Pending</Text>}
      </View>
      {(!task.completed_at || task.code === 'survey') && <Pressable accessibilityRole="button" accessibilityLabel={`${task.completed_at ? 'View' : 'Open'} ${task.title}`} disabled={disabled} onPress={() => onOpen(task.code)} style={[s.iconButton, disabled && { opacity: .3 }]}><Icon name="arrow-up-right" /></Pressable>}
    </View>)}
    {!compact && <Text style={[s.caption, { marginTop: 16 }]}>{AMPLIFY_MODE ? 'The upload task completes when all scheduled experiment sessions have a saved ZIP.' : 'The survey and upload tasks are marked complete as soon as your submission is saved.'}</Text>}
  </View>;
}

function PersonalResults({ data, onUpload, compact = false }: { data: Dashboard; onUpload: () => void; compact?: boolean }) {
  return <View style={[s.card, { gap: 18 }]}>
    <View style={s.spaceBetween}><View><Text style={s.eyebrow}>PERSONAL · ONLY YOU & RESEARCHERS</Text><Text accessibilityRole="header" style={[s.cardTitle, { marginTop: 6 }]}>Your experiment results</Text></View><Icon name="activity" /></View>
    {!data.uploads.length ? <View style={s.empty}><View style={[s.iconTile, { width: 56, height: 56, borderRadius: 18 }]}><Icon name="bar-chart-2" size={26} /></View><Text style={[s.taskTitle, { marginTop: 15 }]}>Your first session starts here</Text><Text style={[s.body, { textAlign: 'center', marginTop: 8, marginBottom: 20 }]}>Once you upload a fictional export, your session summaries will appear here.</Text><Button title="Upload results" secondary icon="upload" onPress={onUpload} disabled={['invited', 'withdrawn'].includes(data.status)} /></View> : (compact ? data.uploads.slice(0, 1) : data.uploads).map(upload => <View key={upload.id} style={s.resultFile}>
      <View style={s.infoLine}><Icon name="file-text" size={18} /><View style={{ flex: 1 }}><Text style={s.taskTitle}>{upload.session_id}</Text><Text style={s.caption}>{upload.original_name} · {(upload.size / 1024).toFixed(1)} KB</Text></View></View>
      <Text style={[s.tiny, { marginVertical: 12 }]}>Uploaded {date(upload.created_at)} · CSV</Text>
      {upload.summary.map(row => <View key={row.session} style={{ paddingVertical: 12, borderTopWidth: 1, borderColor: C.line, gap: 5 }}><View style={s.spaceBetween}><Text style={s.taskTitle}>{row.session === 'OFF_nested' ? 'OFF · training validation' : row.session + ' · held-out replay'}</Text><Text style={s.resultValue}>{pct(row.window_balanced_accuracy)}</Text></View><Text style={s.caption}>Window balanced accuracy · {row.n_trials} trials · {pct(row.window_coverage)} coverage</Text></View>)}
    </View>)}
    {data.uploads.length > 0 && <Text style={s.caption}>{compact ? 'Latest upload shown. ' : ''}These are synthetic demonstration results, not evidence of BCI performance. Balanced accuracy has a 50% chance reference; replay is not a new closed-loop experiment.</Text>}
  </View>;
}

export default function App() {
  return <SafeAreaProvider><SafeAreaView style={{ flex: 1, backgroundColor: C.bg }}><StatusBar style="dark" /><StudyApp /></SafeAreaView></SafeAreaProvider>;
}

function StudyApp() {
  const { width } = useWindowDimensions();
  const wide = width >= 1000;
  const [token, setToken] = useState<string>();
  const [researcher, setResearcher] = useState(false);
  const activeToken = useRef<string | undefined>(undefined);
  const [data, setData] = useState<Dashboard>();
  const [tab, setTab] = useState<Tab>('Overview');
  const [dialog, setDialog] = useState<Dialog>(null);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [sessionMessage, setSessionMessage] = useState('');
  const [answers, setAnswers] = useState<Partial<Record<SurveyKey, number>>>({});
  const [session, setSession] = useState('');
  const [asset, setAsset] = useState<DocumentPicker.DocumentPickerAsset>();
  const [synthetic, setSynthetic] = useState(false);
  const [choosingSession, setChoosingSession] = useState(false);
  const [archiveDay, setArchiveDay] = useState<ExperimentDay>('offline_day1');
  const [uploadPercent, setUploadPercent] = useState(0);
  const [verifying, setVerifying] = useState(false);
  const uploadAbort = useRef<AbortController | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [formError, setFormError] = useState('');

  const handleError = useCallback((e: unknown) => {
    if (e instanceof ApiError && e.status === 401) {
      activeToken.current = undefined;
      setToken(undefined); setData(undefined); setDialog(null); setError(''); setSuccess(''); setSessionMessage('Your session ended. Please sign in again.');
    } else { setError((e as Error).message); }
  }, []);
  const load = useCallback(async () => {
    if (!token || researcher) return;
    setLoading(true);
    try { const result = await request<Dashboard>('/api/me/', token); if (activeToken.current === token) { setData(result); setError(''); } }
    catch (e) { if (activeToken.current === token) handleError(e); }
    finally { if (activeToken.current === token) setLoading(false); }
  }, [token, researcher, handleError]);
  useEffect(() => { void load(); }, [load]);

  function open(next: Dialog, day?: ExperimentDay) { setChoosingSession(false); setArchiveDay(day || EXPERIMENT_DAYS.find(d => !data?.experiment_archives?.some(a => a.day === d.key))?.key || 'offline_day1'); setUploadPercent(0); setVerifying(false); setFormError(''); setConfirmed(false); setSynthetic(false); setAsset(undefined); setSession(''); setAnswers({}); setDialog(next); }
  async function changeSharing() {
    if (!token || !data?.sharing) return;
    setBusy(true); setError('');
    try { await request('/api/me/community-sharing/', token, { share: !data.sharing.enabled }); await load(); }
    catch (e) { if (activeToken.current === token) handleError(e); }
    finally { if (activeToken.current === token) setBusy(false); }
  }
  async function mutate(path: string, body: object | FormData, message: string) {
    setBusy(true); setFormError(''); setError(''); setSuccess('');
    try { await request(path, token, body); setDialog(null); setSuccess(message); await load(); }
    catch (e) { if (e instanceof ApiError && e.status === 401) handleError(e); else setFormError((e as Error).message); }
    finally { setBusy(false); }
  }
  async function logout() {
    setBusy(true);
    try { await request('/api/auth/logout/', token, {}); activeToken.current = undefined; setToken(undefined); setData(undefined); setTab('Overview'); setSuccess(''); setError(''); setSessionMessage(''); }
    catch (e) { handleError(e); }
    finally { setBusy(false); }
  }
  async function pickFile() {
    setFormError('');
    try {
      const picked = await DocumentPicker.getDocumentAsync({ type: AMPLIFY_MODE ? ['application/zip', 'application/x-zip-compressed', 'application/octet-stream', '.zip'] : ['text/csv', 'text/comma-separated-values', 'application/csv', 'application/vnd.ms-excel', 'text/plain'], copyToCacheDirectory: true });
      if (!picked.canceled) {
        const file = picked.assets[0];
        if (!file.name.toLowerCase().endsWith(AMPLIFY_MODE ? '.zip' : '.csv')) { setFormError(AMPLIFY_MODE ? 'Choose an experiment ZIP archive.' : 'Choose a CSV session_metrics export.'); return; }
        const limit = AMPLIFY_MODE ? (data?.experiment_upload_limit_bytes || 1073741824) : (data?.upload_limit_bytes || 2097152);
        if (file.size && file.size > limit) { setFormError(`Choose a file smaller than ${(limit / 1024 / 1024).toFixed(0)} MB.`); return; }
        setAsset(file);
      }
    } catch { setFormError('Could not open the file picker. Please try again.'); }
  }
  async function upload() {
    if (AMPLIFY_MODE) {
      if (!asset?.file || !token) { setFormError('Choose a ZIP file first.'); return; }
      setBusy(true); setFormError(''); setSuccess(''); setUploadPercent(0); setVerifying(false);
      uploadAbort.current = new AbortController();
      try {
        await uploadExperimentZip(archiveDay, asset.file, token, (value, checking) => { setUploadPercent(value); setVerifying(checking); }, uploadAbort.current.signal);
        setDialog(null); setSuccess(`${EXPERIMENT_DAYS.find(d => d.key === archiveDay)?.label} ZIP received. Your upload progress is saved.`); await load();
      } catch (e) { setFormError((e as Error).name === 'AbortError' ? 'Upload cancelled. No session was marked as uploaded.' : (e as Error).message); }
      finally { setBusy(false); uploadAbort.current = null; setVerifying(false); }
      return;
    }
    if (!/^[a-zA-Z0-9_-]{1,64}$/.test(session)) { setFormError('Enter a session ID using 1–64 letters, numbers, hyphens, or underscores.'); return; }
    if (!asset) { setFormError('Choose a CSV file first.'); return; }
    if (!synthetic) { setFormError('Confirm that the file contains fictional demo data only.'); return; }
    const form = new FormData(); form.append('session_id', session); form.append('synthetic_only', 'true');
    if (Platform.OS === 'web' && asset.file) form.append('file', asset.file, asset.name);
    else form.append('file', { uri: asset.uri, name: asset.name, type: 'text/csv' } as unknown as Blob);
    await mutate('/api/me/uploads/', form, `Upload confirmed. ${asset.name} was saved for session ${session}.`);
  }

  if (!token) return <Login initialMessage={sessionMessage} onLogin={(value, role) => { activeToken.current = value; setResearcher(role === 'researcher'); setData(undefined); setError(''); setSuccess(''); setToken(value); setTab('Overview'); }} />;
  if (researcher) return <ResearcherDesk token={token} sessionError={error} onLogout={() => { void logout(); }} />;
  const done = data?.tasks.filter(t => !!t.completed_at).length || 0;
  const percent = data?.tasks.length ? Math.round(100 * done / data.tasks.length) : 0;
  const questions = AMPLIFY_MODE ? SURVEY_QUESTIONS : SURVEY_QUESTIONS.slice(0, 2);
  const surveyComplete = !!data?.survey && (!AMPLIFY_MODE || data.survey.complete === true || data.survey.version === 2);
  const answered = questions.filter(q => !!(data?.survey?.[q.key] ?? answers[q.key])).length;
  const community = (compact = false) => AMPLIFY_MODE
    ? <CommunityBoard forum={data?.forum} sharing={data?.sharing} busy={busy} disabled={!data || ['invited', 'withdrawn'].includes(data.status)} compact={compact} onToggleSharing={() => { void changeSharing(); }} onOpen={() => setTab('Community')} />
    : data?.community ? <CommunityPanel community={data.community} compact={compact} /> : null;

  const navigation = <>{nav.map(item => <Pressable key={item.title} accessibilityRole="tab" accessibilityState={{ selected: tab === item.title }} accessibilityLabel={item.title} onPress={() => setTab(item.title)} style={({ pressed }) => [wide ? s.navItem : s.mobileNavItem, tab === item.title && (wide ? s.navSelected : { backgroundColor: C.pale }), pressed && { opacity: .65 }]}><Icon name={item.icon} color={tab === item.title ? C.purple : C.muted} size={wide ? 19 : 21} /><Text style={[wide ? s.navText : s.mobileNavText, tab === item.title && { color: C.purple, fontWeight: '700' }]}>{item.title}</Text>{wide && tab === item.title && <View style={[s.dot, { marginLeft: 'auto', backgroundColor: C.purple }]} />}</Pressable>)}</>;

  return <View style={{ flex: 1, flexDirection: wide ? 'row' : 'column' }}>
    {wide && <View style={s.sidebar}><Brand /><Text style={[s.eyebrow, { marginTop: 52, marginBottom: 16, paddingLeft: 12 }]}>YOUR STUDY SPACE</Text><View accessibilityRole="tablist" style={{ gap: 7 }}>{navigation}</View><View style={{ flex: 1 }} /><View style={s.sidebarNote}><Icon name="feather" /><Text style={[s.taskTitle, { marginTop: 12 }]}>Every step counts.</Text><Text style={[s.caption, { marginTop: 7 }]}>Explore the task. Share your experience. See the bigger picture.</Text></View>{!AMPLIFY_MODE && <Pressable accessibilityRole="link" onPress={() => Linking.openURL(API_URL + '/admin/')} style={s.navItem}><Icon name="external-link" size={17} color={C.muted} /><Text style={s.caption}>Researcher desk</Text></Pressable>}<Pressable accessibilityRole="button" accessibilityLabel="Sign out" disabled={busy} onPress={logout} style={s.navItem}><Icon name="log-out" size={17} color={C.muted} /><Text style={s.caption}>Sign out</Text></Pressable><Text style={[s.tiny, { padding: 12 }]}>PORTFOLIO DEMO · v1.0</Text></View>}
    <View style={{ flex: 1 }}>
      <View style={[s.topbar, !wide && { paddingHorizontal: 20 }]}>{wide ? <View style={s.infoLine}><Text style={s.caption}>Motor imagery study</Text><Icon name="chevron-right" color={C.muted} size={14} /><Text style={[s.caption, { color: C.ink }]}>{tab}</Text></View> : <Brand small />}
        <View style={s.infoLine}>{wide && <Text style={s.caption}>Private participant space</Text>}<View style={s.avatar}><Text style={s.avatarText}>{data?.participant_id.slice(-3) || '·'}</Text></View>{!wide && <Pressable accessibilityRole="button" accessibilityLabel="Sign out" disabled={busy} onPress={logout} style={s.iconButton}><Icon name="log-out" color={C.muted} size={19} /></Pressable>}</View>
      </View>
      <ScrollView key={tab} style={{ flex: 1 }} contentContainerStyle={[s.content, !wide && { padding: 20 }]} refreshControl={<RefreshControl refreshing={loading} onRefresh={load} tintColor={C.purple} />}>
        <View style={{ width: '100%', maxWidth: 1120, alignSelf: 'center', gap: 24 }}>
          {error ? <Notice message={error} error onDismiss={() => setError('')} /> : null}
          {success ? <Notice message={success} onDismiss={() => setSuccess('')} /> : null}
          {!data ? <View style={s.loading}><ActivityIndicator color={C.purple} /><Text style={s.body}>{loading ? 'Opening your study space…' : 'Your study space could not be loaded.'}</Text>{!loading && <Button title="Try again" onPress={load} />}</View> : <>
            {showcaseLogin && data.participant_id === showcaseId && <View style={[s.sidebarNote, { gap: 6 }]}><Text style={s.taskTitle}>Public showcase account</Text><Text style={s.caption}>These are shared fictional records. Changes made here are visible to other demo visitors. Use synthetic data only.</Text></View>}
            <View style={s.spaceBetween}><View style={{ flex: 1, gap: 10 }}><Text style={s.eyebrow}>PARTICIPANT {data.participant_id}</Text><Text accessibilityRole="header" style={[s.pageTitle, !wide && { fontSize: 31 }]}>{tab === 'Overview' ? 'Your progress, in focus.' : tab === 'My tasks' ? 'One step at a time.' : tab === 'My results' ? 'Your part of the picture.' : 'Progress we share.'}</Text><Text style={s.body}>{tab === 'Overview' ? 'A clear view of your study, and the community around it.' : tab === 'My tasks' ? 'Everything you need to take part, in one place.' : tab === 'My results' ? (AMPLIFY_MODE ? 'Your offline and online session schedule, with saved ZIP upload progress.' : 'Your sessions and experiment summaries. Visible to you and researchers.') : 'A collective view, with individual experiences kept private.'}</Text></View><Pressable accessibilityRole="button" accessibilityLabel="Refresh study data" onPress={load} disabled={loading} style={[s.iconButton, { alignSelf: 'flex-start' }]}>{loading ? <ActivityIndicator color={C.purple} size="small" /> : <Icon name="refresh-cw" color={C.muted} size={18} />}</Pressable></View>
            {data.status === 'invited' && <View style={[s.card, { gap: 16, backgroundColor: C.pale }]}><Text style={s.cardTitle}>An invitation to explore</Text><Text style={s.body}>Review the demo participation statement before starting your tasks. This is a fictional study, with synthetic data only.</Text><Button title="Review participation statement" onPress={() => open('consent')} /></View>}
            {data.status === 'withdrawn' && <Notice message="You have withdrawn. Your tasks are closed and your records are excluded from community summaries. Your personal records remain available to you and researchers." />}
            {tab === 'Overview' && <>
              <View style={[s.progressCard, !wide && { padding: 24 }]}>
                <View style={[s.spaceBetween, { flexWrap: 'wrap', gap: 24 }]}><View style={{ flex: 1, minWidth: 180, gap: 14 }}><Tag label={data.status.toUpperCase()} green={['active', 'completed'].includes(data.status)} /><Text accessibilityRole="header" style={s.progressTitle}>{data.status === 'completed' ? 'All steps complete. Thank you.' : data.status === 'withdrawn' ? 'Your participation is paused.' : 'A small step toward a bigger picture.'}</Text><Text style={s.body}>{data.status === 'completed' ? 'Your fictional contributions are saved in your study space.' : `${done} of ${data.tasks.length} study tasks complete. Your progress is saved as you go.`}</Text></View>
                  <View style={s.progressNumber}><Text style={s.progressPercent}>{percent}<Text style={{ fontSize: 24 }}>%</Text></Text><Text style={s.caption}>study tasks complete</Text></View></View>
                <View accessibilityRole="progressbar" accessibilityValue={{ min: 0, max: 100, now: percent }} accessibilityLabel="Study task completion" style={s.progressTrack}><View style={[s.progressFill, { width: `${percent}%` }]} /></View><View style={s.spaceBetween}><Text style={s.tiny}>YOUR PERSONAL PROGRESS</Text><Text style={s.tiny}>{done} / {data.tasks.length} TASKS</Text></View>
              </View>
              <View style={[s.overviewColumns, width < 1150 && { flexDirection: 'column' }]}><View style={{ flex: 1.1 }}><TaskList data={data} onOpen={open} compact /></View><View style={{ flex: 1 }}>{AMPLIFY_MODE ? <ExperimentTracker data={data} token={token} onUpload={day => open('upload', day)} onViewAll={() => setTab('My results')} compact /> : <PersonalResults data={data} onUpload={() => open('upload')} compact />}</View></View>
              {community(true)}
            </>}
            {tab === 'My tasks' && <><TaskList data={data} onOpen={open} /><View style={[s.card, { gap: 14 }]}><Text style={s.cardTitle}>Your participation, your choice</Text><Text style={s.body}>Study status: {data.status}. Withdrawal closes submissions and removes your contribution from community summaries. Existing records remain in the demo database; withdrawal is not deletion.</Text><Button title="Withdraw from demo study" secondary disabled={data.status === 'withdrawn'} onPress={() => open('withdraw')} /></View></>}
            {tab === 'My results' && AMPLIFY_MODE && <ExperimentTracker data={data} token={token} onUpload={day => open('upload', day)} />}
            {tab === 'My results' && !AMPLIFY_MODE && <><View style={s.infoLine}><Tag label={`${data.uploads.length} UPLOAD${data.uploads.length === 1 ? '' : 'S'}`} /><View style={{ flex: 1 }} /><Button title="Upload results" icon="upload" onPress={() => open('upload')} disabled={['invited', 'withdrawn'].includes(data.status)} /></View><PersonalResults data={data} onUpload={() => open('upload')} />{data.survey && <View style={[s.card, { gap: 14 }]}><SectionTitle title="Your survey response" eyebrow="PERSONAL · PRIVATE ANSWERS" detail={surveyComplete ? `Completed ${date(data.survey.expanded_at || data.survey.submitted_at)}` : `${data.survey.answered_count || 2} of ${questions.length} questions answered. Your original answers are saved.`} />
              {AMPLIFY_MODE ? questions.filter(q => data.survey?.[q.key] != null).map(q => <View key={q.key} style={s.spaceBetween}><Text style={[s.body, { flex: 1 }]}>{q.title}</Text><Text style={s.taskTitle}>{data.survey![q.key]} / 5</Text></View>) : <Text style={s.body}>Focus: {data.survey.focus} / 5 · Task comfort: {data.survey.comfort} / 5</Text>}
              {!surveyComplete && <Button title="Complete expanded survey" onPress={() => open('survey')} disabled={['invited', 'withdrawn'].includes(data.status)} />}
            </View>}</>}
            {tab === 'Community' && community()}
            <View style={[s.infoLine, { alignItems: 'flex-start', marginBottom: 8 }]}><Icon name="shield" color={C.muted} size={15} /><Text style={[s.tiny, { flex: 1 }]}>Synthetic data only · Portfolio demonstration · Not approved for collecting real research or health data.</Text></View>
          </>}
        </View>
      </ScrollView>
      {!wide && <View accessibilityRole="tablist" style={s.mobileNav}>{navigation}</View>}
    </View>

    <Modal visible={dialog !== null} animationType="fade" transparent onRequestClose={() => !busy && setDialog(null)}>
      <View style={s.modalBackdrop}><View accessibilityViewIsModal style={[s.modalCard, { maxHeight: '90%' }]}><ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: width < 600 ? 24 : 32, gap: 18 }}>
        <View style={s.spaceBetween}><Tag label="PERSONAL · YOUR STUDY" /><Pressable accessibilityRole="button" accessibilityLabel="Close dialog" disabled={busy} onPress={() => setDialog(null)} style={s.iconButton}><Icon name="x" color={C.muted} /></Pressable></View>
        {formError ? <Notice message={formError} error /> : null}
        {dialog === 'consent' && <><SectionTitle title="Before you begin" detail="Demo participation statement" /><Text style={s.body}>This portfolio app simulates a motor-imagery study. It is not an approved research study. Use fictional participant details and synthetic experiment files only.</Text><Text style={s.body}>{AMPLIFY_MODE ? 'Researchers can review your demo records. You can separately choose to share experiment summaries and survey completion on the community board under an alias. Your answers and original files stay private. The board opens at five sharing contributors. You may withdraw at any time; records remain stored for demo review.' : 'Researchers can review your demo status, task completion, survey answers, and uploaded files. The community sees only aggregated summaries when the configured group threshold is met. You may withdraw at any time; records remain stored for demo review.'}</Text><Checkbox checked={confirmed} onPress={() => setConfirmed(!confirmed)} label="I understand this is a fictional demo and agree to participate using synthetic data only." /><Button title="Agree and continue" disabled={!confirmed} loading={busy} onPress={() => mutate('/api/me/consent/', { agree: true }, 'Participation confirmed. Your study tasks are ready.')} /></>}
        {dialog === 'briefing' && <><SectionTitle title="A moment to get familiar" detail="Thumb vs. pinkie motor imagery" /><Text style={s.body}>In the original BCI project, the task is to imagine flexing the right thumb or pinkie. EEG is processed into features, then a frozen classifier estimates the intended finger. A replay shows how its controller would respond.</Text><Text style={s.body}>This companion app does not run the classifier or collect EEG. {AMPLIFY_MODE ? 'Explore the tasks, answer the study survey, and upload one experiment ZIP after each scheduled session.' : 'Explore the tasks, answer the study survey, and upload a synthetic CSV in the existing session_metrics format.'}</Text><Text style={s.body}>Your completion is saved to your personal record. The community board shows separately shared experiment results once a sufficiently large group contributes.</Text><Button title="Mark briefing complete" loading={busy} onPress={() => { const task = data?.tasks.find(t => t.code === 'briefing'); if (task) void mutate(`/api/me/tasks/${task.id}/complete/`, {}, 'Briefing completed.'); }} /></>}
        {dialog === 'survey' && <><SectionTitle title={surveyComplete ? 'Your study check-in' : 'A quick study check-in'} detail={surveyComplete ? 'Your saved responses, visible to you and researchers.' : AMPLIFY_MODE ? 'Eight questions about your fictional task experience. All responses are required and stay private.' : 'Two questions about your fictional task experience. Both are required.'} />
          <Tag label={`${answered} OF ${questions.length} ANSWERED`} />
          {AMPLIFY_MODE && data?.survey && !surveyComplete && <Text style={s.body}>Your original two answers are saved. Answer the six new questions to complete this expanded survey.</Text>}
          {questions.map(q => <Scale key={q.key} title={q.title} low={q.low} high={q.high} value={data?.survey?.[q.key] ?? answers[q.key] ?? null} onChange={value => setAnswers(previous => ({ ...previous, [q.key]: value }))} disabled={busy || surveyComplete || data?.survey?.[q.key] != null} />)}
          {surveyComplete && data?.survey ? <Tag label={`COMPLETED ${date(data.survey.expanded_at || data.survey.submitted_at)}`} green /> : <Button title="Submit survey" loading={busy} onPress={() => {
            if (answered !== questions.length) { setFormError(AMPLIFY_MODE ? 'Choose a response for all eight questions.' : 'Choose a response for both questions.'); return; }
            const payload = Object.fromEntries(questions.map(q => [q.key, data?.survey?.[q.key] ?? answers[q.key]]));
            void mutate('/api/me/survey/', payload, 'Survey submitted. Thank you for sharing your experience.');
          }} />}</>}
        {dialog === 'upload' && AMPLIFY_MODE && <>
          <SectionTitle title="Upload experiment data" detail="Choose an experiment session and its ZIP archive." />
          <Text style={s.body}>One ZIP per experiment session, up to 1 GB. We record that your file was received; we do not calculate accuracy or analyze the experiment.</Text>
          <View style={[s.sidebarNote, { marginBottom: 0, gap: 7 }]}><Text style={s.label}>Selected session</Text><Text style={s.taskTitle}>{EXPERIMENT_DAYS.find(d => d.key === archiveDay)?.label}</Text><Text style={s.caption}>{sessionSchedule(EXPERIMENT_DAYS.find(d => d.key === archiveDay)!)} · Central Time (CT)</Text></View>
          <Button title={choosingSession ? 'Keep selected session' : 'Change session'} secondary disabled={busy} onPress={() => setChoosingSession(!choosingSession)} />
          {choosingSession && <View accessibilityRole="radiogroup" accessibilityLabel="Experiment session" style={{ gap: 10 }}>{EXPERIMENT_DAYS.map(day => {
            const received = data?.experiment_archives?.some(a => a.day === day.key);
            return <Pressable key={day.key} accessibilityRole="radio" accessibilityLabel={day.label} aria-checked={archiveDay === day.key} aria-disabled={busy || received} disabled={busy || received} onPress={() => { setArchiveDay(day.key); setChoosingSession(false); }} style={[s.input, { marginBottom: 0, justifyContent: 'center', paddingVertical: 12, opacity: received ? 0.5 : 1 }, archiveDay === day.key && { borderColor: C.purple, backgroundColor: C.pale }]}><Text style={s.taskTitle}>{day.label}{received ? ' · ZIP received' : ''}</Text><Text style={s.caption}>{sessionSchedule(day)}</Text></Pressable>;
          })}</View>}
          <Pressable accessibilityRole="button" accessibilityLabel="Choose ZIP file" disabled={busy} onPress={pickFile} style={s.filePicker}><Icon name="upload-cloud" size={28} /><Text style={s.taskTitle}>{asset ? asset.name : 'Choose a ZIP file'}</Text><Text style={s.caption}>{asset?.size ? `${(asset.size / 1024 / 1024).toFixed(1)} MB` : 'Your archive stays in private study storage'}</Text></Pressable>
          {busy && <View style={{ gap: 10 }}><Text accessibilityLiveRegion="polite" style={s.body}>{verifying ? 'Checking the archive and saving your receipt…' : `Uploading ZIP · ${uploadPercent}%`}</Text><View accessibilityRole="progressbar" accessibilityLabel="ZIP transfer" aria-valuemin={0} aria-valuemax={100} aria-valuenow={uploadPercent} style={s.progressTrack}><View style={[s.progressFill, { width: `${uploadPercent}%` }]} /></View></View>}
          <Button title="Upload ZIP" icon="upload" disabled={data?.experiment_archives?.some(a => a.day === archiveDay)} onPress={upload} loading={busy} />
          {busy && !verifying && <Button title="Cancel upload" secondary onPress={() => uploadAbort.current?.abort()} />}
        </>}
        {dialog === 'upload' && !AMPLIFY_MODE && <><SectionTitle title="Add your experiment results" detail="Upload a fictional session_metrics.csv export from the BCI workflow." /><Text style={s.body}>The subject in every row must be {data?.participant_id}. Accepted sessions: OFF_nested, ON1, ON2. CSV only, up to {((data?.upload_limit_bytes || 2097152) / 1024 / 1024).toFixed(1)} MB. Do not upload original study records, raw EEG, or model files.</Text><View><Text style={s.label}>Session ID</Text><TextInput accessibilityLabel="Session ID" placeholder="e.g. demo-session-01" value={session} onChangeText={setSession} style={s.input} maxLength={64} autoCapitalize="none" autoCorrect={false} editable={!busy} /><Text style={s.caption}>A unique label for this upload. Letters, numbers, hyphens, and underscores.</Text></View>
          <Pressable accessibilityRole="button" accessibilityLabel="Choose CSV file" disabled={busy} onPress={pickFile} style={s.filePicker}><Icon name={asset ? 'file-text' : 'upload-cloud'} size={28} /><Text style={[s.taskTitle, { textAlign: 'center' }]}>{asset ? asset.name : 'Choose a CSV file'}</Text><Text style={s.caption}>{asset ? 'Tap to choose a different file' : 'Your file stays in private study storage'}</Text></Pressable>
          <Text style={s.caption}>A fictional example for DEMO-001 is included at examples/fictional-session_metrics.csv.</Text><Checkbox checked={synthetic} onPress={() => setSynthetic(!synthetic)} label="This file contains fictional demo data only." /><Button title="Upload experiment results" icon="upload" onPress={upload} loading={busy} />
        </>}
        {dialog === 'withdraw' && <><SectionTitle title="Withdraw from the demo?" /><Text style={s.body}>You will no longer be able to submit tasks, surveys, or files. Your contribution will be excluded from community summaries. You and the researchers will still be able to view your existing records.</Text><Checkbox checked={confirmed} onPress={() => setConfirmed(!confirmed)} label="I understand and want to withdraw from the demo study." /><Button title="Confirm withdrawal" disabled={!confirmed} loading={busy} onPress={() => mutate('/api/me/withdraw/', { confirm: true }, 'You have withdrawn from the demo study.')} /></>}
      </ScrollView></View></View>
    </Modal>
  </View>;
}

function Checkbox({ checked, label, onPress }: { checked: boolean; label: string; onPress: () => void }) {
  return <Pressable accessibilityRole="checkbox" accessibilityLabel={label} accessibilityState={{ checked }} onPress={onPress} style={[s.infoLine, { minHeight: 48, alignItems: 'flex-start', paddingVertical: 8 }]}><View style={[s.checkbox, checked && { backgroundColor: C.purple, borderColor: C.purple }]}>{checked && <Icon name="check" color={C.white} size={16} />}</View><Text style={[s.body, { flex: 1 }]}>{label}</Text></Pressable>;
}
function Scale({ title, low, high, value, onChange, disabled }: { title: string; low: string; high: string; value: number | null; onChange: (n: number) => void; disabled: boolean }) {
  return <View style={{ gap: 12, marginBottom: 12 }}><Text style={s.taskTitle}>{title}</Text><View accessibilityRole="radiogroup" accessibilityLabel={title} style={{ flexDirection: 'row', gap: 10 }}>{[1, 2, 3, 4, 5].map(n => <Pressable key={n} accessibilityRole="radio" accessibilityLabel={`${title} ${n} of 5`} accessibilityState={{ checked: value === n, disabled }} disabled={disabled} onPress={() => onChange(n)} style={[s.scaleChoice, value === n && { backgroundColor: C.purple, borderColor: C.purple }]}><Text style={[s.taskTitle, value === n && { color: C.white }]}>{n}</Text></Pressable>)}</View><View style={s.spaceBetween}><Text style={s.tiny}>{low}</Text><Text style={s.tiny}>{high}</Text></View></View>;
}

const s = StyleSheet.create({
  brand: { flexDirection: 'row', alignItems: 'center', gap: 10 }, brandMark: { width: 38, height: 38, borderRadius: 12, backgroundColor: C.pale, flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 3 }, signal: { width: 3, borderRadius: 3, backgroundColor: C.purple }, brandName: { fontSize: 23, fontWeight: '800', letterSpacing: -.9, color: C.ink }, brandSub: { fontSize: 10, color: C.muted, marginTop: 4 },
  sidebar: { width: 244, backgroundColor: C.white, borderRightWidth: 1, borderRightColor: C.line, paddingHorizontal: 22, paddingTop: 32, paddingBottom: 14 }, navItem: { minHeight: 48, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, gap: 12, borderRadius: 10 }, navSelected: { backgroundColor: C.pale }, navText: { color: C.muted, fontSize: 14 }, sidebarNote: { backgroundColor: C.bg, padding: 18, borderRadius: 14, marginBottom: 22 },
  topbar: { height: 80, backgroundColor: C.white, borderBottomWidth: 1, borderColor: C.line, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 40 }, avatar: { width: 36, height: 36, borderRadius: 13, backgroundColor: C.pale, alignItems: 'center', justifyContent: 'center' }, avatarText: { fontSize: 11, fontWeight: '700', color: C.purple }, content: { padding: 40, paddingTop: 36, paddingBottom: 32 },
  pageTitle: { fontSize: 36, fontWeight: '700', color: C.ink, letterSpacing: -1.2, lineHeight: 43 }, eyebrow: { fontSize: 10, fontWeight: '700', letterSpacing: 1.25, color: C.muted }, body: { fontSize: 14, lineHeight: 23, color: C.muted }, caption: { fontSize: 12, lineHeight: 19, color: C.muted }, tiny: { fontSize: 10, lineHeight: 17, color: C.muted }, cardTitle: { fontSize: 19, fontWeight: '700', letterSpacing: -.4, color: C.ink }, sectionTitle: { fontSize: 25, fontWeight: '700', letterSpacing: -.6, color: C.ink },
  card: { backgroundColor: C.white, borderRadius: 18, padding: 26, borderWidth: 1, borderColor: C.line }, spaceBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12 }, infoLine: { flexDirection: 'row', alignItems: 'center', gap: 10 }, divider: { height: 1, backgroundColor: C.line, marginVertical: 22 }, iconTile: { height: 42, width: 42, borderRadius: 13, backgroundColor: C.pale, alignItems: 'center', justifyContent: 'center' }, iconButton: { minWidth: 44, minHeight: 44, justifyContent: 'center', alignItems: 'center' },
  tag: { alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: C.pale, borderRadius: 6, paddingHorizontal: 9, paddingVertical: 6 }, tagText: { fontSize: 9, fontWeight: '700', color: C.purple, letterSpacing: .8 }, dot: { width: 5, height: 5, borderRadius: 5 },
  progressCard: { padding: 30, borderRadius: 19, backgroundColor: '#EFECF8', borderWidth: 1, borderColor: '#E3DDEF', gap: 16 }, progressTitle: { fontSize: 24, lineHeight: 32, fontWeight: '600', color: C.ink, maxWidth: 440, letterSpacing: -.6 }, progressNumber: { justifyContent: 'center', alignItems: 'flex-end', minWidth: 150 }, progressPercent: { fontSize: 55, fontWeight: '500', color: C.purple, letterSpacing: -3 }, progressTrack: { height: 7, backgroundColor: '#DDD5EF', borderRadius: 8, marginTop: 7, overflow: 'hidden' }, progressFill: { height: '100%', backgroundColor: C.purple, borderRadius: 8 }, overviewColumns: { flexDirection: 'row', gap: 24 },
  taskRow: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 19 }, taskIcon: { width: 42, height: 42, borderRadius: 12, backgroundColor: C.bg, alignItems: 'center', justifyContent: 'center' }, taskTitle: { fontSize: 14, fontWeight: '600', color: C.ink, lineHeight: 21 },
  empty: { alignItems: 'center', justifyContent: 'center', paddingVertical: 12 }, resultFile: { padding: 18, borderWidth: 1, borderColor: C.line, borderRadius: 12 }, resultValue: { fontSize: 17, fontWeight: '700', color: C.purple },
  metricGrid: { flexDirection: 'row', gap: 14 }, metricBox: { borderWidth: 1, borderColor: C.line, borderRadius: 12, padding: 18, backgroundColor: '#FDFCFE' }, metricLabel: { fontSize: 12, fontWeight: '500', color: C.muted, lineHeight: 19 }, metricValue: { fontSize: 33, fontWeight: '600', color: C.ink, letterSpacing: -1, marginTop: 14, marginBottom: 6 },
  button: { minHeight: 48, borderRadius: 10, backgroundColor: C.purple, paddingHorizontal: 18, paddingVertical: 12, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 9 }, buttonSecondary: { backgroundColor: C.pale, borderWidth: 1, borderColor: '#DDD6F0' }, buttonText: { fontSize: 13, lineHeight: 20, fontWeight: '600', color: C.white, textAlign: 'center', flexShrink: 1 }, notice: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 14, backgroundColor: C.greenPale, borderColor: '#CFE4D9', borderWidth: 1, borderRadius: 12 },
  loginPage: { flexGrow: 1, padding: 52, backgroundColor: C.bg, alignItems: 'center', justifyContent: 'center' }, loginLayout: { flexDirection: 'row', alignItems: 'stretch', gap: 90, marginTop: 56 }, loginHeading: { fontSize: 56, fontWeight: '600', color: C.ink, letterSpacing: -2, lineHeight: 66 }, loginCard: { backgroundColor: C.white, borderRadius: 22, padding: 32, borderWidth: 1, borderColor: C.line, maxWidth: 480, width: '100%' }, label: { color: C.ink, fontWeight: '600', fontSize: 12, marginBottom: 9 }, input: { minHeight: 50, backgroundColor: '#FCFBFD', borderColor: C.line, borderWidth: 1, borderRadius: 9, paddingHorizontal: 14, fontSize: 14, color: C.ink, marginBottom: 20 }, passwordRow: { flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderColor: C.line, borderRadius: 9, marginBottom: 24, backgroundColor: '#FCFBFD' }, textLink: { fontSize: 12, fontWeight: '600', color: C.purple },
  orbitArt: { height: 230, width: '100%', maxWidth: 400, justifyContent: 'center', alignItems: 'center', marginTop: 10 }, orbitOuter: { position: 'absolute', width: 280, height: 190, borderRadius: 150, borderWidth: 1, borderColor: '#DDD5ED', transform: [{ rotate: '-25deg' }] }, orbitInner: { position: 'absolute', width: 220, height: 140, borderRadius: 120, borderWidth: 1, borderColor: '#DDD5ED', transform: [{ rotate: '30deg' }] }, orbitCenter: { width: 94, height: 94, borderRadius: 47, backgroundColor: C.pale, alignItems: 'center', justifyContent: 'center' }, orbitDot: { position: 'absolute', width: 18, height: 18, backgroundColor: '#B9A8DC', borderRadius: 10 }, artCaption: { position: 'absolute', bottom: -10, fontSize: 9, letterSpacing: 1, color: C.muted },
  loading: { alignItems: 'center', padding: 48, gap: 24 }, mobileNav: { flexDirection: 'row', paddingHorizontal: 8, paddingVertical: 10, backgroundColor: C.white, borderTopWidth: 1, borderTopColor: C.line, gap: 4 }, mobileNavItem: { flex: 1, minHeight: 56, alignItems: 'center', justifyContent: 'center', borderRadius: 10, gap: 5, paddingHorizontal: 2 }, mobileNavText: { fontSize: 10, color: C.muted },
  modalBackdrop: { flex: 1, backgroundColor: 'rgba(24,20,42,0.40)', alignItems: 'center', justifyContent: 'center', padding: 18 }, modalCard: { backgroundColor: C.white, width: '100%', maxWidth: 560, borderRadius: 22 }, checkbox: { width: 22, height: 22, borderRadius: 5, borderColor: '#A29AAF', borderWidth: 1, justifyContent: 'center', alignItems: 'center', marginTop: 1 }, scaleChoice: { flex: 1, minHeight: 48, borderWidth: 1, borderColor: C.line, borderRadius: 10, alignItems: 'center', justifyContent: 'center' }, filePicker: { borderWidth: 1, borderColor: '#B5A6D6', borderStyle: 'dashed', backgroundColor: '#F8F6FC', borderRadius: 12, padding: 26, gap: 10, alignItems: 'center', justifyContent: 'center', minHeight: 150 },
});
