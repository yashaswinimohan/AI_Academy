const http = require('node:http');
const https = require('node:https');
const dns = require('node:dns').promises;
const net = require('node:net');
const ipaddr = require('ipaddr.js');
const cheerio = require('cheerio');

function isPublicAddress(address) {
    try { return ipaddr.process(address).range() === 'unicast'; }
    catch { return false; }
}

function validateWebUrl(value) {
    if (typeof value !== 'string' || value.length > 2048) throw new Error('Invalid webpage link.');
    const url = new URL(value);
    const host = url.hostname.replace(/^\[|\]$/g, '').replace(/\.$/, '').toLowerCase();
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password ||
        (url.port && url.port !== (url.protocol === 'https:' ? '443' : '80')) ||
        !host || host === 'localhost' || /\.(localhost|local|internal|test|invalid)$/.test(host) ||
        (net.isIP(host) && !isPublicAddress(host))) throw new Error('Only public HTTP(S) webpages can be read.');
    url.hash = '';
    return url;
}

function htmlText(html) {
    const $ = cheerio.load(html);
    $('script,style,noscript,svg,canvas,iframe,form,nav,footer,header,aside,[hidden],[aria-hidden="true"]').remove();
    const main = $('main').first().length ? $('main').first() : $('article').first().length ? $('article').first() : $('body');
    main.find('p,div,li,h1,h2,h3,h4,tr,br').append('\n');
    return main.text().replace(/[\t \f]+/g, ' ').replace(/ *\n */g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

async function fetchWebText(value, { lookup = dns.lookup, requestImpl } = {}) {
    const signal = AbortSignal.timeout(6000);
    let url = validateWebUrl(value);
    for (let redirect = 0; redirect <= 3; redirect++) {
        signal.throwIfAborted();
        const host = url.hostname.replace(/^\[|\]$/g, '');
        const addresses = net.isIP(host) ? [{ address: host, family: net.isIP(host) }] : await Promise.race([
            lookup(host, { all: true, verbatim: true }),
            new Promise((_, reject) => signal.addEventListener('abort', () => reject(new Error('Webpage timed out.')), { once: true }))
        ]);
        if (!addresses.length || addresses.some(item => !isPublicAddress(item.address))) throw new Error('This webpage resolves to a non-public address.');
        const pinned = addresses[0];
        const result = await new Promise((resolve, reject) => {
            const request = requestImpl || (url.protocol === 'https:' ? https.request : http.request);
            const req = request(url, {
                method: 'GET', signal, agent: false,
                // Pin the validated DNS answer; a second resolution could otherwise reach a private host.
                lookup: (_host, options, callback) => options.all ? callback(null, [pinned]) : callback(null, pinned.address, pinned.family),
                headers: { Accept: 'text/html, text/plain, application/xhtml+xml', 'Accept-Encoding': 'identity',
                    'User-Agent': 'AivraCourseAssistant/1.0' }
            }, res => {
                if ([301, 302, 303, 307, 308].includes(res.statusCode)) {
                    res.destroy();
                    return resolve({ location: res.headers.location });
                }
                const type = String(res.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
                if (res.statusCode !== 200 || !['text/html', 'text/plain', 'application/xhtml+xml'].includes(type)) {
                    res.destroy();
                    return reject(new Error('The link is not a readable public text webpage.'));
                }
                const parts = [];
                let bytes = 0;
                res.on('data', part => {
                    bytes += part.length;
                    if (bytes > 500000) { req.destroy(new Error('Webpage exceeds the text-download limit.')); return; }
                    parts.push(part);
                });
                res.on('error', reject);
                res.on('end', () => resolve({ body: Buffer.concat(parts).toString('utf8'), type }));
            });
            req.on('error', reject);
            req.end();
        });
        if (result.location) {
            url = validateWebUrl(new URL(result.location, url).href);
            continue;
        }
        if (result.body === undefined) throw new Error('Webpage redirect is missing its destination.');
        const text = (result.type === 'text/plain' ? result.body.trim() : htmlText(result.body)).slice(0, 30000);
        if (!text) throw new Error('The webpage did not contain readable text.');
        return { text, url: url.href };
    }
    throw new Error('The webpage has too many redirects.');
}

module.exports = { isPublicAddress, validateWebUrl, htmlText, fetchWebText };
