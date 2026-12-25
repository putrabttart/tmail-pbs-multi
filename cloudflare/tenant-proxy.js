export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const suffix = `.${env.PLATFORM_DOMAIN}`;
    const slug = url.hostname.slice(0, -suffix.length);
    if (!url.hostname.endsWith(suffix) || !/^[a-z0-9-]{1,63}$/.test(slug) || slug === 'console') {
      return new Response('Not found', { status: 404 });
    }
    if (url.protocol !== 'https:') {
      url.protocol = 'https:';
      return Response.redirect(url, 308);
    }
    const host = url.hostname;
    url.host = env.CF_WEB_ORIGIN;
    const upstream = new Request(url, request);
    upstream.headers.delete('host');
    upstream.headers.delete('x-forwarded-host');
    upstream.headers.set('x-tmail-host', host);
    upstream.headers.set('x-tmail-secret', env.TENANT_PROXY_SECRET);
    const response = await fetch(upstream, { redirect: 'manual', cache: 'no-store' });
    const reply = new Response(response.body, response);
    const location = reply.headers.get('location');
    if (location) {
      const destination = new URL(location, url);
      if (destination.origin === url.origin) {
        destination.host = host;
        reply.headers.set('location', destination.href);
      }
    }
    reply.headers.set('Cache-Control', 'private, no-store');
    return reply;
  }
};
