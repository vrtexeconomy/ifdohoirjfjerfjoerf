import { collection, doc, onSnapshot, setDoc, serverTimestamp }
  from "https://www.gstatic.com/firebasejs/13.4.0/firebase-firestore.js";

const CONTRIBUTOR_ADMS = ['2361', '4671'];
let started = false;

export function startPublicSummary(db) {
  if (started) return;
  started = true;
  let members = null, meetings = null, last = '', timer;

  const publish = async () => {
    if (!members || !meetings) return;
    const isCounselor = r => /\bcounsell?or\b/i.test(r);
    const isExcom = r => r !== '' && r.toLowerCase() !== 'gavelier' && !isCounselor(r);
    const flagged = m => m.isContributor === true || m.contributor === true || m.creditsContributor === true;
    const anyFlagged = members.some(flagged);
    const people = [];
    let memberCount = 0, excomCount = 0, speeches = 0;

    for (const m of members) {
      const role = String(m.role || '').trim();
      if (!isCounselor(role)) memberCount++;
      if (isExcom(role)) excomCount++;
      const digits = String(m.admissionNo || '').replace(/\D/g, '');
      const contributor = anyFlagged ? flagged(m) : CONTRIBUTOR_ADMS.includes(digits);
      if (!isExcom(role) && !contributor) continue;
      people.push({
        name: String(m.name || ''),
        role,
        imageUrl: String(m.imageUrl || ''),
        isContributor: contributor,
        creditsRole: String(m.creditsRole || m.creditRole || '')
      });
    }

    const today = new Date().toISOString().split('T')[0];
    for (const m of meetings) {
      const roles = m.roles && typeof m.roles === 'object' ? m.roles : null;
      const assigned = roles ? Object.entries(roles)
        .filter(([k, v]) => /^prepared_speaker_\d+$/.test(k) && v && v.admissionNo).length : 0;
      if (assigned) speeches += assigned;
      else if (!roles && m.date && m.date < today) speeches += parseInt(m.preparedSpeakersCount, 10) || 0;
    }

    const summary = { people, memberCount, excomCount, meetingCount: meetings.length, speechCount: speeches };
    const json = JSON.stringify(summary);
    if (json === last) return;
    try {
      await setDoc(doc(db, 'public', 'summary'), { ...summary, updatedAt: serverTimestamp() });
      last = json;
    } catch (err) {
      console.error('Could not update public summary:', err);
    }
  };

  const queue = () => { clearTimeout(timer); timer = setTimeout(publish, 1500); };
  onSnapshot(collection(db, 'gaveliers'), s => { members = s.docs.map(d => d.data()); queue(); }, console.error);
  onSnapshot(collection(db, 'meetings'), s => { meetings = s.docs.map(d => d.data()); queue(); }, console.error);
}
