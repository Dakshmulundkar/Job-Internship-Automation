const OpenAI = require('openai');

let client;
function getClient() {
  if (!process.env.OPENAI_API_KEY) return null;
  if (!client) client = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
  return client;
}

function fallbackPacket(job, profile) {
  const keywords = `${job.title} ${job.description}`.toLowerCase();
  const projects = profile.projects || [];
  const selected = projects.map(project => ({ ...project, hits: (project.tags || []).filter(tag => keywords.includes(tag.toLowerCase())).length }))
    .sort((a, b) => b.hits - a.hits).slice(0, 3);
  const best = selected[0] || projects[0] || { name: 'PipelineXR', evidence: 'DevSecOps observability platform.' };
  return {
    subject: `Application — ${job.title} — ${profile.name}`,
    summary: `Computer Engineering undergraduate graduating in 2027 with freelance full-stack delivery and hands-on work across ${selected.map(project => project.name).join(', ') || 'full-stack and cloud software'}.`,
    emailBody: `Hello Hiring Team,\n\nI am writing to apply for the ${job.title} opportunity at ${job.company}. I am a Computer Engineering undergraduate graduating in 2027 with practical experience building and deploying full-stack software.\n\nMy most relevant project is ${best.name}: ${best.evidence || 'a hands-on engineering project with production-oriented implementation.'}\n\nI would appreciate the opportunity to contribute as an intern. My resume is attached, and my GitHub is ${profile.contact?.github || 'https://github.com/Dakshmulundkar'}.\n\nRegards,\n${profile.name}`,
    selectedProjects: selected.map(project => ({ name: project.name, url: project.url, evidence: project.evidence })),
    questions: ['Confirm stipend/salary and internship duration.', 'Confirm work authorization and start-date requirements.']
  };
}

async function generateApplicationPacket(job, profile) {
  const ai = getClient();
  if (!ai) return { ...fallbackPacket(job, profile), generatedBy: 'fallback' };
  const response = await ai.responses.create({
    model: process.env.OPENAI_MODEL || 'gpt-6.3-astra',
    instructions: `You write accurate job application materials. Use only facts present in the candidate profile. Never invent metrics, experience, employment, salary, authorization, or company facts. Return valid JSON with keys: subject, summary, emailBody, selectedProjects, questions. Keep emailBody concise and professional.`,
    input: JSON.stringify({ candidate: profile, job: { title: job.title, company: job.company, location: job.location, description: job.description, url: job.url } })
  });
  const text = response.output_text || '';
  try { return { ...JSON.parse(text), generatedBy: 'openai' }; }
  catch { return { ...fallbackPacket(job, profile), generatedBy: 'fallback_after_parse_error', rawModelOutput: text.slice(0, 4000) }; }
}

module.exports = { generateApplicationPacket };
