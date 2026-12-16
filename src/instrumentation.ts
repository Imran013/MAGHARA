/** Runs once per server start (Node runtime only). Fails fast on invalid configuration. */
export async function register(): Promise<void> {
  if (process.env['NEXT_RUNTIME'] !== 'nodejs') return;
  const { getConfig } = await import('@/server/config');
  getConfig();
  const { startJobs } = await import('@/server/jobs');
  startJobs();
}
