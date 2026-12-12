const { randomUUID } = require('node:crypto');

const PDF_LIMIT = 150 * 1024 * 1024;

class Documents {
  #files = new Map();

  attach(session) {
    session.protocol.handle('paper-document', (request) => {
      const entry = this.#files.get(request.url);
      if (!entry || entry.session !== session) return new Response(null, { status: 404 });
      return new Response(entry.bytes, { headers: {
        'Content-Type': 'application/pdf',
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': 'no-store',
      } });
    });
  }

  add(session, bytes) {
    if (bytes.length > PDF_LIMIT || bytes.subarray(0, 5).toString() !== '%PDF-') throw new Error('Choose a valid PDF under 150 MB.');
    const url = 'paper-document://viewer/' + randomUUID() + '.pdf';
    this.#files.set(url, { session, bytes });
    return url;
  }

  remove(url) { this.#files.delete(url); }

  snapshot(session, url) {
    const entry = this.#files.get(url);
    if (entry?.session === session) return entry.bytes;
  }

  take(session, url) {
    const entry = this.#files.get(url);
    if (entry?.session !== session) return;
    this.remove(url);
    return entry.bytes;
  }

  duplicate(session, url) {
    const entry = this.#files.get(url);
    if (entry?.session === session) return this.add(session, entry.bytes);
  }
}

module.exports = { Documents, PDF_LIMIT };
