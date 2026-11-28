import { useMemo, useState } from 'react';
import {
  Ban,
  CalendarClock,
  Check,
  Copy,
  Mail,
  MessageSquarePlus,
  Plus,
  Send,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { apiFetch } from '../lib/firebase';
import {
  appendExecutionLog,
  createOutreachMessage,
  deleteLead,
  formatBusinessContext,
  HANDSHAKE_DIGITAL_REPRESENTATIVE_STYLE,
  updateLeadStatus,
  updateOutreachMessage,
  upsertLeadWithDedupe,
} from '../lib/firestoreStore';
import type {
  BusinessProfileDoc,
  LeadDoc,
  LeadProspectType,
  LeadStatus,
  NavSection,
  OrgSettingsDoc,
  OutreachMessageDoc,
} from '../types';

interface LeadProps {
  uid: string;
  leads: LeadDoc[];
  activeBusiness: BusinessProfileDoc | null;
  businesses: BusinessProfileDoc[];
  orgSettings: OrgSettingsDoc | null;
  onNavigate: (section: NavSection) => void;
}

const LEAD_STATUSES: LeadStatus[] = [
  'DISCOVERED',
  'QUALIFIED',
  'OUTREACH_PREPARED',
  'CONTACTED',
  'RESPONDED',
  'INTERESTED',
  'CONVERTED',
  'OPTED_OUT',
];

export function LeadDatabaseView({ uid, leads, activeBusiness, businesses, orgSettings, onNavigate }: LeadProps) {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | LeadStatus>('ALL');
  const [prospectTypeFilter, setProspectTypeFilter] = useState<'ALL' | 'WORKER' | 'EMPLOYER'>('ALL');
  const [showAdd, setShowAdd] = useState(false);
  const [form, setForm] = useState({
    prospectType: 'EMPLOYER' as LeadProspectType,
    businessName: '',
    prospectName: '',
    website: '',
    location: '',
    businessCategory: '',
    contactChannel: '',
    potentialNeeds: '',
    relevanceScore: 80,
  });
  const [notice, setNotice] = useState<string | null>(null);
  const [draftingLeadId, setDraftingLeadId] = useState<string | null>(null);

  const primaryBusiness = activeBusiness || businesses.find((b) => b.isPrimary) || businesses[0] || null;

  const filteredLeads = useMemo(() => {
    const q = search.trim().toLowerCase();
    return leads.filter((l) => {
      if (statusFilter !== 'ALL' && l.status !== statusFilter) return false;
      if (prospectTypeFilter === 'WORKER' && l.prospectType !== 'WORKER') return false;
      if (prospectTypeFilter === 'EMPLOYER' && l.prospectType === 'WORKER') return false;
      if (!q) return true;
      return (
        l.businessName.toLowerCase().includes(q) ||
        (l.prospectName || '').toLowerCase().includes(q) ||
        (l.location || '').toLowerCase().includes(q) ||
        (l.businessCategory || '').toLowerCase().includes(q)
      );
    });
  }, [leads, search, statusFilter, prospectTypeFilter]);

  const workerCount = leads.filter((l) => l.prospectType === 'WORKER').length;
  const employerCount = leads.filter((l) => l.prospectType !== 'WORKER').length;

  const handleAddLead = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.businessName.trim()) return;
    const res = await upsertLeadWithDedupe(uid, leads, {
      ...form,
      businessId: primaryBusiness?.id || '',
      status: 'DISCOVERED',
      discoveryDate: new Date().toISOString(),
    });
    setNotice(
      res.deduplicated
        ? 'Duplicate detected via domain/name key — merged into existing prospect record.'
        : 'Prospect added to Lead Database.'
    );
    setForm({
      prospectType: 'EMPLOYER',
      businessName: '',
      prospectName: '',
      website: '',
      location: '',
      businessCategory: '',
      contactChannel: '',
      potentialNeeds: '',
      relevanceScore: 80,
    });
    setShowAdd(false);
  };

  const handleDraftOutreach = async (lead: LeadDoc) => {
    if (lead.status === 'OPTED_OUT') {
      setNotice('This prospect has opted out and cannot receive outreach.');
      return;
    }
    setDraftingLeadId(lead.id);
    setNotice(null);
    const prospectRole = lead.prospectType === 'WORKER' ? 'Worker / Service Provider Community' : 'Employer / Local Help Seeker';
    try {
      const res = await apiFetch<{ text: string }>('/api/ai/generate', {
        method: 'POST',
        body: JSON.stringify({
          prompt: `Write a friendly, intelligent, conversational, persuasive (without aggression) introductory outreach message (Subject on first line starting with "Subject:", then blank line, then body) for:
Prospect Side: ${prospectRole}
Name/Community: ${lead.businessName}
Contact: ${lead.prospectName || 'Team'}
Location: ${lead.location || 'Ghana'}
Category: ${lead.businessCategory || 'General'}
Needs: ${lead.potentialNeeds || 'Short-term work or reliable local temporary assistance'}
Research: ${lead.researchFindings || ''}

Active Business Configuration (use active Website URL verbatim if available):
${formatBusinessContext(primaryBusiness)}

Sender Identity: ${orgSettings?.orgName || 'Handshake Scout'} (${
            orgSettings?.transparencyDisclosure || 'Autonomous AI digital representative operating for Handshake'
          }). Never impersonate a human.`,
          systemInstruction: `You are the Outreach Agent. Personality: ${
            orgSettings?.communicationStyle || HANDSHAKE_DIGITAL_REPRESENTATIVE_STYLE
          }`,
        }),
      });

      const lines = res.text.split('\n');
      const subjectLine = lines.find((l) => l.toLowerCase().startsWith('subject:'));
      const subject = subjectLine
        ? subjectLine.replace(/^subject:\s*/i, '').trim()
        : `Introducing ${primaryBusiness?.name || 'Handshake'} to ${lead.businessName}`;
      const body = subjectLine ? lines.filter((l) => l !== subjectLine).join('\n').trim() : res.text.trim();

      await createOutreachMessage(uid, {
        businessId: primaryBusiness?.id || '',
        leadId: lead.id,
        leadBusinessName: lead.businessName,
        channel: lead.contactChannel?.includes('@') ? 'EMAIL' : 'MANUAL',
        recipient: lead.contactChannel || lead.website || '',
        subject,
        body,
        status: orgSettings?.requireApprovalOutreach !== false ? 'WAITING_APPROVAL' : 'DRAFT',
        conversationHistory: [
          {
            role: 'SCOUT',
            timestamp: new Date().toISOString(),
            channel: lead.contactChannel?.includes('@') ? 'EMAIL' : 'MANUAL',
            note: `Prepared personalized draft (${lead.prospectType || 'EMPLOYER'}): "${subject}"`,
          },
        ],
      });
      await updateLeadStatus(lead.id, 'OUTREACH_PREPARED');
      await appendExecutionLog(uid, {
        agentRole: 'OUTREACH',
        action: 'OUTREACH_DRAFTED',
        outcome: 'SUCCESS',
        detail: `Prepared personalized ${lead.prospectType || 'EMPLOYER'} outreach draft for ${lead.businessName}`,
      });
      setNotice(`Outreach draft created for ${lead.businessName}.`);
      onNavigate('outreach-center');
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Unable to draft outreach.');
    } finally {
      setDraftingLeadId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h2 className="text-2xl font-semibold text-white tracking-tight">Lead Database</h2>
          <p className="text-sm text-slate-400 mt-1">
            Two-sided prospect pipeline ({workerCount} Workers · {employerCount} Employers) with domain deduplication and
            discovery tracking.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowAdd((v) => !v)}
          className="min-h-[42px] px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium flex items-center gap-1.5 self-start cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          <span>Add Prospect</span>
        </button>
      </div>

      {notice && (
        <div className="p-3 rounded-xl bg-blue-950/40 border border-blue-800/60 text-xs text-blue-200">{notice}</div>
      )}

      {showAdd && (
        <form
          onSubmit={handleAddLead}
          className="bg-[#11151E] border border-slate-800/90 rounded-2xl p-5 grid grid-cols-1 sm:grid-cols-2 gap-3"
        >
          <select
            value={form.prospectType}
            onChange={(e) => setForm({ ...form, prospectType: e.target.value as LeadProspectType })}
            className="px-3 py-2.5 rounded-lg bg-[#090B10] border border-slate-800 text-xs text-slate-100"
          >
            <option value="EMPLOYER">Employer / Business / Help Seeker</option>
            <option value="WORKER">Worker / Service Provider Community</option>
            <option value="OTHER">Partner / Ecosystem Organization</option>
          </select>
          <input
            required
            placeholder="Business / Community Name *"
            value={form.businessName}
            onChange={(e) => setForm({ ...form, businessName: e.target.value })}
            className="px-3 py-2.5 rounded-lg bg-[#090B10] border border-slate-800 text-xs text-slate-100"
          />
          <input
            placeholder="Contact / Moderator Name"
            value={form.prospectName}
            onChange={(e) => setForm({ ...form, prospectName: e.target.value })}
            className="px-3 py-2.5 rounded-lg bg-[#090B10] border border-slate-800 text-xs text-slate-100"
          />
          <input
            placeholder="Website (https://...)"
            value={form.website}
            onChange={(e) => setForm({ ...form, website: e.target.value })}
            className="px-3 py-2.5 rounded-lg bg-[#090B10] border border-slate-800 text-xs text-slate-100"
          />
          <input
            placeholder="Public Email or Contact Channel"
            value={form.contactChannel}
            onChange={(e) => setForm({ ...form, contactChannel: e.target.value })}
            className="px-3 py-2.5 rounded-lg bg-[#090B10] border border-slate-800 text-xs text-slate-100"
          />
          <input
            placeholder="Location (e.g., Kumasi, Accra, Takoradi, Tamale)"
            value={form.location}
            onChange={(e) => setForm({ ...form, location: e.target.value })}
            className="px-3 py-2.5 rounded-lg bg-[#090B10] border border-slate-800 text-xs text-slate-100"
          />
          <input
            placeholder="Category (Delivery, Catering, Youth Hub, Retail...)"
            value={form.businessCategory}
            onChange={(e) => setForm({ ...form, businessCategory: e.target.value })}
            className="sm:col-span-2 px-3 py-2.5 rounded-lg bg-[#090B10] border border-slate-800 text-xs text-slate-100"
          />
          <textarea
            placeholder="Potential Needs & Research Notes"
            value={form.potentialNeeds}
            onChange={(e) => setForm({ ...form, potentialNeeds: e.target.value })}
            className="sm:col-span-2 px-3 py-2.5 rounded-lg bg-[#090B10] border border-slate-800 text-xs text-slate-100"
            rows={2}
          />
          <div className="sm:col-span-2 flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowAdd(false)}
              className="px-4 py-2 rounded-lg bg-[#171C28] text-xs text-slate-300 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-xs font-medium text-white cursor-pointer"
            >
              Save Prospect
            </button>
          </div>
        </form>
      )}

      {/* Search, Marketplace Side & Status Filter */}
      <div className="flex flex-col lg:flex-row gap-3">
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search prospects by business, contact, city/region, or category..."
          className="flex-1 min-h-[42px] px-4 py-2 rounded-xl bg-[#11151E] border border-slate-800 text-xs text-slate-100"
        />
        <div className="flex items-center gap-1 p-1 rounded-xl bg-[#11151E] border border-slate-800/80 shrink-0">
          {([
            ['ALL', `Both Sides (${leads.length})`],
            ['WORKER', `Workers (${workerCount})`],
            ['EMPLOYER', `Employers (${employerCount})`],
          ] as const).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setProspectTypeFilter(key)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap cursor-pointer ${
                prospectTypeFilter === key ? 'bg-blue-600 text-white' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as 'ALL' | LeadStatus)}
          className="min-h-[42px] px-3 py-2 rounded-xl bg-[#11151E] border border-slate-800 text-xs text-slate-100"
        >
          <option value="ALL">All Statuses ({leads.length})</option>
          {LEAD_STATUSES.map((s) => (
            <option key={s} value={s}>
              {s.replace(/_/g, ' ')}
            </option>
          ))}
        </select>
      </div>

      {filteredLeads.length === 0 ? (
        <div className="bg-[#11151E] border border-slate-800/80 rounded-2xl p-10 text-center space-y-2">
          <p className="text-sm font-medium text-slate-200">No prospects match the current filter</p>
          <p className="text-xs text-slate-400">
            Use the Command Center or Browser Workspace to discover real worker communities and business leads, or add
            one manually.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {filteredLeads.map((lead) => {
            const pType = lead.prospectType || 'EMPLOYER';
            return (
              <div
                key={lead.id}
                className="bg-[#11151E] border border-slate-800/90 rounded-2xl p-5 space-y-3"
              >
                <div className="flex flex-col md:flex-row md:items-start justify-between gap-3">
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400 font-mono">
                      <span
                        className={
                          pType === 'WORKER'
                            ? 'text-emerald-400 font-semibold'
                            : pType === 'OTHER'
                            ? 'text-amber-400 font-semibold'
                            : 'text-blue-400 font-semibold'
                        }
                      >
                        [{pType}]
                      </span>
                      <span className="text-slate-300 tabular-nums">Score {lead.relevanceScore}/100</span>
                      {lead.businessCategory && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>{lead.businessCategory}</span>
                        </>
                      )}
                      {lead.location && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>{lead.location}</span>
                        </>
                      )}
                      {lead.discoveryDate && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>{new Date(lead.discoveryDate).toLocaleDateString()}</span>
                        </>
                      )}
                    </div>
                    <h3 className="text-base font-semibold text-white">{lead.businessName}</h3>
                    <div className="text-xs text-slate-400 flex flex-wrap gap-3">
                      {lead.prospectName && <span>Contact: {lead.prospectName}</span>}
                      {lead.website && (
                        <a
                          href={lead.website.startsWith('http') ? lead.website : `https://${lead.website}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-blue-400 hover:underline font-mono"
                        >
                          {lead.website}
                        </a>
                      )}
                      {lead.contactChannel && <span className="font-mono text-slate-300">{lead.contactChannel}</span>}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <select
                      value={lead.status}
                      onChange={(e) => updateLeadStatus(lead.id, e.target.value as LeadStatus)}
                      className="min-h-[38px] px-2.5 py-1.5 rounded-lg bg-[#090B10] border border-slate-800 text-xs text-slate-200"
                    >
                      {LEAD_STATUSES.map((s) => (
                        <option key={s} value={s}>
                          {s.replace(/_/g, ' ')}
                        </option>
                      ))}
                    </select>

                    <button
                      type="button"
                      disabled={draftingLeadId === lead.id || lead.status === 'OPTED_OUT'}
                      onClick={() => handleDraftOutreach(lead)}
                      className="min-h-[38px] px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white text-xs font-medium flex items-center gap-1.5 cursor-pointer"
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      <span>{draftingLeadId === lead.id ? 'Drafting...' : 'Draft Outreach'}</span>
                    </button>

                    <button
                      type="button"
                      aria-label="Delete lead"
                      onClick={() => deleteLead(lead.id)}
                      className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg bg-[#171C28] hover:bg-rose-950/50 text-slate-400 hover:text-rose-300 cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                {(lead.potentialNeeds || lead.researchFindings) && (
                  <p className="text-xs text-slate-300 leading-relaxed border-t border-slate-800/70 pt-3">
                    {lead.potentialNeeds || lead.researchFindings}
                  </p>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

interface OutreachProps {
  uid: string;
  messages: OutreachMessageDoc[];
  leads: LeadDoc[];
  activeBusiness: BusinessProfileDoc | null;
}

export function OutreachCenterView({ uid, messages, leads, activeBusiness }: OutreachProps) {
  const [selectedLeadId, setSelectedLeadId] = useState(leads[0]?.id || '');
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [recipient, setRecipient] = useState('');
  const [channel, setChannel] = useState<OutreachMessageDoc['channel']>('EMAIL');
  const [dispatchInfo, setDispatchInfo] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Follow-up & conversation logging drawer per message
  const [replyOpenId, setReplyOpenId] = useState<string | null>(null);
  const [replyNote, setReplyNote] = useState('');
  const [followUpDate, setFollowUpDate] = useState('');
  const [markReplied, setMarkReplied] = useState(true);

  const handleCreateManualDraft = async (e: React.FormEvent) => {
    e.preventDefault();
    const lead = leads.find((l) => l.id === selectedLeadId);
    if (!lead || !subject.trim() || !body.trim()) return;
    await createOutreachMessage(uid, {
      businessId: activeBusiness?.id || '',
      leadId: lead.id,
      leadBusinessName: lead.businessName,
      channel,
      recipient: recipient.trim() || lead.contactChannel || '',
      subject: subject.trim(),
      body: body.trim(),
      status: 'WAITING_APPROVAL',
      conversationHistory: [
        {
          role: 'SCOUT',
          timestamp: new Date().toISOString(),
          channel,
          note: `Draft queued: "${subject.trim()}"`,
        },
      ],
    });
    setSubject('');
    setBody('');
    setRecipient('');
  };

  const handleDispatch = async (msg: OutreachMessageDoc) => {
    setDispatchInfo(null);
    const resp = await apiFetch<{
      dispatched: boolean;
      method?: string;
      message?: string;
    }>('/api/outreach/dispatch', {
      method: 'POST',
      body: JSON.stringify({
        recipient: msg.recipient,
        subject: msg.subject,
        body: msg.body,
        channel: msg.channel,
        leadId: msg.leadId,
      }),
    });

    if (resp.dispatched) {
      const nextHistory = [
        ...(msg.conversationHistory || []),
        {
          role: 'SCOUT' as const,
          timestamp: new Date().toISOString(),
          channel: msg.channel,
          note: `Dispatched via ${resp.method} to ${msg.recipient || msg.leadBusinessName}`,
        },
      ];
      await updateOutreachMessage(msg.id, { status: 'SENT', conversationHistory: nextHistory });
      await updateLeadStatus(msg.leadId, 'CONTACTED');
      await appendExecutionLog(uid, {
        agentRole: 'OUTREACH',
        action: 'OUTREACH_SENT',
        outcome: 'SUCCESS',
        detail: `Dispatched outreach to ${msg.leadBusinessName || msg.recipient} via ${resp.method}`,
      });
      setDispatchInfo(`Sent via ${resp.method}.`);
    } else {
      setDispatchInfo(resp.message || 'External dispatch credentials (SMTP_* or OUTREACH_WEBHOOK_URL) not configured.');
    }
  };

  const handleSaveConversationUpdate = async (msg: OutreachMessageDoc) => {
    if (!replyNote.trim() && !followUpDate) return;
    const nextHistory = [...(msg.conversationHistory || [])];
    if (replyNote.trim()) {
      nextHistory.push({
        role: markReplied ? 'PROSPECT' : 'SCOUT',
        timestamp: new Date().toISOString(),
        channel: msg.channel,
        note: replyNote.trim(),
      });
    }
    await updateOutreachMessage(msg.id, {
      status: markReplied ? 'REPLIED' : msg.status,
      replyNotes: replyNote.trim() || msg.replyNotes || '',
      followUpDate: followUpDate || msg.followUpDate || '',
      conversationHistory: nextHistory,
    });
    if (markReplied) {
      await updateLeadStatus(msg.leadId, 'RESPONDED');
    }
    setReplyOpenId(null);
    setReplyNote('');
    setFollowUpDate('');
  };

  const handleOptOut = async (msg: OutreachMessageDoc) => {
    await updateOutreachMessage(msg.id, { status: 'OPTED_OUT' });
    await updateLeadStatus(msg.leadId, 'OPTED_OUT');
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-semibold text-white tracking-tight">Outreach Center</h2>
        <p className="text-sm text-slate-400 mt-1">
          Transparent communication pipeline with SMTP/Webhook dispatch, conversation history, follow-up scheduling, and
          opt-out enforcement.
        </p>
      </div>

      {dispatchInfo && (
        <div className="p-3.5 rounded-xl bg-amber-950/40 border border-amber-700/50 text-xs text-amber-200">
          {dispatchInfo}
        </div>
      )}

      {/* Manual Composer */}
      <form
        onSubmit={handleCreateManualDraft}
        className="bg-[#11151E] border border-slate-800/90 rounded-2xl p-5 space-y-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="text-sm font-medium text-white">Compose Outreach Draft</div>
          {activeBusiness?.websiteUrl && (
            <span className="text-[11px] font-mono text-slate-400">
              Active CTA URL: <span className="text-blue-400">{activeBusiness.websiteUrl}</span>
            </span>
          )}
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <select
            value={selectedLeadId}
            onChange={(e) => setSelectedLeadId(e.target.value)}
            className="px-3 py-2.5 rounded-lg bg-[#090B10] border border-slate-800 text-xs text-slate-100"
          >
            <option value="">Select Lead...</option>
            {leads
              .filter((l) => l.status !== 'OPTED_OUT')
              .map((l) => (
                <option key={l.id} value={l.id}>
                  [{l.prospectType || 'EMPLOYER'}] {l.businessName}
                </option>
              ))}
          </select>
          <select
            value={channel}
            onChange={(e) => setChannel(e.target.value as OutreachMessageDoc['channel'])}
            className="px-3 py-2.5 rounded-lg bg-[#090B10] border border-slate-800 text-xs text-slate-100"
          >
            <option value="EMAIL">Email</option>
            <option value="SOCIAL">Social Message</option>
            <option value="WEB_FORM">Website Contact Form</option>
            <option value="MANUAL">Manual</option>
          </select>
          <input
            placeholder="Recipient Email or Handle"
            value={recipient}
            onChange={(e) => setRecipient(e.target.value)}
            className="px-3 py-2.5 rounded-lg bg-[#090B10] border border-slate-800 text-xs text-slate-100"
          />
        </div>
        <input
          required
          placeholder="Subject Line"
          value={subject}
          onChange={(e) => setSubject(e.target.value)}
          className="w-full px-3 py-2.5 rounded-lg bg-[#090B10] border border-slate-800 text-xs text-slate-100"
        />
        <textarea
          required
          rows={3}
          placeholder={`Friendly, helpful message transparently representing Handshake Scout${
            activeBusiness?.websiteUrl ? ` and directing to ${activeBusiness.websiteUrl}` : ''
          }...`}
          value={body}
          onChange={(e) => setBody(e.target.value)}
          className="w-full px-3 py-2.5 rounded-lg bg-[#090B10] border border-slate-800 text-xs text-slate-100"
        />
        <div className="flex justify-end">
          <button
            type="submit"
            disabled={!selectedLeadId}
            className="min-h-[40px] px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white text-xs font-medium cursor-pointer"
          >
            Queue for Approval
          </button>
        </div>
      </form>

      {/* Message List */}
      {messages.length === 0 ? (
        <div className="bg-[#11151E] border border-slate-800/80 rounded-2xl p-10 text-center space-y-2">
          <p className="text-sm font-medium text-slate-200">No outreach messages queued</p>
          <p className="text-xs text-slate-400">
            Select a lead in the Lead Database and click Draft Outreach, or compose a message above.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {messages.map((msg) => (
            <div
              key={msg.id}
              className="bg-[#11151E] border border-slate-800/90 rounded-2xl p-5 space-y-3"
            >
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2 text-xs font-mono text-slate-400">
                    <span className="text-blue-400 font-semibold">{msg.status}</span>
                    <span aria-hidden="true">·</span>
                    <span>{msg.channel}</span>
                    {msg.leadBusinessName && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="text-slate-200">{msg.leadBusinessName}</span>
                      </>
                    )}
                    {msg.recipient && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>{msg.recipient}</span>
                      </>
                    )}
                    {msg.followUpDate && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="text-amber-300 inline-flex items-center gap-1">
                          <CalendarClock className="w-3 h-3" />
                          Follow-up: {msg.followUpDate}
                        </span>
                      </>
                    )}
                  </div>
                  <h3 className="text-base font-semibold text-white">{msg.subject}</h3>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {msg.status === 'WAITING_APPROVAL' && (
                    <button
                      type="button"
                      onClick={() => updateOutreachMessage(msg.id, { status: 'APPROVED' })}
                      className="min-h-[36px] px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-medium flex items-center gap-1 cursor-pointer"
                    >
                      <Check className="w-3.5 h-3.5" />
                      <span>Approve</span>
                    </button>
                  )}
                  {(msg.status === 'APPROVED' || msg.status === 'DRAFT') && (
                    <button
                      type="button"
                      onClick={() => handleDispatch(msg)}
                      className="min-h-[36px] px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium flex items-center gap-1 cursor-pointer"
                    >
                      <Send className="w-3.5 h-3.5" />
                      <span>Dispatch</span>
                    </button>
                  )}
                  {msg.recipient && msg.recipient.includes('@') && (
                    <a
                      href={`mailto:${encodeURIComponent(msg.recipient)}?subject=${encodeURIComponent(msg.subject)}&body=${encodeURIComponent(msg.body)}`}
                      onClick={() => updateOutreachMessage(msg.id, { status: 'SENT' })}
                      className="min-h-[36px] px-3 py-1.5 rounded-lg bg-[#171C28] hover:bg-slate-800 border border-slate-700 text-xs text-slate-200 flex items-center gap-1"
                    >
                      <Mail className="w-3.5 h-3.5" />
                      <span>Open Mail App</span>
                    </a>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      void navigator.clipboard.writeText(`${msg.subject}\n\n${msg.body}`);
                      setCopiedId(msg.id);
                      setTimeout(() => setCopiedId(null), 2000);
                    }}
                    className="min-h-[36px] px-3 py-1.5 rounded-lg bg-[#171C28] hover:bg-slate-800 border border-slate-700 text-xs text-slate-200 flex items-center gap-1 cursor-pointer"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    <span>{copiedId === msg.id ? 'Copied' : 'Copy'}</span>
                  </button>
                  {msg.status !== 'OPTED_OUT' && (
                    <button
                      type="button"
                      onClick={() => {
                        setReplyOpenId(replyOpenId === msg.id ? null : msg.id);
                        setReplyNote(msg.replyNotes || '');
                        setFollowUpDate(msg.followUpDate || '');
                      }}
                      className="min-h-[36px] px-3 py-1.5 rounded-lg bg-[#171C28] hover:bg-slate-800 border border-slate-700 text-xs text-blue-300 flex items-center gap-1 cursor-pointer"
                    >
                      <MessageSquarePlus className="w-3.5 h-3.5" />
                      <span>Log Reply / Follow-up</span>
                    </button>
                  )}
                  {msg.status !== 'OPTED_OUT' && (
                    <button
                      type="button"
                      onClick={() => handleOptOut(msg)}
                      className="min-h-[36px] px-3 py-1.5 rounded-lg bg-[#171C28] hover:bg-rose-950/50 border border-slate-800 text-xs text-slate-400 hover:text-rose-300 flex items-center gap-1 cursor-pointer"
                    >
                      <Ban className="w-3.5 h-3.5" />
                      <span>Opt Out</span>
                    </button>
                  )}
                </div>
              </div>

              <p className="text-xs text-slate-300 leading-relaxed whitespace-pre-wrap border-t border-slate-800/70 pt-3">
                {msg.body}
              </p>

              {/* Inline Conversation Update / Follow-up Form */}
              {replyOpenId === msg.id && (
                <div className="p-3.5 rounded-xl bg-[#090B10] border border-slate-800 space-y-2.5 text-xs">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <label className="flex items-center gap-2 text-slate-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={markReplied}
                        onChange={(e) => setMarkReplied(e.target.checked)}
                        className="accent-blue-600"
                      />
                      <span>Mark as Prospect Replied (updates Lead to RESPONDED)</span>
                    </label>
                    <label className="flex items-center gap-2 text-slate-400">
                      <span>Follow-up Date</span>
                      <input
                        type="date"
                        value={followUpDate}
                        onChange={(e) => setFollowUpDate(e.target.value)}
                        className="px-2 py-1 rounded bg-[#11151E] border border-slate-700 text-slate-200"
                      />
                    </label>
                  </div>
                  <textarea
                    rows={2}
                    placeholder="Record prospect reply summary or next follow-up note..."
                    value={replyNote}
                    onChange={(e) => setReplyNote(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg bg-[#11151E] border border-slate-800 text-slate-100"
                  />
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setReplyOpenId(null)}
                      className="px-3 py-1.5 rounded-lg bg-[#171C28] text-slate-300 cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleSaveConversationUpdate(msg)}
                      className="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white font-medium cursor-pointer"
                    >
                      Save Timeline Entry
                    </button>
                  </div>
                </div>
              )}

              {/* Conversation History Timeline */}
              {msg.conversationHistory && msg.conversationHistory.length > 0 && (
                <div className="border-t border-slate-800/60 pt-2.5 space-y-1.5">
                  <div className="text-[11px] font-mono text-slate-400">Conversation History</div>
                  {msg.conversationHistory.map((turn, idx) => (
                    <div key={idx} className="text-[11px] text-slate-300 flex items-start gap-2">
                      <span
                        className={`font-mono shrink-0 ${
                          turn.role === 'PROSPECT' ? 'text-emerald-400' : 'text-blue-400'
                        }`}
                      >
                        [{turn.role}]
                      </span>
                      <span className="flex-1">{turn.note}</span>
                      <span className="font-mono text-slate-500 shrink-0">
                        {new Date(turn.timestamp).toLocaleDateString()}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
