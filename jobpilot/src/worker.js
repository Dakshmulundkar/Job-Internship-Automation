const { upsertJob, listJobs, getProfile, now } = require('./db');
const { sendTextEmail } = require('./mailer');
const { syncToSheets } = require('./sheets-sync');

const queries = [
  'software engineer intern OR software developer intern Thane Mulund Bhandup Airoli Mumbai hybrid remote India -sales -marketing -telecaller',
  'full stack developer intern OR backend developer intern OR frontend developer intern Thane Mumbai Navi Mumbai -sales -marketing',
  'Python intern OR Node.js intern OR React developer intern India remote hybrid software engineering',
  'DevOps intern OR cloud engineering intern OR platform engineering intern OR DevSecOps intern Thane Mumbai India',
  'AI engineering intern OR machine learning engineering intern OR computer vision intern India remote hybrid',
  'React Native intern OR mobile developer intern Thane Mumbai India software engineering'
];

async function firecrawl(path, body) {
  if (!process.env.FIRECRAWL_API_KEY) throw new Error('FIRECRAWL_API_KEY is not configured.');
  const response = await fetch(`https://api.firecrawl.dev/v2/${path}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${process.env.FIRECRAWL_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });
  if (!response.ok) throw new Error(`Firecrawl ${path} failed with ${response.status}`);
  return response.json();
}

function scoreJob(title, description, url) {
  const text = `${title} ${description}`.toLowerCase();
  const include = ['software', 'developer', 'engineering', 'full stack', 'backend', 'frontend', 'react', 'node', 'python', 'fastapi', 'flask', 'api', 'devops', 'devsecops', 'cloud', 'aws', 'sre', 'platform', 'ai', 'machine learning', 'computer vision', 'react native', 'mobile'];
  const exclude = ['sales', 'business development', 'telecaller', 'cold calling', 'lead generation', 'marketing', 'recruiter', 'recruitment', 'customer support', 'data entry', 'relationship manager'];
  const matchedTerms = include.filter(term => term.includes(' ') ? text.includes(term) : new RegExp(`\\b${term}\\b`, 'i').test(text));
  const exclusionHits = exclude.filter(term => text.includes(term));
  const locationHits = ['thane', 'mulund', 'bhandup', 'airoli', 'navi mumbai', 'mumbai', 'remote', 'hybrid', 'india'].filter(term => text.includes(term));
  const internship = /\\b(intern|internship|trainee|apprentice|student developer)\\b/i.test(text);
  const official = /greenhouse|lever|ashby|workday|workable|smartrecruiters|careers|jobs/.test(url.toLowerCase());
  const local = ['thane', 'mulund', 'bhandup', 'airoli'].some(term => text.includes(term));
  let score = Math.min(matchedTerms.length * 3, 36) + (internship ? 24 : 0) + (local ? 14 : locationHits.some(term => ['mumbai', 'navi mumbai', 'hybrid'].includes(term)) ? 9 : locationHits.includes('remote') ? 7 : 2) + (official ? 12 : 0);
  if (/react|node|python|fastapi|flask|docker|aws|kubernetes|postgres|mongodb|github actions|typescript/i.test(text)) score += 8;
  if (exclusionHits.length) score -= 80;
  return { score: Math.max(0, Math.min(100, score)), matchedTerms, exclusionHits, locationHits, internship, official };
}

async function discover() {
  const found = [];
  for (const query of queries) {
    const search = await firecrawl('search', { query, limit: 8, sources: [{ type: 'web' }], lane: 'instant', tbs: 'qdr:w' });
    for (const result of search?.data?.web || []) {
      if (!result.url) continue;
      let markdown = result.markdown || '';
      let metadata = result.metadata || {};
      try {
        const scraped = await firecrawl('scrape', { url: result.url, formats: ['markdown'], onlyMainContent: true, maxAge: 0, checkPromptInjection: true });
        markdown = scraped?.data?.markdown || markdown;
        metadata = scraped?.data?.metadata || metadata;
      } catch { /* Keep search evidence but it will not be marked fully verified. */ }
      const title = metadata.title || result.title || 'Technical internship';
      const description = `${result.description || ''}\n${markdown}`.slice(0, 20000);
      const scored = scoreJob(title, description, result.url);
      if (!scored.internship || scored.exclusionHits.length || scored.matchedTerms.length < 2) continue;
      const job = upsertJob({
        externalKey: result.url.split('#')[0].replace(/\/$/, ''), title, company: metadata.author || 'Company to verify', location: scored.locationHits.join(', ') || 'Unknown',
        workMode: /remote/i.test(description) ? 'Remote' : /hybrid/i.test(description) ? 'Hybrid' : 'Unknown', stipend: /stipend|salary|₹|rs\.?|inr/i.test(description) ? 'See posting' : 'Unknown', contactEmail: (scraped?.data?.emails || result.emails || [])[0] || '',
        url: result.url, source: 'firecrawl', description, status: scored.official ? 'verified' : 'needs_review', score: scored.score, matchedTerms: scored.matchedTerms, gaps: [!scored.official ? 'Official employer/ATS source needs confirmation.' : null, !/stipend|salary|₹|rs\.?|inr/i.test(description) ? 'Stipend/salary not stated.' : null].filter(Boolean),
        companySummary: 'Company summary will be expanded in the job detail view.', checkedAt: now()
      });
      found.push(job);
    }
  }
  await syncToSheets();
  return found;
}

async function sendDigest(jobs) {
  if (!jobs.length) return;
  const profile = getProfile();
  const text = ['JobPilot: new technical internships', ...jobs.slice(0, 10).map((job, index) => `${index + 1}. ${job.title} — ${job.company} — ${job.location} — ${job.score}%\n${job.url}`)].join('\n\n');
  if (process.env.TELEGRAM_BOT_TOKEN && process.env.TELEGRAM_CHAT_ID) {
    await fetch(`https://api.telegram.org/bot${process.env.TELEGRAM_BOT_TOKEN}/sendMessage`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ chat_id: process.env.TELEGRAM_CHAT_ID, text, disable_web_page_preview: true }) });
  }
  if (process.env.JOB_EMAIL_NOTIFICATIONS === 'true' && profile.contact?.email && process.env.SMTP_PASS) {
    await sendTextEmail({ to: profile.contact.email, subject: `JobPilot — ${jobs.length} new internship matches`, body: text });
  }
}

module.exports = { discover, sendDigest };
