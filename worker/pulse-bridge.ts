// Temporary entry point for the reviewed pre-Pulse Worker only. Keep its original assets.
import worker from './index';

export default {
  ...worker,
  async fetch(request: Request, env: Parameters<typeof worker.fetch>[1]): Promise<Response> {
    const {pathname} = new URL(request.url);
    const analysis = /^\/api\/(?:mobile\/v1\/)?analysis\/(configuration|consent|preview|run|chat|merchants\/suggest|pulse)$/.test(pathname);
    const isWrite = request.method === 'PUT' || request.method === 'POST';
    if (analysis && isWrite) {
      return Response.json({code:'maintenance',message:'Analysis is paused during the upgrade.'},
        {status:503,headers:{'Cache-Control':'no-store'}});
    }
    const response = await worker.fetch(request,env);
    if (pathname !== '/api/health' || request.method !== 'GET') return response;
    if (!response.ok) return response;
    const health = await response.json();
    return Response.json({...health,pulseMode:'bridge'}, {headers:response.headers});
  },
};
