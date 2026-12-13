const { randomUUID } = require('node:crypto');

const PDF_LIMIT = 150 * 1024 * 1024;
const PNG_HEADER = Buffer.from('89504e470d0a1a0a', 'hex');

class Documents {
  #files = new Map();

  attach(session) {
    session.protocol.handle('paper-document', (request) => {
      const entry = this.#files.get(request.url);
      if (!entry || entry.session !== session) return new Response(null, { status: 404 });
      return new Response(entry.bytes, { headers: {
        'Content-Type': entry.type,
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': 'no-store',
      } });
    });
  }

  add(session, bytes, { pdfOnly = false } = {}) {
    const png = !pdfOnly && bytes.subarray(0, PNG_HEADER.length).equals(PNG_HEADER);
    if (bytes.length > PDF_LIMIT || (!png && bytes.subarray(0, 5).toString() !== '%PDF-')) {
      throw new Error('Choose a valid PDF under 150 MB.');
    }
    const url = 'paper-document://viewer/' + randomUUID() + (png ? '.png' : '.pdf');
    this.#files.set(url, { session, bytes, type: png ? 'image/png' : 'application/pdf' });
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
