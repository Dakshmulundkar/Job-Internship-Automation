function detectProvider(url = '') {
  const value = url.toLowerCase();
  if (value.includes('greenhouse')) return 'Greenhouse';
  if (value.includes('lever.co')) return 'Lever';
  if (value.includes('ashbyhq')) return 'Ashby';
  if (value.includes('myworkdayjobs') || value.includes('workday')) return 'Workday';
  if (value.includes('linkedin')) return 'LinkedIn';
  return 'Custom employer form';
}

async function attemptAutoFill(job) {
  const provider = detectProvider(job.url);
  if (provider === 'LinkedIn') return { status: 'manual_required', provider, reason: 'LinkedIn browser automation is not enabled; use the external employer application link or manual LinkedIn flow.' };
  if (process.env.BROWSER_AUTOMATION_ENABLED !== 'true') return { status: 'manual_required', provider, reason: 'Browser worker is not configured yet. The job has been placed in the manual queue with its direct link.' };
  return { status: 'manual_required', provider, reason: `The ${provider} adapter requires a persistent user-owned browser session before it can safely fill forms.` };
}

module.exports = { detectProvider, attemptAutoFill };
