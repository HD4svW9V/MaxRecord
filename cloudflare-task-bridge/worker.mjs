// Retired. Keep the entry point so existing Git deployments replace the old Worker.
export default {
  fetch() {
    return new Response('Retired', { status: 410, headers: { 'Cache-Control': 'no-store' } });
  },
  // Ignore any scheduled events still in flight while the trigger is removed.
  scheduled() {}
};
